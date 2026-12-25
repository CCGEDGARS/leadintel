import '../../customer/discovery-engine.js';
const D=globalThis.LeadIntelDiscovery;
const FULL_PAGE=25;

// Every actual attempt has a durable task receipt. Applied receipt IDs are
// checkpointed with the candidate so a resumed slice cannot double-count it.
export async function discoverApolloBuyerIdentities({candidate,profile,task,search,guard,record,observed,savedDirectory}){
  const query=async payload=>{
    for(let attempt=1;attempt<=2;attempt++){
      const key=`Apollo people search · ${candidate.domain} · ${payload.companyNameFallback?'company name':payload.purchasingOnly?'purchasing':'domain'} · attempt ${attempt}`;
      let result;try{result=await task('search',key,async()=>{
        await guard();
        try{
          const response=await search(payload);await guard();
          return {status:'succeeded',executed:true,people:(response.people||[]).slice(0,25),reason:'Identity-only discovery · 0 API credits; contact reveal is separate'};
        }catch(cause){
          await guard();
          if(['TIME_BUDGET','RUN_WINDOW','CREDIT_LIMIT','LEASE_EXPIRED','CANCELED','CONTEXT_CHANGED'].includes(cause.code))throw cause;
          const code=/^SERVICE_APOLLO_[A-Z_]+$/.test(cause.code||'')?cause.code:'SERVICE_APOLLO_UNAVAILABLE';
          const skipped=cause.executed===false;
          return {status:skipped?'skipped':'failed',executed:!skipped,people:[],code,reason:skipped?code==='SERVICE_APOLLO_DISCOVERY_DISABLED'?'Apollo people discovery is disabled':'Connect your Apollo key in Settings for free people discovery':'Apollo free people discovery was unavailable',httpStatus:cause.httpStatus||null};
        }
      },{phase:'identities'});}catch(cause){if(cause.code!=='TASK_LIMIT')throw cause;result={status:'skipped',executed:false,people:[],code:'SERVICE_APOLLO_TASK_LIMIT',reason:'Apollo discovery skipped: bounded task allowance reached'};}
      if(!observed.includes(key)){
        record({provider:'apollo',operation:'identity',status:result.status,results:result.people.length,reason:result.reason,httpStatus:result.httpStatus,code:result.code});
        observed.push(key);
      }
      if(result.status!=='failed'||attempt===2||['SERVICE_APOLLO_AUTH_FAILED','SERVICE_APOLLO_RATE_LIMIT'].includes(result.code))return result;
    }
  };
  const first=savedDirectory?{status:'succeeded',people:savedDirectory.people}:await query(D.buildApolloPeopleSearchPayload(candidate,profile));
  if(savedDirectory&&!observed.includes('fast-directory')){
    record({provider:'apollo',operation:'identity',status:'skipped',results:first.people.length,reason:'Reused the saved Apollo Free company search from Step 2'});
    observed.push('fast-directory');
  }
  const fallback=first.status==='succeeded'&&first.people.length<2?await query(D.buildApolloPeopleSearchPayload(candidate,profile,{companyNameFallback:true})):null;
  // A full first page is a small part of a larger company: at a German contractor with 372 people in the directory it
  // held personnel staff and branch heads and none of the 20 purchasers (24 Dec 2026). When the profile wants purchasing
  // and the page names nobody there, the purchasers are asked for by title: one more free search.
  const purchasing=first.status==='succeeded'&&first.people.length>=FULL_PAGE&&!first.people.some(D.namesPurchasing)&&D.buyerSelectionRoles(profile).some(role=>/procure|purchas|sourcing/i.test(role))
    ?await query(D.buildApolloPeopleSearchPayload(candidate,profile,{purchasing:true})):null;
  const seen=new Set(),byDomain=[...(purchasing?.people||[]),...(first.people||[])].map(person=>({...person,searchedByDomain:true})),people=[...byDomain,...(fallback?.people||[])].filter(person=>!person.id||!seen.has(person.id)&&seen.add(person.id));
  const trace=D.traceIdentityBuyers({people},candidate,{...profile,collectAllCompanyContacts:true});
  return {people:trace.people,diagnostics:trace.diagnostics,status:first.status==='succeeded'?'complete':first.status==='skipped'?'not_configured':'failed',results:people.length};
}
