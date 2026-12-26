import {secondaryProfiles} from './scout-secondary-index.js';
import '../../customer/discovery-engine.js';
import {readPublicProfilePeople} from './public-profile-people.js';
import {publicationIndex} from './scout-review-pass.js';
import {searchManagementIndex} from './website-management.js';
import {localRoles} from './scout-local-search.js';
const D=globalThis.LeadIntelDiscovery;
const clean=v=>String(v||'').normalize('NFKC').replace(/&amp;/g,'&').replace(/\s+/gu,' ').trim();
const fold=v=>clean(v).toLowerCase();
const same=(a,b)=>!!fold(a)&&fold(a)===fold(b);
const roles=c=>Array.isArray(c.buyerRoles)?c.buyerRoles:String(c.buyerRoles||'').split(/[;,]/);
const groups=[
 [/procure|purchas|einkauf|einkäuf|buyer/i,/^(?:einkaufsleiter(?:in)?|einkaufsleitung|einkäufer(?:in)?|head of procurement|purchasing manager|procurement manager|strategic buyer)$/i,'Einkaufsleiter'],
 [/project|projekt/i,/^(?:projektleit(?:er(?:in)?|ung)(?: (?:hochbau|stahlbau|anlagenbau|montage))?|project manager)$/i,'Projektleiter'],
 [/production|produktion|fertigung/i,/^(?:(?:produktions|fertigungs)leit(?:er(?:in)?|ung)|production manager)$/i,'Produktionsleiter'],
 [/workshop|werkstatt/i,/^(?:werkstattleit(?:er(?:in)?|ung)|workshop manager)$/i,'Werkstattleiter'],
 [/installation|montage/i,/^(?:montageleit(?:er(?:in)?|ung)|installation manager)$/i,'Montageleiter']
];
const negative=/(?:former|ehemalig|retired|ausgeschieden|stellvertret|assist(?:ant|enz)|praktik|trainee|junior|ex-|vacant|stellenangebot)/i;
export function roleFamily(c,title){
 if(!title||negative.test(title))return '';
 const parts=clean(title).split(/\s*\/\s*/);
 const requested=roles(c).filter(r=>r!=='Executive leadership');
 for(const [want,match,kind] of groups){
  if(requested.some(s=>want.test(s))&&parts.every(p=>match.test(p)))return kind;
 }
 return [...requested,...localRoles(c)].some(r=>same(title,r))?fold(title):'';
}
export function selectivePayload(c){
 const wanted=roles(c).map(clean).filter(r=>r&&r!=='Executive leadership');
 const translated=groups.filter(([match])=>wanted.some(r=>match.test(r))).map(g=>g[2]);
 const german=/^(?:Germany|DE|Deutschland)$/i.test(c.market);
 const titles=wanted.length?[...new Set([...(german?translated:localRoles(c)),...wanted,...localRoles(c)])].slice(0,10):[];
 return {q_organization_domains_list:[c.domain],person_titles:titles,include_similar_titles:true,page:1,per_page:10};
}
function fullName(name){
 return /^\p{Lu}[\p{L}’'-]+(?: \p{Lu}[\p{L}’'-]+){1,4}$/u.test(name)&&D.hasFullBuyerName(name);
}
// No social profile page fetching. Use public search records and require
// a current experience entry, a complete name, exact employer and target role.
export function currentProfiles(c,hits){
 const matches=[];
 for(const h of hits.slice(0,30)){
  const url=D.scoutProfileUrl(h?.url);
  if(!url)continue;
  const text=String(h.markdown||h.description||'').slice(0,12000);
  let name,title,employer;
  if(url.includes('xing.com/profile/')){
   const head=clean(h.title).replace(/\s*\|\s*XING$/i,'').split(/\s+[-–—]\s+/);
   if(head.length!==3)continue;
   [name,title,employer]=head;
   const employed='Angestellt, '+title+', '+employer;
   const lines=text.split(/\r?\n/).map(clean).filter(Boolean);
   if(!lines.some(l=>same(l,employed)))continue;
   const i=lines.findIndex(l=>/^(?:[*•-] )?Bis heute\b/i.test(l));
   if(i<0||!same(lines[i+1]?.replace(/^#+\s*/,''),title)||!same(lines[i+2],employer))continue;
   if(lines.some(l=>/^# [^#]/.test(l)&&!same(l.slice(2),name)))continue;
  }else{
   const person=readPublicProfilePeople([{...h,url,markdown:text}],c).people[0];
   if(person?.identityEvidence?.kind!=='public_profile')continue;
   name=clean(person.name);title=clean(person.title);employer=person.identityEvidence.employer;
  }
  if(!fullName(name)||!same(employer,c.company)||!roleFamily(c,title))continue;
  matches.push({name,title,url});
 }
 return matches;
}
export function screenDirectory(c,people){
 const out={named:[],masked:0};
 for(const p of people.slice(0,10)){
  if(!same(p.organization_name||p.organization?.name,c.company)||!roleFamily(c,p.title))continue;
  const name=clean(p.name||[p.first_name,p.last_name].filter(Boolean).join(' '));
  if(!fullName(name)||p.last_name_obfuscated&&!p.last_name){out.masked++;continue;}
  out.named.push({name,title:clean(p.title),url:D.scoutProfileUrl(p.linkedin_url)});
 }
 return out;
}
export function reviewedProfiles(c,profiles,directory){
 const map=new Map(),conflicts=new Set();
 for(const p of [...profiles,...directory.named]){
  const key=fold(p.name);
  const other=map.get(key);
  if(other&&(roleFamily(c,p.title)!==roleFamily(c,other.title)||
    other.url&&p.url&&other.url.includes('linkedin.com/')===p.url.includes('linkedin.com/')&&new URL(other.url).pathname!==new URL(p.url).pathname))conflicts.add(key);
  if(!map.has(key))map.set(key,p);
 }
 return [...map].filter(([key])=>!conflicts.has(key)&&!(c.people||[]).some(t=>same(t.publicName||t.name,key))).map(([key,p])=>{
  const indexed=profiles.some(t=>same(t.name,key)),apollo=directory.named.some(t=>same(t.name,key));
  return {...p,source:indexed&&apollo?'both':indexed?'profile':'apollo'};
 }).slice(0,10);
}
export async function scoutIntelligence(c,{task,signal,workspaceId,guard,interrupt,secondary,freeSource,lookup=searchManagementIndex,fallback,apollo,observed=[],record,rows=[]}){
 const profiles=currentProfiles(c,rows);
 const checks={};let successful=0,failed=0,secondaryReads=0;
 const company=clean(c.company).replace(/"/g,'');
 const sites=/^(?:Germany|DE|Deutschland)$/i.test(c.market)?['xing.com/profile','linkedin.com/in']:['linkedin.com/in'];
 const payload=selectivePayload(c);
 if(!company||!c.crmId||!payload.person_titles.length||D.canonicalDomain(c.website||'https://'+c.domain)!==c.domain)return;
 for(const site of sites){
  const q='site:'+site+' "'+company+'" ('+payload.person_titles.slice(0,5).join(' OR ')+')';
  try{
   const result=await task('search','Free public index | Professional | '+q,async()=>{
    await guard();
    try{
     const hits=await publicationIndex(workspaceId,q,AbortSignal.any([signal,AbortSignal.timeout(2400)]),lookup);
     const found=currentProfiles(c,hits);
     if(found.length||(!secondary&&!freeSource))return {profiles:found};
    }catch(error){
     if((!secondary&&!freeSource)||interrupt(error)||signal.aborted||error.code==='UNCERTAIN_DISPATCH')throw error;
    }
    await guard();
    const indexed=await secondaryProfiles(secondary,workspaceId,c,q,AbortSignal.any([signal,AbortSignal.timeout(1800)]),freeSource);
    await guard();
    return {profiles:currentProfiles(c,indexed),secondary:true};
   });
   if(result.secondary)secondaryReads++;
   successful++;profiles.push(...result.profiles);
  }catch(error){
   if(interrupt(error)||signal.aborted||error.code==='UNCERTAIN_DISPATCH')throw error;
   // The free index failed in every saved run of this step (6 of 6, 23 to 26 Dec 2026: refused or over its 2.4 s).
   // The buyer search's own profile search then answers the same question, quoted the way it reads titles. It
   // returns nothing when the workspace has LinkedIn searching switched off.
   // A paused index (refused or challenged) stops further free requests, also the LinkedIn one after XING; the
   // buyer search is another source and is still asked, once.
   let answered=false;
   const paused=error.code==='SCOUT_INDEX_PAUSED';
   if(fallback&&(site==='linkedin.com/in'||paused)){
    try{
     const found=await fallback('site:linkedin.com/in/ "'+company+'" ('+payload.person_titles.slice(0,5).map(title=>'"'+clean(title).replace(/"/g,'')+'"').join(' OR ')+')');
     profiles.push(...currentProfiles(c,Array.isArray(found)?found:found?.rows||[]));successful++;answered=true;
    }catch(again){if(interrupt(again)||signal.aborted||again.code==='UNCERTAIN_DISPATCH')throw again;}
   }
   if(!answered)failed++;
   if(paused)break;
  }
 }
 checks.profiles=profiles.length?'routes':failed?'unavailable':successful?'empty':'unavailable';
 const key='Apollo people search · Scout missing roles · '+c.domain;
 const directory=await task('search',key,async()=>{
  await guard();
  try{
   const result=await apollo(payload);await guard();
   return {...screenDirectory(c,result.people||[]),status:'succeeded'};
  }catch(error){
   if(interrupt(error)||signal.aborted||error.code==='UNCERTAIN_DISPATCH')throw error;
   return {status:error.executed===false?'skipped':'failed',named:[],masked:0};
  }
 },{phase:'identities'});
 if(!observed.includes(key)){
  record({provider:'apollo',operation:'identity',status:directory.status,results:directory.named.length+directory.masked});
  observed.push(key);
 }
 checks.apollo=directory.status==='succeeded'?directory.named.length||directory.masked?'routes':'empty':directory.status==='skipped'?'disabled':'unavailable';
 return {secondaryReads,checks,profiles:reviewedProfiles(c,profiles,directory),masked:directory.masked};
}

// A second site scan replaces publication results but must keep this job's
// completed identity checks. Never inherit a prior job's review by default.
export function retainIntelligence(review,previous,completed){
 if(!completed||!previous?.checks?.apollo||!['company','domain','market'].every(k=>review[k]&&review[k]===previous[k]))return review;
 return {...review,checks:{...review.checks,profiles:previous.checks.profiles,apollo:previous.checks.apollo},
  profiles:previous.profiles||[],masked:previous.masked||0};
}
