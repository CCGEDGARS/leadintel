import '../../customer/discovery-engine.js';
const D=globalThis.LeadIntelDiscovery,clean=v=>String(v||'').replace(/\s+/g,' ').trim();
// Older direct HTML reads saved indented heading text on a separate line.
export function restoreDirectHeadings(page){
 if(page.metadata?.source!=='direct-fallback'||typeof page.markdown!=='string')return page;
 return {...page,markdown:page.markdown.replace(/^(#{1,6})[ \t]*\r?\n[ \t]*(?=[\p{L}\p{N}])/gmu,'$1 ')};
}
export function websiteSourceChunks(page){
 const blocks=String(page.markdown||'').split(/\n(?=#{2,6}\s)/);if(blocks.length<=30)return [page];
 const header=blocks.shift(),chunks=[];
 for(let i=0;i<blocks.length;){
  let end=Math.min(i+30,blocks.length);
  while(end<blocks.length&&blocks[end].match(/^#+/)?.[0].length>blocks[end-1].match(/^#+/)?.[0].length)end++;
  chunks.push({...page,markdown:header+'\n'+blocks.slice(i,end).join('\n')});i=end;
 }
 return chunks;
}
// Directories often mark both the name and the job title as headings. Keep
// each published channel inside that person's card, including link targets.
function nestedStaffCards(page,input){
 if(!page.sourceRead||D.canonicalDomain(page.url)!==input.domain)return [];
 const people=[],body=page.markdown;
 const directory=/(?:^|[\/_.-])(?:contacts?|kontakt|team|staff|medarbejdere|medarbeidere|medarbetare|ansatte|ledelse|ledelsen|styret|styrelse)(?:$|[\/_.-])/i.test(new URL(page.url).pathname)||D.localStaffPath(new URL(page.url).pathname)||D.localContactPath(new URL(page.url).pathname);
 const headings=/^(#{2,5})[ \t]+([^\n]+?)[ \t]*\n(?=\s*(#{3,6})[ \t]+([^\n]+))/gm;
 for(const match of body.matchAll(headings)){
  const [,outerLevel,rawOuter,innerLevel,rawInner]=match;
  const outer=clean(rawOuter.replace(/[*_]/g,'')),inner=clean(rawInner.replace(/[*_]/g,''));
  // Some Danish contact grids put the job title above a subordinate name.
  // Limit this layout to explicit titles on directory pages, not section headings.
  const roleFirst=page.scoutFirstParty===true&&directory&&/^(?:inköpschef|inköpsansvarig|projektledare|verkstadschef|arbetschef|indkøbschef|indkøbsleder|tilbudsansvarlig|tilbudsberegner|projektleder|projektchef|produktionschef|værkfører|salgschef|(?:adm\.?\s+)?direktør)$/iu.test(outer);
  const [name,title]=roleFirst?[inner,outer]:[outer,inner];
  if(innerLevel.length<=outerLevel.length||!/^\p{Lu}[\p{L}’'.-]+(?:\s+[\p{L}’'.-]+){1,4}$/u.test(name)||!D.isIndependentContactPerson({name,title})||/^(?:contact|kontakt|our |about |company |general |ledelse|management|team\b)/i.test(name))continue;
  const knownRole=/\b(?:manager|president|engineer|director|coordinator|chief|head|founder|officer|CEO|CFO|COO)\b|direktør|direktör|chef\b|sjef\b|leder\b|ansvarlig\b|ansvarig\b|værkfører|verkmester|förman|formann|bogholder|administration|designer/i.test(title);
  if((!directory&&!knownRole)||title.length>120||/[#@:\d]|former|previous|retired|tidigare|privacy|copyright/i.test(title))continue;
  const afterName=body.slice(match.index+match[0].length).trimStart();
  const details=afterName.slice(afterName.indexOf('\n')<0?afterName.length:afterName.indexOf('\n')).slice(0,700).split(/\n\s*(?:#{1,6}\s|!?\[!\[|!\[|footer\b|switchboard\b|reception\b)/i)[0];
  const listed=new Set(),numbers=new Map();
  for(const line of details.split('\n')){
   if(/^\s*(?:e-?mail|e-post)\s*:/i.test(line))for(const hit of line.matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi))listed.add(hit[0].toLowerCase());
   if(/^\s*(?:tel(?:efon)?\.?|phone|mobile?)\s*:/i.test(line)){
    const target=line.match(/\]\(tel:([+\d][\d ().-]*)\)/i)?.[1];
    const visible=line.replace(/\[([^\]]*)\]\(tel:[^)]+\)/gi,'$1').split(':').slice(1).join(':').trim();
    if(/^\+?\d[\d ().-]{5,23}\d$/.test(visible)){
     const digits=visible.replace(/\D/g,'');
     if(target&&!target.replace(/\D/g,'').endsWith(digits))numbers.set('conflict','');
     numbers.set(digits,visible);
    }
   }
  }
  const workEmails=[...listed].filter(value=>D.validResearchEmail(value,input.domain)&&! /^(info|kontakt|contact|office|sales|reception)@/i.test(value));
  const profiles=[...new Set((details.match(/https?:\/\/(?:[a-z]+\.)?linkedin\.com\/in\/[^\s)\]>]+/gi)||[]).map(D.normalizeProfessionalLinkedInUrl).filter(Boolean))];
  const profile=profiles.length===1?profiles[0]:'';
  const email=workEmails.length===1?workEmails[0]:'',number=numbers.size===1?[...numbers.values()][0]:'';
  const digits=number.replace(/\D/g,'');
  const sharedNumber=roleFirst&&digits&&body.split(/\r?\n/).filter(line=>/tel(?:efon)?\b|\bphone\b|\bmobil/i.test(line)&&line.match(/\d[\d ().-]{5,23}\d/g)?.some(run=>run.replace(/\D/g,'').endsWith(digits))).length!==1;
  const phone=sharedNumber?'':number;
  // A role-first card without a unique named company mailbox stays unconfirmed.
  if(roleFirst?!email:!email&&!phone&&!profile)continue;
  const person={name,publicName:name,title,organization:input.company,publicNameUrl:page.url,identitySource:'public',identityStatus:'confirmed',nameVerification:'confirmed',companyContactSource:'official_staff',
   ...(profile?{publicLinkedinUrl:profile}:{}),publishedStaffCard:{url:page.url,email,phone,quote:clean((roleFirst?title+' '+name:name+' '+title)+' '+details).slice(0,700),checkedAt:page.extractedAt}};
  // Normalize only this already-bounded card for the shared contact policy.
  // The actual source order and channel text remain on the staff receipt.
  if(roleFirst){
   const markdown='### '+name+'\n#### '+title+'\nE-mail: '+email+(phone?'\nTelefon: '+phone:'');
   const [confirmed]=D.matchPublicBuyerDetails([{...person,id:'staff:'+input.domain+':'+name.toLowerCase()+':'+title.toLowerCase()}],[{...page,markdown}],input.domain,input.company);
   if(confirmed?.publicEmail===email)people.push(confirmed);
  }else people.push(person);
 }
 return people;
}
const staffPathOwn=/(?:^|[\/_-])(?:staff|team|management|leadership|ledelse|medarbejdere|medarbeidere|medarbetare|ansatte|personal|bestyrelse|styret|styrelse|ledning|ledelsen|vadiba|komanda)(?=$|[\/_.-])/i;
const contactPathOwn=/(?:^|[\/_-])(?:contacts?|kontakt|kontakta|kontakt-os|kontakt-oss|contact-us|yhteystiedot)(?=$|[\/_.-])/i;
// Each reader keeps its own pattern and also accepts the shared address words (D.localStaffPath, discovery-engine.js).
const staffPath={test:pathname=>staffPathOwn.test(pathname)||D.localStaffPath(pathname)},contactPath={test:pathname=>contactPathOwn.test(pathname)||D.localContactPath(pathname)};
const employeeStories=/(?:^|\/)meet-(?:our|the)-employees\/?$/i;
const staffHeading=/^#{1,4}\s*(?:(?:meet\s+)?(?:our|the)\s+)?(?:team|staff|founders|ledelse|medarbejdere|ledning|komanda)\s*$/imu;

// This is a source inventory. A first name and a staff role can be published
// together even when there is too little evidence to recommend the person.
export function officialStaffRoster(pages,candidate,previous=[],contacts=[]){
 const official=pages.filter(page=>page.sourceRead===true&&D.canonicalDomain(page.url)===candidate.domain);
 const refreshed=new Set(official.map(page=>page.url));
 const roster=previous.filter(person=>!refreshed.has(person.url));
 for(const page of official){
  // Contact pages carry the staff directory on many Danish sites (kajbech.dk/kontakt, cphsteel.dk/kontakt-os). Such a
  // page counts when at least two people were read from it with a work address, phone or profile of their own (9 Dec 2026).
  const reachable=contacts.filter(p=>p.publicNameUrl===page.url&&D.isIndependentContactPerson(p)&&(p.publicEmail||p.publicLinkedinUrl||p.publicPhone||(p.companyChannels||[]).some(c=>c.type==='named_work_listing')));
  // The roster keeps its own narrower address words on purpose. With the shared words it read section headings as
  // people on German pages (replay 23 Dec 2026: Merkl /buero/ 0 -> 5 rows "Kontaktmöglichkeit", Seitz /ansprechpartner/
  // 5 headings among 17). The card readers already return those pages' people; widen this only with a heading guard.
  const directoryPage=staffPathOwn.test(new URL(page.url).pathname)||staffHeading.test(page.markdown);
  // Career stories can name real staff without publishing a mailbox. Only keep
  // adjacent name/role headings independently recognized on this very page.
  if(!directoryPage&&employeeStories.test(new URL(page.url).pathname)&&/^#\s+Meet (?:our|the) employees\s*$/im.test(page.markdown)){
   const pairs=new Set(Array.from(page.markdown.matchAll(/^##[ \t]+([^\r\n]+)\s*\n###[ \t]+([^\r\n]+)/gm),m=>clean(m[1])+'\n'+clean(m[2])));
   for(const p of contacts){
    const name=p.publicName||p.name;
    if(p.publicNameUrl===page.url&&D.isIndependentContactPerson(p)&&D.hasFullBuyerName(name)&&pairs.has(name+'\n'+p.title))
     roster.push({name,title:p.title,url:page.url});
   }
   continue;
  }
  if(!directoryPage&&!(contactPathOwn.test(new URL(page.url).pathname)&&reachable.length>=2))continue;
  // Alternate layouts can expose a named work address or professional profile.
  // A pair of navigation labels on the same page does not establish a staff card.
  // A title joined from a card's line breaks ("Projektleder · Byggeri") is checked by its first part.
  for(const person of reachable.filter(p=>page.markdown.includes(p.publicName||p.name)&&page.markdown.includes(String(p.title).split(' · ')[0]))){
   roster.push({name:person.publicName||person.name,title:person.title,url:page.url});
  }
  const lines=String(page.markdown||'').split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  for(let i=0;i<lines.length-1;i++){
   const heading=lines[i].match(/^(#{2,6})\s+(.+)$/u);
   if(!heading)continue;
   const nextHeading=lines[i+1].match(/^(#+)\s/);
   if(nextHeading&&nextHeading[1].length<=heading[1].length)continue;
   const name=heading[2].replace(/\*\*/g,'').trim(),title=lines[i+1].replace(/^#{2,6}\s+|\*\*/g,'').trim();
   if(!/^\p{Lu}[\p{L}’'.-]+(?:\s+[\p{L}’'.-]+){0,4}$/u.test(name)||
      /\b(?:our|meet|team|staff|leadership|contact|services?|department|manager|founders?|privacy|cookies?|preferences|navigation|about|hours|support|marketing|sales)\b/i.test(name))continue;
   // A contact page also has address and section headings ("Kontaktdata" over "CPH Steel A/S"): there only a full name counts.
   // A heading over a company's legal name is an address block on any page, staff directories included (cphsteel.dk/kontakt-os, 11 Dec 2026).
   if(/(?:^|\s)(?:A\/S|ApS|AB|AS|ASA|Oy|Ltd|GmbH|Inc)\.?$/u.test(title))continue;
   if(!directoryPage&&!D.hasFullBuyerName(name))continue;
   if(!/^[\p{L}][\p{L} &/,’'()-]{1,95}$/u.test(title)||title.split(/\s+/).length>10||
      /^(?:read|meet|view|learn|click|contact us|our staff|our team)\b/i.test(title))continue;
   roster.push({name,title,url:page.url});
  }
 }
 return D.normalizeOfficialStaffRoster(roster,candidate.domain);
}
export function publishedDirectoryLinks(page,domain){
 const links=new Set();
 const markdownLinks=Array.from(String(page.markdown||'').matchAll(/\[[^\]]*\]\(([^\s)]+)\)/g),match=>match[1]);
 for(const href of [...(Array.isArray(page.links)?page.links:[]),...markdownLinks]){
  if(typeof href!=='string')continue;
  let url;
  try{url=new URL(href,page.url);}catch{continue;}
  url.hash='';
  if(D.canonicalDomain(url.href)===domain&&url.href!==page.url&&(staffPath.test(url.pathname)||contactPath.test(url.pathname)||employeeStories.test(url.pathname))&&!/\.(?:pdf|jpg|jpeg|png|svg|webp|gif)$/i.test(url.pathname))links.add(url.href);
 }
 // Many companies (Danish contractors among them) publish their staff cards on the contact
 // page and have no separate team page. A contact link counts as a directory candidate, but
 // a true staff link keeps priority so the follow-up cap is not spent on a bare address page.
 const priority=href=>{const path=new URL(href).pathname;return staffPath.test(path)?2:contactPath.test(path)?1:0;};
 return [...links].sort((a,b)=>priority(b)-priority(a));
}
// A saved scan can lack a staff receipt altogether. Follow only directory links
// published on its official homepage, using the direct reader and a single deadline.
export async function readPublishedRoster(candidate,read,parentSignal){
 const deadline=AbortSignal.timeout(10000);
 const signal=parentSignal?AbortSignal.any([parentSignal,deadline]):deadline;
 const home='https://'+candidate.domain+'/';
 async function pageAt(url){
  const response=await read(url,{signal});
  const data=response?.data||response;
  const actual=data?.metadata?.sourceURL;
  if(!actual||D.canonicalDomain(actual)!==candidate.domain)return null;
  return {...data,url:actual,sourceRead:true};
 }
 const page=await pageAt(home);
 if(!page)throw Error('Official homepage unavailable');
 const pages=[page];
 const directories=publishedDirectoryLinks(page,candidate.domain).slice(0,2);
 for(const link of directories){
  try{const staff=await pageAt(link);if(staff)pages.push(staff);}
  catch(error){if(signal.aborted)throw error;}
 }
 const people=[...D.discoverCompanyContacts(pages,candidate),...pages.flatMap(page=>websiteStaffCards(page,candidate,{includePartial:true}))];
 const roster=officialStaffRoster(pages,candidate,[],people);
 return {roster,people};
}
export function mergePublishedStaff(candidate,staff,profile){
 const discovery=candidate.buyerDiscovery||{};
 const pool=D.mergeBuyerPool([...(discovery.pool||[]),...(candidate.people||[])],staff.people,profile);
 candidate.buyerDiscovery={...discovery,officialStaffRoster:staff.roster,pool};
 candidate.people=D.retainBuyerIdentities(pool,profile,candidate).slice(0,10);
}
// German contact pages (Walter Stahlbau, 22 Dec 2026) publish people as a bold function label and a salutation:
// "**Einkauf:**" over "Frau Heike Lorenzat", or "**Geschäftsführer:** Herr Paul Walter" on one line. The salutation
// marks a person; the label is the function the company itself gives them. Only the company's own pages count.
const SALUTATION=/^(?:Herr|Frau|Hr\.|Fr\.)\s+(?:(?:Dr|Prof|Dipl)\.?(?:-[\p{L}]+\.?)?\s+)*(\p{Lu}[\p{L}’'-]+(?:\s+\p{Lu}[\p{L}’'-]+){1,3})\s*$/u;
export function labelledSalutationContacts(page,input){
 if(page.sourceRead!==true||D.canonicalDomain(page.url)!==input.domain)return [];
 const lines=String(page.markdown||'').split(/\r?\n/).map(line=>clean(line)).filter(Boolean),found=[],people=[],seen=new Map();
 const label=line=>line.match(/^\*\*([^*:\n]{2,80}):\*\*\s*(.*)$/u)||line.match(/^\*\*([^*:\n]{2,80})\*\*:\s*(.*)$/u);
 // A page can list a parent or sister company's people too ("## Muttergesellschaft: Holding GmbH"). The latest heading
 // or bold line that names a legal entity sets whose people follow; another entity's people are not this company's.
 const core=value=>clean(value).toLowerCase().replace(/^[^:]*:/,' ').replace(/(?:^|\s)(?:gmbh|mbh|ag|kg|co\.?|ug|ohg|gbr|e\.k\.|&)(?=\s|$)/gu,' ').replace(/[^\p{L}\p{N} ]/gu,' ').split(/\s+/).filter(word=>word.length>1);
 const sameCompany=(a,b)=>{const x=core(a),y=core(b);return Boolean(x.length&&y.length)&&(x.every(word=>y.includes(word))||y.every(word=>x.includes(word)));};
 const entity=/(?:^|\s)(?:gmbh|mbh|ag|kg|ug|ohg|gbr|e\.k\.)(?:\s*&\s*co\.?\s*kg)?\.?\s*$/iu;
 // A section about the past (former management, history, obituaries) names people who no longer hold the
 // function; a label there must not make them current buyers, and the label alone would drop the "former".
 const past=/\b(?:ehemalig\w*|früher\w*|vormalig\w*|bisherig\w*|historie|geschichte|chronik|nachruf|in memoriam|former|previous|past|history|tidligere|forhenværende|historik)\b|†/iu;
 let employer='',historical=false;
 for(let i=0;i<lines.length;i++){
  const heading=lines[i].match(/^#{1,6}\s+(.+)$/u)?.[1]||lines[i].match(/^\*\*([^*]{3,120})\*\*$/u)?.[1]||'';
  if(/^#{1,6}\s/.test(lines[i])){employer='';historical=past.test(heading);}
  if(heading&&entity.test(clean(heading.replace(/\*\*/g,''))))employer=clean(heading.replace(/\*\*/g,''));
  const head=label(lines[i]);if(!head)continue;
  if(historical||past.test(head[1])||employer&&!sameCompany(employer,input.company))continue;
  const title=clean(head[1]);
  const rest=clean(head[2].replace(/\*\*/g,''))||(lines[i+1]&&!label(lines[i+1])?clean(lines[i+1].replace(/\*\*/g,'')):'');
  const name=rest.match(SALUTATION)?.[1];
  if(!name||!title||/^(?:ansprechpartner(?:in)?|kontakt|adresse|anschrift|telefon|tel|fax|e-?mail|öffnungszeiten|geschäftszeiten)$/iu.test(title))continue;
  const person={name,publicName:name,title,organization:input.company,publicNameUrl:page.url,identitySource:'public',identityStatus:'confirmed',nameVerification:'confirmed',companyContactSource:'official_staff'};
  if(!D.hasFullBuyerName(name)||!D.isIndependentContactPerson(person))continue;
  // One person under several functions keeps every published function, so page order never hides a manager.
  const earlier=seen.get(name.toLowerCase());
  if(earlier){if(!earlier.title.toLowerCase().split(' / ').includes(title.toLowerCase()))earlier.title+=' / '+title;continue;}
  seen.set(name.toLowerCase(),person);people.push(person);
 }
 for(const person of people)found.push(D.matchPublicBuyerDetails([person],[page],input.domain,input.company)[0]||person);
 return found;
}
export function listedContactCards(page,input){
 // German hold-out, 23 Dec 2026: BSH publishes its people as one bulleted card each,
 // "- Name (degree)" / "- Function" / "- phone" / "- email", so its buyer ("Prokurist | Einkauf / Controlling")
 // and its production heads were never read. A card counts only on the company's own read page, with the
 // name first, a plain function second and a published phone or company email of its own after them.
 if(page.sourceRead!==true||D.canonicalDomain(page.url)!==input.domain)return [];
 const found=[],seen=new Set();
 const blocks=String(page.markdown||'').split(/\n[ \t]*\n/).map(block=>block.split(/\r?\n/).map(line=>line.trim()));
 for(const block of blocks){
  if(block.length<3||block.length>8||!block.every(line=>/^[-*•]\s+\S/.test(line)))continue;
  const items=block.map(line=>clean(line.replace(/^[-*•]\s+/,'').replace(/\\\|/g,'|')));
  const name=items[0].replace(/\s*\([^)]{1,40}\)\s*$/,'').trim(),title=items[1];
  if(/[\[\]()@:\d]/.test(name)||!/^\p{Lu}[\p{L}’'.-]+(?:\s+\p{Lu}[\p{L}’'.-]+){1,3}$/u.test(name))continue;
  if(title.length>100||/[\[\]@\d]|https?:/i.test(title)||/\b(?:ehemalig\w*|former|previous|retired)\b/iu.test(title))continue;
  const rest=items.slice(2).join(' ');
  const phone=/(?:^|\s)\+?\d[\d ()\/-]{5,22}\d(?:\s|$)/.test(' '+rest+' ');
  const ownEmail=(rest.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)||[]).some(email=>email.toLowerCase().endsWith('@'+input.domain));
  if(!phone&&!ownEmail)continue;
  const person={name,publicName:name,title,organization:input.company,publicNameUrl:page.url,identitySource:'public',identityStatus:'confirmed',nameVerification:'confirmed',companyContactSource:'official_staff'};
  if(!D.hasFullBuyerName(name)||!D.isIndependentContactPerson(person)||seen.has(name.toLowerCase()))continue;
  seen.add(name.toLowerCase());
  found.push(D.matchPublicBuyerDetails([person],[page],input.domain,input.company)[0]||person);
 }
 return found;
}
// German portrait pages (Hallenbau Merkl, 23 Dec 2026) print each leader on one line, "Name • Geschäftsleitung / Vertrieb"
// or "Surname, First (Geschäftsführer)", with no card around it. The line counts only on the company's own read page,
// when the whole line is a full name and a management title; a footer such as "Copyright 2025 • Company A/S" is neither.
export function inlineNameRoleLines(page,input){
 if(page.sourceRead!==true||D.canonicalDomain(page.url)!==input.domain)return [];
 const word="\\p{Lu}[\\p{L}’'-]+",past=/\b(?:ehemalig\w*|früher\w*|vormalig\w*|bisherig\w*|historie|geschichte|chronik|nachruf|in memoriam|former|previous|past|history|retired|tidligere|forhenværende|historik|tidigare)\b|†/iu;
 const inline=new RegExp('^('+word+'(?:\\s+'+word+'){1,3})\\s+[•·|–—]\\s+(\\S.{1,99})$','u'),reversed=new RegExp('^('+word+'(?:\\s+'+word+')?),\\s+('+word+'(?:\\s+'+word+')?)\\s+\\(([^()]{2,80})\\)$','u');
 const people=[],seen=new Map();let historical=false;
 for(const raw of String(page.markdown||'').split(/\r?\n/)){
  const heading=raw.match(/^\s*#{1,6}\s+(.+)$/u);if(heading){historical=past.test(heading[1]);continue;}
  const line=clean(raw.replace(/\*\*/g,'').replace(/\\\|/g,'|'));if(!line||historical)continue;
  const a=line.match(inline),b=a?null:line.match(reversed);if(!a&&!b)continue;
  const name=a?a[1]:b[2]+' '+b[1],title=clean(a?a[2]:b[3]);
  if(/[\[\]@\d]|https?:/i.test(title)||past.test(title)||!D.managementTitle(title))continue;
  const person={name,publicName:name,title,organization:input.company,publicNameUrl:page.url,identitySource:'public',identityStatus:'confirmed',nameVerification:'confirmed',companyContactSource:'official_staff'};
  if(!D.hasFullBuyerName(name)||!D.isIndependentContactPerson(person))continue;
  const earlier=seen.get(name.toLowerCase());
  if(earlier){if(b)earlier.inlineOnly=false;if(!earlier.title.toLowerCase().split(' / ').includes(title.toLowerCase()))earlier.title+=' / '+title;continue;}
  person.inlineOnly=!b;seen.set(name.toLowerCase(),person);people.push(person);
 }
 // One "Words • Title" line can be a menu or a headline ("Neue Halle – Leiter gesucht"). The separator form counts when
 // the page prints at least two such people, or prints the same person again as "Surname, First (Title)".
 const separated=people.filter(person=>person.inlineOnly).length;
 return people.filter(person=>!person.inlineOnly||separated>=2).map(({inlineOnly,...person})=>D.matchPublicBuyerDetails([person],[page],input.domain,input.company)[0]||person);
}
export function websiteStaffCards(page,input,{includePartial=false}={}){
 // Role words include Danish, Norwegian and Swedish titles as published:
 // Indkøbschef, Innkjøpssjef, Daglig leder, Inköpschef, Værkfører.
 const found=[],role=/\b(?:CEO|CFO|COO|CTO|CIO|CRO|CLO|CMO|CHRO|chief|director|head|manager|president|founder|chairman|chairwoman)\b|direktør|direktör|koncernchef|bestyrels|afdelingschef|vadītāj|priekšsēdētāj|valdes locekl|chef\b|sjef\b|leder\b|ansvarlig\b|ansvarig\b|værkfører|verkmester|förman|formann|styreleder|styremedlem|styrelseledamot|ordförande|\bvd\b|\badm\.?\s*dir/i;
 // Neutral website research also accepts local-language staff cards. Require
 // a named company-domain email or an explicit official leadership/team page;
 // a name mentioned on a homepage alone does not establish employment.
 const directoryPath=staffPath.test(new URL(page.url).pathname);
 const staffPage=directoryPath||/ledelse|medarbejd|medarbeid|medarbetare|ansatte|bestyrelse|styret|styrelse|ledning|management|leadership|team|vadiba|komanda/i.test(page.url)||/^#{1,4}\s*(?:our\s+|vår\s+|våre\s+|vores\s+)?(?:ledelse|ledelsen|medarbejdere|medarbeidere|medarbetare|ansatte|bestyrelse|styret|styrelse|ledning|ledningsgrupp|management|leadership|team|vadība|komanda)\s*$/imu.test(page.markdown);
 for(const match of page.markdown.matchAll(/^#{2,5}[ \t]+([^\n]+)\n+[ \t]*([^\s#\n][^\n]{2,119})/gm)){
  const name=clean(match[1]),title=clean(match[2]);
  if(includePartial&&directoryPath&&page.sourceRead===true&&D.canonicalDomain(page.url)===input.domain&&
     /^\p{Lu}[\p{Ll}’'-]{1,39}$/u.test(name)&&!/^(?:contact|staff|team|about|sales|marketing|management|founder|leadership|director|manager|support|home|privacy)$/i.test(name)&&
     /^(?:(?:[\p{L}&-]+\s+){0,4}(?:manager|director|lead|officer)|marketing|sales|procurement|purchasing)$/iu.test(title)){
   found.push({id:'staff:'+input.domain+':'+name.toLowerCase()+':'+title.toLowerCase(),name,firstName:name,title,organization:input.company,publicNameUrl:page.url,
    identitySource:'public',identityStatus:'pending',nameVerification:'pending',companyContactSource:'official_staff'});
   continue;
  }
  const localTitle=page.scoutFirstParty===true&&/^(?:projektledare|projektledning|montage-ansvarig|verkstadsansvarig|verkstedleder|montageledare)(?:$|[\s/,-])/iu.test(title);
  if(!D.hasFullBuyerName(name)||(!role.test(title)&&!localTitle)||/contact|kontakt|privacy|company|management|leadership|team|group/i.test(name)||/former|previous|retired|tidigare/i.test(title))continue;
  const person={name,publicName:name,title,organization:input.company,publicNameUrl:page.url,identitySource:'public',identityStatus:'confirmed',nameVerification:'confirmed',companyContactSource:'official_staff'};
  const named=D.sourcedBuyerEmails(person,input.domain,[page],input.company).some(row=>row.email.endsWith('@'+input.domain));
  if(!named&&!staffPage)continue;
  found.push(D.matchPublicBuyerDetails([person],[page],input.domain,input.company)[0]);
 }
 return [...found,...nestedStaffCards(page,input),...labelledSalutationContacts(page,input),...listedContactCards(page,input),...inlineNameRoleLines(page,input)];
}
export function websiteOfficialStaff(page,input){if(page.sourceRead!==true||D.canonicalDomain(page.url)!==input.domain)return [];return websiteSourceChunks(page).flatMap(chunk=>[...D.discoverCompanyContacts([chunk],{company:input.company,domain:input.domain},[]),...websiteStaffCards(chunk,input)]);}
