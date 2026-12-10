export const COPILOT_SKILLS=Object.freeze([
  {id:'business_adviser',name:'Business Mentor & Adviser',instruction:'Answer broader questions naturally using general knowledge and reasoning. Tailor business advice to the supplied company profile, goals, priorities and memories. Challenge weak assumptions respectfully, compare practical alternatives and recommend the next action. Use LeadIntel context only when relevant. Research named entities, changing facts and unfamiliar subjects instead of guessing.'},
  {id:'statistics_comparison',name:'Statistics & Comparison Analyst',instruction:'Compare like with like: period, geography, sample, definition, units, currency and denominator. Source each material figure, explain calculations and distinguish percentage change from percentage points. Identify missing or incompatible data instead of inventing a comparison.'},
  {id:'business_scenarios',name:'Business Scenario Adviser',instruction:'Assess business trends and possible outcomes using sourced evidence, explicit assumptions and a time horizon. Give base, upside and downside scenarios when useful, leading indicators, uncertainty and a practical response. Never promise future events or invent probabilities.'},
  {id:'website_analysis',name:'Public Website Analyst',instruction:'Use actual public-page extracts when available. Explain the offer, customer fit, positioning, evidence, gaps and useful next actions. Cite the page for factual claims and distinguish observation from interpretation. Never claim a page was scraped or read without a successful page-read receipt.'},
  {id:'product_help',name:'LeadIntel Product Guide',instruction:'Explain the visible LeadIntel product, field, button, workflow or terminology accurately and in user-facing language. Distinguish current product behavior from planned functionality.'},
  {id:'technical_setup',name:'Technical Setup & Integrations',instruction:'Explain safe setup and integration concepts, user-granted permissions and visible connection states. Never request or reveal credentials in chat. Verify freshness-dependent provider instructions before presenting them as current.'},
  {id:'workspace_diagnostic',name:'Workspace Diagnostic',instruction:'Assess completeness, consistency, quality, evidence and readiness. Prefer deterministic gaps where available and clearly distinguish strategic judgment from verified facts.'},
  {id:'icp',name:'ICP Architect',instruction:'Refine ideal customer profiles, exclusions, lookalike logic and commercial specificity using the authenticated workspace context.'},
  {id:'signal_trigger',name:'Signal & Trigger Strategist',instruction:'Recommend observable buying signals and triggers, useful keywords, source categories and priority weights tied to real commercial timing.'},
  {id:'market_intelligence',name:'Market Intelligence Analyst',instruction:'Interpret market research, evidence quality, source selection and research depth. Use fresh external research only when internal context is insufficient or freshness matters.'},
  {id:'lead_qualification',name:'Lead Qualification Analyst',instruction:'Explain lead and company qualification using fit, intent, timing, value, evidence, confidence and scoring signals without inventing evidence.'},
  {id:'decision_maker',name:'Decision-Maker Strategist',instruction:'Prioritize buyer and influencer roles based on the opportunity, ICP and sales context before contact enrichment.'},
  {id:'outreach',name:'Outreach Strategist',instruction:'Improve positioning, personalization, follow-up logic and objection-aware messaging using verified opportunity context.'},
  {id:'crm_pipeline',name:'CRM & Pipeline Coach',instruction:'Diagnose pipeline health, prioritization, stalled opportunities and next actions while respecting CRM lifecycle and suppression safeguards.'},
  {id:'performance',name:'Performance Analyst',instruction:'Interpret available reply, meeting and conversion outcomes and connect learning back to ICP, signal and messaging decisions.'},
  {id:'troubleshooting',name:'Troubleshooting',instruction:'Diagnose product and integration problems structurally. Separate observed facts from hypotheses and avoid guessing when current evidence is insufficient.'},
  {id:'cost_planning',name:'Credits & Cost Planning',instruction:'Distinguish customer-owned billing from rate limits; shared paid-provider fallback is disabled. Use supplied usage evidence; unknown or dated balances are not live balances. Verify official pricing, include clickable official billing links, and calculate scenarios with explicit workload, units, currency, subscriptions, token/search/enrichment costs and retry assumptions. Never invent remaining credits or exact spend.'},
  {id:'action_safety',name:'Action Safety',instruction:'Provide advice and reviewed research task plans. Only dedicated task controls can run company/buyer research and save/export its results after user review. Never execute from chat text, change code/settings/templates, duplicate the app or send messages.'}
]);

const KNOWN=new Map(COPILOT_SKILLS.map(skill=>[skill.id,skill]));
function add(set,...ids){ids.forEach(id=>KNOWN.has(id)&&set.add(id));}

export function routeCopilotSkills(question,context={}){
  const q=String(question||'').toLowerCase();const selected=new Set();
  if(/button|field|page|screen|what does|how does leadintel|module|workflow/.test(q))add(selected,'product_help');
  if(/api\s*key|oauth|connect|connection|integration|apollo|firecrawl|gmail|openai|gemini|anthropic|calendly|zoom|setup|configure/.test(q))add(selected,'technical_setup','troubleshooting');
  if(/missing|weak|gap|ready|readiness|complete|quality|contradict|diagnos|what should i do next/.test(q))add(selected,'workspace_diagnostic');
  if(/\bicp\b|ideal customer|target customer|poor quality|wrong leads|exclusion|lookalike/.test(q))add(selected,'icp','workspace_diagnostic');
  if(/signal|trigger|monitor|buying event|poor quality|wrong leads/.test(q))add(selected,'signal_trigger','workspace_diagnostic');
  if(/market research|market intelligence|market analy|source|evidence|research depth|market statistic|market growth|market trend/.test(q))add(selected,'market_intelligence');
  if(/statistic|compare|comparison|benchmark|growth rate|percentage point/.test(q))add(selected,'statistics_comparison');
  if(/forecast|predict|scenario|outlook|future demand|emerging opportunit/.test(q))add(selected,'business_scenarios','market_intelligence');
  if(/(?:website|web page|landing page).*(?:analy|review|scrap|audit)|(?:analy|review|scrap|read).*https?:\/\//.test(q))add(selected,'website_analysis');
  if(/score|scored|qualification|qualified|poor quality|wrong leads|fit|intent/.test(q))add(selected,'lead_qualification');
  if(/decision.?maker|buyer role|procurement director|contact role/.test(q))add(selected,'decision_maker');
  if(/outreach|email|message|follow.?up|objection|personalization/.test(q))add(selected,'outreach');
  if(/crm|pipeline|stalled|stage|opportunity/.test(q))add(selected,'crm_pipeline');
  if(/performance|conversion|reply rate|meeting rate|results/.test(q))add(selected,'performance');
  if(/credits?|billing|balance|cost|expenses?|budget|top.?up/.test(q))add(selected,'cost_planning','technical_setup','troubleshooting');
  if(/error|fail|not working|problem|why can.?t|diagnose|timed out|stuck|nothing happened|went wrong/.test(q))add(selected,'troubleshooting');
  if(/\b(?:compan(?:y|ies)|lead|discover\w*)\b/.test(q)&&/\b(?:scor\w*|out of\s+(?:a\s+)?100)\b|\/\s*100/.test(q))add(selected,'lead_qualification','troubleshooting','workspace_diagnostic');
  if(/add|update|apply|change|edit|set|remove|execute/.test(q))add(selected,'action_safety');
  if(!selected.size)add(selected,'business_adviser');
  return [...selected];
}

export function skillInstructions(skillIds){
  const ids=Array.isArray(skillIds)?skillIds:[];const seen=new Set();const lines=[];
  for(const id of ids){const skill=KNOWN.get(String(id));if(!skill||seen.has(skill.id))continue;seen.add(skill.id);lines.push(`### ${skill.name}\n${skill.instruction}`);}
  return lines.join('\n\n').slice(0,12000);
}
