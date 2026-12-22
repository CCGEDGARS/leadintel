// Step 6 Messages hub: one place for the four kinds of outreach.
// It opens the existing tools (Opportunity Radar, event outreach, Campaign Studio,
// Conversations & follow-ups) and shows what each has set up. It sends nothing and
// stores nothing; every send still goes through that tool's own approval and limits.
if (typeof document !== "undefined" && document.head) {
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = new URL("./messages-hub.css", import.meta.url);
  document.head.append(style);
}

const bridge = () => window.LeadIntelServerBridge;
const workspace = () =>
  bridge()?.session?.authenticated ? bridge()?.workspace?.id : "";
const identity = () =>
  JSON.stringify([workspace(), bridge()?.session?.user?.id, bridge()?.workspace?.role]);
const api = () =>
  window.LeadIntelEmailCampaigns?.createApi({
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
const plural = (n, one, many = one + "s") => n + " " + (n === 1 ? one : many);
const nav = () => window.LeadIntelCustomerNavigation;

export const CARDS = [
  {
    key: "triggers",
    title: "Automatic responses",
    text: "Watch websites for a trigger, such as a new job ad or a news item, and answer with your approved template. You choose per trigger: send automatically or prepare for your review.",
    actions: [
      ["radar-setup", "Set up a trigger", true],
      ["radar-inbox", "Review findings"],
    ],
  },
  {
    key: "events",
    title: "Event outreach",
    text: "Invite people at a trade show or event, and prospects outside it, with an event-specific message.",
    actions: [["event-setup", "Set up an event", true]],
  },
  {
    key: "campaigns",
    title: "Campaigns",
    text: "Regular emails or sequences to companies and buyers you select, from your saved buyers, CRM or a list.",
    actions: [
      ["studio", "Open campaigns", true],
      ["studio-templates", "Templates & sequences"],
      ["buyers", "Email my saved buyers"],
    ],
  },
  {
    key: "followUps",
    title: "Follow-ups",
    text: "Approved follow-up messages that stop as soon as someone replies, plus conversation history.",
    actions: [["conversations", "Open follow-ups", true]],
  },
];

export function statusLine(key, summary) {
  const s = summary?.[key];
  if (key === "events") return "Saved events are set up in Profile.";
  if (!summary) return "Loading…";
  if (!s) return "Status unavailable right now. The tool still opens.";
  if (key === "triggers")
    return s.monitors
      ? [
          plural(s.monitors, "trigger"),
          s.active + " active",
          s.automatic + " automatic",
          plural(s.newFindings, "new finding"),
          s.draftsToReview + " to review",
          s.sent + " sent",
        ].join(" · ")
      : "No triggers yet.";
  if (key === "campaigns")
    return s.buyerCampaigns || s.studioTemplates || s.studioCampaigns
      ? [
          plural(s.studioTemplates, "template"),
          plural(s.studioCampaigns + s.buyerCampaigns, "campaign"),
          s.running + " running",
        ].join(" · ")
      : "No campaigns yet.";
  if (key === "followUps")
    return s.presets || s.activePlans || s.sentEmails
      ? [
          plural(s.presets, "follow-up preset"),
          plural(s.activePlans, "active plan"),
          plural(s.sentEmails, "email") + " sent",
          plural(s.replies, "reply", "replies"),
        ].join(" · ")
      : "No follow-ups yet.";
  return "";
}

export function deliveryLine(summary) {
  const d = summary?.delivery;
  if (!d) return "";
  if (!d.automatic) return "Automatic sending is off on the server. Reviewed manual sending still works.";
  return d.testOnly
    ? "Automatic sending is on, limited to the test inbox. No real prospect can receive it."
    : "Automatic sending is on.";
}

export function render(summary) {
  return `<header><div><span class="eyebrow">Messages</span><h2>What should LeadIntel send?</h2></div><p class="mh-delivery" role="status">${h(deliveryLine(summary))}</p></header>
<div class="mh-grid">${CARDS.map(
    (c) => `<article class="mh-card" data-mh-card="${c.key}"><h3>${h(c.title)}</h3><p>${h(c.text)}</p><p class="mh-status">${h(statusLine(c.key, summary))}</p><div class="mh-actions">${c.actions
      .map(
        ([a, label, primary]) =>
          `<button type="button" class="${primary ? "primary-btn" : "secondary-btn"} small" data-mh="${a}">${h(label)}</button>`,
      )
      .join("")}</div></article>`,
  ).join("")}</div>
<details class="mh-note"><summary>Consent note · Denmark and Germany</summary><p>In Denmark (markedsføringsloven § 10) and Germany (UWG § 7) a marketing email needs the recipient's prior consent, also between businesses. A Danish B2B phone call is allowed; in Germany a cold call needs earlier contact, such as meeting at a trade show. You decide the sequence for each trigger and campaign. This is guidance, not legal advice.</p></details>
<p class="mh-error" role="alert" hidden></p>`;
}

const actions = {
  "radar-setup": () => window.LeadIntelMonitoringManager?.open(),
  "radar-inbox": () => window.LeadIntelMonitoringInbox?.open(),
  "event-setup": () => {
    nav()?.setStep(2);
    requestAnimationFrame(() => {
      const panel = document.getElementById("event-campaign-panel");
      if (!panel) return;
      if ("open" in panel) panel.open = true;
      panel.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  },
  studio: () => window.LeadIntelCampaignStudio?.open("campaign"),
  "studio-templates": () => window.LeadIntelCampaignStudio?.open("template"),
  buyers: () => nav()?.setStep(5),
  conversations: () => window.dispatchEvent(new CustomEvent("leadintel:open-conversations", { detail: {} })),
};

let ticket = 0,
  host = null;
async function refresh() {
  if (!host) return;
  const own = ++ticket,
    who = identity();
  if (!workspace()) {
    host.innerHTML = render(null);
    return;
  }
  let summary = null;
  try {
    summary = await api().request("/hub", "GET");
  } catch {
    summary = { triggers: null, campaigns: null, followUps: null };
  }
  if (own !== ticket || who !== identity()) return;
  host.innerHTML = render(summary);
}

function mount() {
  const step = document.getElementById("step-6");
  if (!step || document.getElementById("messages-hub")) return;
  host = document.createElement("section");
  host.id = "messages-hub";
  host.setAttribute("aria-label", "Messages hub");
  host.innerHTML = render(null);
  host.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-mh]");
    if (!button) return;
    const error = host.querySelector(".mh-error");
    try {
      error.hidden = true;
      const open = actions[button.dataset.mh];
      if (!open) return;
      await open();
    } catch (err) {
      error.textContent = err?.message || "This tool could not open. Reload the page and try again.";
      error.hidden = false;
    }
  });
  step.prepend(host);
  void refresh();
}

if (typeof document !== "undefined" && document.getElementById) {
  mount();
  window.addEventListener("leadintel:workspace-changed", () => void refresh());
  window.addEventListener("leadintel:server-ready", () => {
    mount();
    void refresh();
  });
  window.addEventListener("leadintel:module-opened", (event) => {
    if (Number(event.detail?.step) === 6) {
      mount();
      void refresh();
    }
  });
  window.LeadIntelMessagesHub = { refresh };
}
