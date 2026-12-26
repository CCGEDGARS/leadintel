import {sha256} from './security.js';
import {FIRECRAWL_PURPOSES} from './firecrawl-request.js';
import {creditFailure,recordProviderCredit} from './provider-credit-health.js';

// Perplexity Search API transport (owner decision, 26 Nov 2026: Perplexity searches, Firecrawl reads pages, the AI
// engine reasons). Every workspace uses its own key. One request carries one query; Perplexity answers with ranked
// results that hold the page's query-relevant text (`snippet`), not the whole page. List price 0.005 USD per answered
// request, failed requests are not billed, 50 query units per second per key (Perplexity pricing and rate-limit pages,
// read 26 Nov 2026, dossier Izpete/perplexity-search-api). There is no balance endpoint, so the receipts below are the
// only usage record: one per request sent, with the list price only for an answered request.
export const PERPLEXITY_RECEIPT_EVENT='service.perplexity_search';
export const PERPLEXITY_SEARCH_PRICE_USD_MICROS=5000;
export const PERPLEXITY_MAX_RESULTS=20;
// `search_type: "people"` searches professional profiles at the same price and may return 50 (page read 25 Dec 2026).
export const PERPLEXITY_MAX_PEOPLE=50;
// One request may carry up to five queries; it is billed once and spends one rate-limit unit per query, and
// `max_results` covers all of them together (API reference and rate-limit page, read 26 Nov 2026).
export const PERPLEXITY_MAX_QUERIES=5;
const RETRY_WAIT_MAX_MS=2000;
async function receipt(env,workspaceId,value,requireReceipt){
  try{
    const saved=await env.DB.prepare('INSERT INTO audit_events(id,workspace_id,event_type,entity_type,entity_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?)').bind(value.id,workspaceId,PERPLEXITY_RECEIPT_EVENT,'provider_usage','perplexity',JSON.stringify(value),value.at).run();
    if(requireReceipt){
      if(saved?.meta?.changes!==1)throw Error('Missing receipt');
      requireReceipt(value);
    }
    // The same bound as the Firecrawl receipts: 30 days and 10,000 rows per workspace, pruned once a minute.
    if(value.prune)await env.DB.prepare("DELETE FROM audit_events WHERE workspace_id=? AND event_type=? AND (created_at<? OR id IN (SELECT id FROM audit_events WHERE workspace_id=? AND event_type=? ORDER BY created_at DESC,rowid DESC LIMIT -1 OFFSET 10000))").bind(workspaceId,PERPLEXITY_RECEIPT_EVENT,new Date(Date.now()-30*86400000).toISOString(),workspaceId,PERPLEXITY_RECEIPT_EVENT).run();
   }catch{
    if(requireReceipt)throw Object.assign(Error('Search usage could not be recorded.'),{code:'scout_spend_unknown'});
    // Ordinary usage records remain best effort.
  }
}
const lastPruned=new Map();
// Retry-After in seconds or as an HTTP date; without one, wait a second. Never longer than two seconds: a search
// step must not hold a research slice, and a second rate limit is returned to the caller.
function retryWaitMs(response){
  const value=String(response.headers.get('retry-after')||'').trim();
  const ms=/^\d+(?:\.\d+)?$/.test(value)?Number(value)*1000:Number.isFinite(Date.parse(value))?Date.parse(value)-Date.now():1000;
  return Math.max(0,Math.min(RETRY_WAIT_MAX_MS,ms));
}
const pause=(ms,signal)=>new Promise((resolve,reject)=>{const timer=setTimeout(resolve,ms);signal.addEventListener('abort',()=>{clearTimeout(timer);reject(signal.reason);},{once:true});});
// Inside a buyer search the list price of the search is reserved before it is sent and counted when it was answered
// (buyer-ai-spend.js); with the owner's dollar stop reached, the search is not sent.
export async function requestPerplexitySearch(env,workspaceId,options={}){
  const meter=env?.BUYER_AI_SPEND;
  if(!meter||!workspaceId||!options?.credential?.apiKey)return sendPerplexitySearch(env,workspaceId,options);
  const settle=await meter.fixed(PERPLEXITY_SEARCH_PRICE_USD_MICROS);
  let answered=false;
  try{const response=await sendPerplexitySearch(env,workspaceId,options);answered=Boolean(response?.ok);return response;}
  finally{await settle(answered);}
}
async function sendPerplexitySearch(env,workspaceId,{credential,query,maxResults=10,country,searchType,domains,signal,fetchImpl=fetch,purpose='interactive_research',sleep=pause,requireReceipt}={}){
  // A single query is sent as a string, as before; a list is sent as up to five non-blank queries.
  const queries=(Array.isArray(query)?query:[query]).map(value=>String(value??'').trim()).filter(Boolean).slice(0,PERPLEXITY_MAX_QUERIES);
  if(!workspaceId||!credential?.apiKey||!queries.length)throw Error('A workspace Perplexity connection is required');
  const payload={query:Array.isArray(query)?queries:String(query),max_results:Math.max(1,Math.min(searchType==='people'?PERPLEXITY_MAX_PEOPLE:PERPLEXITY_MAX_RESULTS,Math.floor(Number(maxResults)||10))),...(searchType==='people'?{search_type:'people'}:{})};
  // A country bias (ISO 3166-1 alpha-2) leans results to one country; it is not a strict filter (API reference, 26 Nov 2026).
  const iso=String(country||'').trim().toUpperCase();if(/^[A-Z]{2}$/.test(iso))payload.country=iso;
  // Results from these websites only, at most 20 (API reference, read 25 Dec 2026).
  if(domains?.length)payload.search_domain_filter=domains.slice(0,20);
  const requestSignal=signal||AbortSignal.timeout(20000);requestSignal.throwIfAborted();
  const fingerprint=await sha256(JSON.stringify([workspaceId,payload.search_type||'search',payload.max_results,payload.query,...(payload.search_domain_filter?[payload.search_domain_filter]:[])]));
  for(let attempt=1;;attempt++){
    const started=Date.now(),at=new Date(started).toISOString(),minute=Math.floor(started/60000),prune=lastPruned.get(workspaceId)!==minute;
    if(prune){if(lastPruned.size>=1000)lastPruned.clear();lastPruned.set(workspaceId,minute);}
    const save=values=>receipt(env,workspaceId,{version:1,id:crypto.randomUUID(),at,purpose:FIRECRAWL_PURPOSES.includes(purpose)?purpose:'interactive_research',fingerprint,requestedResults:payload.max_results,attempt,sent:true,...values,elapsedMs:Math.max(0,Date.now()-started),priceBasis:'perplexity-search-20261126; list price per answered request, not a provider invoice',prune},requireReceipt);
    let response;
    try{response=await fetchImpl('https://api.perplexity.ai/search',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json',Authorization:`Bearer ${credential.apiKey}`},body:JSON.stringify(payload),signal:requestSignal});}
    catch(cause){await save({outcome:requestSignal.aborted?'interrupted':'network_error',httpStatus:null,results:0,listPriceUsdMicros:0});throw cause;}
    let result;try{result=await response.clone().json();}catch{}
    const answered=response.ok&&Array.isArray(result?.results),exhausted=creditFailure(response.status,result?.error?.message||result?.error||result?.message);
    if(exhausted||answered)await recordProviderCredit(env,{workspaceId,provider:'perplexity',kind:exhausted?'failed':'recovered',source:'customer'});
    await save({outcome:answered?'succeeded':exhausted?'credits_exhausted':response.status===429?'rate_limited_upstream':[401,403].includes(response.status)?'rejected_key':'failed',httpStatus:response.status,results:answered?result.results.length:0,listPriceUsdMicros:answered?PERPLEXITY_SEARCH_PRICE_USD_MICROS:0});
    if(requireReceipt||response.status!==429||attempt>1)return response;
    await sleep(retryWaitMs(response),requestSignal);requestSignal.throwIfAborted();
  }
}

export async function searchPerplexityWeb(env,workspaceId,{credential,query,maxResults,signal,fetchImpl,purpose}){
  const timeout=AbortSignal.timeout(20000);
  const response=await requestPerplexitySearch(env,workspaceId,{credential,query,maxResults,signal:signal?AbortSignal.any([signal,timeout]):timeout,fetchImpl,purpose});
  if(!response.ok)throw Error(`Perplexity request failed (${response.status})`);
  const payload=await response.json();
  if(!Array.isArray(payload.results))throw Error('Invalid Perplexity search response');
  const results=payload.results.flatMap(row=>{
    if(!/^https?:\/\//i.test(String(row?.url||'')))return [];
    return [{url:row.url,title:String(row.title||''),description:String(row.snippet||'').slice(0,300),date:String(row.date||''),evidenceKind:'search_excerpt'}];
  });
  return {provider:'perplexity',web_search:true,results,sources:results.map(({url,title})=>({url,title}))};
}

// Sonar Chat Completions ended on 27 September 2026 (HTTP 403 chat_completions_not_available).
// The Agent API rejects unknown fields; a request with a model and no tools does not search the web.
export async function extractPerplexityEvidence({apiKey,model,prompt,system,maxOutputTokens=3000,signal,fetchImpl=fetch}){
 const response=await fetchImpl('https://api.perplexity.ai/v1/agent',{
  method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json'},signal,
  body:JSON.stringify({model:String(model||'sonar').includes('/')?model:'perplexity/'+(model||'sonar'),max_output_tokens:Math.min(8000,Math.max(1,Math.floor(Number(maxOutputTokens)||3000))),
   instructions:system||'Extract sourced business facts only from the supplied passages. Return JSON.',input:prompt})
 });
 if(!response.ok)throw Error('Perplexity extraction request failed ('+response.status+')');
 const result=await response.json(),message=(Array.isArray(result.output)?result.output:[]).find(item=>item?.type==='message');
 const text=(Array.isArray(message?.content)?message.content:[]).filter(part=>part?.type==='output_text').map(part=>part.text||'').join('');
 if(result.status!=='completed'||!text)throw Error('Incomplete Perplexity extraction');
 return {text,usage:{input_tokens:result.usage?.input_tokens,output_tokens:result.usage?.output_tokens}};
}
