// Standard USD per million tokens, matching the workspace model picker. Keep the
// ledger in millionths of a dollar so concurrent reservations add exactly.
// Standard and long-context text rates: https://developers.openai.com/api/docs/models/gpt-6.3-astra
const SCOUT_ASTRA_MODEL = 'gpt-6.3-astra';
const rates = new Map([
  ['gpt-6-astra', [10, 50]], ['gpt-6.1-sol', [2, 10]], ['gpt-6-luna', [.1, .5]],
  ['claude-fable-5-1', [10, 50]], ['claude-opus-5-5', [4, 20]],
  ['claude-sonnet-5-5', [2, 10]], ['claude-haiku-5-5', [.1, .5]],
  ['gemini-3.1-pro-preview', [2, 12]], ['gemini-3.8-flash', [.75, 3.75]],
  ['gemini-2.5-flash-lite', [.1, .4]]
]);
// Anthropic's price for reading a cached prompt part, as a share of the input price. Writing one costs 1.25 times the
// input price. A model without a row pays the full price for a cached read, so the ledger never shows too little.
const cachedReads = new Map([['claude-fable-5-1', .025], ['claude-opus-5-5', .05], ['claude-sonnet-5-5', .05], ['claude-haiku-5-5', .1]]);
// Input tokens as the full-price tokens they cost.
function billedInput(model, usage = {}) {
  const total = Number(usage.input_tokens) || 0;
  const written = Number(usage.cache_write_tokens) || 0, read = Number(usage.cache_read_tokens) || 0;
  return total + written * .25 - read * (1 - (cachedReads.get(model) ?? 1));
}
export const spendIncrement = 1000000;
function tokenRates(model, input, scout) {
  return scout && model === SCOUT_ASTRA_MODEL ? (input > 272000 ? [16, 60] : [8, 40]) : rates.get(model);
}
// Only an explicit release setting for the opted-in, locally planned Scout run
// can change the final reviewer. The runner resolves the same workspace's credential.
export function scoutReviewModel({enabled, hasLocalPlan, configured, provider, stage, model} = {}) {
  if (!enabled || !hasLocalPlan || configured !== SCOUT_ASTRA_MODEL || stage !== 'review') return model;
  if (provider !== 'openai') throw Object.assign(new Error('Scout Astra review requires this workspace’s active OpenAI connection.'), {code:'provider_missing'});
  return SCOUT_ASTRA_MODEL;
}
// Estimated USD for recorded token usage at one model's configured rate, or
// null when the model has no price. Used for the per-answer cost line in
// Ask LeadIntel (owner decision, 10 Dec 2026); exact tokens stay in metadata.
export function usageCostUsd(model, usage = {}, {scout=false}={}) {
  const input = Number(usage.input_tokens) || 0;
  const rate = tokenRates(String(model || '').trim(), input, scout);
  if (!rate) return null;
  const usd = (billedInput(String(model || '').trim(), usage) * rate[0] + (Number(usage.output_tokens) || 0) * rate[1]) / 1e6;
  return Math.round(usd * 10000) / 10000;
}
// Bulk research stages (query planning, page extraction) are copy-work: route
// them to the provider's small tier and keep the selected model for the final
// review. Owner cost decision, 4 Dec 2026. The route applies only when the
// bulk model is genuinely cheaper than the selected one.
const bulkModels = new Map([['openai', 'gpt-6-luna'], ['anthropic', 'claude-haiku-5-5'], ['gemini', 'gemini-3.8-flash']]);
export function routeStageModel({provider, model, stage, escalated = false} = {}) {
  const selected = {model, tier: 'selected'};
  if (stage === 'review' || escalated) return selected;
  const bulk = bulkModels.get(provider);
  if (!bulk || !rates.has(bulk) || !rates.has(model)) return selected;
  const [bulkIn, bulkOut] = rates.get(bulk), [selIn, selOut] = rates.get(model);
  if (bulkIn >= selIn && bulkOut >= selOut) return selected;
  return {model: bulk, tier: 'bulk'};
}
const pause = message => Object.assign(new Error(message), {code: 'research_spend'});
function price(model, input, output, scout=false) {
  const rate = tokenRates(model, input, scout);
  if (!rate) throw Object.assign(new Error('Research paused because the selected model has no configured price. Choose a priced model in Settings.'), {code: 'research_price'});
  return Math.ceil(input * rate[0] + output * rate[1]);
}
export function spendLedger(state) {
  if (!state.reasoningSpend) {
    let used = 0;
    for (const [key, usage] of Object.entries(state.modelUse || {})) {
      const model = key.split(':')[1];
      used += rates.has(model) ? price(model, usage.input, usage.output) : spendIncrement;
    }
    state.reasoningSpend = {used, limit: defaultReasoningLimit(state)};
  }
  return state.reasoningSpend;
}
// The reasoning ceiling scales with the run's operations allowance: $1 per 40
// operations, at least $1. A flat $1 paused a standard 400-operation run at 26
// operations (live Ercon Denmark run, 4 Dec 2026) and would have asked for ten
// $1 approvals; the guard still pauses visibly at the scaled ceiling.
// Owner decision, 4 Dec 2026 (amended same day): one checkpoint size — $5.
// The earlier $1 first pause confused more than it informed; with bulk stages
// routed to the provider's small tier a standard 10-company run usually stays
// under $5, so most runs never pause at all. Each approval also adds $5.
export const resumeReasoningStep = 5 * spendIncrement;
export function defaultReasoningLimit() {
  return resumeReasoningStep;
}
export function reserveReasoning(state, model, text, maxOutput, {enforceLimit=true,scout=false}={}) {
  if (!enforceLimit && !rates.has(model)) return () => {};
  const ledger = spendLedger(state);
  // One token per UTF-8 byte plus message framing is a conservative input reservation.
  const bytes = new TextEncoder().encode(text).length + 256;
  // Stop before crossing the short-context price boundary. For scoped
  // OpenAI calls the ceiling also covers writes to the prompt cache.
  if (scout && bytes > 272000) throw pause('The source packet exceeds the reviewed Scout context limit.');
  // The text adapter reports total input, not a separate cache-write count.
  // Keep the 25% premium in the upper bound even after settlement.
  const ceiling = (input,output) => price(model,input,output,scout) +
    (scout && model.startsWith('gpt-') ? price(model,input * .25,0,true) : 0);
  const reserved = ceiling(bytes,maxOutput);
  if (enforceLimit && ledger.used + reserved > ledger.limit) throw pause('Research paused before the next AI call would exceed the estimated reasoning budget.');
  ledger.used += reserved;
  return usage => {
    if (usage?.input_tokens > 0 && usage?.output_tokens > 0) {
      if(scout&&(usage.input_tokens>bytes||usage.output_tokens>maxOutput||
        !Number.isSafeInteger(usage.input_tokens)||!Number.isSafeInteger(usage.output_tokens)))
       throw Object.assign(Error('Unconfirmed reasoning usage. Reservation retained.'),{code:'scout_spend_unknown'});
      ledger.used += ceiling(billedInput(model,usage),usage.output_tokens) - reserved;
    }
  };
}
// AI web searches (OpenAI/Anthropic/Gemini grounded search) run on the workspace's selected research
// model, not the bulk tier. Owner rule, 9 Dec 2026: a list run stops only at the target or the $5 reasoning
// checkpoint, so each AI web search is charged to the same ledger instead of pausing at a three-search cap.
// Before the call: reserve a model-aware worst case for every provider that may answer (main researcher and
// its one fallback): 30k input tokens (query plus returned search content), 15k output tokens (Anthropic's
// three 5k turns; OpenAI caps at 4k) and the fee of the most searches one request can make. After the call: replace the reservation with measured usage per attempt; an attempt that ran
// without usage (failed or cut off) keeps its worst case. A model without a price reserves $1 per attempt.
export const groundedSearchFee = 35000;            // $0.035 in millionths
// OpenAI and Anthropic bill every search the model makes inside one request ($10 per 1,000 searches, published
// price lists read 26 Dec 2026), and one request can make several: OpenAI up to 4 here (max_tool_calls), Anthropic
// up to 15 (max_uses 5 on each of three turns). The flat fee above counted one request as $0.035 whatever it did,
// and a buyer search or a website scan counted no fee at all. A request that reports its searches is charged for
// each of them; one that does not (Gemini bills per grounded request) keeps the flat fee; the reservation before
// the call holds the most searches a request can make.
export const searchCallFee = 10000;                // $0.01 in millionths
export const groundedSearchesMost = 15;
const groundedWorstFee = groundedSearchesMost * searchCallFee;
const groundedInput = 30000, groundedOutput = 15000;
function groundedWorstCase(model) {
  return (rates.has(model) ? price(model, groundedInput, groundedOutput) : spendIncrement) + groundedWorstFee;
}
// The search fee of one request in millionths of a dollar.
export function searchFeeMicros(searchCalls) {
  return Number.isSafeInteger(searchCalls) && searchCalls >= 0 ? searchCalls * searchCallFee : groundedSearchFee;
}
function groundedActual(attempt) {
  const input = Number(attempt?.usage?.input_tokens) || 0, output = Number(attempt?.usage?.output_tokens) || 0;
  if (!rates.has(attempt?.model) || input + output <= 0) return groundedWorstCase(attempt?.model);
  return price(attempt.model, input, output) + searchFeeMicros(attempt.searchCalls);
}
export function reserveGroundedSearch(state, models = []) {
  const ledger = spendLedger(state);
  const list = models.length ? models : [undefined];
  const reserved = list.reduce((sum, model) => sum + groundedWorstCase(model), 0);
  if (ledger.used + reserved > ledger.limit) throw pause('Research paused before the next AI web search would exceed the estimated reasoning budget.');
  ledger.used += reserved;
  return {reserved};
}
export function settleGroundedSearch(state, ticket, attempts = []) {
  if (!ticket || ticket.settled) return;
  ticket.settled = true;
  const ledger = spendLedger(state);
  const actual = (attempts || []).reduce((sum, attempt) => sum + groundedActual(attempt), 0);
  ledger.used += actual - ticket.reserved;
}
// Dollar cost of one grounded-search attempt, for ledgers kept in USD (the copilot deep-research
// job). Measured usage when the attempt has it, the worst case otherwise, search fee included.
export function groundedAttemptUsd(attempt) {
  return Math.round(groundedActual(attempt)) / 1e6;
}

// The part of a company check that is the same for every company of a list: the kind of check and the customer's brief.
// It already stands in front of the pages, so naming it changes nothing in what the model reads.
export function sharedResearchPrefix(prompt, payload) {
  if (!['assess', 'review'].includes(prompt.stage)) return '';
  const head = JSON.stringify({stage: prompt.stage, criteria: prompt.criteria}).slice(0, -1) + ',';
  return payload.startsWith(head) ? head : '';
}
export function researchPrompt(prompt) {
  if (!prompt.pages) return prompt;
  const pages = prompt.pages.map(({url, text, links = []}) => ({
    url, text, links: [...new Set(links)].filter(link => !text.includes(link))
  }));
  return {...prompt, pages};
}
