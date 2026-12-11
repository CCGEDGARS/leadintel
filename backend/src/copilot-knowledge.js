export const COPILOT_KNOWLEDGE_VERSION='2026-12-06-company-lists-v1';

const STEPS=Object.freeze({
  1:{step:1,title:'Step 1 · Company & Market',freshness:'stable',summary:'Define the company LeadIntel is analyzing and the geographic or commercial markets where opportunities should be found.',guidance:['Use the public company website as primary evidence.','Select at least one target market before moving into commercial intelligence.','Additional links and company materials improve precision but are optional.']},
  2:{step:2,title:'Step 2 · Strategic Intake',freshness:'stable',summary:'Add commercial context the public website cannot reliably infer, including priorities, ideal customers, buyer roles, triggers, exclusions and opportunity economics.',guidance:['Strategic Intake is enrichment, not a replacement for public evidence.','Specific answers improve ICP, signal and qualification precision.','Questions may be skipped when the information is genuinely unknown.']},
  3:{step:3,title:'Step 3 · Intelligence Profile',freshness:'stable',summary:'Review the synthesized company intelligence profile before using it as the basis for targeting, signals and downstream commercial decisions.',guidance:['Separate verified evidence from assumptions.','Correct weak or inaccurate profile fields before building strategy.','Profile approval improves downstream consistency.']},
  4:{step:4,title:'Step 4 · Market Strategy',freshness:'stable',summary:'Design ideal customer profiles, buying signals, weights and opportunity hypotheses that determine what LeadIntel should look for in the market.',guidance:['Keep ICP definitions commercially specific.','Prefer observable buying signals over generic company descriptions.','Signal weights should reflect commercial relevance and timing.']},
  5:{step:5,title:'Step 5 · Discovery',freshness:'stable',summary:'Find and qualify companies against the chosen ICPs, signals, market evidence and scoring logic before spending enrichment or outreach resources.',guidance:['Evidence should explain why a company belongs in the result set.','Qualification should precede paid contact enrichment.','Use Master CRM as durable company memory rather than treating the visible pipeline as the only record.']},
  6:{step:6,title:'Step 6 · Content & Scripts',freshness:'stable',summary:'Turn qualified opportunity intelligence into relevant outreach positioning, messages, follow-up content and sales conversation material.',guidance:['Personalization should be grounded in verified opportunity evidence.','Do not invent triggers or company facts.','Keep outreach aligned with the selected buyer role and commercial hypothesis.']},
  7:{step:7,title:'Step 7 · Delivery & Learning',freshness:'stable',summary:'Deliver approved outreach through the configured safeguards, observe replies and outcomes, and feed commercial learning back into LeadIntel.',guidance:['Automatic outreach remains governed by explicit policy and approval safeguards.','Replies stop future follow-ups in the automation engine.','Performance learning should improve ICPs, signals and messaging over time.']}
});

const TECH=Object.freeze({
  // 6 Dec 2026, the owner (Layer-3 coaching). The mentor's knowledge predated the company-list research system,
  // so a user asking "why did my research pause?" got guesses. This entry states the current process truthfully;
  // it changes with the product, so amend it when the checkpoint, reuse or preflight rules change.
  company_lists:{topic:'Company list research',freshness:'stable',summary:'Company lists research companies toward a target count using the workspace’s main AI engine and web research provider. Runs pause only for named causes and every pause keeps all results; Resume continues from the saved checkpoint.',guidance:[
   'A blank operations budget runs to the target, pausing only at each $5 of AI reasoning as a normal cost checkpoint, not an error. Resume approves the next $5. A typed operations limit pauses when it is used up.',
   'Other pause causes are named in the banner: provider out of credits (add credit on the provider, or switch the main engine in AI settings) and connection problems. Never treat a named checkpoint as a failure.',
   'The list preview and its "List criteria and research receipts" show "What LeadIntel understood from your criteria": the size, turnover or ownership rules read from the user’s own text, each marked required, preferred, excluded or report-only. A company set aside by a required rule is correct behavior; the user edits the criteria text to change the rule.',
   'Before a run starts, the preview warns when the main AI engine or the Firecrawl key last reported being out of credits. The warning is advisory: topped-up credits clear on the next successful call.',
   'OpenAI, Anthropic and Google Gemini can each be the main engine; the owner switches in AI settings. Bulk research stages use each provider’s cost-efficient tier automatically; judgments stay on the selected model.',
   'New runs reuse prior research: earlier lists and searches in the same markets seed candidates, and pages that previously yielded nothing are skipped, with a knowledge-reuse receipt. Where an official register is connected (Denmark CVR), the list shows "Official register picture: ~N active companies match this niche". Separately, the top of the Companies form shows "Market size: ~N active companies in your selected industries" from the free Statistics Denmark count (all research depths, Denmark only so far); workspace_context.marketSize carries that number, its year, source, industries and basis. Quote it with its source and year, call it the market denominator rather than qualified buyers, and say plainly when it is unavailable or not selected instead of estimating.',
   'Research receipts under the list record each operation, its cost and outcome; use them, never estimates, when explaining spend.']},
  flows:{topic:'My Flows',freshness:'stable',summary:'My Flows replaces Workflow automation beside the seven-step workspace. Owners can save up to ten independent flows and enable at most two automated flows. Manual work is available in paused flows.',guidance:['Open a flow to load its markets, strategy, references, research and drafts. Website, business inputs, sender and connections are shared.','Duplicates start paused with a mandatory market, targeting, source, trigger, language and schedule checklist. Open and approve the market strategy before confirming it; automation still needs stage and final approval.','Saving and switching are authenticated, durable and conflict guarded. Resolve sync failures before switching; never advise discarding local work.','Cards show actual flow-linked automated sends, human replies and non-cancelled booked meetings for the last thirty days. Opening and delivery-based conversion rates and per-flow costs are not yet tracked.','Active flows share mailbox sending limits and windows. Two saved or enabled flows do not prove real provider capacity or successful outreach. Support cannot activate, change or duplicate flows for a user.']},
  openai:{topic:'OpenAI settings',freshness:'stable',summary:'LeadIntel can use a customer-owned OpenAI API key stored encrypted for the authenticated workspace. The workspace owner configures and verifies the provider in LeadIntel settings.',guidance:['Never paste API keys into Copilot chat.','Use the LeadIntel provider settings interface for credentials.','Provider UI locations, pricing and limits can change and should be freshly verified when asked.']},
  apollo:{topic:'Apollo',freshness:'stable',summary:'Apollo supports decision-maker discovery and paid contact enrichment. LeadIntel keeps enrichment deliberate so credits are spent only after qualification and user-selected actions.',guidance:['Configure credentials only in the supported integration settings.','Company and role matching should be established before paid enrichment.','Current Apollo account screens, credit rules and API-key locations should be freshly verified when needed.']},
  firecrawl:{topic:'Firecrawl',freshness:'stable',summary:'Firecrawl is a web-research and extraction provider used by LeadIntel for public-source intelligence, with customer-owned credentials only; each user pays the provider directly.',guidance:['Ask why Firecrawl credits ran out to see recorded workspace requests, feature usage, reported credit amounts, estimates and repeated requests without running paid research.','Public-source research can still consume Firecrawl credits. A search with result extraction can cost more than one credit.','Saved balances have a check date; they are not live balances. Missing or older receipts cannot establish zero usage or prove a billing error. Compare the same period in the provider Usage and Logs, including other apps sharing the account.','Research requests are bounded and workspace scoped.','Use public sources and preserve source provenance.','Current provider limits and dashboard locations should be freshly verified when asked.']},
  gmail:{topic:'Gmail',freshness:'stable',summary:'Gmail connects through Google authorization so LeadIntel can send approved outreach and read relevant replies under the workspace delivery safeguards.',guidance:['The workspace owner controls connection and disconnection.','LeadIntel does not expose OAuth refresh tokens to the browser or Copilot.','Automatic delivery remains subject to send limits, windows, pause and emergency-stop controls.']},
  calendly_zoom:{topic:'Calendly / Zoom',freshness:'verify',summary:'LeadIntel supports Calendly connection and booking-event synchronization. Zoom meeting availability depends on the user’s Calendly event setup; do not claim a direct Zoom connection. Verify the workspace connection before promising functionality.',guidance:['Do not claim the integration is active unless the workspace shows it as connected.','When implemented, meeting actions must follow explicit permissions and existing outreach safeguards.']}
});

export function productKnowledgeFor({step,topic}={}){
  const number=Math.max(1,Math.min(7,Math.floor(Number(step)||0)));
  if(step&&STEPS[number])return {...STEPS[number],guidance:[...STEPS[number].guidance]};
  const q=String(topic||'').toLowerCase();
  for(const entry of Object.values(STEPS))if(q&&entry.title.toLowerCase().includes(q))return {...entry,guidance:[...entry.guidance]};
  return {...STEPS[1],guidance:[...STEPS[1].guidance]};
}

export function technicalGuidanceFor(topic){
  const q=String(topic||'').toLowerCase();
  let entry=null;
  if(/company list|list research|research (?:paused|stopped|pause)|paused research|checkpoint|operations (?:budget|limit)|run to target|reasoning budget|register picture|market size|how many (?:companies|firms|potential (?:customers|clients|buyers))|criteria.*(?:understood|read|rule)|why.*(?:pause|stopped).*(?:research|list|run)/.test(q))entry=TECH.company_lists;
  else if(/calendly|zoom|meeting booking/.test(q))entry=TECH.calendly_zoom;
  else if(/apollo/.test(q))entry=TECH.apollo;
  else if(/firecrawl/.test(q))entry=TECH.firecrawl;
  else if(/gmail|google mail/.test(q))entry=TECH.gmail;
  else if(/openai|gpt/.test(q))entry=TECH.openai;
  if(!entry)return null;
  const changing=/api\s*key.*(?:where|location|create|get)|pricing|price|limit|quota|dashboard|current|latest/.test(q);
  return {...entry,freshness:changing?'verify':entry.freshness,guidance:[...entry.guidance]};
}

export function supportKnowledge(){return {
 version:COPILOT_KNOWLEDGE_VERSION, steps:Object.values(STEPS), integrations:Object.values(TECH),
 rules:[
 'Profile → Companies → Buyers → Triggers → Messages → CRM is a connected workflow. Reference customers describe buyers, not the seller.',
 'Buyer research presents a candidate pool and four detailed recommendations, targeting two executive and two purchasing/project decision-makers where evidence supports them. Unknown names or contact details stay unknown.',
 'Confirm LinkedIn lets the user check a profile before proceeding to a LinkedIn message. Guessed emails remain unverified; do not describe them as safe verified addresses.',
 'Messages use the seller profile, selected company, buyer and sourced trigger. A trigger supports relevance, not proof of buying intent.',
 'Save retains a draft; Edit permits manual changes; Rewrite requests a different AI version; Restore original returns to the tailored original. Subject choices use the approved short subjects in the selected language.',
 'Sender identity, credentials, phone and email belong to the active workspace. Never substitute another customer’s details.',
 'CRM preserves history when a company is removed from the active pipeline. Archive is reversible; suppression blocks outbound eligibility. Script approval is not permission to send.',
 'Save workspace before asking for personalized diagnostics; unsaved changes may not match the server snapshot.',
 'No attachments, code execution, configuration changes or direct database access through support. Reviewed research tasks use saved Flows and dedicated Run, pause/resume, CRM save and CSV/Word/PDF export controls. Unknown errors need a sanitized support reference.',
 'Use only supplied integration evidence for active capabilities. Current pricing and plan limits require fresh official verification.'
 ],links:[
 {provider:'openai',title:'OpenAI API billing',url:'https://platform.openai.com/settings/organization/billing/overview'},
 {provider:'firecrawl',title:'Firecrawl account and credits',url:'https://www.firecrawl.dev/app'},
 {provider:'apollo',title:'Apollo account and billing',url:'https://app.apollo.io/'},
 {provider:'openai',title:'OpenAI service status',url:'https://status.openai.com/'}
 ]};}
