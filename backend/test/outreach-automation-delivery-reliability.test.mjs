import test from 'node:test';
import assert from 'node:assert/strict';
import {storageDb} from './workspace-storage-fixture.mjs';
import {seedAutomationSource} from './outreach-automation-source-fixture.mjs';
import {sha256} from '../src/security.js';
import {handleOutreachAutomationRoute} from '../src/outreach-automation-routes.js';
import {runOutreachAutomation} from '../src/outreach-automation-runner.js';
import {pollOutreachReplies} from '../src/outreach-automation-replies.js';
const now=new Date('2026-09-08T08:30:00.000Z');
async function fixture({bodyChanges={},expectedStatus=201,encrypted='fixture'}={}){
 const DB=storageDb(),env={DB,AUTOMATIC_GMAIL_DELIVERY_MODE:'enabled',OUTREACH_AUTOMATION_TEST_NOW:now.toISOString()};
 DB.raw.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,'storage-owner','2099-01-01')").run(await sha256('automation-reliability'));
 DB.raw.exec(`INSERT INTO gmail_connections(workspace_id,user_id,google_email,encrypted_refresh_token,scopes,status) VALUES('storage-w1','storage-owner','seller@example.test','fixture','send','connected');
 INSERT INTO crm_companies(id,workspace_id,normalized_domain,company_name,lifecycle_status,pipeline_stage,first_seen_at,last_seen_at,created_at,updated_at) VALUES('delivery-co','storage-w1','buyer.example','Buyer Company','prospect','Ready for Outreach','now','now','now','now');
 INSERT INTO crm_contacts(id,workspace_id,company_id,name,title,work_email,normalized_email,email_status,source,created_at,updated_at) VALUES('delivery-buyer','storage-w1','delivery-co','Reviewed Buyer','CEO','buyer@buyer.example','buyer@buyer.example','verified','apollo','now','now');
 INSERT INTO outreach_automation_policies(workspace_id,mode,enabled,workspace_daily_limit,mailbox_daily_limit,working_days_json,timezone,send_window_start,send_window_end,min_delay_minutes,max_delay_minutes,max_followups,followup_delays_days_json,reply_poll_interval_minutes,updated_by) VALUES('storage-w1','automatic',1,5,5,'[1,2,3,4,5]','Europe/Riga','09:00','16:30',8,18,2,'[3,7]',60,'storage-owner');`);
 DB.raw.prepare('UPDATE gmail_connections SET encrypted_refresh_token=?').run(encrypted);
 const authority=seedAutomationSource(DB,{workspaceId:'storage-w1',userId:'storage-owner'});
 const body={approved:true,source_authority:authority,approved_at:'2026-09-08T08:00:00.000Z',domain:'buyer.example',recipient:'buyer@buyer.example',subject:'Reviewed subject',body:'Reviewed body',followup_body:'Reviewed follow-up',recipient_snapshot:{contactId:'delivery-buyer',name:'Reviewed Buyer',title:'CEO',email:'buyer@buyer.example',linkedin:'',companyDomain:'buyer.example'},...bodyChanges};
 const response=await handleOutreachAutomationRoute(new Request('https://fixture/api/outreach-automation/sequences?workspace_id=storage-w1',{method:'POST',headers:{Cookie:'leadintel_session=automation-reliability','Content-Type':'application/json'},body:JSON.stringify(body)}),env,{});assert.equal(response.status,expectedStatus);if(!response.ok)return {env,DB,body,response};const queued=await response.json();
 const prepare=DB.prepare.bind(DB);DB.prepare=sql=>{const statement=prepare(sql);statement.deliverySql=sql;return statement;};
 return {env,DB,body,sequence:queued.sequence,queue:queued.queue_items[0]};
}
function thread(f,text){return {id:'accepted-thread',messages:[{id:'incoming-meeting',threadId:'accepted-thread',internalDate:String(Date.parse('2026-09-08T09:30:00Z')),payload:{mimeType:'text/plain',headers:[{name:'From',value:f.body.recipient}],body:{data:Buffer.from(text).toString('base64url')}}}]};}
test('actual enqueue, accepted dispatch, CRM and meeting-request reply retain durable exact identity without declaring a booked meeting',async()=>{
 const f=await fixture();try{
  let sends=0;const first=await runOutreachAutomation(f.env,{now,sendMessage:async()=>{sends++;return {id:'accepted-id',threadId:'accepted-thread'};}});assert.equal(first.sent,1);assert.equal(sends,1);
  assert.equal(f.DB.raw.prepare("SELECT pipeline_stage FROM crm_companies WHERE id='delivery-co'").get().pipeline_stage,'Contacted');assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM crm_activities WHERE activity_type='email.sent'").get().n,1);
  const reply=await pollOutreachReplies(f.env,{now:new Date('2026-09-08T10:00:00Z'),fetchThread:async()=>thread(f,'Yes, can we schedule a meeting?')});assert.equal(reply.stopped,1);assert.equal(reply.replies,1);
  assert.equal(f.DB.raw.prepare('SELECT category FROM outreach_automation_processed_replies').get().category,'meeting_request');assert.equal(f.DB.raw.prepare("SELECT pipeline_stage FROM crm_companies WHERE id='delivery-co'").get().pipeline_stage,'Replied');assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM crm_activities WHERE activity_type='email.reply_received'").get().n,1);
  assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM outreach_automation_queue WHERE step_index>0 AND status='cancelled_reply'").get().n,2);
  await runOutreachAutomation(f.env,{now:new Date('2026-09-18T08:00:00Z'),sendMessage:async()=>{sends++;throw Error('Must never submit');}});assert.equal(sends,1);
 }finally{f.DB.raw.close();}
});
test('revocation at the actual CRM transaction preserves acceptance and cannot advance CRM',async()=>{
 const f=await fixture();try{const batch=f.DB.batch.bind(f.DB);let fired=false;f.DB.batch=async rows=>{if(!fired&&rows.some(row=>row.deliverySql?.includes('INSERT OR IGNORE INTO crm_activities'))){fired=true;f.DB.raw.exec("UPDATE workspace_members SET role='viewer' WHERE workspace_id='storage-w1'");}return batch(rows);};
  let sends=0;const result=await runOutreachAutomation(f.env,{now,sendMessage:async()=>{sends++;return {id:'accepted-id',threadId:'accepted-thread'};}});assert.equal(result.sent,1);assert.equal(sends,1);assert.equal(fired,true);
  assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM crm_activities WHERE activity_type='email.sent'").get().n,0);assert.equal(f.DB.raw.prepare("SELECT pipeline_stage FROM crm_companies WHERE id='delivery-co'").get().pipeline_stage,'Ready for Outreach');assert.equal(f.DB.raw.prepare('SELECT status FROM gmail_messages').get().status,'sent');assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM audit_events WHERE event_type='outreach_automation.crm_sync_failed_after_send'").get().n,1);
 }finally{f.DB.raw.close();}
});
for(const failure of ['activity','pipeline','confirmation'])test(`accepted automatic delivery repairs a temporary ${failure} outage on the next run without replaying transport`,async()=>{
  const f=await fixture();try{
   const trigger=failure==='activity'?"CREATE TRIGGER temporary_sync_outage BEFORE INSERT ON crm_activities WHEN NEW.activity_type='email.sent' BEGIN SELECT RAISE(ABORT,'temporary CRM outage'); END":failure==='pipeline'?"CREATE TRIGGER temporary_sync_outage BEFORE UPDATE ON crm_companies WHEN NEW.pipeline_stage='Contacted' BEGIN SELECT RAISE(ABORT,'temporary pipeline outage'); END":"CREATE TRIGGER temporary_sync_outage BEFORE UPDATE ON gmail_messages WHEN NEW.status='sent' BEGIN SELECT RAISE(ABORT,'temporary confirmation outage'); END";
   f.DB.raw.exec(trigger);let sends=0;const sendMessage=async()=>{sends++;return {id:'accepted-id',threadId:'accepted-thread'};};
   await runOutreachAutomation(f.env,{now,sendMessage});assert.equal(sends,1,failure);
   assert.equal(f.DB.raw.prepare("SELECT pipeline_stage FROM crm_companies WHERE id='delivery-co'").get().pipeline_stage,'Ready for Outreach',failure);
   f.DB.raw.exec('DROP TRIGGER temporary_sync_outage');
   await runOutreachAutomation(f.env,{now,sendMessage});
   assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM crm_activities WHERE activity_type='email.sent'").get().n,1,failure);
   assert.equal(f.DB.raw.prepare("SELECT pipeline_stage FROM crm_companies WHERE id='delivery-co'").get().pipeline_stage,'Contacted',failure);
   assert.equal(f.DB.raw.prepare('SELECT status FROM gmail_messages').get().status,'sent',failure);
   assert.equal(f.DB.raw.prepare('SELECT status FROM outreach_automation_queue WHERE id=?').get(f.queue.id).status,'sent',failure);
   await runOutreachAutomation(f.env,{now,sendMessage});assert.equal(sends,1,failure);
   assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM crm_activities WHERE activity_type='email.sent'").get().n,1,failure);
  }finally{f.DB.raw.close();}
});
test('accepted automatic CRM recovery keeps changed recipient, source, mailbox, owner and unknown submissions held',async()=>{
 for(const mutation of ["UPDATE crm_contacts SET name='Replacement buyer'","UPDATE customer_workspace_state SET payload_json=json_set(payload_json,'$.main.profile.priorityOffers','Unreviewed changed offer')","UPDATE gmail_connections SET google_email='replacement@example.test'","UPDATE workspace_members SET role='viewer' WHERE workspace_id='storage-w1'","UPDATE outreach_automation_queue SET body='Replacement message'","UPDATE gmail_messages SET status='sending'; DELETE FROM audit_events WHERE event_type='email.delivery_accepted'"]){
  const f=await fixture();try{
   f.DB.raw.exec("CREATE TRIGGER temporary_sync_outage BEFORE INSERT ON crm_activities WHEN NEW.activity_type='email.sent' BEGIN SELECT RAISE(ABORT,'temporary CRM outage'); END");let sends=0;const sendMessage=async()=>{sends++;return {id:'accepted-id',threadId:'accepted-thread'};};
   await runOutreachAutomation(f.env,{now,sendMessage});f.DB.raw.exec('DROP TRIGGER temporary_sync_outage');f.DB.raw.exec(mutation);
   await runOutreachAutomation(f.env,{now,sendMessage});assert.equal(sends,1,mutation);
   assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM crm_activities WHERE activity_type='email.sent'").get().n,0,mutation);
   assert.equal(f.DB.raw.prepare("SELECT pipeline_stage FROM crm_companies WHERE id='delivery-co'").get().pipeline_stage,'Ready for Outreach',mutation);
  }finally{f.DB.raw.close();}
 }
});
test('accepted automatic CRM recovery rejects source or mailbox replacement at the CRM transaction',async()=>{
 for(const mutation of ["UPDATE customer_workspace_state SET payload_json=json_set(payload_json,'$.main.profile.priorityOffers','Changed at CRM commit')","UPDATE gmail_connections SET google_email='replaced-at-commit@example.test'"]){
  const f=await fixture();try{
   f.DB.raw.exec("CREATE TRIGGER temporary_sync_outage BEFORE INSERT ON crm_activities WHEN NEW.activity_type='email.sent' BEGIN SELECT RAISE(ABORT,'temporary CRM outage'); END");let sends=0;const sendMessage=async()=>{sends++;return {id:'accepted-id',threadId:'accepted-thread'};};
   await runOutreachAutomation(f.env,{now,sendMessage});f.DB.raw.exec('DROP TRIGGER temporary_sync_outage');
   const batch=f.DB.batch.bind(f.DB);let fired=false;f.DB.batch=async rows=>{if(!fired&&rows.some(row=>row.deliverySql?.includes('INSERT OR IGNORE INTO crm_activities'))){fired=true;f.DB.raw.exec(mutation);}return batch(rows);};
   await runOutreachAutomation(f.env,{now,sendMessage});assert.equal(fired,true,mutation);assert.equal(sends,1,mutation);
   assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM crm_activities WHERE activity_type='email.sent'").get().n,0,mutation);
   assert.equal(f.DB.raw.prepare('SELECT status FROM gmail_messages').get().status,'sent',mutation);
  }finally{f.DB.raw.close();}
 }
});
test('completed automatic CRM recovery preserves later pipeline progress and workspace separation',async()=>{
 const f=await fixture({bodyChanges:{followup_body:''}});try{
  f.DB.raw.exec("CREATE TRIGGER temporary_sync_outage BEFORE INSERT ON crm_activities WHEN NEW.activity_type='email.sent' BEGIN SELECT RAISE(ABORT,'temporary CRM outage'); END");let sends=0;const sendMessage=async()=>{sends++;return {id:'accepted-id',threadId:'accepted-thread'};};
  await runOutreachAutomation(f.env,{now,sendMessage});assert.equal(f.DB.raw.prepare('SELECT status FROM outreach_automation_sequences').get().status,'completed');f.DB.raw.exec('DROP TRIGGER temporary_sync_outage');
  f.DB.raw.exec("UPDATE crm_companies SET pipeline_stage='Replied'; INSERT INTO crm_companies(id,workspace_id,normalized_domain,company_name,lifecycle_status,pipeline_stage,first_seen_at,last_seen_at,created_at,updated_at) VALUES('other-workspace-company','storage-w2','buyer.example','Other Workspace Company','prospect','Ready for Outreach','now','now','now','now')");
  await runOutreachAutomation(f.env,{now,sendMessage});await runOutreachAutomation(f.env,{now,sendMessage});assert.equal(sends,1);
  const activity=f.DB.raw.prepare("SELECT workspace_id,company_id,subject,metadata_json FROM crm_activities WHERE activity_type='email.sent'").get();assert.equal(activity.workspace_id,'storage-w1');assert.equal(activity.company_id,'delivery-co');assert.equal(activity.subject,f.body.subject);assert.equal(JSON.parse(activity.metadata_json).gmail_message_id,'accepted-id');
  assert.equal(f.DB.raw.prepare("SELECT pipeline_stage FROM crm_companies WHERE id='delivery-co'").get().pipeline_stage,'Replied');assert.equal(f.DB.raw.prepare("SELECT pipeline_stage FROM crm_companies WHERE id='other-workspace-company'").get().pipeline_stage,'Ready for Outreach');
 }finally{f.DB.raw.close();}
});
test('bounded automatic CRM recovery rotates beyond older held rows without changing delivery intent',async()=>{
 const f=await fixture({bodyChanges:{followup_body:''}});try{
  f.DB.raw.exec("CREATE TRIGGER temporary_sync_outage BEFORE INSERT ON crm_activities WHEN NEW.activity_type='email.sent' BEGIN SELECT RAISE(ABORT,'temporary CRM outage'); END");let sends=0;const sendMessage=async()=>{sends++;return {id:'accepted-id',threadId:'accepted-thread'};};await runOutreachAutomation(f.env,{now,sendMessage});f.DB.raw.exec('DROP TRIGGER temporary_sync_outage');
  for(let index=0;index<25;index++){const id='held-recovery-'+index;f.DB.raw.prepare("INSERT INTO outreach_automation_queue(id,workspace_id,sequence_id,gmail_connection_workspace_id,step_index,recipient,subject,body,status,earliest_send_at,scheduled_send_at,idempotency_key,updated_at) VALUES(?,'storage-w1',?,'storage-w1',?,'buyer@buyer.example','Held history','Held body','sent','2000-01-01','2000-01-01',?,'2000-01-01')").run(id,f.sequence.id,index+100,id);f.DB.raw.prepare("INSERT INTO audit_events(id,workspace_id,event_type,entity_type,entity_id,metadata_json) VALUES(?,'storage-w1','outreach_automation.crm_sync_failed_after_send','outreach_automation_queue',?,'{}')").run(id,id);}
  await runOutreachAutomation(f.env,{now,sendMessage,limit:25});await runOutreachAutomation(f.env,{now,sendMessage,limit:25});await runOutreachAutomation(f.env,{now,sendMessage,limit:25});
  assert.equal(sends,1);assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM crm_activities WHERE activity_type='email.sent'").get().n,1);
  assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM outreach_automation_queue WHERE id LIKE 'held-recovery-%' AND status='sent' AND attempt_count=0").get().n,25);
  assert.ok(f.DB.raw.prepare("SELECT count(*) n FROM audit_events WHERE event_type='outreach_automation.crm_recovery_checked'").get().n<=26);
 }finally{f.DB.raw.close();}
});
test('external campaign prefixes cannot bypass original canonical source or invent persisted campaign approval',async()=>{
 for(const source_authority of [null,undefined,'current']){const f=await fixture({bodyChanges:{contact_identity:'campaign:nonexistent:delivery-buyer',...(source_authority==='current'?{}:{source_authority})},expectedStatus:409});try{assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM outreach_automation_sequences').get().n,0);assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM outreach_automation_queue').get().n,0);}finally{f.DB.raw.close();}}
});
test('a manual accepted send after queueing holds the automatic initial across both providers',async()=>{
 for(const table of ['gmail_messages','microsoft_mail_messages']){const f=await fixture();try{f.DB.raw.prepare(`INSERT INTO ${table}(id,workspace_id,idempotency_key,domain,recipient,subject,sent_by,status,sent_at) VALUES('manual-other-key','storage-w1','manual-other-key','buyer.example','buyer@buyer.example','Reviewed subject','storage-owner','sent',?)`).run(now.toISOString());let sends=0;const result=await runOutreachAutomation(f.env,{now,sendMessage:async()=>{sends++;return {id:'duplicate',threadId:'duplicate-thread'};}});assert.equal(sends,0,table);assert.equal(result.sent,0,table);assert.notEqual(f.DB.raw.prepare('SELECT status FROM outreach_automation_queue WHERE id=?').get(f.queue.id).status,'sent');}finally{f.DB.raw.close();}}
});
test('status cannot disclose queue recipients after the original session is revoked during its final read',async()=>{
 const f=await fixture();try{const prepare=f.DB.prepare.bind(f.DB);f.DB.prepare=sql=>{const statement=prepare(sql);if(sql.includes('pending_steps')){const all=statement.all.bind(statement);statement.all=async()=>{const result=await all();f.DB.raw.exec('DELETE FROM sessions');return result;};}return statement;};const response=await handleOutreachAutomationRoute(new Request('https://fixture/api/outreach-automation/status?workspace_id=storage-w1',{headers:{Cookie:'leadintel_session=automation-reliability'}}),f.env,{});assert.equal(response.status,401);assert.equal((await response.text()).includes('buyer@buyer.example'),false);}finally{f.DB.raw.close();}
});
test('an accepted automatic initial cannot be repeated manually with another key or provider but a distinct reviewed followup may send',async()=>{
 const {handleSaasRoute}=await import('../src/saas-routes.js'),{importAesKey,encryptSecret}=await import('../src/oauth.js');const f=await fixture(),originalFetch=globalThis.fetch;try{
  f.DB.raw.exec("UPDATE outreach_automation_policies SET max_followups=0,followup_delays_days_json='[]'");let automatic=0;assert.equal((await runOutreachAutomation(f.env,{now,sendMessage:async()=>{automatic++;return {id:'accepted-auto',threadId:'auto-thread'};}})).sent,1);assert.equal(automatic,1);
  f.env.OAUTH_TOKEN_ENCRYPTION_KEY=Buffer.alloc(32,17).toString('base64');f.env.GOOGLE_OAUTH_CLIENT_ID='fixture';f.env.GOOGLE_OAUTH_CLIENT_SECRET='fixture';f.env.MICROSOFT_OAUTH_CLIENT_ID='fixture';f.env.MICROSOFT_OAUTH_CLIENT_SECRET='fixture';const encrypted=await encryptSecret('fixture-refresh',await importAesKey(f.env.OAUTH_TOKEN_ENCRYPTION_KEY));f.DB.raw.prepare("UPDATE gmail_connections SET encrypted_refresh_token=? WHERE workspace_id='storage-w1'").run(encrypted);f.DB.raw.prepare("INSERT INTO microsoft_mail_connections(workspace_id,user_id,microsoft_email,encrypted_refresh_token,scopes,status) VALUES('storage-w1','storage-owner','seller@example.test',?,'send','connected')").run(encrypted);
  let providerCalls=0;globalThis.fetch=async url=>String(url).includes('token')?Response.json({access_token:'fixture-token'}):(providerCalls++,Response.json({id:'manual-followup',threadId:'manual-followup-thread'}));
  const manual=(provider,body,key)=>handleSaasRoute(new Request(`https://fixture/api/integrations/${provider}/send?workspace_id=storage-w1`,{method:'POST',headers:{Cookie:'leadintel_session=automation-reliability','Content-Type':'application/json'},body:JSON.stringify({...f.body,body,text_body:body,html_body:'',idempotency_key:key})}),f.env,{});
  for(const provider of ['gmail','microsoft-mail']){const response=await manual(provider,f.body.body,'manual-duplicate-'+provider);assert.equal(response.status,409,provider);assert.equal(providerCalls,0);}
  const distinct=await manual('gmail','A separately reviewed follow-up.','manual-distinct-followup');assert.equal(distinct.status,201);assert.equal(providerCalls,1);assert.equal((await distinct.json()).message.status,'sent');
 }finally{globalThis.fetch=originalFetch;f.DB.raw.close();}
});

test('unapproved or stale inputs never create work for the scheduler',async()=>{
 for(const [changes,status] of [[{approved:false},400],[{approved_at:''},400],[{source_authority:null},409]]){
  const f=await fixture({bodyChanges:changes,expectedStatus:status});
  try{
   let sends=0;
   await runOutreachAutomation(f.env,{now,sendMessage:async()=>{sends++;}});
   assert.equal(sends,0);
   assert.equal(f.DB.raw.prepare('SELECT COUNT(*) n FROM outreach_automation_queue').get().n,0);
  }finally{f.DB.raw.close();}
 }
});

for(const [reason,sql] of Object.entries({
 'missing approval':"UPDATE outreach_automation_sequences SET approved_at=''",
 'different approval':"UPDATE outreach_automation_sequences SET approved_at='2026-09-07T08:30:00Z'",
 'body substitution':"UPDATE outreach_automation_queue SET body='Not reviewed'",
 'HTML substitution':"UPDATE outreach_automation_queue SET html_body='<p>Not reviewed</p>'",
 'edited both copies':"UPDATE outreach_automation_queue SET body='Changed'; UPDATE outreach_automation_sequences SET initial_body='Changed'",
 'unbound legacy job':"DELETE FROM audit_events WHERE event_type='outreach.queue_approved'",
 'wrong workspace mailbox':"INSERT INTO gmail_connections(workspace_id,user_id,google_email,encrypted_refresh_token,scopes,status) VALUES('storage-w2','storage-owner','seller@example.test','fixture','send','connected'); UPDATE outreach_automation_queue SET gmail_connection_workspace_id='storage-w2'",
 'replaced sender':"UPDATE gmail_connections SET google_email='new@example.test'",
 'revoked owner':"DELETE FROM workspace_members WHERE workspace_id='storage-w1'",
 'withdrawn canonical approval':"DELETE FROM customer_workspace_state WHERE workspace_id='storage-w1'",
 'suppression':"INSERT INTO outreach_contact_suppression(workspace_id,email,reason) VALUES('storage-w1','buyer@buyer.example','manual')",
 'recorded reply':"UPDATE outreach_automation_sequences SET replied_at='2026-09-08T08:04:00Z'",
 'workspace stop':"UPDATE outreach_automation_policies SET emergency_stop=1"
}))test('no provider dispatch after '+reason+', including on a second tick',async()=>{
 const f=await fixture();
 try{
  f.DB.raw.exec(sql);
  let sends=0;
  for(let i=0;i<2;i++)await runOutreachAutomation({...f.env},{now,sendMessage:async()=>{sends++;return {id:'blocked',threadId:'blocked'};}});
  assert.equal(sends,0);
  assert.equal(f.DB.raw.prepare("SELECT COUNT(*) n FROM gmail_messages WHERE status IN ('sent','sending')").get().n,0);
 }finally{f.DB.raw.close();}
});

test('global stop preserves the queue and concurrent workers dispatch once after release',async()=>{
 const f=await fixture();
 try{
  const log=[],options={now,sendMessage:async({queue})=>{log.push(queue.body);return {id:'provider-id',threadId:'thread'};}};
  for(const stop of ['1','unexpected']){
   const state=await runOutreachAutomation({...f.env,OUTBOUND_EMAIL_STOP:stop},options);
   assert.equal(state.deliveryStopped,true);
   assert.deepEqual(log,[]);
   assert.equal(f.DB.raw.prepare('SELECT status FROM outreach_automation_queue').get().status,'queued');
  }
  await Promise.all([runOutreachAutomation(f.env,options),runOutreachAutomation({...f.env},options)]);
  await runOutreachAutomation({...f.env},options);
  assert.deepEqual(log,['Reviewed body']);
  assert.equal(f.DB.raw.prepare("SELECT COUNT(*) n FROM gmail_messages WHERE status='sent'").get().n,1);
 }finally{f.DB.raw.close();}
});

for(const scenario of ['late reply','unreadable reply','missing original','mailbox outage','clear thread']){
 test('the automatic follow-up checks the actual Gmail thread before sending — '+scenario,async t=>{
  const {importAesKey,encryptSecret}=await import('../src/oauth.js');
  const secret=Buffer.alloc(32,23).toString('base64');
  const encrypted=await encryptSecret('refresh',await importAesKey(secret));
  const f=await fixture({encrypted});t.after(()=>f.DB.raw.close());
  Object.assign(f.env,{OAUTH_TOKEN_ENCRYPTION_KEY:secret,GOOGLE_OAUTH_CLIENT_ID:'test',GOOGLE_OAUTH_CLIENT_SECRET:'fixture'});
  let sends=0,reads=0;
  t.mock.method(globalThis,'fetch',async url=>{
   if(String(url).includes('/token'))return Response.json({access_token:'test'});
   if(String(url).includes('/threads/')){
    reads++;
    if(scenario==='mailbox outage')return Response.json({},{status:503});
    const messages=scenario==='missing original'?[]:[{id:'gmail-1',threadId:'accepted-thread',labelIds:['SENT']}];
    if(scenario==='unreadable reply')messages.push({id:'empty',threadId:'accepted-thread',labelIds:['INBOX']});
    if(scenario==='late reply')messages.push(...thread(f,'Please unsubscribe me').messages);
    return Response.json({id:'accepted-thread',messages});
   }
   if(!String(url).endsWith('/messages/send'))throw Error('Unexpected request');
   return Response.json({id:'gmail-'+(++sends),threadId:'accepted-thread'});
  });
  assert.equal((await runOutreachAutomation(f.env,{now})).sent,1);
  // A recent polling timestamp cannot prove there has been no later answer.
  f.DB.raw.exec("UPDATE outreach_automation_sequences SET last_polled_at='2026-09-11T08:29:59Z'");
  const due=new Date('2026-09-11T08:30:00Z');
  await runOutreachAutomation(f.env,{now:due});
  await runOutreachAutomation({...f.env},{now:due});
  assert.equal(sends,scenario==='clear thread'?2:1);
  assert.equal(reads,1);
  if(scenario==='late reply'){
   assert.equal(f.DB.raw.prepare("SELECT status FROM outreach_automation_sequences").get().status,'stopped_reply');
   assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM outreach_automation_queue WHERE status='cancelled_reply'").get().n,2);
   assert.equal(f.DB.raw.prepare("SELECT reason FROM outreach_contact_suppression WHERE workspace_id='storage-w1' AND email='buyer@buyer.example'").get().reason,'unsubscribe');
  }
 });
}

test('recipient lock blocks automatic sequences to real contacts and allows a listed test inbox',async()=>{
 for(const listed of [false,true]){
  const f=await fixture();
  try{
   const log=[],env={...f.env,OUTBOUND_RECIPIENT_LOCK:'test_only',OUTBOUND_TEST_RECIPIENTS:listed?'buyer@buyer.example':'inbox@test.example'};
   await runOutreachAutomation(env,{now,sendMessage:async({queue})=>{log.push(queue.body);return {id:'provider-'+listed,threadId:'thread'};}});
   assert.equal(log.length,listed?1:0);
   assert.equal(f.DB.raw.prepare("SELECT COUNT(*) n FROM gmail_messages WHERE status='sent'").get().n,listed?1:0);
  }finally{f.DB.raw.close();}
 }
});
