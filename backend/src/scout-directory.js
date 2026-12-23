import {directoryWords} from './scout-local-search.js';
import '../../customer/discovery-engine.js';
const D=globalThis.LeadIntelDiscovery;
// A mixed-employer page can point to an official directory. Project only
// published public routes. No headings, cards, query strings or other text.
const staffPath=/\/(?:ansatte|tilsette|medarbeidere|medarbeidarar|kontaktpersoner|kontaktpersonar|(?:vare|vaare)-ansatte)\/?$/i;
export const norwegianStaffUrl=url=>staffPath.test(new URL(url).pathname);

export function directoryRoutes(page,allowed){
 const routes=new Set();
 if(!Array.isArray(page.links))return [];
 for(const link of page.links.slice(0,100)){
  try{
   const url=new URL(typeof link==='string'?link:link.url,page.url);
   url.hash='';
   if(url.search||!allowed(url.href)||url.href===page.url||url.pathname.length>120)continue;
   if(!(staffPath.test(url.pathname)&&/^\/(?:[a-z0-9-]+\/){0,3}[a-z0-9-]+\/?$/i.test(url.pathname))&&!/^\/(?:[a-z0-9-]{1,30}\/){0,3}(?:kontakt(?:a-oss|-oss|-os|er)?|contact(?:-us)?|om-oss|about-us|medarbetare|team|staff|employees|management|ledning|inkop|innkjop|indkob|inkoop|hankinta|procurement|ledelse|ansatte|medarbejdere|mitarbeiter|ansprechpartner|ansprechpersonen|einkauf|beschaffung|purchasing|kontakt-neu|(?:team|kontakt|mitarbeiter|ansprechpartner)\.(?:php|html?)|medewerkers|henkilosto|yhteystiedot)\/?$/i.test(url.pathname)&&!(/^\/(?:[a-z0-9-]{1,30}\/){0,3}[a-z0-9.-]{1,40}\/?$/i.test(url.pathname)&&(D.localStaffPath(url.pathname,{last:true})||D.localContactPath(url.pathname,{last:true}))))continue;
   routes.add(url.href);
  }catch{continue;}
 }
 return [...routes].sort((a,b)=>Number(norwegianStaffUrl(b))-Number(norwegianStaffUrl(a))||Number(/\/(?:om-oss|about-us)\/?$/i.test(a))-Number(/\/(?:om-oss|about-us)\/?$/i.test(b))).slice(0,4);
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

// Give high-value Norwegian directories a little more of the existing
// total deadline before fallback. No extra attempts or change to documents.
export function directoryTimeout(url,market){
 // Allow a native path to complete a slow same-employer redirect.
 if(/^(germany|deutschland|de)$/i.test(market)&&/^\/(?:de\/)?kontakt(?:-neu)?\/?$/i.test(new URL(url).pathname))return 8000;
 if(/^(germany|deutschland|de)$/i.test(market)&&/^\/(?:de\/)?(?:(?:ansprechpartner|einkauf)\/?)?$/i.test(new URL(url).pathname))return 5500;
 return /^(norway|norge|no)$/i.test(market)&&
  (norwegianStaffUrl(url)||/^\/kontakt(?:-oss)?\/?$/i.test(new URL(url).pathname))?5000:3000;
}

export function readContactDirectory(page){
 if(!page.url)return false;
 const u=new URL(page.url);
 if(page.scoutFirstParty&&page.sourceRead&&/\/kontakt\.html?$/i.test(u.pathname))return true;
 return /\/(?:kontakt(?:a-oss|-oss|-os|-neu)?|contact|yhteystiedot)\/?$/i.test(u.pathname)||
  (page.scoutFirstParty&&page.sourceRead&&u.pathname==='/'&&/^\?page_id=[1-9]\d{0,8}$/.test(u.search)&&
   /^#{1,3} (?:kontakt oss|kontaktpersoner|kontaktpersonar)\s*$/im.test(page.markdown));
}
