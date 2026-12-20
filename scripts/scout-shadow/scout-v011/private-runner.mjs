import {investigate} from './pilot.mjs';
import {assessWithLeadIntel} from './fit-bridge.mjs';
import {planBuyerSearch,runBuyerPass} from './buyer-pass.mjs';
const arr=v=>Array.isArray(v)?v:[];
function within(work,{ms,signal}){
 const controller=new AbortController();
 return new Promise((resolve,reject)=>{
  const finish=(fn,value)=>{clearTimeout(timer);signal?.removeEventListener('abort',stop);fn(value);};
  const stop=()=>{controller.abort();finish(reject,Object.assign(Error('Research canceled'),{name:'AbortError'}));};
  const timer=setTimeout(()=>{controller.abort();finish(reject,Object.assign(Error('Public lookup timed out'),{name:'TimeoutError'}));},ms);
  if(signal?.aborted)return stop();
  signal?.addEventListener('abort',stop,{once:true});
  Promise.resolve().then(()=>work(controller.signal)).then(v=>finish(resolve,v),e=>finish(reject,e));
 });
}
// Private opt-in orchestration. Each search implementation is injected by
// the operator; no vendor selection, credentials, CRM, or paid fallback here.
export async function runPrivatePilot({scoutInput,row,profile,rolePlan,seedBuyerPages,approvedEmailDomains,maxPeople=10,maxBuyerSearches=12,perSearchMs=2500,totalBuyerMs=18000},adapters={}){
 const {scanner,engine,generate,companyRead,companySearch,fetchPublic,isQualified,signal}=adapters;
 if(signal?.aborted)throw signal.reason;
 const candidate=scanner?.fitCandidate(row);
 const domain=String(scoutInput?.company?.domain??'').toLowerCase().replace(/^www\./,'');
 const abort=()=>{if(signal?.aborted)throw signal.reason??Object.assign(Error('Research canceled'),{name:'AbortError'});};
 if(!candidate||candidate.domain!==domain||String(scoutInput?.company?.name??'').normalize('NFKC').toLowerCase().trim()!==String(candidate.company??'').normalize('NFKC').toLowerCase().trim())
  return {fit:null,buyers:null,buyerSearches:0,buyerStatus:'official_identity_unverified',paidLookupRequests:0};
 const pages=new Map();
 const scout=await investigate(scoutInput,{discover:async(...a)=>{abort();return companySearch?.(...a)??[];},read:async(...a)=>{
  abort();const result=await companyRead?.(...a);abort();
  if(result){const url=result.url||a[0];pages.set(url,{...result,url,sourceRead:result.sourceRead!==false});}
  return result;
 }});
 abort();
 const fit=await assessWithLeadIntel({row,pages:[...pages.values()],scout},profile,{scanner,engine,generate,signal});
 abort();
 const base={fit,scout,buyers:null,buyerSearches:0,paidLookupRequests:0};
 // Existing qualification is an explicit dependency. Never auto-qualify a
 // candidate because evidence collection stopped or a number looks high.
 if(!fit.assessment||typeof isQualified!=='function'||await isQualified(fit,candidate)!==true)
  return {...base,buyerStatus:fit.assessment?'company_not_qualified':'company_fit_unresolved'};
 const captures=arr(seedBuyerPages).slice(0,30), failures=[], attempted=[];
 const option={company:scoutInput.company,rolePlan,approvedEmailDomains,maxPeople,asOf:scoutInput.asOf};
 const optionsNow=()=>runBuyerPass({...option,pages:captures});
 const plan=planBuyerSearch({...option,locale:scoutInput.locale});
 const cap=Math.max(0,Math.min(12,Number.isInteger(maxBuyerSearches)?maxBuyerSearches:12));
 const deadline=performance.now()+Math.max(50,Math.min(30000,totalBuyerMs||18000));
 async function search(q){
  if(typeof fetchPublic!=='function'||attempted.length>=cap)return;
  abort();const ms=Math.min(Math.max(20,Math.min(8000,perSearchMs||2500)),Math.ceil(deadline-performance.now()));
  if(ms<=0){if(!failures.some(f=>f.code==='budget_timeout'))failures.push({lane:q.lane,code:'budget_timeout'});return;}
  attempted.push(q.lane);
  try{
   const found=await within(s=>fetchPublic(q,{signal:s}),{ms,signal});
   captures.push(...arr(found).slice(0,5).map(x=>({...x})));
  }catch(e){abort();failures.push({lane:q.lane,code:e.name==='TimeoutError'?'timeout':'unavailable'});}
 }
 for(const q of plan)await search(q);
 const missing=optionsNow().people.filter(x=>!x.workEmail).map(x=>x.name);
 const tailored=planBuyerSearch({...option,rolePlan:[],locale:scoutInput.locale,names:missing}).filter(q=>q.lane==='public-contact');
 for(const q of tailored)await search(q);
 abort();
 const buyers=optionsNow();
 return {...base,buyers,buyerSearches:attempted.length,buyerStatus:failures.length?'partial':typeof fetchPublic==='function'?'public_pass_finished':'captured_sources_only',buyerFailures:failures};
}
