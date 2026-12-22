// Step 6 Messages hub: one read-only summary of the four kinds of outreach
// (automatic responses to triggers, event outreach, campaigns, follow-ups) so the
// hub can show what is set up and what waits for review. Counts only; no
// message text, addresses or recipients leave this function.
import {automaticGmailDeliveryEnabled} from './outreach-automation.js';
import {outboundRecipientLocked, outboundTestRecipients} from './outbound-email.js';

const count = async (env, sql, ...args) => Number((await env.DB.prepare(sql).bind(...args).first())?.n || 0);
const safe = async (fn) => { try { return await fn(); } catch { return null; } };

export async function messagesHubSummary(env, workspaceId) {
  const w = workspaceId;
  const triggers = await safe(async () => ({
    monitors: await count(env, 'SELECT COUNT(*) n FROM monitoring_monitors WHERE workspace_id=? AND archived=0', w),
    active: await count(env, 'SELECT COUNT(*) n FROM monitoring_monitors WHERE workspace_id=? AND archived=0 AND enabled=1', w),
    automatic: await count(env, "SELECT COUNT(*) n FROM monitoring_monitors WHERE workspace_id=? AND archived=0 AND json_extract(workflow_json,'$.messageMode')='automatic'", w),
    newFindings: await count(env, "SELECT COUNT(*) n FROM monitoring_findings WHERE workspace_id=? AND status='new'", w),
    draftsToReview: await count(env, "SELECT COUNT(*) n FROM monitoring_messages WHERE workspace_id=? AND status IN ('draft','held','ambiguous')", w),
    sent: await count(env, "SELECT COUNT(*) n FROM monitoring_messages WHERE workspace_id=? AND status IN ('sent','replied')", w),
  }));
  const campaigns = await safe(async () => ({
    buyerCampaigns: await count(env, 'SELECT COUNT(*) n FROM email_campaigns WHERE workspace_id=?', w),
    studioTemplates: await count(env, "SELECT COUNT(DISTINCT id) n FROM studio_versions WHERE workspace_id=? AND kind='template'", w),
    studioCampaigns: await count(env, "SELECT COUNT(DISTINCT id) n FROM studio_versions WHERE workspace_id=? AND kind='campaign'", w),
    running: await count(env, "SELECT COUNT(*) n FROM studio_runs WHERE workspace_id=? AND status='active'", w),
  }));
  const followUps = await safe(async () => ({
    presets: await count(env, 'SELECT COUNT(*) n FROM conversation_workflows WHERE workspace_id=? AND active=1 AND deleted_at IS NULL', w),
    activePlans: await count(env, "SELECT COUNT(*) n FROM conversation_plans WHERE workspace_id=? AND status='active'", w),
    sentEmails: await count(env, "SELECT COUNT(*) n FROM gmail_messages WHERE workspace_id=? AND status='sent'", w),
    replies: await count(env, 'SELECT COUNT(*) n FROM gmail_replies WHERE workspace_id=?', w),
  }));
  const locked = outboundRecipientLocked(env);
  return {
    triggers, campaigns, followUps,
    delivery: {
      automatic: automaticGmailDeliveryEnabled(env),
      testOnly: locked,
      testRecipients: locked ? outboundTestRecipients(env).size : 0,
    },
  };
}
