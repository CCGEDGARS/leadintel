const style = document.createElement("link");
style.rel = "stylesheet";
style.href = new URL("./campaign-studio.css", import.meta.url);
document.head.append(style);
const bridge = () => window.LeadIntelServerBridge;
const workspace = () =>
  bridge()?.session?.authenticated ? bridge()?.workspace?.id : "";
const identity = () =>
  JSON.stringify([
    workspace(),
    bridge()?.session?.user?.id,
    bridge()?.workspace?.role,
    localStorage.getItem("leadintel_account_context_v1"),
  ]);
const api = window.LeadIntelEmailCampaigns.createApi({
  workspace,
  ticket: identity,
  fetchImpl: (...args) => window.fetch(...args),
});
const h = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const btn = (a, t, i = "", primary = false) =>
  `<button type="button" data-do="${a}" data-key="${h(i)}" class="${primary ? "main" : ""}">${h(t)}</button>`;
const field = (key, label, value = "", type = "text", extra = "") =>
  `<label>${label}<input type="${type}" data-field="${key}" value="${h(value)}" ${extra}></label>`;
const dialog = document.createElement("dialog");
dialog.id = "campaign-studio";
dialog.setAttribute("aria-label", "Messages and campaigns");
document.body.append(dialog);
const find = (s) => dialog.querySelector(s);
const val = (k) => find('[data-field="' + k + '"]')?.value;
const button = (a) => find('[data-do="' + a + '"]');
// List columns beyond these are facts about one person, used in the message as {{column}}.
const LIST_COLUMNS =
  "email name title role company website firstname buyername buyercompany sender".split(
    " ",
  );
const extraFields = (row) =>
  Object.fromEntries(
    Object.entries(row)
      .map(([k, v]) => [
        k.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").slice(0, 60),
        String(v ?? "").replace(/\s+/g, " ").trim(),
      ])
      .filter(([k]) => k && !LIST_COLUMNS.includes(k))
      .slice(0, 8)
      .filter(([, v]) => v && v.length <= 500),
  );
const listFields = (people) => [
  ...new Set(people.flatMap((r) => Object.keys(r.fields || {}))),
];
const blank = () => ({ subject: "", body: "", delay: 3 });
let lib,
  record,
  review,
  ai,
  account,
  dirty,
  busy,
  crm,
  tab,
  focusStep = 0;
function reset() {
  dialog.close();
  dialog.replaceChildren();
  lib = record = review = ai = account = crm = null;
  dirty = false;
}
function guard() {
  if (!account || identity() !== account) {
    reset();
    throw Error("Account changed");
  }
}
function mount() {
  if (account && account !== identity()) reset();
  for (const [selector, where, label, kind] of [
    ["#step-1", "beforeend", "Open email campaigns", "campaign"],
    [
      "#email-campaign-panel .planning-setup-head",
      "afterend",
      "Send to a list · One email or a sequence",
      "campaign",
    ],
    ["#step-7", "afterbegin", "Campaign activity", "campaign"],
  ]) {
    const target = document.querySelector(selector);
    if (
      !target ||
      target.parentElement.querySelector('[data-studio="' + selector + '"]')
    )
      continue;
    const b = document.createElement("button");
    b.type = "button";
    b.className = "secondary-btn studio-entry";
    b.textContent = label;
    b.dataset.studio = selector;
    b.onclick = () => {
      if (dialog.open || busy) return;
      account = identity();
      dialog.showModal();
      perform("home", kind);
    };
    target.insertAdjacentElement(where, b);
  }
}
let scheduled = false;
new MutationObserver(() => {
  if (!scheduled) {
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      mount();
    });
  }
}).observe(document.body, { childList: true, subtree: true });
// Step 6 opens the library from the Messages hub (messages-hub.js) instead of its own button.
window.LeadIntelCampaignStudio = {
  open(kind = "campaign") {
    if (dialog.open || busy) return;
    account = identity();
    dialog.showModal();
    perform("home", kind);
  },
};
window.addEventListener("storage", mount);
window.addEventListener("leadintel:workspace-changed", mount);
mount();
function shell(title, html, footer = "", top = true) {
  const pos = find("main")?.scrollTop || 0;
  dialog.innerHTML = `<header>${record ? btn("home", "← Library", record.kind) : ""}<strong>${h(title)}</strong>${btn("close", "Close")}</header><main>${html}</main><footer><span role="status"></span>${footer}</footer>`;
  find("main").scrollTop = top ? 0 : pos;
}
const notify = (t) => {
  if (find("[role=status]")) find("[role=status]").textContent = t;
};
const post = (action, body) =>
  api.request("/studio", "POST", { action, ...body });
const ask = async (message, action) => {
  const ok = await window.LeadIntelDialogs.confirm(message, {
    title: "Email campaigns",
    action,
  });
  guard();
  return ok;
};
function limits() {
  const p = lib.policy,
    u = lib.usage;
  return `<aside><strong>${h(lib.mailbox || "Connect Gmail in Delivery")} · ${lib.enabled ? "Automation on" : "Automation off"}</strong>
 <p>${u.available} available now · Mailbox ${u.mailboxUsed}/${p.mailboxDailyLimit} · Workspace ${u.workspaceUsed}/${p.workspaceDailyLimit} in the last 24 hours</p>
 <details><summary>Daily limits & delivery settings</summary><p>Shared by LeadIntel sends, including tests and follow-ups. Reserve capacity for email sent outside LeadIntel.</p>
 <div class="line">${field("ml", "Mailbox limit", p.mailboxDailyLimit, "number", 'min="1" max="500"')}${field("wl", "Workspace limit", p.workspaceDailyLimit, "number", 'min="1" max="500"')}${btn("limits", "Save limits")}${btn("settings", "Gmail & automation ↗")}</div></details></aside>`;
}
function home() {
  record = review = ai = crm = null;
  dirty = false;
  const items = lib.items.filter((x) => x.kind === tab);
  shell(
    "Message & sequence library",
    `<div class="line">${btn("tab", "Templates", "template", tab === "template")}${btn("tab", "Campaigns", "campaign", tab === "campaign")}${btn("home", "Refresh", tab)}</div>
 ${tab === "campaign" ? limits() : ""}
 <div class="line"><h2>${tab === "campaign" ? "Email campaigns" : "Saved messages & sequences"}</h2>${btn("new", tab === "campaign" ? "+ New campaign" : "+ New template", tab, true)}</div>
 ${items.length ? field("filter", "Search by name or category") : `<p>${tab === "campaign" ? "Select LeadIntel contacts or import your own list." : "Write once, then reuse a single email or a full follow-up sequence."}</p>`}
 ${items.map((x) => `<div class="item"><div><strong>${h(x.name)}</strong><small>${h(x.category)} · v${x.revision}${tab === "campaign" ? " · " + (x.status || "Draft") + " · " + (x.sent || 0) + " sent" : ""}</small></div>${btn("open", "Open", x.id)}${tab === "template" ? btn("use", "Use in campaign", x.id) : ""}</div>`).join("")}
 ${tab === "template" && lib.personal.length ? "<h3>My templates · Open a working copy</h3>" + lib.personal.map((x, i) => btn("personal", x.name, i)).join(" ") : ""}`,
  );
}
function fresh(kind, base = {}) {
  record = {
    kind,
    revision: 0,
    data: {
      name: "",
      category: "Email",
      steps: [blank()],
      people: [],
      daily: Math.max(1, lib.usage.available),
      targets: {},
      start: lib.today,
      sender: "",
      ...base,
    },
  };
  review = crm = ai = null;
  focusStep = 0;
  dirty = !!base.name;
  edit(true);
}
function audience(d) {
  return `<section><h3>Recipients · ${d.people.length} / 500</h3>
 <div class="line">${field("query", "LeadIntel contacts", crm?.query, "search", 'placeholder="Person or company"')}${btn("search", "Find contacts")}</div>
 ${
   crm
     ? `<div class="scroll">${
         crm.recipients
           .filter((r) => r.email)
           .map(
             (r, i) =>
               `<label class="choice"><input type="checkbox" data-contact="${h(r.contactId)}">${h(r.name + " · " + r.company + " · " + r.email + " · " + r.emailStatus)}</label>`,
           )
           .join("") || "No contacts with email"
       }</div>${btn("add", "Add selected")} ${btn("all", "Add page")} ${crm.nextCursor != null ? btn("search", "Next page", crm.nextCursor) : ""}`
     : ""
 }
 <details><summary>External list · Paste emails or import CSV / Excel</summary>
 <p>Use an email column with optional name, company and title. Add up to 8 columns of your own for facts that differ per person, such as project, and write {{project}} in the message. External customers stay separate from the CRM.</p>
 <label>Customer file<input type="file" accept=".csv,.xlsx" id="studio-file"></label>
 <label>Or paste addresses or CSV<textarea rows="3" id="studio-paste"></textarea></label>${btn("import", "Add customers")}</details>
 <div class="scroll">${d.people.map((r, i) => `<div class="item"><div>${h(r.email)}<small>${r.contactId ? "LeadIntel" : "External"} · ${h([r.name, r.company].filter(Boolean).join(" · "))}${Object.entries(r.fields || {}).map(([k, v]) => "<br>" + h(k + ": " + v)).join("")}</small></div>${btn("remove", "Remove", i)}</div>`).join("")}</div></section>`;
}
function schedule(d) {
  return `<section><h3>Sending plan</h3>${limits()}
 <div class="line">${field("sender", "Sender name", d.sender)}${field("start", "Start date", d.start, "date")}${field("daily", "Emails per day", d.daily, "number", 'min="1" max="500"')}</div>
 <p>${h(lib.policy.timezone)} · ${lib.policy.sendWindowStart}–${lib.policy.sendWindowEnd} · ${lib.policy.workingDays.map((i) => ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][i]).join(", ")}. Follow-ups count toward your total. Remaining emails wait for the next available slot.</p>
 <details ${Object.keys(d.targets).length ? "open" : ""}><summary>Set quantities by date · 0 skips a day</summary>
 <div class="line">${field("date", "Date", d.start, "date")}${field("target", "Total emails", d.daily, "number", 'min="0" max="500"')}${btn("target", "Set quantity")}</div>
 ${Object.keys(d.targets)
   .sort()
   .map(
     (k) =>
       `<div class="item">${h(k)} · ${d.targets[k]} emails ${btn("untarget", "Remove", k)}</div>`,
   )
   .join("")}</details></section>`;
}

function edit(top = false) {
  const { data: d, kind, revision, status, jobs } = record,
    c = kind === "campaign",
    m = d.steps[focusStep];
  const title =
    (c ? "Email campaign" : "Message template") +
    (revision ? " · v" + revision : " · New");
  if (status)
    return shell(
      d.name + " · " + status,
      `<p>${jobs.reduce((n, x) => n + x.sent, 0)} sent · ${d.people.length} recipients · ${d.steps.length} messages</p>
 ${jobs.map((j) => `<div class="item"><div>${h(j.recipient)}<small>${h(j.reason || "")} ${j.state === "queued" ? "Due " + j.due : ""}</small></div>${j.sent} sent · ${h(j.state)}</div>`).join("")}
 <details><summary>Approved messages</summary>${copies(d.steps)}</details>`,
      btn("duplicate", "Duplicate") +
        btn("open", "Refresh", record.id) +
        (["active", "paused"].includes(status)
          ? btn(
              status === "active" ? "pause" : "resume",
              status === "active" ? "Pause" : "Resume",
            ) + btn("cancel", "Cancel remaining")
          : ""),
    );
  const refs = window.LeadIntelWritingReferenceSelection?.sessionSnapshot();
  shell(
    title,
    `<div class="line">${field("name", c ? "Campaign name" : "Template name", d.name)}${field("category", "Category", d.category)}</div>
 ${c ? audience(d) : ""}
 <section><h3>Messages</h3>
 ${
   c
     ? `<div class="line"><label>Step 6 library<select id="pick"><option value="">Choose a template or sequence</option>${lib.items
         .filter((x) => x.kind === "template")
         .map(
           (x) =>
             `<option value="${h(x.id)}">${h(x.name)} · v${x.revision}</option>`,
         )
         .join(
           "",
         )}</select></label>${btn("load", "Use template")}${btn("store", "Save as template")}</div>`
     : ""
 }
 <div class="line">${d.steps.map((_, i) => btn("step", i ? "Follow-up " + i : "First email", i, i === focusStep)).join("")}${d.steps.length < 11 ? btn("more", "+ Follow-up") : ""}</div>
 ${focusStep ? `<div class="line">${field("delay", "Working days after previous send", m.delay, "number", 'min="1" max="365"')}${btn("drop", "Remove step")}</div>` : ""}
 ${field("subject", "Subject", m.subject)}<label>Message<textarea rows="7" data-field="body">${h(m.body)}</textarea></label>
 <small>{{firstName}} · {{buyerName}} · {{company}} · {{role}} · {{sender}}${c ? listFields(d.people).map((k) => " · {{" + h(k) + "}}").join("") : ""}</small>
 <details ${ai ? "open" : ""}><summary>AI writing assistant</summary>
 ${(refs?.skills || [])
   .filter((s) => s.enabled && s.status === "Ready")
   .map((s) => btn("skill", (s.selected ? "✓ " : "") + s.name, s.id))
   .join(" ")}
 ${field("prompt", "Instructions", ai?.instruction, "text", 'placeholder="Shorten this and translate it into Latvian"')}
 ${btn("generate", "Generate preview")}${ai ? copies([ai]) + h(ai.warnings.join(" ")) + btn("apply", "Apply draft") + btn("discard", "Discard") : ""}</details></section>
 ${c ? schedule(d) : ""}
 <div class="line">${btn("duplicate", "Duplicate")}${btn("export", "Export messages")}${revision > 1 ? field("version", "Earlier version", revision - 1, "number", 'min="1" max="' + (revision - 1) + '"') + btn("restore", "Load version") : ""}</div>`,
    btn("save", "Save draft", "", !c) +
      (c ? btn("review", "Save & review", "", true) : ""),
    top,
  );
}
const copies = (steps) =>
  steps
    .map(
      (s, i) =>
        `<article><strong>${i + 1} · ${h(s.subject)}</strong><p>${h(s.body)}</p></article>`,
    )
    .join("");
function preview() {
  const d = record.data;
  shell(
    "Review delivery",
    `<h2>${h(d.name)}</h2><p>From ${h(review.mailbox)} · ${d.start} · ${h(review.policy.timezone)}</p>
 <p>${review.copies.length} recipients × ${d.steps.length} messages · Daily target ${d.daily} · ${review.policy.mailboxDailyLimit} mailbox limit · ${review.policy.workspaceDailyLimit} workspace limit</p>
 <p>${Object.entries(d.targets)
   .map(([k, v]) => k + " → " + v)
   .join(" · ")} ${d.steps
   .slice(1)
   .map((s) => " +" + s.delay + " working days")
   .join("")}</p>
 <p>Replies and thread changes stop follow-ups. Limits and sending hours can delay delivery.</p>
 ${review.enabled ? "" : "<aside>Automatic Gmail delivery is off. Check Delivery settings.</aside>"}
 ${review.external ? '<label class="choice"><input type="checkbox" id="attest">I confirm the external recipients are customers I have permission to email.</label>' : ""}
 ${review.copies.map((p, i) => `<details ${!i ? "open" : ""}><summary>${h(p.email)}</summary>${copies(p.steps)}</details>`).join("")}`,
    btn("back", "Back to edit") +
      (review.enabled ? btn("launch", "Approve & schedule", "", true) : ""),
  );
}
function merge(rows) {
  const map = new Map(record.data.people.map((r) => [r.email, r])),
    before = map.size;
  for (const r of rows) {
    const email = r.email?.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw Error("Check every email address before import.");
    const known = map.get(email),
      fields = { ...known?.fields, ...r.fields };
    if (known && !r.contactId) {
      if (Object.keys(fields).length) map.set(email, { ...known, fields });
    } else
      map.set(email, {
        email,
        contactId: r.contactId || "",
        name: r.name || "",
        company: r.company || "",
        role: r.title || r.role || "",
        ...(Object.keys(fields).length ? { fields } : {}),
      });
  }
  if (map.size > 500)
    throw Error("Split the list into campaigns of up to 500 recipients.");
  record.data.people = [...map.values()];
  dirty = true;
  edit();
  notify(
    map.size -
      before +
      " added · " +
      (rows.length - map.size + before) +
      " matched",
  );
}
async function importList() {
  const file = find("#studio-file").files[0];
  let text = find("#studio-paste").value.trim();
  if (file?.size > 2097152) throw Error("2 MB file limit");
  if (file && text) throw Error("Choose a file or paste one list.");
  if (file?.name.toLowerCase().endsWith(".xlsx")) {
    const x = await import("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm");
    const wb = x.read(await file.arrayBuffer(), { sheetRows: 502 });
    text = x.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]]);
  } else if (file) text = await file.text();
  guard();
  const rows =
    file || !text.split(/\r?\n/)[0].includes("@")
      ? window.LeadIntelEmailCampaigns.parseCsv(text, ["email"])
      : text
          .split(/[\s;,]+/)
          .filter(Boolean)
          .map((email) => ({ email }));
  if (!rows.length) throw Error("Add email addresses.");
  merge(
    rows.map(({ email, name, title, role, company, ...rest }) => ({
      email,
      name,
      title: title || role,
      company,
      fields: extraFields(rest),
    })),
  );
}
async function generate() {
  const instruction = val("prompt").trim(),
    m = record.data.steps[focusStep],
    refs = window.LeadIntelWritingReferenceSelection?.sessionSnapshot();
  if (!instruction) throw Error("Describe the draft or change you want.");
  const res = await fetch(
    "https://leadintel-api.edgars-7e7.workers.dev/api/writing-assistant/reply?workspace_id=" +
      encodeURIComponent(workspace()),
    {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        instruction: instruction + " Preserve double-brace placeholders.",
        intent: "preview",
        history: [],
        context: {
          writingContext: "general",
          channel: "general",
          language: document.documentElement.lang || "en",
          currentDraft: { subject: m.subject, message: m.body },
        },
        sourceRefs: [],
        skillRefs: refs?.workspaceId === workspace() ? refs.skillRefs : [],
      }),
      signal: AbortSignal.timeout(60000),
    },
  );
  const result = await res.json();
  guard();
  if (!res.ok || !result.draft?.message)
    throw Error(result.error || result.reply || "No draft returned.");
  ai = {
    instruction,
    original: JSON.stringify(m),
    warnings: result.warnings || [],
    subject: result.draft.subject || m.subject,
    body: result.draft.message,
  };
  edit();
  button("apply").scrollIntoView({ block: "center" });
}

dialog.oninput = (e) => {
  const k = e.target.dataset.field;
  if (k === "filter")
    for (const el of dialog.querySelectorAll(".item"))
      el.hidden = !el.textContent.toLowerCase().includes(val(k).toLowerCase());
  if (!record || busy) return;
  if (
    [
      "name",
      "category",
      "daily",
      "start",
      "sender",
      "subject",
      "body",
      "delay",
    ].includes(k)
  ) {
    dirty = true;
    notify("Unsaved changes");
  }
};
dialog.onclick = (e) => {
  const b = e.target.closest("[data-do]");
  if (b) perform(b.dataset.do, b.dataset.key);
};
dialog.oncancel = (e) => {
  e.preventDefault();
  perform("close");
};
async function perform(a, k) {
  if (busy) return;
  if (record && !review && !record.status && find("[data-field=subject]")) {
    for (const key of [
      "name",
      "category",
      "daily",
      "start",
      "sender",
      "delay",
      "subject",
      "body",
    ]) {
      const el = find("[data-field=" + key + "]");
      if (!el) continue;
      const dest = ["delay", "subject", "body"].includes(key)
        ? record.data.steps[focusStep]
        : record.data;
      const value = el.type === "number" ? Number(el.value) : el.value;
      if (dest[key] !== value) {
        dest[key] = value;
        dirty = true;
      }
    }
  }
  busy = true;
  const locks = Array.from(
    dialog.querySelectorAll("button,input,textarea,select"),
  ).filter((n) => !n.disabled);
  for (const n of locks) n.disabled = true;
  try {
    guard();
    if (
      ["home", "close", "settings", "restore"].includes(a) &&
      dirty &&
      !(await ask("Discard unsaved changes?", "Discard"))
    )
      return;
    if (a === "close") return reset();
    if (a === "settings") {
      reset();
      await window.LeadIntelCustomerNavigation.openModule(7);
      return;
    }
    if (a === "home") {
      record = null;
      dirty = false;
      review = ai = crm = null;
      shell("Message & sequence library", "Loading…");
      lib = await api.request("/studio");
      guard();
      tab = k;
      return home();
    }
    if (a === "tab") {
      tab = k;
      return home();
    }
    if (a === "new") return fresh(k);
    if (a === "personal") {
      const t = lib.personal[k];
      return fresh("template", {
        name: t.name,
        steps: [{ subject: t.subject, body: t.body }],
      });
    }
    if (a === "limits") {
      const mailboxDailyLimit = Number(val("ml")),
        workspaceDailyLimit = Number(val("wl"));
      if (
        !(await ask(
          `Apply ${mailboxDailyLimit} per mailbox and ${workspaceDailyLimit} across this workspace to all LeadIntel sends?`,
          "Save limits",
        ))
      )
        return;
      const r = await bridge().saveOutreachAutomationPolicy({
        mailboxDailyLimit,
        workspaceDailyLimit,
      });
      guard();
      if (!r.ok) throw Error(r.error);
      lib = await api.request("/studio");
      guard();
      record ? edit() : home();
      notify("Limits saved");
      return;
    }
    const d = record?.data,
      ref = { id: record?.id, revision: record?.revision };
    if (["open", "use", "restore", "load"].includes(a)) {
      const id =
        a === "restore" ? record.id : a === "load" ? find("#pick").value : k;
      if (!id) throw Error("Choose a template.");
      if (
        a === "load" &&
        d.steps.some((s) => s.subject || s.body) &&
        !(await ask("Replace the messages in this draft?", "Replace"))
      )
        return;
      const row = await post("open", {
        id,
        version: a === "restore" ? Number(val("version")) : undefined,
      });
      guard();
      focusStep = 0;
      ai = crm = review = null;
      if (a === "use") return fresh("campaign", row.data);
      if (a === "load") {
        d.steps = row.data.steps;
        dirty = true;
        return edit();
      }
      dirty = a === "restore";
      record = row;
      return edit(true);
    }
    if (a === "duplicate")
      return fresh(record.kind, { ...d, name: d.name.slice(0, 90) + " copy" });
    if (a === "export") {
      const link = document.createElement("a");
      link.download = "messages.json";
      link.href = URL.createObjectURL(
        new Blob(
          [
            JSON.stringify(
              { name: d.name, category: d.category, steps: d.steps },
              null,
              2,
            ),
          ],
          { type: "application/json" },
        ),
      );
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      return;
    }
    if (a === "search") {
      const query = val("query"),
        data = await api.request(
          "/recipients?q=" + encodeURIComponent(query) + "&cursor=" + (k || 0),
        );
      guard();
      crm = { query, ...data };
      return edit();
    }
    if (["add", "all"].includes(a)) {
      const ids = [...dialog.querySelectorAll("[data-contact]:checked")].map(
        (n) => n.dataset.contact,
      );
      return merge(
        crm.recipients.filter(
          (r) => r.email && (a === "all" || ids.includes(r.contactId)),
        ),
      );
    }
    if (a === "import") return await importList();
    if (a === "generate") return await generate();
    if (a === "skill") {
      if (!window.LeadIntelWritingReferenceSelection.toggleSkillSession(k))
        throw Error("Select up to three available skills.");
      const prompt = val("prompt");
      edit();
      button("generate").closest("details").open = true;
      find("[data-field=prompt]").value = prompt;
      return;
    }
    if (a === "store") {
      const result = await post("save", {
        revision: 0,
        kind: "template",
        data: { name: d.name, category: d.category, steps: d.steps },
      });
      guard();
      lib.items.unshift({ ...result, name: result.data.name });
      edit();
      notify("Saved in Step 6");
      return;
    }
    if (["save", "review"].includes(a)) {
      if (dirty || !record.id) {
        const saved = await post("save", {
          ...ref,
          data: d,
          kind: record.kind,
        });
        guard();
        record = saved;
        dirty = false;
      }
      edit();
      notify("Saved · v" + record.revision);
      if (a === "review") {
        review = await post("review", {
          id: record.id,
          revision: record.revision,
        });
        guard();
        preview();
      }
      return;
    }
    if (["launch", "pause", "resume", "cancel"].includes(a)) {
      const confirmCustomers = !!find("#attest")?.checked;
      if (a === "launch" && !review)
        throw Error("Reopen and review this version.");
      if (a === "launch" && review.external && !confirmCustomers)
        throw Error("Confirm customer permission first.");
      if (
        !(await ask(
          a === "launch"
            ? `Schedule up to ${d.people.length * d.steps.length} emails from ${review.mailbox} for ${d.people.length} recipients, including follow-ups?`
            : `${a} delivery for ${d.name}? Messages already in progress may still finish.`,
          a === "launch" ? "Schedule" : a,
        ))
      )
        return;
      await post(a, {
        ...ref,
        status: record.status,
        token: review?.token,
        confirmCustomers,
        confirm: true,
      });
      guard();
      const saved = await post("open", ref);
      guard();
      record = saved;
      review = null;
      return edit(true);
    }
    if (a === "target") {
      if (
        !val("date") ||
        !val("target") ||
        !find("[data-field=target]").checkValidity()
      )
        throw Error("Choose a date and a quantity from 0 to 500.");
      d.targets[val("date")] = Number(val("target"));
    }
    if (a === "untarget") delete d.targets[k];
    if (a === "remove") d.people.splice(Number(k), 1);
    if (a === "step") focusStep = Number(k);
    if (a === "more") {
      focusStep = d.steps.length;
      d.steps.push(blank());
    }
    if (a === "drop") {
      d.steps.splice(focusStep, 1);
      focusStep--;
    }
    if (
      a === "apply" &&
      ai.original !== JSON.stringify(d.steps[focusStep]) &&
      !(await ask(
        "The draft changed after this preview. Replace it?",
        "Apply draft",
      ))
    )
      return;
    if (a === "apply")
      Object.assign(d.steps[focusStep], { subject: ai.subject, body: ai.body });
    if (!["step", "discard", "back"].includes(a)) dirty = true;
    ai = review = null;
    edit();
    if (a === "step" || a === "more") find("[data-field=subject]").focus();
  } catch (err) {
    if (account === identity()) notify(err.message);
    else reset();
  } finally {
    busy = false;
    for (const n of locks) n.disabled = false;
  }
}
