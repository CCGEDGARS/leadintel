import {certificationStatement,visibleLinkText} from '../../scripts/scout-shadow/scout-v011/certification.mjs';
import {clean,fold,has,splitText,caution,rejects} from '../../scripts/scout-shadow/scout-v011/evidence-text.mjs';

const host=u=>u.hostname.replace(/^www\./u,'');
function officialUrl(value){
 try{
  const u=new URL(value);
  return u.protocol==='https:'&&!u.username&&!u.password&&!u.port?u:null;
 }catch{return null;}
}

// Only a real page read on the requested publisher can supply the title.
// A search excerpt or provider description alone cannot supply it.
export function scoutPublicationTitle(page,requested,actual){
 const seed=officialUrl(requested),read=officialUrl(actual);
 if(!seed||!read||host(seed)!==host(read)||!read.hostname.endsWith('.no')||
  ![page.markdown,page.text].some(x=>typeof x==='string'&&x.trim().length>=40))return {};
 const title=page.metadata?.title??page.title;
 return typeof title==='string'&&title.trim()&&title.length<=200?{scoutPublicationTitle:title}:{};
}

export function scoutPublisherClaims(criteria,candidate,pages=[]){
 if(!criteria.markets?.includes('Norway')||!candidate?.company)return [];
 const site=officialUrl(candidate.website);
 if(!site?.hostname.endsWith('.no'))return [];
 const parts=new Set();
 for(const profile of criteria.profiles??[]){
  const brief=String(profile.description??'').slice(0,6000);
  for(const match of brief.matchAll(/\bEN\s*[-‐‑–−]?\s*1090\s*[-‐‑–−]\s*([123])(?![0-9]|[-‐‑–−]\s*[0-9])\b/giu))parts.add(match[1]);
 }
 // An ambiguous brief does not turn the reader into a standard selector.
 if(parts.size!==1)return [];
 const standard='EN 1090-'+parts.values().next().value,field={terms:['sertifisert',standard]};
 for(const page of pages.slice(-6).reverse()){
  const url=officialUrl(page.url);
  if(!url||host(url)!==host(site)||page.receipt?.operation!=='page_read'||!page.scoutPublicationTitle||typeof page.text!=='string')continue;
  const proof=certificationStatement({title:page.scoutPublicationTitle,text:page.text},url,field,candidate.company,{fold,has,splitText,caution,rejects});
  if(!proof?.sourceMarkup||proof.sourceMarkup.length>620||!page.text.split(/\r?\n/u).includes(proof.sourceMarkup)||
     !clean(visibleLinkText(proof.sourceMarkup)).includes(clean(proof.quote)))continue;
  return [{kind:'publisher_self_claim',standard,url:page.url,visibleQuote:proof.quote,sourceMarkup:proof.sourceMarkup}];
 }
 return [];
}

// Reading notes are attached after LeadIntel has validated the original
// evidence. They never enter identity, country, fit, score or Buyer checks.
export function scoutReadingTranslations(result,review,pages){
 const notes=[];
 if(!Array.isArray(review?.readingTranslations)||review.decision!=='pass')return notes;
 for(const note of review.readingTranslations.slice(0,6)){
  if(typeof note?.translation!=='string'||!note.translation.trim()||note.translation.length>700||
     !/^[a-z]{2,3}$/u.test(note.sourceLanguage)||note.sourceLanguage==='en'||note.language!=='en')continue;
  const match=result.matches?.find(m=>m.url===note.url&&m.quote===note.quote);
  if(!match||!pages.some(p=>p.url===match.url&&p.receipt?.operation==='page_read'&&
     typeof p.text==='string'&&clean(p.text).includes(clean(match.quote))))continue;
  if(notes.some(v=>v.url===match.url&&v.quote===match.quote))continue;
  notes.push({url:match.url,quote:match.quote,sourceLanguage:note.sourceLanguage,language:'en',
   text:note.translation.trim(),basis:'display_only'});
 }
 return notes;
}

// An isolated quotation can say "our own factory" while the adjacent text
// assigns manufacturing to an external partner. This is a hold for a required
// fact, never a new score. Selling to partners and in-house work alongside
// purchased parts are not evidence of outsourced production.
const ownWork=/(?:\bown (?:production|fabrication|manufacturing|factory|workshop)|\bin[- ]house (?:manufactur\w*|fabricat\w*|production)|\beigene[rmns]? (?:fertigung|produktion)|\begen (?:produktion|produksjon|tillverkning|fabrikation)|\beigen productie|\boma tuotanto)/iu;
const outsourced=[
 /\b(?:all|entire) (?:our )?(?:production|manufacturing|fabrication) (?:is )?(?:outsourced|(?:done|performed|handled) by (?:an? |our )?(?:external |third[- ]party )?(?:supplier|partner|contractor))/giu,
 /\bwe outsource (?:all|the entire) (?:our )?(?:production|manufacturing|fabrication)/giu,
 /\b(?:produktion|fertigung) (?:erfolgt |erfolgen )?(?:durch|bei|mit) (?:eine[nm] |unsere[nm] )?(?:externe[nm] )?(?:partner|subunternehmer)/giu,
 /\b(?:hela |all )?(?:tillverkningen|produktionen|produksjonen) (?:sker|utförs|utføres|foregår) (?:helt |utelukkende |endast )?(?:av|hos|ved) (?:en |et |vår |våra |våre )?(?:extern\w* |ekstern\w* )?(?:partner|underleveran\w*)/giu,
 /\b(?:de )?(?:volledige |gehele )?productie (?:is|wordt) (?:volledig )?uitbesteed/giu,
 /\b(?:koko )?tuotanto (?:on )?ulkoistettu/giu
];
export function scoutProductionConflict(criteria,result,pages){
 const matches=result.matches?.filter(x=>x.kind==='profile')||[];
 if(!matches.length)return false;
 const relevant=matches.map(m=>ownWork.test(criteria.profiles?.find(x=>x.id===m.profileId)?.description||''));
 if(criteria.profileMode!=='all'&&!relevant.every(Boolean))return false;
 return matches.some((m,index)=>{
  if(!relevant[index]||!m.quote)return false;
  const page=pages.find(p=>p?.url===m.url&&p.receipt?.operation==='page_read');
  if(!page)return false;
  const body=clean(page.text),quote=clean(m.quote),at=body.indexOf(quote);
  if(at<0)return false;
  const context=body.slice(Math.max(0,at-240),at+quote.length+240);
  return outsourced.some(rule=>[...context.matchAll(rule)].some(hit=>
   !/\b(?:not|kein[e]?|keine[rnms]?|inte|ikke|niet|ei) $/iu.test(context.slice(0,hit.index))));
 });
}
