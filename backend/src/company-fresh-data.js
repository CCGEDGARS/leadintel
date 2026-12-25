// Is what we saved still true? (Scout program, task 7; 24 Dec 2026.)
//
// Until now a kept company was read again only when someone asked for it, and a saved person never: on 24 Dec 2026
// 92 of 226 graded Danish companies had been read again, all of them that same day by hand. Every hour a few of the
// companies and people read longest ago are checked again for free: the saved quote on its page, the business register,
// and the person's name and title on the company's own page. No AI, no paid lookup, no search.
//
// Nothing saved is overwritten in silence. A company keeps its row and carries what the check found (a company the
// register lists as closed leaves the ranked list with its old score kept, as the manual check already did). A saved
// person is never changed or removed here: the finding stands beside them, with the page and the day.
import '../../customer/discovery-engine.js';
import '../../customer/company-lists.js';
import {recheckMarketMap} from './company-market-map.js';
import {lookupCompanyFacts} from './company-registry.js';
import {fetchDirectPublicPage} from './service-integrations.js';
import {robotsAllow,readRobots} from './company-own-pages.js';

const D=globalThis.LeadIntelDiscovery,M=globalThis.LeadIntelCompanyLists,DAY=864e5;
// Checked again after three weeks, so that a slow week still ends inside the promised 30 days.
export const FRESH_DAYS=21,COMPANIES_PER_HOUR=12,PEOPLE_SITES_PER_HOUR=10;
const RUN_MS=3e5,PAGE_MS=10000,SHOWN_DAYS=60;
const sql=(env,q,...v)=>env.DB.prepare(q).bind(...v);
const parse=(v,f=null)=>{try{return JSON.parse(v);}catch{return f;}};
const clean=(v,max=200)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,max);
const iso=ms=>new Date(ms).toISOString();
const host=url=>{try{return new URL(url).hostname.replace(/^www\./,'');}catch{return '';}};
// Letters only, so markup, accents and line breaks between a first and a last name do not hide the person.
const letters=v=>String(v||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const holds=(text,part)=>Boolean(part)&&(' '+text+' ').includes(' '+part+' ');
const refused=error=>[401,403].includes(error?.status);

// One polite reader for a run: robots.txt is asked once per site, and a site that said no is not asked again.
export function politeReader({robots=readRobots,read}={}){
 const rules=new Map(),no=new Set();
 return async url=>{
  const site=host(url);if(!site||no.has(site))throw Object.assign(new Error('not opened'),{status:403});
  if(!rules.has(site))rules.set(site,robots(site,AbortSignal.timeout(PAGE_MS)));
  if(!robotsAllow(await rules.get(site),url))throw Object.assign(new Error('robots.txt'),{status:403});
  try{const page=await(read?read(url):fetchDirectPublicPage(url,{signal:AbortSignal.timeout(PAGE_MS)}));return page?.data||page;}
  catch(error){if(refused(error))no.add(site);throw error;}
 };
}

// One company's saved people against the pages they were read on. A name must be missing on two readings, days apart,
// before it is reported: a page can load half, or show another office first.
export async function checkPeople(domain,company,people,{now=Date.now(),old=null,read}={}){
 const at=iso(now),before=new Map((old?.people||[]).map(p=>[letters(p.name)+'|'+p.url,p])),pages=new Map(),row={at,people:[]};
 for(const url of [...new Set(people.map(p=>p.url))].slice(0,6)){
  try{const page=await read(url),markdown=String(page?.markdown||'');if(letters(markdown).length<200)throw new Error('empty');pages.set(url,{markdown,text:letters(markdown)});}
  catch(error){pages.set(url,null);if(refused(error))row.refused=true;}
 }
 for(const person of people){
  const page=pages.get(person.url),was=before.get(letters(person.name)+'|'+person.url),saved={name:person.name,title:person.title,url:person.url};
  if(!page){row.people.push(was&&['gone','title'].includes(was.state)?was:{...saved,state:'unread'});continue;}
  if(!holds(page.text,letters(person.name))){
   row.people.push(was?.state==='gone'?was:was?.state==='missing'?{...saved,state:'gone',since:was.since,found:at}:{...saved,state:'missing',since:at});continue;
  }
  // The title counts as changed only when no part of the saved one is on the page and the reader finds another there.
  const parts=String(person.title||'').split(/\s*[,/|·]\s*/).map(letters).filter(Boolean);
  let title='';
  if(parts.length&&!parts.some(part=>holds(page.text,part))){
   const found=D.discoverCompanyContacts([{url:person.url,markdown:page.markdown,sourceRead:true}],{company,domain,website:'https://'+domain+'/',buyerDiscovery:{}},[]).find(p=>letters(p.publicName||p.name)===letters(person.name));
   title=clean(found?.title,160);
  }
  row.people.push(title&&letters(title)!==letters(person.title)?{...saved,state:'title',now:title,since:was?.state==='title'&&was.now===title?was.since:at,found:was?.state==='title'&&was.now===title?was.found:at}:{...saved,state:'there'});
 }
 return row;
}

// The people of each company's latest finished buyer search, with the page of the company's own site that names them.
const LATEST_PEOPLE=`(SELECT workspace_id,domain,id,updated_at,ROW_NUMBER() OVER (PARTITION BY workspace_id,domain ORDER BY updated_at DESC,id) n FROM buyer_research_jobs
  WHERE status IN ('complete','needs_review') AND json_array_length(COALESCE(json_extract(result_json,'$.people'),'[]'))>0)`;
function savedPeople(rows,domain){
 const own=url=>{const site=host(url);return /^https?:/i.test(String(url||''))&&(site===domain||site.endsWith('.'+domain));},people=new Map();
 for(const r of rows){
  const name=clean(r.name,120),url=[r.name_url,r.email_url,r.phone_url].find(own);
  if(url&&D.hasFullBuyerName(name)&&!people.has(letters(name)))people.set(letters(name),{name,title:clean(r.title,160),url:String(url).split('#')[0]});
 }
 return [...people.values()].slice(0,30);
}

export async function runFreshData(env,{now=Date.now(),companies=COMPANIES_PER_HOUR,sites=PEOPLE_SITES_PER_HOUR,robots,read,registry}={}){
 const cutoff=iso(now-FRESH_DAYS*DAY),active=iso(now-45*DAY),started=Date.now(),reader=politeReader({robots,read}),count={companies:0,changed:0,people:0,sites:0};
 const late=()=>Date.now()-started>RUN_MS;
 const facts=registry||(input=>lookupCompanyFacts(input,{signal:AbortSignal.timeout(12000)}));
 const due=(await sql(env,`SELECT workspace_id,market,COUNT(*) n FROM company_market_map m WHERE state='graded' AND json_extract(row_json,'$.below') IS NULL
  AND COALESCE(json_extract(row_json,'$.recheck.at'),json_extract(row_json,'$.at'),'')<? AND EXISTS(SELECT 1 FROM company_lists l WHERE l.workspace_id=m.workspace_id AND datetime(l.updated_at)>=datetime(?))
  GROUP BY 1,2 ORDER BY MIN(COALESCE(json_extract(row_json,'$.recheck.at'),json_extract(row_json,'$.at'),'')) LIMIT 6`,cutoff,active).all()).results||[];
 // One company at a time: the registers are public services with their own limits.
 for(let at=0;due.length&&count.companies<companies&&!late();at=(at+1)%due.length){
  const place=due[at];if(place.n<=0){if(due.every(p=>p.n<=0))break;continue;}
  place.n--;
  const found=await recheckMarketMap(env,place.workspace_id,place.market,{limit:1,before:cutoff,read:reader,registry:facts,contains:M.quoteOnPage,now:()=>iso(now)});
  if(!found.length){place.n=0;continue;}
  count.companies++;if(['changed','closed'].includes(found[0].verdict))count.changed++;
 }
 const people=(await sql(env,`SELECT j.workspace_id,j.domain,j.id,c.row_json old FROM ${LATEST_PEOPLE} j LEFT JOIN company_people_checks c ON c.workspace_id=j.workspace_id AND c.domain=j.domain
  WHERE j.n=1 AND datetime(j.updated_at)<=datetime(?) AND (c.next_at IS NULL OR c.next_at<=?) AND EXISTS(SELECT 1 FROM company_lists l WHERE l.workspace_id=j.workspace_id AND datetime(l.updated_at)>=datetime(?))
  ORDER BY c.next_at IS NOT NULL,c.next_at,j.updated_at LIMIT ?`,iso(now-DAY),iso(now),active,sites).all()).results||[];
 for(const item of people){
  if(late())break;
  const rows=(await sql(env,`SELECT json_extract(p.value,'$.name') name,json_extract(p.value,'$.title') title,json_extract(p.value,'$.publicNameUrl') name_url,json_extract(p.value,'$.publicEmailUrl') email_url,json_extract(p.value,'$.publicPhoneUrl') phone_url,
   COALESCE(json_extract(p.value,'$.organization'),'') company FROM buyer_research_jobs j,json_each(j.result_json,'$.people') p WHERE j.id=? AND j.workspace_id=? LIMIT 60`,item.id,item.workspace_id).all()).results||[];
  const row=await checkPeople(item.domain,clean(rows[0]?.company,160)||item.domain,savedPeople(rows,item.domain),{now,old:parse(item.old),read:reader});
  // A first miss is looked at again two days later; a site that refuses is left alone for a month.
  const next=now+(row.refused?30:row.people.some(p=>p.state==='missing')?2:row.people.some(p=>p.state==='unread')?7:FRESH_DAYS)*DAY;
  count.sites++;count.people+=row.people.length;
  try{await sql(env,`INSERT INTO company_people_checks(workspace_id,domain,next_at,row_json) VALUES(?,?,?,?)
   ON CONFLICT(workspace_id,domain) DO UPDATE SET next_at=excluded.next_at,row_json=excluded.row_json,updated_at=CURRENT_TIMESTAMP`,item.workspace_id,item.domain,iso(next),JSON.stringify(row)).run();}
  catch(error){count.unsaved=(count.unsaved||0)+1;console.warn('[fresh-data] not saved',clean(error?.message||error));}
 }
 return {status:'completed',...count};
}

// What the checks found in one country, the newest first. Read only.
export async function freshData(env,workspaceId,market,{now=Date.now()}={}){
 const key=clean(market,90).toLowerCase(),since=iso(now-SHOWN_DAYS*DAY),month=iso(now-30*DAY),changes=[];
 const totals=await sql(env,`SELECT COUNT(*) total,SUM(MAX(COALESCE(json_extract(row_json,'$.recheck.at'),''),COALESCE(json_extract(row_json,'$.at'),''))>=?) checked FROM company_market_map
  WHERE workspace_id=? AND market=? AND state='graded' AND json_extract(row_json,'$.below') IS NULL`,month,workspaceId,key).first();
 const rows=(await sql(env,`SELECT domain,json_extract(row_json,'$.company') company,json_extract(row_json,'$.recheck.verdict') verdict,json_extract(row_json,'$.recheck.at') at,json_extract(row_json,'$.recheck.registerLabel') label FROM company_market_map
  WHERE workspace_id=? AND market=? AND json_extract(row_json,'$.recheck.verdict') IN ('changed','closed') AND json_extract(row_json,'$.recheck.at')>=? ORDER BY at DESC LIMIT 20`,workspaceId,key,since).all()).results||[];
 for(const r of rows)changes.push({kind:r.verdict==='closed'?'company_closed':'proof_changed',domain:r.domain,company:clean(r.company)||r.domain,at:r.at,...(r.label?{label:clean(r.label,80)}:{})});
 // A company with saved people may not be on this workspace's map; it is then shown whatever the country.
 const checks=(await sql(env,`SELECT c.domain,c.row_json,(SELECT json_extract(m.row_json,'$.company') FROM company_market_map m WHERE m.workspace_id=c.workspace_id AND m.domain=c.domain LIMIT 1) company FROM company_people_checks c
  WHERE c.workspace_id=? AND (EXISTS(SELECT 1 FROM company_market_map m WHERE m.workspace_id=c.workspace_id AND m.domain=c.domain AND m.market=?) OR NOT EXISTS(SELECT 1 FROM company_market_map m WHERE m.workspace_id=c.workspace_id AND m.domain=c.domain)) LIMIT 500`,workspaceId,key).all()).results||[];
 const people={checked:0,there:0};
 for(const c of checks){
  const row=parse(c.row_json,{});
  for(const p of row.people||[]){
   if(p.state==='unread')continue;people.checked++;if(p.state==='there')people.there++;
   if(['gone','title'].includes(p.state)&&p.found>=since)changes.push({kind:p.state==='gone'?'person_gone':'title_changed',domain:c.domain,company:clean(c.company)||c.domain,person:clean(p.name,120),title:clean(p.title,160),...(p.now?{now:clean(p.now,160)}:{}),at:p.found,url:/^https?:\/\//i.test(p.url||'')?p.url:''});
  }
 }
 changes.sort((a,b)=>String(b.at).localeCompare(String(a.at)));
 return {market:key,companies:{total:totals?.total||0,checked:totals?.checked||0},people,changes:changes.slice(0,12),more:Math.max(0,changes.length-12)};
}
