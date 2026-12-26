import {searchMarket} from './site-index.js';
import {indexCheck} from './scout-index-check.js';
import {linkedinProbe} from './buyer-source-search.js';
import {braveProbe,purgeSecondIndex} from './brave-request.js';
import {scoutScope,scoutBillingHold,settlePendingReasoning} from './scout-discovery.js';
import {scoutRouteProgress} from './scout-observations.js';
import {scoutSelectionConfirmed} from './scout-buyer-evidence.js';
import {allowFullResearch,meteredBuyerResearchAllowed} from './research-strategy.js';
import {boundedTaskList,FULL_TASK_RESEARCH} from './company-list-task.js';
const NAMED_SITES=100;
import {spendLedger,resumeReasoningStep} from './company-list-spend.js';
import '../../customer/us-market.js';
import '../../customer/company-lists.js';
import {sha256,cookieValue} from './security.js';
import {getCustomerState} from './customer-state.js';
import {runCompanyListJobs,sourceKey} from './company-list-research.js';
export {runCompanyListJobs} from './company-list-research.js';
import {storageErrorResponse} from './workspace-storage.js';
import {providerCreditIssue} from './provider-credit-health.js';
import {upsertCrmCompany} from './crm.js';
import {namedCompanyExclusion} from './company-list-named-exclusions.js';
import {marketSizeEstimate} from './market-size.js';
import {scoutPublisher} from './scout-primary.js';
import {isSizeListSearch} from './list-size-searches.js';
import {searchForm} from './search-places.js';
import {strategyMarketsLeftOut} from './list-country.js';
import {marketMapSummary,marketMapPage,recheckMarketMap,backfillMarketMap,gradedAgain,retryCandidates,restingRefusals,metDomains,unreadSites,offerSites,OFFERED,keptDomains,keptRegisters,recordMarketMap} from './company-market-map.js';
import {apolloCompanySites} from './apollo-companies.js';
import {contractWinnerSites,winnersInOrder,CONTRACT_WINNERS} from './public-contract-winners.js';
import {apolloSource,savedTradeWords,sortedByKind,byKind,siteScores} from './company-site-kinds.js';
import {lookupCompanyFacts} from './company-registry.js';
import {fetchDirectPublicPage} from './service-integrations.js';
import {governmentSources} from './government-sources.js';
import {buyingNow} from './company-buying-events.js';
import {freshData} from './company-fresh-data.js';
import {printedManagers} from './company-staff-pages.js';
import {accountsOf} from './company-accounts.js';
const M=globalThis.LeadIntelCompanyLists;
const sql=(env,q,...v)=>env.DB.prepare(q).bind(...v),parse=(v,f={})=>{try{return JSON.parse(v);}catch{return f;}};
// Searches a list runs beside its leftovers (reuse.topUp below).
const TOP_UP_SEARCHES=8;
const active=s=>['queued','running'].includes(s),fail=(m,status=409)=>Object.assign(Error(m),{status});
const clean=(v,n=500)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,n);
// 5 Dec 2026, the owner (Layer-2 process rule). Credit failures were recorded on every run but never consulted
// before one started: with an exhausted main engine the customer built criteria, pressed Start, and the run died
// on its first AI call (the 4–5 Dec OpenAI outage). The builder now learns the engine's last known state before
// any spend. Advisory, never blocking — credits may have been added since the last failure, and only the next
// real call can prove it — and a preflight error must never take the builder down with it.
async function enginePreflight(env,workspaceId){
 try{
  const rows=await env.DB.prepare(`SELECT provider,model,active FROM workspace_ai_integrations WHERE workspace_id=?`).bind(workspaceId).all();
  const engines=rows.results||[];
  const active=engines.find(e=>Number(e.active)===1);
  const issue=active?await providerCreditIssue(env,workspaceId,active.provider):null;
  const result=!active?{status:'missing'}
   :issue?{status:'credits',provider:active.provider,model:active.model,alternatives:[...new Set(engines.filter(e=>e.provider!==active.provider).map(e=>e.provider))]}
   :{status:'ok',provider:active.provider,model:active.model};
  // The web research provider dies the same death: a Firecrawl key (always the customer's own) whose last
  // recorded state is exhausted stops every company-page read. Warn only when a key is configured — an
  // unconfigured workspace falls back to grounded search and gets no false alarm.
  const firecrawl=await env.DB.prepare(`SELECT 1 AS configured FROM workspace_service_integrations WHERE workspace_id=? AND provider='firecrawl'`).bind(workspaceId).first();
  if(firecrawl&&await providerCreditIssue(env,workspaceId,'firecrawl'))result.web={provider:'firecrawl',status:'credits'};
  return result;
 }catch{return null;}
}
// "strength=<signal id>:<1 to 10>", one for each active signal of the profile, or "strength=" when none is active. The page
// holds them already, so the ranked view does not read the whole workspace for them. Older pages send nothing.
function signalStrengths(params){
 if(!params.has('strength'))return null;
 return Object.fromEntries(params.getAll('strength').slice(0,20).map(v=>[v.slice(0,v.lastIndexOf(':')).slice(0,120),Number(v.slice(v.lastIndexOf(':')+1))]).filter(([id])=>id));
}
export async function companyListOptions(env,workspaceId){const options=M.options((await getCustomerState(env,workspaceId)).payload?.main||{});return {...options,contextFingerprint:await sha256(JSON.stringify(options)),enginePreflight:await enginePreflight(env,workspaceId)};}
function publicList(row,s){if(!row)return null;
 // A stopped list whose only hold was legacy pending reasoning shows as resumable, as the resume route treats it.
 let released=false;if(!active(row.status)&&s.failureCode==='scout_spend_unknown'){s={...s};settlePendingReasoning(s);released=!s.failureCode;}
 if(released)row={...row,last_error:row.last_error==='scout_spend_unknown'?'':row.last_error};
 const criteria=parse(row.input_json),hold=!active(row.status)&&scoutBillingHold(s);return {id:row.id,name:criteria.name,criteria,status:row.status,saved:Boolean(row.saved),revision:row.revision,...(s.searchYield?.length?{searches:s.searchYield}:{}),results:criteria.kind==='search_snapshot'?M.inScoreOrder(s.results||[]):M.ranked(s.results||[]),progress:{...scoutRouteProgress(s),...(s.restingSkipped?.length?{refusedLeftOut:s.restingSkipped.length}:{}),...(s.knownSkipped?.length?{knownLeftOut:s.knownSkipped.length}:{}),...(s.backupReaderNoCredits?{backupReaderNoCredits:s.backupReaderNoCredits}:{}),...(hold?{scoutHold:hold}:{}),registerEstimate:s.registerEstimate||null,reasoningSpend:s.reasoningSpend||null,runToTarget:Boolean(criteria.runToTarget),mainResearcher:s.mainResearcher||null,run:s.run||null,count:s.resultCount??s.results?.length??0,target:criteria.count,operations:s.operations||0,allowance:s.allowance||criteria.budget,checked:s.checked||0,reason:row.last_error==='storage_full'?'Workspace storage is full. Completed research is retained; free storage before resuming.':s.reason||'',phase:s.phase||'planning',nextAttemptAt:s.nextAttemptAt||0,pending:s.pendingCount??s.pending?.length??0,operationTotals:s.operationTotals||null,...(s.scoutFallback?{scoutFallback:s.scoutFallback}:{})},failureCode:s.failureCode||row.last_error||'',failureCause:s.failureCause&&s.failureCause.for===s.failureCode?{provider:s.failureCause.provider,kind:s.failureCause.kind,...(s.failureCause.status&&{status:s.failureCause.status}),...(s.failureCause.code&&{code:s.failureCause.code})}:null,receipts:s.receipts||[],incompleteChecks:(s.reviews||[]).filter(r=>r.status!=='resolved'),createdAt:row.created_at,updatedAt:row.updated_at};}
async function loadEvidence(env,row,entries){
 const refs=entries.filter(r=>r.evidenceId);
 if(!refs.length)return entries;
 const stored=new Map();
 for(let i=0;i<refs.length;){
  // Keep both SQL parameter count and aggregate response size bounded. A single
  // unusually detailed company travels by itself.
  const batch=[];let bytes=0;
  while(i<refs.length&&batch.length<20){
   const ref=refs[i],size=ref.evidenceBytes||512*1024;
   if(batch.length&&bytes+size>512*1024)break;
   batch.push(ref.evidenceId);bytes+=size;i++;
  }
  const params=batch.map(()=>'?').join(',');
  const {results}=await sql(env,`SELECT evidence_id,result_json FROM company_list_evidence WHERE workspace_id=? AND list_id=? AND evidence_id IN (${params})`,row.workspace_id,row.id,...batch).all();
  for(const r of results)stored.set(r.evidence_id,JSON.parse(r.result_json));
 }
 return entries.map(entry=>{
  if(!entry.evidenceId)return entry;
  const evidence=stored.get(entry.evidenceId);
  if(!evidence||evidence.domain!==entry.domain)throw Object.assign(fail('The saved list changed while loading evidence. Refresh the list.'),{code:'list_revision_changed'});
  return evidence;
 });
}
// A saved list says how many of its companies can still move forward (audit 13 Dec 2026):
// CRM records archived, suppressed or deleted after the save stay out of Find buyers.
// Read live, so a company archived later is counted too. One bound JSON parameter keeps
// a 200-company list inside D1's parameter limit.
async function withCrmAvailability(env,workspaceId,list){
 if(!list||!(list.saved||list.criteria?.crmList)||list.criteria?.kind==='search_snapshot')return list;
 const domains=[...new Set((list.results||[]).map(r=>r.domain).filter(Boolean))];if(!domains.length)return list;
 const rows=(await sql(env,"SELECT normalized_domain domain,lifecycle_status status,deleted_at FROM crm_companies WHERE workspace_id=? AND normalized_domain IN (SELECT value FROM json_each(?))",workspaceId,JSON.stringify(domains)).all()).results||[];
 const blocked=new Set(rows.filter(r=>r.deleted_at||['suppressed','archived'].includes(r.status)).map(r=>r.domain));
 const saved=new Set(rows.filter(r=>!blocked.has(r.domain)).map(r=>r.domain));
 list.crm={available:domains.filter(d=>saved.has(d)).length,archived:blocked.size,notSaved:domains.filter(d=>!saved.has(d)&&!blocked.has(d)).length};
 if(blocked.size)list.results=list.results.map(r=>blocked.has(r.domain)?{...r,crmArchived:true}:r);
 return list;
}
// In the row with Find buyers: who buys and who leads at each company, as its own page prints it. A running list is asked for every
// few seconds and does not carry them. Beside them the figures of its filed annual accounts, where they were read.
async function withManagers(env,workspaceId,list){
 if(!list||active(list.status))return list;
 const domains=list.results.map(r=>r.domain),[managers,accounts]=await Promise.all([printedManagers(env,workspaceId,domains),accountsOf(env,workspaceId,domains)]);
 return managers.size||accounts.size?{...list,results:list.results.map(r=>({...r,...(managers.has(r.domain)?{managers:managers.get(r.domain)}:{}),...(accounts.has(r.domain)?{accounts:accounts.get(r.domain)}:{})}))}:list;
}
export async function readCompanyList(env,workspaceId,id){
 // Re-read the owner once if a replacement or deletion raced the evidence read.
 for(let attempt=0;;attempt++){
  const row=await sql(env,'SELECT * FROM company_lists WHERE workspace_id=? AND id=?',workspaceId,id).first();if(!row)return null;
  const state=parse(row.state_json);
  try{
   state.results=await loadEvidence(env,row,state.results||[]);
   const criteria=parse(row.input_json),blocked=[];
   state.results=state.results.filter(result=>{
    if(!(state.scoutFirstQueries?.length||state.scoutAudit)||!namedCompanyExclusion(result,criteria))return true;
    blocked.push({url:result.website,company:result.company,status:'rejected',check:'named_company_exclusion',reason:'The verified company identity matches an explicit list exclusion.'});
    return false;
   });
   if(blocked.length){
    // Project the eligible list (including CSV/XLSX) without rewriting old records.
    state.resultCount=state.results.length;
    state.reviews=[...(state.reviews||[]),...blocked];
    if(row.status==='complete'&&state.results.length<criteria.count)state.reason='Previously retained companies matched an explicit exclusion. Start a new list to look for replacements.';
   }
   return await withCrmAvailability(env,workspaceId,publicList(row,state));
  }catch(cause){if(attempt||cause.code!=='list_revision_changed')throw cause;}
 }
}
async function saveSearchSnapshot(env,workspaceId,user,body){
 const snapshot=M.normalizeSearchSnapshot(body.snapshot),fingerprint=await sha256(JSON.stringify(snapshot));
 if(body.fingerprint!==fingerprint)throw fail('Company results changed. Save the current list again.');
 const id='search_'+await sha256(workspaceId+'\0'+fingerprint);
 const criteria={kind:'search_snapshot',name:clean(body.name,120)||'Company search',fingerprint,count:snapshot.rows.length,context:snapshot.context};
 const state={phase:'saved',results:snapshot.rows,reason:'Saved search results. Review status is preserved; buying intent is unconfirmed.'};
 // Content-addressed snapshots make retry after a lost response idempotent.
 // No provider call or CRM qualification is authorized by saving a list.
 await sql(env,`INSERT OR IGNORE INTO company_lists(id,workspace_id,requested_by,session_hash,input_json,state_json,status)
 SELECT ?,?,?,?,?,?,'complete' WHERE (SELECT COUNT(*) FROM company_lists WHERE workspace_id=?)<50
 AND EXISTS(SELECT 1 FROM sessions s JOIN workspace_members m ON m.user_id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now') AND m.user_id=? AND m.workspace_id=? AND m.role IN ('owner','researcher','sales'))`,id,workspaceId,user.id,user.hash,JSON.stringify(criteria),JSON.stringify(state),workspaceId,user.hash,user.id,workspaceId).run();
 const saved=await readCompanyList(env,workspaceId,id);if(!saved)throw fail('The list could not be saved. Check workspace access or delete an unused list if you have reached the 50-list limit.');return saved;
}
async function access(request,env,workspaceId){const token=cookieValue(request,'leadintel_session');if(!token)throw fail('Sign in to use company lists.',401);const hash=await sha256(token),row=await sql(env,"SELECT s.user_id,m.role FROM sessions s JOIN workspace_members m ON m.user_id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now') AND m.workspace_id=?",hash,workspaceId).first();if(!row||!['owner','researcher','sales'].includes(row.role))throw fail('Workspace research access required.',403);return {id:row.user_id,role:row.role,hash};}
// Reuse before search (owner cost decision, 4 Dec 2026): a new list starts from
// what earlier lists of this workspace already paid to learn. Matches from lists
// in a shared market are seeded as candidates (verified afresh, but found without
// search operations), and list pages that named no usable companies are never
// read again. Only knowledge from this workspace's own lists is reused.
export async function priorListKnowledge(env,workspaceId,criteria){
 const markets=new Set((criteria.markets||[]).map(m=>String(m).toLowerCase()));
 const rows=await sql(env,'SELECT input_json,state_json FROM company_lists WHERE workspace_id=? ORDER BY updated_at DESC LIMIT 20',workspaceId).all();
 const candidates=[],snapshotSeeds=[],seen=new Set(),exhausted=new Set(),known=new Set(),listed=new Set(),searches=new Map(),asked=new Map(),lastYield=new Map();
 // Searches the application writes itself; the planner learns nothing from them.
 const planned=query=>isSizeListSearch(query)||/^"[^"]+"/.test(query);
 const profileIds=list=>new Set((list.profiles||[]).map(p=>p?.id).filter(Boolean)),wanted=profileIds(criteria);
 for(const r of rows.results||[]){
  let prior,st;try{prior=parse(r.input_json);st=parse(r.state_json);}catch{continue;}
  if(prior.kind==='search_snapshot'){
   // Saved copies of the older Company Search rank real companies but carry no
   // market criteria of their own: a result is seeded when its own market tag
   // fits (or names none), and the normal evidence checks decide the rest.
   for(const match of st.results||[]){
    const url=M.url(match.website||'');const d=M.domain(url);
    if(!url||!d||seen.has(d)||snapshotSeeds.length>=30)continue;
    const market=String(match.market||'').toLowerCase();
    if(market&&markets.size&&!markets.has(market))continue;
    seen.add(d);snapshotSeeds.push({url,reused:true});
   }
   continue;
  }
  if(!(prior.markets||[]).some(m=>markets.has(String(m).toLowerCase())))continue;
  // A fruitless list page is remembered by its exact URL and only for lists in a shared market:
  // a directory with nothing for one market can list companies for another (audit 13 Dec 2026).
  for(const review of st.reviews||[])if(review.check==='listed_companies'&&/; 0 of the /.test(review.reason||'')){const key=sourceKey(review.url);if(key)exhausted.add(key);}
  // The companies its list pages printed: a refused address made of such a name is worth a second try (retryCandidates).
  for(const name of Array.isArray(st.listedNames)?st.listedNames:[])if(listed.size<4000)listed.add(String(name));
  // Never pay twice (owner goal, 23 Dec 2026): Denmark run 5 read and graded 24 companies again that earlier lists
  // already held, and returned 6 new ones for $2.33. A company an earlier list of this workspace kept for the same
  // market and at least one of the same profiles is already the user's: the new list leaves it out without reading
  // or grading it, and its places go to new companies. A list asked to include known companies, or one for other
  // profiles, starts from them as before.
  const earlier=profileIds(prior),same=!criteria.includeKnown&&(wanted.size?[...wanted].some(id=>earlier.has(id)):!earlier.size);
  // What each first-round search of an earlier list for the same market and profiles gave (state.searchShares counts
  // the kept companies per search). A zero only counts from a list that ended short of its target: in a list that
  // filled up, the later searches show zero because their results were never read.
  if(same)for(const q of (st.queries||[]).slice(0,st.queryIndex||0)){const query=String(q||'').replace(/\s+/g,' ').trim().slice(0,200);if(query&&asked.size<80)asked.set(query.toLowerCase(),query);}
  // The newest list that sent a search says whether it still brings sites nobody here has seen.
  if(same)for(const y of Array.isArray(st.searchYield)?st.searchYield:[]){const form=searchForm(y?.query);if(form&&!lastYield.has(form)&&lastYield.size<400)lastYield.set(form,y);}
  // Since 24 Dec 2026 a list writes down what every search gave (searchYield). A list that starts from leftovers has no
  // first-round shares, so the last four lists taught the planner nothing: not that "industrihal stålmontage
  // hovedentreprenør Aarhus" gave three companies, nor that the "largest companies" searches for Germany gave none.
  // Such a list searches beside its reading and reads what it finds first, so a search that brought several unseen
  // sites and no company is a poor search. One or two sites say nothing either way.
  if(same&&Array.isArray(st.searchYield)&&st.searchYield.length){
   for(const y of st.searchYield){
    const query=String(y?.query||'').replace(/\s+/g,' ').trim().slice(0,200),key=query.toLowerCase();
    if(!query||y.source||planned(query))continue;
    const row=searches.get(key)||{query,kept:0,empty:0};
    if(y.kept>0)row.kept+=Number(y.kept);else if(y.unseen>=3&&(st.results||[]).length<(Number(prior.count)||0))row.empty++;
    searches.set(key,row);
   }
  }else if(same&&Array.isArray(st.searchShares)){
   const short=(st.results||[]).length<(Number(prior.count)||0);
   st.searchShares.forEach((kept,i)=>{
    const query=String(st.queries?.[i]||'').replace(/\s+/g,' ').trim().slice(0,200),key=query.toLowerCase();
    // The list's own "largest <industry> companies" searches are not the planner's, and before 24 Dec 2026 their pages handed on no companies.
    if(!query||i>=(st.queryIndex||0)||planned(query))return;
    const row=searches.get(key)||{query,kept:0,empty:0};
    if(kept>0)row.kept+=Number(kept)||0;else if(short)row.empty++;
    searches.set(key,row);
   });
  }
  for(const match of st.results||[]){
   const url=M.url(match.website||(match.domain?'https://'+match.domain+'/':''));const d=M.domain(url);
   if(!url||!d||seen.has(d))continue;
   if(same){if(known.size<2000){seen.add(d);known.add(d);}continue;}
   if(candidates.length>=30)continue;
   seen.add(d);candidates.push({url,reused:true});
  }
 }
 const ran=[...searches.values()],gave=ran.filter(r=>r.kept>0).sort((a,b)=>b.kept-a.kept).slice(0,8).map(r=>({query:r.query,companies:r.kept})),none=ran.filter(r=>!r.kept&&r.empty>0).slice(0,12).map(r=>r.query);
 return {candidates:[...candidates,...snapshotSeeds].filter(c=>!known.has(M.domain(c.url))).slice(0,30),exhaustedListPages:[...exhausted].slice(0,200),knownDomains:[...known],listedNames:[...listed],askedQueries:[...asked.values()],drySearches:[...lastYield.values()].filter(y=>!y.unseen).map(y=>y.query).slice(0,120),...(gave.length||none.length?{searchMemory:{gave,none}}:{})};
}
// A source must never stop a list: when the map does not answer, the list starts without it.
// Those that look like the companies kept here come first (company-site-kinds.js).
const newWinners=async(env,workspaceId,found,criteria)=>{try{const {sites,trades}=winnersInOrder(found,await metDomains(env,workspaceId,found.sites,criteria));return {sites:(await sortedByKind(env,workspaceId,sites,criteria)).filter(d=>scoutPublisher('https://'+d+'/')),trades};}catch(error){console.warn('[contract-winners] not compared',clean(error?.message||error,200));return {sites:[]};}};
export async function startCompanyList(env,workspaceId,user,raw,trusted=null){
 if(!trusted?.taskId)await allowFullResearch(env,workspaceId);
 const options=trusted?.options||await companyListOptions(env,workspaceId);
 if(!trusted&&Object.hasOwn(raw,'profileIds')&&raw.contextFingerprint!==options.contextFingerprint)throw fail('Strategy profiles, signals or references changed. Reopen Build company list and review the current criteria.');
 if(!trusted&&options.profileConfigurationPresent&&!Object.hasOwn(raw,'profileIds'))throw fail('Reload Build company list to choose the active targeting profiles and buying signals.');
 const criteria=M.configuration(raw,options);
 // A list for a country the Strategy does not target: its models read the profiles for that country (list-country.js).
 const strategyMarkets=strategyMarketsLeftOut(criteria.markets,options.markets||[]);
 if(strategyMarkets.length)criteria.strategyMarkets=strategyMarkets;
 // Owner request, 23 Dec 2026: the user picks how strong a match the list keeps: 60, 70 or 80 out of 100.
 // 80 is the strongest choice and the form's default, so a list started as before behaves as before. Every
 // company keeps its real score; one under 80 is shown as a weaker match, never as a strong fit.
 if([60,70,80].includes(raw.minimumScore))criteria.minimumScore=raw.minimumScore;
 // The second search index is asked for one list at a time, by the workspace owner, until its storage terms are settled.
 if(!trusted&&raw.secondIndex==='brave'&&user?.role==='owner')criteria.secondIndex='brave';
 // Pages unlike the kept companies wait behind new searches only on a list whose owner asked for it: the owner's rule is
 // that saved pages are finished before another broad search (AGENTS.md), and he has not changed it (26 Dec 2026).
 if(!trusted&&raw.unlikeWait===true&&user?.role==='owner')criteria.unlikeWait=true;
 if(raw.includeKnown===true)criteria.includeKnown=true;
 // The owner sets a lower AI money stop for one list than the $5 checkpoint. The server holds it: a stop kept only by
 // the open page would not hold when the tab sleeps or closes. A resume still adds $5, on an explicit approval.
 if(!trusted&&user?.role==='owner'&&raw.spendStopUsd!=null){
  const usd=Number(raw.spendStopUsd);if(!(usd>=0.5&&usd<=5))throw fail('Choose an AI spending stop between $0.50 and $5.',400);
  criteria.spendStopUsd=Math.round(usd*100)/100;
 }
 // The owner names the websites one list checks, and it checks nothing else: no search, no contract winners and no
 // saved page of an earlier list. It ends when the last named site is judged (26 Dec 2026: sites sorted by hand).
 if(!trusted&&user?.role==='owner'&&Array.isArray(raw.onlySites)){
  const named=[...new Set(raw.onlySites.map(site=>M.domain(/^https?:\/\//i.test(String(site))?String(site):'https://'+clean(site,200)+'/')).filter(Boolean))].slice(0,NAMED_SITES);
  // An empty or unreadable list of names never falls back to an ordinary list, which would search and spend beside it.
  if(!named.length)throw fail('Name at least one company website for this list.',400);
  criteria.onlySites=named;
 }
 if(trusted?.taskId){
  criteria.taskId=trusted.taskId;
  if(await meteredBuyerResearchAllowed(env,workspaceId)){
   criteria.taskResearch=FULL_TASK_RESEARCH;
   // The reviewed plan shows the recommended allowance unless the user typed another one. A typed one stays a hard limit.
   if(raw.budget==null||raw.budget===M.recommendedBudget(raw.count)){criteria.defaultAllowance=true;criteria.runToTarget=true;}
  }
 }
 // Owner decision, 4 Dec 2026: a blank operation limit runs to the target —
 // the $5 reasoning checkpoint is the brake, the allowance only a gauge. An
 // explicit limit stays a real cap. This honors the form's own promise:
 // "Leave blank to continue while the search finds useful leads."
 else if(raw.budget==null){criteria.defaultAllowance=true;criteria.runToTarget=true;}
 if(trusted?.id){const retained=await readCompanyList(env,workspaceId,trusted.id);if(retained)return retained;}
 const count=await sql(env,'SELECT COUNT(*) n FROM company_lists WHERE workspace_id=?',workspaceId).first();if(count.n>=50)throw fail('Keep up to 50 company lists. Delete an unused list before creating another.');
 const existing=await sql(env,"SELECT id FROM company_lists WHERE workspace_id=? AND status IN ('queued','running')",workspaceId).first();if(existing)throw fail('A company list is already building. Open it or pause it first.');
 if(trusted?.taskId&&!await sql(env,"SELECT id FROM copilot_research_tasks WHERE id=? AND workspace_id=? AND status='running'",trusted.taskId,workspaceId).first())throw fail('Task research authorization changed.',403);
 // Asked beside the reads below, so the start does not wait for one after the other.
 const services=env.COMPANY_LIST_TEST_SERVICES,contracts=boundedTaskList(criteria)||criteria.includeKnown||criteria.onlySites||services&&!services.contractNotices?null:contractWinnerSites(criteria,services?{fetch:services.contractNotices}:{}).catch(()=>null);
 const reuse=await priorListKnowledge(env,workspaceId,criteria);
 // The newest twenty lists do not hold every company the workspace already has; the market map does.
 if(!criteria.includeKnown){
  const held=new Set(reuse.knownDomains);
  for(const d of await keptDomains(env,workspaceId,criteria))held.add(d);
  if(held.size>reuse.knownDomains.length){reuse.knownDomains=[...held];reuse.candidates=reuse.candidates.filter(c=>!held.has(M.domain(c.url)));}
  reuse.knownRegisters=await keptRegisters(env,workspaceId,criteria);
 }
 // Before any new search a list reads what earlier lists already paid to find: companies refused over the proof or
 // an unread page (one second try) and sites a search found that no list read (company-market-map.js
 // retryCandidates). A company refused again on its second try rests: it is not read for 30 days.
 // Not for a bounded task list (company-list-task.js), and not for one asked to re-grade known companies.
 if(criteria.onlySites){
  const kept=new Set(reuse.knownDomains);
  reuse.candidates=criteria.onlySites.filter(d=>!kept.has(d)&&scoutPublisher('https://'+d+'/')).map(d=>({url:'https://'+d+'/',noList:true}));
 }else if(!boundedTaskList(criteria)&&!criteria.includeKnown){
  const taken=new Set([...reuse.candidates.map(c=>M.domain(c.url)),...reuse.knownDomains]);
  const again=(await retryCandidates(env,workspaceId,criteria,{limit:Math.min(120,Math.max(20,(Number(criteria.count)||30)*4)),ownSite:scoutPublisher,listedNames:reuse.listedNames})).filter(url=>!taken.has(M.domain(url)));
  // Companies whose proof already stands and only the score was short come before everything else.
  const proven=(await gradedAgain(env,workspaceId,criteria,{limit:Math.min(90,Math.max(20,(Number(criteria.count)||30)*2)),ownSite:scoutPublisher})).filter(url=>!taken.has(M.domain(url)));
  // Winners of public contracts in the chosen industries that no list here has met (public-contract-winners.js). They
  // are read before the second tries; those left over are offered to the next list.
  const winners=await contracts,held=new Set([...taken,...reuse.candidates.map(c=>M.domain(c.url)),...again.map(url=>M.domain(url)),...proven.map(url=>M.domain(url))]);
  const fresh=winners?.sites.length?(await newWinners(env,workspaceId,winners,criteria)).sites.filter(d=>!held.has(d)):[];
  // Beside them stand the sites a search or a person found and no list read, when they look like the companies kept here
  // (company-site-kinds.js). The likest of both are read first; past the first turn only those that do look like them.
  const kinds=await siteScores(env,workspaceId,criteria),alike=d=>kinds[d]?.s>0,won=new Set(fresh),before=new Set([...taken,...reuse.candidates.map(c=>M.domain(c.url)),...proven.map(url=>M.domain(url))]);
  const found=Object.values(kinds).some(k=>k.s>0)?(await unreadSites(env,workspaceId,criteria)).filter(d=>alike(d)&&!won.has(d)&&!before.has(d)&&scoutPublisher('https://'+d+'/')):[];
  const ranked=byKind([...fresh,...found],kinds),turn=Math.min(40,Math.max(10,Number(criteria.count)||30));
  const winnersRead=[...ranked.slice(0,turn),...ranked.slice(turn,2*turn).filter(alike)],first=new Set(winnersRead);
  const later=again.filter(url=>!first.has(M.domain(url)));
  if(later.length){reuse.candidates=[...later.map(url=>({url,secondTry:true})),...reuse.candidates];reuse.secondTries=later.length;}
  if(winners?.sites.length)reuse.contractWinners={source:'public_contracts',query:CONTRACT_WINNERS,found:winners.sites.length,unseen:fresh.length,kept:0};
  if(winnersRead.length)reuse.candidates=[...winnersRead.map(d=>({url:'https://'+d+'/',...(won.has(d)?{via:0}:{}),noList:true})),...reuse.candidates];
  // Denmark test 7 (24 Dec 2026) filled 30 of 30 from 117 leftovers and ran no search, so the map got no new sites
  // and the next list would have had less to start from. A list that can fill from leftovers searches beside them
  // (company-list-research.js toppingUp) and reads what they find first; what it does not read stays in the map.
  if(proven.length)reuse.regrade=proven.map(url=>M.domain(url));
  if(proven.length)reuse.candidates=[...proven.map(url=>({url,secondTry:true,proven:true})),...reuse.candidates];
  if(criteria.runToTarget&&later.length+winnersRead.length>=(Number(criteria.count)||30))reuse.topUp={left:TOP_UP_SEARCHES};
  const queued=new Set(reuse.candidates.map(c=>M.domain(c.url)));
  reuse.resting=(await restingRefusals(env,workspaceId,criteria)).filter(d=>!queued.has(d)&&!reuse.knownDomains.includes(d));
 }
 const id=trusted?.id||crypto.randomUUID(),state={sizeEvidenceRecoveryApplied:true,registerRecoveryApplied:true,...(criteria.spendStopUsd?{reasoningSpend:{used:0,limit:Math.round(criteria.spendStopUsd*1e6)}}:{}),run:{startedAt:Date.now(),baseline:0,milestones:{}},phase:'planning',results:[],partial:{},queries:[],queryIndex:0,round:0,pending:reuse.candidates,...(reuse.regrade?.length?{regrade:reuse.regrade}:{}),seen:reuse.candidates.map(c=>c.url),...(reuse.knownDomains.length?{knownDomains:reuse.knownDomains}:{}),...(reuse.knownRegisters?.length?{knownRegisters:reuse.knownRegisters}:{}),...(reuse.resting?.length?{restingDomains:reuse.resting}:{}),...(reuse.searchMemory?{searchMemory:reuse.searchMemory}:{}),...(reuse.contractWinners?{searchYield:[reuse.contractWinners]}:{}),...(reuse.topUp?{topUp:reuse.topUp}:{}),...(reuse.askedQueries?.length?{askedQueries:reuse.askedQueries}:{}),...(reuse.drySearches?.length?{drySearches:reuse.drySearches}:{}),checked:0,operations:0,allowance:criteria.budget,receipts:reuse.candidates.length||reuse.exhaustedListPages.length||reuse.knownDomains.length?[{id:crypto.randomUUID(),provider:'leadintel',operation:'knowledge_reuse',status:'complete',target:reuse.candidates.length+' earlier matches queued first, '+(reuse.knownDomains.length?reuse.knownDomains.length+' companies already in earlier lists are not checked again, ':'')+reuse.exhaustedListPages.length+' fruitless list pages skipped',at:new Date().toISOString()}]:[],...(reuse.exhaustedListPages.length?{knownListPages:reuse.exhaustedListPages}:{}),reason:'Preparing the selected criteria'};
 await sql(env,`INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,input_json,state_json) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM sessions s JOIN workspace_members m ON m.user_id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now') AND m.user_id=? AND m.workspace_id=? AND m.role IN ('owner','researcher','sales'))`,id,workspaceId,user.id,user.hash,JSON.stringify(criteria),JSON.stringify(state),user.hash,user.id,workspaceId).run();
 const saved=await readCompanyList(env,workspaceId,id);if(!saved)throw fail('Research authorization changed.',403);return saved;
}
export async function saveRows(env,row,user,domain,cursor=0){
 const state=parse(row.state_json),criteria=parse(row.input_json);
 if(domain&&scoutBillingHold(state))throw fail('Resolve the search billing hold before starting Buyers.');
 // The index contains the same score, match count and company used by ranked().
 // Hydrate only the selected company or the current twenty-row save batch.
 const selected=domain?state.results.filter(r=>r.domain===domain):M.ranked(state.results.map(r=>r.evidenceId?{...r,matches:{length:r.matchCount}}:r)).slice(cursor,cursor+20);
 const rows=await loadEvidence(env,row,selected);if(!rows.length)throw fail('No completed company matches to save.',400);
 const scoped=state.scoutFirstQueries?.length&&scoutScope(env,row.workspace_id);
 // Confirm the batch before writes. Explicit exclusions are already skipped
 // below and retain their more precise refusal for a single Buyer selection.
 if(scoped&&rows.some(r=>!scoutSelectionConfirmed(criteria,r)&&!namedCompanyExclusion(r,criteria)))
  throw fail('A selected company is missing its completed evidence checks. Reopen the list before saving or starting Buyers.');
 const guard=async()=>{const alive=await sql(env,`SELECT id FROM company_lists WHERE id=? AND workspace_id=? AND revision=? AND EXISTS(SELECT 1 FROM sessions s JOIN workspace_members m ON m.user_id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now') AND m.user_id=? AND m.workspace_id=? AND m.role IN ('owner','researcher','sales'))`,row.id,row.workspace_id,row.revision,user.hash,user.id,row.workspace_id).first();if(!alive)throw fail('The list changed. Reload before saving.');};
 const parentGuard=user.taskId?" AND EXISTS(SELECT 1 FROM copilot_research_tasks WHERE id=? AND workspace_id=? AND status='running')":'',parentArgs=user.taskId?[user.taskId,row.workspace_id]:[];
 const writeAuthority=()=>({sql:"EXISTS(SELECT 1 FROM sessions s JOIN workspace_members m ON m.user_id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now') AND m.user_id=? AND m.workspace_id=? AND m.role IN ('owner','researcher','sales')) AND EXISTS(SELECT 1 FROM company_lists WHERE id=? AND workspace_id=? AND revision=?)"+parentGuard,args:[user.hash,user.id,row.workspace_id,row.id,row.workspace_id,row.revision,...parentArgs]});
 const context={workspaceId:row.workspace_id,userId:user.id,role:user.role,guard,writeAuthority};
 const saved=[];for(const r of rows){
  // Old and resumed lists can already contain a candidate that slipped past
  // assessment. Recheck its hydrated identity against this list's saved rules
  // before either a single Buyer handoff or a bulk CRM write.
  if((state.scoutFirstQueries?.length||state.scoutAudit)&&namedCompanyExclusion(r,criteria)){
   if(domain)throw fail('This company is explicitly excluded by the saved list criteria.');
   continue;
  }
  await guard();const existing=await sql(env,'SELECT id,lifecycle_status,deleted_at FROM crm_companies WHERE workspace_id=? AND normalized_domain=?',row.workspace_id,r.domain).first();
  if(existing?.deleted_at||['suppressed','archived'].includes(existing?.lifecycle_status)){if(domain)throw fail('This CRM company is archived or suppressed. Review it in CRM first.');continue;}
  // List membership and its evidence stay in company_lists; existing CRM research,
  // contacts, scores and user edits are never replaced by a list snapshot.
  const record=existing||((await upsertCrmCompany(env.DB,context,{company:{company_name:r.company,website:r.website,country:r.market,source:'signal_company_list'},intelligence_scope:'company',intelligence:{research_snapshot:{companyList:{id:row.id,score:r.score,fitScore:r.fitScore,signalScore:r.signalScore,signalBonus:r.signalBonus,matchedProfiles:r.profileMatches,matchedSignals:r.signalMatches||r.matches,criteriaSummary:M.criteriaSummary(criteria),identity:r.identity,locationEvidence:r.locationEvidence,commercialFit:r.commercialFit,quality:r.quality,audit:r.audit,buyingIntent:'unconfirmed'}}}})).company);
  if(record?.id)saved.push({...r,crmId:record.id,...(domain&&scoped?{scoutCompanyListId:row.id}:{})});
 }
 return saved;
}
export async function handleCompanyListsRoute(request,env,cors={},ctx){
 const u=new URL(request.url);if(u.pathname!=='/api/company-lists')return null;
 const respond=(v,status=200)=>Response.json(v,{status,headers:{...cors,'Cache-Control':'no-store'}});
 try{const workspaceId=u.searchParams.get('workspace_id');if(!workspaceId||workspaceId.length>160)throw fail('Workspace required.',400);const user=await access(request,env,workspaceId);
  if(u.searchParams.has('index_check')){
   const execute=request.method==='POST';
   if(execute&&(request.headers.get('Origin')!=='https://leadintel.ccgroup.lv'||request.headers.get('X-LeadIntel-Operation-Id')!=='once'))throw fail('Use the owner comparison page.',403);
   if(!execute&&request.method!=='GET')throw fail('Method not allowed.',405);
   const guard=async()=>{const current=await access(request,env,workspaceId);if(current.role!=='owner'||current.id!==user.id)throw fail('Owner authorization changed.',403);await allowFullResearch(env,workspaceId);};
   return respond(await indexCheck(env,workspaceId,user,u.searchParams.get('index_check'),execute,guard));
  }
  if(u.searchParams.has('second_index_probe')){
   // What the second search index returns for up to eight queries. Owner only; each query is one paid request.
   if(request.method!=='POST'||user.role!=='owner')throw fail('Workspace owner access required.',403);
   const body=await request.json().catch(()=>({}));
   await allowFullResearch(env,workspaceId);
   return respond(await braveProbe(env,workspaceId,{queries:body.queries,market:body.market}));
  }
  if(u.searchParams.has('linkedin_probe')){
   // The same LinkedIn profile searches with and without Firecrawl. Owner only; each query is one or two paid requests.
   if(request.method!=='POST'||user.role!=='owner')throw fail('Workspace owner access required.',403);
   const body=await request.json().catch(()=>({}));
   await allowFullResearch(env,workspaceId);
   return respond(await linkedinProbe(env,workspaceId,{queries:body.queries,without:body.without}));
  }
  if(request.method==='GET'){
   if(u.searchParams.has('options'))return respond({options:await companyListOptions(env,workspaceId)});
   // Official market size (owner ask, 11 Dec 2026): the statistics-office count of active
   // companies in the selected industry divisions, shown before any list is built. Free and
   // read-only; an unreachable source answers 'unavailable', never an invented figure.
   if(u.searchParams.has('market_size'))return respond({marketSize:await marketSizeEstimate({market:clean(u.searchParams.get('market'),90),industries:clean(u.searchParams.get('industries'),300)})});
   // Market research government sources (owner, 22 Dec 2026): three official sites per market, side by side,
   // each with its own short deadline. Read-only and free; the browser saves the dated answer with the research.
   if(u.searchParams.has('government_sources'))return respond({governmentSources:await governmentSources({market:clean(u.searchParams.get('market'),90),
    industries:clean(u.searchParams.get('industries'),300),keyword:clean(u.searchParams.get('keyword'),80),cpv:clean(u.searchParams.get('cpv'),60)})});
   // What the public contract notices would add to a list, read-only: the owner measures the source without a paid list.
   if(u.searchParams.has('contract_winners')){
    if(user.role!=='owner')throw fail('Only the workspace owner can check this source.',403);
    const found=await contractWinnerSites({markets:[clean(u.searchParams.get('contract_winners'),90)],target:{industries:clean(u.searchParams.get('industries'),300).split(',').filter(code=>/^\d{2}$/.test(code))}});
    // Counted for the profiles of the newest list, as the next list would be.
    const last=await sql(env,'SELECT input_json FROM company_lists WHERE workspace_id=? ORDER BY updated_at DESC LIMIT 1',workspaceId).first();
    const {sites,trades}=await newWinners(env,workspaceId,found,last?parse(last.input_json):{});
    return respond({contractWinners:{status:found.status,...(found.problem?{problem:found.problem}:{}),found:found.sites.length,unseen:sites,...(trades?{trades}:{})}});
   }
   // What the customer's own Apollo account names without credits, read-only: the first page of up to five industries.
   if(u.searchParams.has('apollo_companies')){
    if(user.role!=='owner')throw fail('Only the workspace owner can check this source.',403);
    const market=clean(u.searchParams.get('apollo_companies'),90),words=await savedTradeWords(env,workspaceId,market),found=await apolloCompanySites(env,workspaceId,{markets:[market],target:{industries:clean(u.searchParams.get('industries'),300).split(',').filter(code=>/^\d{2}$/.test(code))}},{words});
    const own=found.sites.filter(d=>scoutPublisher('https://'+d+'/')),met=await metDomains(env,workspaceId,own,{markets:[market]});
    return respond({apolloCompanies:{status:found.status,words,...(found.problem?{problem:found.problem}:{}),found:own.length,unseen:own.filter(d=>!met.has(d))}});
   }
   if(u.searchParams.has('search_snapshot')){const fingerprint=u.searchParams.get('search_snapshot');if(!/^[a-f0-9]{64}$/.test(fingerprint))throw fail('Invalid saved-list reference.',400);return respond({list:await readCompanyList(env,workspaceId,'search_'+await sha256(workspaceId+'\0'+fingerprint))});}
   // Which kept companies have a dated buying event, freshest first. Free: saved signals and public contract awards.
   if(u.searchParams.has('buying_now')){
    const ids=u.searchParams.getAll('signal').slice(0,20),active=(M.options((await getCustomerState(env,workspaceId)).payload?.main||{}).signals||[]),chosen=ids.length?active.filter(s=>ids.includes(String(s.id))):active;
    return respond({buyingNow:await buyingNow(env,workspaceId,clean(u.searchParams.get('buying_now'),90),{minimumScore:u.searchParams.get('minimum_score')||80,signals:chosen,...(env.COMPANY_LIST_TEST_SERVICES?.awards?{fetch:env.COMPANY_LIST_TEST_SERVICES.awards}:{})})});
   }
   // What the free re-checks of saved companies and people found: closed, changed, no longer on the page.
   if(u.searchParams.has('fresh_data'))return respond({freshData:await freshData(env,workspaceId,clean(u.searchParams.get('fresh_data'),90))});
   // Scout's own search engine: the companies of a country by the words of their own websites. Free, and nothing is written.
   if(u.searchParams.has('site_search'))return respond({siteSearch:await searchMarket(env,workspaceId,{query:clean(u.searchParams.get('site_search'),300),market:clean(u.searchParams.get('market'),90),offset:Math.max(0,Math.min(5000,Math.trunc(Number(u.searchParams.get('offset')))||0))})});
   if(u.searchParams.has('market_map'))return respond(u.searchParams.has('page')?{marketMapPage:await marketMapPage(env,workspaceId,clean(u.searchParams.get('market_map'),90),{minimumScore:u.searchParams.get('minimum_score')||80,offset:u.searchParams.get('page'),profiles:clean(u.searchParams.get('profiles'),400),signals:u.searchParams.getAll('signal').slice(0,20),strengths:signalStrengths(u.searchParams)}),apolloSource:await apolloSource(env,workspaceId,u.searchParams.get('market_map')).catch(()=>null)}
    :{marketMap:await marketMapSummary(env,workspaceId,clean(u.searchParams.get('market_map'),90))});
   if(u.searchParams.has('id'))return respond({list:await withManagers(env,workspaceId,await readCompanyList(env,workspaceId,u.searchParams.get('id')))});
   // Draft hygiene (owner decision, 4 Dec 2026): a dead start — no companies,
   // no research operations, not running, never saved — vanishes after 3
   // minutes. Anything with matches or spent operations holds knowledge for
   // the next run's reuse and is never auto-removed.
   await sql(env,`DELETE FROM company_lists WHERE workspace_id=? AND saved=0 AND status NOT IN('queued','running')
    AND json_extract(input_json,'$.kind') IS NULL AND json_extract(input_json,'$.taskId') IS NULL
    AND COALESCE(json_extract(input_json,'$.crmList'),0)=0
    AND COALESCE(json_array_length(state_json,'$.results'),0)=0
    AND COALESCE(json_extract(state_json,'$.operations'),0)=0
    AND updated_at < datetime('now','-3 minutes')`,workspaceId).run();
   const rows=await sql(env,`SELECT id,status,saved,revision,created_at,updated_at,last_error,
    json_object('name',json_extract(input_json,'$.name'),'markets',json_extract(input_json,'$.markets'),'kind',json_extract(input_json,'$.kind'),'crmList',json_extract(input_json,'$.crmList'),'taskId',json_extract(input_json,'$.taskId'),'runToTarget',json_extract(input_json,'$.runToTarget'),'count',json_extract(input_json,'$.count'),'budget',json_extract(input_json,'$.budget')) AS input_json,
    json_object('scoutAudit',json_extract(state_json,'$.scoutAudit'),'scoutReasoningPending',json_extract(state_json,'$.scoutReasoningPending'),'scoutReasoningHold',json_extract(state_json,'$.scoutReasoningHold'),'failureCode',json_extract(state_json,'$.failureCode'),'reasoningSpend',json_extract(state_json,'$.reasoningSpend'),'run',json_extract(state_json,'$.run'),'resultCount',json_array_length(state_json,'$.results'),'pendingCount',json_array_length(state_json,'$.pending'),'operations',json_extract(state_json,'$.operations'),'allowance',json_extract(state_json,'$.allowance'),'checked',json_extract(state_json,'$.checked'),'reason',json_extract(state_json,'$.reason'),'phase',json_extract(state_json,'$.phase'),'nextAttemptAt',json_extract(state_json,'$.nextAttemptAt'),'operationTotals',json_extract(state_json,'$.operationTotals')) AS state_json
    FROM company_lists WHERE workspace_id=? ORDER BY created_at DESC,rowid DESC LIMIT 50`,workspaceId).all();return respond({lists:(rows.results||[]).map(row=>{const l=publicList(row,parse(row.state_json));return {id:l.id,name:l.name,markets:l.criteria.markets||[],kind:l.criteria.kind,taskOwned:Boolean(l.criteria.taskId),crmList:Boolean(l.criteria.crmList||l.saved),status:l.status,saved:l.saved,progress:l.progress,updatedAt:l.updatedAt};})});
  }
  if(request.method!=='POST')throw fail('Method not allowed.',405);
  const text=await request.text();if(text.length>1024*1024)throw fail('List request is too large.',413);const body=parse(text,null);if(!body||typeof body!=='object')throw fail('List request required.',400);if(body.action!=='snapshot'&&text.length>24000)throw fail('List request is too large.',413);
  // Free recheck of old proof in the market map: the direct reader and the register only, a few companies a call.
  if(body.action==='recheck_map'){
   // The first call in a workspace fills the map from its saved lists (once, no cost), so earlier lists can be rechecked without running a new one.
   const services=env.COMPANY_LIST_TEST_SERVICES||{};await backfillMarketMap(env,workspaceId);
   return respond({rechecked:await recheckMarketMap(env,workspaceId,clean(body.market,90),{limit:body.limit,contains:M.quoteOnPage,
    read:services.read||(url=>fetchDirectPublicPage(url,{signal:AbortSignal.timeout(8000)})),
    registry:services.registry||(input=>lookupCompanyFacts(input,{signal:AbortSignal.timeout(12000)}))})});
  }
  // Company sites found outside a list, up to 500 a call: unread in the map until a list reads and checks them.
  if(body.action==='offer_sites'){
   const market=clean(body.market,90);if(!market||!Array.isArray(body.sites)||!body.sites.length)throw fail('Name the country and the company websites.',400);
   if(body.sites.length>OFFERED)throw fail(`Up to ${OFFERED} websites at a time.`,400);
   await backfillMarketMap(env,workspaceId);return respond(await offerSites(env,workspaceId,market,body.sites,{ownSite:scoutPublisher}));
  }
  let list,nextCursor=null;if(body.action==='snapshot')list=await saveSearchSnapshot(env,workspaceId,user,body);
  else if(body.action==='start')list=await startCompanyList(env,workspaceId,user,body);
  else{
   const row=await sql(env,'SELECT * FROM company_lists WHERE workspace_id=? AND id=?',workspaceId,String(body.id||'')).first();if(!row)throw fail('Company list not found.',404);
   if(parse(row.input_json).kind==='search_snapshot'&&body.action!=='delete')throw fail('This is a saved search copy. Continue company review and buyer selection in Companies.',400);
   if(parse(row.input_json).taskId&&body.action==='extend')throw fail('Create a new list to extend task-owned research.');
   if(parse(row.input_json).taskId&&['pause','resume','delete','buyer'].includes(body.action)){
    const parent=await sql(env,'SELECT status FROM copilot_research_tasks WHERE id=? AND workspace_id=?',parse(row.input_json).taskId,workspaceId).first();
    if(parent&&(body.action!=='buyer'||parent.status==='running'))throw fail(body.action==='delete'?'Delete the task conversation before deleting its retained company list.':'Pause or continue this research task in Ask LeadIntel.');
    if(!parent&&body.action==='resume')throw fail('This task was deleted. Create a new reviewed list; saved results can still be exported or saved in CRM.');
   }
   // Pause is safety: a running list checkpoints every operation and bumps its revision many
   // times a minute, so a revision-matched pause always lost the race (owner run, 3 Dec: the only
   // way to stop an uncapped run was disconnecting a provider). Stopping is idempotent and loses
   // nothing, so pause skips the revision gate; every other action stays strict.
   if(body.action==='pause'){
    if(!active(row.status))return respond({list:await withManagers(env,workspaceId,await readCompanyList(env,workspaceId,row.id)),nextCursor:null});
    const paused=await sql(env,`UPDATE company_lists SET last_error=NULL,status='canceled',state_json=json_set(state_json,'$.reason','Paused by you; completed research is retained','$.inFlight',json('null'),'$.nextAttemptAt',0),lease_token=NULL,lease_until=0,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND workspace_id=? AND status IN ('queued','running') AND EXISTS(SELECT 1 FROM sessions s JOIN workspace_members m ON m.user_id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now') AND m.user_id=? AND m.workspace_id=? AND m.role IN ('owner','researcher','sales'))`,String(body.id||''),workspaceId,user.hash,user.id,workspaceId).run();
    await purgeSecondIndex(env,workspaceId,row.id);
    void paused; // A list that stopped by itself in the race is already paused: either way, success.
    // A list that ends by itself writes the market map; a paused one did not, so a new list started after a pause read
    // the same companies again (b65057c5, 24 Dec 2026: fifteen new companies missing from the map until a recheck).
    const stopped=await sql(env,'SELECT input_json,state_json FROM company_lists WHERE id=? AND workspace_id=?',row.id,workspaceId).first();
    if(stopped)await recordMarketMap(env,workspaceId,row.id,parse(stopped.input_json),parse(stopped.state_json));
    return respond({list:await withManagers(env,workspaceId,await readCompanyList(env,workspaceId,row.id)),nextCursor:null});
   }
   if(row.revision!==body.revision)throw fail('The list progressed in another session. Refresh and try again.');
   if(!['extend','pause','resume','save','delete','buyer'].includes(body.action))throw fail('Unknown list action.',400);
   if(active(row.status)&&['save','delete','buyer'].includes(body.action))throw fail('Pause research before saving, deleting or selecting companies.');
   const s=parse(row.state_json),criteria=parse(row.input_json);
   if(['resume','extend'].includes(body.action)&&!active(row.status))settlePendingReasoning(s);
   if(['resume','extend'].includes(body.action)&&scoutBillingHold(s))
    throw fail('Resolve the search billing hold before requesting additional research. Saved matches are retained.');
   if(['resume','extend'].includes(body.action)&&s.scoutAudit&&s.failureCode==='search_exhausted'&&scoutScope(env,workspaceId))
    throw fail('This search has no unused sources. Start a new list with revised criteria. Saved matches are retained.');
   if(row.saved)criteria.crmList=true; // Preserve membership for lists saved before this flag existed.
   if(body.action==='buyer'){const [candidate]=await saveRows(env,row,user,body.domain);return respond({candidate});}
   if(body.action==='save'){
    if(!criteria.crmList&&body.name!==undefined){
     if(typeof body.name!=='string'||!body.name.trim()||body.name.trim().length>120)throw fail('Enter a list name of up to 120 characters.',400);
     criteria.name=body.name.trim();
    }
    const cursor=Number(body.cursor||0);if(!Number.isInteger(cursor)||cursor<0||cursor>=s.results.length||(cursor!==0&&cursor!==(s.saveCursor||0)))throw fail('Invalid save position.',400);await saveRows(env,row,user,undefined,cursor);nextCursor=cursor+20<s.results.length?cursor+20:null;s.saveCursor=nextCursor||0;if(nextCursor===null)criteria.crmList=true;const result=await sql(env,`UPDATE company_lists SET saved=?,input_json=?,state_json=?,revision=revision+1 WHERE id=? AND workspace_id=? AND revision=? AND EXISTS(SELECT 1 FROM sessions s JOIN workspace_members m ON m.user_id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now') AND m.user_id=? AND m.workspace_id=? AND m.role IN ('owner','researcher','sales'))`,nextCursor===null?1:0,JSON.stringify(criteria),JSON.stringify(s),row.id,workspaceId,row.revision,user.hash,user.id,workspaceId).run();if(!result.meta.changes)throw fail('List changed while saving; completed CRM saves are retained.');}
   else if(body.action==='delete'){const deleted=await sql(env,`DELETE FROM company_lists WHERE id=? AND workspace_id=? AND revision=? AND EXISTS(SELECT 1 FROM sessions s JOIN workspace_members m ON m.user_id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now') AND m.user_id=? AND m.workspace_id=? AND m.role IN ('owner','researcher','sales'))`,row.id,workspaceId,row.revision,user.hash,user.id,workspaceId).run();if(!deleted.meta.changes)throw fail('The list changed. Reload before deleting.');return respond({deleted:true});}
   else{
    const extending=body.action==='extend';
    if(!boundedTaskList(criteria)&&(extending||body.action==='resume'))await allowFullResearch(env,workspaceId);
    if(extending){
     if(active(row.status)||!s.results.length)throw fail('Pause research and find at least one company before adjusting this list.');
     if(!Number.isInteger(body.additional)||body.additional<1||s.results.length+body.additional>200)throw fail('Choose an additional count within the 200-company list limit.',400);
     if(criteria.taskId)throw fail('Use the parent task to manage this research.');
     criteria.count=s.results.length+body.additional;
     if(body.budget!=null){
      if(!Number.isInteger(body.budget)||body.budget<10||body.budget>5000)throw fail('Choose 10 to 5,000 research operations.',400);
      criteria.budget=body.budget;
      s.allowance=s.operations+body.budget;
      delete criteria.runToTarget;
     }else{const added=M.recommendedBudget(body.additional);criteria.budget=(criteria.budget||0)+added;s.allowance=s.operations+added;criteria.defaultAllowance=true;criteria.runToTarget=true;}
     s.saveCursor=0;
     s.phase='researching';
     s.noProgressRounds=0;
     s.round=0;
     s.roundStart=null;
    }
    if(body.action==='resume'&&active(row.status))throw fail('This list is already running.');
    if(body.action==='resume'&&row.status==='complete')throw fail('This list has reached its target.');
    if(body.action==='resume'&&criteria.minimumScore&&criteria.target&&!s.registerRecoveryApplied){
     const queued=new Set([...s.pending.map(task=>M.domain(task.url)),...s.results.map(match=>match.domain)]);
     const recover=[];
     for(const review of s.reviews||[]){
      const url=M.url(review.url),domain=M.domain(url);
      if(!domain||queued.has(domain)||review.status!=='needs_evidence'||!review.company)continue;
      if(!/^Required evidence missing:.*(?:register could not be checked|Revenue not published in the register)/i.test(review.reason))continue;
      queued.add(domain);recover.push({url});
     }
     s.pending.unshift(...recover);
     s.registerRecoveryApplied=true;
    }
    // Companies refused only because the register did not answer. Lists of before 24 Dec 2026 saved no check for it.
    if(body.action==='resume'&&criteria.target){
     delete s.registerSilent;
     const queued=new Set([...s.pending.map(task=>M.domain(task.url)),...s.results.map(match=>match.domain)]),again=[];
     for(const review of s.reviews||[]){
      const url=M.url(review.url),domain=M.domain(url);
      if(!domain||review.status!=='needs_evidence'||!(review.check?review.check==='register_unavailable':/Industry not checked without a register entry/.test(review.reason||'')))continue;
      review.status='resolved';
      if(!queued.has(domain)){queued.add(domain);again.push({url});}
     }
     s.pending.unshift(...again);
    }
    if(body.action==='resume'&&criteria.target&&!s.sizeEvidenceRecoveryApplied){
     const queued=new Set([...s.pending.map(task=>M.domain(task.url)),...s.results.map(match=>match.domain)]);
     for(const review of s.reviews||[]){
      const url=M.url(review.url),domain=M.domain(url);
      if(!domain||queued.has(domain)||!review.company)continue;
      if(!/^(?:Required evidence missing|Outside the target criteria):.*(?:employees?|revenue|turnover|minimum)/i.test(review.reason))continue;
      queued.add(domain);s.pending.push({url});
     }
     s.sizeEvidenceRecoveryApplied=true;
    }
    if(body.action==='resume'&&s.failureCode==='research_spend'){
     if(body.additionalReasoningUsd!==5)throw fail('Approve the additional $5 reasoning allowance before resuming.',400);
     const ledger=spendLedger(s);ledger.limit=Math.max(ledger.limit,ledger.used)+resumeReasoningStep;
    }
    // Standard lists: AI web searches are charged to the $5 ledger (owner rule, 9 Dec 2026), so a list paused
    // under the old three-search cap resumes without a search approval. Ask-LeadIntel tasks keep the cap.
    if(body.action==='resume'&&s.failureCode==='search_budget'&&boundedTaskList(criteria)){
     if(body.additionalGroundedQueries!==3)throw fail('Approve three additional AI web searches before resuming.',400);
     s.groundedLimit=(s.groundedLimit??3)+3;
    }
    // Migration (owner decision, 4 Dec 2026): a blank-limit list paused under the
    // old allowance rule switches to run-to-target on its next resume.
    if(body.action==='resume'&&s.failureCode==='allowance'&&criteria.defaultAllowance&&!criteria.taskId)criteria.runToTarget=true;
    if(body.action==='resume'&&s.failureCode==='allowance'&&!criteria.runToTarget){
     if(body.budget!=null){if(!Number.isInteger(body.budget)||body.budget<10||body.budget>5000)throw fail('Choose 10 to 5,000 research operations.',400);criteria.budget=(criteria.budget||0)+body.budget;s.allowance=s.operations+body.budget;}
     else throw fail('The research allowance is used. Add 10 to 5,000 operations to continue; completed matches are retained.',400);
    }
    if(body.action==='resume'||extending)s.yieldBaseline={checked:s.checked||0,matches:s.results.length};
    if(body.action==='resume'||extending){s.recoveryProbe=Boolean(s.failureCause?.status>=500||s.failureCode==='registry_offline');s.run={startedAt:Date.now(),baseline:s.results.length,milestones:{}};const other=await sql(env,"SELECT id FROM company_lists WHERE workspace_id=? AND status IN ('queued','running') AND id<>?",workspaceId,row.id).first();if(other)throw fail('Pause the other running list first.');if(s.operations>=s.allowance)s.allowance=s.operations+criteria.budget;s.nextAttemptAt=0;s.retryKey='';s.failures=0;s.failureCode='';s.modelStreak=0;s.searchStreak=0;s.reason='Continuing saved research';if(s.phase==='exhausted'){s.phase='planning';s.round=0;s.noProgressRounds=0;s.roundStart=null;}}
    else s.reason='Paused by you; completed research is retained';
    const result=await sql(env,`UPDATE company_lists SET last_error=NULL,saved=0,input_json=?,status=?,state_json=?,requested_by=?,session_hash=?,lease_token=NULL,lease_until=0,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND workspace_id=? AND revision=? AND EXISTS(SELECT 1 FROM sessions s JOIN workspace_members m ON m.user_id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now') AND m.user_id=? AND m.workspace_id=? AND m.role IN ('owner','researcher','sales'))`,JSON.stringify(criteria),body.action==='resume'||extending?'queued':'canceled',JSON.stringify(s),user.id,user.hash,row.id,workspaceId,row.revision,user.hash,user.id,workspaceId).run();if(!result.meta.changes)throw fail('The list changed. Refresh and try again.');
   }
   list=await withManagers(env,workspaceId,await readCompanyList(env,workspaceId,row.id));
  }
  if(active(list.status)&&ctx?.waitUntil)ctx.waitUntil(runCompanyListJobs(env,{jobId:list.id,windowMs:25000}).catch(()=>{}));return respond({list,nextCursor});
 }catch(e){return storageErrorResponse(e,cors)||respond({error:e.status?e.message:'Company list could not be updated. Saved results are retained.'},e.status||503);}
}
