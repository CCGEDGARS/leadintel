import {visibleLinkText} from './certification.mjs';
const arr=v=>Array.isArray(v)?v:[];
const clean=v=>String(v??'').replace(/\s+/gu,' ').trim();
const fold=v=>clean(v).normalize('NFKC').toLowerCase();
function official(raw,domain){
 try {const u=new URL(raw);return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&u.hostname.toLowerCase().replace(/^www\./,'')===domain?u.href:null;}catch{return null;}
}
// This adapter only changes the input evidence. The LeadIntel engine remains
// responsible for criteria, scoring, stale assessments, quote validation and UI.
export function prepareFitCandidate({row,pages,scout}={},scanner){
 if(!row||typeof scanner?.fitCandidate!=='function')return {candidate:null,receipts:[]};
 const base=scanner.fitCandidate(row);
 if(!base)return {candidate:null,receipts:[]};
 const receipts=[], sources=new Map();
 for(const p of arr(pages).slice(0,30)){
  const url=official(p?.url,base.domain);
  if(!url||p.sourceRead!==true||p.blocked||[401,403,429].includes(p.status)||typeof p.text!=='string') continue;
  const text=p.text.slice(0,20000);
  if(text.length<40||/^(?:verify (?:that )?you are human|access denied|just a moment)/iu.test(clean(text)))continue;
  if(!sources.has(url))sources.set(url,{text,title:clean(p.title||base.company).slice(0,180)});
 }
 const accepted=new Map(), seen=new Set();
 const consider=(key,item)=>{
  const url=official(item?.url??item?.source?.url,base.domain), quote=clean(item?.quote);
  const p=sources.get(url);
  if(!p||quote.length<20||quote.length>400||!key||!/^[a-z0-9_-]{1,60}$/i.test(key)||receipts.length>=30)return;
  const normalized=clean(p.text);
  const markup=clean(item?.sourceMarkup);
  const mapped=item?.basis==='first_party_certification_statement'&&markup.length<=900&&
    normalized.includes(markup)&&fold(visibleLinkText(markup)).includes(fold(quote));
  const anchor=mapped?markup:quote,index=normalized.indexOf(anchor);
  if(index<0||seen.has(key+'\n'+url+'\n'+quote))return;
  seen.add(key+'\n'+url+'\n'+quote);
  const existing=accepted.get(url);
  if(!existing&&accepted.size>=4)return;
  // Retain qualifiers and post-quote context. Do not isolate a positive headline.
  const part=normalized.length<=2600?normalized:
    normalized.slice(Math.max(0,index-500),Math.min(normalized.length,index+anchor.length+1150));
  const parts=existing?.parts??[];
  if(!parts.includes(part)&&parts.join('\n').length+part.length<3900)parts.push(part);
  if(!parts.some(x=>x.includes(anchor)))return;
  accepted.set(url,{parts,title:p.title});
  receipts.push({key,url,quote,...(mapped?{sourceMarkup:markup}:{})});
 };
 for(const [key,items] of Object.entries(scout?.fields??{}).slice(0,20))for(const item of arr(items).slice(0,6))consider(key,item);
 for(const item of arr(scout?.criteria).slice(0,20))consider(item?.key,item);
 if(!receipts.length)return {candidate:base,receipts};
 const byURL=new Map(arr(base.evidence).map(e=>[e.url,e]));
 for(const [url,{parts,title}] of accepted){
  const existing=byURL.get(url);
  byURL.set(url,{...existing,url,title,text:[...parts,...(existing?.text&&!parts.some(s=>s.includes(clean(existing.text)))?[existing.text]:[])].join('\n').slice(0,4000),sourceRead:true,evidenceKind:'source_excerpt'});
 }
 return {candidate:{...base,evidence:[...byURL.values()]},receipts};
}
export async function assessWithLeadIntel(input,profile,{scanner,engine,generate,signal}={}){
 const {candidate,receipts}=prepareFitCandidate(input,scanner);
 if(!candidate)return {assessment:null,receipts,issue:'official_identity_unverified'};
 if(!clean(profile?.priorityOffers)||!clean(profile?.idealCustomer))return {assessment:null,receipts,issue:'project_profile_missing'};
 if(typeof generate!=='function')return {assessment:null,receipts,issue:'approved_scorer_not_configured'};
 let issue=null;
 const [result]=await engine.researchBuyerFit([candidate],profile,generate,{signal,retryAttempts:0,onFailure:e=>{issue=e.message;}});
 return {assessment:result?.buyerFit??null,receipts,issue:result?.buyerFitIssue??issue,
  assessmentKey:{key:engine.fitProjectKey(profile),evidenceKey:engine.fitEvidenceKey(candidate)},
  projectChecks:engine.projectFactChecks(candidate,profile)};
}
