import {searchManagementIndex} from './website-management.js';
import {fetchDirectPublicPage} from './service-integrations.js';
import {scoutPublisher} from './scout-primary.js';
import {extractReview,researchExternal} from './scout-external.js';

// Job-owned receipts deliberately have no rows. The general-purpose identity,
// dossier and channel readers must never consume this evidence as first-party.
export async function scoutReviewPass(candidate,{task,signal,interrupt,evidence=[],publications=[],publicIndex=searchManagementIndex,fetchPage=fetchDirectPublicPage}){
 const deadline=AbortSignal.any([signal,AbortSignal.timeout(6000)]);
 const links=evidence.flatMap(row=>row.scoutFirstParty&&row.sourceRead?(row.links||[]):[row.url])
  .map(link=>typeof link==='string'?link:link?.url).filter(url=>url&&/exhibitor|conference|utstallare|utstiller|udstiller|messe|association|medlem|speaker|supplier|leverand|faktur|tender|anbud|pressrelease|interview|projekt|prosjekt|project|annual.report|karriere|career|fallstudie|case-study/i.test(url));
 return researchExternal(candidate,{interrupt,links:[...publications,...links],
  index:async query=>(await task('search','Free public index | Scout review | '+query,async()=>{
   deadline.throwIfAborted();
   const hits=await publicIndex(query,deadline,fetchDirectPublicPage);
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
}
