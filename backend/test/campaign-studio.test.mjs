import test from "node:test";
import assert from "node:assert/strict";
import { step7Fixture } from "./step7-journey-fixture.mjs";
import { workspaceId as w, sessionToken } from "./step5-journey-fixture.mjs";
import app from "../src/app.js";
import { runOutreachAutomation } from "../src/outreach-automation-runner.js";
import { runStudio } from "../src/studio-delivery.js";
import { storageDb } from "./workspace-storage-fixture.mjs";

const first = new Date("2027-01-11T08:00:00Z"),
  later = new Date("2027-01-12T08:00:00Z");
const sample = {
  name: "Trial",
  sender: "Robin",
  steps: [
    { subject: "Hi {{firstName}}", body: "Hello {{firstName}},\nRobin" },
    { subject: "Next", body: "Another note for {{company}}.\nRobin", delay: 1 },
  ],
  daily: 1,
  start: "2027-01-11",
  people: [
    { name: "Lisa Demo", email: "lisa@sample.example", company: "Sample" },
  ],
};
async function setup(t) {
  let reply = false;
  const f = await step7Fixture({
    activated: true,
    additionalFetch: async (input) => {
      if (String(input).includes("/threads/"))
        return Response.json({
          messages: [
            { id: "controlled-message-1" },
            ...(reply ? [{ id: "inbound" }] : []),
          ],
        });
    },
  });
  t.after(() => f.close());
  f.env.AUTOMATIC_GMAIL_DELIVERY_MODE = "enabled";
  f.DB.raw.exec(
    "UPDATE gmail_connections SET scopes=scopes||' https://www.googleapis.com/auth/gmail.readonly';INSERT INTO outreach_automation_policies(workspace_id,enabled,mode) VALUES('storage-w1',1,'automatic')",
  );
  async function api(b, status = 200, ws = w) {
    const response = await fetch(
      f.origin + "/api/email-campaigns/studio?workspace_id=" + ws,
      {
        method: b ? "POST" : "GET",
        headers: {
          Cookie: "leadintel_session=" + sessionToken,
          "Content-Type": "application/json",
        },
        body: b ? JSON.stringify(b) : undefined,
      },
    );
    const j = await response.json();
    assert.equal(response.status, status, JSON.stringify(j).slice(0, 200));
    return j;
  }
  async function start(data = sample) {
    const v = await api({
      action: "save",
      revision: 0,
      kind: "campaign",
      data,
    });
    const review = await api({ ...v, action: "review" });
    const launch = {
      ...v,
      action: "launch",
      token: review.token,
      confirmCustomers: true,
      confirm: true,
    };
    await api({ ...launch, confirmCustomers: false }, 409);
    await api(launch);
    await api(launch, 409);
    return v;
  }
  return { ...f, api, start, reply: () => (reply = true) };
}
test("versioned templates, workspace isolation, stale writes and snapshot approval", async (t) => {
  const f = await setup(t),
    api = f.api;
  const v = await api({
    action: "save",
    kind: "template",
    revision: 0,
    data: sample,
  });
  assert.equal(v.data.people, undefined);
  const edited = await api({
    ...v,
    action: "save",
    data: { ...v.data, name: "New" },
  });
  await api({ ...v, action: "save" }, 409);
  assert.equal(
    (await api({ id: v.id, action: "open", version: 1 })).data.name,
    "Trial",
  );
  assert.equal(edited.revision, 2);
  await api({ id: v.id, action: "open" }, 403, "foreign");
  const campaign = await api({
    action: "save",
    kind: "campaign",
    revision: 0,
    data: sample,
  });
  const review = await api({ ...campaign, action: "review" });
  assert.equal(review.copies[0].steps[0].subject, "Hi Lisa");
  f.DB.raw.exec(
    "UPDATE gmail_connections SET google_email='another@sender.example'",
  );
  await api(
    {
      ...campaign,
      action: "launch",
      confirm: true,
      confirmCustomers: true,
      token: review.token,
    },
    409,
  );
  assert.equal(f.providerRequests.length, 0);
});
test("real HTTP to scheduled outreach cycle, separate external audience, no implicit CRM writes, distinct follow-up after reopen", async (t) => {
  const f = await setup(t),
    v = await f.start();
  const waits = [],
    noop = async () => ({});
  await app.scheduled(
    { cron: "*/5 * * * *", scheduledTime: +first },
    f.env,
    { waitUntil: (p) => waits.push(p) },
    {
      runSavedFlows: noop,
      runApprovedWorkflows: noop,
      pollConversations: noop,
      enrollConversationWorkflows: noop,
      runConversationPlans: noop,
      pollOutreachReplies: noop,
      runOutreachAutomation,
      runDueMarketMonitoring: noop,
      runDueSourceHealthChecks: noop,
    },
  );
  await Promise.all(waits);
  const open = () => f.api({ action: "open", id: v.id });
  assert.equal(
    f.providerRequests.length,
    1,
    JSON.stringify((await open()).jobs),
  );
  assert.match(f.providerRequests[0].mime, /To: lisa@sample.example/);
  assert.equal(
    f.DB.raw
      .prepare(
        "SELECT count(*) n FROM crm_contacts WHERE normalized_email='lisa@sample.example'",
      )
      .get().n,
    0,
  );
  await runStudio(f.env, { now: first });
  assert.equal(f.providerRequests.length, 1);
  await runStudio(f.env, { now: later });
  assert.equal(
    f.providerRequests.length,
    2,
    JSON.stringify((await open()).jobs),
  );
  assert.match(f.providerRequests[1].mime, /Another note for Sample/);
  assert.equal((await open()).jobs[0].sent, 2);
});
for (const scenario of [
  "reply",
  "suppressed",
  "reconnected",
  "paused",
  "unknown",
  "concurrent",
])
  test("safe delivery under " + scenario, async (t) => {
    const f = await setup(t),
      v = await f.start();
    if (scenario === "unknown") f.setNextProvider("unknown");
    const tick = () => runStudio(f.env, { now: first });
    if (scenario === "concurrent") await Promise.all([tick(), tick()]);
    else await tick();
    assert.equal(f.providerRequests.length, 1);
    if (scenario === "reply") f.reply();
    if (scenario === "suppressed")
      f.DB.raw.exec(
        "INSERT INTO outreach_contact_suppression(workspace_id,email,reason) VALUES('storage-w1','lisa@sample.example','manual')",
      );
    if (scenario === "reconnected")
      f.DB.raw.exec(
        "UPDATE gmail_connections SET google_email='other@example.test'",
      );
    if (scenario === "paused")
      await f.api({ ...v, action: "pause", confirm: true, status: "active" });
    await runStudio(f.env, { now: scenario === "concurrent" ? first : later });
    assert.equal(f.providerRequests.length, 1);
  });
test("final slot shared by Gmail, Microsoft and test mail on actual migrated schema", () => {
  const db = storageDb().raw;
  db.exec(
    "INSERT INTO outreach_automation_policies(workspace_id,workspace_daily_limit,mailbox_daily_limit) VALUES('storage-w1',2,2)",
  );
  const add = (table, key) =>
    db
      .prepare(
        "INSERT INTO " +
          table +
          "(id,workspace_id,idempotency_key,domain,recipient,subject,status) VALUES(?,'storage-w1',?,'example.test','a@example.test','Test','sending')",
      )
      .run(key, key);
  add("gmail_messages", "one");
  add("microsoft_mail_messages", "two");
  assert.throws(() => add("gmail_messages", "three"), /OUTBOUND_DAILY_LIMIT/);
  assert.throws(
    () =>
      db.exec(
        "INSERT OR IGNORE INTO gmail_test_messages(id,workspace_id,user_id,idempotency_key,request_hash,recipient,subject,status) VALUES('test','storage-w1','storage-owner','k','h','a@b.test','x','sending')",
      ),
    /OUTBOUND_DAILY_LIMIT/,
  );
  assert.equal(db.prepare("SELECT count(*) n FROM outbound_slots").get().n, 2);
});

test("date overrides and combined first emails and follow-ups share a campaign target", async (t) => {
  const f = await setup(t);
  const v = await f.start({
    ...sample,
    daily: 5,
    targets: { "2027-01-11": 0, "2027-01-12": 1, "2027-01-13": 1 },
    people: [
      ...sample.people,
      {
        name: "Another Demo",
        company: "Sample",
        email: "another@sample.example",
      },
    ],
  });
  await runStudio(f.env, { now: first });
  assert.equal(f.providerRequests.length, 0);
  for (const day of [12, 13])
    for (const hour of [8, 10, 12])
      await runStudio(f.env, { now: new Date(Date.UTC(2027, 0, day, hour)) });
  assert.equal(f.providerRequests.length, 2);
  await f.api({ ...v, action: "cancel", status: "active", confirm: true });
  await runStudio(f.env, { now: new Date("2027-01-14T08:00:00Z") });
  assert.equal(f.providerRequests.length, 2);
});
test("CRM addresses cannot be imported as unrelated external customers", async (t) => {
  const f = await setup(t),
    contact = f.contacts.find((c) => c.external_person_id === "alice");
  const v = await f.api({
    action: "save",
    revision: 0,
    kind: "campaign",
    data: {
      ...sample,
      people: [{ name: contact.name, email: contact.work_email }],
    },
  });
  await f.api({ ...v, action: "review" }, 409);
  assert.equal(f.providerRequests.length, 0);
});
test("confirmed CRM selection dispatches once and keeps its contact identity", async (t) => {
  const f = await setup(t);
  const r = f.contacts.find((c) => c.external_person_id === "alice");
  const data = {
    ...sample,
    steps: sample.steps.slice(0, 1),
    people: [
      {
        name: r.name,
        email: r.work_email,
        company: "Forge Industries",
        role: r.title,
        contactId: r.id,
      },
    ],
  };
  const v = await f.api({
    action: "save",
    revision: 0,
    kind: "campaign",
    data,
  });
  const review = await f.api({ ...v, action: "review" });
  assert.equal(review.external, false);
  await f.api({ ...v, action: "launch", token: review.token, confirm: true });
  const result = await runStudio(f.env, { now: first });
  const { jobs } = await f.api({ action: "open", id: v.id });
  assert.equal(f.providerRequests.length, 1, JSON.stringify({ result, jobs }));
  assert.equal(jobs[0].reason, null);
  assert.equal(jobs[0].state, "sent");
});

test("recipient lock keeps Studio jobs queued until the address is a listed test inbox", async (t) => {
  const f = await setup(t);
  await f.start();
  const locked = { ...f.env, OUTBOUND_RECIPIENT_LOCK: "test_only", OUTBOUND_TEST_RECIPIENTS: "inbox@test.example" };
  await runStudio(locked, { now: first });
  assert.equal(f.providerRequests.length, 0);
  assert.equal(f.DB.raw.prepare("SELECT state FROM studio_jobs").get().state, "queued");
  await runStudio({ ...locked, OUTBOUND_TEST_RECIPIENTS: "lisa@sample.example" }, { now: first });
  assert.equal(f.providerRequests.length, 1);
});

test("facts that differ per person come from the list, and a missing one blocks the whole campaign before approval", async (t) => {
  const f = await setup(t);
  const steps = [
    { subject: "Meet at the show", body: "Hello {{firstName}},\nI read that {{company}} is {{Project}}." },
    { subject: "Show next week", body: "We can look at {{project site}} with you.", delay: 15 },
  ];
  const lisa = { ...sample.people[0], fields: { project: "replacing its radio links", "Project site": "the north link" } };
  const save = (people, status = 200) =>
    f.api({ action: "save", revision: 0, kind: "campaign", data: { ...sample, steps, people } }, status);
  const good = await save([lisa]);
  assert.deepEqual(good.data.people[0].fields, { project: "replacing its radio links", projectsite: "the north link" });
  const { copies } = await f.api({ ...good, action: "review" });
  assert.match(copies[0].steps[0].body, /Sample is replacing its radio links\./);
  assert.match(copies[0].steps[1].body, /look at the north link with you/);
  const gap = await save([lisa, { name: "Omar Demo", email: "omar@sample.example", company: "Sample", fields: { project: "x" } }]);
  const refused = await f.api({ ...gap, action: "review" }, 409);
  assert.match(refused.error, /project site for omar@sample\.example/);
  await save([{ ...lisa, fields: { Company: "Another firm" } }], 400);
  await save([{ ...lisa, fields: { project: "line\nbreak" } }], 400);
  const braces = await save([{ ...lisa, fields: { ...lisa.fields, project: "{{sender}}" } }]);
  await f.api({ ...braces, action: "review" }, 409);
  const plain = await f.api({ action: "save", revision: 0, kind: "campaign", data: sample });
  assert.equal("fields" in plain.data.people[0], false);
  await f.start({ ...sample, steps, people: [lisa] });
  await runStudio(f.env, { now: first });
  assert.equal(f.providerRequests.length, 1);
  assert.match(f.providerRequests[0].mime, /replacing its radio links/);
  await runStudio(f.env, { now: new Date("2027-01-29T08:00:00Z") });
  assert.equal(f.providerRequests.length, 1);
  await runStudio(f.env, { now: new Date("2027-02-01T08:00:00Z") });
  assert.equal(f.providerRequests.length, 2);
  assert.match(f.providerRequests[1].mime, /the north link/);
});
