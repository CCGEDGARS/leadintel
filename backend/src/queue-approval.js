import {sha256} from './security.js';

// Bind the approved text, HTML, sender, authority and root delivery key once.
// Scheduling, polling, retries and acceptance bookkeeping may change separately.
// Only the digest is stored, never message text or mailbox credentials.
export function approvalMaterial(sequence, initial, mailbox) {
  return JSON.stringify([
    'queue-approval-v1', sequence.workspace_id, sequence.id, sequence.created_by,
    sequence.workflow_run_id, sequence.workflow_revision, sequence.approved_at,
    sequence.source_package_key, sequence.domain, sequence.contact_identity,
    sequence.recipient, sequence.initial_subject, sequence.initial_body, initial.html_body || '',
    sequence.followup_body || '', sequence.followup_html_body || '',
    initial.id, initial.idempotency_key, mailbox.workspace_id, mailbox.user_id,
    mailbox.google_email, mailbox.scopes, mailbox.encrypted_refresh_token
  ]);
}

export async function approvalReceipt(env, sequence, initial, mailbox, authority) {
  const digest = await sha256(approvalMaterial(sequence, initial, mailbox));
  // In the same batch, under the same lease as the sequence insert. An old
  // sequence or a competing enqueue must never be given a replacement receipt.
  return env.DB.prepare(`INSERT INTO audit_events(id,workspace_id,user_id,event_type,entity_type,entity_id,metadata_json)
    SELECT ?,?,?,'outreach.queue_approved','outreach_sequence',?,?
    WHERE NOT EXISTS (SELECT 1 FROM outreach_automation_sequences WHERE id=?)
    ${authority ? 'AND ('+authority.sql+')' : ''}`)
    .bind('queue-approval:'+sequence.id, sequence.workspace_id, sequence.created_by, sequence.id,
      JSON.stringify({version:1,digest}), sequence.id, ...(authority?.args || []));
}

export async function approvedQueueCurrent(env, claimed, sequence, mailbox) {
  const row = await env.DB.prepare(`SELECT q.*, a.metadata_json, root.id root_id,
      root.idempotency_key root_key, root.html_body root_html
    FROM outreach_automation_queue q
    JOIN outreach_automation_sequences s ON s.workspace_id=q.workspace_id AND s.id=q.sequence_id
      AND s.status='active' AND s.replied_at IS NULL AND s.stop_reason='' AND s.approved_at=?
      AND s.recipient=q.recipient AND s.initial_subject=q.subject
    JOIN workspace_members owner ON owner.workspace_id=q.workspace_id AND owner.user_id=s.created_by
      AND owner.role='owner'
    JOIN outreach_automation_policies p ON p.workspace_id=q.workspace_id AND p.mode='automatic'
      AND p.enabled=1 AND p.paused=0 AND p.emergency_stop=0 AND p.max_followups>=q.step_index
    JOIN outreach_automation_queue root ON root.workspace_id=q.workspace_id
      AND root.sequence_id=q.sequence_id AND root.step_index=0
    JOIN audit_events a ON a.workspace_id=q.workspace_id AND a.entity_id=q.sequence_id
      AND a.event_type='outreach.queue_approved' AND a.entity_type='outreach_sequence'
      AND a.id='queue-approval:'||q.sequence_id AND a.user_id=?
    WHERE q.id=? AND q.workspace_id=? AND q.sequence_id=? AND q.status='sending'
      AND NOT EXISTS (SELECT 1 FROM outreach_contact_suppression opt WHERE opt.workspace_id=q.workspace_id AND opt.email=q.recipient)
      AND (SELECT COUNT(*) FROM outreach_automation_queue prior WHERE prior.workspace_id=q.workspace_id
        AND prior.sequence_id=q.sequence_id AND prior.step_index<q.step_index AND prior.status='sent')=q.step_index`)
    .bind(sequence.approved_at, sequence.created_by, claimed.id, sequence.workspace_id, sequence.id).first();
  if (!row || sequence.status !== 'active' || sequence.replied_at || sequence.stop_reason ||
      !Number.isFinite(Date.parse(sequence.approved_at)) ||
      sequence.workspace_id !== mailbox.workspace_id ||
      sequence.gmail_connection_workspace_id !== mailbox.workspace_id ||
      row.gmail_connection_workspace_id !== mailbox.workspace_id ||
      row.recipient !== sequence.recipient || row.subject !== sequence.initial_subject ||
      !Number.isInteger(row.step_index) || row.step_index < 0) return false;

  const fields = ['workspace_id','sequence_id','gmail_connection_workspace_id','step_index',
    'recipient','subject','body','html_body','idempotency_key','attempt_count'];
  if (fields.some(field => row[field] !== claimed[field])) return false;
  if (row.step_index === 0) {
    if (row.id !== row.root_id || row.body !== sequence.initial_body) return false;
  } else if (!sequence.followup_body || row.body !== sequence.followup_body ||
      (row.html_body || '') !== (sequence.followup_html_body || '') ||
      row.idempotency_key !== row.root_key+':followup:'+row.step_index) return false;

  const initial = {id:row.root_id,idempotency_key:row.root_key,html_body:row.root_html};
  let receipt;
  try { receipt = JSON.parse(row.metadata_json); } catch { return false; }
  return receipt?.version === 1 && receipt.digest === await sha256(approvalMaterial(sequence,initial,mailbox));
}
