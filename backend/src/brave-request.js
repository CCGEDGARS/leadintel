import {sha256} from './security.js';

// Brave Search API transport: a second, independent search index for company discovery (owner decision,
// 23 Dec 2026). The platform's own key (Worker secret BRAVE_SEARCH_API_KEY); nothing is sent without it.
// GET https://api.search.brave.com/res/v1/web/search with q, country (two letters), count (at most 20) and
// offset; the key goes in X-Subscription-Token. List price 5 USD per 1,000 requests, 50 requests a second
// (Brave Search API documentation and pricing pages, read 23 Dec 2026). The receipts below are the usage record:
// one per request sent, with the list price only for an answered request. Only the website address of a result is passed on; Brave's
// own titles and descriptions are never kept (its terms forbid storing search results).
export const BRAVE_RECEIPT_EVENT='service.brave_search';
export const BRAVE_SEARCH_PRICE_USD_MICROS=5000;
export const BRAVE_MAX_RESULTS=20;
// Brave searches one list may send. Twelve cover the first plan (Scout's phrases and the planner's eight) for 0.06 USD.
export const BRAVE_LIST_CAP=12;

export const braveSearchOn=env=>env?.SCOUT_SECOND_INDEX==='brave'&&typeof env.BRAVE_SEARCH_API_KEY==='string'&&env.BRAVE_SEARCH_API_KEY.length>0;

let regions;
// English country name to its two-letter code, from the runtime's own region names.
export function braveCountry(name){
 const wanted=String(name||'').trim().toLowerCase();if(!wanted)return '';
 if(!regions){
  regions=new Map();const names=new Intl.DisplayNames(['en'],{type:'region'}),letters='ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for(const a of letters)for(const b of letters){let label;try{if(Intl.getCanonicalLocales('und-'+a+b)[0]==='und-'+a+b)label=names.of(a+b);}catch{}if(label&&label!==a+b&&!regions.has(label.toLowerCase()))regions.set(label.toLowerCase(),a+b);}
 }
 return regions.get(wanted)||'';
}
// The one country a company search is about: the list's only market, or the only one of its markets the query names.
// Firecrawl's search assumes the United States when no country is sent (its API reference, read 24 Dec 2026), so a
// German list got American and Austrian pages for German trade words. Undefined when the country is not clear.
export function listSearchCountry(markets=[],query=''){
 const text=String(query).toLowerCase(),named=markets.length===1?markets:markets.filter(name=>name&&text.includes(String(name).toLowerCase()));
 const code=named.length===1?braveCountry(named[0]):'';
 return code?{code,name:String(named[0])}:undefined;
}
async function receipt(env,workspaceId,value){
 try{await env.DB.prepare('INSERT INTO audit_events(id,workspace_id,event_type,entity_type,entity_id,metadata_json,created_at) VALUES(?,?,?,?,?,?,?)').bind(value.id,workspaceId,BRAVE_RECEIPT_EVENT,'provider_usage','brave',JSON.stringify(value),value.at).run();}
 catch{/* a usage record is best effort; the list's own ledger still counts the call */}
}
// One search. Returns {status,results:[{url,title,description}],micros}; never throws for a refusal or a timeout,
// because the second index only adds to what the first one found.
export async function searchBrave(env,workspaceId,{query,country,maxResults=BRAVE_MAX_RESULTS,signal,fetchImpl=fetch,purpose='company_list'}={}){
 const q=String(query??'').trim().slice(0,400);
 if(!braveSearchOn(env)||!workspaceId||!q)return {status:'off',results:[],micros:0};
 const url=new URL('https://api.search.brave.com/res/v1/web/search');
 url.searchParams.set('q',q);url.searchParams.set('count',String(Math.max(1,Math.min(BRAVE_MAX_RESULTS,Math.floor(Number(maxResults)||BRAVE_MAX_RESULTS)))));
 url.searchParams.set('extra_snippets','false');
 const iso=braveCountry(country);if(iso)url.searchParams.set('country',iso);
 const started=Date.now(),at=new Date(started).toISOString(),timeout=AbortSignal.timeout(8000),requestSignal=signal?AbortSignal.any([signal,timeout]):timeout;
 const fingerprint=await sha256(JSON.stringify([workspaceId,'brave',iso,q]));
 const save=values=>receipt(env,workspaceId,{version:1,id:crypto.randomUUID(),at,purpose,fingerprint,sent:true,...values,elapsedMs:Math.max(0,Date.now()-started),priceBasis:'brave-search-20261223; list price per answered request'});
 let response;
 try{response=await fetchImpl(url,{headers:{Accept:'application/json','X-Subscription-Token':env.BRAVE_SEARCH_API_KEY},signal:requestSignal});}
 catch{await save({outcome:requestSignal.aborted?'interrupted':'network_error',httpStatus:null,results:0,listPriceUsdMicros:0});return {status:'failed',results:[],micros:0};}
 let body;try{body=await response.json();}catch{}
 const rows=response.ok&&Array.isArray(body?.web?.results)?body.web.results:null;
 const micros=rows?BRAVE_SEARCH_PRICE_USD_MICROS:0;
 await save({outcome:rows?'succeeded':response.status===429?'rate_limited_upstream':[401,403].includes(response.status)?'rejected_key':'failed',httpStatus:response.status,results:rows?rows.length:0,listPriceUsdMicros:micros});
 if(!rows)return {status:'failed',httpStatus:response.status,results:[],micros};
 // Brave's terms (section on use restrictions, read 23 Dec 2026) forbid storing or caching its search results beyond
 // transient use, so only the website address is passed on as a candidate to read; Brave's title and description are dropped here.
 const results=rows.flatMap(row=>/^https:\/\//i.test(String(row?.url||''))?[{url:row.url,searchProvider:'brave'}]:[]).slice(0,BRAVE_MAX_RESULTS);
 return {status:'succeeded',httpStatus:response.status,results,micros};
}
// Adds the second index to a list's search: the same query goes to both, the first index's rows come first and
// Brave's new websites follow. Register and size lookups (queries with site:) and everything past the list's cap
// go to the first index only. A Brave failure changes nothing.
const host=value=>{try{return new URL(/^https?:/i.test(String(value))?value:'https://'+value).hostname.toLowerCase().replace(/^www\./,'');}catch{return '';}};
// A page of this website was read by LeadIntel itself: from here on the company's own site is the source.
export function secondIndexRead(state,url){const use=state?.secondIndex;if(!use?.hosts?.length)return;const h=host(url);if(h)use.hosts=use.hosts.filter(value=>value!==h);}
// Brave's terms forbid keeping its search results. When a list finishes, stops or fails, every address that only
// Brave supplied and LeadIntel never read is removed from the queue, the already-seen list and the notes.
export function dropUnreadSecondIndex(state){
 const use=state?.secondIndex;if(!use||!Array.isArray(use.hosts))return 0;
 const gone=new Set(use.hosts),mine=value=>gone.has(host(value));let removed=0;
 if(gone.size)for(const [key,url] of [['pending',task=>task?.url],['seen',value=>value],['reviews',row=>row?.url]]){
  if(!Array.isArray(state[key]))continue;
  const kept=state[key].filter(item=>!mine(url(item)));removed+=state[key].length-kept.length;state[key]=kept;
 }
 delete use.hosts;use.removed=(use.removed||0)+removed;
 return removed;
}
// The same cleanup for a list that was stopped outside its own run (paused, permission changed, run failed).
export async function purgeSecondIndex(env,workspaceId,listId){
 try{
  const row=await env.DB.prepare("SELECT state_json FROM company_lists WHERE id=? AND workspace_id=? AND status NOT IN ('queued','running') AND json_type(state_json,'$.secondIndex.hosts')='array'").bind(listId,workspaceId).first();
  if(!row)return 0;
  const state=JSON.parse(row.state_json),removed=dropUnreadSecondIndex(state);
  await env.DB.prepare("UPDATE company_lists SET state_json=? WHERE id=? AND workspace_id=? AND status NOT IN ('queued','running')").bind(JSON.stringify(state),listId,workspaceId).run();
  return removed;
 }catch{return 0;}
}
export function withBraveSearch(search,{env,workspaceId,state,market,spend,observe=()=>{},fetchImpl}={}){
 if(!braveSearchOn(env))return search;
 return async(query,options={})=>{
  const use=state.secondIndex||={provider:'brave',calls:0,micros:0,added:0};
  const eligible=typeof query==='string'&&!/\bsite:/i.test(query)&&use.calls<BRAVE_LIST_CAP;
  if(!eligible)return search(query,options);
  use.calls++;
  const [first,second]=await Promise.all([search(query,options),searchBrave(env,workspaceId,{query,country:market,signal:options.signal,fetchImpl}).catch(()=>({status:'failed',results:[],micros:0}))]);
  const rows=(Array.isArray(first)?first:first?.results||[]).filter(row=>row?.url);
  const seen=new Set(rows.map(row=>host(row.url))),extra=[];
  for(const row of second.results){const h=host(row.url);if(!h||seen.has(h))continue;seen.add(h);extra.push(row);}
  use.micros+=second.micros;use.added+=extra.length;
  // Remembered only while the list runs, so the addresses Brave alone supplied can be removed if LeadIntel never reads them.
  use.hosts=[...new Set([...(use.hosts||[]),...extra.map(row=>host(row.url))])].slice(0,400);
  if(second.micros&&spend)spend(state).used+=second.micros;
  observe({provider:'brave',operation:'search',status:second.status==='succeeded'?'succeeded':'failed',results:extra.length,...(second.httpStatus?{httpStatus:second.httpStatus}:{})});
  if(!extra.length)return first;
  const merged=[...rows,...extra];
  const providers=[...new Set([...(first?.searchProviders||first?.results?.searchProviders||rows.map(row=>row.searchProvider).filter(Boolean)),'brave'])];
  Object.defineProperty(merged,'searchProviders',{value:providers});
  return merged;
 };
}
// Owner check of what the second index returns for a few queries: websites only, nothing saved but the usage receipts.
export async function braveProbe(env,workspaceId,{queries,market}={}){
 if(!braveSearchOn(env))return {configured:false,results:[]};
 const list=(Array.isArray(queries)?queries:[]).map(value=>String(value??'').trim()).filter(Boolean).slice(0,8),results=[];
 for(const query of list){
  const found=await searchBrave(env,workspaceId,{query,country:market,purpose:'interactive_research'});
  results.push({query,status:found.status,...(found.httpStatus?{httpStatus:found.httpStatus}:{}),hosts:[...new Set(found.results.map(row=>new URL(row.url).hostname.replace(/^www\./,'')))]});
 }
 return {configured:true,results};
}
