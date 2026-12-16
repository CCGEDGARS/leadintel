import {queuedRecipientCurrent} from './queued-recipient-authority.js';
import {importAesKey,decryptSecret} from './oauth.js';
import {messageBatch,messageRowAssertion} from './message-operation-authority.js';
import {refreshGoogleAccessToken,fetchGmailThread,normalizeInboundReplies,isDelayNotice} from './gmail.js';
import {markContactBounced} from './contact-suppression.js';
import {findCrmCompanyByDomain,appendCrmActivity,setCrmPipelineStage} from './crm.js';

const uuid=()=>crypto.randomUUID();
function safeDate(value){const d=value instanceof Date?new Date(value):new Date(value);return Number.isFinite(d.getTime())?d:null;}
async function audit(env,{workspaceId,userId=null,type,entityType='outreach_automation_sequence',entityId=null,metadata={}}){try{await env.DB.prepare(`INSERT INTO audit_events(id,workspace_id,user_id,event_type,entity_type,entity_id,metadata_json) VALUES(?,?,?,?,?,?,?)`).bind(uuid(),workspaceId,userId,type,entityType,entityId,JSON.stringify(metadata)).run();}catch{}}
async function productionFetchThread({env,connection,threadId}){if(!env.OAUTH_TOKEN_ENCRYPTION_KEY||!env.GOOGLE_OAUTH_CLIENT_ID||!env.GOOGLE_OAUTH_CLIENT_SECRET)throw new Error('Gmail automation credentials are not configured');const key=await importAesKey(env.OAUTH_TOKEN_ENCRYPTION_KEY);const refreshToken=await decryptSecret(connection.encrypted_refresh_token,key);const token=await refreshGoogleAccessToken(refreshToken,{clientId:env.GOOGLE_OAUTH_CLIENT_ID,clientSecret:env.GOOGLE_OAUTH_CLIENT_SECRET});return fetchGmailThread(token.accessToken,threadId);}
async function defaultOnReply({env,sequence,reply,replyAssertions=[]}){const company=await findCrmCompanyByDomain(env.DB,sequence.workspace_id,sequence.domain);if(!company)return;const contact=await env.DB.prepare('SELECT * FROM crm_contacts WHERE workspace_id=? AND company_id=? AND normalized_email=? AND archived_at IS NULL').bind(sequence.workspace_id,company.id,sequence.recipient).first();if(!contact||!await queuedRecipientCurrent(env,sequence))throw Error('Original CRM recipient changed');const context={workspaceId:sequence.workspace_id,userId:sequence.created_by,role:'owner',guard:async()=>{if(!await queuedRecipientCurrent(env,sequence))throw Error('Original CRM recipient changed');},messageAssertions:[...replyAssertions,messageRowAssertion(env.DB,'workspace_members','workspace_id=? AND user_id=?',[sequence.workspace_id,sequence.created_by],{role:'owner'}),messageRowAssertion(env.DB,'crm_companies','workspace_id=? AND id=?',[sequence.workspace_id,company.id],company),messageRowAssertion(env.DB,'crm_contacts','workspace_id=? AND id=?',[sequence.workspace_id,contact.id],contact)]};await appendCrmActivity(env.DB,context,{id:`auto-reply-${reply.gmailMessageId}`.replace(/[^A-Za-z0-9._:-]/g,'-').slice(0,128),companyId:company.id,type:reply.bounce?'email.bounced':'email.reply_received',channel:'gmail',direction:'inbound',subject:'',summary:reply.bounce?`Email to ${sequence.recipient} bounced. Follow-ups stopped; find a new address before sending again.`:reply.bodyText.slice(0,500),occurredAt:reply.receivedAt,metadata:{gmail_message_id:reply.gmailMessageId,gmail_thread_id:reply.gmailThreadId,category:reply.category,automation_sequence_id:sequence.id,...(reply.bounce?{bounced_recipient:sequence.recipient}:{})}});if(!reply.bounce)await setCrmPipelineStage(env.DB,context,company.id,'Replied');}
function pollDue(sequence,now){if(!sequence.last_polled_at)return true;const last=safeDate(sequence.last_polled_at);if(!last)return true;const interval=Math.max(60,Number(sequence.reply_poll_interval_minutes)||60);return now.getTime()-last.getTime()>=interval*60000;}

export async function pollOutreachReplies(env,{now=new Date(),limit=25,fetchThread=productionFetchThread,onReply=defaultOnReply}={}){
  const clock=safeDate(now)||new Date();const max=Math.max(1,Math.min(100,Number(limit)||25));const summary={considered:0,polled:0,replies:0,stopped:0,failed:0,skipped:0};
  const {results:sequences=[]}=await env.DB.prepare(`SELECT s.*,p.reply_poll_interval_minutes,q.gmail_message_id,q.gmail_thread_id,q.sent_at FROM outreach_automation_sequences s JOIN outreach_automation_policies p ON p.workspace_id=s.workspace_id JOIN outreach_automation_queue q ON q.sequence_id=s.id AND q.step_index=0 AND q.status='sent' WHERE s.status IN ('active','completed') AND q.gmail_message_id IS NOT NULL AND q.gmail_thread_id IS NOT NULL ORDER BY COALESCE(s.last_polled_at,'') ASC,s.created_at ASC LIMIT ?`).bind(max).all();
  for(const sequence of sequences){summary.considered++;if(!pollDue(sequence,clock)){summary.skipped++;continue;}try{
    const connection=await env.DB.prepare(`SELECT * FROM gmail_connections WHERE workspace_id=? AND status='connected'`).bind(sequence.workspace_id).first();if(!connection){summary.failed++;await audit(env,{workspaceId:sequence.workspace_id,userId:sequence.created_by,type:'outreach_automation.reply_poll_failed',entityId:sequence.id,metadata:{code:'gmail_not_connected'}});continue;}
    const thread=await fetchThread({env,connection,threadId:sequence.gmail_thread_id,sequence});summary.polled++;
    const {stopped,assertions}=await observeThread(env,{sequence,connection,thread,clock,summary,onReply});
    if(stopped)continue;await messageBatch(env,{},[env.DB.prepare(`UPDATE outreach_automation_sequences SET last_polled_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status IN ('active','completed')`).bind(clock.toISOString(),sequence.id)],assertions());
  }catch(cause){summary.failed++;await audit(env,{workspaceId:sequence.workspace_id,userId:sequence.created_by,type:'outreach_automation.reply_poll_failed',entityId:sequence.id,metadata:{error:String(cause?.message||cause).slice(0,160)}});}}
  return summary;
}

// Share the authoritative reply, opt-out and CRM transaction between periodic
// polling and the last read immediately before an automatic follow-up.
async function observeThread(env,{sequence,connection,thread,clock,summary,onReply}){
    const assertions=()=>[messageRowAssertion(env.DB,'gmail_connections','workspace_id=?',[sequence.workspace_id],Object.fromEntries(['workspace_id','user_id','google_email','encrypted_refresh_token','scopes','status'].map(key=>[key,connection[key]??null]))),messageRowAssertion(env.DB,'outreach_automation_sequences','id=? AND workspace_id=?',[sequence.id,sequence.workspace_id],{status:sequence.status,recipient:sequence.recipient,domain:sequence.domain,created_by:sequence.created_by,contact_identity:sequence.contact_identity})];
    await messageBatch(env,{},[],assertions());const replies=normalizeInboundReplies(thread,{sentMessageId:sequence.gmail_message_id,sentAt:sequence.sent_at,connectedEmail:connection.google_email});
    let stopped=false;
    for(const reply of replies){const id=`auto-reply-${sequence.id}-${String(reply.gmailMessageId||'').slice(0,80)}`;
      const {results:pending=[]}=await env.DB.prepare(`SELECT id FROM outreach_automation_queue WHERE sequence_id=? AND status IN ('queued','waiting_window','blocked_limit','failed') ORDER BY step_index`).bind(sequence.id).all();
      const writes=[env.DB.prepare(`INSERT OR IGNORE INTO outreach_automation_processed_replies(id,workspace_id,sequence_id,gmail_message_id,gmail_thread_id,sender_email,received_at,category) VALUES(?,?,?,?,?,?,?,?)`).bind(id,sequence.workspace_id,sequence.id,reply.gmailMessageId,reply.gmailThreadId,reply.senderEmail,reply.receivedAt,reply.category),env.DB.prepare(`UPDATE outreach_automation_sequences SET status='stopped_reply',stop_reason=?,replied_at=?,last_polled_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status IN ('active','completed')`).bind(reply.bounce?'bounced':'inbound_reply',reply.receivedAt,clock.toISOString(),sequence.id),env.DB.prepare(`UPDATE outreach_automation_queue SET status='cancelled_reply',last_error_code='inbound_reply',last_error_message='Pending automatic follow-up cancelled because an inbound reply was received',updated_at=CURRENT_TIMESTAMP WHERE sequence_id=? AND status IN ('queued','waiting_window','blocked_limit','failed')`).bind(sequence.id)];
      if(reply.category==='unsubscribe')writes.push(env.DB.prepare(`INSERT INTO outreach_contact_suppression(workspace_id,email,reason,source) VALUES(?,?,'unsubscribe',?) ON CONFLICT(workspace_id,email) DO UPDATE SET reason='unsubscribe',source=excluded.source,updated_at=CURRENT_TIMESTAMP`).bind(sequence.workspace_id,reply.senderEmail,`gmail_reply:${reply.gmailMessageId}`.slice(0,200)),env.DB.prepare(`UPDATE outreach_automation_queue SET status='skipped',last_error_code='contact_suppressed',updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND recipient=? AND sequence_id!=? AND status IN ('queued','waiting_window','blocked_limit','failed')`).bind(sequence.workspace_id,reply.senderEmail,sequence.id),env.DB.prepare(`UPDATE outreach_automation_sequences SET status='cancelled',stop_reason='contact_suppressed',updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND recipient=? AND id!=? AND status='active'`).bind(sequence.workspace_id,reply.senderEmail,sequence.id));
      const committed=await messageBatch(env,{},writes,assertions());const inserted=committed[assertions().length];stopped=true;summary.stopped++;if(Number(inserted?.meta?.changes||0)<1)break;summary.replies++;
      await audit(env,{workspaceId:sequence.workspace_id,userId:sequence.created_by,type:'outreach_automation.reply_stopped_sequence',entityId:sequence.id,metadata:{gmail_message_id:reply.gmailMessageId,gmail_thread_id:reply.gmailThreadId,category:reply.category,cancelled_queue_item_ids:pending.map(item=>item.id)}});
      try{await onReply({env,sequence,reply,replyAssertions:[assertions()[0],messageRowAssertion(env.DB,'outreach_automation_sequences','id=? AND workspace_id=?',[sequence.id,sequence.workspace_id],{status:'stopped_reply',recipient:sequence.recipient,domain:sequence.domain,created_by:sequence.created_by,contact_identity:sequence.contact_identity})]});}catch(cause){await audit(env,{workspaceId:sequence.workspace_id,userId:sequence.created_by,type:'outreach_automation.reply_crm_sync_failed',entityId:sequence.id,metadata:{gmail_message_id:reply.gmailMessageId,error:String(cause?.message||cause).slice(0,160)}});}
      // Mark the address only after the CRM activity is written: the CRM write checks that the recipient is still
      // the accepted, current contact, which a bounced status would fail (Codex review on #1206).
      if(reply.bounce)await markContactBounced(env.DB,sequence.workspace_id,sequence.recipient).catch(cause=>console.warn('Bounced contact status could not be saved',cause?.message||cause));
      break;
    }
    return {stopped,assertions};
}

// Periodic polling is bounded, can fail, and normally checks only the first
// thread. Check every prior accepted step (at most ten) before submitting.
export async function checkFollowupReplies(env,{sequence,connection,queue,accessToken}){
  const {results:prior=[]}=await env.DB.prepare(`SELECT q.gmail_message_id,q.gmail_thread_id,q.sent_at
    FROM outreach_automation_queue q JOIN gmail_messages m
      ON m.workspace_id=q.workspace_id AND m.idempotency_key=q.idempotency_key
      AND m.gmail_message_id=q.gmail_message_id AND m.gmail_thread_id=q.gmail_thread_id
      AND m.recipient=q.recipient AND m.status='sent'
    WHERE q.workspace_id=? AND q.sequence_id=? AND q.recipient=? AND q.step_index<?
      AND q.status='sent' ORDER BY q.step_index LIMIT 10`)
    .bind(sequence.workspace_id,sequence.id,sequence.recipient,queue.step_index).all();
  const hold=()=>{throw Object.assign(Error('Original Gmail thread could not be verified. Review before resuming.'),{code:'AUTHORIZATION_CHANGED'});};
  if(prior.length!==queue.step_index)hold();
  const threads=new Map(), signal=AbortSignal.timeout(10000);
  for(const previous of prior){
    const id=previous.gmail_thread_id;
    if(!id||!previous.gmail_message_id||!previous.sent_at||!safeDate(previous.sent_at))hold();
    if(!threads.has(id)){
      threads.set(id,await fetchGmailThread(accessToken,id,(url,init)=>fetch(url,{...init,signal})));
    }
    const thread=threads.get(id);
    if(thread?.id!==id||!Array.isArray(thread.messages)||!thread.messages.some(m=>m.id===previous.gmail_message_id))hold();
    const {stopped}=await observeThread(env,{sequence:{...sequence,...previous},connection,thread,
      clock:new Date(),summary:{stopped:0,replies:0},onReply:defaultOnReply});
    if(stopped)throw Object.assign(Error('A reply stopped this follow-up.'),{code:'INBOUND_REPLY'});
    // Attachments, empty replies or malformed headers can leave the classifier
    // without text. An unclassified incoming message still precludes a send.
    if(thread.messages.some(m=>m.id!==previous.gmail_message_id &&
      !m.labelIds?.includes('SENT') && !isDelayNotice(m)))hold();
  }
}
