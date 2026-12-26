import {TASK_BODY_SQL} from './buyer-task-retention.js';
import {scoutPublisher,scoutRestrictedText} from './scout-primary.js';
import {scoutEmployerPage} from './scout-buyer-evidence.js';
import {routeKind} from './scout-recovery.js';

export const germanMarket=c=>/^(?:de|deutschland|germany)$/i.test(c.market);
const fixed={
 association:'https://bauforumstahl.de/sitemap.xml',
 exhibition:'https://www.schweissen-schneiden.com/fuegen-trennen-beschichten/ausstellerliste/'
};
const paths={
 association:/^\/partner\/[\w-]+\/?$/,
 exhibition:/^\/fuegen-trennen-beschichten\/ausstellerliste\/detail\/[\w-]+\/?$/,
 project:/^\/meldungen\/Meldungen-[\w.-]+\.html$/,
 press:/^\/pm\/\d+\/\d+\/?$/
};
const slug=s=>String(s).toLowerCase().replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/ß/g,'ss').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const cache=new Map();
const brand=c=>String(c.company||'').replace(/\s+(?:gmbh(?:\s*&\s*co\.?\s*kg)?|ag|kg|se|ug)$/i,'').replace(/[^\p{L}\d -]/gu,' ').replace(/\s+/g,' ').trim().slice(0,90);
const challenge=t=>scoutRestrictedText(t)||/^(?:one moment|access denied|just a moment)|please complete the following challenge/i.test(t.trim());
const safe=u=>scoutPublisher(u)&&!/[?#]/.test(u)&&u.length<=350;

async function catalogue(kind,c,fetchPage,signal){
 const term=brand(c);
 if(term.length<4||!/[\p{L}]/u.test(term))return [];
 const url=fixed[kind]||(kind==='project'?'https://www.baunetz.de/suche.html?query=':'https://www.presseportal.de/suche/')+encodeURIComponent(term);
 const origin=new URL(url).origin;
 let links=cache.get(kind)?.until>Date.now()?cache.get(kind).links:null;
 if(!links){
  const {data}=await fetchPage(url,{signal,allowRedirect:u=>u===url});
  if(data?.metadata?.sourceURL!==url||!data.markdown||challenge(data.markdown)||!Array.isArray(data.links))throw Error('Index not readable');
  links=[...new Set(data.links.filter(u=>typeof u==='string'&&safe(u)&&new URL(u).origin===origin&&paths[kind].test(new URL(u).pathname)))].slice(0,500);
  // Some publishers return recent unrelated stories even for empty
  // searches. Require the company in the story text, outside search chrome.
  if(kind==='press'){
   const lines=data.markdown.split('\n'),key=slug(term);
   links=links.filter(link=>lines.some((line,i)=>line.includes(link)&&
    slug(lines.slice(i,i+4).join(' ').replace(/https?:\/\/[^ )]+/g,'')).includes(key)));
  }
  if(kind==='project'&&!/\b[1-9]\d* Treffer/i.test(data.markdown))links=[];
  if(fixed[kind]){
   if(!links.length)throw Error('No directory paths');
   // Only public paths from fixed directories are shared. Queries and
   // their results stay in the job that requested them.
   cache.set(kind,{until:Date.now()+600000,links});
  }else if(!links.length&&!/keine (?:treffer|ergebnisse|meldungen)|0 treffer|suche im presseportal|ergebnis der suchanfrage|ergebnis der suche|offizielle news zu/i.test(data.markdown))throw Error('Unrecognized result');
 }
 if(!fixed[kind])return links.slice(0,3);
 const prefix=slug(term);
 return links.filter(u=>{
  const id=new URL(u).pathname.split('/').filter(Boolean).pop();
  return id===prefix||id.startsWith(prefix+'-');
 }).slice(0,2);
}

export async function germanSources(c,{offers,task,signal,fetchPage,interrupt,awards=tenderAwards,recent=new Map()}){
 const kinds=/steel|metalwork|metal fabrication|welding|stahl|metall|schwei/i.test(String(offers))?
  ['association','exhibition','tender','project','press']:['tender','project','press'];
 const results=await Promise.allSettled(kinds.map(kind=>task('search','Free public index | DE | '+kind,async()=>{
  signal.throwIfAborted();
  const saved=recent.get('Free public index | DE | '+kind);
  if(saved)return {...saved,reused:true};
  const timer=AbortSignal.any([signal,AbortSignal.timeout(2500)]);
  const links=kind==='tender'?await awards(c,timer):await catalogue(kind,c,fetchPage,timer);
  return {links,checked:Date.now()};
 })));
 const checks={},links=[];
 for(const [i,result] of results.entries()){
  if(result.status==='rejected'){
   if(interrupt(result.reason))throw result.reason;
   checks[kinds[i]]='unavailable';
  }else{
   checks[kinds[i]]=result.value.links.length?'routes':'empty';
   links.push(...result.value.links);
  }
 }
 return {checks,links};
}

// The map is a source of navigation only. No XML is eligible for contact
// evidence. Follow at most one same-origin, explicitly listed child map.
export async function directoryMap(c,home,fetchPage,signal){
 const u=new URL(home.url);
 if(!scoutEmployerPage(u.href,c.domain)||home.scoutHold==='publisher_refused'||!home.sourceRead&&!home.navigationOnly)return [];
 const same=url=>safe(url)&&new URL(url).origin===u.origin&&/\/[^/]*sitemap[^/]*\.xml$/i.test(new URL(url).pathname);
 const published=(home.links||[]).map(l=>l?.url||l).find(same);
 let url=published||u.origin+'/sitemap.xml';
 for(let depth=0;depth<2;depth++){
  signal.throwIfAborted();
  const {data}=await fetchPage(url,{signal,allowRedirect:same});
  if(!same(data?.metadata?.sourceURL)||!Array.isArray(data.links)||!data.markdown?.startsWith('# Sitemap\n'))return [];
  const paths=data.links.filter(x=>safe(x)&&new URL(x).origin===u.origin);
  const routes=paths.filter(x=>routeKind(x)&&!/(?:archiv|karriere|jobs?|stellen|presse|blog|news|20\d\d)\b/i.test(new URL(x).pathname));
  if(routes.length)return [...new Set(routes)].sort((a,b)=>rank(a)-rank(b)).slice(0,4);
  const child=paths.find(x=>same(x)&&/(?:page|seiten|content|kontakt)/i.test(new URL(x).pathname));
  if(!child||child===url)break;
  url=child;
 }
 return [];
}
function rank(url){return {procurement:0,staff:1,contact:2}[routeKind(url)]??3;}

// TED's search operation uses POST for a read-only query. No credentials,
// names of individuals, workspace information or offer text are sent.
export async function tenderAwards(c,signal,request=fetch,now=Date.now()){
 const company=String(c.company||'').trim();
 if(!/^[\p{L}\p{N} &.'’/-]{4,110}$/u.test(company))throw Error('Unsupported company label');
 const date=new Date(now-365*86400000).toISOString().slice(0,10).replaceAll('-','');
 const query='winner-name = "'+company+'" AND publication-date >= '+date;
 const r=await request('https://api.ted.europa.eu/v3/notices/search',{method:'POST',redirect:'error',signal,
  headers:{'Content-Type':'application/json'},body:JSON.stringify({query,fields:['publication-number','publication-date'],limit:3,page:1,scope:'ALL'})});
 if(!r.ok||Number(r.headers.get('content-length'))>250000)throw Error('Award search unavailable');
 const data=await r.json();
 if(data?.timedOut||!Array.isArray(data?.notices)||!Number.isInteger(data.totalNoticeCount))throw Error('Incomplete award search');
 const links=data.notices.slice(0,3).flatMap(n=>{
  const id=n?.['publication-number'];
  return typeof id==='string'&&/^\d{1,8}-20\d\d$/.test(id)?['https://ted.europa.eu/de/notice/'+id+'/html']:[];
 });
 if(data.totalNoticeCount&&!links.length)throw Error('Invalid award response');
 return links;
}

// Reuse only navigation, including real empty results. Bound by original
// check time, same workspace, employer and language. Never reuse names.
export async function recentNavigation(db,row,candidate,now=Date.now()){
 const paths=new Map();
 if(!candidate.crmId||!row.workspace_id||candidate.domain!==row.domain||!germanMarket(candidate))return paths;
 const prior=await db.prepare(`SELECT t.request_value,${TASK_BODY_SQL} result_json FROM buyer_research_tasks t
 JOIN buyer_research_jobs j ON j.id=t.job_id
 WHERE j.workspace_id=? AND j.domain=? AND j.id<>? AND j.status IN ('complete','needs_review')
 AND j.updated_at BETWEEN datetime('now','-10 minutes') AND CURRENT_TIMESTAMP
 AND json_extract(j.input_json,'$.candidate.crmId')=? AND json_extract(j.input_json,'$.candidate.company')=?
 AND json_extract(j.input_json,'$.candidate.market')=? AND t.kind='search' AND t.status='complete'
 AND t.request_value LIKE 'Free public index | DE | %' ORDER BY t.updated_at DESC LIMIT 20`)
 .bind(row.workspace_id,row.domain,row.id,candidate.crmId,candidate.company,candidate.market).all();
 for(const r of prior.results){
  try{
   const {links,checked}=JSON.parse(r.result_json);
   if(!paths.has(r.request_value)&&Number.isSafeInteger(checked)&&now>=checked&&now-checked<600000&&Array.isArray(links)&&links.length<=3&&links.every(safe))
    paths.set(r.request_value,{links,checked});
  }catch{}
 }
 return paths;
}
