import {clean,fold,has,splitText,caution,rejects} from './evidence-text.mjs';
import {localeTag,localQuery,localeVeto,localeSelfStatement,localFabricationStatement} from './locale.mjs';
import {norwegianProduction} from './norwegian.mjs';
import {certificationStatement,visibleLinkText} from './certification.mjs';
import { recordEvidence } from './structured.mjs';
async function hashDocument(text){
 const crypto=globalThis.crypto??(await import('node:crypto')).webcrypto;
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
}
const day=86_400_000;
function urlOf(raw){
 try{
  const u=new URL(String(raw));
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port) return null;
  u.hash='';return u;
 }catch{return null;}
}
function hostOf(u){return u?.hostname.toLowerCase().replace(/^www\./,'');}
function isoDate(v){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return NaN;
 const t=Date.parse(v+'T00:00:00Z');
 return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===v?t:NaN;
}
const count=(v,def,min,max)=>Math.max(min,Math.min(max,Number.isFinite(v)?Math.floor(v):def));
const arr=v=>Array.isArray(v)?v:[];
// Use only operator-approved first-party capability headings on exact paths.
// Any heading, even at a deeper level, closes the block. Never infer ownership
// for third-party tables or an unapproved path just from nearby words.
function sectionMatch(page,url,field,company,authority){
 const {text}=page;
 if(!authority.publisher.startsWith('official:'))return null;
 const scopes=arr(field.officialSections).filter(x=>x.path===url.pathname);
 if(!scopes.length||url.search)return null;
 const lines=String(text).slice(0,100000).split(/\r?\n/);
 const heads=lines.flatMap((line,index)=>{
  const m=line.match(/^\s{0,3}#{1,6}\s+(.+?)\s*$/);
  return m?[{index,title:clean(m[1].replace(/\s+#+$/,''))}]:[];
 });
 for(const [j,h] of heads.entries()){
  const eligible=scopes.filter(x=>fold(x.title)===fold(h.title));
  if(eligible.length!==1||heads.filter(x=>fold(x.title)===fold(h.title)).length!==1)continue;
  const paragraph=eligible[0].mode==='first_person_paragraph';
  const contextualIdentity=splitText(lines.slice(0,h.index).join('\n')).some(x=>has(x,company)&&!caution(x));
  const titleIdentity=paragraph&&typeof page.title==='string'&&page.title.length<=200&&has(page.title,company)&&!caution(page.title);
  if(!contextualIdentity&&!titleIdentity)continue;
  if(paragraph){
   if(/testimonial|kundeudtal|kundecase|vores kunder|case study|kundehistor/i.test(h.title))continue;
   for(const raw of lines.slice(h.index+1,heads[j+1]?.index??lines.length)){
    if(!/^\s*\p{Lu}/u.test(raw)||/["“”«»„]/u.test(raw))continue;
    for(const quote of splitText(raw)){
     if(quote.length<20||quote.length>220||caution(quote)||rejects(quote,field))continue;
     if(!/^(?:vi|vores|we|our)\b|^derefter (?:\p{L}+ ){1,6}vi\b/iu.test(quote))continue;
     if(field.terms.every(t=>has(quote,t)))return {quote,section:h.title};
    }
   }
   continue;
  }
  for(const raw of lines.slice(h.index+1,heads[j+1]?.index??lines.length)){
   // Restrict context-only proof to a short first-party capability bullet.
   const bullet=raw.match(/^\s*[-*+]\s+(.+)$/);
   const quote=clean(bullet?.[1]);
   if(!quote||quote.length>180||caution(quote)||rejects(quote,field)||
      /\b(?:customers?|clients?|suppliers?|partners?|competitors?|provided by|third.part(?:y|ies)|case study)\b/i.test(quote))continue;
   if(field.terms.every(t=>has(quote,t)))return {quote,section:h.title};
  }
 }
 return null;
}
// Follow real first-party navigation links, not guessed URLs or project/customer links.
function officialNavigation(page,url,preferred){
 if(page.blocked||[401,403,429].includes(page.status)||url.protocol!=='https:'||
    (page.text.length<2000&&/captcha|verify (?:that )?you are human|access denied|just a moment/i.test(page.text)))return [];
 const labels=/^(?:about(?: us)?|company profile|company|our services|services|capabilities|om os|om virksomheden|firmaet|firmaprofil|profil|virksomheden(?: og historie)?|vi tilbyder|ydelser|kompetencer|produktion)$/u;
 const found=new Map();
 for(const [,label,href] of page.text.slice(0,100000).matchAll(/\[([^\[\]\r\n]{1,60})\]\(([^()\s]{1,300})\)/gu)){
  const priority=preferred.has(fold(label))?0:1;
  if((priority&& !labels.test(fold(label)))||href.startsWith('#'))continue;
  try{
   const next=new URL(href,url);
   if(next.origin!==url.origin||next.search||next.username||next.password||
      !/^\/(?:[\p{L}\p{N}_%-]+\/)*[\p{L}\p{N}_%-]+\/?$/u.test(next.pathname))continue;
   next.hash='';
   found.set(next.href,Math.min(found.get(next.href)??1,priority));
  }catch{}
 }
 return [...found];
}
function publisherFor(u, input){
 const host=hostOf(u), root=fold(input.company.domain).replace(/^www\./,'');
 if(host===root)return {publisher:'official:'+root};
 return arr(input.trustedSources).find(s=>fold(s.host)===host&&clean(s.publisher)&&clean(s.establishesCompanyBy));
}
export function acceptsSource(raw,input){
 const url=urlOf(raw);
 return !!url&&!!publisherFor(url,input);
}
function isRecent(page,field,today){
 if(!field.freshnessDays)return true;
 const date=isoDate(page.publishedAt);
 return Number.isFinite(date)&&date<=today&&(today-date)<=day*field.freshnessDays;
}
function limited(fn,ms){
 return new Promise((resolve,reject)=>{
  const controller=new AbortController();
  const timer=setTimeout(()=>{controller.abort();reject(Object.assign(new Error('deadline reached'),{code:'timeout'}));},ms);
  Promise.resolve().then(()=>fn(controller.signal)).then(resolve,reject).finally(()=>clearTimeout(timer));
 });
}
export async function investigate(input,{discover,read,translate,reviewLanguage}){
 const language=localeTag(input.locale), targetLanguage=localeTag(input.translateTo);
 const languageReview=[]; let languageCalls=0;
 const languageBudget=count(input.maxLanguageCalls,4,0,8);
 const today=isoDate(input.asOf??new Date().toISOString().slice(0,10));
 if(!clean(input.company?.name)||!clean(input.company?.domain)||!Number.isFinite(today))throw Error('Valid company and as-of date required');
 const fields=arr(input.fields);
 if(!fields.length||fields.length>20||new Set(fields.map(f=>f.id)).size!==fields.length||
  fields.some(f=>!f.id||(f.structured?(!['money','date','identifier'].includes(f.structured.type)||
   !arr(f.structured.labels).length||f.structured.labels.some(x=>!clean(x))||
   (f.structured.type==='money'&&!['EUR','USD','GBP'].includes(f.structured.currency))):(!arr(f.terms).length||f.terms.some(t=>!clean(t))))||
   (f.rejectTerms!=null&&(f.structured||!Array.isArray(f.rejectTerms)||f.rejectTerms.length>20||f.rejectTerms.some(t=>typeof t!=='string'||!clean(t)||t.length>120)))||
   (f.freshnessDays!=null&&(!Number.isInteger(f.freshnessDays)||f.freshnessDays<1))))throw Error('Evidence fields must be unique and have terms and valid dates');
 const hits=new Map(fields.map(f=>[f.id,[]])), visited=new Set(), failures=[];
 const needed=f=>count(f.publishers,1,1,5);
 const values=f=>new Set(hits.get(f.id).map(x=>[x.value,x.unit,x.asOf].join('|')));
 const conflict=f=>!!f.structured&&values(f).size>1;
 const coverage=f=>new Set(hits.get(f.id).map(x=>x.publisher)).size;
 const gaps=()=>fields.filter(f=>conflict(f)||coverage(f)<needed(f)).map(f=>f.id);
 const deadline=performance.now()+count(input.timeoutMs,12000,10,120000);
 const maxReads=count(input.maxReads,8,1,30), maxSearches=count(input.maxSearches,4,0,24);
 const metrics={searches:0,reads:0,elapsedMs:0,firecrawlCalls:0,fallbackReads:0};
 const start=performance.now();
 const navigation=new Map();
 const maxNavigation=count(input.maxNavigationReads,2,0,2);
 let navigationReads=0;
 async function run(operation, fn){
  try{
   const remaining=Math.ceil(deadline-performance.now());
   if(remaining<=0)throw Object.assign(Error(),{code:'timeout'});
   return await limited(fn,remaining);
  }catch(e){failures.push({operation,code:e?.code==='timeout'?'timeout':'provider_error'});return null;}
 }
 async function collect(candidates,{followup=false}={}){
  for(const candidate of arr(candidates).slice(0,100)){
   if(!gaps().length||metrics.reads>=maxReads||performance.now()>=deadline||(followup&&navigationReads>=maxNavigation))break;
   const parsed=urlOf(typeof candidate==='string'?candidate:candidate?.url);
   const authority=parsed&&publisherFor(parsed,input);
   if(!authority||visited.has(parsed.href))continue;
   visited.add(parsed.href);
   metrics.reads++;
   if(followup)metrics.navigationReads=++navigationReads;
   const page=await run('read',signal=>read(parsed.href,{signal}));
   if(typeof page?.text!=='string'||!page.text||page.blocked||[401,403,429].includes(page.status)||
      (page.text.length<2000&&/captcha|verify (?:that )?you are human|access denied|just a moment/i.test(page.text)))continue;
   const actual=urlOf(page.url);
   if(!actual||actual.href!==parsed.href)continue;
   if(page.reader==='independent')metrics.fallbackReads++;
   if(authority.establishesCompanyBy&&!has(page.text,authority.establishesCompanyBy))continue;
   const sentences=splitText(page.text);
   for(const f of fields){
    const matches=hits.get(f.id);
    if(f.structured){
     const rows=recordEvidence(page,actual,f,arr(input.recordScopes),authority.publisher.startsWith('official:')?input.company.name:null);
     if(!rows.length)continue;
     const stamp=rows[0].asOf??page.publishedAt;
     if(!isRecent({...page,publishedAt:stamp},f,today))continue;
     const documentHash=await hashDocument(clean(String(page.text).slice(0,160000)));
     if(matches.some(x=>x.documentHash===documentHash))continue;
     for(const row of rows)matches.push({url:actual.href,...row,publisher:authority.publisher,publishedAt:page.publishedAt??null,documentHash,
       ...(page.reader?{reader:page.reader}:{})});
     continue;
    }
    if(matches.length>=needed(f)||!isRecent(page,f,today)||matches.some(m=>m.publisher===authority.publisher))continue;
    const exact=sentences.find(s=>has(s,input.company.name)&&!caution(s)&&!rejects(s,f)&&!localeVeto(s,language,f)&&f.terms.every(t=>has(s,t)));
    const evidence=exact?{quote:exact}:sectionMatch(page,actual,f,input.company.name,authority)??
     (authority.publisher.startsWith('official:')?(certificationStatement(page,actual,f,input.company.name,{has,fold,splitText,caution,rejects})??norwegianProduction(page,actual,f,input.company.name,{has,fold,splitText,caution,rejects})??localeSelfStatement(page,actual,f,input.company.name,language,{has,fold,splitText,caution,rejects})??localFabricationStatement(page,actual,f,input.company.name,language,{has,splitText,caution,rejects})):null);
    if(!evidence||localeVeto(evidence.quote,language,f)){
     if(language&&input.languageReview===true&&typeof reviewLanguage==='function'&&languageCalls<languageBudget&&
        authority.publisher.startsWith('official:')&&typeof page.title==='string'&&has(page.title,input.company.name)){
      const sample=page.text.slice(0,12000);
      languageCalls++;
      const suggestion=await run('language-review',signal=>reviewLanguage({sourceText:sample,language,company:input.company.name,field:{id:f.id,concept:f.concept,terms:f.terms},signal}));
      if(typeof suggestion?.quote==='string'&&suggestion.quote.length>=12&&suggestion.quote.length<=350&&sample.includes(suggestion.quote))
       languageReview.push({field:f.id,url:actual.href,quote:suggestion.quote,sourceLanguage:language,status:'review_only',
        ...(typeof suggestion.translation==='string'?{translation:suggestion.translation.slice(0,1200)}:{})});
     }
     continue;
    }
    if(matches.some(m=>fold(m.quote)===fold(evidence.quote)))continue;
    matches.push({url:actual.href,...evidence,...(language?{sourceLanguage:language}:{}),publisher:authority.publisher,publishedAt:page.publishedAt??null,
      ...(page.reader?{reader:page.reader}:{})});
   }
   if(!followup&&maxNavigation&&authority.publisher.startsWith('official:')){
    const unresolved=new Set(gaps());
    const preferred=new Set(fields.filter(f=>unresolved.has(f.id)).flatMap(f=>arr(f.navigationLabels).slice(0,8).map(fold)));
    for(const [next,priority] of officialNavigation(page,actual,preferred)){
     if(navigation.has(next)||navigation.size<80)navigation.set(next,Math.min(navigation.get(next)??1,priority));
    }
   }
  }
 }
 const follow=()=>collect([...navigation].sort((a,b)=>a[1]-b[1]).map(([url])=>url),{followup:true});
 await collect(input.seedUrls);
 await follow();
 const executed=new Set();
 const targetedQueries=fields.flatMap(f=>arr(f.followupTerms).length?[{query:'"'+clean(input.company.name).replace(/"/g,'')+'" '+arr(f.followupTerms).slice(0,5).map(clean).join(' '),fields:[f.id]}]:[]);
 const localQueries=language?fields.flatMap(f=>{const query=localQuery(language,input.company.name,f,has);return query?[{query,fields:[f.id]}]:[];}):[];
 for(const entry of [...localQueries,...arr(input.queries).slice(0,100),...targetedQueries]){
  const remaining=gaps();
  if(!remaining.length||metrics.searches>=maxSearches||performance.now()>=deadline||metrics.reads>=maxReads)break;
  const q=clean(typeof entry==='string'?entry:entry?.query), key=fold(q);
  const targeted=arr(entry?.fields);
  if(!q||executed.has(key)||(targeted.length&&!targeted.some(f=>remaining.includes(f))))continue;
  executed.add(key);metrics.searches++;
  await collect(await run('search',signal=>discover(q,{signal,fields:targeted.length?remaining.filter(f=>targeted.includes(f)):remaining})));
  await follow();
 }
 if(language&&targetLanguage&&language!==targetLanguage&&typeof translate==='function'){
  for(const f of fields){
   if(conflict(f))continue;
   for(const hit of hits.get(f.id)){
    if(f.structured||languageCalls>=languageBudget||performance.now()>=deadline)continue;
    languageCalls++;
    const out=await run('language-translation',signal=>translate({quote:hit.quote,sourceLanguage:language,targetLanguage,signal}));
    if(typeof out?.translation==='string'&&out.translation.trim()&&out.translation.length<=1200)
     hit.translation={language:targetLanguage,text:out.translation.trim(),basis:'display_only'};
   }
  }
 }
 metrics.elapsedMs=Math.round(performance.now()-start);
 const visible=rows=>rows.map(({documentHash,...row})=>row);
 return {decision:gaps().length?'fallback':'stop',gaps:gaps(),
  gapReasons:Object.fromEntries(fields.filter(f=>gaps().includes(f.id)).map(f=>[f.id,conflict(f)?'conflict':coverage(f)?'needs_corroboration':'missing'])),
  fields:Object.fromEntries(fields.map(f=>[f.id,conflict(f)?[]:visible(hits.get(f.id))])),
  disputed:Object.fromEntries(fields.filter(conflict).map(f=>[f.id,visible(hits.get(f.id))])),...(language?{languageReview,languageCalls}:{}),failures,metrics};
}
export function review(actual,expected){
 let found=0,unsupported=0;
 const missed=[];
 for(const id of new Set([...Object.keys(expected),...Object.keys(actual)])){
  const gold=arr(expected[id]), evidence=arr(actual[id]);
  const match=(row,rule)=>row.url===rule.url&&(rule.value!=null?row.value===rule.value&&(!rule.unit||row.unit===rule.unit):fold(visibleLinkText(row.quote)).includes(fold(rule.contains))&&!!clean(rule.contains));
  if(gold.some(rule=>evidence.some(row=>match(row,rule))))found++;
  else if(gold.length)missed.push(id);
  unsupported+=evidence.filter(row=>!gold.some(rule=>match(row,rule))).length;
 }
 const expectedCount=Object.values(expected).filter(x=>arr(x).length>0).length;
 const assertions=Object.values(actual).flatMap(arr).length;
 return {expected:expectedCount,found,missed,unsupported,precision:assertions?(assertions-unsupported)/assertions:null,recall:expectedCount?found/expectedCount:null};
}
