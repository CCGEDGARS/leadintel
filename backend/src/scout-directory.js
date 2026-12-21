import {directoryWords} from './scout-local-search.js';
// A mixed-employer page can point to an official directory. Project only
// published public routes. No headings, cards, query strings or other text.
export function directoryRoutes(page,allowed){
 const routes=new Set();
 if(!Array.isArray(page.links))return [];
 for(const link of page.links.slice(0,100)){
  try{
   const url=new URL(typeof link==='string'?link:link.url,page.url);
   url.hash='';
   if(url.search||!allowed(url.href)||url.href===page.url||url.pathname.length>120)continue;
   if(!/^\/(?:[a-z0-9-]{1,30}\/){0,3}(?:kontakt(?:a-oss|-oss|-os|er)?|contact(?:-us)?|om-oss|about-us|medarbetare|team|staff|employees|management|ledning|inkop|procurement|ledelse|ansatte|medarbejdere|mitarbeiter|ansprechpartner|medewerkers|henkilosto|yhteystiedot)\/?$/i.test(url.pathname))continue;
   routes.add(url.href);
  }catch{continue;}
 }
 return [...routes].sort((a,b)=>Number(/\/(?:om-oss|about-us)\/?$/i.test(a))-Number(/\/(?:om-oss|about-us)\/?$/i.test(b))).slice(0,4);
}
export const navigationLabel=value=>/^(?:solcells parkering|innehåll|kontaktuppgifter|kontakta oss|våra tjänster|om oss|våra projekt|site map|our services|privacy policy|contact us|table of contents)$/iu.test(value);

// Never let a navigation-only projection become evidence in a dossier or pool.
export function officialNavigation(page){
 if(!page.navigationOnly)return page;
 return {url:page.url,metadata:{sourceURL:page.url},sourceRead:true,links:page.links,
  markdown:page.links.join('\n'),navigationOnly:true};
}

export function recoveryQuery(candidate){
 return 'site:'+candidate.domain+' '+directoryWords(candidate);
}

export function mayRecover(input,pages,count){
 return input.fullResearch===true&&input.meteredPublicResearchApproved===true&&!input.freeDiscovery&&
  !input.recheck&&!input.refresh&&!input.paidResearch&&!input.sourceShortlistId&&!input.shortlistOnly&&
  input.scope!=='selected_buyers'&&count<3&&!pages.some(p=>p.scoutHold==='publisher_refused');
}
