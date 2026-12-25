import {
  messageBatch,
  messageSetAssertion,
  messageRowAssertion,
} from "./message-operation-authority.js";
import { normalizeEmail } from "./gmail.js";
import { validateEmailSubject, validateEmailContent } from "./email-content.js";
import {
  automaticGmailDeliveryEnabled,
  localClockParts,
} from "./outreach-automation.js";
import { policyFor } from "./outreach-automation-routes.js";
import { loadConfirmationLevel } from "./contact-confirmation-policy.js";
import Contact from "../../customer/contact-confirmation-policy.js";
import { currentPayload } from "./saved-flow-store.js";
import Studio from "../../customer/message-studio.js";
import { outboundEmailStopped } from "./outbound-email.js";
import { sha256 } from "./security.js";

export const fail = (message, status = 409) => {
  throw Object.assign(Error(message), { status });
};
const check = (ok, message) => {
  if (!ok) fail(message, 400);
};
const string = (v, n) => {
  check(typeof v === "string" && v.length <= n, "Invalid or oversized field");
  return v.trim();
};
const field = (v, n = 180) => {
  const a = string(v ?? "", n);
  check(!/[\r\n\x00]/.test(a), "Invalid field");
  return a;
};
const number = (n, min, max) => {
  check(
    Number.isInteger(n) && n >= min && n <= max,
    "Invalid sending quantity or delay",
  );
  return n;
};
export const stmt = (env, sql, ...params) =>
  env.DB.prepare(sql).bind(...params);
export const one = (env, ...args) => stmt(env, ...args).first();
export const all = async (env, ...args) =>
  (await stmt(env, ...args).all()).results;
export const connection = (e, w) =>
  one(
    e,
    "SELECT * FROM gmail_connections WHERE workspace_id=? AND status='connected'",
    w,
  );
export const binding = (c) =>
  sha256(
    JSON.stringify([
      c.workspace_id,
      c.user_id,
      c.google_email,
      c.scopes,
      c.encrypted_refresh_token,
    ]),
  );
export const allowed = (e, p) =>
  automaticGmailDeliveryEnabled(e) &&
  !outboundEmailStopped(e) &&
  p.mode === "automatic" &&
  p.enabled &&
  !p.paused &&
  !p.emergencyStop;
export function dayKey(date, p) {
  let { year, month, day } = localClockParts(date, p.timezone);
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}
function day(v) {
  check(
    /^\d{4}-\d\d-\d\d$/.test(v) &&
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 10) === v,
    "Choose a date",
  );
  return v;
}
// Facts that differ per person (their project, what they said at the stand) come from the list's own columns.
export const fieldKey = (k) =>
  String(k).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const BUILT_IN = ["firstname", "buyername", "buyercompany", "company", "role", "sender"];
function personFields(input) {
  const out = {};
  for (const [k, v] of Object.entries(input || {})) {
    const key = fieldKey(field(k, 60)),
      value = field(v, 500);
    if (!value) continue;
    check(
      key && !BUILT_IN.includes(key) && !Object.hasOwn(out, key),
      "Rename the list column " + k,
    );
    out[key] = value;
  }
  check(Object.keys(out).length <= 8, "Use up to 8 extra columns per person");
  return Object.keys(out).length ? { fields: out } : {};
}
function normalize(input, kind) {
  const name = field(input.name, 100),
    category = field(input.category, 80) || "Email";
  check(name, "Name your template or campaign");
  check(
    Array.isArray(input.steps) &&
      input.steps.length >= 1 &&
      input.steps.length <= 11,
    "Add 1–11 messages",
  );
  const steps = input.steps.map((m, i) => {
    const subject = field(m.subject, 500),
      body = string(m.body, 12000);
    check(subject && body, "Enter a subject and message for each step");
    return { subject, body, delay: i ? number(m.delay, 1, 365) : 0 };
  });
  if (kind === "template") return { name, category, steps };
  check(
    Array.isArray(input.people) &&
      input.people.length > 0 &&
      input.people.length <= 500,
    "Select 1–500 recipients",
  );
  const used = new Set();
  const people = input.people.map((r) => {
    const email = normalizeEmail(r.email);
    check(
      /^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email),
      "Check each recipient email",
    );
    check(!used.has(email), "Remove duplicate addresses before saving");
    used.add(email);
    return {
      email,
      name: field(r.name),
      company: field(r.company),
      role: field(r.role),
      contactId: field(r.contactId),
      ...personFields(r.fields),
    };
  });
  const targets = Object.entries(input.targets || {});
  check(targets.length <= 90, "Use up to 90 date overrides");
  return {
    name,
    category,
    steps,
    people,
    sender: field(input.sender, 100),
    start: day(input.start),
    daily: number(input.daily, 1, 500),
    targets: Object.fromEntries(
      targets.map(([k, v]) => [day(k), number(v, 0, 500)]),
    ),
  };
}
export function renderCopy(data, person, i) {
  const fields = {
    firstName: person.name.split(/\s+/)[0],
    buyerName: person.name,
    buyerCompany: person.company,
    company: person.company,
    role: person.role,
    sender: data.sender,
  };
  function fill(t) {
    const v = t.replace(/{{([^{}]+)}}/g, (_, k) => {
      const own = person.fields || {},
        key = fieldKey(k),
        value = Object.hasOwn(fields, k)
          ? fields[k]
          : Object.hasOwn(own, key)
            ? own[key]
            : "";
      if (!value)
        fail("Missing or unsupported field " + k + " for " + person.email);
      return value;
    });
    if (/{{|}}/.test(v)) fail("Unresolved message fields");
    return v;
  }
  const step = data.steps[i];
  return {
    subject: validateEmailSubject(fill(step.subject)),
    body: validateEmailContent({ body: fill(step.body) }).body,
  };
}
// One set of recipient rules at review and again immediately before dispatch.
export async function checkPeople(e, w, people) {
  const ids = JSON.stringify(people.map((p) => p.email));
  const query = `WITH list AS (SELECT value email FROM json_each(?))
 SELECT l.email,ct.*,c.company_name,c.normalized_domain,c.lifecycle_status,c.deleted_at,
 EXISTS(SELECT 1 FROM outreach_contact_suppression WHERE workspace_id=? AND email=l.email) suppressed,
 EXISTS(SELECT 1 FROM crm_companies WHERE workspace_id=? AND normalized_domain=substr(l.email,instr(l.email,'@')+1) AND (lifecycle_status IN ('archived','suppressed') OR deleted_at IS NOT NULL)) blocked
 FROM list l LEFT JOIN crm_contacts ct ON ct.workspace_id=? AND (ct.normalized_email=l.email OR lower(trim(ct.work_email))=l.email)
 LEFT JOIN crm_companies c ON c.workspace_id=ct.workspace_id AND c.id=ct.company_id`;
  const args = [ids, w, w, w];
  const rows = await all(e, query, ...args);
  const level = await loadConfirmationLevel(e, w);
  for (const p of people) {
    const matches = rows.filter((r) => r.email === p.email);
    const r = matches[0];
    if (!r || r.suppressed || r.blocked || matches.length !== 1)
      fail("Suppressed or conflicting address: " + p.email);
    if (p.contactId || r.id) {
      if (
        !r.id ||
        p.contactId !== r.id ||
        r.archived_at ||
        r.deleted_at ||
        ["archived", "suppressed"].includes(r.lifecycle_status) ||
        r.name !== p.name ||
        r.company_name !== p.company ||
        (r.title || "") !== p.role ||
        !Contact.accepted(r, r.normalized_domain, level)
      )
        fail("Select the current confirmed CRM record for " + p.email);
    }
  }
  // Pin the live CRM and suppression read set in the dispatch transaction.
  if (people.length === 1) return messageSetAssertion(e.DB, query, args, rows);
}
export async function usage(e, w, mailbox, p) {
  const row = await one(
    e,
    `SELECT (SELECT count(*) FROM outbound_slots WHERE workspace_id=? AND reserved>unixepoch()-86400) workspaceUsed,(SELECT count(*) FROM outbound_slots WHERE mailbox=? AND reserved>unixepoch()-86400) mailboxUsed`,
    w,
    mailbox,
  );
  return {
    ...row,
    available: Math.max(
      0,
      Math.min(
        p.workspaceDailyLimit - row.workspaceUsed,
        p.mailboxDailyLimit - row.mailboxUsed,
      ),
    ),
  };
}
export async function studio(e, ctx, method, b) {
  const w = ctx.workspaceId,
    owner = ctx.userId;
  const action = method === "GET" ? "library" : b.action;
  if (method !== "GET" && method !== "POST") fail("Method not allowed", 405);
  if (action === "library") {
    const policy = await policyFor(e, w),
      c = await connection(e, w),
      mailbox = c?.google_email || "";
    const items = await all(
      e,
      `SELECT v.id,v.name,v.kind,max(v.revision) revision,json_extract(v.data,'$.category') category,r.status,
 (SELECT sum(sent) FROM studio_jobs j WHERE j.workspace_id=v.workspace_id AND j.id=v.id) sent
 FROM studio_versions v LEFT JOIN studio_runs r ON r.workspace_id=v.workspace_id AND r.id=v.id WHERE v.workspace_id=? GROUP BY v.id ORDER BY v.rowid DESC`,
      w,
    );
    const ms = Studio.normalize(
      (await currentPayload(e, w))?.outreach?.messageStudio || {},
    );
    return {
      items,
      personal: Object.values(ms.myTemplates || {}).filter((t) => !t.deleted),
      policy,
      mailbox,
      enabled: allowed(e, policy),
      today: dayKey(new Date(), policy),
      usage: await usage(e, w, mailbox, policy),
    };
  }
  const id = field(b.id, 80) || crypto.randomUUID();
  const latest = await one(
    e,
    "SELECT * FROM studio_versions WHERE workspace_id=? AND id=? ORDER BY revision DESC LIMIT 1",
    w,
    id,
  );
  const run = await one(
    e,
    "SELECT * FROM studio_runs WHERE workspace_id=? AND id=?",
    w,
    id,
  );
  if (action === "open") {
    if (!latest) fail("Cannot find this record", 404);
    const row = b.version
      ? await one(
          e,
          "SELECT * FROM studio_versions WHERE workspace_id=? AND id=? AND revision=?",
          w,
          id,
          b.version,
        )
      : latest;
    if (!row) fail("Revision not found", 404);
    const jobs = run
      ? await all(
          e,
          "SELECT recipient,state,reason,due,sent FROM studio_jobs WHERE workspace_id=? AND id=? ORDER BY due",
          w,
          id,
        )
      : [];
    return {
      data: JSON.parse(row.data),
      id,
      revision: latest.revision,
      kind: latest.kind,
      status: run?.status,
      jobs,
    };
  }
  if (ctx.role !== "owner" && (action !== "save" || b.kind !== "template"))
    fail("Workspace owner required", 403);
  if ((latest?.revision || 0) !== b.revision)
    fail("A newer revision exists. Reopen or save a copy.");
  if (action === "save") {
    const kind = b.kind;
    check(
      ["template", "campaign"].includes(kind) &&
        (!latest || latest.kind === kind) &&
        (!b.id || latest),
      "Invalid record",
    );
    if (run) fail("Approved content is locked. Duplicate it to edit.");
    const data = normalize(b.data, kind),
      revision = b.revision + 1;
    const raw = JSON.stringify(data);
    check(
      new TextEncoder().encode(raw).length < 700000,
      "Split this large list into smaller campaigns",
    );
    await messageBatch(
      e,
      ctx,
      [
        stmt(
          e,
          "INSERT INTO studio_versions(workspace_id,id,revision,kind,name,data,author) VALUES(?,?,?,?,?,?,?)",
          w,
          id,
          revision,
          kind,
          data.name,
          raw,
          owner,
        ),
      ],
      [
        messageRowAssertion(
          e.DB,
          "studio_runs",
          "workspace_id=? AND id=?",
          [w, id],
          null,
        ),
      ],
    );
    return { id, revision, kind, data };
  }
  if (ctx.role !== "owner" || !latest || latest.kind !== "campaign")
    fail("Owner and saved campaign required", 403);
  if (["pause", "cancel", "resume"].includes(action)) {
    if (
      !run ||
      b.status !== run.status ||
      !["active", "paused"].includes(run.status) ||
      b.confirm !== true
    )
      fail("Reopen the campaign before changing delivery.");
    const state = { pause: "paused", resume: "active", cancel: "cancelled" }[
      action
    ];
    const writes = [
      stmt(
        e,
        "UPDATE studio_runs SET status=? WHERE workspace_id=? AND id=?",
        state,
        w,
        id,
      ),
    ];
    if (action === "cancel")
      writes.push(
        stmt(
          e,
          "UPDATE studio_jobs SET state='cancelled' WHERE workspace_id=? AND id=? AND state='queued'",
          w,
          id,
        ),
      );
    await messageBatch(e, ctx, writes, [
      messageRowAssertion(
        e.DB,
        "studio_runs",
        "workspace_id=? AND id=?",
        [w, id],
        run,
      ),
    ]);
    return { status: state };
  }
  if (run || !["review", "launch"].includes(action))
    fail("This campaign cannot be launched again");
  const data = JSON.parse(latest.data),
    p = await policyFor(e, w),
    c = await connection(e, w);
  if (!c || c.user_id !== owner)
    fail("Connect your own Gmail account in Delivery first.");
  const scopes = c.scopes.split(/\s+/);
  if (
    !scopes.includes("https://www.googleapis.com/auth/gmail.send") ||
    (data.steps.length > 1 &&
      !scopes.includes("https://www.googleapis.com/auth/gmail.readonly"))
  )
    fail("Reconnect Gmail with sending and reply access in Delivery.");
  if (data.steps.length - 1 > p.maxFollowups)
    fail("Your sequence exceeds the follow-up limit in Delivery.");
  await checkPeople(e, w, data.people);
  if (data.people.some((r) => r.email === c.google_email.toLowerCase()))
    fail("Remove your sending address from the audience.");
  const copies = data.people.map((r) => ({
    email: r.email,
    steps: data.steps.map((_, i) => renderCopy(data, r, i)),
  }));
  const snapshot = await one(
    e,
    "SELECT * FROM outreach_automation_policies WHERE workspace_id=?",
    w,
  );
  if (JSON.stringify(p) !== JSON.stringify(await policyFor(e, w)))
    fail("Delivery settings changed.");
  const token = await sha256(
    JSON.stringify([
      id,
      latest.revision,
      latest.data,
      await binding(c),
      p,
      owner,
    ]),
  );
  const external = data.people.some((r) => !r.contactId);
  if (action === "review")
    return {
      copies,
      token,
      external,
      mailbox: c.google_email,
      enabled: allowed(e, p),
      policy: p,
    };
  if (
    !allowed(e, p) ||
    b.token !== token ||
    b.confirm !== true ||
    (external && b.confirmCustomers !== true)
  )
    fail("Review delivery permissions, mailbox and this exact version again.");
  const writes = [
    stmt(
      e,
      "INSERT INTO studio_runs(workspace_id,id,revision,owner,mailbox,binding,approval_token,external_confirmed,timezone,status) VALUES(?,?,?,?,?,?,?,?,?,'active')",
      w,
      id,
      latest.revision,
      owner,
      c.google_email,
      await binding(c),
      token,
      external ? 1 : 0,
      p.timezone,
    ),
    stmt(
      e,
      `INSERT INTO studio_jobs(workspace_id,id,recipient,due) SELECT ?,?,value,? FROM json_each(?)`,
      w,
      id,
      data.start,
      JSON.stringify(data.people.map((p) => p.email)),
    ),
  ];
  await messageBatch(e, ctx, writes, [
    messageRowAssertion(
      e.DB,
      "outreach_automation_policies",
      "workspace_id=?",
      [w],
      snapshot,
    ),
    messageRowAssertion(e.DB, "gmail_connections", "workspace_id=?", [w], c),
    messageRowAssertion(
      e.DB,
      "studio_versions",
      "workspace_id=? AND id=? AND revision>?",
      [w, id, latest.revision],
      null,
    ),
  ]);
  return { status: "active", count: data.people.length };
}
