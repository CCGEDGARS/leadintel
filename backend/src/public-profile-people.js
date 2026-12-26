// Current people named by public profile excerpts, and the public people request that finds them (B3, 26 Nov 2026).
// Owner gate: LeadIntel itself must find the current people that a manual Perplexity search found; three of the five
// were only in LinkedIn profile excerpts, which no reader used. No model: a profile is a CURRENT person at the target
// when one of its experience entries names the target as employer and ends "Present"; a profile whose entries at the
// target all ended is former and is not returned. The entry text is kept as the identity quote. A search excerpt is
// identity evidence only; contact data still needs a first-party read.

const clean=value=>String(value??'').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
const PROFILE_URL=/^https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[^/?#\s]+/i;
// A directory person page ("Name - Role at Company | The Org"): the directory's current org chart entry.
const DIRECTORY_URL=/^https?:\/\/(?:www\.)?theorg\.com\/org\/[^/?#\s]+\/(?:org-chart|person)\/[^/?#\s]+/i;
export const isPublicProfileRow=row=>PROFILE_URL.test(String(row?.url||''))||DIRECTORY_URL.test(String(row?.url||''));
function directoryEntry(row){
  const title=clean(String(row.title||'').replace(/\s*\|\s*The Org\s*$/i,''));
  const match=title.match(/^(.{3,80}?)\s+[-–—]\s+(.{2,100})\s+at\s+(.{2,120}?)$/i);
  return match?{name:clean(match[1]),role:clean(match[2]),employer:clean(match[3]),quote:title}:null;
}
// The people index breaks a bold line after a dot: "**Adm.\ndirektør**", "**Beispiel GmbH & Co.\nKG**".
export const unbroken=value=>String(value||'').replace(/\r/g,'').replace(/\*\*([^*\n]{2,120})\n([^*\n]{1,80})\*\*/g,'**$1 $2**');
const PERIOD='(?:\\p{L}{3,10}\\.?[ \\t]+)?(?:19|20)\\d{2}';
// "- **Role**" (or "**Role**" after a dash on an earlier line) / "**Employer**" / "March 2023 - Present", as profile
// excerpts print an experience entry.
const ENTRY=new RegExp('(?:^|\\n)[ \\t]*(?:[-•][ \\t]*)?\\*\\*([^*\\n]{2,120})\\*\\*[ \\t]*\\n[ \\t]*\\*\\*([^*\\n]{2,160})\\*\\*[ \\t]*\\n[ \\t]*('+PERIOD+')[ \\t]*[-–—][ \\t]*('+PERIOD+'|\\p{L}{2,10})','gu');
const ONGOING=/^(?:present|current|now|nu|nå|nyt|heute|heden|obecnie|dabar|praegu|šobrīd)$/iu;
const LEGAL_FORMS='a/s|aps|a\\.m\\.b\\.a\\.?|amba|i/s|k/s|p/s|as|asa|ab|abp|oy|oyj|gmbh|ag|kg|ltd|limited|llc|inc|plc|corp|corporation|bv|nv|sa|sas|sarl|srl|spa|sia|uab|oü|ou|sp\\. ?z ?o\\.? ?o\\.?|s\\.r\\.o\\.?';
const LEGAL_SUFFIX=new RegExp('(?:^|\\s)(?:'+LEGAL_FORMS+')\\.?$','iu');
const LEGAL_PREFIX=/^(?:sia|as|uab|oü|ou|ab|oy)\s+/iu;
function withoutLegalForm(value){
  let text=clean(value);
  for(let i=0;i<3;i++){const next=text.replace(LEGAL_SUFFIX,'').replace(LEGAL_PREFIX,'').trim();if(next===text)break;text=next;}
  return text;
}
// "Nordic-Steel", "Nordic Steel A/S" and "Nordic Stål a/s" are one employer; "Nordic Steel Coating ApS" is another.
function employerKey(value){
  const text=String(value??'').toLowerCase().replace(/&amp;/g,'&').replace(/å/g,'aa').replace(/[øö]/g,'oe').replace(/[æä]/g,'ae').replace(/ü/g,'ue')
    .normalize('NFKD').replace(/[̀-ͯ]/g,'').replace(/[^\p{L}\p{N}/&.]+/gu,' ');
  return withoutLegalForm(text).replace(/[/.&]+/g,' ').replace(/\s+/g,' ').trim();
}
const domainBrand=domain=>String(domain||'').toLowerCase().replace(/^https?:\/\//,'').replace(/^www\./,'').split(/[./]/)[0].replace(/[^a-z0-9]/g,'');
// The legal form printed after the brand on the company's own pages ("EXACO Trading Co."). A profile employer with a
// different legal form ("Exaco Sp. z o.o.", a Polish namesake of a Texas distributor) is another company.
const formKey=value=>String(value||'').toLowerCase().replace(/[\s.]/g,'');
function legalForm(value){return formKey(clean(value).match(new RegExp('(?:^|\\s)('+LEGAL_FORMS+')\\.?$','iu'))?.[1]);}
export function officialLegalForms(rows=[],candidate={},D=globalThis.LeadIntelDiscovery){
  const brand=domainBrand(candidate.domain),forms=new Set();if(brand.length<3)return forms;
  const pattern=new RegExp('(?:^|[^\\p{L}\\p{N}])'+brand+'(?:[ \\t]+[\\p{L}&]+){0,2}?[ \\t]+('+LEGAL_FORMS+'|co|company)\\.?(?=[\\s,;:)]|$)','giu');
  for(const row of rows){
    if(row?.sourceRead!==true||!D?.canonicalDomain||D.canonicalDomain(row.url)!==domainHost(candidate.domain))continue;
    for(const match of String(row.markdown||row.content||'').slice(0,60000).matchAll(pattern))forms.add(formKey(match[1]));
  }
  return forms;
}
const domainHost=domain=>String(domain||'').toLowerCase().replace(/^https?:\/\//,'').replace(/^www\./,'').split('/')[0];
function sameEmployer(employer,candidate,forms){
  const key=employerKey(employer),company=employerKey(candidate.company);
  if(key.length<2)return false;
  if(forms?.size){const form=legalForm(employer);if(form&&!forms.has(form))return false;}
  if(company&&key===company)return true;
  const brand=domainBrand(candidate.domain);
  return brand.length>=4&&key.replace(/\s+/g,'')===brand;
}
function profileName(row,text){
  const title=clean(String(row.title||'').split('|')[0].split(/\s+[-–—]\s+/)[0]);
  if(title&&!/linkedin/i.test(title))return title;
  return clean((text.match(/^# (.{3,80})$/m)||text.match(/^\s*\*\*([^*\n]{3,80})\*\*/)||[])[1]);
}

// Web indexes also print a single compact employment line. Treat only
// the leading dated job as evidence. Later mentions can describe customers
// or earlier employers. Require the exact same role in the result heading.
function compactJob(row,text,candidate,now){
 if(row.evidenceKind!=='search_excerpt')return [];
 const match=clean(text).match(/^(?:(?:Experience|Erfaring) [·;] )?([\p{L}][\p{L} /&'’-]{1,85})\. ([^·\n]{2,130}?) ((?:[\p{L}]{3,10}\.? )?(?:19|20)\d\d) [-–—] (Present|Current|Now|Nu)(?=$| ·| \d+ (?:years?|months?|år|måneder)\b)/iu);
 if(!match)return [];
 const [,role,printed,since,until]=match;
 const employer=printed.replace(/\.$/,'');
 if(!/^(?:Experience|Erfaring) [·;] /i.test(match[0])&&!printed.endsWith('.'))return [];
 if(!(Number(since.slice(-4))<=new Date(now).getUTCFullYear()))return [];
 const [,heading='',suffix,...more]=clean(row.title).split('|')[0].trim().split(/\s+[-–—]\s+/);
 if(more.length||suffix&&!(suffix.toLowerCase()===employer.toLowerCase()||
   /\.\.\.$/.test(suffix)&&suffix.length>6&&employer.toLowerCase().startsWith(suffix.slice(0,-3).trim().toLowerCase())))return [];
 const [work,at,...rest]=String(heading||'').split(/ (?:at|hos|ved) /i);
 if(rest.length||at&&clean(at).toLowerCase()!==employer.toLowerCase())return [];
 if(!work.split(/ \/ /).some(part=>part.toLowerCase()===role.toLowerCase())||/\b(?:former|previous|retired|tidligere|past|ex)\b/i.test(role))return [];
 if(employerKey(employer)!==employerKey(candidate.company)||!employerKey(employer))return [];
 const form=legalForm(candidate.company);
 if(form&&legalForm(employer)&&legalForm(employer)!==form)return [];
 return [{role,employer,since,until,quote:match[0]}];
}

// Public Firecrawl profiles group dated roles under the employer's heading.
function employmentHistory(text){
  const history=text.split(/^## Employment History[ \t]*$/m)[1]?.split(/^## /m)[0]||'';
  const entries=[];
  for(const section of history.split(/^### /m).slice(1)){
    const employer=section.match(/^\[([^\]\n]+)\]\(https?:\/\/[^\n)]+\)[ \t]*\n/)?.[1];
    if(!employer)continue;
    for(const row of section.matchAll(/^- (\d{4}(?:-\d{2}){0,2}) [-–—] (now|present|current|\d{4}(?:-\d{2}){0,2}): ([^\n]{2,120})$/gmi)){
      entries.push({employer,role:clean(row[3]),since:row[1],until:row[2],quote:employer+' '+row[0]});
    }
  }
  return entries;
}

// The same long post can head several different people's excerpts.
// A repost alone is not employer evidence. Keep the person's own heading,
// independent mentions later in the excerpt and any dated evidence.
function sharedIntroductions(rows){
 const groups=new Map();
 for(const row of rows){
  const key=profileKey(row.url),body=clean(row.description);
  if(!key||body.length<160||row.sourceRead||row.evidenceKind!=='search_excerpt')continue;
  const prefix=body.slice(0,160).toLowerCase();
  if(!groups.has(prefix))groups.set(prefix,new Set());
  groups.get(prefix).add(key);
 }
 return groups;
}
function onlyRepost(row,company,groups){
 if(row.sourceRead||row.evidenceKind!=='search_excerpt')return false;
 const prefix=clean(row.description).slice(0,160);
 if(!(groups.get(prefix.toLowerCase())?.size>1))return false;
 const contains=value=>(' '+employerKey(value)+' ').includes(' '+company+' ');
 const heading=clean(row.title).split(/\s+[-–—]\s+/);
 if(heading.length!==2||!/\s(?:A\/S|ApS|GmbH|Ltd|Inc|LLC|AB|Oy)\.?(?:\s*\|\s*LinkedIn)?$/i.test(heading[1])||contains(row.title)||!contains(prefix))return false;
 if(/\b(?:experience|erfaring|employment|employer|current|present)\b|(?:19|20)\d\d/i.test(prefix))return false;
 return ![row.description,row.markdown].some(text=>{
  const body=clean(text);
  return contains(body.startsWith(prefix)?body.slice(prefix.length):body);
 });
}

// Only exclude a name collision when the brand occurs in the person's
// name and nowhere else. A family owner may genuinely work there.
export function surnameOnly(row,company){
 const brand=employerKey(company),name=employerKey(profileName(row,String(row.markdown||'')));
 if(!brand||!name.includes(' ')||!(' '+name+' ').includes(' '+brand+' '))return false;
 const mentions=value=>(' '+employerKey(value)+' ').replaceAll(' '+name+' ',' ').includes(' '+brand+' ');
 return ![row.title,row.description,row.markdown].some(mentions);
}

export function unresolvedProfileUrls(rows,candidate,D){
 const result=readPublicProfilePeople(rows,candidate,{D}),known=new Set([
   ...result.people.map(p=>profileKey(p.publicNameUrl)),...result.former.map(p=>profileKey(p.url)),
   ...(candidate.people||[]).map(p=>profileKey(p.publicLinkedinUrl||p.linkedin_url))
 ]);
 const company=employerKey(candidate.company);
 if(!company)return [];
 const urls=[],groups=sharedIntroductions(rows);
 for(const row of rows){
   if(onlyRepost(row,company,groups))continue;
   const key=profileKey(row.url);
   if(!key||known.has(key)||!D.hasFullBuyerName(profileName(row,String(row.markdown||''))))continue;
   const excerpt=' '+employerKey([row.title,row.description].join(' '))+' ';
   if(surnameOnly(row,candidate.company)||!excerpt.includes(' '+company+' '))continue;
   known.add(key);urls.push(row.url);
   if(urls.length===4)break;
 }
 return urls;
}

// Some public profile excerpts omit the dated jobs but name the legal
// employer in both the result title and the profile header. This path can
// only attach a URL to a person already printed in the employer's directory.
function corroboratedHeader(person,page,pages,candidate){
 const key=value=>clean(value).normalize('NFC').toLowerCase();
 const name=key(person.publicName||person.name),company=key(candidate.company);
 if(page.archived||page.scoutHold||page.navigationOnly||person.identityStatus!=='confirmed'||name.split(' ').length<3||
    name.split(' ').some(word=>word.length<2||word.endsWith('.'))||
    !legalForm(company)||employerKey(company).length<4||!person.title)return false;
 const title=key(page.title).replace(/\s*\|\s*linkedin$/i,'').replace(/ [–—] /g,' - ');
 if(title!==name+' - '+company)return false;
 const body=String(page.markdown||'').replace(/\r/g,'');
 const heading=body.match(/^# ([^\n]{3,100})$/m);
 if(!heading||key(heading[1])!==name)return false;
 const top=body.slice(heading.index+heading[0].length).replace(/^## (?:Se fælles forbindelser med|See (?:mutual|shared) connections with) [^\n]+$/gim,'').split(/^#{1,6}[ \t]+\S/m)[0];
 if(top.length>900||!top.split('\n').some(line=>key(line)===company))return false;
 // Never override a dated employer, including a different current job.
 const work=body.replace(/^## (?:Uddannelse|Education)[ \t]*$[\s\S]*?(?=^## |(?![\s\S]))/gim,'');
 if(/(?:19|20)\d\d\s*[-–—]\s*(?:present|current|now|nu|heute|heden|nå)\b/iu.test(work))return false;
 if(/\b(?:former|tidligere|retired|ex[- ]employee)\b/i.test(top))return false;
 const source=pages.find(p=>p.sourceRead===true&&p.url===person.publicNameUrl&&!p.archived&&!p.navigationOnly&&!p.scoutHold);
 const lines=String(source?.markdown||'').split(/\r?\n/).map(s=>key(s.replace(/^#{1,6}\s+/,''))).filter(Boolean);
 const i=lines.indexOf(name);
 return i>=0&&i===lines.lastIndexOf(name)&&lines[i+1]===key(person.title);
}

// A profile can headline another employer while identifying the target as a company website.
// Only match a person already named by a read target-company source, using the profile's own website field.
export function namedCompanyProfile(person,pages,candidate,{D,now=new Date().toISOString()}){
 const name=clean(person.publicName||person.name),source=person.publicNameUrl;
 const personKey=value=>clean(value).normalize('NFKC').toLowerCase();
 if(person.publicLinkedinUrl||person.linkedin_url||person.linkedinProfileReview||!D.hasFullBuyerName(name)||
   !pages.some(page=>page.sourceRead===true&&page.url===source&&D.canonicalDomain(page.url)===candidate.domain))return null;
 const matches=new Map(),headers=new Map(),former=new Set();
 for(const page of pages){
  const key=profileKey(page.url),body=String(page.markdown||'').replace(/\r/g,'');
  if(!page.sourceRead||!key||personKey((body.match(/^# (.{3,100})$/m)||body.match(/^\s*\*\*([^*\n]{3,100})\*\*/))?.[1])!==personKey(name))continue;
  const websiteBlock=body.match(/^#{2,4}[ \t]+(?:Websites?|Websteder|Virksomhedswebsted)[ \t]*\n([\s\S]*?)(?=^#{1,4} |(?![\s\S]))/im)?.[1]||'';
  const links=websiteBlock.match(/https?:\/\/[^\s<>)]+/g)||[];
  const current=readPublicProfilePeople([page],candidate,{D,now});
  if(current.former.length){former.add(key);continue;}
  if(current.people.length||links.some(url=>D.canonicalDomain(url)===candidate.domain))matches.set(key,page.url);
  else if(corroboratedHeader(person,page,pages,candidate))headers.set(key,page.url);
 }
 // Existing dated or website evidence takes priority over an index header.
 if(!matches.size&&headers.size===1){
  const [key,url]=headers.entries().next().value;
  if(!former.has(key))matches.set(key,url);
 }
 if(matches.size!==1)return null;
 const url=matches.values().next().value;
 return {...person,publicLinkedinUrl:url,linkedinIdentityEvidence:{url,name,organization:candidate.company,checkedAt:now}};
}

// Some people-index excerpts flatten the three bold lines into a dated job.
// A headline on its own cannot answer this check.
const inlineJob=new RegExp('^(.{2,100}?) (?:at|hos|bei|@) (.{2,160}?) [·|] ('+PERIOD+')[ \\t]*[-–—][ \\t]*(\\p{L}{2,10})(?: [·|] .*)?$','u');
function indexedJob(row,name,now){
  if(row.searchProvider!=='perplexity'||row.evidenceKind!=='search_excerpt')return [];
  const text=String(row.markdown||'').replace(/\r/g,'').trim();
  if(clean(text.match(/^\*\*([^*\n]+)\*\*\n/)?.[1]).toLowerCase()!==name.toLowerCase())return [];
  const first=text.split(/^#{1,4} Experience[ \t]*\n/m)[1]?.trim().split('\n')[0].replace(/^[-•] /,'').trim();
  const match=first?.match(inlineJob);
  if(!match||!ONGOING.test(match[4])||Number(match[3].slice(-4))>new Date(now).getUTCFullYear()||
     /\b(?:former\w*|previous\w*|past|ex|tidligere|ehemalig\w*)\b/i.test(match[1]))return [];
  return [{role:match[1],employer:match[2],since:match[3],until:match[4],quote:first}];
}

export function readPublicProfilePeople(rows=[],candidate={},{D=globalThis.LeadIntelDiscovery,now=new Date().toISOString()}={}){
  const people=new Map(),former=new Map(),names=new Set(),fullName=name=>Boolean(name)&&!/[\d@]/.test(name)&&(D?.hasFullBuyerName?D.hasFullBuyerName(name):/\s/.test(name));
  if(!employerKey(candidate.company))return {people:[],former:[]};
  const forms=officialLegalForms(rows,candidate,D);
  // Profiles first: a person both a profile and a directory page name keeps the profile's dated entry.
  const ordered=[...rows.filter(row=>PROFILE_URL.test(String(row?.url||''))),...rows.filter(row=>DIRECTORY_URL.test(String(row?.url||'')))];
  for(const row of ordered){
    const url=String(row?.url||'').match(PROFILE_URL)?.[0];
    if(!url){
      const page=String(row.url).match(DIRECTORY_URL)[0],pageKey=page.toLowerCase().replace(/\/+$/,''),entry=directoryEntry(row);
      if(people.has(pageKey)||!entry||!fullName(entry.name)||names.has(entry.name.toLowerCase())||!sameEmployer(entry.employer,candidate,forms))continue;
      names.add(entry.name.toLowerCase());
      people.set(pageKey,{id:'public-directory-'+pageKey.replace(/^.*\/org-chart\//,'').replace(/[^a-z0-9%-]+/g,'-').slice(0,80),name:entry.name,publicName:entry.name,title:entry.role,
        organization:clean(candidate.company),publicNameUrl:page,companyContactSource:'public_identity',identityEvidenceDate:clean(row.lastUpdated||row.last_updated).slice(0,40),
        identityEvidence:{kind:'public_directory',provider:clean(row.searchProvider||row.buyerSource).slice(0,40),employer:entry.employer,quote:entry.quote.slice(0,400)}});
      continue;
    }
    // One profile whatever the LinkedIn host ("dk.", "www."); one person per name at the target.
    const key=url.toLowerCase().replace(/^.*\/in\//,'/in/').replace(/\/+$/,'');if(people.has(key))continue;
    const text=unbroken(row.markdown||row.description);
    const name=profileName(row,text);
    if(!fullName(name)||names.has(name.toLowerCase()))continue;
    const entries=[...text.matchAll(ENTRY)].map(match=>({role:clean(match[1]),employer:clean(match[2]),since:clean(match[3]),until:clean(match[4]),quote:match[0].replace(/^\n/,'').trim()}));
    entries.push(...employmentHistory(text));
    if(!entries.length)entries.push(...indexedJob(row,name,now));
    if(!entries.length)entries.push(...compactJob(row,text,candidate,now));
    const atTarget=entries.filter(entry=>sameEmployer(entry.employer,candidate,forms));
    const current=atTarget.find(entry=>ONGOING.test(entry.until));
    if(current){
      former.delete(key);names.add(name.toLowerCase());
      people.set(key,{id:'public-profile-'+key.replace(/^\/in\//,'').replace(/[^a-z0-9%-]+/g,'-').slice(0,80),name,publicName:name,title:current.role,
        organization:clean(candidate.company),publicNameUrl:url,publicLinkedinUrl:url,companyContactSource:'public_identity',
        identityEvidenceDate:clean(row.lastUpdated||row.last_updated).slice(0,40),
        linkedinIdentityEvidence:{url,name,organization:clean(candidate.company),checkedAt:now},
        identityEvidence:{kind:'public_profile',provider:clean(row.searchProvider||row.buyerSource).slice(0,40),employer:current.employer,since:current.since,quote:current.quote.slice(0,400)}});
    }else if(atTarget.length&&!former.has(key))former.set(key,{name,url,employer:atTarget[0].employer,until:atTarget[0].until});
  }
  return {people:[...people.values()],former:[...former.values()]};
}
// One identity record (one id) printed several times — the same profile on dk. and www., or copies carried in from the
// browser's saved list into a job whose later phases do not merge again — is saved once: the richest copy stands where
// the first one stood. One id with two different profiles is left as it is.
const profileKey=value=>String(value||'').match(PROFILE_URL)?.[0]?.toLowerCase().replace(/^https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com/,'https://www.linkedin.com').replace(/\/+$/,'')||'';
export function collapseSameRecords(list){
  if(!Array.isArray(list))return list;
  const groups=new Map(),out=[];
  for(const person of list){
    const id=String(person?.id||'');
    if(!id){out.push(person);continue;}
    const key=profileKey(person.publicLinkedinUrl||person.linkedin_url),group=groups.get(id);
    if(group&&(!key||!group.key||key===group.key)){
      const kept=out[group.index];
      out[group.index]=Object.keys(person).length>Object.keys(kept).length?person:kept;
      if(!out[group.index].publicLinkedinUrl&&(kept.publicLinkedinUrl||person.publicLinkedinUrl))out[group.index]={...out[group.index],publicLinkedinUrl:kept.publicLinkedinUrl||person.publicLinkedinUrl};
      if(!group.key&&key)group.key=key;
      continue;
    }
    if(!group)groups.set(id,{index:out.length,key});
    out.push(person);
  }
  return out;
}
// Only people the job does not hold yet, shown or pooled: a held person keeps the evidence it already has (a register
// or an official page names someone without a profile link, so the same name can arrive as a second identity).
export function unheldProfilePeople(rows=[],candidate={},{D=globalThis.LeadIntelDiscovery,now}={}){
  const identity=person=>D?.buyerIdentity?String(D.buyerIdentity(person)||''):'';
  const held=new Set([...(candidate.people||[]),...(candidate.buyerDiscovery?.pool||[])].flatMap(person=>[identity(person),clean(person.publicName||person.name).toLowerCase()]).filter(Boolean));
  return readPublicProfilePeople(rows,candidate,{D,...(now?{now}:{})}).people.filter(person=>!held.has(identity(person))&&!held.has(person.name.toLowerCase()));
}

// The manual search that found a company's current people asked five things at once: the company with management
// words, the company's employees on LinkedIn, the buyer roles, the register number with board words, and the company
// with its country. Danish companies get Danish words (as the buyer research plan already does), other markets English;
// buyer roles use the platform's local role aliases. No search-engine operators: Perplexity ignores `site:` and `OR`.
// Each query is sent on its own with the target's country bias: five queries sharing one request's 20 results drifted
// to a namesake company abroad and missed two current project managers (live, 26 Nov 2026); one by one they came back.
// The sixth asks for the board chair, whom a directory person page named when the others did not.
export const PUBLIC_PEOPLE_MAX_QUERIES=6;
const WORDS={
  danish:{management:'direktør ledelse',employees:'medarbejder',board:'bestyrelse direktion',register:'CVR',chair:'bestyrelsesformand'},
  english:{management:'CEO management team',employees:'employees',board:'board of directors',register:'company number',chair:'chairman of the board'}
};
const COUNTRY=new Map(Object.entries({denmark:'DK',danmark:'DK',sweden:'SE',sverige:'SE',norway:'NO',norge:'NO',finland:'FI',suomi:'FI',iceland:'IS',germany:'DE',deutschland:'DE',austria:'AT',switzerland:'CH',netherlands:'NL','the netherlands':'NL',belgium:'BE',france:'FR',spain:'ES',italy:'IT',poland:'PL',latvia:'LV',latvija:'LV',lithuania:'LT',estonia:'EE','united kingdom':'GB',uk:'GB','great britain':'GB',england:'GB',ireland:'IE','united states':'US',usa:'US',canada:'CA'}));
export function publicPeopleCountry(market){return COUNTRY.get(clean(market).toLowerCase())||'';}
const EXECUTIVE_ROLE=/\b(?:executive|ceo|chief executive|managing director|general manager|owner|founder|president)\b/iu;
// The platform's aliases list the English titles first and the Danish ones after ("Procurement Director" → … "Indkøbschef").
const DANISH_TITLE=/(?:chef|leder|direktør|ansvarlig|fører|indkøb|[æøå])/iu;
const MAX_ROLE_WORDS=6;
export function publicPeopleQueries(candidate={},roles=[],{D=globalThis.LeadIntelDiscovery}={}){
  const company=clean(candidate.company);if(!company)return [];
  // The quoted short name drops the legal form only when a real name remains ("AS SCAN" stays, "Alusteel A/S" → "Alusteel").
  const cut=withoutLegalForm(company),short=cut&&(cut.split(/\s+/).length>1||cut.replace(/[^\p{L}\p{N}]/gu,'').length>=5)?cut:company,market=clean(candidate.market);
  const local=/\b(?:denmark|danmark)\b/i.test(market)||/^dk$/i.test(market),words=local?WORDS.danish:WORDS.english;
  const roleWords=[],stems=new Set(),stem=word=>word.replace(/[^\p{L}]/gu,'').slice(0,5);
  for(const role of Array.isArray(roles)?roles:[]){
    const name=clean(role);if(!name||EXECUTIVE_ROLE.test(name))continue;
    const aliases=(D?.localBuyerRoleAliases?D.localBuyerRoleAliases(name,candidate.market):[name]).map(alias=>clean(alias).replace(/[.]+$/,'').toLowerCase()).filter(Boolean);
    // One word per role family ("indkøbschef" and "indkøber" are one family); a Danish role without a Danish title
    // keeps its English one.
    const danish=local?aliases.filter(alias=>DANISH_TITLE.test(alias)):[];
    const word=(danish.length?danish:aliases).find(alias=>!stems.has(stem(alias)));
    if(!word)continue;
    roleWords.push(word);stems.add(stem(word));
    if(roleWords.length>=MAX_ROLE_WORDS)break;
  }
  const register=clean(candidate.buyerDiscovery?.registerManagement?.id).replace(/[^\p{L}\p{N}-]/gu,'').slice(0,20);
  // The registered city tells a short or common name from namesakes (live, 26 Nov 2026: "AS SCAN" without its town
  // returned other companies' people; with it, the chair and the business manager came back).
  const city=clean(candidate.buyerDiscovery?.registerManagement?.city||candidate.city).slice(0,60),at=city?' '+city:'';
  return [
    `${company}${at} ${words.management}`,
    `${company} LinkedIn ${words.employees}`,
    roleWords.length?`"${short}"${at} ${roleWords.join(' ')}`:'',
    `${company}${register?` ${words.register} ${register}`:''} ${words.board}`,
    `"${short}"${at}${market?' '+market:''} manager`,
    `"${short}"${at} ${words.chair}`
  ].filter(Boolean).slice(0,PUBLIC_PEOPLE_MAX_QUERIES);
}
