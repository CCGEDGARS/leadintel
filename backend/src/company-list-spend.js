// Standard USD per million tokens, matching the workspace model picker. Keep the
// ledger in millionths of a dollar so concurrent reservations add exactly.
const rates = new Map([
  ['gpt-6-astra', [10, 50]], ['gpt-6.1-sol', [2, 10]], ['gpt-6-luna', [.1, .5]],
  ['claude-fable-5-1', [10, 50]], ['claude-opus-5-5', [4, 20]],
  ['claude-sonnet-5-5', [2, 10]], ['claude-haiku-5-5', [.1, .5]],
  ['gemini-3.1-pro-preview', [2, 12]], ['gemini-3.8-flash', [.75, 3.75]],
  ['gemini-2.5-flash-lite', [.1, .4]]
]);
export const spendIncrement = 1000000;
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
function price(model, input, output) {
  const rate = rates.get(model);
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
export function reserveReasoning(state, model, text, maxOutput, {enforceLimit=true}={}) {
  if (!enforceLimit && !rates.has(model)) return () => {};
  const ledger = spendLedger(state);
  // One token per UTF-8 byte plus message framing is a conservative input reservation.
  const reserved = price(model, new TextEncoder().encode(text).length + 256, maxOutput);
  if (enforceLimit && ledger.used + reserved > ledger.limit) throw pause('Research paused before the next AI call would exceed the estimated reasoning budget.');
  ledger.used += reserved;
  return usage => {
    if (usage?.input_tokens > 0 && usage?.output_tokens > 0) {
      ledger.used += price(model, usage.input_tokens, usage.output_tokens) - reserved;
    }
  };
}
// AI web searches (OpenAI/Anthropic/Gemini grounded search) are paid AI calls
// whose tokens are not metered back into this ledger. Owner rule, 9 Dec 2026:
// a list run stops only at the target or the $5 reasoning checkpoint, so each
// grounded search is charged a conservative flat estimate here (provider search
// fee of $0.01–0.035 plus typical tokens) instead of pausing at a separate
// three-search cap. Reaching the $5 ceiling pauses exactly like any AI call.
export const groundedSearchEstimate = 50000; // $0.05 in millionths
export function reserveGroundedSearch(state) {
  const ledger = spendLedger(state);
  if (ledger.used + groundedSearchEstimate > ledger.limit) throw pause('Research paused before the next AI web search would exceed the estimated reasoning budget.');
  ledger.used += groundedSearchEstimate;
}
export function researchPrompt(prompt) {
  if (!prompt.pages) return prompt;
  const pages = prompt.pages.map(({url, text, links = []}) => ({
    url, text, links: [...new Set(links)].filter(link => !text.includes(link))
  }));
  return {...prompt, pages};
}
