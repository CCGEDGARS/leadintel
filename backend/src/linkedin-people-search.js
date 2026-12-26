import {namedVariants} from './scout-named-variants.js';
// LinkedIn profile searches answered by Perplexity's people index (owner ask, 25 Dec 2026: finding people on LinkedIn
// must be as good without Firecrawl as with it). `search_type: "people"` searches professional profiles by name, role
// and company, returns up to 50 for the price of one web search, and takes up to five queries in one request
// (Perplexity's People Search and pricing pages, read 25 Dec 2026). It reads no search operators, so a search written
// for a web index, 'site:linkedin.com/in/ "Name" "Company" ("Title" OR "Titel")', is put into plain words here.
import {unbroken,readPublicProfilePeople} from './public-profile-people.js';
const clean=value=>String(value??'').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
const fold=value=>clean(value).normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/ø/g,'o').replace(/æ/g,'ae').replace(/ß/g,'ss').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const LEGAL_FORM=/[\s,]+(?:a\/s|aps|i\/s|k\/s|p\/s|asa?|ab|oyj?|gmbh(?:\s*&\s*co\.?\s*kg)?|ag|kg|ltd\.?|limited|llc|inc\.?|plc|b\.?v\.?|n\.?v\.?|s\.?a\.?|sia|uab|oü)$/iu;
const withoutLegalForm=value=>{const text=clean(value),cut=text.replace(LEGAL_FORM,'').trim();return cut.length>=3?cut:text;};
const ENGLISH_TITLE=/\b(?:director|head|chief|officer|manager|president|owner|partner|ceo|coo|cfo|cto|founder|buyer|purchas\w*|procurement|lead|engineer|supervisor|of)\b/i;
const PROFILE_URL=/^https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[^/?#\s]+/i;
export const PEOPLE_MAX_RESULTS=20;

// What a profile search asks for: {name,company,titles}. Null for any other search.
export function profileSearchParts(query){
 const text=String(query||'');
 if(!/\bsite:\s*(?:[a-z]{2,3}\.)?linkedin\.com\/in\b/i.test(text))return null;
 const groups=[...text.matchAll(/\(([^)]*")\s*\)/g)].map(match=>match[1]).join(' '),quoted=value=>[...value.matchAll(/"([^"]+)"/g)].map(match=>clean(match[1])).filter(Boolean);
 // The company's own domain is added to some searches to tell namesakes apart; it is not a word of a profile.
 const phrases=quoted(text.replace(/\([^)]*"\s*\)/g,' ')).filter(phrase=>!/^[\w-]+(?:\.[\w-]+)+$/.test(phrase));
 if(!phrases.length)return null;
 // A leading profile operator followed by employer + one occupational
 // phrase has the same meaning as a one-item OR group. Keep ambiguous
 // labels (e.g. Owner), name-first lookups and longer queries unchanged.
 if(!groups&&phrases.length===2&&/^\s*site:(?:[a-z]{2,3}\.)?linkedin\.com\/in\/?\s+"[^"]+"\s+"[^"]+"\s*$/i.test(text)&&
    /^(?:projektleder|projektchef|byggeleder|entrepriseleder|indkøbschef|medejer|(?:project|purchasing|procurement|operations|hr) manager|head of (?:purchasing|procurement|operations|sales|hr))$/iu.test(phrases[1]))
  return {name:'',company:phrases[0],titles:[phrases[1]]};
 return phrases.length>1?{name:phrases[0],company:phrases[1],titles:[...phrases.slice(2),...quoted(groups)]}:{name:'',company:phrases[0],titles:quoted(groups)};
}
export function peopleQueries({name,company,titles}){
 const employer=withoutLegalForm(company);
 if(name.includes(' '))return namedVariants(name).map(value=>`${value} ${employer}`);
 // The shortest titles are the ones people print ("CEO", "Direktør"); the country's own words come before English ones.
 const byLength=[...new Set(titles)].sort((a,b)=>a.length-b.length),local=byLength.filter(title=>!ENGLISH_TITLE.test(title)),english=byLength.filter(title=>ENGLISH_TITLE.test(title));
 const wanted=[...local.slice(0,3),...english].slice(0,name||!titles.length?4:5);
 // Use spare slots only when a local title identifies the language and
 // responsibility. These are search terms, never assertions about a person.
 if(!name){
  const families=[
   [/^(?:projektleder|projektledelse)$/i,['Projektleder','Projektchef','Senior Projektleder','Project Manager']],
   [/^(?:medejer|indehaver|ejer|medindehaver)$/i,['Medejer','Medindehaver','Co-owner','Indehaver']],
   [/^(?:projektleiter|projektleitung)$/i,['Projektleiter','Projektleitung','Project Manager']],
   [/^(?:prosjektleder|prosjektsjef)$/i,['Prosjektleder','Prosjektsjef','Project Manager']],
   [/^projektledare$/i,['Projektledare','Projektchef','Project Manager']]
  ];
  const seen=new Set(wanted.map(fold));
  for(const [localRole,variants] of families)if(titles.some(title=>localRole.test(title))){
   for(const term of variants)if(wanted.length<5&&!seen.has(fold(term))){wanted.push(term);seen.add(fold(term));}
  }
 }
 return [...(name||!wanted.length?[`${name} ${employer}`.trim()]:[]),...wanted.map(title=>`${name} ${title} ${employer}`.trim())];
}

// The profile text as the index prints it: the name, the job and the headline in bold, then dated jobs.
const DATE='(?:\\p{L}{3,10}\\.?\\s+)?(?:19|20)\\d{2}',PERIOD=new RegExp('^('+DATE+')\\s*[-–—]\\s*('+DATE+'|\\p{L}[\\p{L}’\' ]{1,12})(?:\\s*·|$)','u');
const bold=line=>line.match(/^(?:[-•]\s*)?\*\*(.+?)\*\*$/)?.[1];
function profileFacts(markdown){
 const lines=unbroken(markdown).split('\n').map(line=>line.trim()).filter(Boolean);
 const start=lines.findIndex(line=>/^#{1,4}\s/.test(line)),top=(start<0?lines:lines.slice(0,start)).map(bold).filter(Boolean).map(clean);
 const at=lines.findIndex(line=>/^#{1,4}\s*Experience\b/i.test(line)),jobs=[];
 if(at>=0)for(let i=at+1;i<lines.length&&!/^#{1,4}\s/.test(lines[i]);i++){
  if(!/^[-•]\s*\*\*/.test(lines[i]))continue;
  const role=bold(lines[i]),employer=bold(lines[i+1]||'');
  if(!role||!employer||/^[-•]/.test(lines[i+1]))continue;
  const period=(lines[i+2]||'').match(PERIOD);
  jobs.push({role:clean(role),employer:clean(employer),until:period?clean(period[2]):'',ended:Boolean(period)&&/\d{4}/.test(period[2])});
 }
 return {name:top[0]||'',job:top[1]||'',headline:top[2]||'',jobs};
}
const names=(employer,company)=>{const wanted=fold(withoutLegalForm(company));return Boolean(wanted)&&` ${fold(employer)} `.includes(` ${wanted} `);};
const part=value=>clean(value).replace(/\s+[-–—|·]\s+/g,', ');
// The title a web index prints for a profile, "Name - Role at Company", from the profile's own text: the job at the
// company asked for when the person holds it now, else the job held now, else a job there that has ended, called former.
// A job without dates is held now only when the top of the profile names it as the person's job.
export function profileTitle(row,company){
 const {name,job,headline,jobs}=profileFacts(row.markdown||row.snippet),shown=name||clean(String(row.title||'').split('|')[0]);
 if(!shown||/linkedin/i.test(shown))return String(row.title||'');
 const top=fold(job+' '+headline),now=jobs.filter(entry=>!entry.ended&&(entry.until||top.includes(fold(entry.role)))),there=jobs.filter(entry=>names(entry.employer,company));
 const held=now.find(entry=>there.includes(entry))||now[0];
 if(held)return `${shown} - ${part(held.role)} at ${part(held.employer)}`;
 if(there.some(entry=>entry.ended))return `${shown} - formerly ${part(there[0].role)} at ${part(there[0].employer)}`;
 const line=/\s(?:at|bei|hos|på|ved|@)\s/i.test(headline)?headline:job||headline;
 // "at Beispiel AG" in place of a job names the employer only.
 return line&&line!=='--'?`${shown} - ${part(line.replace(/^(?:at|bei|hos|på)\s+/i,''))}`:shown;
}
export const namesCompany=(row,company)=>names(row.title+' '+row.markdown,company);
// Holds a job at the company now, by the title made above ("Name - Role at Company"). A profile that only mentions the
// company (a job that ended, a customer) answers no search: the web search is still asked for today's staff
// (review of 26 December 2026, finding 10).
export const worksAtCompany=(row,company)=>{const job=String(row.title||'').split(' - ').slice(1).join(' - ');return Boolean(job)&&!/^formerly\s/i.test(job)&&names(job,company);};
// The profiles worth keeping: those that name the company, then those of the person asked for. An index that knows
// neither answers with the nearest strangers; the first eight of them are returned, as a web search would.
export function peopleRows(rows,{name,company},limit=PEOPLE_MAX_RESULTS){
 const person=fold(name).split(' '),seen=new Map(),profiles=[];
 // A regional copy may have the employment section missing from the first
 // excerpt. Reuse the buyer reader's dated employer test. Never splice rows.
 const current=row=>readPublicProfilePeople([row],{company}).people.length>0;
 const display=row=>clean(row.title.split(' - ')[0]).normalize('NFC').toLowerCase();
 for(const row of rows){
  const key=String(row.url).match(PROFILE_URL)?.[0].toLowerCase().replace(/^.*\/in\//,'');
  if(!key)continue;
  const entry={...row,title:profileTitle(row,company)};
  if(seen.has(key)){
   const index=seen.get(key),first=profiles[index];
   if(display(first)===display(entry)&&!current(first)&&current(entry)){
    const prior=profileFacts(first.markdown||first.snippet);
    const excerpt=clean(first.markdown||first.snippet||first.description);
    if(!prior.jobs.length&&!first.publicEmail&&!first.publicPhone&&clean(entry.markdown).includes(excerpt))
     profiles[index]=entry;
   }
   continue;
  }
  seen.set(key,profiles.length);profiles.push(entry);
 }
 const atCompany=profiles.filter(row=>namesCompany(row,company)),words=row=>fold(row.title.split(' - ')[0]).split(' ');
 const namesake=name?profiles.filter(row=>!atCompany.includes(row)&&words(row).includes(person[0])&&words(row).includes(person.at(-1))):[];
 return atCompany.length||namesake.length?[...atCompany,...namesake].slice(0,limit):profiles.slice(0,8);
}
