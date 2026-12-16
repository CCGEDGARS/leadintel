import test from 'node:test';import assert from 'node:assert/strict';
import {storageDb} from './workspace-storage-fixture.mjs';
import {handleSaasRoute} from '../src/saas-routes.js';
import {runTestFollowups} from '../src/gmail-test-send.js';
import app from '../src/app.js';
import {sha256} from '../src/security.js';import {importAesKey,encryptSecret} from '../src/oauth.js';
import {base64UrlDecode,base64UrlEncode} from '../src/gmail.js';

const OWNER='tester@gmail.com',SENDER='sender@gmail.com';
const CUSTOMER_TABLES=['gmail_messages','gmail_replies','email_activity_events','crm_activities','outreach_automation_queue','outreach_automation_sequences','conversation_state','conversation_plans'];
async function fixture(t){
 const DB=storageDb(),env={DB,GOOGLE_OAUTH_CLIENT_ID:'id',GOOGLE_OAUTH_CLIENT_SECRET:'secret',OAUTH_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,7).toString('base64')};
 DB.raw.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,'storage-owner','2099-01-01')").run(await sha256('session'));
 const encrypted=await encryptSecret('refresh',await importAesKey(env.OAUTH_TOKEN_ENCRYPTION_KEY));
 DB.raw.prepare("INSERT INTO gmail_connections(workspace_id,user_id,google_email,encrypted_refresh_token,scopes,status) VALUES('storage-w1','storage-owner',?,?,'gmail.send','connected')").run(SENDER,encrypted);
 const state={sendMode:'ok',thread:null,sends:0};const calls=[];
 t.mock.method(globalThis,'fetch',async(url,options={})=>{calls.push({url,options});
  if(url.includes('oauth2'))return Response.json({access_token:'test-access'});
  if(url.includes('/threads/'))return Response.json(state.thread);
  if(url.includes('messages/send')){state.sends++;if(state.sendMode==='unknown')throw Error('Network timeout');return Response.json({id:'msg-'+state.sends,threadId:'thread-1'});}
  return Response.json({},{status:404});});
 const route=async(path,{method='POST',key='test-'+crypto.randomUUID(),body,workspace='storage-w1'}={})=>{const r=await handleSaasRoute(new Request('https://app.test'+path+'?workspace_id='+workspace,{method,headers:{Cookie:'leadintel_session=session','Content-Type':'application/json','Idempotency-Key':key},...(body?{body:JSON.stringify(body)}:{})}),env,{});return {status:r.status,data:await r.json()};};
 const send=(extra={},opts={})=>route('/api/integrations/gmail/test-send',{...opts,body:{recipient:OWNER,subject:'Tilbud på stålkonstruktioner',body:'Hej Anders,\n\nApproved first email.',confirmed:true,followup:{body:'Hej Anders,\n\nA short test follow-up.',delay_minutes:10},...extra}});
 const row=()=>DB.raw.prepare('SELECT * FROM gmail_test_messages ORDER BY created_at DESC LIMIT 1').get();
 const counts=()=>CUSTOMER_TABLES.map(n=>[n,DB.raw.prepare('SELECT COUNT(*) n FROM '+n).get().n]);
 const original={id:'msg-1',threadId:'thread-1',internalDate:String(Date.now()),labelIds:['SENT'],payload:{headers:[{name:'From',value:SENDER},{name:'Message-ID',value:'<orig-1@mail.gmail.com>'}],mimeType:'text/plain',body:{data:base64UrlEncode('Approved first email.')}}};
 return {DB,env,state,calls,route,send,row,counts,original,later:minutes=>new Date(Date.now()+minutes*60000)};
}
const reply=(at,from=OWNER,text='Thanks, not now.')=>({id:'reply-1',threadId:'thread-1',internalDate:String(at.getTime()),labelIds:['INBOX'],payload:{headers:[{name:'From',value:'Edgars <'+from+'>'},{name:'Date',value:at.toUTCString()}],mimeType:'text/plain',body:{data:base64UrlEncode(text)}}});

test('owner schedules one test follow-up to their own sign-in email; customer tables stay untouched',async t=>{
 const f=await fixture(t),before=f.counts();
 const r=await f.send();
 assert.equal(r.status,201);assert.equal(r.data.followup.status,'scheduled');
 const row=f.row();assert.equal(row.followup_status,'scheduled');assert.equal(row.gmail_thread_id,'thread-1');
 assert.equal(Date.parse(row.followup_due_at)-Date.parse(row.sent_at),10*60000);
 assert.deepEqual(f.counts(),before);
});
test('a follow-up never goes to a CRM contact or company domain, a suppressed address, the sending mailbox, or from a sales member',async t=>{
 const f=await fixture(t);
 f.DB.raw.exec("INSERT INTO crm_companies(id,workspace_id,company_name,normalized_domain,first_seen_at,last_seen_at,created_at,updated_at) VALUES('c1','storage-w1','Buyer A/S','buyer.dk',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)");
 for(const recipient of ['prospect@buyer.dk','anyone@buyer.dk']){const r=await f.send({recipient});assert.equal(r.status,409);assert.equal(r.data.code,'TEST_FOLLOWUP_PROSPECT');}
 f.DB.raw.exec("INSERT INTO outreach_contact_suppression(workspace_id,email,reason,source) VALUES('storage-w1','optout@gmail.com','unsubscribe','test')");
 assert.equal((await f.send({recipient:'optout@gmail.com'})).data.code,'TEST_FOLLOWUP_PROSPECT');
 for(const followup of [{body:'x',delay_minutes:1},{body:'x',delay_minutes:5000},{body:'',delay_minutes:10},{body:'x',delay_minutes:'10'}])assert.equal((await f.send({followup})).status,400);
 const self=await f.send({recipient:SENDER});assert.equal(self.status,409);assert.equal(self.data.code,'TEST_FOLLOWUP_SELF');
 f.DB.raw.exec("UPDATE workspace_members SET role='sales' WHERE workspace_id='storage-w1'");
 assert.equal((await f.send()).status,403);
 assert.equal(f.state.sends,0);
 // A plain test send without follow-up keeps its existing behaviour.
 const plain=await f.send({recipient:'any@gmail.com',followup:undefined});assert.equal(plain.status,201);assert.equal(plain.data.followup,null);
});
test('a due follow-up with no reply is sent once, as a reply in the same Gmail thread',async t=>{
 const f=await fixture(t);await f.send();f.state.thread={id:'thread-1',messages:[f.original]};
 assert.deepEqual(await runTestFollowups(f.env,{now:f.later(5)}),{considered:0,sent:0,stopped:0,held:0});
 assert.equal(f.state.sends,1);
 const summary=await runTestFollowups(f.env,{now:f.later(11)});assert.equal(summary.sent,1);
 const call=f.calls.filter(c=>c.url.includes('messages/send')).at(-1),payload=JSON.parse(call.options.body),mime=base64UrlDecode(payload.raw);
 assert.equal(payload.threadId,'thread-1');
 assert.match(mime,/^In-Reply-To: <orig-1@mail.gmail.com>\r\nReferences: <orig-1@mail.gmail.com>/);
 assert.match(mime,/To: tester@gmail.com/);assert.match(mime,/A short test follow-up\./);
 assert.match(mime,/Subject: (Re: \[TEST\] |=\?UTF-8\?)/);
 assert.equal(f.row().followup_status,'sent');assert.equal(f.row().followup_gmail_message_id,'msg-2');
 await runTestFollowups(f.env,{now:f.later(30)});assert.equal(f.state.sends,2);
});
test('a reply before the due time stops the follow-up; nothing is sent',async t=>{
 const f=await fixture(t);await f.send();f.state.thread={id:'thread-1',messages:[f.original,reply(f.later(3))]};
 const summary=await runTestFollowups(f.env,{now:f.later(11)});
 assert.equal(summary.stopped,1);assert.equal(f.state.sends,1);
 assert.equal(f.row().followup_status,'stopped_reply');assert.ok(f.row().followup_reply_at);
});
test('an uncertain send is held and never retried; a missing original is held before sending',async t=>{
 const f=await fixture(t);await f.send();f.state.thread={id:'thread-1',messages:[f.original]};f.state.sendMode='unknown';
 assert.equal((await runTestFollowups(f.env,{now:f.later(11)})).held,1);
 assert.equal(f.row().followup_status,'held');assert.match(f.row().followup_error,/unconfirmed/);
 await runTestFollowups(f.env,{now:f.later(60)});assert.equal(f.state.sends,2);
 const g=await fixture(t);await g.send();g.state.thread={id:'thread-1',messages:[]};
 await runTestFollowups(g.env,{now:g.later(11)});assert.equal(g.row().followup_status,'held');assert.equal(g.state.sends,1);
});
test('owner can list and cancel a scheduled test follow-up; a cancelled one is not sent',async t=>{
 const f=await fixture(t);await f.send();const id=f.row().id;
 const list=await f.route('/api/integrations/gmail/test-followups',{method:'GET'});
 assert.equal(list.status,200);assert.equal(list.data.tests[0].followup.status,'scheduled');
 assert.equal((await f.route('/api/integrations/gmail/test-followups',{body:{action:'cancel',id}})).status,200);
 assert.equal((await f.route('/api/integrations/gmail/test-followups',{body:{action:'cancel',id}})).status,409);
 f.state.thread={id:'thread-1',messages:[f.original]};await runTestFollowups(f.env,{now:f.later(11)});
 assert.equal(f.state.sends,1);assert.equal(f.row().followup_status,'cancelled');
});
test('the per-minute scheduler runs test follow-ups and records a receipt',async t=>{
 const f=await fixture(t);await f.send();f.state.thread={id:'thread-1',messages:[f.original]};
 const jobs=new Proxy({runTestFollowups},{get:(target,name)=>target[name]||(async()=>({}))});
 const waits=[];await app.scheduled({cron:'* * * * *',scheduledTime:f.later(11).getTime()},f.env,{waitUntil:p=>waits.push(p)},jobs);
 await Promise.all(waits);
 assert.equal(f.row().followup_status,'sent');
 assert.ok(f.DB.raw.prepare("SELECT COUNT(*) n FROM audit_events WHERE event_type='operations.scheduler' AND entity_type='test_followups'").get().n>=2);
});
test('an address added to CRM after scheduling is held, not sent',async t=>{
 const f=await fixture(t);await f.send();f.state.thread={id:'thread-1',messages:[f.original]};
 f.DB.raw.exec("INSERT INTO crm_companies(id,workspace_id,company_name,normalized_domain,first_seen_at,last_seen_at,created_at,updated_at) VALUES('c2','storage-w1','Gmail','gmail.com',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)");
 assert.equal((await runTestFollowups(f.env,{now:f.later(11)})).held,1);assert.equal(f.state.sends,1);assert.equal(f.row().followup_status,'held');
});

test('global stop covers both test sends and scheduled inbox tests',async t=>{
 const f=await fixture(t);f.env.OUTBOUND_EMAIL_STOP='1';
 assert.equal((await f.send()).status,409);assert.equal(f.state.sends,0);
 delete f.env.OUTBOUND_EMAIL_STOP;
 assert.equal((await f.send()).status,201);
 f.state.thread={id:'thread-1',messages:[f.original]};f.env.OUTBOUND_EMAIL_STOP='1';
 assert.equal((await runTestFollowups(f.env,{now:f.later(11)})).deliveryStopped,true);
 assert.equal(f.row().followup_status,'scheduled');assert.equal(f.state.sends,1);
});

test('a one-off test cannot email an opted-out address',async t=>{
 const f=await fixture(t);
 f.DB.raw.prepare("INSERT INTO outreach_contact_suppression(workspace_id,email,reason) VALUES('storage-w1',?,'manual')").run(OWNER);
 assert.equal((await f.send({followup:null})).status,409);
 assert.equal(f.state.sends,0);
});

test('a revocation during the Gmail thread read prevents a test follow-up',async t=>{
 const f=await fixture(t);await f.send();
 const result=await runTestFollowups(f.env,{now:f.later(11),fetchImpl:async url=>{
  if(String(url).includes('/threads/')){
   f.DB.raw.exec("UPDATE workspace_members SET role='sales' WHERE workspace_id='storage-w1'");
   return Response.json({id:'thread-1',messages:[f.original]});
  }
  f.state.sends++;return Response.json({id:'unexpected'});
 }});
 assert.equal(result.held,1);assert.equal(f.row().followup_status,'held');assert.equal(f.state.sends,1);
});
