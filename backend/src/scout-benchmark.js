import {scoutRestrictedText} from './scout-primary.js';
import {restoreDirectHeadings} from './website-contact-staff.js';
import {requestPerplexitySearch,PERPLEXITY_SEARCH_PRICE_USD_MICROS as rate} from './perplexity-request.js';
import {fetchDirectPublicPage,requireWorkspaceServiceCredential} from './service-integrations.js';
import {robotsAllow,readRobots} from './company-own-pages.js';
import {publishedDirectoryLinks} from './website-contact-staff.js';
import {managementShortlist} from './website-management.js';
import {divisionCards,divisionLinks} from './scout-divisions.js';
import {roleDirectory} from './scout-role-directory.js';
import {recoverPlainCards} from './scout-plain-cards.js';
import {peopleRows,peopleQueries} from './linkedin-people-search.js';
import {readPublicProfilePeople} from './public-profile-people.js';
import {namedStaff} from './scout-named-staff.js';
import {attachNamedVariants} from './scout-named-variants.js';
import {suggestStaffProfiles} from './scout-staff-review.js';
import {resolveDirectoryMail} from './scout-directory-mail.js';

const D=globalThis.LeadIntelDiscovery;
const cohort=new Map([
 ['aarsleff.com','Per Aarsleff A/S'],['arkil.dk','Arkil'],['lmbyg.dk','LM Byg A/S'],
 ['hs-byg.dk','HS Byg'],['csk.dk','CSK'],['fayard.dk','FAYARD A/S']
]);
const maxRequests=10,limit=2000000;
const deadline=(signal,ms)=>AbortSignal.any([signal,AbortSignal.timeout(ms)]);
const challenged=/please wait while your request is being verified|verify you are human|just a moment\.\.\.|access denied|captcha challenge/i;
export async function freshScout(env,workspaceId,c,credential,{read=fetchDirectPublicPage,robots=readRobots,fetchImpl=fetch}={}){
 const start=Date.now(),signal=AbortSignal.timeout(49000);
 const {domain,company,buyerRoles}=c,pages=[],profiles=[],issues=new Set(),seen=new Set();
 let attempts=0,answered=0,stopped=false,blocked=false,rules;
 const own=value=>{
  try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.hostname.replace(/^www\./,'')===domain;}
  catch{return false;}
 };
 async function search(query,person){
  if(stopped||signal.aborted||attempts>=maxRequests)return [];
  try{
   const response=await requestPerplexitySearch(env,workspaceId,{
    credential,query,signal:deadline(signal,6500),purpose:'buyer_research',
    ...(person?{searchType:'people',maxResults:20}:{domains:[domain],maxResults:10}),
    requireReceipt:r=>{if(r.outcome==='succeeded')answered++;else stopped=true;},
    fetchImpl:(url,opts)=>{
     if(stopped||attempts>=maxRequests||opts.signal.aborted)throw Error('Search closed');
     attempts++;
     return fetchImpl(url,{...opts,redirect:'error'});
    }
   });
   if(!response.ok)throw Error();
   const rows=(await response.json()).results.map(r=>({url:r.url,title:String(r.title||''),markdown:String(r.snippet||''),
    searchProvider:'perplexity',evidenceKind:'search_excerpt',lastUpdated:r.last_updated,extractedAt:new Date().toISOString()}));
   if(!person)return rows.map(r=>r.url).filter(own);
   return peopleRows(rows,person).filter(r=>r.markdown&&D.normalizeLinkedInUrl(r.url));
  }catch{issues.add('Search incomplete');stopped=true;return [];}
 }
 async function visit(url){
  if(signal.aborted||blocked||seen.size>=9||seen.has(url)||!own(url)||!robotsAllow(rules,url))return;
  seen.add(url);
  try{
   const {data}=await read(url,{signal:deadline(signal,7000),contactDocument:/\.pdf($|[?#])/i.test(url),
    allowRedirect:next=>own(next)&&robotsAllow(rules,next)});
   const final=data.metadata.url;
   if(!own(final)||scoutRestrictedText(data.markdown)||scoutRestrictedText(data.metadata.title)||challenged.test(data.markdown.slice(0,1200))){blocked=true;issues.add('Site refused');return;}
   if(!pages.some(p=>p.url===final))pages.push(restoreDirectHeadings({metadata:data.metadata,url:final,title:data.metadata.title,links:data.links||[],markdown:data.markdown,sourceRead:true,extractedAt:new Date().toISOString()}));
  }catch(e){
   if([401,403,429,451].includes(e.status)){blocked=true;issues.add('Site refused');}
   else issues.add('Page unavailable');
  }
 }
 const home='https://'+domain+'/';
 try{rules=await robots(domain,deadline(signal,4500));if(!robotsAllow(rules,home))blocked=true;}
 catch{blocked=true;}
 if(blocked)issues.add('Robots unavailable or restricted');
 await visit(home);
 if(!blocked){
  const indexed=await search('site:'+domain+' kontakt medarbejdere contact management '+buyerRoles[0]);
  const links=[...new Set([...pages.flatMap(p=>publishedDirectoryLinks(p,domain)),...pages.flatMap(p=>p.links).filter(u=>own(u)&&/(?:kontakt|contact)(?:e-os|-us)?\/?$/i.test(u)),...indexed])];
  const staff=links.filter(u=>/kontakt|contact|medarbejder|team|management|ledelse|staff/i.test(u)&&!(/\.pdf/i.test(u)));
  for(const u of staff.slice(0,4)){
   await visit(u);
   if(signal.aborted||Date.now()-start>24000)break;
  }
  for(const u of divisionLinks(pages,c))await visit(u);
  const documents=[...pages.flatMap(p=>p.links),...indexed];
  if(!blocked&&Date.now()-start<21000&&!documents.some(u=>own(u)&&/presentation.*\.pdf/i.test(u))){
   documents.push(...await search('site:'+domain+' filetype:pdf management contact presentation email'));
  }
  const doc=documents.find(u=>own(u)&&/(contact|kontakt|presentation|management|staff|brochure).*\.pdf($|[?#])/i.test(u));
  if(doc&&Date.now()-start<30000)await visit(doc);
 }
 const official=pages.filter(p=>!/\.pdf($|[?#])/i.test(p.url));
 const staff=D.discoverCompanyContacts(official,c,[]);
 for(const parse of [recoverPlainCards,roleDirectory,divisionCards])staff.push(...parse(official,c,staff));
 const rank=rows=>managementShortlist(rows,10,buyerRoles.join(';'));
 c.people=rank(staff).map((p,i)=>({...p,id:p.id||'benchmark-'+i}));
 resolveDirectoryMail(c,pages,Date.now());
 const lookup=async(name,titles=[])=>{
  const person={name,company,titles};
  const queries=peopleQueries(person);
  const rows=await search(queries[0],person);
  if(name&&queries.length>1&&Date.now()-start<37000){
   rows.push(...await search(queries[1],person));
  }
  profiles.push(...rows);
  return rows.map(p=>({...p,sourceRead:true}));
 };
 const updates=await namedStaff(c,pages,{guard:async()=>{},lookup});
 c.people=c.people.map(p=>updates.find(q=>q.name===p.name)||p);
 if(c.people.length<4){
  for(const role of buyerRoles.slice(0,3))await lookup('',[role]);
  const extra=readPublicProfilePeople(profiles,c).people;
  const known=new Set(staff.map(p=>p.name.toLowerCase()));
  c.people.push(...rank(extra.filter(p=>!known.has(p.name.toLowerCase()))).slice(0,10-c.people.length));
 }
 attachNamedVariants(c,[...pages,...profiles],Date.now());
 suggestStaffProfiles(c,[...pages,...profiles],Date.now());
 const people=c.people.filter(p=>p.publicNameUrl).map(p=>{
  const details=D.confirmedBuyerContactData(c,p);
  return {name:p.name,title:p.title,source:p.publicNameUrl,
   email:details.email&&p.publicEmailUrl?[details.email,p.publicEmailUrl,p.directoryMailProof?.document].filter(Boolean):[],
   phone:details.phone&&p.publicPhoneUrl?[details.phone,p.publicPhoneUrl]:[],
   linkedin:p.publicLinkedinUrl||'',verification:D.linkedInVerification(p,c).status};
 });
 if(signal.aborted)issues.add('Deadline');
 if(!people.length)issues.add('No sourced managers');
 return {status:issues.size?'partial':'finished',ms:Date.now()-start,staff:staff.length,people,
  pages:pages.map(p=>p.url),attempts,answered,listMicros:answered*rate,ceilingMicros:attempts*rate,firecrawl:0,issues:[...issues]};
}

// Only the six unversioned reservations from the first production launch can
// be recovered. Keep their full allowance charged. Never unlock a new claim.
const legacy=`json_extract(row_json,'$.status')='reserved'
 AND json_type(row_json,'$.claim') IS NULL
 AND json_extract(row_json,'$.ceilingMicros')=50000
 AND json_extract(row_json,'$.started') BETWEEN '2026-12-26T20:58:23.000Z' AND '2026-12-26T20:58:28.000Z'
 AND updated_at < datetime('now','-5 minutes')`;
export async function benchmark(env,workspaceId,domain,services={}){
 const stmt=(sql,...args)=>env.DB.prepare(sql).bind(workspaceId,...args);
 const rows=async()=>{
  const {results}=await stmt(`SELECT domain,row_json,(${legacy}) AS recoverable FROM scout_benchmarks WHERE workspace_id=?`).all();
  return [...cohort.keys()].map(domain=>{
   const row=results.find(r=>r.domain===domain);
   if(!row)return {domain,status:'ready'};
   const {claim,...report}=JSON.parse(row.row_json);
   return {domain,...report,...(row.recoverable?{status:'ready',previousReservation:report.started}:{})};
  });
 };
 if(domain===null)return rows();
 if(!cohort.has(domain)||!Number.isSafeInteger(rate)||rate<=0||cohort.size*(50000+maxRequests*rate)>limit)throw Error('Invalid benchmark');
 const key=await (services.credential||requireWorkspaceServiceCredential)(env,workspaceId,'perplexity');
 if(!key?.apiKey)throw Error('Missing search connection');
 const started=new Date().toISOString(),claim=crypto.randomUUID();
 const reservation=JSON.stringify({started,claim,status:'reserved',ceilingMicros:rate*maxRequests});
 // The storage trigger also changes a row. Check the returned claim, never
 // the aggregate count of changes. The same predicate gates GET and POST.
 const saved=await stmt(`INSERT INTO scout_benchmarks(workspace_id,domain,row_json) VALUES(?,?,?)
  ON CONFLICT(workspace_id,domain) DO UPDATE SET
   row_json=json_set(excluded.row_json,'$.previousReservation',json(row_json)),updated_at=CURRENT_TIMESTAMP
  WHERE ${legacy} RETURNING row_json`,domain,reservation).first();
 const receipt=JSON.parse(saved?.row_json||'{}');
 if(receipt.claim===claim){
  const buyerRoles=domain==='fayard.dk'?['Head of Procurement','CEO','COO','HR Manager']:[domain==='hs-byg.dk'?'Medejer':'Projektleder','Procurement','CEO','Operations','HR Manager'];
  let report;
  try{report=await freshScout(env,workspaceId,{company:cohort.get(domain),domain,buyerRoles},key,services);}
  catch{report={status:'failed',ceilingMicros:rate*maxRequests};}
  await env.DB.prepare(`UPDATE scout_benchmarks SET row_json=?,updated_at=CURRENT_TIMESTAMP
   WHERE workspace_id=? AND domain=? AND json_extract(row_json,'$.claim')=?`)
   .bind(JSON.stringify({...receipt,...report}),workspaceId,domain,claim).run();
 }
 return rows();
}
