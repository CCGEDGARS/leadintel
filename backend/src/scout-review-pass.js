import {associationIndex,memberLinks,alternativeIndex,independentLinks} from './scout-associations.js';
import {searchManagementIndex} from './website-management.js';
import {fetchDirectPublicPage} from './service-integrations.js';
import {scoutPublisher} from './scout-primary.js';
import {extractReview,researchExternal} from './scout-external.js';

// A public index returning a challenge is unavailable. Suppress further
// attempts briefly on this worker, without caching search results or names.
const paused=new Map();
export async function publicationIndex(scope,query,signal,lookup,now=Date.now()){
 const unavailable=()=>Object.assign(Error('Public index temporarily unavailable'),{code:'SCOUT_INDEX_PAUSED'});
 if(scope&&paused.get(scope)>now)throw unavailable();
 try{return await lookup(query,signal,fetchDirectPublicPage);}
 catch(error){
  if(!scope||signal.aborted||!(error.status===429||error.status===403||error.message==='Public web index unavailable. Company sources were checked.'))throw error;
  if(paused.size>=128)paused.delete(paused.keys().next().value);
  paused.set(scope,now+120000);
  throw unavailable();
 }
}

// Job-owned receipts deliberately have no rows. The general-purpose identity,
// dossier and channel readers must never consume this evidence as first-party.
export async function scoutReviewPass(candidate,{task,signal,interrupt,workspaceId,offers,evidence=[],publications=[],publicIndex=searchManagementIndex,fetchPage=fetchDirectPublicPage}){
 const deadline=AbortSignal.any([signal,AbortSignal.timeout(6000)]);
 const links=evidence.flatMap(row=>row.scoutFirstParty&&row.sourceRead?(row.links||[]):[row.url])
  .map(link=>typeof link==='string'?link:link?.url).filter(url=>url&&/exhibitor|conference|utstallare|utstiller|udstiller|messe|association|medlem|speaker|supplier|leverand|faktur|tender|anbud|pressrelease|interview|projekt|prosjekt|project|annual.report|karriere|career|fallstudie|case-study/i.test(url));
 const directory=associationIndex(candidate.market,offers);
 const members=[];
 let directoryFailed=false;
 if(directory){
  const sources=[[directory,memberLinks],[alternativeIndex(candidate.market,offers),independentLinks]];
  const results=await Promise.allSettled(sources.map(([url,lookup])=>
   task('search','Free public index | Association | '+url,async()=>{
    const signal=AbortSignal.any([deadline,AbortSignal.timeout(2000)]);
    return {members:await lookup(url,candidate,fetchPage,signal)};
   })
  ));
  for(const result of results){
   if(result.status==='fulfilled')members.push(...result.value.members);
   else if(interrupt(result.reason))throw result.reason;
   else directoryFailed=true;
  }
 }
 const report=await researchExternal(candidate,{interrupt,links:[...publications,...links,...members],
  index:async query=>(await task('search','Free public index | Scout review | '+query,async()=>{
   deadline.throwIfAborted();
   const hits=await publicationIndex(workspaceId,query,deadline,publicIndex);
   return {links:hits.slice(0,8).map(hit=>hit.url).filter(u=>typeof u==='string'&&scoutPublisher(u)&&u.length<=350&&!/[?#]/.test(u))};
  })).links,
  page:async(url,now)=>(await task('search','Free public index | Scout publication | '+url,async()=>{
   deadline.throwIfAborted();
   const same=u=>scoutPublisher(u)&&new URL(u).origin===new URL(url).origin&&!/[?#]/.test(u);
   const {data}=await fetchPage(url,{signal:deadline,contactDocument:true,allowRedirect:same});
   const final=data?.metadata?.sourceURL;
   return {items:final&&same(final)?extractReview(candidate,final,data.markdown,now):[]};
  })).items
 });
 if(directoryFailed)report.failed++;
 return report;
}
