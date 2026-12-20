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
