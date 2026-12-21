import {outboundEmailStopped,assertOutboundEmailOpen} from './outbound-email.js';
import {normalizeEmail,buildMimeMessage,sendGmailMessage,fetchGmailThread,normalizeInboundReplies,refreshGoogleAccessToken} from './gmail.js';
import {validateEmailContent} from './email-content.js';
import {sha256} from './security.js';
import {importAesKey,decryptSecret} from './oauth.js';
import {storageErrorResponse} from './workspace-storage.js';
import {isContactSuppressed} from './contact-suppression.js';
const reply=(data,status,cors)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...cors}});
const failure=(message,status,cors,extra={})=>reply({error:message,...extra},status,cors);
// Test inbox mode (owner decision 9 Dec 2026). A test follow-up is bounded so it
// can never become a hidden outreach channel: owner only, one per test send,
// never to a CRM contact, a CRM company domain or a suppressed address, and
// never to the sending mailbox itself (a self-reply would look like our own
// message and could not stop the follow-up).
export const TEST_FOLLOWUP_MIN_DELAY_MINUTES=2,TEST_FOLLOWUP_MAX_DELAY_MINUTES=4320;
const FOLLOWUP_COLUMNS='id,recipient,subject,status,sent_at,gmail_thread_id,followup_status,followup_due_at,followup_sent_at,followup_reply_at,followup_error';
const exposeFollowup=row=>row?.followup_status?{status:row.followup_status,due_at:row.followup_due_at,sent_at:row.followup_sent_at||null,reply_at:row.followup_reply_at||null,error:row.followup_error||null}:null;
export async function testInboxRefusal(env,workspaceId,recipient,connection){
 if(connection&&normalizeEmail(connection.google_email)===recipient)return {code:'TEST_FOLLOWUP_SELF',error:'Use a test inbox other than the sending Gmail ('+connection.google_email+'). A reply from the same mailbox cannot be told apart from our own message, so it could not stop the follow-up.'};
 const domain=recipient.split('@')[1]||'';
 const prospect=await env.DB.prepare('SELECT 1 found FROM crm_contacts WHERE workspace_id=? AND (normalized_email=? OR LOWER(work_email)=?) UNION ALL SELECT 1 FROM crm_companies WHERE workspace_id=? AND normalized_domain=? LIMIT 1').bind(workspaceId,recipient,recipient,workspaceId,domain).first();
 if(prospect)return {code:'TEST_FOLLOWUP_PROSPECT',error:'This address or its domain belongs to a company in your CRM. Test follow-ups go only to your own test inbox.'};
 if(await isContactSuppressed(env.DB,workspaceId,recipient))return {code:'TEST_FOLLOWUP_PROSPECT',error:'This address is on the do-not-contact list.'};
 return null;
}
export function parseTestFollowup(input){
 if(input===undefined||input===null)return null;
 if(typeof input!=='object'||Array.isArray(input))throw Error('Test follow-up is invalid');
 const delay=input.delay_minutes;
 if(!Number.isInteger(delay)||delay<TEST_FOLLOWUP_MIN_DELAY_MINUTES||delay>TEST_FOLLOWUP_MAX_DELAY_MINUTES)throw Error(`Test follow-up delay must be ${TEST_FOLLOWUP_MIN_DELAY_MINUTES}–${TEST_FOLLOWUP_MAX_DELAY_MINUTES} minutes`);
 if(typeof input.body!=='string'||!input.body.trim())throw Error('Write the test follow-up text');
 const content=validateEmailContent({body:input.body,html_body:typeof input.html_body==='string'?input.html_body:''});
 return {delay,body:content.body,htmlBody:content.htmlBody||''};
}
function sameMailbox(original, current){
 return current && ['workspace_id','user_id','google_email','encrypted_refresh_token','scopes','status']
  .every(key=>original[key]===current[key]);
}
export async function handleGmailTestSend(request,env,cors,{requireMember,connectedGmail,gmailAccess}){
 const workspaceId=new URL(request.url).searchParams.get('workspace_id')||'';
 const access=await requireMember(request,env,workspaceId,['owner','sales']);
 if(access.error)return failure(access.error,access.status,cors);
 if(request.method!=='POST')return failure('Method not allowed',405,cors);
 const raw=await request.text();if(new TextEncoder().encode(raw).length>400000)return failure('Test email is too large',413,cors);
 let body;try{body=JSON.parse(raw);}catch{return failure('Test email payload is required',400,cors);}
 if(!body||body.confirmed!==true)return failure('Confirm the test recipient before sending',400,cors);
 const recipient=normalizeEmail(body.recipient);
 if(!recipient||/[<>,;:"\\\s]/.test(recipient))return failure('Enter one valid test email address',400,cors);
 const key=String(request.headers.get('Idempotency-Key')||'');
 if(!/^test-[a-f0-9-]{36}$/.test(key))return failure('A test send request key is required',400,cors);
 let content,subject,followup;
 try{content=validateEmailContent(body);if(typeof body.subject!=='string'||!body.subject.trim()||body.subject.length>490||/[\r\n]/.test(body.subject))throw Error('A valid subject is required');subject='[TEST] '+body.subject.trim().replace(/^\[TEST\]\s*/i,'');followup=parseTestFollowup(body.followup);}catch(e){return failure(e.message,400,cors);}
 if(followup){
  if(access.member.role!=='owner')return failure('Only the workspace owner can schedule a test follow-up',403,cors);
  const refused=await testInboxRefusal(env,workspaceId,recipient,null);if(refused)return failure(refused.error,409,cors,{code:refused.code});
 }
 const fingerprint=await sha256(JSON.stringify({recipient,subject,...content,...(followup?{followup}:{})}));
 const lookup=()=>env.DB.prepare('SELECT id,status,recipient,subject,request_hash,gmail_message_id,sent_at,followup_status,followup_due_at,followup_sent_at,followup_reply_at,followup_error FROM gmail_test_messages WHERE workspace_id=? AND user_id=? AND idempotency_key=?').bind(workspaceId,access.user.id,key).first();
 const duplicate=row=>row.request_hash!==fingerprint?failure('This test request already belongs to a different message',409,cors):reply({message:row,followup:exposeFollowup(row),duplicate:true,test:true},200,cors);
 const existing=await lookup();if(existing)return duplicate(existing);
 if(outboundEmailStopped(env))return failure('Outbound email is temporarily stopped.',409,cors,{code:'OUTBOUND_EMAIL_STOPPED'});
 if(!followup&&await isContactSuppressed(env.DB,workspaceId,recipient))return failure('This address is on the do-not-contact list.',409,cors,{code:'CONTACT_SUPPRESSED'});
 const connection=await connectedGmail(env,workspaceId);if(!connection)return failure('Connect Gmail in this workspace before sending a test',409,cors);
 if(followup){const refused=await testInboxRefusal(env,workspaceId,recipient,connection);if(refused)return failure(refused.error,409,cors,{code:refused.code});}
 let mime;try{mime=buildMimeMessage({from:connection.google_email,to:recipient,subject,body:content.body,textBody:content.textBody,htmlBody:content.htmlBody});}catch(e){return failure(e.message,400,cors);}
 const id=crypto.randomUUID();
 try{
  const reserved=await env.DB.prepare("INSERT OR IGNORE INTO gmail_test_messages(id,workspace_id,user_id,idempotency_key,request_hash,recipient,subject,status) VALUES(?,?,?,?,?,?,?,'sending')").bind(id,workspaceId,access.user.id,key,fingerprint,recipient,subject).run();
  if(!reserved.meta?.changes)return duplicate(await lookup());
 }catch(e){if(/OUTBOUND_DAILY_LIMIT/.test(e.message))return failure('Daily sending limit reached',409,cors);return storageErrorResponse(e,cors)||failure('Unable to reserve test email',500,cors);}
 let submitted=false,confirmed=null;
 try{
  const token=await gmailAccess(env,connection);
  const current=await requireMember(request,env,workspaceId,['owner','sales']);
  if(current.error||current.user.id!==access.user.id||current.member.role!==access.member.role||
     !sameMailbox(connection,await connectedGmail(env,workspaceId)))throw Error('Test sender or mailbox changed. Review before retrying.');
  if(followup){
   const refused=await testInboxRefusal(env,workspaceId,recipient,connection);
   if(refused)throw Error(refused.error);
  }else if(await isContactSuppressed(env.DB,workspaceId,recipient))throw Error('This address is on the do-not-contact list.');
  assertOutboundEmailOpen(env);submitted=true;
  const sent=await sendGmailMessage(token.accessToken,mime);confirmed={id,status:'sent',recipient,subject,gmail_message_id:sent.id,sent_at:new Date().toISOString()};
  const due=followup?new Date(Date.parse(confirmed.sent_at)+followup.delay*60000).toISOString():null;
  await env.DB.prepare("UPDATE gmail_test_messages SET status='sent',gmail_message_id=?,gmail_thread_id=?,sent_at=?,followup_body=?,followup_html_body=?,followup_due_at=?,followup_status=? WHERE id=?").bind(sent.id,sent.threadId,confirmed.sent_at,followup?.body??null,followup?.htmlBody??null,due,followup?'scheduled':null,id).run();
  return reply({message:confirmed,followup:followup?{status:'scheduled',due_at:due}:null,test:true,duplicate:false},201,cors);
 }catch(e){
  if(confirmed)return reply({message:confirmed,followup:null,test:true,record_warning:true},201,cors);
  const uncertain=submitted&&e.deliveryRejected!==true;
  if(!uncertain)await env.DB.prepare("UPDATE gmail_test_messages SET status='failed' WHERE id=?").bind(id).run();
  return failure(uncertain?'Delivery is unconfirmed. Check Gmail Sent before trying another test.':'Test email failed. '+String(e.message||'Gmail rejected the request'),502,cors,{test:true,message:{id,status:uncertain?'sending':'failed'},code:uncertain?'DELIVERY_UNCONFIRMED':'TEST_SEND_FAILED'});
 }
}
// GET lists this user's recent test follow-ups; POST {id,action:'cancel'} stops a scheduled one.
export async function handleGmailTestFollowups(request,env,cors,{requireMember}){
 const workspaceId=new URL(request.url).searchParams.get('workspace_id')||'';
 const access=await requireMember(request,env,workspaceId,['owner']);
 if(access.error)return failure(access.error,access.status,cors);
 if(request.method==='GET'){
  const {results=[]}=await env.DB.prepare(`SELECT ${FOLLOWUP_COLUMNS} FROM gmail_test_messages WHERE workspace_id=? AND user_id=? AND followup_status IS NOT NULL ORDER BY created_at DESC LIMIT 10`).bind(workspaceId,access.user.id).all();
  return reply({tests:results.map(row=>({id:row.id,recipient:row.recipient,subject:row.subject,sent_at:row.sent_at,followup:exposeFollowup(row)}))},200,cors);
 }
 if(request.method!=='POST')return failure('Method not allowed',405,cors);
 let body;try{body=await request.json();}catch{return failure('Payload is required',400,cors);}
 if(body?.action!=='cancel'||typeof body.id!=='string')return failure('Choose a test follow-up to cancel',400,cors);
 const changed=await env.DB.prepare("UPDATE gmail_test_messages SET followup_status='cancelled' WHERE workspace_id=? AND user_id=? AND id=? AND followup_status='scheduled'").bind(workspaceId,access.user.id,body.id).run();
 if(!changed.meta?.changes)return failure('This test follow-up is no longer scheduled',409,cors);
 return reply({ok:true,id:body.id,followup:{status:'cancelled'}},200,cors);
}
function header(message,name){return String((message?.payload?.headers||[]).find(h=>String(h?.name||'').toLowerCase()===name.toLowerCase())?.value||'');}
export async function productionAccess(env,connection){
 if(!env.OAUTH_TOKEN_ENCRYPTION_KEY||!env.GOOGLE_OAUTH_CLIENT_ID||!env.GOOGLE_OAUTH_CLIENT_SECRET)throw Error('Gmail credentials are not configured');
 const refresh=await decryptSecret(connection.encrypted_refresh_token,await importAesKey(env.OAUTH_TOKEN_ENCRYPTION_KEY));
 return refreshGoogleAccessToken(refresh,{clientId:env.GOOGLE_OAUTH_CLIENT_ID,clientSecret:env.GOOGLE_OAUTH_CLIENT_SECRET});
}
// Scheduler: send each due test follow-up in the original Gmail thread unless a
// reply arrived first. Never retries: any uncertain outcome is held for review.
export async function runTestFollowups(env,{now=new Date(),limit=10,fetchImpl=fetch,access=productionAccess}={}){
 const clock=new Date(now),summary={considered:0,sent:0,stopped:0,held:0};
 if(outboundEmailStopped(env))return {...summary,deliveryStopped:true};
 await env.DB.prepare("UPDATE gmail_test_messages SET followup_status='held',followup_error='An earlier follow-up attempt did not finish. Check Gmail Sent; it is not retried.' WHERE followup_status='sending' AND followup_due_at<?").bind(new Date(clock.getTime()-10*60000).toISOString()).run();
 const {results:due=[]}=await env.DB.prepare("SELECT * FROM gmail_test_messages WHERE followup_status='scheduled' AND followup_due_at<=? AND status='sent' ORDER BY followup_due_at LIMIT ?").bind(clock.toISOString(),Math.max(1,Math.min(50,Number(limit)||10))).all();
 for(const row of due){
  summary.considered++;
  const claimed=await env.DB.prepare("UPDATE gmail_test_messages SET followup_status='sending' WHERE id=? AND followup_status='scheduled'").bind(row.id).run().catch(error=>{if(/OUTBOUND_DAILY_LIMIT/.test(error.message))return {};throw error;});
  if(!claimed.meta?.changes)continue;
  const hold=async message=>{await env.DB.prepare("UPDATE gmail_test_messages SET followup_status='held',followup_error=? WHERE id=?").bind(String(message).slice(0,500),row.id).run();summary.held++;};
  let token,mime,connection,submitted=false;
  try{
   connection=await env.DB.prepare("SELECT * FROM gmail_connections WHERE workspace_id=? AND status='connected'").bind(row.workspace_id).first();
   if(!connection){await hold('Gmail is no longer connected');continue;}
   const refused=await testInboxRefusal(env,row.workspace_id,normalizeEmail(row.recipient),connection);
   if(refused){await hold(refused.error);continue;}
   const member=await env.DB.prepare('SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=?').bind(row.workspace_id,row.user_id).first();
   if(member?.role!=='owner'){await hold('The person who scheduled this test is no longer the workspace owner');continue;}
   token=await access(env,connection);
   const thread=await fetchGmailThread(token.accessToken,row.gmail_thread_id,fetchImpl);
   const original=(thread.messages||[]).find(m=>m.id===row.gmail_message_id);
   if(!original){await hold('The original test email is missing from its Gmail thread');continue;}
   const replies=normalizeInboundReplies(thread,{sentMessageId:row.gmail_message_id,sentAt:row.sent_at,connectedEmail:connection.google_email});
   if(replies.length){await env.DB.prepare("UPDATE gmail_test_messages SET followup_status='stopped_reply',followup_reply_at=? WHERE id=?").bind(replies[0].receivedAt,row.id).run();summary.stopped++;continue;}
   const rfcId=header(original,'Message-ID');
   if(!rfcId||/[\r\n]/.test(rfcId)){await hold('The original Message-ID is missing, so the follow-up could not be threaded');continue;}
   mime=`In-Reply-To: ${rfcId}\r\nReferences: ${rfcId}\r\n`+buildMimeMessage({from:connection.google_email,to:row.recipient,subject:'Re: '+row.subject,body:row.followup_body,htmlBody:row.followup_html_body||''});
   // The thread read can outlive a session, an opt-out or a mailbox change.
   const live=await env.DB.prepare("SELECT g.* FROM gmail_connections g JOIN workspace_members m ON m.workspace_id=g.workspace_id WHERE g.workspace_id=? AND g.status='connected' AND m.user_id=? AND m.role='owner'").bind(row.workspace_id,row.user_id).first();
   if(!sameMailbox(connection,live))throw Error('Test owner or mailbox changed.');
   const latest=await env.DB.prepare("SELECT * FROM gmail_test_messages WHERE id=? AND workspace_id=? AND user_id=? AND status='sent' AND followup_status='sending'").bind(row.id,row.workspace_id,row.user_id).first();
   if(!latest||['request_hash','recipient','subject','gmail_message_id','gmail_thread_id','followup_body','followup_html_body','followup_due_at'].some(key=>latest[key]!==row[key]))throw Error('Test follow-up changed.');
   const blocked=await testInboxRefusal(env,row.workspace_id,row.recipient,live);
   if(blocked)throw Error(blocked.error);
   assertOutboundEmailOpen(env);submitted=true;
   const sent=await sendGmailMessage(token.accessToken,mime,fetchImpl,row.gmail_thread_id);
   await env.DB.prepare("UPDATE gmail_test_messages SET followup_status='sent',followup_gmail_message_id=?,followup_sent_at=?,followup_error=NULL WHERE id=?").bind(sent.id,clock.toISOString(),row.id).run();summary.sent++;
  }catch(e){await hold(submitted&&e.deliveryRejected!==true?'Follow-up delivery is unconfirmed. Check Gmail Sent; it is not retried.':'Follow-up not sent: '+String(e?.message||e));}
 }
 return summary;
}
