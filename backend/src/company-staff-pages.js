// The staff and contact pages of kept companies, read before anyone searches for buyers there (Edgars, 25 Dec 2026).
//
// On 25 Dec 2026 only 11 of 229 companies scored 80 or more had been read for people. A buyer search could already
// start from a page an earlier search of the same company had saved, but nothing read those pages in advance.
//
// Every hour a few kept companies are read the way a buyer search reads their own site: start page, staff pages,
// contact pages, at most six. A buyer search takes such a page for 30 days, with the day it was read, instead of
// opening the site again. robots.txt is followed and a site that refuses us (401, 403) is left alone for a month.
//
// The reading is free. Firecrawl reads what our own reader cannot open, only for a workspace whose owner allowed a
// number of credits (SAVED_PAGES_FIRECRAWL, "workspace:credits"), and stops when that number is used.
import '../../customer/discovery-engine.js';
import '../../customer/company-dossier.js';
import {PAGE_READER_VERSION,readCompanyPage} from './service-integrations.js';
import {politeReader} from './company-fresh-data.js';
import {runStaffAiTest} from './company-staff-ai.js';

const D=globalThis.LeadIntelDiscovery,C=globalThis.LeadIntelCompanyDossier,DAY=864e5;
// Raised when the page reader reads names or titles better: the people of every saved company are then read again from its
// saved pages, without opening a site.
export const STAFF_PEOPLE_VERSION=13;
export const STAFF_SITES_PER_HOUR=40,STAFF_PAGES_PER_SITE=6,STAFF_PAGE_DAYS=30;
// Two sites at once: the hourly run shares its connections. A site is read again before its pages are too old to use.
const AT_ONCE=2,RUN_MS=3e5,SITE_MS=60000,PAGE_CHARS=60000,AGAIN_DAYS=25;
// One paid reading sends to Firecrawl twice at most: the first reading and one second look (readCompanyPage), a credit each.
const PAID_READ_MOST=2;
const sql=(env,q,...v)=>env.DB.prepare(q).bind(...v);
const parse=(v,f=null)=>{try{return JSON.parse(v);}catch{return f;}};
const clean=(v,max=200)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,max);

async function pack(value){
 const buffer=new Uint8Array(await new Response(new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());let raw='';
 for(let i=0;i<buffer.length;i+=0x8000)raw+=String.fromCharCode(...buffer.subarray(i,i+0x8000));
 return btoa(raw);
}
async function unpack(text){
 const raw=atob(text),buffer=Uint8Array.from(raw,c=>c.charCodeAt(0));
 return JSON.parse(await new Response(new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
}

export function firecrawlAllowance(env,workspaceId){
 const entry=String(env.SAVED_PAGES_FIRECRAWL||'').split(',').map(v=>v.trim().split(':')).find(([id])=>id===workspaceId);
 return Math.max(0,Math.floor(Number(entry?.[1])||0));
}

// A site can print a hundred people and thirty are kept: who buys first, then who leads the company or its production,
// then other managers. "CEO" and "CFO" on their own are no management title to the page reader, so they are named here.
const rank=person=>D.namesPurchasing(person)?0:D.isExecutiveBuyer(person)||D.buyerFunction(person.title)==='Operations'?1:D.managementTitle(person.title)||/\bC[A-Z]O\b/.test(person.title)?2:3;

// One company, read by the same route a buyer search follows on the company's own site.
export async function readStaffPages(company,{now=Date.now(),read}={}){
 const pages=[],candidate=asCandidate(company);
 let refused=false;
 const readPage=async url=>{
  try{
   const result=await read(url),page=result?.data||result,actual=C.url(page?.url||page?.metadata?.sourceURL||url),markdown=D.withoutInlineData(String(page?.markdown||'')).slice(0,PAGE_CHARS);
   const saved={url:actual,markdown,links:(page?.links||[]).slice(0,100),metadata:{sourceURL:actual,statusCode:200,source:page?.metadata?.source||'direct-fallback'},sourceRead:true,extractedAt:new Date(now).toISOString(),readerVersion:PAGE_READER_VERSION};
   if(markdown.trim().length>=40&&D.canonicalDomain(actual)===company.domain)pages.push({asked:C.url(url),...saved});
   return saved;
  }catch(error){if([401,403].includes(error?.status))refused=true;throw error;}
 };
 await D.runOfficialContactResearch(candidate,{rows:[],search:async()=>[],readPage,siteOnly:true,peopleFirst:true,maxPages:STAFF_PAGES_PER_SITE,maxDurationMs:SITE_MS}).catch(()=>{});
 return {status:pages.length?'read':refused?'refused':'failed',at:new Date(now).toISOString(),pages,...peopleOn(pages,company)};
}
// Whether a page of the company prints the people it should: asked for its staff and contact pages, until one of them has
// named somebody, and for at most SECOND_READS pages of one company. See readCompanyPage.
const SECOND_READS=3;
export function peopleCheck(candidate){
 let found=false,again=0;
 return url=>{
  let asked=false;
  return page=>{
   let path='';try{path=new URL(url).pathname;}catch{}
   if(D.canonicalDomain(url)!==candidate.domain||!(D.localStaffPath(path)||D.localContactPath(path)))return true;
   const people=D.discoverCompanyContacts([{url,markdown:String(page?.markdown||''),links:page?.links||[],metadata:{sourceURL:url,statusCode:200},sourceRead:true}],candidate,[]).length;
   if(people)return found=true;
   if(asked)return false;
   asked=true;return found||again++>=SECOND_READS;
  };
 };
}
const asCandidate=company=>({company:company.company||company.domain,domain:company.domain,website:'https://'+company.domain+'/',market:company.market||'',people:[],buyerDiscovery:{}});
function peopleOn(pages,company){
 const people=pages.length?D.discoverCompanyContacts(pages.map(({asked,...page})=>page),asCandidate(company),[]):[];
 return {v:STAFF_PEOPLE_VERSION,people:[...people].sort((a,b)=>rank(a)-rank(b)).slice(0,30).map(p=>({name:clean(p.publicName||p.name,120),title:clean(p.title,160),url:p.publicNameUrl||''})),purchasing:people.filter(D.namesPurchasing).length};
}
const nextRead=(status,now)=>new Date(now+(status==='refused'?30:status==='failed'?3:AGAIN_DAYS)*DAY).toISOString();

// Saved pages read again by today's reader. The pages, their date and the credits stay as they are. A company where still
// nobody is found gets its site opened once more: today's reader may also choose better pages there.
async function readPeopleAgain(env,limit,at){
 const rows=(await sql(env,`SELECT p.workspace_id,p.domain,p.row_json row,m.market,json_extract(m.row_json,'$.company') company FROM company_staff_pages p
  LEFT JOIN company_market_map m ON m.workspace_id=p.workspace_id AND m.domain=p.domain
  WHERE COALESCE(json_extract(p.row_json,'$.v'),1)<? AND json_extract(p.row_json,'$.pages')<>'' GROUP BY p.workspace_id,p.domain LIMIT ?`,STAFF_PEOPLE_VERSION,limit).all()).results||[];
 let done=0;
 for(const item of rows){
  const saved=parse(item.row);if(!saved)continue;
  try{
   const found=peopleOn(await unpack(saved.pages),item);
   await sql(env,'UPDATE company_staff_pages SET row_json=?,next_at=CASE WHEN ? THEN next_at ELSE ? END WHERE workspace_id=? AND domain=? AND row_json=?',JSON.stringify({...saved,...found}),found.people.length?1:0,at,item.workspace_id,item.domain,item.row).run();done++;
  }
  catch(error){console.warn('[staff-pages] people not read again',clean(error?.message||error));}
 }
 return done;
}

export async function runStaffPages(env,{now=Date.now(),limit=STAFF_SITES_PER_HOUR,robots,readFree=(url,workspaceId,enough)=>readCompanyPage(env,workspaceId,url,{enough,free:true,purpose:'saved_staff_pages',stopOnRefusal:true}),readPaid=(workspaceId,url,enough)=>readCompanyPage(env,workspaceId,url,{enough,purpose:'saved_staff_pages',stopOnRefusal:true,traceUsage:true})}={}){
 const at=new Date(now).toISOString(),started=Date.now(),count={},left=new Map();
 const again=await readPeopleAgain(env,limit*2,at);if(again)count.readAgain=again;
 // Never read before read again; the country with the most kept companies first, then the best score.
 const due=(await sql(env,`SELECT m.workspace_id,m.domain,m.market,MAX(m.score) score,json_extract(m.row_json,'$.company') company,p.row_json old,
   (SELECT COUNT(*) FROM company_market_map n WHERE n.workspace_id=m.workspace_id AND n.market=m.market AND n.state='graded' AND n.score>=80) size
  FROM company_market_map m LEFT JOIN company_staff_pages p ON p.workspace_id=m.workspace_id AND p.domain=m.domain
  WHERE m.state='graded' AND m.score>=80 AND (p.next_at IS NULL OR p.next_at<=?) AND EXISTS(SELECT 1 FROM company_lists l WHERE l.workspace_id=m.workspace_id AND l.updated_at>=datetime(?,'-45 days'))
  GROUP BY m.workspace_id,m.domain ORDER BY p.next_at IS NOT NULL,size DESC,score DESC,m.domain LIMIT ?`,at,at,limit).all()).results||[];
 for(const id of new Set(due.map(item=>item.workspace_id))){
  const allowed=firecrawlAllowance(env,id);if(!allowed)continue;
  const used=(await sql(env,'SELECT COALESCE(SUM(credits),0) n FROM company_staff_pages WHERE workspace_id=?',id).first())?.n||0;
  left.set(id,allowed-used);
 }
 let next=0;
 await Promise.all(Array.from({length:Math.min(AT_ONCE,due.length)},async()=>{
  for(let item;Date.now()-started<RUN_MS&&(item=due[next++]);){
   let credits=0;
   const sent=trace=>(trace||[]).filter(e=>e.provider==='firecrawl'&&e.sent).reduce((sum,e)=>sum+(e.reportedCredits??1),0);
   // The most one paid reading can cost is taken off the allowance before it is sent and what it did not use is given
   // back after. Counting only afterwards let two sites that read at once both see the last credit and both spend it.
   const enough=peopleCheck(asCandidate(item)),read=politeReader({...(robots?{robots}:{}),read:async url=>{
    const id=item.workspace_id;
    if(!((left.get(id)||0)>=PAID_READ_MOST))return readFree(url,id,enough(url));
    left.set(id,left.get(id)-PAID_READ_MOST);
    let used=0;
    try{const result=await readPaid(id,url,enough(url));used=sent(result.researchTrace);return result;}
    catch(error){used=sent(error?.researchTrace);throw error;}
    finally{credits+=used;left.set(id,left.get(id)+PAID_READ_MOST-used);}
   }});
   const row=await readStaffPages(item,{now,read}),old=parse(item.old);
   // A site that does not answer today keeps the pages of last time; their own date decides how long they are used.
   const kept=row.status==='failed'&&old?.pages?{...old,status:'stale'}:{...row,pages:row.pages.length?await pack(row.pages):'',...(old?.aiRead?{aiRead:old.aiRead}:{})};
   count[row.status==='failed'?'unanswered':row.status]=(count[row.status==='failed'?'unanswered':row.status]||0)+1;count.credits=(count.credits||0)+credits;
   try{await sql(env,`INSERT INTO company_staff_pages(workspace_id,domain,next_at,credits,row_json) VALUES(?,?,?,?,?)
    ON CONFLICT(workspace_id,domain) DO UPDATE SET next_at=excluded.next_at,credits=company_staff_pages.credits+excluded.credits,row_json=excluded.row_json,updated_at=CURRENT_TIMESTAMP`,item.workspace_id,item.domain,nextRead(row.status,now),credits,JSON.stringify(kept)).run();}
   catch(error){count.unsaved=(count.unsaved||0)+1;console.warn('[staff-pages] not saved',clean(error?.message||error));}
  }
 }));
 if(env.STAFF_AI_TEST)count.ai=await runStaffAiTest(env,{now,version:STAFF_PEOPLE_VERSION,unpack}).catch(error=>{console.warn('[staff-pages] AI test',clean(error?.message||error));return 'failed';});
 return {status:count.unsaved?'partial':'completed',due:due.length,...count};
}

// Who buys and who leads at these companies, as their own pages print it: shown before anyone pays for a search (Edgars,
// 25 Dec 2026). Name, title and page only, with the day the page was read. A page too old for a search is not shown.
export async function printedManagers(env,workspaceId,domains,now=Date.now()){
 const found=new Map();if(!domains.length)return found;
 try{
  const rows=(await sql(env,"SELECT domain,json_extract(row_json,'$.at') at,json_extract(row_json,'$.people') people FROM company_staff_pages WHERE workspace_id=? AND domain IN (SELECT value FROM json_each(?))",workspaceId,JSON.stringify(domains)).all()).results||[];
  for(const row of rows){
   const age=now-Date.parse(row.at),named=(parse(row.people,[])||[]).map(p=>({...p,title:D.buyerDisplayTitle(p?.title)})).filter(p=>D.hasFullBuyerName(p.name)&&p.title&&/^https?:\/\//i.test(p.url||''));
   if(!(age>=0&&age<=STAFF_PAGE_DAYS*DAY)||!named.length)continue;
   const managers=named.filter(p=>rank(p)<3);
   found.set(row.domain,{readAt:row.at,people:managers.slice(0,4).map(p=>({name:p.name,title:p.title,url:p.url,...(D.namesPurchasing(p)?{purchasing:true}:{})})),more:named.length-Math.min(4,managers.length)});
  }
 }catch(error){console.warn('[staff-pages] managers not shown',clean(error?.message||error));}
 return found;
}

// The saved pages of one company for a buyer search, by address. Empty when none is young enough.
export async function savedStaffPages(env,workspaceId,domain,now=Date.now()){
 const found=new Map();
 try{
  const row=parse((await sql(env,'SELECT row_json FROM company_staff_pages WHERE workspace_id=? AND domain=?',workspaceId,domain).first())?.row_json);
  for(const {asked,...page} of row?.pages?await unpack(row.pages):[]){
   const age=now-Date.parse(page.extractedAt);
   if(page.readerVersion!==PAGE_READER_VERSION||!(age>=0&&age<=STAFF_PAGE_DAYS*DAY))continue;
   for(const key of [asked,page.url])if(key&&!found.has(key))found.set(key,page);
  }
 }catch(error){console.warn('[staff-pages] not used',clean(error?.message||error));}
 return found;
}
