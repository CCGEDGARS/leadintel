import {normalizeEmail} from './gmail.js';

export async function isContactSuppressed(db,workspaceId,address){
  const email=normalizeEmail(address);
  if(!email||!workspaceId)return false;
  const row=await db.prepare('SELECT email FROM outreach_contact_suppression WHERE workspace_id=? AND email=?').bind(workspaceId,email).first();
  return Boolean(row);
}

export async function suppressContact(db,workspaceId,address,{reason='manual',source=''}={}){
  const email=normalizeEmail(address);
  if(!workspaceId||!email)throw new Error('A valid contact email and workspace are required');
  if(!['unsubscribe','manual','objection'].includes(reason))throw new Error('Invalid suppression reason');
  await db.prepare(`INSERT INTO outreach_contact_suppression(workspace_id,email,reason,source) VALUES(?,?,?,?) ON CONFLICT(workspace_id,email) DO UPDATE SET reason=CASE WHEN outreach_contact_suppression.reason='unsubscribe' THEN 'unsubscribe' ELSE excluded.reason END,source=excluded.source,updated_at=CURRENT_TIMESTAMP`).bind(workspaceId,email,reason,String(source).slice(0,200)).run();
  await db.batch([
    db.prepare(`UPDATE outreach_automation_queue SET status='skipped',last_error_code='contact_suppressed',last_error_message='Contact is on the workspace do-not-contact list',updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND recipient=? AND status IN ('queued','waiting_window','blocked_limit','failed')`).bind(workspaceId,email),
    db.prepare(`UPDATE outreach_automation_sequences SET status='cancelled',stop_reason='contact_suppressed',updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND recipient=? AND status='active'`).bind(workspaceId,email)
  ]);
  return email;
}

// A reply the user records by hand in Delivery is as binding as one read from the mailbox: when it is an
// opt-out, the exact recipient joins the do-not-contact list in the same request (audit 7 Dec 2026, finding 1).
export async function suppressRecordedOptOut(db,workspaceId,activity){
  const type=String(activity?.type||activity?.activity_type||''),metadata=activity?.metadata||{};
  if(type!=='email.reply_received'||String(metadata.category||'')!=='unsubscribe')return '';
  const email=normalizeEmail(metadata.recipient);if(!email)return '';
  return suppressContact(db,workspaceId,email,{reason:'unsubscribe',source:'manual_reply:'+String(metadata.reply_id||activity.id||'').slice(0,120)});
}

// A bounce proves the address is dead. Mark every CRM contact holding it so campaign sends, Send all and
// automation skip it and the buyer card asks for a new email (audit 7 Dec 2026, finding 2).
export async function markContactBounced(db,workspaceId,address){
  const email=normalizeEmail(address);if(!workspaceId||!email)return 0;
  const result=await db.prepare("UPDATE crm_contacts SET email_status='bounced',updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND normalized_email=? AND COALESCE(email_status,'')<>'bounced'").bind(workspaceId,email).run();
  return Number(result?.meta?.changes||0);
}
// A one-off Delivery send to an address that already bounced cannot arrive and hurts the mailbox's reputation.
export async function isContactBounced(db,workspaceId,address){
  const email=normalizeEmail(address);if(!workspaceId||!email)return false;
  return Boolean(await db.prepare("SELECT 1 FROM crm_contacts WHERE workspace_id=? AND normalized_email=? AND archived_at IS NULL AND LOWER(COALESCE(email_status,''))='bounced' LIMIT 1").bind(workspaceId,email).first());
}
export const DEAD_EMAIL_STATUSES=Object.freeze(['invalid','undeliverable','bounced','rejected','suppressed']);
