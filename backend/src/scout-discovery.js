// Companies-only discovery. No default service key, hidden specialist, automatic
// model retry, contact lookup, or change to the ordinary Buyers search order.
import {workspaceCredential,observeSpecialist} from './ai-task-routing.js';
import {searchWeb} from './ai-provider.js';
import {requireWorkspaceServiceCredential} from './service-integrations.js';
import {requestFirecrawl} from './firecrawl-request.js';
import {requestPerplexitySearch,PERPLEXITY_SEARCH_PRICE_USD_MICROS} from './perplexity-request.js';
import {spendLedger} from './company-list-spend.js';
import {scoutPublisher,scoutPublicCapture} from './scout-primary.js';

const fail=(code,message)=>Object.assign(Error(message),{code});
const unconfirmed=()=>fail('scout_spend_unknown','Research stopped. A provider charge or usage receipt is unconfirmed. Reconcile it before continuing.');
const exhausted=()=>fail('scout_limit','The bounded search allowance is exhausted. Verified matches are retained.');
const quota=()=>fail('scout_quota','The search provider reported a quota or billing limit. No further search was sent.');
const whole=n=>Number.isSafeInteger(n)&&n>=0;
const validId=s=>typeof s==='string'&&/^[A-Za-z0-9._:-]{1,160}$/.test(s);
const contextLimit=128000,outputLimit=4000,toolFee=10000;
// USD millionths. Web search is limited to 128K context, below the 272K
// long-context threshold. Count cached input at full price, reserve a cache
// write for every input token and allow one web tool call per Response.
// https://developers.openai.com/api/docs/pricing
// https://developers.openai.com/api/docs/guides/tools-web-search
const rates=new Map([['gpt-6.1-sol',[2,10]],['gpt-6-luna',[.1,.5]],['gpt-6.3-astra',[8,40]]]);
export function scoutWebCost(model,receipt){
 const rate=rates.get(model);
 if(!rate)throw fail('research_price','This workspace search model has no reviewed Scout rate.');
 const [input,output]=rate;
 const reserve=Math.ceil(contextLimit*input*1.25+outputLimit*output+toolFee);
 if(receipt===undefined)return reserve;
 const r=receipt;
 if(!r||!validId(r.requestId)||r.model!==model||!['completed','incomplete','failed'].includes(r.status)||
    !whole(r.input)||!r.input||r.input>contextLimit||!whole(r.output)||r.output>outputLimit||
    !whole(r.cacheWrite)||r.cacheWrite>r.input||!Array.isArray(r.tools)||r.tools.length!==1||
    r.tools.some(x=>!validId(x?.id)||!['completed','failed'].includes(x.status)))throw unconfirmed();
 return Math.ceil((r.input+.25*r.cacheWrite)*input+r.output*output+r.tools.length*toolFee);
}

export function scoutScope(env,workspaceId){
 if(env?.SCOUT_DISCOVERY_MODE!=='scout_first'||!['auto','openai','perplexity'].includes(env.SCOUT_DISCOVERY_INDEX??'auto'))return false;
 if(typeof workspaceId!=='string'||!workspaceId||workspaceId.length>160||workspaceId.trim()!==workspaceId||workspaceId==='*')return false;
 // No wildcard or implicit rollout. A conflicting configuration fails closed.
 if(env.SCOUT_DISCOVERY_AUDIENCE!==undefined)
  return env.SCOUT_DISCOVERY_AUDIENCE==='all_workspaces'&&env.SCOUT_DISCOVERY_WORKSPACE===undefined;
 return env.SCOUT_DISCOVERY_WORKSPACE===workspaceId;
}
export const unresolvedScoutCharge=state=>state.scoutAudit?.stop==='scout_spend_unknown'||Boolean(state.scoutReasoningHold)||
 state.scoutAudit?.receipts?.some(x=>x.billing==='reserved'||x.billing==='unknown');
// A reasoning call left pending by an ended lease was reserved at its worst case on the
// $5 ledger in the same write that recorded it as pending. That reservation is its charge.
// PR 1384 (slow Firecrawl searches settle as estimates) went live after this time.
const LEGACY_FIRECRAWL_HOLD_BEFORE=Date.parse('2026-12-22T17:00:00Z');
export function settlePendingReasoning(state){
 if(state.scoutReasoningPending?.length)state.scoutReasoningPending=[];
 // A Firecrawl search left unknown by the code before PR 1384 (a search cut at 6 s, Denmark list 7a96f965) cost at
 // most its reserved credits and no AI money: that reservation is its estimate. Only searches written before that
 // code went live qualify; a page read, a receipt with any reported charge and every later anomaly stay held.
 const a=state.scoutAudit,receipts=a?.receipts||[];
 for(const r of receipts)if(r.provider==='firecrawl'&&r.billing==='unknown'&&r.stage!=='recovery_read'&&!(r.reservedMicros>0)&&
  r.credits==null&&r.reportedCredits==null&&Number(r.reservedCredits)>0&&Date.parse(r.at)<LEGACY_FIRECRAWL_HOLD_BEFORE)
  Object.assign(r,{billing:'estimated',credits:r.reservedCredits});
 if(a?.stop==='scout_spend_unknown'&&!state.scoutReasoningHold&&!receipts.some(x=>x.billing==='reserved'||x.billing==='unknown'))delete a.stop;
 // Lists stopped before this rule kept only the pending ids as their hold. Release that
 // stop unless a real hold (unconfirmed usage, unsettled search receipt, quota) remains.
 if(state.failureCode==='scout_spend_unknown'&&!scoutBillingHold({...state,failureCode:''}))state.failureCode='';
}
// Applies to the saved list even if a later deployment disables discovery.
// A persisted reservation is a hold only after the current lease ends.
export function scoutBillingHold(state){
 if(unresolvedScoutCharge(state)||state.failureCode==='scout_spend_unknown')return 'scout_spend_unknown';
 if(state.scoutAudit?.stop==='scout_quota'||state.failureCode==='scout_quota')return 'scout_quota';
 return '';
}
const keyOf=q=>q.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
const sameDomain=u=>new URL(u).hostname.toLowerCase().replace(/^www\./,'');
// Firecrawl applies its hit limit before the client can discard duplicates.
// Only transmit hostnames for public sites this very list read AND retained.
// No CRM names or cross-list data, no increase in the search or read budget.
// https://docs.firecrawl.dev/api-reference/endpoint/search
const searchPage=10;
const socialHosts=['linkedin.com','facebook.com','instagram.com','x.com','twitter.com','youtube.com','tiktok.com'];
function gapPublishers(state){
 const seen=new Set(state.scoutReadHosts||[]),kept=new Set();
 for(const {domain} of state.results){
  if(kept.size>=searchPage)break;
  if(seen.has(domain)&&typeof domain==='string'&&domain.length<=253&&
     /^(?:[a-z0-9][a-z0-9-]{0,62}\.)+[a-z]{2,63}$/.test(domain)&&scoutPublisher('https://'+domain+'/'))kept.add(domain);
 }
 return [...kept];
}
// Company discovery needs a current first-party site. Documents remain
// available to explicit evidence workflows, never to paid discovery recovery.
export function discoveryDocument(value){
 try{
  const url=new URL(value);
  return /\.pdf(?:$|[?#/;])/i.test(decodeURIComponent(url.pathname))||
    [...url.searchParams.values()].some(v=>/^(?:pdf|.*\.pdf)$/i.test(v));
 }catch{return true;}
}
export function createScoutDiscovery({env,workspaceId,state,guard,checkpoint,mainResearcher,indexCheckOnly=false,countryOf=()=>undefined}){
 if(!scoutScope(env,workspaceId))return null;
 const v2=env.SCOUT_DISCOVERY_V2==='on'&&!indexCheckOnly;
 const connect=async provider=>{
  try{return await requireWorkspaceServiceCredential(env,workspaceId,provider);}
  catch(e){if(e.code==='SERVICE_NOT_CONFIGURED'||e.status===400||e.status===409||/connect your own/i.test(e.message))return null;throw e;}
 };
 const plan=async()=>{
  const desired=env.SCOUT_DISCOVERY_INDEX??'auto';
  const openai=desired==='perplexity'?null:await workspaceCredential(env,workspaceId,'openai');
  const perplexity=desired==='openai'?null:await connect('perplexity');
  // Use the independent index first when ordinary discovery already selects
  // one of these. Never infer successful separation from these settings.
  const indexes=mainResearcher==='openai'?[perplexity,openai]:[openai,perplexity];
  // Adapt only within the configured index policy. Never switch after an unknown charge.
  if(v2&&desired==='auto'){
   const penalty=provider=>{
    const last=state.scoutAudit?.receipts?.findLast(r=>r.provider===provider&&r.billing==='recorded');
    return !last?0:!last.usable?2:last.elapsedMs>15000?1:0;
   };
   indexes.sort((a,b)=>penalty(a?.provider)-penalty(b?.provider));
  }
  return indexes.filter(x=>x?.apiKey&&(x.provider!=='openai'||rates.has(x.model)&&!state.scoutAudit?.webDown));
 };
 const check=async signal=>{
  signal?.throwIfAborted();await guard();
  if(!scoutScope(env,workspaceId))throw fail('scout_disabled','Scout is disabled. Start ordinary search to continue.');
  if(state.scoutAudit?.stop)throw state.scoutAudit.stop==='scout_quota'?quota():unconfirmed();
 };
 // Only a durable, explicitly unsent gate receipt releases a reservation.
 // Keep it outside the paid attempt and query history so Resume can retry.
 async function releaseLocalGate(a,r,response,usage){
  if(response.status!==429||usage?.sent!==false||usage.outcome!=='rate_limited_locally'||
     !validId(usage.id)||usage.estimatedCredits!==0||!(usage.reportedCredits===null||usage.reportedCredits===0))return false;
  a.lastLocalRefusal={requestId:usage.id,stage:r.stage,operation:r.operation,http:429,sent:false,credits:0};
  a.receipts=a.receipts.filter(item=>item!==r);
  if(r.stage==='recovery_read')a.extract=false;
  else{a.firecrawl--;a.recoveryConsidered=false;}
  await checkpoint();
  return true;
 }
 const localThrottle=()=>Object.assign(fail('scout_local_rate_limit','Firecrawl is temporarily rate limited. No request was sent.'),{httpStatus:429});
 async function search(query,{signal,receipt,remaining,primary,observe}){
  await check(signal);
  const a=state.scoutAudit??={version:1,tactic:'local-first-v1',index:env.SCOUT_DISCOVERY_INDEX??'auto',receipts:[],skips:[],webCalls:0,webRequests:0,firecrawl:0};
  if(a.index!==(env.SCOUT_DISCOVERY_INDEX??'auto'))throw fail('scout_settings','Search settings changed. Review the saved results before starting another list.');
  if(remaining<=0)return [];
  // A small Swedish steel brief commonly plans two sequential paid searches
  // before any company can be assessed. Ask for both activities together.
  // Keep the focused second pass when the first queue is shallow or filtered.
  const seeds=state.scoutFirstQueries;
  const pair=v2&&primary&&remaining<=6&&seeds?.length===2&&
   seeds.every(item=>item.market==='Sweden')&&seeds[0].topic==='build'&&seeds[1].topic==='workshop';
  const combined='industribyggnader stålhallar stålkonstruktioner egen verkstad montage stålentreprenör Sverige';
  if(pair&&query===seeds[1].query){
   const first=a.receipts.find(x=>x.query===keyOf(combined)&&x.provider==='openai'&&x.status==='succeeded'&&x.billing==='recorded');
   const queued=new Set((state.pending||[]).filter(t=>first&&t.scoutReceiptId===first.id&&scoutPublisher(t.url)&&!t.context&&!t.page)
    .map(t=>sameDomain(t.url)));
   if(first&&queued.size>=Math.max(8,remaining*2)){
    a.skips.push({operation:receipt.id,provider:'openai',reason:'combined_coverage',queued:queued.size});
    return [];
   }
  }
  const indexes=primary?await plan():[];
  if(primary&&!indexes.length)a.missingIndex=true;
  const routes=[...indexes,{provider:'firecrawl'}];
  for(const entry of routes){
   await check(signal);
   const provider=entry.provider,web=provider==='openai',fc=provider==='firecrawl';
   if(!['openai','firecrawl','perplexity'].includes(provider))throw fail('scout_settings','Unsupported search index.');
   if(a.down?.includes(provider)){a.skips.push({operation:receipt.id,provider,reason:'quota'});continue;}
   if(fc&&a.recoveryConsidered)break;
   if(fc)a.recoveryConsidered=true;
   const actualQuery=web&&pair&&query===seeds[0].query?combined:query;
   if(a.receipts.some(x=>x.provider===provider&&x.query===keyOf(actualQuery))){
    a.skips.push({operation:receipt.id,provider,reason:'duplicate_query'});continue;
   }
   const connection=fc?await connect(provider):entry;
   if(!connection){
    a.skips.push({operation:receipt.id,provider,reason:'not_configured'});
    observe({provider,operation:'search',status:'skipped',reason:'Workspace search key unavailable'});
    continue;
   }
   const model=connection.model;
   if(a.receipts.length>=9||(web&&(a.webRequests>=4||a.webCalls>=4)))throw exhausted();
   const reserved=web?scoutWebCost(model):fc?0:PERPLEXITY_SEARCH_PRICE_USD_MICROS;
   const spend=spendLedger(state);
   if(spend.used+reserved>spend.limit)throw fail('research_spend','Research paused before this search could exceed the reasoning allowance.');
   // The visible default asks for ten. Eight slots forced a paid recovery
   // even when the first source could fill it. Keep a single web tool and
   // the existing two-credit page. If a fallback ignores excludeDomains,
   // leave room for the retained sites within that same page.
   const kept=fc&&!primary?gapPublishers(state):[];
   const excludeDomains=kept.length?[...socialHosts,...kept]:[];
   const limit=Math.min(searchPage,fc?Math.max(3,remaining*3,remaining+kept.length):Math.max(8,remaining));
   const r={operation:receipt.id,id:crypto.randomUUID(),provider,model,query:keyOf(actualQuery),remaining,
    stage:fc?'firecrawl_recovery':'scout_discovery',limit,reservedMicros:reserved,reservedCredits:fc?2:0,
    billing:'reserved',status:'started',at:new Date().toISOString()};
   if(excludeDomains.length)r.excludedHosts=excludeDomains.length;
   a.receipts.push(r);spend.used+=reserved;
   if(fc)a.firecrawl++;
   if(web)a.webRequests++;
   await checkpoint();
   await check(signal);
   // The enclosing list operation has a 25 s maximum. Leave room for durable accounting.
   const prior=a.receipts.findLast(x=>x.provider===provider&&x.billing==='recorded'&&x.elapsedMs>0);
   const webBudget=v2?Math.min(22000,Math.max(18000,Math.ceil((prior?.elapsedMs||13000)*1.5))):12000;
   // Firecrawl search: 56 of 228 successful company-list searches since 15 Dec took over 6 s (22 over 10 s), so
   // 6 s cut a quarter of them and each cut stopped the list (Denmark list 7a96f965, 22 Dec 2026). 12 s keeps
   // room for durable accounting inside the 25 s list operation, like the v1 web budget.
   const controller=AbortSignal.timeout(indexCheckOnly?45000:web?webBudget:fc?12000:6000);
   const timeout=signal?AbortSignal.any([controller,signal]):controller;
   let rows=[],micros=0,usage,stopped=false,refused=false,estimated=false;
   const requireReceipt=value=>{usage=value;};
   try{
    if(web){
     const result=await observeSpecialist(env,workspaceId,connection,'scout_company_discovery',
      ()=>searchWeb({...connection,query:actualQuery,signal:timeout,maxResults:limit,scoutDiscovery:true,sourceOnly:v2}),{guard,signal});
     const data=result.webReceipt;
     r.tools=Array.isArray(data?.tools)?data.tools.length:null;
     a.webCalls+=r.tools||0;
     micros=scoutWebCost(model,data);
     if(a.receipts.some(x=>x!==r&&(x.requestId===data.requestId||data.tools.some(t=>x.toolIds?.includes(t.id)))))throw unconfirmed();
     Object.assign(r,{requestId:data.requestId,toolIds:data.tools.map(x=>x.id),inputTokens:data.input,outputTokens:data.output,cacheWrite:data.cacheWrite,cacheWriteEstimated:data.cacheWriteEstimated,toolStatus:data.tools[0].status});
     refused=!result.web_search||data.status==='failed';
     rows=refused?[]:result.results;
    }else{
     const options={credential:connection,signal:timeout,purpose:'company_list',requireReceipt};
     const place=countryOf(actualQuery);
     const response=fc
      ?await requestFirecrawl(env,workspaceId,'search',{...options,payload:{query,limit,...(place?{country:place.code,location:place.name}:{}),...(excludeDomains.length?{excludeDomains}:{})}})
      :await requestPerplexitySearch(env,workspaceId,{...options,query,maxResults:limit,...(place?{country:place.code}:{})});
     if(fc&&await releaseLocalGate(a,r,response,usage))throw localThrottle();
     if(!usage||!validId(usage.id))throw unconfirmed();
     Object.assign(r,{requestId:usage.id,http:response.status,sent:usage.sent});
     stopped=[402,429].includes(response.status)||usage.outcome==='credits_exhausted';
     refused=!response.ok||usage.outcome!=='succeeded';
     // A sent request without a usage figure (a 5xx, or an answer with no credit count) costs at most what was
     // reserved for it: two Firecrawl credits, or the Perplexity list price. Keep that as the estimate and go on.
     // Stopping the whole list on it (Denmark list 7a96f965, 22 Dec 2026) spent the run's money to find one gap
     // at a time. A charge above the reservation and duplicate receipts still stop.
     if(fc){
      if(!whole(usage.reportedCredits)&&!(!usage.sent||refused&&response.status>=400&&response.status<500)){
       estimated=true;r.credits=r.reservedCredits;if(response.status>=500)refused=true;
      }else r.credits=usage.reportedCredits??0;
      if(r.credits>r.reservedCredits)throw unconfirmed();
     }else{
      if(!whole(usage.listPriceUsdMicros)||response.status>=500||response.ok&&refused){estimated=true;refused=true;micros=reserved;}
      else micros=usage.listPriceUsdMicros;
     }
     if(!refused){
      const body=await response.json().catch(()=>({}));
      rows=fc?(Array.isArray(body.data)?body.data:body.data?.web||body.web):body.results;
      if(!Array.isArray(rows))rows=[];
     }
    }
   }catch(e){
    if(e.code==='scout_local_rate_limit'&&a.lastLocalRefusal?.requestId===usage?.id)throw e;
    // A transport timeout can occur after billing. Only a documented
    // rejection or a completed usage record permits another dispatch.
    const rejected=web&&String(e.message).match(/OpenAI request failed \((400|401|402|403|404|429)\)/);
    // A web search that timed out or met a server error may still be billed.
    // Its cost is bounded by the reservation already on the ledger, so keep
    // that reservation as the estimated charge and hand the search over to
    // the next index instead of stopping the whole list. Receipt anomalies
    // (missing usage, extra tools, a failed ledger write) still fail closed.
    // The list operation's deadline ending mid-search is bounded the same way: estimate, then end the operation.
    const deadline=!rejected&&signal?.aborted&&e?.code!=='scout_spend_unknown';
    const transport=deadline||(web||fc)&&!rejected&&!signal?.aborted&&(['TimeoutError','AbortError'].includes(e?.name)||
     /(?:OpenAI|Firecrawl)[^(]*\(5\d\d\)|fetch failed|network|timed? ?out|interrupted/i.test(String(e?.message)));
    if(rejected){
     r.http=Number(rejected[1]);refused=true;
     // An exhausted OpenAI quota disables only the web index for this list.
     // Firecrawl and the ordinary route remain available.
     if([402,429].includes(r.http)||/quota|billing/.test(e.message))a.webDown=true;
    }else if(transport){
     // A Firecrawl search is bounded the same way: at most its two reserved credits, no AI money.
     refused=true;estimated=true;micros=reserved;if(fc)r.credits=r.reservedCredits;
    }else{
     r.status='failed';r.billing='unknown';a.stop='scout_spend_unknown';
     observe({provider,operation:'search',status:'failed',reason:'Spend unconfirmed'});
     await checkpoint();throw unconfirmed();
    }
   }
   const publishers=rows.filter(x=>scoutPublisher(x?.url)&&(!v2||!discoveryDocument(x.url))&&!state.results.some(y=>y.domain===sameDomain(x.url)));
   const seen=new Set(),usable=[];
   for(const hit of publishers){
    const u=new URL(hit.url);u.hash='';
    if(v2)for(const key of [...u.searchParams.keys()])if(/^(?:utm_.*|fbclid|gclid)$/i.test(key))u.searchParams.delete(key);
    if(seen.has(u.href))continue;
    seen.add(u.href);
    usable.push({url:u.href,scoutReceiptId:r.id,title:String(hit.title||'').slice(0,200),description:String(hit.description||hit.snippet||'').slice(0,600),searchProvider:provider,evidenceKind:'search_excerpt'});
   }
   if(v2&&web){
    const hosts=new Set(),first=[],more=[];
    for(const hit of usable){
     const host=sameDomain(hit.url);
     (hosts.has(host)?more:first).push(hit);hosts.add(host);
    }
    usable.splice(0,usable.length,...first,...more);
    r.distinctHosts=hosts.size;
   }
   Object.assign(r,{status:refused?'failed':usable.length?'succeeded':'empty',results:rows.length,usable:usable.length,
    duplicateRows:publishers.length-usable.length,excludedRows:rows.length-publishers.length,
    billing:estimated?'estimated':'recorded',micros,elapsedMs:Date.now()-Date.parse(r.at)});
   // A quota refusal disables that index for this list only. The search goes on
   // to the next index and the list hands over to the ordinary route; no
   // list-wide stop or billing hold.
   if(stopped)(a.down||=[]).includes(provider)||a.down.push(provider);
   spend.used+=micros-reserved;
   observe({provider,operation:'search',status:refused?'failed':'succeeded',results:usable.length,...(r.http?{httpStatus:r.http}:{})});
   try{await checkpoint();}
   catch{
    spend.used+=reserved-micros;r.billing='unknown';a.stop='scout_spend_unknown';throw unconfirmed();
   }
   await check(signal);
   if(usable.length)return usable.slice(0,v2&&web?Math.min(20,Math.max(limit,remaining*2)):limit);
  }
  return [];
 }
 // An unreadable publisher may be recovered only after direct pages
 // have left a real gap. Never scrape search hits or a challenge.
 async function extract(url,signal,operation){
  await check(signal);
  const a=state.scoutAudit;
  if(!a?.recoveryConsidered||a.extract||a.down?.includes('firecrawl')||!scoutPublisher(url)||(v2&&discoveryDocument(url)))return null;
  const connection=await connect('firecrawl');
  if(!connection)return null;
  await check(signal);
  const r={id:crypto.randomUUID(),operation,provider:'firecrawl',stage:'recovery_read',
   status:'started',billing:'reserved',reservedCredits:1,at:new Date().toISOString()};
  a.receipts.push(r);a.extract=true;
  await checkpoint();await check(signal);
  let usage,response,body,valid=false;
  try{
   response=await requestFirecrawl(env,workspaceId,'scrape',{
    credential:connection,purpose:'company_list',signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),
    payload:{url,formats:['markdown','links'],onlyMainContent:false,maxAge:0,parsers:[{type:'pdf',maxPages:1}]},
    requireReceipt:value=>{usage=value;}
   });
   if(await releaseLocalGate(a,r,response,usage))throw localThrottle();
   body=await response.json();
   if(!usage||!validId(usage.id)||whole(usage.reportedCredits)&&usage.reportedCredits>1)throw unconfirmed();
   valid=response.ok&&body.success!==false&&scoutPublicCapture(body.data,url,{recovery:true});
   // No credit count: the read costs at most its one reserved credit (see search above).
   const counted=whole(usage.reportedCredits);
   Object.assign(r,{requestId:usage.id,http:response.status,credits:counted?usage.reportedCredits:1,billing:counted?'recorded':'estimated',status:valid?'succeeded':'failed'});
   if([402,429].includes(response.status)||usage.outcome==='credits_exhausted')(a.down||=[]).includes('firecrawl')||a.down.push('firecrawl');
   await checkpoint();
  }catch(e){
   if(e.code==='scout_local_rate_limit'&&a.lastLocalRefusal?.requestId===usage?.id)throw e;
   // A read that timed out, met a server error or sent an unreadable answer costs at most its one reserved
   // credit. Keep that as the estimate and let the ordinary reader take the page; only an anomaly (no request
   // id, more than one credit, a failed ledger write) stops the list.
   // The list operation's own deadline ending mid-read is the same bounded case; the abort still ends the operation.
   if(e.code!=='scout_spend_unknown'&&r.billing!=='recorded'&&r.billing!=='estimated'){
    Object.assign(r,{billing:'estimated',credits:1,status:'failed'});
    try{await checkpoint();}catch{r.billing='unknown';a.stop='scout_spend_unknown';throw unconfirmed();}
    if(signal?.aborted)throw e;
    return null;
   }
   Object.assign(r,{billing:'unknown',status:'failed',...(usage?.id?{requestId:usage.id}:{}),
    ...(whole(usage?.reportedCredits)?{reportedCredits:usage.reportedCredits}:{})});
   a.stop='scout_spend_unknown';await checkpoint();throw unconfirmed();
  }
  const data=body.data,actual=data?.metadata?.url||data?.url||data?.metadata?.sourceURL||url;
  return {data:valid?{...data,url:actual}:{url,markdown:''},researchTrace:[{provider:'firecrawl',operation:'extract',
   status:valid?'succeeded':'failed',sent:usage.sent,reportedCredits:usage.reportedCredits}]};
 }
 return {search,extract};
}

// Scout searches first. An error, a Scout stop, an exhausted Scout allowance or
// a thin answer hands that search to the ordinary route (Firecrawl and the
// workspace's other indexes). The reasoning checkpoint, changed settings and a
// disabled Scout switch still stop the list. Handed-over rows are marked so the
// list reads them under the ordinary rules, listing pages included.
// An unconfirmed charge is not a handover: it keeps its billing hold and stops the list.
const handoverCodes=new Set(['scout_limit','scout_quota','scout_local_rate_limit']);
export const SCOUT_THIN_ROWS=3;
export function scoutFirstSearch({scout,ordinary,state,observe=()=>{}}){
 return async(query,options={})=>{
  if(!options.scoutRun||!scout)return ordinary(query,options);
  let rows=[],reason='';
  try{rows=await scout.search(query,{...options,observe});}
  catch(e){
   if(!handoverCodes.has(e?.code))throw e;
   reason=e.code;
  }
  const remaining=Math.max(1,Number(options.remaining)||1);
  if(!reason&&rows.length>=Math.min(SCOUT_THIN_ROWS,remaining))return rows;
  reason||=rows.length?'scout_thin':'scout_empty';
  const handover=state.scoutHandover||={count:0,reasons:{}};
  handover.count++;handover.reasons[reason]=(handover.reasons[reason]||0)+1;
  observe({provider:'scout',operation:'handover',status:'succeeded',reason});
  options.signal?.throwIfAborted();
  const found=await ordinary(query,{limit:options.limit,signal:options.signal});
  const more=(Array.isArray(found)?found:found?.results||[]).filter(x=>x?.url).map(x=>({...x,scoutHandover:reason}));
  const seen=new Set(rows.map(x=>x.url));
  const merged=[...rows,...more.filter(x=>!seen.has(x.url))];
  const providers=[...new Set([...rows.map(x=>x.searchProvider).filter(Boolean),...(found?.searchProviders||found?.results?.searchProviders||[])])];
  Object.defineProperty(merged,'searchProviders',{value:providers});
  return merged;
 };
}
