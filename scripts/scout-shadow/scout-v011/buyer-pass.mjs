const arr=v=>Array.isArray(v)?v:[];
const clean=v=>String(v??'').normalize('NFKC').replace(/\s+/gu,' ').trim();
const fold=v=>clean(v).toLowerCase();
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function has(h,n){return !!n&&new RegExp('(?:^|[^\\p{L}\\p{N}])'+escape(fold(n))+'(?=$|[^\\p{L}\\p{N}])','u').test(fold(h));}
function link(v){try{const u=new URL(v);if(u.protocol==='https:'&&!u.port&&!u.username&&!u.password){u.hash='';return u;}}catch{}return null;}
const bare=h=>fold(h).replace(/^www\./,'');
const linkedin=u=>!!u&&(u.hostname==='linkedin.com'||u.hostname.endsWith('.linkedin.com'));
const textOnly=s=>clean(String(s).replace(/^\s*#{1,6}\s*/,'').replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/[*_]/g,'').trim());
const names=/^\p{Lu}[\p{L}\p{M}’'.-]+(?:\s+(?:(?:von|van|de|da|der|den|af)\s+)?\p{Lu}[\p{L}\p{M}’'.-]+){1,4}$/u;
const titleish=/\b(?:head of|director|manager|management|chief|ceo|cpo|coo|owner|sales|procurement|operations|engineering|geschäftsführ\p{L}*|vertrieb\p{L}*|einkauf\p{L}*|leitung|produktions\p{L}*|kundservice|försäljn\p{L}*|vd|verkställande|inköp\p{L}*|sälj\p{L}*|chef|leiter|ledelse|innkjøp\p{L}*|salgs\p{L}*|direktør|bedrijfsleider|inkoop\p{L}*|directeur|verkoop|contact|kontakt|team|about|general|customer service|impressum|allgemein)\b/iu;
const historical=/\b(?:former|previously|retired|ex-|ehemalig\p{L}*|vormals|tidigare|tidligere|voormalig\p{L}*)\b/iu;
const template=/\b(?:placeholder|example email|your email|contact form|captcha|demo only|lorem ipsum|formular|kontaktformulär)\b/iu;
const generic=/^(?:info|contact|kontakt|kundservice|hello|office|admin|team|sales|info[._-]|vertrieb|einkauf|support|service|services|projects?|enquiries|orders|procurement|inkoop|verkoop|forsaljning|kundeservice|ordre|inkjop|post|mail)(?:$|[.+_-])/i;
const mail=/[A-Z0-9][A-Z0-9_.%+~-]{0,62}@[A-Z0-9][A-Z0-9.-]{0,190}\.[A-Z]{2,24}\b/giu;
const emailHits=s=>[...new Set((s.match(mail)||[]).map(fold))];
const contactPath=/\/(?:kontakt[^/]*|kontakta[^/]*|contact[^/]*|team|management|leadership|mitarbeiter|medarbetare|directie|contacten|ledelse)(?:[/.]|$)/iu;
const routeLabel=/\b(?:vertrieb|einkauf|procurement|sales|sales office|inkoop|verkoop|försäljning|inköp|innkjøp|salg|contact us|kontakt|support|service|kundservice)\b/iu;
const knownPersonalDomain=/(?:^|\.)(?:gmail\.com|outlook\.com|hotmail\.com|yahoo\.com|icloud\.com|gmx\.de|web\.de|proton\.me|aol\.com)$/i;
const placeholderLocal=/^(?:example|test|sample|name|email|yourname|user|demo|vorname[._-]nachname)$/i;
const externalSignals=new Set(['speaker','tender_role','project_role','comment','tag','reaction','event_rsvp','employee_listing']);
const profilePath=/^\/in\/[\p{L}\p{N}%_-]+\/?$/u;
const pageOkay=p=>p?.sourceRead===true&&!p.blocked&&![401,403,429].includes(p.status)&&typeof p.text==='string'&&p.text.length>0;
const lineField=s=>textOnly(s).replace(/^(?:mr\.?|mrs\.?|ms\.?|herr|frau)\s+/iu,'');
const looksName=s=>names.test(s)&&!titleish.test(s)&&!historical.test(s)&&!template.test(s);
function cues(rolePlan){return arr(rolePlan).slice(0,16).flatMap((p,index)=>typeof p?.id==='string'&&/^[\w-]{1,50}$/.test(p.id)?[{id:p.id,index,terms:arr(p.terms).map(clean).filter(s=>s.length>=2&&s.length<=100).slice(0,12)}]:[]);}
const matchRole=(title,roles)=>roles.find(r=>r.terms.some(term=>has(title,term)));
export function planBuyerSearch({company,rolePlan,locale='en',names:known=[]}={}){
 const domain=bare(company?.domain), name=clean(company?.name).replace(/["\r\n]/g,'').slice(0,120);
 if(!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)||!name)return [];
 const lang=fold(locale).slice(0,2);
 const vocab={de:['Kontakt Geschäftsführung Team','Ausschreibung Vergabe Tagung Referenten'],sv:['kontakt ledning medarbetare','upphandling konferens talare'],da:['kontakt ledelse medarbejdere','udbud konference oplægsholder'],no:['kontakt ledelse ansatte','anskaffelse konferanse foredragsholder'],nl:['contact directie team','aanbesteding congres sprekers'],en:['contact leadership team','tender procurement conference speakers']}[lang]??['contact leadership team','tender procurement conference speakers'];
 const org='"'+name+'"', out=[], push=(lane,query)=>{if(!out.some(x=>x.query===query)&&out.length<12)out.push({lane,query});};
 push('official',org+' site:'+domain+' '+vocab[0]);
 push('documents',org+' '+vocab[1]+' filetype:pdf');
 push('linkedin-company',org+' site:linkedin.com/company/');
 push('linkedin-profiles',org+' site:linkedin.com/in/');
 push('linkedin-posts',org+' site:linkedin.com/posts/ '+vocab[1]);
 for(const r of cues(rolePlan).slice(0,3)){
  const term=r.terms[0]?.replace(/"/g,'');if(!term)continue;
  push('linkedin-profiles',org+' site:linkedin.com/in/ "'+term+'"');
  push('documents',org+' "'+term+'" filetype:pdf');
 }
 for(const v of arr(known).map(clean).filter(looksName).slice(0,2))
  push('public-contact',org+' "'+v+'" (email OR Kontakt OR contact)');
 return out;
}
function collectBlocks(text) {
 const out=[];let curr=[];
 function flush(){if(curr.length&&curr.length<=9)out.push(curr);curr=[];}
 for(const [index,s] of text.slice(0,100000).split(/\r?\n/).entries()){
  const raw=s.trim();if(!raw){
   const onlyHeading=curr.length===1&&/^#{1,6}\s/.test(curr[0].raw);
   const departmentOpen=curr.length<=4&&/^#{1,6}\s/.test(curr[0]?.raw??'')&&routeLabel.test(lineField(curr[0].raw))&&!emailHits(curr.map(x=>x.raw).join(' ')).length;
   const nameOpen=curr.length===2&&looksName(lineField(curr[0].raw))&&!emailHits(curr.map(x=>x.raw).join(' ')).length;
   if(!onlyHeading&&!nameOpen&&!departmentOpen)flush();
   continue;
  }
  if(raw.startsWith('|')&&!raw.slice(1).includes('|')&&!/^\|\s*(?:https?:|@)/.test(raw)){if(raw.length>1)curr.push({raw:raw.slice(1).trim(),n:index+1});continue;}
  if(raw.startsWith('|')||(/\s[|:–—]\s/u.test(raw)&&emailHits(raw).length)){
   flush();out.push([{raw,n:index+1}]);continue;
  }
  if(/^#{1,6}\s/.test(raw))flush();
  curr.push({raw,n:index+1});
 }
 flush(); return out;
}
function publishedBlock(block,roles,allowed){
 const raw=block.map(row=>row.raw).join('\n'), texts=block.map(row=>lineField(row.raw));
 if(raw.length>1300||template.test(raw)||historical.test(raw))return {};
 const emails=emailHits(raw).filter(email=>{const [local,domain]=email.split('@');return allowed.has(domain)&&!knownPersonalDomain.test(domain)&&!placeholderLocal.test(local);});
 // A single published row can itself bind the pieces; no joining adjacent cards.
 const splitLead=texts[0]?.split(/\s+[–—-]\s+/u)??[];
 const normal=splitLead.length===2&&looksName(splitLead[0])?[...splitLead,...texts.slice(1)]:block.length===1&&raw.includes('|')?raw.split('|').map(lineField).filter(Boolean):block.length===1&&emails.length?raw.split(/\s+[–—:-]\s+|:\s+/u).map(lineField):texts;
 const candidates=normal.filter(looksName);
 const titles=normal.map(s=>s.replace(/\s*(?:direkttelefon|direktnr|telefon|phone|tel)\s*[:.]\s*[+\d].*$/iu,'').trim()).filter(s=>!emailHits(s).length&&(titleish.test(s)||matchRole(s,roles))&&!/^\s*(?:our )?(?:team|contact|kontakt|about|impressum)\s*$/iu.test(s)&&!s.includes('://')&&s.length<=100);
 if(candidates.length>1||titles.length>1)return {};
 const address=emails.length===1&&emailHits(raw).length===1?emails[0]:null;
 if(candidates.length===1&&titles.length===1) {
  const name=candidates[0],title=titles[0],role=matchRole(title,roles);
  return {person:{name,title,role,route:address&&!generic.test(address.split('@')[0])?address:null},shared:address&&generic.test(address.split('@')[0])?address:null};
 }
 if(!candidates.length&&address&&generic.test(address.split('@')[0])&&normal.some(s=>routeLabel.test(s)))return {shared:address};
 return {};
}
const sample=(kind,url,quote,sourceDate,line)=>({kind,url,quote,...(sourceDate?{date:sourceDate}:{}),...(line?{line}:{})});
function captureDiscovery(page,u,text,org){
 const lines=text.split(/\r?\n/), out=[];
 const sourceURL=page.kind==='document'&&/^#page=\d{1,4}$/.test(String(page.url).slice(u.href.length))?String(page.url):u.href;
 if(page.kind==='linkedin'&&/^\/company\/[^/]+\/?$/.test(u.pathname)){
  for(const [i,line] of lines.entries()) {
   const heading=lineField(line), match=heading.match(/^(?:Employees at|Anställda på|Mitarbeitende bei)\s+(.+)$/iu);
   if(!match||fold(match[1])!==fold(org))continue;
   for(let j=i+1;j<Math.min(lines.length,i+22);j++){
    if(/^\s*#|^\s*(?:see all|view all|visa alla|updates|uppdateringar)\b/iu.test(lines[j]))break;
    const name=lineField(lines[j].replace(/^\s*[*+-]\s*/,''));if(!looksName(name))continue;
    out.push({name,signal:'employee_listing',quote:lines.slice(i,j+1).join('\n').slice(0,800)});
   }
  }
 }
 if(page.kind==='document'&&fold(page.reviewedCompanySection)===fold(org)&&fold(page.reviewedCompanySection)){
  const roots=lines.map((l,i)=>[lineField(l),i]).filter(([label])=>fold(label)===fold(org));
  if(roots.length===1){
   const start=roots[0][1];
   for(let i=start+1;i<Math.min(start+65,lines.length-1);i++){
    if(/^\s*(?:\d{1,3}|#{1,3}\s+.+)\s*$/.test(lines[i]))break;
    const name=lineField(lines[i]), title=lineField(lines[i+1]);
    if(looksName(name)&&title.length<=90&&(titleish.test(title)||/^(?:CCO|CTO|CFO|CIO|CCGO|VD)$/iu.test(title))&&!emailHits(title).length)
     out.push({name,signal:'document_listing',quote:[lines[start],lines[i],lines[i+1]].join('\n')});
   }
  }
 }
 return out.map(({name,signal,quote})=>({name,signal,quote,sourceURL}));
}
export function runBuyerPass({company,rolePlan,pages,maxPeople=10,approvedEmailDomains=[],asOf=new Date().toISOString().slice(0,10)}={}){
 const domain=bare(company?.domain), org=clean(company?.name);
 const empty={people:[],leads:[],conflicts:[],sharedRoutes:[],paidLookups:0};
 if(!org||!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain))return empty;
 const roles=cues(rolePlan), index=new Map(), shared=new Map();
 const get=name=>{const key=fold(name);if(!index.has(key))index.set(key,{name,current:[],leads:[],addresses:new Map()});return index.get(key);};
 const allowed=new Set([domain,...arr(approvedEmailDomains).map(bare).filter(d=>/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(d))]);
 for(const page of arr(pages).slice(0,70)){
  if(!pageOkay(page))continue;
  const u=link(page.url);if(!u)continue;
  const date=clean(page.sourceDate);
  if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>asOf))continue;
  const url=u.href,text=page.text.slice(0,100000);
  if(bare(u.hostname)===domain){
   // General articles and guest case studies are not staff rosters. For a
   // root/query-string page require a visible contact heading or approved purpose.
   if(!contactPath.test(u.pathname)&&!(u.pathname==='/'&&/(?:^|\n)\s*#{1,6}\s*(?:kontakt(?:a oss)?|contact(?: us)?|team)\s*(?:$|\n)/iu.test(text))&&page.pagePurpose!=='reviewed_official_roster')continue;
   const datedOut=date&&(Date.parse(asOf)-Date.parse(date)>365*864e5);
   // A concise first-party roster line can state the name, exact
   // employer and title together. Email attribution stays independent.
   for(const [index,raw] of text.split(/\r?\n/).slice(0,800).entries()){
    if(raw.length>220||historical.test(raw)||template.test(raw)||emailHits(raw).length)continue;
    const cols=lineField(raw).split(/,\s*/u);
    if(cols.length!==3||!looksName(cols[0])||fold(cols[1])!==fold(org)||!titleish.test(cols[2]))continue;
    const role=matchRole(cols[2],roles);if(!role)continue;
    const person=get(cols[0]),source=sample('official_contact',url,raw,date,index+1);
    if(datedOut)person.leads.push({...source,signal:'historical_official_role'});
    else person.current.push({role,title:cols[2],basis:'official_current_listing',source});
   }
   for(const block of collectBlocks(text)){
    const {person,shared:mailbox}=publishedBlock(block,roles,allowed), quote=block.map(x=>x.raw).join('\n');
    const source=sample('official_contact',url,quote,date,block[0].n);
    if(person){
     const x=get(person.name);
     const state=datedOut?'historical_official_role':'official_current_listing';
     if(datedOut)x.leads.push({...source,signal:state});
     else {
      x.current.push({role:person.role,title:person.title,basis:state,source});
      if(person.route)x.addresses.set(person.route,source);
     }
    }
    if(!datedOut&&mailbox&&!shared.has(mailbox))shared.set(mailbox,{address:mailbox,type:'shared_business',source});
   }
   continue;
  }
  if((page.kind==='linkedin'&&!linkedin(u))||!['document','linkedin'].includes(page.kind))continue;
  for(const item of captureDiscovery(page,u,text,org).slice(0,20)){
   get(item.name).leads.push({...sample(page.kind,item.sourceURL,item.quote,date),signal:item.signal});
  }
  for(const obs of arr(page.observations).slice(0,30)){
   const name=clean(obs?.name),title=clean(obs?.title),quote=clean(obs?.quote);
   if(!looksName(name)||fold(obs?.employer)!==fold(org)||quote.length<25||quote.length>700||!clean(text).includes(quote)||!has(quote,name)||!has(quote,org))continue;
   const source=sample(page.kind,url,quote,date);
   const authority=page.kind==='linkedin'&&profilePath.test(u.pathname)&&obs.signal==='current_role'&&title&&has(quote,title)&&!historical.test(quote)&&
    /(?:^|\n)\s*(?:current(?: role)?|aktuell(?:e position)?|nuvarande|huidig)\s*:/iu.test(text)&&
    text.split(/\r?\n/).some(line=>/^\s*(?:current(?: role)?|aktuell(?:e position)?|nuvarande|huidig)\s*:/iu.test(line)&&clean(line).includes(quote))&&
    (!date||Date.parse(asOf)-Date.parse(date)<=365*864e5);
   if(obs.signal==='employee_listing'&&(!linkedin(u)||!/^\/company\/[^/]+\/?$/.test(u.pathname)||!/^\s*(?:employees at|anställda på|mitarbeitende bei)\b/iu.test(quote)))continue;
   if(authority)get(name).current.push({role:matchRole(title,roles),title,basis:'public_linkedin_current_role',source});
   else if(externalSignals.has(obs.signal))get(name).leads.push({...source,signal:obs.signal});
  }
 }
 const usedBy=new Map();
 for(const x of index.values())for(const [address,source] of x.addresses){
  if(usedBy.has(address)&&!shared.has(address))shared.set(address,{address,type:'shared_business',source});
  usedBy.set(address,true);
 }
 const verified=[],leads=[],conflicts=[];
 for(const x of index.values()){
  if(!x.current.length){if(x.leads.length)leads.push({name:x.name,evidence:x.leads.slice(0,4)});continue;}
  const choices=new Map(x.current.map(row=>[fold(row.title),row]));
  if(choices.size>1){
   const distinct=new Set(x.current.map(v=>v.role?.id??fold(v.title)));
   if(distinct.size>1){conflicts.push({name:x.name,evidence:x.current.slice(0,4).map(v=>({title:v.title,...v.source}))});continue;}
  }
  const current=x.current.find(v=>v.basis==='official_current_listing')??x.current[0];
  if(!current.role)continue;
  const address=x.addresses.size===1?[...x.addresses].find(([email])=>!shared.has(email)):null;
  verified.push({name:x.name,title:current.title,role:current.role.id,_rank:current.role.index,buyingAuthority:'not_established',
   currentRole:{basis:current.basis,sources:x.current.map(v=>v.source).slice(0,4)},publicAffiliation:x.leads.filter(x=>x.signal==='employee_listing').slice(0,3),projectClues:x.leads.filter(x=>['speaker','project_role','tender_role','comment','tag','document_listing'].includes(x.signal)).slice(0,4),
   workEmail:address?{address:address[0],source:address[1],type:'published_work',deliveryVerified:false}:null,
   routeGap:x.addresses.size>1?'conflicting_published_addresses':address?null:'direct_work_email_unconfirmed'});
 }
 const limit=Number.isInteger(maxPeople)?Math.max(1,Math.min(maxPeople,10)):10;
 verified.sort((a,b)=>a._rank-b._rank||(b.currentRole.basis==='official_current_listing')-(a.currentRole.basis==='official_current_listing')||a.name.localeCompare(b.name));
 return {people:verified.slice(0,limit).map(({_rank,...rest})=>rest),leads:leads.slice(0,20),conflicts,sharedRoutes:[...shared.values()].slice(0,10),paidLookups:0};
}
