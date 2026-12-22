import {
  one,
  all,
  stmt,
  allowed,
  connection,
  binding,
  checkPeople,
  dayKey,
  renderCopy,
  usage,
} from "./campaign-studio.js";
import {
  automaticGmailDeliveryEnabled,
  isWithinSendWindow,
} from "./outreach-automation.js";
import { policyFor } from "./outreach-automation-routes.js";
import {
  outboundEmailStopped,
  outboundRecipientAllowed,
} from "./outbound-email.js";
import {
  buildMimeMessage,
  fetchGmailThread,
  sendGmailMessage,
  normalizeInboundReplies,
} from "./gmail.js";
import { productionAccess } from "./gmail-test-send.js";
import { messageRowAssertion } from "./message-operation-authority.js";
import { verifiedConversationMeeting } from "./conversation-workflows.js";
import { suppressContact } from "./contact-suppression.js";
import { appendCrmActivity } from "./crm.js";
import { sha256 } from "./security.js";

function after(day, p, delay) {
  const d = new Date(day);
  while (delay > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (p.workingDays.includes(d.getUTCDay() || 7)) delay--;
  }
  return d.toISOString().slice(0, 10);
}
const bounded = (url, options) =>
  fetch(url, { ...options, signal: AbortSignal.timeout(20000) });
const condition = "workspace_id=? AND id=? AND recipient=? AND step=?";
async function dispatch(e, job, clock) {
  const { workspace_id: w, id, recipient, step } = job,
    key = [w, id, recipient, step],
    db = e.DB;
  const finish = async (state, reason) => {
    await stmt(
      e,
      "UPDATE studio_jobs SET state=?,reason=?,updated_at=CURRENT_TIMESTAMP WHERE " +
        condition +
        " AND state='queued'",
      state,
      reason,
      ...key,
    ).run();
    return state;
  };
  const run = await one(
    e,
    "SELECT * FROM studio_runs WHERE workspace_id=? AND id=?",
    w,
    id,
  );
  if (run?.status !== "active") return "paused";
  const source = await one(
    e,
    "SELECT * FROM studio_versions WHERE workspace_id=? AND id=? AND revision=?",
    w,
    id,
    run.revision,
  );
  const data = JSON.parse(source.data),
    person = data.people.find((r) => r.email === recipient);
  const c = await connection(e, w),
    p = await policyFor(e, w),
    today = dayKey(clock(), p);
  if (!allowed(e, p) || !isWithinSendWindow(p, clock()) || job.due > today)
    return "waiting";
  if (
    !c ||
    (await binding(c)) !== run.binding ||
    c.user_id !== run.owner ||
    !person ||
    (!person.contactId && !run.external_confirmed) ||
    run.timezone !== p.timezone ||
    step > p.maxFollowups
  )
    return finish("held", "Sender, recipient or permissions changed");
  const perDay = data.targets[today] ?? data.daily;
  if (!perDay || !(await usage(e, w, c.google_email, p)).available)
    return "limit";
  if (
    (
      await one(
        e,
        "SELECT count(*) n FROM studio_receipts WHERE workspace_id=? AND id=? AND day=?",
        w,
        id,
        today,
      )
    ).n >= perDay
  )
    return "limit";
  const previous = await all(
    e,
    `SELECT m.* FROM studio_receipts r JOIN gmail_messages m ON m.workspace_id=r.workspace_id AND m.id=r.message_id WHERE r.workspace_id=? AND r.id=? AND r.recipient=? AND m.status='sent' ORDER BY r.step`,
    w,
    id,
    recipient,
  );
  if (previous.length !== step)
    return finish("held", "Check earlier delivery receipts");
  const owner = await one(
    e,
    "SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=? AND role='owner'",
    w,
    run.owner,
  );
  if (!owner) return finish("held", "Owner access changed");
  const conflict = await one(
    e,
    `SELECT 1 WHERE EXISTS(SELECT 1 FROM outreach_automation_sequences WHERE workspace_id=? AND recipient=? AND status='active') OR EXISTS(SELECT 1 FROM monitoring_messages WHERE workspace_id=? AND recipient=? AND status IN ('approved','sending','ambiguous')) OR EXISTS(SELECT 1 FROM conversation_plans p JOIN gmail_messages m ON m.id=p.message_id WHERE p.workspace_id=? AND m.recipient=? AND p.status='active') OR EXISTS(SELECT 1 FROM gmail_messages m WHERE m.workspace_id=? AND m.recipient=? AND m.status IN ('sending','sent') AND datetime(COALESCE(m.sent_at,m.created_at))>=datetime(?) AND NOT EXISTS(SELECT 1 FROM studio_receipts r WHERE r.message_id=m.id AND r.id=? AND r.workspace_id=m.workspace_id))`,
    w,
    recipient,
    w,
    recipient,
    w,
    recipient,
    w,
    recipient,
    run.approved_at,
    id,
  );
  if (conflict) return finish("held", "Review overlapping outreach");
  try {
    await checkPeople(e, w, [person]);
  } catch (err) {
    if (err.status === 409) return finish("held", err.message);
    throw err;
  }
  const { accessToken } = await productionAccess(e, c);
  const copy = renderCopy(data, person, step);
  let threadId,
    headers = "";
  const threads = new Set();
  for (const m of previous) {
    if (await verifiedConversationMeeting(e, m))
      return finish("stopped", "Meeting recorded");
    if (!m.gmail_thread_id) return finish("held", "Missing Gmail thread");
    if (threads.has(m.gmail_thread_id)) continue;
    threads.add(m.gmail_thread_id);
    const thread = await fetchGmailThread(
      accessToken,
      m.gmail_thread_id,
      bounded,
    );
    const original = thread.messages?.find((x) => x.id === m.gmail_message_id);
    if (!original) return finish("held", "Original Gmail message missing");
    const replies = normalizeInboundReplies(thread, {
      sentMessageId: m.gmail_message_id,
      sentAt: m.sent_at,
      connectedEmail: c.google_email,
    });
    if (replies.some((r) => r.category === "unsubscribe"))
      await suppressContact(db, w, recipient, {
        reason: "unsubscribe",
        source: "campaign",
      });
    if (
      replies.length ||
      thread.messages.some(
        (x) => !previous.some((v) => v.gmail_message_id === x.id),
      )
    )
      return finish("stopped", "Gmail thread changed or received a reply");
    const rfc = original.payload?.headers?.find(
      (h) => h.name.toLowerCase() === "message-id",
    )?.value;
    if (m.subject === copy.subject && /^<[^<>\r\n]+>$/.test(rfc)) {
      threadId = m.gmail_thread_id;
      headers = "In-Reply-To: " + rfc + "\r\nReferences: " + rfc + "\r\n";
    }
  }
  const mime =
    headers +
    buildMimeMessage({ from: c.google_email, to: recipient, ...copy });
  const mid = "studio-" + (await sha256(JSON.stringify(key)));
  const current = await one(
    e,
    "SELECT * FROM outreach_automation_policies WHERE workspace_id=?",
    w,
  );
  if (
    !current ||
    JSON.stringify(p) !== JSON.stringify(await policyFor(e, w)) ||
    !allowed(e, p) ||
    dayKey(clock(), p) !== today ||
    !isWithinSendWindow(p, clock())
  )
    return "waiting";
  // Test-only recipient lock: the job stays queued and resumes once the lock is off.
  if (!outboundRecipientAllowed(e, recipient)) return "waiting";
  const recipientCheck = await checkPeople(e, w, [person]);
  const checks = [
    recipientCheck,
    messageRowAssertion(
      db,
      "studio_versions",
      "workspace_id=? AND id=? AND revision=?",
      [w, id, run.revision],
      source,
    ),
    messageRowAssertion(db, "studio_jobs", condition, key, job),
    messageRowAssertion(
      db,
      "studio_runs",
      "workspace_id=? AND id=?",
      [w, id],
      run,
    ),
    messageRowAssertion(
      db,
      "workspace_members",
      "workspace_id=? AND user_id=?",
      [w, run.owner],
      owner,
    ),
    messageRowAssertion(db, "gmail_connections", "workspace_id=?", [w], c),
    messageRowAssertion(
      db,
      "outreach_automation_policies",
      "workspace_id=?",
      [w],
      current,
    ),
    messageRowAssertion(
      db,
      "outreach_contact_suppression",
      "workspace_id=? AND email=?",
      [w, recipient],
      null,
    ),
    stmt(
      e,
      `SELECT CASE WHEN (SELECT count(*) FROM studio_receipts WHERE workspace_id=? AND id=? AND day=?)<? AND NOT EXISTS(SELECT 1 FROM gmail_messages WHERE workspace_id=? AND (status='sending' OR (status='sent' AND datetime(sent_at)>datetime(?)))) AND NOT EXISTS(SELECT 1 FROM microsoft_mail_messages WHERE workspace_id=? AND status='sending') AND NOT EXISTS(SELECT 1 FROM conversation_mailbox_locks WHERE workspace_id=? AND datetime(expires_at)>datetime('now')) THEN 1 ELSE json('busy') END`,
      w,
      id,
      today,
      perDay,
      w,
      new Date(clock().getTime() - p.minDelayMinutes * 60000).toISOString(),
      w,
      w,
    ),
  ];
  try {
    await db.batch([
      ...checks,
      stmt(
        e,
        "UPDATE studio_jobs SET state='sending',updated_at=CURRENT_TIMESTAMP WHERE " +
          condition,
        ...key,
      ),
      stmt(
        e,
        "INSERT INTO studio_receipts(workspace_id,id,recipient,step,message_id,day) VALUES(?,?,?,?,?,?)",
        ...key,
        mid,
        today,
      ),
      stmt(
        e,
        "INSERT INTO gmail_messages(id,workspace_id,idempotency_key,domain,recipient,subject,sent_by,status) VALUES(?,?,?,?,?,?,?,'sending')",
        mid,
        w,
        mid,
        recipient.split("@")[1],
        recipient,
        copy.subject,
        run.owner,
      ),
    ]);
  } catch (err) {
    if (
      /malformed JSON|OUTBOUND_DAILY_LIMIT|UNIQUE constraint/.test(err.message)
    )
      return "waiting";
    throw err;
  }
  let sent;
  try {
    if (outboundEmailStopped(e)) throw Error("Delivery stopped");
    sent = await sendGmailMessage(accessToken, mime, bounded, threadId);
  } catch (err) {
    const rejected = err.deliveryRejected === true;
    await db.batch([
      stmt(
        e,
        "UPDATE studio_jobs SET state=?,reason=? WHERE workspace_id=? AND id=? AND recipient=? AND step=? AND state='sending'",
        rejected ? "held" : "unknown",
        rejected
          ? "Gmail rejected delivery"
          : "Check Gmail Sent before taking any action",
        ...key,
      ),
      ...(rejected
        ? [stmt(e, "UPDATE gmail_messages SET status='failed' WHERE workspace_id=? AND id=? AND status='sending'", w, mid)]
        : []),
    ]);
    return rejected ? "held" : "unknown";
  }
  const stamp = clock(),
    next = data.steps[step + 1],
    due = next ? after(dayKey(stamp, p), p, next.delay) : today;
  await db.batch([
    stmt(
      e,
      "UPDATE gmail_messages SET status='sent',sent_at=?,gmail_message_id=?,gmail_thread_id=? WHERE workspace_id=? AND id=?",
      stamp.toISOString(),
      sent.id,
      sent.threadId,
      w,
      mid,
    ),
    stmt(
      e,
      `UPDATE studio_jobs SET sent=sent+1,step=step+1,state=CASE WHEN EXISTS(SELECT 1 FROM studio_runs WHERE workspace_id=? AND id=? AND status='cancelled') THEN 'cancelled' ELSE ? END,due=?,reason=NULL,updated_at=CURRENT_TIMESTAMP WHERE ` +
        condition,
      w,
      id,
      next ? "queued" : "sent",
      due,
      ...key,
    ),
  ]);
  if (person.contactId) {
    const crm = await one(
      e,
      "SELECT company_id FROM crm_contacts WHERE workspace_id=? AND id=? AND normalized_email=?",
      w,
      person.contactId,
      recipient,
    );
    if (crm)
      try {
        await appendCrmActivity(
          db,
          { workspaceId: w, userId: run.owner, role: "owner" },
          {
            id: mid,
            companyId: crm.company_id,
            contactId: person.contactId,
            type: "email.sent",
            channel: "gmail",
            direction: "outbound",
            subject: copy.subject,
            summary: "Campaign " + data.name,
            metadata: {
              gmail_message_id: sent.id,
              gmail_thread_id: sent.threadId,
              campaign_id: id,
            },
          },
        );
      } catch {
        await stmt(
          e,
          "UPDATE studio_jobs SET reason='Sent. Check CRM synchronisation.' WHERE workspace_id=? AND id=? AND recipient=?",
          w,
          id,
          recipient,
        ).run();
      }
  }
  return "sent";
}

export async function runStudio(e, { now = new Date(), limit = 5 } = {}) {
  if (!automaticGmailDeliveryEnabled(e) || outboundEmailStopped(e)) return [];
  const start = Date.now(),
    clock = () => new Date(now.getTime() + Date.now() - start);
  await stmt(
    e,
    "UPDATE studio_jobs SET state='unknown',reason='Interrupted. Review Gmail Sent.' WHERE state='sending' AND updated_at<datetime('now','-15 minutes') AND EXISTS (SELECT 1 FROM studio_runs r WHERE r.workspace_id=studio_jobs.workspace_id AND r.id=studio_jobs.id AND r.revision IS NOT NULL)",
  ).run();
  const rows = await all(
    e,
    `SELECT * FROM (SELECT j.*,row_number() OVER(PARTITION BY j.workspace_id ORDER BY j.updated_at,j.step DESC,j.due,j.recipient) pos FROM studio_jobs j JOIN studio_runs r ON r.workspace_id=j.workspace_id AND r.id=j.id WHERE j.state='queued' AND r.status='active' AND j.due<=?) WHERE pos=1 ORDER BY updated_at LIMIT ?`,
    new Date(+now + 86400000).toISOString().slice(0, 10),
    limit,
  );
  const results = [];
  for (const { pos, ...job } of rows) {
    const key = [job.workspace_id, job.id, job.recipient, job.step];
    try {
      const result = await dispatch(e, job, clock);
      results.push(result);
      if (["waiting", "limit"].includes(result))
        await stmt(
          e,
          "UPDATE studio_jobs SET updated_at=CURRENT_TIMESTAMP,reason=? WHERE " +
            condition +
            " AND state='queued'",
          result,
          ...key,
        ).run();
    } catch {
      await stmt(
        e,
        "UPDATE studio_jobs SET state=CASE WHEN state='sending' THEN 'unknown' ELSE 'held' END,reason='Review mailbox, permission and recipient before retrying' WHERE " +
          condition +
          " AND state IN ('sending','queued')",
        ...key,
      ).run();
      results.push("held");
    }
    await stmt(
      e,
      "UPDATE studio_runs SET status='finished' WHERE workspace_id=? AND id=? AND status='active' AND NOT EXISTS(SELECT 1 FROM studio_jobs WHERE workspace_id=? AND id=? AND state IN ('queued','sending','unknown'))",
      job.workspace_id,
      job.id,
      job.workspace_id,
      job.id,
    ).run();
  }
  return results;
}
