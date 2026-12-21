const modes=['economy','balanced','deep'];
const sources=['firecrawl','perplexity'];
const checkpoints=[1,2,3,4,5];

export function researchPlan(value={}){
 const {mode='balanced',checkpoint=null,paused=[]}=value;
 if(!modes.includes(mode)||checkpoint!==null&&!checkpoints.includes(checkpoint)||
    !Array.isArray(paused)||paused.length>2||paused.some(p=>!sources.includes(p)))return null;
 return {mode,checkpoint,paused:[...new Set(paused)].sort()};
}

export function readResearchPlan(raw){
 const value=raw?JSON.parse(raw):{};
 const plan=researchPlan(value);
 if(!plan)throw Error('Invalid saved research preferences');
 return {...plan,revision:value.revision||'',initialUsd:plan.checkpoint??(plan.mode==='economy'?1:5)};
}

export async function listPlan(env,workspaceId){
 const row=await env.DB.prepare('SELECT research_plan,full_research_policy FROM workspace_research_settings WHERE workspace_id=?').bind(workspaceId).first();
 return {...readResearchPlan(row?.research_plan),freeOnly:row?.full_research_policy==='free_only'};
}

// Isolate the switches from other concurrent workspaces, credentials and provider roles.
export function listEnvironment(env,plan,state){
 return Object.assign(Object.create(env),{pausedListSources:plan?.paused||[],
  recordListUsage:(provider,receipt)=>addSearchUsage(state,provider,receipt)});
}

export function deepEvidence(task,domain,key){
 const pages=[...(task.context||[]),task.page].filter(p=>p?.text?.trim()&&domain(p.url)===domain(task.url));
 const seen=new Set(pages.map(p=>key(p.url)));
 const content=new Set(pages.map(p=>p.text.toLowerCase().replace(/\s+/g,' ').trim()));
 if(seen.size>=2&&content.size>=2)return null;
 const links=pages.flatMap(p=>p.links||[]).filter(url=>domain(url)===domain(task.url)&&!seen.has(key(url)));
 const relevant=/about|product|service|project|reference|capabilit|production|kontakt|om-oss|tjänster|tjanster|projekt|referens|produktion/i;
 return {pages,followupUrls:links.filter(url=>relevant.test(url)).slice(0,1)};
}

// Counts are saved with the list, independently of the rolling event window.
export function addSearchUsage(state,provider,receipt){
 if(!receipt.sent)return;
 const totals=state.searchUsage||={};
 const item=totals[provider]||={requests:0,unknown:0,credits:0,micros:0};
 item.requests++;
 if(provider==='firecrawl'&&Number.isSafeInteger(receipt.reportedCredits))item.credits+=receipt.reportedCredits;
 else if(provider==='perplexity'&&receipt.outcome==='succeeded'&&Number.isSafeInteger(receipt.listPriceUsdMicros))item.micros+=receipt.listPriceUsdMicros;
 else item.unknown++;
}

export function usageSummary(state){
 const summary={...state.searchUsage};
 for(const r of state.scoutAudit?.receipts||[]){
  if(r.provider!=='openai')continue;
  const item=summary.openai||={requests:0,unknown:0,micros:0};
  if(r.billing!=='recorded'){item.unknown++;continue;}
  item.requests++;item.micros+=r.micros||0;
 }
 return Object.keys(summary).length?{searchUsage:summary}:{};
}
