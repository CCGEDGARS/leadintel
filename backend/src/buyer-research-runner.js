import {suggestStaffProfiles} from './scout-staff-review.js';
import {roleDirectory} from './scout-role-directory.js';
import {namedStaff} from './scout-named-staff.js';
import {divisionLinks,divisionCards} from './scout-divisions.js';
import {resolveDirectoryMail} from './scout-directory-mail.js';
import {expandCommittee,scopedCard} from './scout-committee.js';
import {scoutIntelligence,retainIntelligence} from './scout-buyer-intelligence.js';
import {germanMarket,directoryMap,recentNavigation} from './scout-german-sources.js';
import {purchasingDesks} from './scout-purchasing-desks.js';
import {routeObservations,transferHints} from './scout-transfer.js';
import {recentDirectory,finishRecovery,learningWindow,recoveryTarget,recoveryRoute,recoverCards,routeKind} from './scout-recovery.js';
import {rememberedRoutes,coverageWindow,contactWindow,directTimeoutOnly} from './scout-coverage.js';
import {scoutRecoveryPlan} from './scout-recovery-plan.js';
import {scoutReviewPass} from './scout-review-pass.js';
import {nativePath,localQueries} from './scout-local-search.js';
import {recoverPlainCards} from './scout-plain-cards.js';
import {scoutPublicCapture} from './scout-primary.js';
import {scoutScope} from './scout-discovery.js';
import {directoryTimeout,readContactDirectory,directoryRoutes,officialNavigation,mayRecover,recoveryQuery} from './scout-directory.js';
import {rankScoutStaff,relevantScoutCount,scoutEmployerPage,scoutAllowedPage,retainScoutBuyers} from './scout-buyer-evidence.js';
import {officialBuyerPdf,documentReceiptText,reviewShortlistDocuments} from './shortlist-documents.js';
import {PRUNED_TASK_BODY,TASK_BODY_SQL} from './buyer-task-retention.js';
import {readBuyerCheckpoint,compactBuyerCheckpoint,buyerRecordLimitMessage} from './buyer-checkpoint.js';
import {checkFreeEmails} from './firecrawl-buyer-email.js';
import {withoutFirecrawl} from './firecrawl-request.js';
import {websiteStaffCards,officialStaffRoster,restoreDirectHeadings,publishedDirectoryLinks,readPublishedRoster,mergePublishedStaff} from './website-contact-staff.js';
import {savedStaffPages,peopleCheck} from './company-staff-pages.js';
import {reconcileDirectoryRoles} from './current-directory-role.js';
import {fastCompanyPage,savedFastResearch} from './fast-research-evidence.js';
import {planBuyerSearch} from './buyer-search-plan.js';
import {buyerRunWindow,BUYER_RUN_WINDOW_REASON} from './buyer-research-window.js';
import {allowFullResearch,linkedinBuyerSearchOn} from './research-strategy.js';
import {stmt,parse,authoritySql,standaloneBuyerDiscovery,lost,workspaceBuyerContext,readBuyerJob,publicBuyerJob,recoverInterruptedContactJob} from './buyer-research-store.js';
import {runBuyerPaidResearch,workEmailSearchComplete,PAID_PRIORITY_RESEARCH_REQUIRED} from './buyer-paid-research.js';
import {storageFailure} from './workspace-storage.js';
import {loadBuyerContactContext} from './buyer-contact-context.js';
import {sha256} from './security.js';
import {researchWorkspaceDossier} from './company-dossier.js';
import {findPublicBuyerContactPages,searchManagementIndex} from './website-management.js';
import {createBuyerSourceSearch,savedProfileTexts,searchPublicPeople} from './buyer-source-search.js';
import {attachNamedVariants} from './scout-named-variants.js';
import {unheldProfilePeople,unresolvedProfileUrls,publicPeopleQueries,publicPeopleCountry,isPublicProfileRow,collapseSameRecords} from './public-profile-people.js';
import {PERPLEXITY_MAX_RESULTS} from './perplexity-request.js';
import {buyerCreditWindowKey,buyerCreditLimitFor,createBuyerCreditMeter,readBuyerCredits} from './buyer-research-credits.js';
import {PAGE_READER_VERSION,fetchDirectPublicPage,readCompanyPage,searchWorkspaceApolloPeople,requireWorkspaceServiceCredential} from './service-integrations.js';
import {discoverApolloBuyerIdentities} from './buyer-apollo-discovery.js';
import {reviewWorkspaceBuyerEvidence,searchWorkspaceBuyerContact} from './ai-routes.js';
import {lookupCompanyManagement,registerManagementPage} from './company-registry.js';
import '../../customer/discovery-engine.js';
import '../../customer/company-dossier.js';
const D=globalThis.LeadIntelDiscovery,C=globalThis.LeadIntelCompanyDossier;
const phaseBudget={official:180000,dossier:360000,identities:90000,contacts:180000,review:45000,paid:360000};
// The public engine's 180s deadline bounds one pass. Scheduler slices resume
// that same finite task plan; their accumulated wall time is not completion.
const publicBody=candidate=>/\.(?:gov|mil)(?:\.[a-z]{2})?$|\.(?:state|county|city|co|ci)\.[a-z-.]*us$/i.test(String(candidate.domain||''))||/\b(?:county|city of|town of|sheriff|police department|department of public safety)\b/i.test(String(candidate.company||''));
// The people a public body names on the page that proved the fit run the unit that buys. They go before the leaders of
// the whole organisation: a radio maker's first contact is the radio network manager, not the press director.
const proofPages=candidate=>publicBody(candidate)?[...new Set((candidate.evidence||[]).map(row=>row.url).filter(url=>url&&D.canonicalDomain(url)===candidate.domain&&!/\.(?:pdf|docx?|xlsx?)(?:$|\?)/i.test(url)))].slice(0,2):[];
const pageKey=url=>String(url||'').replace(/^https?:\/\/(?:www\.)?/i,'').replace(/[?#].*$/,'').replace(/\/$/,'').toLowerCase();
const provingUnitFirst=(people,candidate)=>{const pages=new Set(proofPages(candidate).map(pageKey)),first=people.filter(person=>pages.has(pageKey(person.publicNameUrl)));return first.length?[...first,...people.filter(person=>!first.includes(person))]:people;};
const phaseExhausted=(phase,ms,runs,budget=phaseBudget[phase])=>runs>=18||(!['official','contacts'].includes(phase)&&ms>=budget);
// Website Find buyers (owner, 2 Dec 2026: "make sure it is not going to stick on 8 min again"): the contact stage
// gets its own budget. Names, the Firecrawl e-mail lookup and the company pattern run first; when this budget is
// spent, or less than 2 minutes of the eight-minute window is left, the search finishes with what it has instead of
// repeating per-person deep checks until the window cuts it off.
export const SHORTLIST_CONTACTS_MS=150000,SHORTLIST_FINISH_MARGIN_MS=120000;
// The full search keeps its last three minutes for the evidence review, so a slow company ends with reviewed results
// and named gaps instead of being cut off by the 30-minute window (26 of 30 full searches were, 22-24 Dec 2026).
export const FULL_FINISH_MARGIN_MS=180000,FULL_DOSSIER_MS=180000;
// A full search works in long slices. In a 50-second slice about ten seconds went to reopening the job and the last twelve
// take no new request, so under half of each minute was work (Vesti Olsen, 24 Dec 2026: 26 min 46 s). A step that ends
// early hands the rest of the slice to the next step; FULL_STEP_MIN_MS is what a step needs to be worth starting.
export const FULL_SLICE_MS=170000,FULL_STEP_MIN_MS=50000,BACKGROUND_MIN_MS=90000;
// The final review is one AI answer of at most 45 seconds. Its turn is short, so when a worker is cut off during it the
// next one takes over after two minutes instead of three and a half (Raundahl & Moesby, 25 Dec 2026).
const FULL_REVIEW_SLICE_MS=75000;
const fullSliceSql="json_extract(input_json,'$.fullResearch')=1 AND COALESCE(json_extract(input_json,'$.shortlistOnly'),0)=0 AND COALESCE(json_extract(input_json,'$.decisionMakers'),0)=0 AND json_extract(input_json,'$.recheck') IS NULL";
const standardPhaseOrder={official:'dossier',dossier:'identities',identities:'contacts',contacts:'review',review:'paid',paid:'done'};
// A provider that rejects its key or refuses for billing will reject every retry
// in this run. Retrying it for the rest of the 30-minute window burns scheduler
// slices and reads while the user watches "Researching buyers…" (live Ercon run,
// 3 Dec 2026: OpenAI key disconnected mid-run, jobs ground on silently).
const SLICE_END_CODES=['TIME_BUDGET','RUN_WINDOW','LEASE_EXPIRED','CANCELED','CONTEXT_CHANGED','CREDIT_LIMIT','PROVIDER_UNAVAILABLE'];
const stickyProviderFailure=error=>{
 if(!error||error.name==='AbortError'||SLICE_END_CODES.includes(error.code))return '';
 // A website that refuses or blocks a read says nothing about the research provider's key.
 if(error.publisher)return '';
 const message=String(error.message||'');
 if(error.status===401||error.status===403||/\((?:401|403)\)/.test(message))return 'authorization';
 if(error.status===402||/\b(?:api key|invalid key|incorrect api key|insufficient[_ ]quota|payment required)\b|\((?:402)\)/i.test(message))return 'billing';
 return '';
};
const errorReason=(error,phase)=>`${phase}: ${error?.name==='TimeoutError'?'provider deadline reached':/\((?:4|5)\d{2}\)/.test(error?.message||'')?'provider HTTP '+error.message.match(/\((\d{3})\)/)[1]:error?.code==='TIME_BUDGET'||error?.name==='AbortError'?'time budget reached':error?.publisher?'website refused the read':error?.status===401||error?.status===403?'authorization changed':/limit|budget/i.test(error?.message||'')?'bounded work limit reached':'provider or source unavailable'}`;
const jsonSize=value=>new TextEncoder().encode(JSON.stringify(value)).byteLength;
const resultRows=result=>Array.isArray(result)?result:result?.results||[];
const searchRows=(rows,limit=8)=>rows.slice(0,limit).map(r=>({url:C.url(r.url),title:String(r.title||'').slice(0,400),description:String(r.description||r.text||'').slice(0,1800),markdown:String(r.markdown||r.content||'').slice(0,6000),evidenceKind:r.evidenceKind||'search_excerpt',buyerSource:r.buyerSource,searchProvider:r.searchProvider,...(r.sourceRead===true?{sourceRead:true,extractedAt:r.extractedAt||new Date().toISOString()}:{}),...(r.metadata?{metadata:{sourceURL:r.metadata.sourceURL,url:r.metadata.url,statusCode:r.metadata.statusCode}}:{})})).filter(r=>r.url);
function restoreSearch(value){const rows=value.rows||[];Object.defineProperty(rows,'searchProviders',{value:value.providers||[]});if(value.researchTrace)Object.defineProperty(rows,'researchTrace',{value:value.researchTrace});return rows;}
export async function runBuyerResearchJobs(workerEnv,{now=Date.now(),maxJobs=2,windowMs:sliceMs=50000,fullWindowMs=sliceMs,services={},clock=Date.now,jobId,recover=true}={}){
 const results=[];let env=workerEnv;
 for(let n=0;n<maxJobs;n++){
  env=workerEnv;
  let windowMs=sliceMs;
  let continuation;
  const invocationBudget=env.bookInvocationBudget;
  if(invocationBudget&&!invocationBudget.admit(160))break;
  try{
  const start=clock(),lease=crypto.randomUUID(),leaseEnd=ms=>start+Math.max(90000,ms+45000);
  const claim=()=>stmt(env,`UPDATE buyer_research_jobs SET status='running',lease_token=?,lease_until=CASE WHEN ${fullSliceSql} AND phase='review' THEN ? WHEN ${fullSliceSql} THEN ? ELSE ? END,updated_at=CURRENT_TIMESTAMP WHERE id=(SELECT id FROM buyer_research_jobs WHERE status IN ('queued','running') AND lease_until<? AND next_at<=? ${jobId?'AND id=?':''} ORDER BY next_at,created_at LIMIT 1) AND lease_until<? RETURNING *`,lease,leaseEnd(Math.min(FULL_REVIEW_SLICE_MS,fullWindowMs)),leaseEnd(fullWindowMs),leaseEnd(sliceMs),now,now,...(jobId?[jobId]:[]),now).first();
  let row=await claim();
  // Only one lane of a minute repairs interrupted jobs: two at once could requeue the same saved request twice.
  if(!row&&recover&&await recoverInterruptedContactJob(env,{jobId}))row=await claim();
  if(!row)break;
  const input=parse(row.input_json);
  if(input.withoutFirecrawl)env=withoutFirecrawl(workerEnv);
  const longSlice=Boolean(input.fullResearch&&!input.shortlistOnly&&!input.decisionMakers&&input.recheck==null);
  const originalCandidate=readBuyerCheckpoint(row.result_json,input.candidate);
  // Results are saved when a slice ends. Until the first people are saved the slices stay short, so the names on the
  // company's own pages show within the first minute; the next slice follows on directly.
  const firstNames=longSlice&&row.phase==='official'&&!originalCandidate.people?.length;
  if(longSlice)windowMs=firstNames?Math.min(sliceMs,fullWindowMs):row.phase==='review'?Math.min(FULL_REVIEW_SLICE_MS,fullWindowMs):fullWindowMs;
  const reconciledCandidate=D.reconcileBuyerEvidence(originalCandidate,{trustedAgentSources:true});
  // A Scout-first job (any company, not from a Scout list) runs one Scout pass over the employer's own pages, then the
  // ordinary search over the same candidate, which fills only the gaps Scout left.
  const scoutFirstPass=Boolean(input.scoutFirst&&!input.scoutPassDone&&!input.scoutCompanyListId&&scoutScope(env,row.workspace_id));
  const scoutBuyer=Boolean(input.scoutCompanyListId&&scoutScope(env,row.workspace_id))||scoutFirstPass;
  const scoutFirstFill=Boolean(input.scoutFirst&&input.scoutPassDone&&!input.scoutCompanyListId);
  const directoryPass=scoutBuyer&&env.SCOUT_DISCOVERY_V2==='on'&&!input.decisionMakers&&!input.shortlistOnly&&!input.recheck&&!input.refresh&&!input.paidResearch&&input.scope!=='selected_buyers';
  // Read published local links before guessing paths. The shared
  // people-first fallback otherwise adds English /contact/ and /about-us/.
  const nativeDirectory=directoryPass&&nativePath(input.candidate);
  const adoptLegacyJob=input.peopleFirst==null&&!input.paidResearch&&standaloneBuyerDiscovery(input);
  if(adoptLegacyJob){input.peopleFirst=true;input.freeDiscovery=true;}
  if(input.fullResearch){input.freeDiscovery=false;input.meteredPublicResearchApproved=true;}
  const siteOnly=input.freeDiscovery===true;
  // LinkedIn profile search is part of every buyer search (owner's decision, 23 Dec 2026) unless the workspace
  // turned it off in Settings. Off, the job sends no LinkedIn profile query and reads no LinkedIn profile page.
  const linkedinOn=await linkedinBuyerSearchOn(env,row.workspace_id);
  const linkedinTarget=value=>/(?:^|[\s/.:(])linkedin\.com\/in\b/i.test(String(value||''));
  const freeContactChecks=siteOnly&&input.publicContactChecks===true;
  const allowedFreePhase=phase=>['official','identities'].includes(phase)||freeContactChecks&&phase==='contacts';
  const peopleFirst=input.peopleFirst&&standaloneBuyerDiscovery(input);
  // Website contact discovery uses the shared search providers and adaptive contact checks, and skips the company dossier.
  const decisionMakers=input.decisionMakers===true&&input.fullResearch===true;
  // Step 2 Find buyers (owner spec, 2 Dec 2026): official pages -> people (Apollo Free, Perplexity/Firecrawl search)
  // -> public contact details for the listed managers -> done. Paid lookups stay per person, after Proceed.
  const nextPhase=input.shortlistOnly?{official:'identities',identities:'contacts',contacts:'done'}:decisionMakers?{...standardPhaseOrder,official:'identities',identities:'contacts',dossier:'contacts',contacts:'review',review:'done'}:input.fullResearch?{...standardPhaseOrder,official:'identities',identities:peopleFirst?'contacts':'dossier',contacts:peopleFirst&&!input.dossierPassFinished?'dossier':'review',dossier:peopleFirst?'review':'contacts',review:'done'}:peopleFirst?{...standardPhaseOrder,official:'identities',identities:'contacts',contacts:input.dossierPassFinished?'review':'dossier',dossier:'review'}:standardPhaseOrder;
  // Full search: names and contacts come first, the company background after them and for at most three minutes of work.
  // It used to run before the contacts for six, and finished in 1 of 11 companies (22-23 Dec 2026) while the contacts,
  // which the person is waiting for, ran into the 30-minute limit.
  const fullSearch=Boolean(input.fullResearch&&peopleFirst&&!decisionMakers&&!input.shortlistOnly&&!input.recheck),dossierBudget=fullSearch?FULL_DOSSIER_MS:phaseBudget.dossier;
  const {contactOptions}=await loadBuyerContactContext(env,{workspaceId:row.workspace_id},reconciledCandidate);
  // A stale legacy paid slice first settles through the existing paid evidence
  // gate. Keep it eligible for terminal recovery, which captures its original
  // own-CRM scope before a fresh review changes that scope.
  const officialPlan=reconciledCandidate.buyerDiscovery?.officialContactInventory?.research,sourceScopeChanged=row.phase!=='official'&&officialPlan&&officialPlan.status!=='complete'&&officialPlan.discoveryScope!==D.OFFICIAL_CONTACT_RESEARCH_POLICY.scopeVersion;
  const deferSemanticStamp=row.phase==='paid'&&(sourceScopeChanged||Number(input.executionContinuationVersion||0)<4&&(originalCandidate.publicResearch?.aiReview?.inputSignature!==D.buyerReviewSignature(reconciledCandidate)||!D.buyerResearchCoveragePassed(reconciledCandidate,{contactOptions})));
  const candidate=deferSemanticStamp?originalCandidate:reconciledCandidate,controller=new AbortController();let invocationExhausted=false,activeTaskReservations=0,accepting=true,phase=row.phase,phaseMs=row.phase_ms,phaseRuns=row.phase_runs,changed=0,contextVersion=-1;
  const rescopeOfficial=sourceScopeChanged&&!deferSemanticStamp&&!input.recheck;
  if(adoptLegacyJob||siteOnly&&!allowedFreePhase(phase)){phase=row.phase='official';phaseMs=0;phaseRuns=0;}
  if(rescopeOfficial){phase=row.phase='official';phaseMs=0;phaseRuns=0;}
  const runWindow=buyerRunWindow(row,input,clock()),shortlistContactsDone=()=>Boolean(input.shortlistOnly&&!input.sourceShortlistId&&phase==='contacts'&&(phaseMs>=SHORTLIST_CONTACTS_MS||runWindow.remainingMs-(clock()-start)<SHORTLIST_FINISH_MARGIN_MS)),fullFinishDue=()=>fullSearch&&['contacts','dossier'].includes(phase)&&runWindow.remainingMs-(clock()-start)<FULL_FINISH_MARGIN_MS,windowPause=()=>Object.assign(Error(input.shortlistOnly?'The eight-minute buyer search window ended. Available contacts are saved.':BUYER_RUN_WINDOW_REASON),{code:'RUN_WINDOW'});
  const timer=setTimeout(()=>controller.abort(runWindow.remainingMs<=windowMs?windowPause():Object.assign(Error('Job processing slice ended'),{code:'TIME_BUDGET'})),Math.max(1,Math.min(windowMs,runWindow.remainingMs)));
  // Two sticky refusals of the same kind in one slice mean every later retry
  // will fail the same way: pause for the user instead of grinding the window.
  const providerFailures=new Map();
  const noteProviderFailure=error=>{
   const kind=stickyProviderFailure(error);if(!kind)return;
   const count=(providerFailures.get(kind)||0)+1;providerFailures.set(kind,count);
   if(count>=2&&accepting&&!controller.signal.aborted)controller.abort(Object.assign(Error(kind==='authorization'?'A connected research provider rejected its key or authorization, so this run cannot continue. Reconnect the provider in Settings → AI & Tools, then resume buyer research; completed checks are saved.':'A connected research provider refused for billing or quota, so this run cannot continue. Check the provider account, then resume buyer research; completed checks are saved.'),{code:'PROVIDER_UNAVAILABLE'}));
  };
  // One proof that the job is still ours (lease, permission, seller context) serves the steps that follow it directly.
  // It ends with the next provider answer, a refused write or one second. Three of four database statements of a full
  // search asked this same question again. Every write still carries the whole check itself, so nothing is saved, and no
  // request is sent, on a proof that no longer holds.
  let provenAt=null,provenLease=0,proving=null,proofRound=0;
  const unproven=()=>{provenAt=null;proofRound++;},proven=()=>provenAt!==null&&clock()-provenAt<1000&&provenLease>clock();
  const prove=async()=>{
   const round=proofRound,asked=clock();
   const live=await stmt(env,`SELECT status,lease_token,lease_until,CASE WHEN ${authoritySql} THEN 1 ELSE 0 END authorized,(SELECT version FROM customer_workspace_state WHERE workspace_id=buyer_research_jobs.workspace_id) context_version FROM buyer_research_jobs WHERE id=?`,row.id).first();
   if(!live||live.status!=='running'||live.lease_token!==lease||!live.authorized)throw lost();
   if(live.lease_until<=clock())throw Object.assign(Error('Processing lease expired'),{code:'LEASE_EXPIRED'});
   const version=Number(live.context_version)||0;
   if(contextVersion!==version){const context=await workspaceBuyerContext(env,row.workspace_id,input.taskId);if(context.hash!==input.workspaceContext)throw Object.assign(Error('The seller context changed'),{code:'CONTEXT_CHANGED'});contextVersion=context.version;}
   if(round===proofRound){provenAt=asked;provenLease=Number(live.lease_until);}
  };
  const stopCheck=checkpoint=>{
   if(!checkpoint&&!activeTaskReservations&&invocationBudget&&!invocationBudget.hasRoom(32)){invocationExhausted=true;throw Object.assign(Error('Shared invocation query budget reached; saved work will continue'),{code:'TIME_BUDGET'});}
   if(!checkpoint&&(runWindow.expired||clock()>=Date.parse(runWindow.deadlineAt)))throw windowPause();
   if(!checkpoint&&(!accepting||controller.signal.aborted))throw Object.assign(Error('Processing slice stopped'),{code:'TIME_BUDGET'});
  };
  const guard=async({checkpoint=false}={})=>{
   stopCheck(checkpoint);if(proven())return;
   // A question asked before the last provider answer does not cover this step.
   if(!proving||proving.round!==proofRound){const own={round:proofRound,done:prove()};proving=own;own.done.catch(()=>{}).then(()=>{if(proving===own)proving=null;});}
   await proving.done;
  };
  const writeGuard=`EXISTS(SELECT 1 FROM buyer_research_jobs WHERE id=? AND lease_token=? AND status='running' AND lease_until>? AND ${authoritySql} AND COALESCE((SELECT version FROM customer_workspace_state WHERE workspace_id=buyer_research_jobs.workspace_id),0)=?)`;
  let scheduledContactWork=false,paidContinuation=null,apolloIdentityChecked=Number(input.apolloIdentityVersion||0)>=1;
  input.apolloIdentityReceipts=Array.isArray(input.apolloIdentityReceipts)?input.apolloIdentityReceipts.slice(0,4):[];
  let report=candidate.publicResearch?.accountability||D.createBuyerResearchAccountability();candidate.publicResearch={...(candidate.publicResearch||{}),accountability:report,researchScope:input.scope,researchedPersonIds:input.personIds};
  const observe=entry=>D.recordBuyerResearchTool(report,entry);
  // What this job's own Firecrawl requests cost is counted per run window (one explicit start or resume).
  // When the window has reached what a company of this size usually needs, the next Firecrawl request is refused
  // and the slice ends as a pause (stage 2). A count that cannot be read holds nothing back.
  const creditWindow=buyerCreditWindowKey(row,input);let creditSpent=0;
  try{creditSpent=(await readBuyerCredits(env,row.id,creditWindow)).window.counted;}catch{ /* counting never stops a job */ }
  const creditMeter=createBuyerCreditMeter(env,row.id,creditWindow,{spent:creditSpent,limit:()=>buyerCreditLimitFor(env,row.workspace_id,input.scope==='selected_buyers'?(input.personIds||[]).length:(candidate.people||[]).length),onLimit:error=>controller.abort(error)});
  const nativeSearch=freeContactChecks?((query,{signal})=>(services.publicIndex||searchManagementIndex)(query,AbortSignal.any([signal,AbortSignal.timeout(6000)]),fetchDirectPublicPage)):services.search||createBuyerSourceSearch(env,row.workspace_id,{guard,observe,signal:controller.signal,meter:creditMeter,savedProfiles:()=>savedProfileTexts(env,row.id)});
  const scopedWrite=async(build,checkpoint=false)=>{
   for(let attempt=0;attempt<3;attempt++){
    if(contextVersion<0||attempt)await guard({checkpoint});else stopCheck(checkpoint);
    const round=proofRound,asked=clock(),result=await build([row.id,lease,clock(),contextVersion]).run();
    if(result.meta.changes){if(round===proofRound)provenAt=asked;return result;}
    unproven();
   }
   throw lost();
  };
  let fastEvidence=null;
  const inflightTasks=new Map(),contactTasks=new Set();
  const holds=new Map(),mixedRoutes=new Map(),committeeCards=new Map();
  const hold=(reason,url)=>{if(!holds.has(reason))holds.set(reason,new Set());holds.get(reason).add(url);};
  const sourceProjection=(value,requested)=>D.buyerSourceReadLocation(candidate,requested,value)?{...restoreDirectHeadings(value),sourceRead:true}:{url:value.url,metadata:{sourceURL:value.metadata?.sourceURL,url:value.metadata?.url,statusCode:value.metadata?.statusCode},sourceRead:false};
  // Some publishers return an HTTP 200 interstitial instead of a directory.
  // Apply the same terminal hold to new reads and restored task bodies.
  const verificationPage=page=>[page?.metadata?.title,page?.markdown||page?.text||page?.content].some(text=>
   /^\s*(?:#{1,6}\s*)?please wait while your request is being verified\b/i.test(String(text||'')));
  const publisherHold=(url,page)=>({url,sourceRead:false,scoutHold:'publisher_refused',researchTrace:page?.researchTrace||[]});
  const readProjection=(value,requested)=>{
   if(verificationPage(value)||value?.scoutHold==='publisher_refused')return publisherHold(requested,value);
   const source=value.scoutHold&&scoutBuyer?value:sourceProjection(value,requested);
   if(!scoutBuyer)return source;
   const projected=scoutAllowedPage(source,candidate,hold,directoryPass?route=>mixedRoutes.set(route.url,route):null);
   if(directoryPass&&germanMarket(candidate)&&projected.scoutHold==='employer_conflict'&&!source.scoutHold){
    committeeCards.set(requested,scopedCard(candidate,source));
   }
   return projected;
  };
  // Full research keeps a metered dispatch whose outcome is unknown and never sends it again.
  const retainsDispatch=value=>Boolean(input.fullResearch)&&!value.startsWith('Apollo people search')&&!value.startsWith('Free public index');
  const ownHtmlPage=value=>{try{const url=new URL(String(value));return D.companyIdentityDomain(url.href)===D.companyIdentityDomain(candidate.domain||row.domain)&&!/\.pdf$/i.test(url.pathname);}catch{return false;}};
  // One list of this job's receipts per slice. Only the lease holder writes them, so the list stays true while the slice
  // works; asking the database per task cost a dozen statements in a row, 3-5 s around a search that answers in one
  // (Vesti Olsen, 24 Dec 2026), and every finished task was asked for again at the start of each slice.
  let receipts;
  const taskReceipts=()=>receipts??=stmt(env,'SELECT task_key,phase,status,attempts,error FROM buyer_research_tasks WHERE job_id=?',row.id).all().then(found=>new Map(found.results.map(entry=>[entry.task_key,entry])),error=>{receipts=undefined;throw error;});
  const executeTaskBody=async(kind,value,operation,{phase:taskPhase=phase}={})=>{
   if(!accepting||controller.signal.aborted)await guard();
   const key=await sha256(kind+'|'+value),known=await taskReceipts();let prior=known.get(key);
   if(prior?.status==='complete')prior=await stmt(env,'SELECT * FROM buyer_research_tasks WHERE job_id=? AND task_key=?',row.id,key).first();
   // Scout-first (owner, 22 Dec 2026: "make sure it won't impact speed"): the ordinary pass reuses every search and page the
   // Scout pass already finished, and runs only what Scout held back (pages off the employer's site, pages that gave
   // no text). A page whose publisher refused us stays refused for the whole run (review of 26 Dec 2026).
   if(scoutFirstFill&&kind==='read'&&prior?.status==='complete'&&Number(prior.attempts||0)<2&&parse(prior.result_json)?.scoutHold&&parse(prior.result_json).scoutHold!=='publisher_refused')prior={...prior,status:'pruned',attempts:0};
   if(taskPhase==='contacts')contactTasks.add(key);
   // Retention may have archived a body of a finished run that is now resumed:
   // restore it from the archive, or redo the task when the archive expired.
   if(prior?.status==='complete'&&prior.result_json===PRUNED_TASK_BODY){const archived=await stmt(env,'SELECT result_json FROM buyer_research_task_archive WHERE job_id=? AND task_key=?',row.id,key).first();if(archived?.result_json){await stmt(env,'UPDATE buyer_research_tasks SET result_json=? WHERE job_id=? AND task_key=? AND result_json=?',archived.result_json,row.id,key,PRUNED_TASK_BODY).run();prior.result_json=archived.result_json;}else prior.status='pruned';}
   if(prior?.status==='complete'){const result=parse(prior.result_json);return kind==='read'?{...readProjection(result,value),reused:true}:result;}
   if(kind==='read'&&fastEvidence?.pages.has(value))return {...readProjection(fastEvidence.pages.get(value),value),reused:true};
   if(kind==='search'&&fastEvidence?.index.has(value))return fastEvidence.index.get(value);
   // A worker that lost its lease after a metered dispatch cannot establish
   // whether the provider billed it. Keep that receipt for review.
   const potentiallyMetered=retainsDispatch(value);
   // The company's own page is the one read a run cannot do without: it lists the staff. A read of it that a slice cut
   // off is sent once more; that costs at most one page credit (seen live on 30 Nov 2026: the contact page was in flight
   // when the first slice ended and was never read). A second cut-off, a PDF file and every other dispatch stay retained.
   const ownPageRetry=!scoutBuyer&&kind==='read'&&prior?.status==='running'&&Number(prior.attempts||0)<2&&ownHtmlPage(value);
   // The final review is asked once more when its worker was cut off: one AI answer over evidence already saved. Kept back,
   // the search ended without a review and nothing on a later turn could add it (live, 25 Dec 2026).
   const reviewRetry=kind==='independent'&&taskPhase==='review'&&prior?.status==='running'&&Number(prior.attempts||0)<2;
   if(potentiallyMetered&&prior?.status==='running'&&!ownPageRetry&&!reviewRetry){
    throw Object.assign(Error('A prior provider request has no confirmed outcome. Its dispatch was retained.'),{code:'UNCERTAIN_DISPATCH'});
   }
   // A running row belongs to the previous expired/canceled slice. It is not
   // a provider-failure receipt. Keep earlier real failures, but restore the
   // interrupted dispatch; bounded tasks and consecutive idle slices still bound work.
   const attempts=prior?.status==='pruned'?0:ownPageRetry||reviewRetry?Math.max(1,Number(prior.attempts||1)):prior?.status==='running'?(prior.error&&!/time budget reached/i.test(prior.error)?Math.max(0,Number(prior.attempts||0)-1):0):Number(prior?.attempts||0);
   if(attempts>=2)throw Object.assign(Error('Source task attempt limit reached'+(prior?.error?' ('+prior.error+')':'')),{code:'TASK_LIMIT'});
   // Grounded contact search owns a 25s deadline. Do not dispatch it into the
   // final seconds of a slice where it cannot return and save a receipt.
   const websitePlan=decisionMakers&&value==='Full research query plan';
   const independentWindow=services.independent?Number(services.independentMinimumMs)||0:websitePlan?12000:30000;
   if(kind==='independent'&&windowMs-(clock()-start)<independentWindow)throw Object.assign(Error('Independent check deferred to the next processing slice'),{code:'TIME_BUDGET'});
   // German hold-out, 22 Dec 2026: 41 of 138 own-website page reads in ten Full research runs were dispatched in the
   // last seconds of a 50 s slice, cut by the slice timer, retained as metered and never sent again (Bergheimer's team
   // page, Merkl's, Seitz's and Stabo's contact pages). A metered read or search that has too little of the slice left
   // goes to the start of the next slice instead. The bound is a quarter of the window (12.5 s of 50 s: most reads
   // answer in 3-10 s), and half of it for the slow-site second read of an own page, so a fresh slice always dispatches.
   const dispatchWindow=ownPageRetry?Math.min(21000,windowMs/2):Math.min(kind==='read'?20000:kind==='search'?14000:0,windowMs/4);
   if(potentiallyMetered&&(kind==='read'||kind==='search')&&windowMs-(clock()-start)<dispatchWindow)throw Object.assign(Error('Source request deferred to the next processing slice'),{code:'TIME_BUDGET'});
   // Each finite phase owns its task allowance. Retained official/dossier
   // receipts are reusable evidence, not admissions against the contact plan.
   if(!prior&&[...known.values()].filter(entry=>entry.phase===taskPhase).length>=384)throw Object.assign(Error('Research task budget reached'),{code:'TASK_LIMIT'});
   const reserved=await scopedWrite(args=>stmt(env,`INSERT INTO buyer_research_tasks(job_id,task_key,kind,phase,request_value,status,attempts) SELECT ?,?,?,?,?,'running',1 WHERE ${writeGuard} ON CONFLICT(job_id,task_key) DO UPDATE SET attempts=?,status='running',updated_at=CURRENT_TIMESTAMP WHERE (buyer_research_tasks.status='running' OR attempts<2 OR buyer_research_tasks.result_json='${PRUNED_TASK_BODY}') AND ${writeGuard}`,row.id,key,kind,taskPhase,String(value).slice(0,4000),...args,attempts+1,...args));
   if(!reserved.meta.changes)throw lost();
   const receipt={task_key:key,phase:known.get(key)?.phase||taskPhase,status:'running',attempts:known.has(key)?attempts+1:1,error:known.get(key)?.error||''};known.set(key,receipt);
   try{
    const received=await operation({slowRetry:ownPageRetry}).finally(unproven);
    const result=kind==='read'&&verificationPage(received)?publisherHold(value,received):received;
    if(jsonSize(result)>160000)throw Error('Source task response exceeds bounded storage');
    const saved=await scopedWrite(args=>stmt(env,`UPDATE buyer_research_tasks SET status='complete',result_json=?,error='',updated_at=CURRENT_TIMESTAMP WHERE job_id=? AND task_key=? AND ${writeGuard}`,JSON.stringify(result),row.id,key,...args));
    if(!saved.meta.changes)throw lost();Object.assign(receipt,{status:'complete',error:''});changed++;return result;
   }catch(error){
    noteProviderFailure(error);
    // A refusal at the credit limit ends the whole slice as a pause, whoever raised it.
    if(error.code==='CREDIT_LIMIT'&&!controller.signal.aborted)controller.abort(error);
    // Do not let an expired, canceled or revoked worker record a late receipt.
    if(!potentiallyMetered&&accepting&&!controller.signal.aborted&&!['TIME_BUDGET','RUN_WINDOW','CREDIT_LIMIT','LEASE_EXPIRED','CANCELED','CONTEXT_CHANGED'].includes(error.code)){await stmt(env,`UPDATE buyer_research_tasks SET status='failed',error=?,updated_at=CURRENT_TIMESTAMP WHERE job_id=? AND task_key=? AND ${writeGuard}`,errorReason(error,kind),row.id,key,row.id,lease,clock(),contextVersion).run();Object.assign(receipt,{status:'failed',error:errorReason(error,kind)});}
    throw error;
   }
  };
  // Reserve a bounded task before dispatch. Its guards still enforce time,
  // lease and identity while the reserved query room permits receipt saving.
  const withTaskBudget=async operation=>{
   if(invocationBudget&&!invocationBudget.admit(32)){invocationExhausted=true;throw Object.assign(Error('Shared invocation query budget reached; saved work will continue'),{code:'TIME_BUDGET'});}
   activeTaskReservations++;
   try{return await operation();}
   catch(error){if(storageFailure(error)&&!controller.signal.aborted)controller.abort(error);throw error;}
   finally{activeTaskReservations--;invocationBudget?.release(32);}
  };
  const task=(kind,value,operation,options)=>{const key=kind+'|'+value;if(inflightTasks.has(key))return inflightTasks.get(key);const pending=withTaskBudget(()=>executeTaskBody(kind,value,operation,options));inflightTasks.set(key,pending);pending.finally(()=>{if(inflightTasks.get(key)===pending)inflightTasks.delete(key);}).catch(()=>{});return pending;};
  const search=async query=>!linkedinOn&&linkedinTarget(query)?restoreSearch({rows:[]}):restoreSearch(await task('search',query,async()=>{
   let rows;try{rows=await nativeSearch(query,{signal:controller.signal,diversify:Boolean(input.recheck&&Object.values(input.recheck.plans).some(plan=>plan.queries.includes(query)))});}catch(error){if(services.search)for(const entry of error.researchTrace||[])observe(entry);throw error;}
   if(!Array.isArray(rows))throw Error('Search response is invalid');
   if(services.search){const trace=rows.researchTrace||[];if(trace.length)trace.forEach(observe);else for(const provider of new Set([...(rows.searchProviders||[]),...rows.map(r=>r.searchProvider||r.buyerSource)].filter(Boolean)))observe({provider,operation:'search',status:'succeeded',results:rows.length});}
   const normalized=searchRows(rows,linkedinTarget(query)?20:8);
   return {rows:normalized,providers:rows.searchProviders||[],researchTrace:rows.researchTrace||[]};
  }));
  // B3, 26 Nov 2026: the company's public people queries, each on its own with the target's country bias, answered with
  // the workspace's own Perplexity key (live, five queries sharing one request's 20 results drifted to a namesake abroad).
  // Only metered Expand research reaches the phase that calls it; a workspace without the key sends nothing. Each answer
  // is a reusable task receipt that keeps only personal profile and directory person rows.
  const websiteIdentityQuery=query=>decisionMakers&&!query.toLowerCase().includes(candidate.domain.toLowerCase())
   ?query+' "'+candidate.domain+'"':query;
  // Any other public page is kept only when the result itself names a person with a job at this company.
  const keptPerson=found=>isPublicProfileRow(found)||D.tracePublicBuyers([found],candidate.company,{...input.profile,companyDomain:candidate.domain}).people.length>0;
  const searchPeople=async()=>{
   const queries=publicPeopleQueries(candidate,input.roles||[],{D});if(!queries.length)return;
   let lookup=services.peopleSearch;
   if(!lookup){
    let credential;try{credential=await requireWorkspaceServiceCredential(env,row.workspace_id,'perplexity');}catch{return;}
    if(!credential?.apiKey)return;
    const country=publicPeopleCountry(candidate.market);
    lookup=(query,signal)=>searchPublicPeople(env,row.workspace_id,query,{credential,country,observe,signal});
   }
   for(const query of queries.map(websiteIdentityQuery)){
    try{await task('search','Public people · '+query,async()=>{const found=await lookup(query,controller.signal);return {rows:searchRows((Array.isArray(found)?found:[]).filter(keptPerson),PERPLEXITY_MAX_RESULTS),providers:['perplexity']};});}
    catch(error){if(error.code==='CANCELED'||controller.signal.aborted)throw error;}
   }
  };
  // The second read of the company's own page follows a first read that ran out of time. Some company sites take
  // 12-15 s to answer (Osterholt, 22 Dec 2026: every own page was cut at the 9 s Firecrawl budget on both attempts),
  // so the retry gives Firecrawl up to 30 s, within what is left of this slice.
  const readBudget=slowRetry=>{
   if(!slowRetry)return {totalTimeoutMs:18000,firecrawlTimeoutMs:12000};
   const total=Math.max(18000,Math.min(40000,windowMs-(clock()-start)-3000));
   return {totalTimeoutMs:total,firecrawlTimeoutMs:Math.max(12000,total-10000),slowSite:true};
  };
  const enoughPeople=peopleCheck(candidate);
  let remembered=[],staffPages;
  const directMapRoutes=new Set();
  // "/projekt/x" and "/projekt/x/" are one page: a site prints both and search results drop the slash. 13 of 105 page reads of
  // one search opened a page it already had (25 Dec 2026). The form read first answers for the other.
  const otherSlash=value=>{const url=new URL(value);if(url.search||url.pathname==='/'||/\.[a-z0-9]{2,5}$/i.test(url.pathname))return '';url.pathname=url.pathname.endsWith('/')?url.pathname.slice(0,-1):url.pathname+'/';return url.href;};
  const readTask=async(requested,options)=>{
   let url=requested;
   try{const asked=C.url(requested),other=otherSlash(asked);
    if(other){const known=await taskReceipts();if(known.get(await sha256('read|'+asked))?.status!=='complete'&&known.get(await sha256('read|'+other))?.status==='complete')url=other;}
   }catch(error){if(!(error instanceof TypeError))throw error;}
   return readPage(url,options);
  };
  const readPage=async(url,options)=>task('read',C.url(url),async({slowRetry=false}={})=>{
   if(scoutBuyer&&!scoutEmployerPage(url,row.domain))return {url,sourceRead:false,scoutHold:'unread_or_external'};
   // A search without Firecrawl reads every page itself: a saved copy may come from Firecrawl.
   const reuseScout=!input.withoutFirecrawl&&!remembered.includes(url)&&scoutBuyer&&env.SCOUT_DISCOVERY_V2==='on'&&candidate.crmId&&!input.recheck&&!input.refresh&&!input.paidResearch;
   const revalidating=directoryPass&&remembered.includes(url)&&/^(norway|norge|no)$/i.test(candidate.market);
   let previousCapture;
   if(!input.withoutFirecrawl&&(input.websiteScanId||reuseScout||revalidating)){
    // Archive-aware (11 Dec 2026): retention may have moved a still-fresh page into buyer_research_task_archive.
    const receipt=await stmt(env,`SELECT r.result_json FROM (SELECT t.updated_at,${TASK_BODY_SQL} result_json FROM buyer_research_jobs j JOIN buyer_research_tasks t ON t.job_id=j.id
     WHERE j.workspace_id=? AND j.domain=? AND j.id<>? AND json_extract(j.input_json,'$.candidate.crmId')=?
     AND json_extract(j.input_json,'$.candidate.company')=? AND t.task_key=? AND t.kind='read' AND t.status='complete'
     AND t.updated_at>=datetime('now','-30 days')) r WHERE datetime(json_extract(r.result_json,'$.extractedAt')) BETWEEN datetime('now','-30 days') AND datetime('now')
     ORDER BY r.updated_at DESC LIMIT 1`,row.workspace_id,row.domain,row.id,candidate.crmId||'',candidate.company,await sha256('read|'+C.url(url))).first();
    const page=receipt&&parse(receipt.result_json);
    // A page read by an older reader can carry a format today's parsers no longer match (Vesti 11 Dec: one-link cards → phones unattributed).
    if(page?.sourceRead&&(!scoutBuyer||scoutPublicCapture(page,url))&&page.markdown&&page.readerVersion===PAGE_READER_VERSION&&D.buyerSourceReadLocation(candidate,url,page)){
     if(revalidating&&!(page.url===url&&scoutPublicCapture(page,url,{recovery:true})&&recentDirectory(page,input))){
      if(page.url===url&&scoutPublicCapture(page,url,{recovery:true}))previousCapture=page;
     }else{
      observe({provider:'saved',operation:'extract',status:'reused',results:1});
      return {...page,reused:true,researchTrace:[{provider:'saved',operation:'extract',status:'reused',results:1}]};
     }
    }
   }
   if(reuseScout){
    // Only re-read the requested URL from the current workspace and CRM identity.
    // The usual task checkpoint and employer gate apply to cached pages too.
    const cached=await fastCompanyPage(env,row.workspace_id,url,row.domain,candidate.crmId,candidate.company);
    if(cached&&scoutPublicCapture(cached.data,url)&&D.buyerSourceReadLocation(candidate,url,cached.data)){
     observe(cached.researchTrace[0]);
     return {...cached.data,reused:true,researchTrace:cached.researchTrace};
    }
   }
   // The company's own staff and contact pages may have been read in advance (company-staff-pages.js). A recheck, a
   // refresh and a route under revalidation open the site itself.
   if(!input.withoutFirecrawl&&!input.recheck&&!input.refresh&&!input.paidResearch&&!revalidating&&D.canonicalDomain(url)===row.domain){
    const page=(await(staffPages??=savedStaffPages(env,row.workspace_id,row.domain))).get(C.url(url));
    if(page&&(!scoutBuyer||scoutPublicCapture(page,url))&&D.buyerSourceReadLocation(candidate,url,page)){
     const trace={provider:'saved',operation:'extract',status:'reused',results:1};observe(trace);
     if(!diagnostics.some(d=>d.code==='staff_pages_saved'))diagnostics.push({phase,code:'staff_pages_saved',reason:"The company's own pages were read on "+page.extractedAt.slice(0,10)+' and used from there.',at:new Date().toISOString()});
     return {...page,reused:true,researchTrace:[trace]};
    }
   }
   const contactDocument=officialBuyerPdf(url,candidate.domain);
   const publisher=scoutBuyer?(next=>scoutEmployerPage(next,row.domain)):undefined;
   const directMapRead=directMapRoutes.has(url)?((url,signal)=>fetchDirectPublicPage(url,{allowRedirect:publisher,signal:AbortSignal.any([signal,AbortSignal.timeout(3000)])})):null;
   let raw;try{raw=await (services.read||directMapRead||(siteOnly&&!scoutBuyer?((url,signal)=>fetchDirectPublicPage(url,{contactDocument,signal:AbortSignal.any([signal,AbortSignal.timeout(8000)])})):null)||((url,signal)=>readCompanyPage(env,row.workspace_id,url,{enough:scoutBuyer?undefined:enoughPeople(url),signal,...readBudget(slowRetry),contactDocument,stopOnRefusal:scoutBuyer||contactDocument,directTimeoutMs:contactDocument?8000:directoryPass?directoryTimeout(url,candidate.market):3000,meter:creditMeter,respectPublisherRefusal:scoutBuyer,directPublisher:publisher})))(url,controller.signal,{slowRetry,...readBudget(slowRetry)});}
   catch(error){
    for(const entry of error.researchTrace||[])observe(entry);
    if(previousCapture&&!controller.signal.aborted&&directTimeoutOnly(error)){
     await guard();
     const saved={provider:'saved',operation:'extract',status:'reused',results:1};
     observe(saved);
     if(!diagnostics.some(d=>d.code==='scout_prior_timeout'))
      diagnostics.push({phase,code:'scout_prior_timeout',reason:'Recheck timed out. Retained previously published evidence with its original date.',at:new Date().toISOString()});
     return {...previousCapture,reused:true,researchTrace:[...(error.researchTrace||[]),saved]};
    }
    // A direct-only miss is a known outcome. Never turn an ambiguous metered
    // dispatch, lease loss or cancellation into a successful read.
    if(scoutBuyer&&!controller.signal.aborted&&['SCOUT_SOURCE_REFUSED','SCOUT_NO_PAGE'].includes(error.code))
     return {url,sourceRead:false,scoutHold:error.code==='SCOUT_SOURCE_REFUSED'?'publisher_refused':'no_readable_page',researchTrace:error.researchTrace||[]};
    throw error;
   }
   const page=raw?.data||raw||{};
   if(verificationPage(page))return publisherHold(url,{researchTrace:page.researchTrace||raw?.researchTrace});
   if(raw?.success===false||page.error||Number(page.metadata?.statusCode)>=400)throw Error('Source read unavailable');
   const supplied=[page.url,page.metadata?.sourceURL,page.metadata?.url].filter(v=>v!==undefined&&v!==null).map(C.url),actual=supplied[0]||C.url(url),body=D.withoutInlineData(page.markdown||page.content||page.text||''),text=input.shortlistOnly&&actual?documentReceiptText(actual,body):body.slice(0,60000);
   if(!actual||!D.buyerSourceReadLocation(candidate,url,page,{move:true})||!text.trim())throw Error('Source read empty or attribution metadata conflicts');
   const trace=page.researchTrace||raw.researchTrace||[];if(trace.length)trace.forEach(observe);else{const provider=({'direct-fallback':'direct','scrapling-fallback':'scrapling',firecrawl:'firecrawl'})[page.metadata?.source];if(provider)observe({provider,operation:'extract',status:'succeeded',results:1});}
   let links=Array.isArray(page.links)?page.links:[];
   if(decisionMakers)links=[...new Set([...divisionLinks([{url:actual,markdown:text,sourceRead:true}],candidate),...links])];
   if(input.shortlistOnly&&D.canonicalDomain(actual)===candidate.domain)links=[...new Set([...publishedDirectoryLinks({...page,url:actual},candidate.domain),...links])];
   return sourceProjection({url:actual,markdown:text,links:links.slice(0,100),metadata:{sourceURL:actual,statusCode:200,source:page.metadata?.source||'unknown'},researchTrace:page.researchTrace||raw.researchTrace||[],sourceRead:true,extractedAt:new Date().toISOString(),readerVersion:PAGE_READER_VERSION},url);
  },options?.phase?{phase:options.phase}:undefined);
  const read=scoutBuyer?async(url,options)=>{
   const page=await readTask(url,options);
   return page.reused&&page.navigationOnly&&page.scoutHold&&page.sourceRead===false?page:readProjection(page,url);
  }:readTask;
  const officialRead=directoryPass?async url=>officialNavigation(await read(url)):read;
  const allRows=async()=>{
   // Read bodies own factual attribution. A large search index must not evict
   // the completed company/staff pages merely because task hashes sort first.
   const tasks=await stmt(env,`SELECT r.kind,r.request_value,r.result_json FROM (SELECT t.kind,t.request_value,t.updated_at,${TASK_BODY_SQL} result_json FROM buyer_research_tasks t WHERE t.job_id=? AND t.status='complete' AND t.kind IN ('read','search')) r WHERE r.result_json IS NOT NULL AND r.result_json<>'${PRUNED_TASK_BODY}' AND (r.kind='read' OR json_type(r.result_json,'$.rows')='array') ORDER BY CASE r.kind WHEN 'read' THEN 0 ELSE 1 END,r.updated_at DESC LIMIT 160`,row.id).all();
   const savedRows=tasks.results.flatMap(r=>{const value=parse(r.result_json);return r.kind==='read'?[readProjection(value,r.request_value)]:r.kind==='search'?value.rows||[]:[];});
   const existing=new Set(savedRows.filter(r=>r.sourceRead).map(r=>r.url));
   return [...(fastEvidence?.pages.values()||[])].filter(r=>!existing.has(r.url)).concat(savedRows).slice(0,200);
  };
  const reassessRoles=(people=candidate.people||[])=>{if(candidate.buyerRolesChanged&&D.canReassessSavedBuyerRoles(candidate,people,input.profile))candidate.buyerRolesChanged=false;};
  const confirmNamed=()=>{
   reassessRoles();
   for(const person of candidate.people||[]){const email=D.acceptedOfficialBuyerEmail(candidate,person);if(email)person.publicEmailSourceCheck={version:2,status:'confirmed',email,url:person.publicEmailUrl,checkedAt:person.publicEmailEvidence.checkedAt};}
  };
  const companyBackground=()=>{
   const plan=D.buyerResearchPlan(candidate,input.profile);
   return (services.dossier||researchWorkspaceDossier)(env,row.workspace_id,{company:candidate.company,domain:row.domain,seller:parse(D.buyerFitContext(input.profile)),roles:input.roles,formulas:plan.dossierFormulas,opportunity:candidate.buyerFit?.purchase||candidate.fitDescription||'',incremental:true},{signal:controller.signal,guard,readSource:url=>read(url,{phase:'dossier'}),
    ...(scoutBuyer?{employerPage:url=>{
     const allowed=scoutEmployerPage(url,row.domain);
     if(!allowed)hold('unread_or_external',url);
     return allowed;
    }}:{}),authorization:{userId:row.requested_by,sessionTokenHash:row.session_hash},writeAuthority:()=>({sql:writeGuard,args:[row.id,lease,clock(),contextVersion]}),providerTimeoutMs:Math.max(1000,Math.min(windowMs-(clock()-start)-500,180000)),
    // Workspace tasks still ask for two sources; the full search needs one, and its report names the missing second.
    ...(fullSearch&&!input.taskId?{passesNeeded:1}:{})});
  };
  let acquiredRows=[];
  const parsedBodies=new Map();
  const acquirePeople=(recovered=[])=>{
   const newPages=acquiredRows.filter(page=>page.markdown&&parsedBodies.get(page.url)!==page.markdown);
   for(const page of newPages)parsedBodies.set(page.url,page.markdown);
   if(newPages.length){candidate.buyerDiscovery={...(candidate.buyerDiscovery||{}),companyContacts:D.discoverCompanyContacts(newPages,candidate,candidate.buyerDiscovery?.companyContacts||[])};candidate.people=D.matchPublicBuyerDetails(candidate.people||[],acquiredRows,candidate.domain,candidate.company);}
   if((decisionMakers||input.shortlistOnly)&&newPages.length){
    const discovery=candidate.buyerDiscovery;
    discovery.companyContacts=[...discovery.companyContacts,...recoverPlainCards(newPages,candidate,discovery.companyContacts)];
    discovery.companyContacts.push(...roleDirectory(newPages,candidate,discovery.companyContacts));
    discovery.companyContacts.push(...divisionCards(newPages,candidate,discovery.companyContacts));
    discovery.officialStaffRoster=officialStaffRoster(newPages,candidate,discovery.officialStaffRoster,discovery.companyContacts);
   }
   if(input.sourceShortlistId)return;
   const sources=[...recovered,...(candidate.buyerDiscovery?.companyContacts||[]),...D.vacancyContacts(newPages,candidate),...newPages.filter(r=>r.sourceRead&&typeof r.markdown==='string'&&D.canonicalDomain(r.url)===candidate.domain).flatMap(page=>websiteStaffCards(page,candidate,{includePartial:decisionMakers||input.shortlistOnly}))],dossier=C.buyers(candidate.buyerDiscovery?.companyDossier,candidate.company);
   const merged=D.currentStaffTitles(D.mergeBuyerPool([...(candidate.buyerDiscovery?.pool||[]),...(candidate.people||[])],[...sources,...dossier],input.profile),candidate);
   const reconciled=D.reconcileBuyerEvidence({...candidate,people:merged},{trustedAgentSources:true});candidate.buyerDiscovery=reconciled.buyerDiscovery;candidate.publicResearch=reconciled.publicResearch;
   reassessRoles(merged);
   const eligible=D.retainBuyerIdentities(reconciled.people,input.profile,candidate);
   candidate.people=provingUnitFirst(directoryPass?rankScoutStaff(eligible,candidate,true):eligible,candidate).filter(person=>input.scope!=='selected_buyers'||input.personIds.includes(String(person.id))).slice(0,10);
   candidate.buyerDiscovery={...(candidate.buyerDiscovery||{}),pool:reconciled.people.slice(0,30),opportunityRoles:input.roles};confirmNamed();
  };
  const addIdentities=people=>{
   candidate.buyerDiscovery.pool=D.mergeBuyerPool(candidate.buyerDiscovery.pool||candidate.people||[],people,input.profile);
   acquirePeople();
  };
  const resolveDirectoryNames=async(searchSources,sourceRows)=>{
   const pending=(candidate.buyerDiscovery?.pool||[]).filter(person=>person.identitySource==='apollo'&&person.identityStatus==='pending');
   const relevant=D.selectDecisionMakers(pending,input.profile,4);
   if(!relevant.length)return;
   const resolved=await D.resolvePendingBuyerIdentities(relevant,sourceRows,candidate,input.profile,searchSources);
   await guard();
   const confirmed=resolved.people.filter(person=>person.identityStatus==='confirmed');
   if(confirmed.length)addIdentities(confirmed);
   candidate.buyerDiscovery.resultDiagnostics=[...(candidate.buyerDiscovery.resultDiagnostics||[]),...resolved.diagnostics].slice(-500);
  };
  const fillNamedWebsiteProfiles=async pages=>{
   const updates=await namedStaff(candidate,pages,{guard,now:clock(),lookup:async name=>{
    try{
     const results=await search(websiteIdentityQuery(`"${name}" "${candidate.company}" site:linkedin.com/in`));
     const profiles=results.filter(hit=>D.normalizeLinkedInUrl(hit.url)&&
       String(hit.title||'').split(/\s+[–—-]\s+|\s*\|/)[0].trim().normalize('NFKC').toLowerCase()===name.normalize('NFKC').toLowerCase()).slice(0,3);
     const readProfiles=[];
     for(const hit of profiles){
      // The people index prints the whole profile with its answer: that text is the reading.
      if(hit.searchProvider==='perplexity'&&hit.markdown){readProfiles.push({...hit,sourceRead:true});continue;}
      try{readProfiles.push(await read(hit.url));}
      catch(error){noteProviderFailure(error);if(controller.signal.aborted||['TIME_BUDGET','RUN_WINDOW','LEASE_EXPIRED','CANCELED','CONTEXT_CHANGED','CREDIT_LIMIT'].includes(error.code))throw error;}
     }
     return readProfiles;
    }catch(error){noteProviderFailure(error);if(controller.signal.aborted||['TIME_BUDGET','RUN_WINDOW','LEASE_EXPIRED','CANCELED','CONTEXT_CHANGED','CREDIT_LIMIT'].includes(error.code))throw error;return [];}
   }});
   if(updates.length)addIdentities(updates);
  };
  const diagnostics=parse(row.diagnostic_json,[]);
  if(rescopeOfficial)diagnostics.push({phase:'official',reason:'Resuming the contact-source objective after a legacy financial-archive limit; completed source tasks retained',at:new Date().toISOString()});
  const settleQuality=async()=>{
   if(input.shortlistOnly){
    status=candidate.buyerDiscovery?.officialStaffRoster?.length?'complete':'needs_review';
    if(status==='needs_review')diagnostics.push({phase:'done',code:'shortlist_staff_gap',reason:'The shortlist is saved. Staff directory coverage is unconfirmed.',at:new Date().toISOString()});
    return;
   }
   if(decisionMakers){status=candidate.people?.length?'complete':'needs_review';if(!candidate.people?.length)diagnostics.push({phase:'done',reason:'No decision-makers were supported by the checked sources',at:new Date().toISOString()});return;}
   const quality=input.paidResearch?(await publicBuyerJob(env,{...row,result_json:JSON.stringify(candidate)})).quality:D.buyerQualityAssessment(candidate,{contactOptions});
   const scopedComplete=input.scope==='selected_buyers'&&quality.researchPassed&&quality.aiReviewStatus==='complete'&&!(candidate.publicResearch.conflicts||[]).length;
   if(input.paidResearch?.workEmailSearch){
    const completed=quality.aiReviewStatus==='complete'&&workEmailSearchComplete(candidate,input.paidResearch,contactOptions);
    status=completed?'complete':'needs_review';
    if(!completed)diagnostics.push({phase:'paid',reason:candidate.publicResearch?.paidResearch?.status==='blocked'?candidate.publicResearch.paidResearch.reason:'Work-email search finished with one or more unresolved buyer checks or addresses.',at:new Date().toISOString()});
    return;
   }
   status=(quality.passed||scopedComplete)&&(!input.paidResearch||['complete','disabled'].includes(candidate.publicResearch?.paidResearch?.status))?'complete':'needs_review';
   if(status==='needs_review')diagnostics.push({phase:'quality',reason:quality.gaps.join(' · ').slice(0,600),at:new Date().toISOString()});
  };
  const sliceEnds=error=>controller.signal.aborted||['TIME_BUDGET','RUN_WINDOW','CREDIT_LIMIT','LEASE_EXPIRED','CANCELED','CONTEXT_CHANGED'].includes(error?.code);
  async function planResearch(plan,rows){
    let strategy=null;
    try{strategy=await task('independent','Full research query plan',async()=>{
     const options={candidate,profile:input.profile,queries:plan.queries,pages:rows,signal:decisionMakers?AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]):controller.signal};
     try{return await (services.plan||planBuyerSearch)(env,row.workspace_id,options);}
     catch(error){
      if(controller.signal.aborted||['CANCELED','CONTEXT_CHANGED','LEASE_EXPIRED','TIME_BUDGET','RUN_WINDOW','CREDIT_LIMIT'].includes(error.code))throw error;
      await guard();
      return {queries:plan.queries.slice(0,3),findMorePeople:true,provider:'rules',unavailable:errorReason(error,'planning')};
     }
    });}catch(error){
     if(controller.signal.aborted||!['UNCERTAIN_DISPATCH','TASK_LIMIT'].includes(error.code))throw error;
     strategy={queries:plan.queries.slice(0,3),findMorePeople:true,provider:'rules',unavailable:'earlier planning request has no usable answer'};
     if(!diagnostics.some(d=>d.code==='planner_fallback'))diagnostics.push({phase,code:'planner_fallback',reason:'Used the saved research questions after the planning request failed to return a usable answer.',at:new Date().toISOString()});
    }
    if(strategy&&!diagnostics.some(d=>d.code==='query_plan'))diagnostics.push({phase,code:'query_plan',reason:'Search plan · '+strategy.provider+' · '+strategy.queries.length+' targeted queries'+(strategy.unavailable?' · planning model: '+strategy.unavailable:''),at:new Date().toISOString()});
    return strategy;
  }
  const reviewDocuments=async rows=>{
   if(diagnostics.some(item=>item.code==='shortlist_documents_checked'))return;
   const count=await reviewShortlistDocuments(candidate,{rows,search:siteOnly?null:search,read,interrupted:sliceEnds});
   diagnostics.push({phase:'identities',code:'shortlist_documents_checked',reason:'Official document review added evidence for '+count+' contacts.',at:new Date().toISOString()});
  };
  let status='queued';
  try{
   await guard();const context=await workspaceBuyerContext(env,row.workspace_id,input.taskId);if(context.hash!==input.workspaceContext)throw Object.assign(Error('The seller context changed'),{code:'CONTEXT_CHANGED'});
   if(input.scoutCompanyListId&&!scoutBuyer)throw Object.assign(Error('Scout is disabled. Start a new ordinary search to continue.'),{code:'SCOUT_DISABLED'});
   if(input.fullResearch||input.meteredPublicResearchApproved)await allowFullResearch(env,row.workspace_id);
   if(!scoutBuyer&&standaloneBuyerDiscovery(input)&&!input.paidResearch){
    fastEvidence=await savedFastResearch(env,row.workspace_id,candidate);
    if(fastEvidence?.pages.size&&!diagnostics.some(d=>d.code==='fast_evidence'&&d.jobId===fastEvidence.jobId)){
     diagnostics.push({phase,code:'fast_evidence',jobId:fastEvidence.jobId,reason:'Reused '+fastEvidence.pages.size+' saved Fast research pages',at:new Date().toISOString()});
    }
   }
   const rows=await allRows(),phaseStart=clock(),remaining=Math.max(1000,windowMs-(clock()-start)-500);
   if(input.shortlistOnly&&input.documentReviewOnly){
    await reviewDocuments(rows);phase='done';
   }
   if(phase!=='done'&&fastEvidence?.staff?.length)addIdentities(fastEvidence.staff);
   if(phase!=='done'&&(fastEvidence?.pages.size||!candidate.people?.length&&rows.some(r=>r.sourceRead))){acquiredRows=rows.filter(r=>r.sourceRead);acquirePeople();}
    if(phase!=='done'&&fastEvidence?.active&&input.fullResearch)throw Object.assign(Error('Waiting for Fast research to finish its source checks.'),{code:'FAST_RESEARCH_ACTIVE'});
   if(input.shortlistOnly&&phase==='identities'&&!candidate.buyerDiscovery?.officialStaffRoster?.length){
    // A provider can return homepage content without its navigation. Read the
    // published directory before ranking and retain first-name-only staff, too.
    if(!diagnostics.some(d=>d.code==='staff_directory_checked')){
     let staff;
     try{staff=await readPublishedRoster(candidate,services.readStaffPage||fetchDirectPublicPage,controller.signal);}
     catch(error){if(sliceEnds(error))throw error;}
     if(staff?.roster.length)mergePublishedStaff(candidate,staff,input.profile);
     else if(input.fullResearch){
      // Some official sites block the direct reader. Use the already-authorized
      // search and page reader, restricted to published company directory URLs.
      try{
       const hits=await search('site:'+candidate.domain+' staff team leadership kontakt contact directory');
       const urls=publishedDirectoryLinks({url:'https://'+candidate.domain+'/',links:hits.map(hit=>hit.url)},candidate.domain);
       for(const url of urls.slice(0,2)){
        try{acquiredRows=[await read(url)];acquirePeople();}
        catch(error){if(sliceEnds(error))throw error;}
        if(candidate.buyerDiscovery?.officialStaffRoster?.length)break;
       }
      }catch(error){if(sliceEnds(error))throw error;}
     }
     await guard();
     diagnostics.push({phase,code:'staff_directory_checked',reason:candidate.buyerDiscovery?.officialStaffRoster?.length?
      'Read '+candidate.buyerDiscovery.officialStaffRoster.length+' people from the official website.':staff?'No readable staff cards were found on the official website.':'The official staff directory could not be read.',at:new Date().toISOString()});
    }
   }
   const identitySearch=payload=>(services.apollo?services.apollo(payload,controller.signal,{workspaceId:row.workspace_id,userId:row.requested_by,guard}):searchWorkspaceApolloPeople(env,row.workspace_id,payload,{userId:row.requested_by,signal:controller.signal,guard,beforeDispatch:()=>{if(windowMs-(clock()-start)<15000)throw Object.assign(Error('Apollo discovery deferred to the next processing slice'),{code:'TIME_BUDGET'});}}));
   const runIntelligence=async evidence=>{
    if(apolloIdentityChecked||!directoryPass||input.sourceShortlistId)return;
     const prior=candidate.buyerDiscovery?.scoutReview;
     const review=prior?.company===candidate.company&&prior.domain===candidate.domain&&prior.market===candidate.market?prior:
       {company:candidate.company,domain:candidate.domain,market:candidate.market,items:[],searches:0,reads:0,failed:0};
     const covered=relevantScoutCount(candidate,evidence)>0;
     const intel=covered?{checks:{apollo:'covered',profiles:'covered'},profiles:[],masked:0}:
      await scoutIntelligence(candidate,{task,signal:controller.signal,workspaceId:row.workspace_id,guard,interrupt:sliceEnds,
       secondary:env.SCOUT_PROFILE_INDEX,freeSource:env.SCOUT_FREE_PROFILE_SOURCE,
       lookup:services.profileIndex||services.publicIndex,fallback:search,apollo:identitySearch,observed:input.apolloIdentityReceipts,record:observe,rows:evidence});
     if(intel){
      candidate.buyerDiscovery={...candidate.buyerDiscovery,scoutReview:{...review,...intel,checks:{...review.checks,...intel.checks}}};
      diagnostics.push({phase,code:'scout_buyer_intelligence',secondaryReads:intel.secondaryReads||0,profiles:intel.profiles.length,masked:intel.masked,apollo:intel.checks.apollo});
     }
     apolloIdentityChecked=true;
   };
   if(input.scope!=='selected_buyers'&&!apolloIdentityChecked&&['identities','contacts','review','paid'].includes(phase)){
    if(directoryPass&&!input.sourceShortlistId)await runIntelligence(rows);
    else{
     const before=new Set((candidate.people||[]).map(person=>person.id));
     const directory=await discoverApolloBuyerIdentities({candidate,profile:input.profile,task,guard,record:observe,observed:input.apolloIdentityReceipts,savedDirectory:fastEvidence?.directory,
       search:identitySearch});
     apolloIdentityChecked=true;
     candidate.buyerDiscovery={...(candidate.buyerDiscovery||{}),pool:D.mergeBuyerPool(candidate.buyerDiscovery?.pool||candidate.people||[],directory.people,input.profile),
       resultDiagnostics:[...(candidate.buyerDiscovery?.resultDiagnostics||[]),...directory.diagnostics].slice(-500),providerStatus:{...(candidate.buyerDiscovery?.providerStatus||{}),identity:{status:directory.status,results:directory.results,accepted:directory.people.length}}};
     if(directory.people.length)acquirePeople();
     if(['review','paid'].includes(phase)&&(candidate.people||[]).some(person=>!before.has(person.id))){phase='contacts';phaseMs=0;phaseRuns=0;}
    }
   }
   // The national business register names the registered management: independent company evidence for a
   // leadership role where the website names nobody. It runs once the official pages have been read (a number
   // printed on them identifies the company best). The answer is kept as a read receipt (the person's source)
   // and, only after that receipt is saved, as a marker in the candidate, so slices and resumes reuse it.
   // The step never fails the job: an outage or a refused receipt is retried once and then left.
   const register=candidate.buyerDiscovery?.registerManagement;
   // A register answer saved before it carried the company's city is asked once more for it (free).
   if(input.scope!=='selected_buyers'&&!['official','done'].includes(phase)&&(!register||register.status==='unavailable'&&Number(register.attempts)<2||register.status==='found'&&!register.city&&Number(register.attempts)<2)){
    const before=new Set((candidate.people||[]).map(person=>person.id));let answer,added=false;
    try{answer=await (services.registry||lookupCompanyManagement)({market:candidate.market,company:candidate.company,website:candidate.website||candidate.domain,pages:rows.filter(source=>source.sourceRead===true).map(source=>({url:source.url,text:String(source.markdown||'')}))},{signal:controller.signal});}
    catch(error){if(sliceEnds(error))throw error;answer={status:'unavailable'};}
    await guard();
    let outcome=['found','unsupported','ambiguous','not_found','protected'].includes(answer?.status)?answer.status:'unavailable';
    const page=outcome==='found'&&answer.active!==false?registerManagementPage(candidate.company,answer):{people:0},url=page.people?C.url(answer.source?.url):'';
    if(url)try{
     const receipt=await task('read',url,async()=>({url,markdown:page.markdown,links:[],sourceType:'registry',metadata:{sourceURL:url,statusCode:200,source:'registry'},sourceRead:true,extractedAt:new Date().toISOString()}),{phase:'official'});
     if(receipt?.sourceType==='registry')added=true;else outcome='unavailable';
    }catch(error){if(sliceEnds(error))throw error;outcome='unavailable';}
    // Asking a found register again only for its city never turns the saved answer into a failure.
    const cityOnly=register?.status==='found'&&outcome!=='found';
    candidate.buyerDiscovery={...(candidate.buyerDiscovery||{}),registerManagement:cityOnly?{...register,attempts:Number(register.attempts||0)+1}:{status:outcome,id:String(answer?.id||'').slice(0,40),people:added?page.people:0,attempts:Number(register?.attempts||0)+1,checkedAt:new Date().toISOString(),...(outcome==='found'&&answer?.city?{city:String(answer.city).slice(0,80)}:{})}};
    if(added){
     acquiredRows=(await allRows()).filter(source=>source.sourceRead===true);acquirePeople();
     if(['review','paid'].includes(phase)&&(candidate.people||[]).some(person=>!before.has(person.id))){phase='contacts';phaseMs=0;phaseRuns=0;}
    }
   }
   if(phase==='official'){
    const memory=new Map();
    let hints;
    const gapPlan=()=>{
     const verified={...candidate,buyerDiscovery:null};
     retainScoutBuyers(verified,acquiredRows);
     const map=D.scoutCommittee(verified,input.profile.priorityOffers);
     return [...new Set(map.paths.flatMap(path=>path.missing))];
    };
    if(directoryPass){
     remembered=await rememberedRoutes(env.DB,row,candidate,memory);
     try{hints=await transferHints(env.DB,row,candidate);}
     catch{diagnostics.push({phase,code:'scout_transfer_unavailable',reason:'Using local page priorities.'});}
     if(remembered.length&&!diagnostics.some(d=>d.code==='scout_prior_route'))
      diagnostics.push({phase,code:'scout_prior_route',reason:'Rechecking previously published staff pages.',at:new Date().toISOString()});
    }
    else if(!input.shortlistOnly&&!input.recheck&&!input.refresh&&!input.paidResearch&&input.scope!=='selected_buyers'){
     // Every Find buyers search starts with the pages where this workspace last found this company's people (last 30
     // days). The pages are read again, never reused; a memory failure changes nothing.
     try{remembered=await rememberedRoutes(env.DB,row,candidate,new Map(),{anyJob:true});}catch{remembered=[];}
     if(remembered.length&&!diagnostics.some(d=>d.code==='buyer_prior_route'))
      diagnostics.push({phase,code:'buyer_prior_route',reason:'Reading first the pages where this company\'s people were found before.',count:remembered.length,at:new Date().toISOString()});
    }
    // The company's LinkedIn profile search used to wait for the identities phase; 11 of 71 searches (10 Dec to
    // 23 Dec 2026) ended before reaching it. It now runs once here, first, and the identities phase reuses its saved
    // answer under the same query. Website scans and free discovery keep their own LinkedIn step.
    if(linkedinOn&&!siteOnly&&!decisionMakers&&!input.shortlistOnly&&!input.recheck&&!input.refresh&&!input.paidResearch&&input.scope!=='selected_buyers'){
     const query=D.buyerResearchPlan(candidate,input.profile).queries.find(linkedinTarget);
     if(query){
      await guard();
      try{
       const found=await search(query);
       if(!diagnostics.some(d=>d.code==='linkedin_first'))diagnostics.push({phase,code:'linkedin_first',reason:'LinkedIn profile search ran before the website checks.',count:found.length,at:new Date().toISOString()});
      }catch(error){if(error.code==='CANCELED'||controller.signal.aborted||['RUN_WINDOW','LEASE_EXPIRED','CONTEXT_CHANGED','CREDIT_LIMIT'].includes(error.code))throw error;}
     }
    }
    const seedUrls=(candidate.people||[]).flatMap(p=>[p.publicNameUrl,p.publicEmailUrl,p.publicPhoneUrl]).filter(url=>D.canonicalDomain(url)===candidate.domain);
    if(decisionMakers)seedUrls.push(...divisionLinks(rows,candidate));
    seedUrls.unshift(...remembered);
    // A public body is large, and the page that proved it buys is often the page of the very unit that buys: the radio
    // programme page of a US state agency named both radio managers with their addresses and was never read (25 Dec
    // 2026). For public bodies those pages, at most two, are read first. Other companies keep their page order.
    seedUrls.unshift(...proofPages(candidate));
    if(decisionMakers){
     const strategy=await planResearch(D.buyerResearchPlan(candidate,input.profile),rows);
     // At most three independent searches. Wait for every dispatched receipt before releasing the lease.
     const results=await Promise.allSettled(strategy.queries.slice(0,3).map(query=>search(websiteIdentityQuery(query))));
     for(const result of results){
      if(result.status==='rejected'){if(sliceEnds(result.reason))throw result.reason;continue;}
      seedUrls.push(...result.value.filter(hit=>D.canonicalDomain(hit.url)===candidate.domain).slice(0,2).map(hit=>hit.url));
     }
    }
    let extraContactRead=false;
    await D.runOfficialContactResearch(candidate,{rows,search,readPage:officialRead,
     scoutWindow:directoryPass?pending=>{
      const count=relevantScoutCount(candidate,acquiredRows);
      const size=count>=recoveryTarget?0:coverageWindow(pending,count,gapPlan());
      if(size||extraContactRead)return learningWindow(pending,size,candidate,memory,hints);
      extraContactRead=true;
      return contactWindow(candidate,acquiredRows,pending);
     }:null,
     signal:controller.signal,guard,peopleFirst:peopleFirst&&!nativeDirectory,siteOnly:siteOnly||decisionMakers,force:false,...(decisionMakers?{maxPages:8}:{}),maxDurationMs:Math.min(remaining,decisionMakers?35000:180000),seedUrls,onCheckpoint:({rows:checkpointRows})=>{if(checkpointRows.some(r=>r.sourceRead&&r.markdown&&parsedBodies.get(r.url)!==r.markdown)){acquiredRows=checkpointRows.filter(r=>r.sourceRead);acquirePeople();}}});acquiredRows=(await allRows()).filter(r=>r.sourceRead===true);acquirePeople();
    if(directoryPass){
     let evidence=await allRows();
     // A below-target job gets one local correction. Use the existing read
     // ledger so a resumed slice cannot buy or repeat an additional route.
     // A page arrival or a new candidate list invalidates the count.
     let countedRows,countedPeople,coverage;
     const retainedCount=()=>{
      if(countedRows!==acquiredRows||countedPeople!==candidate.people){
       countedRows=acquiredRows;countedPeople=candidate.people;
       coverage=relevantScoutCount(candidate,acquiredRows);
      }
      return coverage;
     };
     const before=retainedCount();
     // A Scout search or read that a slice cut off has no confirmed outcome. It is never sent again (it may have been
     // billed), but it is one unavailable source, not the end of the research: BSH Stahl, 22 Dec 2026, stopped after
     // 2 minutes with 0 people on one such search (the plan step had the same stop on 27 Nov 2026).
     const retainedNote=error=>{if(!['UNCERTAIN_DISPATCH','TASK_LIMIT'].includes(error?.code))return;if(!diagnostics.some(d=>d.code==='scout_source_retained'))diagnostics.push({phase,code:'scout_source_retained',reason:'A Scout source cut off by an earlier slice was skipped; it is not sent twice.',at:new Date().toISOString()});};
     const canRepair=()=>before<recoveryTarget&&!input.sourceShortlistId&&!diagnostics.some(d=>d.code==='scout_recovery_v1')&&!evidence.some(p=>p.scoutHold==='publisher_refused');
     let alternate='';
     if(canRepair()){
      const attempted=await stmt(env,"SELECT request_value FROM buyer_research_tasks WHERE job_id=? AND kind='read' LIMIT 40",row.id).all();
      alternate=recoveryRoute(candidate,evidence,attempted.results.map(t=>t.request_value),memory,hints)||'';
      if(alternate){
       await guard();
       try{await read(alternate);}
       catch(error){if(sliceEnds(error))throw error;retainedNote(error);}
       evidence=await allRows();acquiredRows=evidence.filter(r=>r.sourceRead);acquirePeople();
      }
     }
     // Try one native directory route on supported sites where English defaults
     // failed. No alternative host or paid extraction for a refused publisher.
     if(nativeDirectory&&!alternate&&!evidence.some(p=>p.scoutHold==='publisher_refused'||readContactDirectory(p))&&
        retainedCount()<3){
      const local=new URL(nativeDirectory,C.url(candidate.website)||'https://'+candidate.domain+'/').href;
      try{await read(local);}catch(error){if(sliceEnds(error))throw error;retainedNote(error);}
      evidence=await allRows();acquiredRows=evidence.filter(r=>r.sourceRead);acquirePeople();
     }
     // Check the native fallback before spending a spare slot on a map.
     if(canRepair()&&!alternate&&germanMarket(candidate)&&!retainedCount()&&!recoverCards(candidate,acquiredRows).length){
      const attempted=await stmt(env,"SELECT request_value FROM buyer_research_tasks WHERE job_id=? AND kind='read' LIMIT 40",row.id).all();
      // Only public navigation, never an XML page, enters the reader.
      if(attempted.results.filter(t=>{try{return scoutEmployerPage(t.request_value,row.domain);}catch{return false;}}).length<3){
       const home=evidence.find(p=>(p.scoutFirstParty||p.navigationOnly)&&/^\/(?:de\/|en\/)?$/.test(new URL(p.url).pathname));
       if(home)try{
        const map=await task('search','Free public index | DE sitemap | '+home.url,async()=>({
         links:await directoryMap(candidate,home,services.directoryReader||fetchDirectPublicPage,AbortSignal.any([controller.signal,AbortSignal.timeout(1800)]))
        }));
        const navigation={url:home.url,navigationOnly:true,links:map.links};
        alternate=recoveryRoute(candidate,[...evidence,navigation],attempted.results.map(t=>t.request_value),memory,hints)||'';
        if(alternate){
         directMapRoutes.add(alternate);
         await guard();
         try{await read(alternate);}catch(error){if(sliceEnds(error))throw error;retainedNote(error);}
         evidence=await allRows();acquiredRows=evidence.filter(r=>r.sourceRead);acquirePeople();
        }
        diagnostics.push({phase,code:'scout_sitemap',routes:map.links.length,selected:!!alternate});
       }catch(error){
        if(sliceEnds(error)||controller.signal.aborted)throw error;retainedNote(error);
        diagnostics.push({phase,code:'scout_sitemap_unavailable'});
       }
      }
     }
     // A native fallback may redirect to a publisher's current directory.
     // Parse the final evidence before recording any missed role as a loss.
     if(canRepair()){
      const cards=recoverCards(candidate,acquiredRows);
      if(cards.length)acquirePeople(cards);
      const after=retainedCount();
      const source=cards[0]?.publicNameUrl||alternate||(!before&&acquiredRows.find(p=>p.scoutFirstParty&&routeKind(p.url))?.url);
      const kind=source?routeKind(source):'none';
      diagnostics.push({phase,code:'scout_recovery_v1',before,after,target:recoveryTarget,kind,
       read:acquiredRows.some(r=>r.url===source&&r.scoutFirstParty),learned:memory.get(kind)||0,
       reason:'Published role coverage '+before+' → '+after+' of '+recoveryTarget+'.',at:new Date().toISOString()});
     }
     let publications=[];
     const recover=mayRecover(input,evidence,retainedCount())&&!controller.signal.aborted;
     const plan=recover?await scoutRecoveryPlan(row,input,candidate,acquiredRows,clock()):{};
     if(plan.skip&&!diagnostics.some(d=>d.code==='scout_objectives_met'))
      diagnostics.push({phase,code:'scout_objectives_met',reason:'Requested roles, email and phone covered. Skipped the optional directory search.'});
     if(recover&&!plan.skip){
      // Reopen the original slot even if a later page changes the next gap.
      const known=await taskReceipts();
      const prior=[...known.values()].find(t=>t.phase==='official_recovery');
      const saved=prior&&await stmt(env,'SELECT request_value FROM buyer_research_tasks WHERE job_id=? AND task_key=?',row.id,prior.task_key).first();
      const hasDirectory=acquiredRows.some(p=>p.scoutFirstParty&&/\/(?:kontakt|contact|medarbejder|team|ansatte|ledning)/i.test(p.url));
      const broad=hasDirectory?localQueries({...candidate,offers:input.profile?.priorityOffers,buyerRoles:input.roles,missingFunctions:gapPlan()})[1]:recoveryQuery(candidate);
      // Jobs opened before the new phase already own their broad receipt.
      const legacy=known.has(await sha256('search|'+broad));
      const query=saved?.request_value||(legacy?broad:plan.query||broad);
      // One durable, search-only Firecrawl request. Search snippets cannot
      // become identities. Only the two first-party page reads may add facts.
      let result;try{result=await task('search',query,async()=>{
       const lookup=services.search||createBuyerSourceSearch(env,row.workspace_id,{guard,observe,signal:controller.signal,meter:creditMeter,scrapeResults:false,primaryTimeoutMs:8000});
       const hits=await lookup(query,{signal:controller.signal,websiteLookup:true,limit:5});
       const links=directoryRoutes({url:candidate.website,links:hits},u=>scoutEmployerPage(u,candidate.domain));
       const publications=hits.map(hit=>hit.url).filter(u=>typeof u==='string'&&u.length<=350&&/^https:\/\/[^@?#]+$/.test(u)&&!scoutEmployerPage(u,candidate.domain)).slice(0,5);
       return {rows:[],links,publications,providers:hits.searchProviders||[]};
      },{phase:'official_recovery'});}catch(error){if(sliceEnds(error)||controller.signal.aborted||!['UNCERTAIN_DISPATCH','TASK_LIMIT'].includes(error.code))throw error;retainedNote(error);result={links:[],publications:[]};}
      publications=result.publications||[];
      const missing=(result.links||[]).filter(url=>!evidence.some(p=>p.url===url)).slice(0,2);
      for(const url of missing){
       await guard();
       try{const page=await read(url);if(page.scoutHold==='publisher_refused')break;}
       catch(error){if(sliceEnds(error))throw error;retainedNote(error);}
      }
      if(missing.length){evidence=await allRows();acquiredRows=evidence.filter(r=>r.sourceRead);acquirePeople();}
     }
     // The standard profile supplies executive and procurement defaults even
     // for a single purchasing request. Stop once that function is covered.
     const purchasingOnly=input.roles?.length&&input.roles.every(r=>/^(?:Executive leadership|.*(?:procurement|purchasing).*)$/i.test(r));
     if(!evidence.some(p=>p.scoutHold==='publisher_refused')&&retainedCount()<(purchasingOnly?1:3)){
      const count=retainedCount();
      let recent;
      if(germanMarket(candidate))try{recent=await recentNavigation(env.DB,row,candidate);}
      catch{diagnostics.push({phase,code:'scout_navigation_cache_unavailable'});}
      const review=await scoutReviewPass({...candidate,missingFunctions:gapPlan(),readLimit:count===0?3:2,searchLimit:count>=2?1:2,buyerRoles:input.roles?.length?input.roles:candidate.buyerRoles},{
       task,recent,awards:services.awards,signal:controller.signal,interrupt:sliceEnds,workspaceId:row.workspace_id,offers:input.profile.priorityOffers,publicIndex:services.publicIndex,evidence,publications});
      if(germanMarket(candidate)&&!count&&!purchasingOnly&&input.roles?.some(role=>/project|production|installation|workshop|projekt|bauleit|betrieb|operations/i.test(role))){
       review.committee=await expandCommittee(candidate,{evidence,cards:[...committeeCards.values()].flat(),task,guard,
        report:status=>{review.checks={...review.checks,committee:status};},signal:controller.signal,interrupt:sliceEnds,fetchPage:services.committeeReader||fetchDirectPublicPage});
      }
      if(mixedRoutes.size)review.directories=[...mixedRoutes.values()].slice(0,3);
      candidate.buyerDiscovery={...candidate.buyerDiscovery,scoutReview:retainIntelligence(review,originalCandidate.buyerDiscovery?.scoutReview,
       apolloIdentityChecked&&diagnostics.some(d=>d.code==="scout_buyer_intelligence"))};
      if(review.failed&&!diagnostics.some(d=>d.code==='scout_publication_gap'))
       diagnostics.push({phase,code:'scout_publication_gap',reason:'Some public sources were unavailable. Company evidence was retained.',at:new Date().toISOString()});
     }
     // Free fallback belongs to the completed official pass. A blocked
     // later provider must not prevent these receipts being captured.
     await runIntelligence(evidence);
    }
    if(siteOnly||decisionMakers||D.officialContactCoveragePassed(candidate)||Number(phaseRuns)>=2&&!changed)phase=nextPhase[phase];
   }else if(phase==='dossier'){
    if(candidate.buyerDiscovery?.companyDossier?.status==='complete'||candidate.buyerDiscovery?.companyDossier?.finishedBy===row.id){phase=nextPhase[phase];}
    else if(phaseMs>=dossierBudget){diagnostics.push({phase,reason:'Company research time limit reached; continuing buyer checks with saved evidence',at:new Date().toISOString()});phase=nextPhase[phase];}
    else try{
     const result=await companyBackground();
     candidate.buyerDiscovery={...(candidate.buyerDiscovery||{}),companyDossier:result};acquirePeople();
     if(result.status==='complete'||result.continuation===false){if(result.status!=='complete')diagnostics.push({phase,reason:fullSearch&&!input.taskId?'Company background read from one research source; continuing with its evidence gaps retained':'Bounded dossier attempt incomplete; continuing contact research with its evidence gaps retained',at:new Date().toISOString()});phase=nextPhase[phase];}
    }catch(error){if(error.code==='CANCELED'||error.code==='CONTEXT_CHANGED'||controller.signal.aborted)throw error;diagnostics.push({phase,reason:errorReason(error,phase),at:new Date().toISOString()});phase=nextPhase[phase];}
   }else if(phase==='identities'){
    if(siteOnly&&input.shortlistOnly){
     acquiredRows=(await allRows()).filter(source=>source.sourceRead===true);acquirePeople();phase='done';
    }else if(siteOnly){
     acquiredRows=(await allRows()).filter(source=>source.sourceRead===true);acquirePeople();
     const indexReport=await findPublicBuyerContactPages(candidate,{
      profile:input.profile,
      addIdentities,resolveDirectoryNames:searchSources=>resolveDirectoryNames(searchSources,acquiredRows),
      index:query=>!linkedinOn&&linkedinTarget(query)?{hits:[]}:task('search','Free public index | '+query,async()=>{
       const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(6000)]);
       const hits=await (services.publicIndex||searchManagementIndex)(query,signal,fetchDirectPublicPage);
       return {hits:hits.slice(0,8).map(hit=>({url:C.url(hit.url),title:String(hit.title||'').slice(0,250),description:String(hit.description||'').slice(0,550)}))};
      }),
      read,
      refresh:async()=>{acquiredRows=(await allRows()).filter(source=>source.sourceRead===true);acquirePeople();},
      interrupted:error=>controller.signal.aborted||['TIME_BUDGET','RUN_WINDOW','LEASE_EXPIRED','CANCELED','CONTEXT_CHANGED'].includes(error.code)
     });
     for(const person of candidate.people||[]){
      const published=D.gmailResearchMatches(person,candidate,acquiredRows);
      if(published.length)person.gmailMatches=[...new Map([...(person.gmailMatches||[]),...published].map(match=>[match.email,match])).values()].slice(0,8);
     }
     report.status='partial';
     if(input.websiteScanId&&freeContactChecks)await fillNamedWebsiteProfiles(acquiredRows);
     if(freeContactChecks&&candidate.people?.length){
      phase='contacts';diagnostics.push({phase:'identities',reason:indexReport,at:new Date().toISOString()});
     }else{
      status='needs_review';diagnostics.push({phase,code:'free_discovery_finished',reason:indexReport,at:new Date().toISOString()});
     }
    }else if(input.scope==='selected_buyers'){phase=nextPhase[phase];}else{
    const plan=D.buyerResearchPlan(candidate,input.profile);
    const strategy=input.fullResearch?await planResearch(plan,rows):null;
    if(!decisionMakers)for(const query of (strategy?strategy.queries:plan.queries.slice(0,6))){await guard();try{await search(query);}catch(error){if(error.code==='CANCELED'||controller.signal.aborted)throw error;}}
    if(input.shortlistOnly||!strategy||strategy.findMorePeople)await searchPeople();
    const identityRows=await allRows();
    if(input.websiteScanId||decisionMakers)await fillNamedWebsiteProfiles(identityRows);
    await resolveDirectoryNames(search,identityRows);
    const readIdentities=async sourceRows=>{
     const trace=D.tracePublicBuyers(sourceRows,candidate.company,{...input.profile,companyDomain:candidate.domain});
     const profileRows=[...sourceRows];
     for(const url of unresolvedProfileUrls(sourceRows,candidate,D)){
      if(!linkedinOn&&linkedinTarget(url))continue;
      try{const page=await read(url);if(page?.sourceRead)profileRows.push(page);}
      catch(error){noteProviderFailure(error);if(controller.signal.aborted||['TIME_BUDGET','RUN_WINDOW','LEASE_EXPIRED','CONTEXT_CHANGED','CANCELED','CREDIT_LIMIT'].includes(error.code))throw error;}
     }
     const profiled=unheldProfilePeople(profileRows,candidate,{D});
     // Profile people join the pool first, as the free index's identities do: the ten shown are ranked from everyone
     // found, and a person ranked below them stays in the pool instead of being dropped.
     if(profiled.length)candidate.buyerDiscovery={...(candidate.buyerDiscovery||{}),pool:D.mergeBuyerPool(candidate.buyerDiscovery?.pool||candidate.people||[],profiled,input.profile)};
     candidate.people=D.retainBuyerIdentities(D.mergeBuyerPool(candidate.people||[],[...trace.people,...profiled],input.profile),input.profile,candidate).slice(0,10);
    };
    await readIdentities(identityRows);
    // Nobody in purchasing or production yet: the company's own job adverts first, which name the manager who hires.
    if(input.fullResearch&&D.missingBuyerQuery(candidate,input.profile)){
     const seen=new Set();
     for(let reads=0;reads<4;reads++){
      const next=D.vacancyPages(await allRows(),candidate).find(url=>!seen.has(url));if(!next)break;seen.add(next);
      try{await read(next);}catch(error){noteProviderFailure(error);if(sliceEnds(error))throw error;}
     }
     if(seen.size){acquiredRows=(await allRows()).filter(source=>source.sourceRead===true);acquirePeople();}
    }
    // Still nobody: one plain question over all public pages, then the same reading again.
    const missing=input.fullResearch?D.missingBuyerQuery(candidate,input.profile):'';
    if(missing){
     let asked=false;try{await search(missing);asked=true;}catch(error){noteProviderFailure(error);if(sliceEnds(error))throw error;}
     if(asked)await readIdentities(await allRows());
    }
    acquirePeople();phase=nextPhase[phase];}
   }else if(phase==='contacts'){
    if(input.shortlistOnly&&!input.documentReviewOnly){
     // Published documents first, then a domain-anchored surname search for first-name managers in the top ten,
     // so their contact details are researched under the full name. Accepted only with the published role.
     await reviewDocuments(rows);await guard();
     if(!candidate.buyerDiscovery?.shortlistIdentitiesResolved){
      const ranked=D.rankedBuyerShortlist(candidate.people||[],input.profile,candidate).people.map(p=>String(p.id));
      const listed=new Set(ranked.slice(0,10));
      const pending=(candidate.people||[]).filter(p=>listed.has(String(p.id))&&!D.hasFullBuyerName(p.publicName||p.name)).slice(0,6);
      if(pending.length){
       const resolved=await D.resolvePendingBuyerIdentities(pending.map(p=>({...p,identityStatus:'pending'})),rows,candidate,input.profile,query=>search(query));
       await guard();
       const byId=new Map((resolved.people||[]).map(p=>[String(p.id),p]));let named=0;
       candidate.people=candidate.people.map(person=>{
        const found=byId.get(String(person.id));if(!found)return person;
        const title=String(found.title||'').trim().toLowerCase();
        const roleMatches=D.localBuyerRoleAliases(person.title,candidate.market).some(alias=>title===alias.toLowerCase());
        const ok=found.identityStatus==='confirmed'&&D.hasFullBuyerName(found.publicName||found.name)&&Boolean(found.publicNameUrl)&&roleMatches;
        if(ok)named++;return ok?{...person,...found,id:person.id}:person;
       });
       diagnostics.push({phase,code:'shortlist_identities_resolved',reason:'Full names confirmed for '+named+' of '+pending.length+' first-name managers',at:new Date().toISOString()});
       // Contact-data and listing sites name staff by company name ("Exaco Trading"), not web address. A surname
       // found there with the same first name and role is kept as probable, with its sources.
       const stillPending=(candidate.people||[]).filter(p=>listed.has(String(p.id))&&!D.hasFullBuyerName(p.publicName||p.name)).slice(0,6);
       // Only the brand is known ("EXACO"): one search for the company's LinkedIn page gives its trading name
       // ("Exaco Trading"), which contact-data sites use. A failed search leaves the brand query as before.
       if(stillPending.length&&D.companyNameVariants(candidate,rows).length<2){
        try{const hits=await search('site:linkedin.com/company/ "'+candidate.domain+'"');if(Array.isArray(hits))rows.push(...hits);}
        catch(error){noteProviderFailure(error);if(error?.name==='AbortError'||['RUN_WINDOW','TIME_BUDGET','CANCELED','LEASE_EXPIRED','CONTEXT_CHANGED','CREDIT_LIMIT'].includes(error?.code))throw error;}
        await guard();
       }
       let probable=0;
       for(const person of stillPending){
        const query=D.probableSurnameQuery(person,candidate,rows);if(!query)continue;
        let found=[];try{found=await search(query);}catch(error){noteProviderFailure(error);if(error?.name==='AbortError'||['RUN_WINDOW','TIME_BUDGET','CANCELED','LEASE_EXPIRED','CONTEXT_CHANGED','CREDIT_LIMIT'].includes(error?.code))throw error;}
        await guard();
        const match=D.probableBuyerSurname(person,Array.isArray(found)?found:[],candidate,rows);
        if(!match)continue;probable++;
        candidate.people=candidate.people.map(p=>String(p.id)===String(person.id)?{...p,name:match.name,publicName:match.name,firstName:p.firstName||String(p.name).split(/\s+/)[0],identityStatus:'confirmed',nameVerification:'probable',nameConfidence:'probable',nameSources:match.sources,publicNameUrl:p.publicNameUrl||match.sources[0]}:p);
       }
       if(stillPending.length)diagnostics.push({phase,code:'shortlist_probable_surnames',reason:'Probable surnames from contact-data sites for '+probable+' of '+stillPending.length+' first-name managers',at:new Date().toISOString()});
      }
      candidate.buyerDiscovery={...(candidate.buyerDiscovery||{}),shortlistIdentitiesResolved:true};
     }
    }
    const selected=input.sourceShortlistId&&input.candidate.people[0];
    const currentPerson=selected&&candidate.people.find(p=>String(p.id)===String(selected.id));
    if(selected&&!D.hasFullBuyerName(currentPerson?.publicName||currentPerson?.name)){
     const sourceRows=[...rows];
     if(D.canonicalDomain(selected.publicNameUrl)===candidate.domain){
      try{sourceRows.push(await read(selected.publicNameUrl));}
      catch(error){if(sliceEnds(error))throw error;}
     }
     const resolved=await D.resolvePendingBuyerIdentities([{...selected,identityStatus:'pending'}],sourceRows,candidate,input.profile,query=>search(query+' "'+candidate.domain+'"'));
     await guard();
     const person=resolved.people[0];
     const title=String(person.title||'').trim().toLowerCase();
     const roleMatches=D.localBuyerRoleAliases(selected.title,candidate.market).some(alias=>title===alias.toLowerCase());
     const verified=person.identityStatus==='confirmed'&&D.hasFullBuyerName(person.publicName||person.name)&&Boolean(person.publicNameUrl)&&roleMatches;
     candidate.people=[verified?person:selected];
     candidate.buyerDiscovery.pool=candidate.people;
     const reason=verified?'Full name matched to company and role':resolved.diagnostics[0]?.rejectionReason||'Full name could not be confirmed for this role';
     diagnostics.push({phase,code:verified?'selected_identity_confirmed':'selected_identity_unresolved',reason,at:new Date().toISOString()});
     if(!verified){status='needs_review';report.status='partial';}
    }
    if(status==='queued'&&candidate.people?.length){
     // The company background needs nothing from the contact checks and is saved as it goes, so a full search reads it
     // beside them. What is left when the contacts are done is finished in the background step that follows.
     const background=fullSearch&&!input.dossierPassFinished&&candidate.buyerDiscovery?.companyDossier?.status!=='complete'&&candidate.buyerDiscovery?.companyDossier?.finishedBy!==row.id&&windowMs-(clock()-start)>=BACKGROUND_MIN_MS?
      companyBackground().then(result=>({result}),error=>({error})):null;
     const checkedEmailOwners=new Set();
     const checkPriorityEmails=async()=>{
      if(scoutBuyer||!input.emailWaterfallVersion||!(input.fullResearch||input.sourceShortlistId||freeContactChecks||input.recheck))return;
      await guard();
      const ranked=D.rankedBuyerShortlist(candidate.people,input.profile,candidate);
      // Website Find buyers lists up to 10 managers, so every listed manager with a full name gets the e-mail lookup.
      const listedIds=input.shortlistOnly&&!input.sourceShortlistId?ranked.people.slice(0,10).filter(person=>D.hasFullBuyerName(person.publicName||person.name)).map(person=>person.id||D.buyerIdentity(person)):null;
      const priorityIds=new Set(listedIds||ranked.priorityIds);
      const emailOwner=person=>JSON.stringify([person.id,person.publicName||person.name,person.title]);
      const selected=candidate.people.filter(person=>priorityIds.has(person.id||D.buyerIdentity(person))&&!checkedEmailOwners.has(emailOwner(person)));
      if(!selected.length||!contactOptions.companyId)return;
      const context={workspaceId:row.workspace_id,userId:row.requested_by,guard,writeAuthority:()=>({sql:writeGuard,args:[row.id,lease,clock(),contextVersion]})};
      await withTaskBudget(()=>checkFreeEmails(env,context,candidate,contactOptions.companyId,selected,{confirmedEmail:contactOptions.confirmedEmail,lookup:services.emailWaterfall,signal:controller.signal,refresh:!!input.recheck,jobId:row.id}));
      for(const person of selected)checkedEmailOwners.add(emailOwner(person));
     };
     // A shortlist never authorizes paid enrichment or separate Enrow mailbox
     // probes. Reuse published evidence and run the zero-credit finder only.
     if(input.shortlistOnly&&!input.sourceShortlistId){
      await checkPriorityEmails();
      // Marks the end of the e-mail step for the progress narration.
      if(!diagnostics.some(d=>d.code==='shortlist_emails_checked'))diagnostics.push({phase,code:'shortlist_emails_checked',reason:'Work e-mails checked for the listed managers',at:new Date().toISOString()});
     }
     // Continue from the saved public pass before retrying slow queries.
     // A changed shortlist can still introduce another buyer later in this slice.
     if(input.contactSchedulingVersion)await checkPriorityEmails();
     // Find buyers: a spent contact budget starts no new deep per-person searches; the search finishes with its results.
     const contactBudgetSpent=shortlistContactsDone();
     if(contactBudgetSpent)diagnostics.push({phase,code:'shortlist_contacts_finished',reason:'Contact checks finished within the search time; deeper per-person searches were skipped',at:new Date().toISOString()});
     scheduledContactWork=true;report=contactBudgetSpent?report:await D.runMandatoryBuyerResearch(candidate,{...(fullSearch?{concurrency:4}:{}),search,readPage:read,rows,guard,signal:controller.signal,contactOptions,rankedPriorities:input.fullResearch===true||freeContactChecks,recheckPlans:input.recheck?.plans,maxDurationMs:Math.min(remaining,input.recheck?Math.max(1,input.recheck.maxActiveMs-phaseMs):180000),observeTools:false,buyerAgentContext:D.buyerAgentContext(candidate,input.profile),accountability:report,crossCheck:freeContactChecks?undefined:async person=>task('independent',JSON.stringify([person.id,person.name,person.title,...(services.independent?[]:['grounded-low-v1'])]),async()=>{let result;try{result=await (services.independent?services.independent(person,controller.signal):searchWorkspaceBuyerContact(env,row.workspace_id,{company:candidate.company,domain:row.domain,person,signal:controller.signal}));}catch(error){observe({provider:'grounded',operation:'search',status:'failed',reason:'Independent research unavailable'});throw error;}if(result.status==='not_configured'||result.status==='unavailable'&&/not configured/i.test(result.reason||'')){observe({provider:result.provider&&result.provider!=='none'?result.provider:'grounded',operation:'search',status:'skipped',reason:'Independent provider not configured'});return {...result,status:'not_configured'};}if(result.status!=='complete'||result.web_search===false){observe({provider:result.provider&&result.provider!=='none'?result.provider:'grounded',operation:'search',status:'failed',reason:'Independent research unavailable'});throw Error('Independent research unavailable');}observe({provider:result.provider||'grounded',operation:'search',status:'succeeded',results:result.results?.length||0});return result;})});
     confirmNamed();
     await checkPriorityEmails();
     if(background){
      const {result,error}=await background;
      if(error)diagnostics.push({phase:'dossier',reason:errorReason(error,'dossier'),at:new Date().toISOString()});
      else{candidate.buyerDiscovery={...(candidate.buyerDiscovery||{}),companyDossier:{...result,...(result.status==='complete'||result.continuation===false?{finishedBy:row.id}:{})}};acquirePeople();}
     }
     // A retained dispatch is not sent again, so it is not work this phase can still retry.
     const retryable=report.status!=='complete'&&!changed&&report.stopReason!=='time_budget'?(await stmt(env,"SELECT task_key,status,request_value FROM buyer_research_tasks WHERE job_id=? AND phase='contacts' AND status<>'complete' AND (status='running' OR attempts<2)",row.id).all()).results.filter(task=>contactTasks.has(task.task_key)&&!(task.status==='running'&&retainsDispatch(task.request_value))).length:0;
     if(contactBudgetSpent||report.status==='complete'||!changed&&report.stopReason!=='time_budget'&&!retryable){
      phase=nextPhase[phase];
     }
    }else if(!candidate.people?.length){diagnostics.push({phase,reason:'No complete buyer identities were supported by the available sources',at:new Date().toISOString()});phase=nextPhase[phase];}
   }else if(phase==='review'){
    // The HTTP wake owns 18s; the configured reviewer and its fallback own 45s.
    // Yield before dispatch instead of spending a shortened failed attempt.
    if(!services.review&&windowMs-(clock()-start)<46000)throw Object.assign(Error('AI evidence review queued for a full processing slice'),{code:'PHASE_DEFERRED'});
    const supplied=D.safeBuyerReviewEvidence(D.buyerSupervisorEvidence(candidate.people,rows));candidate.publicResearch.reviewEvidence=supplied;
    candidate.publicResearch.buyerAgent=D.assessBuyerAgent(candidate,rows,D.buyerAgentContext(candidate,input.profile));
    const signature=D.buyerReviewSignature(candidate),body={company:candidate.company,buyerAgent:candidate.publicResearch.buyerAgent,people:candidate.people.map(p=>({id:p.id,name:p.publicName||p.name,role:p.title,employer:p.organization,email:p.publicEmail,email_source:p.publicEmailUrl,linkedin:p.publicLinkedinUrl||p.linkedin_url,checks:p.contactResearch?.checks})),evidence:supplied,quality:{depth:D.BUYER_CONTACT_RESEARCH_POLICY.version,research_status:report.status,checked_people:report.checkedPeople,official_pages:report.officialPages}};
    const runReview=()=>(services.review||reviewWorkspaceBuyerEvidence)(env,row.workspace_id,body,{signal:controller.signal,userId:row.requested_by,maxDurationMs:Math.min(45000,remaining)});
    const review=input.fullResearch?await task('independent','Full research review · '+signature,runReview):await runReview();await guard();
    for(const entry of review.researchTrace||[])observe(entry);
    candidate.publicResearch.aiReview=D.safeBuyerAiReview({status:review.supervisor?.status||'unavailable',provider:review.provider||'none',checkedAt:new Date().toISOString(),inputSignature:signature,reviewedPersonIds:review.supervisor?.reviewedPersonIds,findings:review.supervisor?.findings,summary:review.summary,reason:review.reason,conflicts:review.conflicts});
    candidate.publicResearch.conflicts=review.conflicts||[];phase=input.paidResearch?'paid':'done';
   }else if(phase==='paid'){
    if(deferSemanticStamp&&sourceScopeChanged){
     diagnostics.push({phase,reason:'Holding the original paid scope until guarded recovery completes the current free source plan',at:new Date().toISOString()});phase='done';
    }else{
    const member=await stmt(env,'SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=?',row.workspace_id,row.requested_by).first();
    const paidGuard=async()=>{unproven();await guard();};paidGuard.writeAuthority=()=>({sql:writeGuard,args:[row.id,lease,clock(),contextVersion]});
    const finished=await runBuyerPaidResearch(env,{workspaceId:row.workspace_id,userId:row.requested_by,role:member?.role,firecrawlMeter:{charge:cost=>creditMeter.charge(cost)}},candidate,{intent:input.paidResearch,jobId:row.id,guard:paidGuard,signal:controller.signal,lookup:services.paidLookup,onContinuation:scope=>{paidContinuation=scope;}});
    if(!finished&&candidate.publicResearch.paidResearch.code===PAID_PRIORITY_RESEARCH_REQUIRED){phase='contacts';diagnostics.push({phase,reason:'Completing the newly displayed buyer’s deeper public checks before resuming the saved paid attempt',at:new Date().toISOString()});}
    else if(finished)phase='done';
    }
   }
   if(input.shortlistOnly&&phase==='done'&&!input.documentReviewOnly){
    phase='identities';
    await reviewDocuments(await allRows());
    phase='done';
   }
   if(invocationExhausted){phase=row.phase;throw Object.assign(Error('Shared invocation query budget reached; saved work will continue'),{code:'TIME_BUDGET'});}
   await guard();phaseMs+=Math.max(1,clock()-phaseStart);phaseRuns=phase==='contacts'&&changed>0?0:phaseRuns+1;
   if(status==='queued'&&phase===row.phase&&shortlistContactsDone()){
    diagnostics.push({phase,code:'shortlist_contacts_finished',reason:'Contact checks finished within the search time; deeper per-person searches were skipped',at:new Date().toISOString()});phase=nextPhase[phase];
   }
   else if(status==='queued'&&fullFinishDue()){
    diagnostics.push({phase,code:'full_search_finishing',reason:'Search time is nearly used; reviewing the saved contacts now. Unfinished checks stay listed.',at:new Date().toISOString()});phase='review';
   }
   else if(status==='queued'&&phase===row.phase&&(phaseExhausted(phase,phaseMs,phaseRuns,phase==='dossier'?dossierBudget:undefined)||input.recheck&&phase==='contacts'&&phaseMs>=input.recheck.maxActiveMs)){
    diagnostics.push({phase,reason:'Phase work budget reached; completed evidence retained',at:new Date().toISOString()});phase=nextPhase[phase];
   }
   if(phase!==row.phase){phaseMs=0;phaseRuns=0;}
   if(phase==='done')await settleQuality();
  }catch(error){
   const phaseAdvanced=phase!==row.phase;
   if(phaseAdvanced){phaseMs=0;phaseRuns=0;}
   if(storageFailure(error)||storageFailure(controller.signal.reason)){
    phase=row.phase;status='needs_review';report.stopReason='workspace_records_full';
    diagnostics.push({phase,code:'workspace_records_full',reason:buyerRecordLimitMessage,at:new Date().toISOString()});
   }else if(error.code==='RUN_WINDOW'||controller.signal.reason?.code==='RUN_WINDOW'){status='needs_review';report.status=report.status==='complete'?'complete':'partial';report.stopReason='run_window';diagnostics.push({phase,code:'run_window',reason:input.shortlistOnly?'The eight-minute buyer search window ended. Available contacts are saved.':BUYER_RUN_WINDOW_REASON,at:new Date().toISOString()});
    // Pages read in the last slice are already saved; the people on them are shown too, not only after a resume.
    if(!candidate.people?.length&&!input.recheck)try{acquiredRows=(await allRows()).filter(source=>source.sourceRead===true);acquirePeople();}
    catch{diagnostics.push({phase,code:'last_pages_unread',reason:'The last pages are saved; their people appear when the search is resumed.',at:new Date().toISOString()});}
   }
   else if(error.code==='CREDIT_LIMIT'||controller.signal.reason?.code==='CREDIT_LIMIT'){
    // The pause keeps the phase the slice started in: an engine step that swallowed the refusal may have moved on.
    phase=row.phase;status='needs_review';report.status=report.status==='complete'?'complete':'partial';report.stopReason='credit_limit';diagnostics.push({phase,code:'credit_limit',reason:(error.code==='CREDIT_LIMIT'?error:controller.signal.reason).message,at:new Date().toISOString()});}
   else if(error.code==='PROVIDER_UNAVAILABLE'||controller.signal.reason?.code==='PROVIDER_UNAVAILABLE'){
    const cause=error.code==='PROVIDER_UNAVAILABLE'?error:controller.signal.reason;
    phase=row.phase;status='needs_review';report.status=report.status==='complete'?'complete':'partial';report.stopReason='provider_unavailable';
    diagnostics.push({phase,code:'provider_unavailable',reason:cause.message,at:new Date().toISOString()});}
   else if(error.code==='FAST_RESEARCH_ACTIVE'){
    status='queued';if(diagnostics.at(-1)?.code!==error.code)diagnostics.push({phase,code:error.code,reason:error.message,at:new Date().toISOString()});
   }else if(error.code==='FULL_RESEARCH_DISABLED'||error.code==='SCOUT_DISABLED'){
    status='needs_review';diagnostics.push({phase,code:error.code,reason:error.message,at:new Date().toISOString()});
   }else if(error.code==='CANCELED'||error.code==='CONTEXT_CHANGED')status='canceled';
   else if(error.code==='LEASE_EXPIRED'||error.code==='PHASE_DEFERRED')status='queued';
   else if(controller.signal.aborted||error.code==='TIME_BUDGET'){status='queued';if(!phaseAdvanced){phaseMs+=Math.max(1,clock()-start);phaseRuns=phase==='contacts'&&changed>0?0:phaseRuns+1;if(shortlistContactsDone()){diagnostics.push({phase,code:'shortlist_contacts_finished',reason:'Contact checks finished within the search time; deeper per-person searches were skipped',at:new Date().toISOString()});phase=nextPhase[phase]||'done';phaseMs=0;phaseRuns=0;}else if(fullFinishDue()){diagnostics.push({phase,code:'full_search_finishing',reason:'Search time is nearly used; reviewing the saved contacts now. Unfinished checks stay listed.',at:new Date().toISOString()});phase='review';phaseMs=0;phaseRuns=0;}else if((phaseExhausted(phase,phaseMs,phaseRuns,phase==='dossier'?dossierBudget:undefined)||input.recheck&&phase==='contacts'&&phaseMs>=input.recheck.maxActiveMs)){diagnostics.push({phase,reason:'Phase time budget reached; saved work retained',at:new Date().toISOString()});phase=nextPhase[phase]||'done';phaseMs=0;phaseRuns=0;}}}
   else{status='needs_review';diagnostics.push({phase,reason:['TASK_REQUIRED_CHECK','UNCERTAIN_DISPATCH'].includes(error.code)?error.message:errorReason(error,phase),at:new Date().toISOString()});}
  }finally{
   accepting=false;clearTimeout(timer);controller.abort();await creditMeter.flush();
   // Count only actual completed read tasks in this job, including the official
   // phase before person research starts. Retained history is not a new read.
   const savedSources=await allRows();
   const completedReads=savedSources.filter(r=>r.sourceRead===true&&D.canonicalDomain(r.url)===row.domain);
   report.officialPageReads=[...new Map([...(report.officialPageReads||[]),...completedReads.map(r=>({url:r.url,sourceRead:true,checkedAt:r.extractedAt}))].map(r=>[r.url,r])).values()].slice(0,120);
   report.officialPages=report.officialPageReads.length;
   candidate.publicResearch.accountability=report;candidate.publicResearch.officialPages=report.officialPages;
   if(input.decisionMakers&&!input.paidResearch&&!input.refresh&&!input.recheck&&input.scope==='all_buyers'&&phase==='done'&&['complete','needs_review'].includes(status))
    {attachNamedVariants(candidate,savedSources,clock());suggestStaffProfiles(candidate,savedSources,clock());}
   if(peopleFirst&&row.phase==='dossier'&&phase==='review'){
    input.dossierPassFinished=true;
    // A dossier can supply another named manager. Reuse completed checks when researching that person.
    // A full search that was already past its names when the order changed still owes everybody their contact checks.
    const uncheckedPerson=person=>!Object.values(person.contactResearch?.checks||{}).some(check=>check?.queryLog?.length);
    const before=new Set((originalCandidate.people||[]).map(D.buyerIdentity));
    if((candidate.people||[]).some(person=>!before.has(D.buyerIdentity(person))||fullSearch&&uncheckedPerson(person))&&!(fullSearch&&runWindow.remainingMs-(clock()-start)<FULL_FINISH_MARGIN_MS))phase='contacts';
   }
   if(input.taskId&&status!=='canceled'&&phase!==row.phase){
    const requiredGap=row.phase==='official'&&!D.officialContactCoveragePassed(candidate)?'Official website checks are incomplete':row.phase==='dossier'&&candidate.buyerDiscovery?.companyDossier?.status!=='complete'?'Required company dossier is incomplete':row.phase==='identities'&&!candidate.people?.length?'No supported decision-maker identities were found':row.phase==='contacts'&&!D.buyerResearchCoveragePassed(candidate,{contactOptions})?'Mandatory contact checks are incomplete':row.phase==='review'&&candidate.publicResearch?.aiReview?.status!=='complete'?'AI evidence review is incomplete':'';
    if(requiredGap){phase=row.phase;status='needs_review';diagnostics.push({phase,code:'task_required_check',reason:requiredGap,at:new Date().toISOString()});}
   }
   if(freeContactChecks&&status==='queued'&&row.phase==='contacts'&&phase!=='contacts'){
    status='needs_review';phase='contacts';diagnostics.push({phase,code:'free_discovery_finished',reason:'Public contact checks finished within the free research allowance. See each field for its coverage.',at:new Date().toISOString()});
   }
   if(siteOnly&&status==='queued'&&!allowedFreePhase(phase)){phase='identities';phaseMs=0;phaseRuns=0;}
   if(scoutBuyer){
    retainScoutBuyers(candidate,completedReads,hold);
    if(directoryPass&&candidate.buyerDiscovery){
     const desks=purchasingDesks(candidate,completedReads,input.profile.priorityOffers);
     const review=candidate.buyerDiscovery.scoutReview;
     if(desks.length)candidate.buyerDiscovery.scoutReview={...(review?.domain===candidate.domain&&review.company===candidate.company&&review.market===candidate.market?review:
      {company:candidate.company,domain:candidate.domain,market:candidate.market,items:[],searches:0,reads:0,failed:0}),desks};
     else if(review?.desks)delete review.desks;
    }
    if(directoryPass)finishRecovery(diagnostics.find(d=>d.code==='scout_recovery_v1'),candidate,completedReads);
    for(const [cause,urls] of holds){
     const code='scout_'+cause;
     if(!diagnostics.some(d=>d.code===code))diagnostics.push({phase,code,reason:'Evidence held for review · '+cause.replaceAll('_',' '),sources:urls.size,at:new Date().toISOString()});
    }
   }
   if(status==='queued'&&phase==='done')await settleQuality();
   if(scoutFirstPass&&phase==='done'&&['complete','needs_review'].includes(status)&&
      !['run_window','credit_limit','provider_unavailable','workspace_records_full'].includes(report.stopReason)){
    const found=(candidate.people||[]).length;
    input.scoutPassDone=true;phase='official';phaseMs=0;phaseRuns=0;status='queued';
    diagnostics.push({phase:'done',code:'scout_first_pass',people:found,reason:'Scout read the company’s own pages first ('+found+' '+(found===1?'person':'people')+'). The ordinary search now fills the gaps.',at:new Date().toISOString()});
   }
   // One identity record is saved once, however many copies earlier slices or the browser's list carried in.
   if(input.shortlistOnly&&!input.sourceShortlistId&&candidate.people?.length){
    reconcileDirectoryRoles(candidate,completedReads,input.profile,D);
   }
   candidate.people=collapseSameRecords(candidate.people);
   if(Array.isArray(candidate.buyerDiscovery?.pool))candidate.buyerDiscovery={...candidate.buyerDiscovery,pool:collapseSameRecords(candidate.buyerDiscovery.pool)};
   if(input.decisionMakers&&!input.paidResearch&&!input.recheck&&!input.refresh&&input.scope==='all_buyers'&&phase==='done'&&['complete','needs_review'].includes(status))
    resolveDirectoryMail(candidate,completedReads,clock());
   candidate.peopleStatus=candidate.people?.length?'complete':status==='queued'?'loading':'empty';
   candidate.publicContactStatus=input.shortlistOnly?'idle':['queued','running'].includes(status)?'loading':status==='complete'?'complete':'error';
   if(!input.shortlistOnly)candidate.publicContactVersion='20261021-adaptive-depth-v3';
   // The user may have requested contact checks after this worker loaded the
   // identity-only plan. Compare the saved flags at commit under the same lease.
   const finishedFreePass=siteOnly&&status==='needs_review'&&diagnostics.at(-1)?.code==='free_discovery_finished';
   // Every full search leaves what its pages gave, also when Scout's first pass hands over to the ordinary search. It was
   // saved only for a search that ended inside Scout's own pass, so nearly all records were of searches cut off early.
   const learns=!decisionMakers&&!input.shortlistOnly&&!input.recheck&&!input.refresh&&!input.paidResearch&&input.scope!=='selected_buyers';
   if((directoryPass||learns&&input.fullResearch)&&['complete','needs_review'].includes(status)){
    const signals=routeObservations({...candidate,buyerRoles:candidate.buyerRoles||input.roles},completedReads,routeKind,{ownPages:!directoryPass});
    if(signals.length)diagnostics.splice(Math.max(0,diagnostics.length-1),0,{phase,code:'scout_transfer_v1',signals});
   }
   let updated,checkpointBytes=0;
   const saveCheckpoint=encoded=>scopedWrite(args=>stmt(env,`UPDATE buyer_research_jobs SET input_json=json_set(input_json,'$.freeDiscovery',json(?),'$.peopleFirst',json(?),'$.dossierPassFinished',?,'$.executionContinuationVersion',?,'$.contactSchedulingVersion',?,'$.apolloIdentityVersion',?,'$.apolloIdentityReceipts',json(?),'$.paidResearch',json(?),'$.scoutPassDone',json(?)),status=CASE WHEN ? AND (json_extract(input_json,'$.fullResearch')=1 OR (? AND json_extract(input_json,'$.publicContactChecks')=1)) THEN 'queued' ELSE ? END,phase=?,phase_ms=?,phase_runs=?,result_json=?,diagnostic_json=?,last_error='',lease_token=NULL,lease_until=0,next_at=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND lease_token=? AND lease_until>? AND status='running' AND ${authoritySql} AND COALESCE((SELECT version FROM customer_workspace_state WHERE workspace_id=buyer_research_jobs.workspace_id),0)=?${paidContinuation?' AND EXISTS(SELECT 1 FROM crm_intelligence WHERE workspace_id=? AND company_id=? AND research_snapshot_json=? AND evidence_json=?)':''}`,JSON.stringify(Boolean(input.freeDiscovery)),JSON.stringify(input.peopleFirst??null),input.dossierPassFinished?1:0,deferSemanticStamp?Number(input.executionContinuationVersion||0):4,scheduledContactWork?1:Number(input.contactSchedulingVersion||0),apolloIdentityChecked?1:0,JSON.stringify(input.apolloIdentityReceipts),JSON.stringify(input.paidResearch||null),JSON.stringify(Boolean(input.scoutPassDone)),Number(finishedFreePass),Number(!freeContactChecks),status,phase,phaseMs,phaseRuns,encoded,JSON.stringify(diagnostics.slice(-20)),clock()+(fastEvidence?.active&&input.fullResearch?15000:0),...args,...(paidContinuation?[row.workspace_id,input.paidResearch.companyId,paidContinuation.row.research_snapshot_json,paidContinuation.row.evidence_json]:[])),true);
   try{
    const raw=JSON.stringify(candidate);
    const encoded=row.result_json.startsWith('{"format":"buyer-checkpoint-v1"')?compactBuyerCheckpoint(raw):raw;
    checkpointBytes=new TextEncoder().encode(encoded).length;
    try{updated=await saveCheckpoint(encoded);}
    catch(error){
     if(!storageFailure(error)||encoded!==raw)throw error;
     const compact=compactBuyerCheckpoint(raw);
     if(compact===raw)throw error;
     checkpointBytes=new TextEncoder().encode(compact).length;
     updated=await saveCheckpoint(compact);
    }
   }
   catch(error){
    updated={meta:{changes:0}};
    if(storageFailure(error)){status='needs_review';updated=await stmt(env,`UPDATE buyer_research_jobs SET status='needs_review',last_error=?,lease_token=NULL,lease_until=0,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND lease_token=? AND status='running'`,'workspace_records_full:'+checkpointBytes,row.id,lease).run();}
    else if(['CANCELED','CONTEXT_CHANGED'].includes(error.code))status='canceled';
   }
   // Revocation cannot authorize a result write; only settle the stale job metadata.
   if(!updated.meta.changes)await stmt(env,"UPDATE buyer_research_jobs SET status=?,lease_token=NULL,lease_until=0,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND lease_token=? AND status='running'",status==='canceled'?'canceled':'queued',row.id,lease).run();
   results.push({id:row.id,status:updated.meta.changes?status:'discarded',phase,completedTasks:changed});
   // A website job can use the unused part of this slice after saving its checkpoint.
   // Leave time for the next provider and reacquire the lease before doing more work.
   if(decisionMakers&&updated.meta.changes&&status==='queued'&&nextPhase[row.phase]===phase&&!invocationExhausted){
    const timeLeft=windowMs-(clock()-start);
    const minimum={identities:16000,contacts:31000,review:46000}[phase];
    if(minimum&&timeLeft>=minimum)continuation={jobId:row.id,windowMs:timeLeft};
   }
   else if(longSlice&&fullWindowMs>sliceMs&&updated.meta.changes&&status==='queued'&&(phase!==row.phase||firstNames||phase==='contacts'&&changed>0)&&!invocationExhausted){
    const timeLeft=fullWindowMs-(clock()-start);
    if(timeLeft>=FULL_STEP_MIN_MS)continuation={jobId:row.id,windowMs:Math.min(sliceMs,timeLeft),fullWindowMs:timeLeft};
   }
  }
  }finally{invocationBudget?.release(160);}
  if(continuation){
   const [next]=await runBuyerResearchJobs(workerEnv,{...continuation,maxJobs:1,now:clock(),clock,services});
   if(next){
    const prior=results.pop();
    results.push({...next,completedTasks:prior.completedTasks+next.completedTasks});
   }
  }
 }
 return results;
}

