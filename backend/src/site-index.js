// Scout's own search engine (Edgars, 25 Dec 2026): the websites of the companies in a market, saved and searchable.
//
// Until now every search bought its answers from outside and every list opened the same sites again. Here the main pages
// of each company site that a list, a search or a person has met are read once a month and kept with all their words, so
// a question about what a company does, where it works or whom it employs is answered from our own data, at no cost.
//
// Reading is free: our own reader, no AI, no paid provider. robots.txt is followed. A site that refuses us is left alone
// for a month and what we held of it is deleted. Only pages on the company's own address are kept.
//
// It works for any country and trade: what is read is chosen by the kind of page, and what is found by the words asked.
import {fetchDirectPublicPage} from './service-integrations.js';
import {readRobots,robotsAllow,pageLines} from './company-own-pages.js';
import {scoutPublisher} from './scout-primary.js';

const DAY=864e5,RUN_MS=150e3,PAGE_MS=10000,AT_ONCE=4,BODY=20000,LINKS=60;
export const INDEX_SITES_PER_RUN=40,INDEX_PAGES=8;
const AGAIN={read:30,refused:30,failed:3},FORGET_DAYS=90;
const clean=(v,max=300)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,max);
const host=url=>{try{return new URL(url).hostname.replace(/^www\./,'').toLowerCase();}catch{return '';}};
const pathOf=url=>{try{return decodeURIComponent(new URL(url).pathname);}catch{return '';}};
const key=url=>host(url)+pathOf(url).replace(/\/+$/,'').toLowerCase();
const marketKey=value=>clean(value,90).toLowerCase().replaceAll('|','');
const q=(env,text,...v)=>env.SITE_INDEX.prepare(text).bind(...v);
const rows=async statement=>(await statement.all()).results||[];

// Words that name a kind of page, in the languages of the markets served. They never name a trade.
const word=list=>new RegExp('(?:^|[^\\p{L}])(?:'+list+')(?:$|[^\\p{L}])','iu');
const KINDS=[
 ['staff',word('medarbejdere?|ansatte|ledelsen?|kontaktpersoner|medarbeidere|medarbetare|ledning|personal|team|staff|people|management|leadership|mitarbeiter|ansprechpartner|gesch[äa]ftsf[üu]hrung|medewerkers|henkil[öo]st[öo]|yhteyshenkil[öo]t|meeskond|t[öo][öo]tajad|darbinieki|vad[īi]ba|darbuotojai|vadovai|zesp[óo][łl]|equipe|[ée]quipe|equipo|persone')],
 ['contact',word('kontakt(?:a|er|i|ai)?|contact(?:s|o|os|ez)?|contatti|yhteystiedot|find os|impressum|imprint')],
 ['projects',word('referencer?|referanser|referenser|referenzen|references?|referenties|referenssit|projekter|prosjekter|projekte?|projects?|projecten|projektit|projektid|projekti|projektai|cases?|realizacje|projets|r[ée]alisations|proyectos|progetti|kundecases')],
 ['work',word('produkte?r?|products?|producten|productos|prodotti|produits|produkti|produktion|production|tuotteet|tooted|ydelser?|services?|serviceydelser|tjenester|tj[äa]nster|leistungen|leistungsspektrum|diensten|palvelut|teenused|pakalpojumi|paslaugos|us[łl]ugi|oferta|servicios|servizi|prestations|kompetencer?|kompetanse|kompetens(?:er)?|kompetenzen|competenc(?:e|y|ies)|l[øo]sninger|l[öo]sungen|l[öo]sningar|solutions?|capabilities|expertise|practice areas|fagomr[åa]der|specialer|forretningsomr[åa]der|gesch[äa]ftsfelder|hvad vi laver|vi tilbyder|what we do|brancher|industries')],
 ['about',word('om(?: os| oss)?|about(?: us)?|[üu]ber(?:[ -]uns)?|ueber[ -]uns|virksomhed(?:en)?|profil(?:e)?|unternehmen|f[öo]retaget|company|over ons|yritys|meist|par mums|apie mus|o nas|[àa] propos|sobre|chi siamo|historie')]
];
const SKIP=/\.(?:pdf|docx?|xlsx?|zip|jpe?g|png|gif|svg|webp|mp4|ics|vcf)$|\/(?:cart|kurv|checkout|login|wp-admin|wp-content|feed|tag|author|cookie[^/]*|privat[^/]*|datenschutz|privacy[^/]*)(?:\/|$)/i;
export function pageKind(text,url){
 const path=pathOf(url).replace(/[-_/.\d]+/g,' ');
 return KINDS.find(([,test])=>test.test(text)&&text.length<=60)?.[0]||KINDS.find(([,test])=>test.test(path))?.[0]||'other';
}
// Which pages of a site say most about a company: what it makes and does first, then its work for others, who it is,
// its people and where to reach it. A page deeper in the site waits behind the overview of its kind; pages of no known
// kind fill what is left, in the order of the menu, since a menu may simply list the trades.
// A front page in another language (/en, /de-at), told by real language and country codes: "/om-os" is a page.
const LANGUAGE=/^\/?(?:da|dk|en|gb|uk|us|de|at|ch|sv|se|nb|nn|no|fi|nl|be|pl|lv|lt|et|ee|fr|es|it|pt|cs|cz|sk|hu|ro|ru|ua|is)(?:[-_][a-z]{2})?\/?$/i;
const SHARE={work:3,projects:1,about:1,staff:1,contact:1};
export function pagesToRead(home,domain,max=INDEX_PAGES-1){
 const seen=new Set([key(home.url)]),found=[];
 for(const link of pageLines(home.markdown).flatMap(line=>line.links)){
  if(host(link.url)!==domain||/[?]/.test(link.url)||SKIP.test(pathOf(link.url))||seen.has(key(link.url)))continue;
  // A menu points at a language's front page the way it points at a page of its own.
  if(LANGUAGE.test(pathOf(link.url)))continue;
  seen.add(key(link.url));found.push({url:link.url,kind:pageKind(clean(link.text,80),link.url),depth:pathOf(link.url).split('/').filter(Boolean).length,at:found.length});
 }
 const chosen=[],take=(list,n)=>{for(const page of list.slice(0,n))if(chosen.length<max&&!chosen.includes(page))chosen.push(page);};
 const of=kind=>found.filter(page=>page.kind===kind).sort((a,b)=>a.depth-b.depth||a.at-b.at);
 for(const [kind,n] of Object.entries(SHARE))take(of(kind),n);
 take(of('other').filter(page=>page.depth<=2),max);take(of('work').slice(SHARE.work),max);take(of('projects').slice(SHARE.projects),max);
 return chosen.slice(0,max).map(({url,kind})=>({url,kind}));
}
// The text of a page without its addresses and marks. A line that the front page prints too is its menu or footer: it is
// kept once, with the front page.
export function pageText(markdown,skip=null){
 const out=[],own=new Set();
 for(const line of pageLines(markdown)){
  const text=line.text.replace(/!\[[^\]]*\](?:\([^)]*\))?|https?:\/\/\S+|[|>#]+/g,' ').replace(/\s+/g,' ').trim(),id=text.toLowerCase();
  if(!text||own.has(id)||skip?.has(id))continue;own.add(id);out.push(text);
 }
 return {text:out.join('\n').slice(0,BODY),lines:own};
}
// The other companies a site links to: its references, partners and suppliers. Kept as a trail to sites nobody has met.
export function linkedSites(pages,domain){
 const found=new Map();
 for(const page of pages)for(const link of pageLines(page.markdown).flatMap(line=>line.links)){
  const site=host(link.url);if(!site||site===domain||site.endsWith('.'+domain)||found.has(site)||!scoutPublisher('https://'+site+'/'))continue;
  found.set(site,page.kind);if(found.size>=LINKS)return [...found].map(([d,k])=>({d,k}));
 }
 return [...found].map(([d,k])=>({d,k}));
}

const refusedBy=error=>[401,403,451].includes(Number(error?.status));
// One company site: its front page and up to seven more. Always answers.
export async function readSite(domain,{robots=readRobots,read=(url,signal)=>fetchDirectPublicPage(url,{signal,allowRedirect:next=>host(next)===domain})}={}){
 const open=async(rules,url)=>{
  if(!robotsAllow(rules,url))throw Object.assign(new Error('robots.txt'),{status:403});
  const raw=await read(url,AbortSignal.timeout(PAGE_MS)),page=raw?.data||raw,actual=page?.metadata?.url||url;
  if(host(actual)!==domain)throw new Error('moved');
  return {url:actual,title:clean(page?.metadata?.title||page?.title,200),markdown:String(page?.markdown||'')};
 };
 let home,rules,refused=false;
 // Many sites answer only with or only without "www.".
 for(const at of [domain,'www.'+domain]){
  try{rules=await robots(at,AbortSignal.timeout(PAGE_MS));home=await open(rules,'https://'+at+'/');break;}
  catch(error){if(refusedBy(error)){refused=true;break;}}
 }
 if(!home)return {state:refused?'refused':'failed',pages:[]};
 const front=pageText(home.markdown),raw=[{...home,kind:'home'}],pages=[{url:home.url,kind:'home',title:home.title,body:front.text}],seen=new Set([key(home.url)]);
 for(const next of pagesToRead(home,domain)){
  try{
   const page=await open(rules,next.url);if(seen.has(key(page.url)))continue;seen.add(key(page.url));
   const {text}=pageText(page.markdown,front.lines);raw.push({...page,kind:next.kind});
   if(text.length>=20)pages.push({url:page.url,kind:next.kind,title:page.title,body:text});
  }catch(error){if(Number(error?.status)===429||refusedBy(error)&&error.message!=='robots.txt')break;}
 }
 // A front page without words is built by script; without any other page there is nothing to search.
 const kept=pages.filter(page=>page.kind!=='home'||page.body.length>=40);
 return kept.length?{state:'read',title:home.title,pages:kept,links:linkedSites(raw,domain)}:{state:'failed',pages:[]};
}

async function saveSite(env,domain,market,site,now){
 const at=new Date(now).toISOString(),next=new Date(now+AGAIN[site.state]*DAY).toISOString(),markets='|'+market+'|';
 const place="CASE WHEN instr(sites.markets,?2)>0 THEN sites.markets ELSE sites.markets||substr(?2,2) END";
 if(site.state==='failed'){
  // A site that is down today keeps its pages; one that has been silent for three months is forgotten.
  await env.SITE_INDEX.batch([
   q(env,`INSERT INTO sites(domain,markets,state,next_at) VALUES(?1,?2,'failed',?3) ON CONFLICT(domain) DO UPDATE SET markets=${place},state=CASE WHEN sites.pages>0 THEN sites.state ELSE 'failed' END,next_at=?3`,domain,markets,next),
   q(env,'DELETE FROM pages WHERE domain=? AND read_at<?',domain,new Date(now-FORGET_DAYS*DAY).toISOString()),
   q(env,'UPDATE sites SET pages=(SELECT COUNT(*) FROM pages p WHERE p.domain=sites.domain) WHERE domain=?',domain)
  ]);return;
 }
 await env.SITE_INDEX.batch([
  q(env,`INSERT INTO sites(domain,markets,state,title,pages,read_at,next_at,links_json) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)
   ON CONFLICT(domain) DO UPDATE SET markets=${place},state=?3,title=?4,pages=?5,read_at=?6,next_at=?7,links_json=?8`,domain,markets,site.state,site.title||'',site.pages.length,at,next,JSON.stringify(site.links||[])),
  q(env,'DELETE FROM pages WHERE domain=?',domain),
  ...site.pages.map(page=>q(env,'INSERT OR IGNORE INTO pages(domain,kind,url,title,body,read_at) VALUES(?,?,?,?,?,?)',domain,page.kind,page.url,page.title,page.body,at))
 ]);
}

// Refusals that say the address is no company's own site: a directory, a list page, a second address, a closed company.
const NO_SITE="'company_or_website_missing','listed_site_not_found','own_or_reference_site','same_register_entry','known_register_entry','register_inactive'";
// Every few minutes: company sites of the market maps that are not in the engine yet or are due again. Kept companies
// first, then the unread ones, in workspaces that used company lists in the last 45 days.
export async function runSiteIndex(env,{now=Date.now(),limit=INDEX_SITES_PER_RUN,...readers}={}){
 if(!env.SITE_INDEX)return {status:'completed',off:true};
 const at=new Date(now).toISOString(),started=Date.now(),count={read:0,refused:0,unanswered:0,pages:0,unsaved:0};
 const met=await rows(env.DB.prepare(`SELECT m.domain,m.market,MAX(CASE WHEN m.state='graded' THEN 2 WHEN m.state='seen' THEN 1 ELSE 0 END) rank FROM company_market_map m
  WHERE EXISTS(SELECT 1 FROM company_lists l WHERE l.workspace_id=m.workspace_id AND l.updated_at>=datetime(?,'-45 days'))
   AND NOT (m.state='refused' AND COALESCE(json_extract(m.row_json,'$.check'),'') IN (${NO_SITE}))
  GROUP BY m.domain,m.market ORDER BY rank DESC,m.domain LIMIT 20000`).bind(at));
 const known=new Map((await rows(q(env,'SELECT domain,markets,next_at FROM sites'))).map(row=>[row.domain,row])),due=[],taken=new Set();
 for(const {domain,market} of met){
  const row=known.get(domain),place=marketKey(market);if(!place||taken.has(domain)||!scoutPublisher('https://'+domain+'/'))continue;
  if(row&&row.next_at>at&&row.markets.includes('|'+place+'|'))continue;
  taken.add(domain);due.push({domain,market:place,again:row?1:0,only:Boolean(row&&row.next_at>at)});
 }
 // Sites never read before those read a month ago.
 due.sort((a,b)=>a.again-b.again);
 let next=0;
 const batch=due.slice(0,limit);
 await Promise.all(Array.from({length:Math.min(AT_ONCE,batch.length)},async()=>{
  for(let item;Date.now()-started<RUN_MS&&(item=batch[next++]);){
   try{
    // Held already, met now in a second country: its pages are known, only the country is new.
    if(item.only){await q(env,'UPDATE sites SET markets=markets||? WHERE domain=?',item.market+'|',item.domain).run();continue;}
    const site=await readSite(item.domain,readers);await saveSite(env,item.domain,item.market,site,now);
    count[site.state==='failed'?'unanswered':site.state]++;count.pages+=site.pages.length;
   }catch(error){count.unsaved++;console.warn('[site-index] not saved',clean(error?.message||error,200));}
  }
 }));
 return {status:count.unsaved?'partial':'completed',due:due.length,...count};
}

// Small words that stand in every page and ask for nothing.
const STOP=new Set('a an and are as at by for from in is it near of on or that the to who with which what company companies firm firms i og en et er den det de der som til med på af at for ved nær virksomhed virksomheder firma firmaer der die das und mit für von im bei ein eine einer in den dem zu nahe unternehmen firmen och ett med av som för nära företag'.split(' '));
const tokens=text=>String(text||'').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
// One idea of a question, as the search table understands it: any of its words. A word of five letters or more also
// finds its endings and compounds ("stålhal" finds "stålhaller"); several words are looked for side by side.
export function matchFor(words){
 return [...new Set((Array.isArray(words)?words:[words]).flatMap(value=>{const parts=tokens(value);return parts.length?['"'+parts.join(' ')+'"'+(parts.at(-1).length>=5?' *':'')]:[];}))].slice(0,20).join(' OR ');
}
const ideasOf=query=>(Array.isArray(query)?query:tokens(query).filter(t=>t.length>1&&!STOP.has(t))).map(matchFor).filter(Boolean).slice(0,10);

// Companies for a question, the best first. `query` is free text, where each word is an idea, or a list of ideas, each a
// list of words with one meaning. A company is ranked by how many ideas its whole site answers, a rare one counting
// more, then by how well. `only` limits the answer to these sites. Every company comes with the page and words found.
export async function searchSites(env,{query,market='',only=null,limit=30,offset=0}={}){
 const place=marketKey(market),ideas=ideasOf(query);if(!env.SITE_INDEX||!ideas.length||only&&!only.length)return {total:0,companies:[]};
 const scope=only?JSON.stringify(only):null,where=`s.state='read' AND (?1='' OR instr(s.markets,'|'||?1||'|')>0) AND (?2 IS NULL OR s.domain IN (SELECT value FROM json_each(?2)))`;
 const size=(await q(env,`SELECT COUNT(*) n FROM sites s WHERE ${where}`,place,scope).first())?.n||0,companies=new Map();let all=0;
 for(const [at,match] of ideas.entries()){
  const found=await rows(q(env,`WITH hit AS MATERIALIZED (SELECT rowid id,bm25(page_words,4.0,1.0) rank FROM page_words WHERE page_words MATCH ?3)
   SELECT p.domain,MIN(hit.rank) rank,p.id,s.title FROM hit JOIN pages p ON p.id=hit.id JOIN sites s ON s.domain=p.domain WHERE ${where} GROUP BY p.domain`,place,scope,match));
  const weight=Math.log(1+size/(found.length+.5)),best=Math.min(...found.map(row=>row.rank));all+=weight;
  for(const row of found){
   const company=companies.get(row.domain)||{domain:row.domain,title:row.title,score:0,hits:[]};companies.set(row.domain,company);
   company.score+=weight*(.7+.3*(best?row.rank/best:0));company.hits.push({at,id:row.id,match,weight});
  }
 }
 const ranked=[...companies.values()].sort((a,b)=>b.score-a.score||a.domain.localeCompare(b.domain)),page=ranked.slice(offset,offset+limit);
 const shown=await Promise.all(page.map(async company=>({domain:company.domain,title:company.title,score:Math.round(100*company.score/all),ideas:company.hits.map(hit=>hit.at),
  found:(await Promise.all(company.hits.sort((a,b)=>b.weight-a.weight).slice(0,3).map(hit=>q(env,`SELECT p.url,p.kind,p.read_at readAt,snippet(page_words,1,'','','…',18) text FROM page_words JOIN pages p ON p.id=page_words.rowid WHERE page_words MATCH ? AND page_words.rowid=?`,hit.match,hit.id).first()))).filter(Boolean)})));
 return {total:ranked.length,searched:size,companies:shown};
}

// Public pages are shared: what was read for one customer is searchable for all (Edgars, 25 Dec 2026). What a workspace
// made of a company, its score, state and name, comes from its own market map only and is never shown to another.
export async function searchMarket(env,workspaceId,{query,market,limit=30,offset=0}={}){
 const place=marketKey(market),answer=await searchSites(env,{query,market:place,limit,offset});
 if(!answer.companies.length)return answer;
 const own=new Map((await rows(env.DB.prepare('SELECT domain,state,score,row_json FROM company_market_map WHERE workspace_id=? AND market=? AND domain IN (SELECT value FROM json_each(?))').bind(workspaceId,place,JSON.stringify(answer.companies.map(company=>company.domain))))).map(row=>[row.domain,row]));
 return {...answer,companies:answer.companies.map(company=>{const row=own.get(company.domain);let name='';try{name=JSON.parse(row?.row_json||'{}').company||'';}catch{/* the site's own title stands in */}return {...company,company:name||company.title||company.domain,state:row?.state||'new',graded:row?.score??null};})};
}
export async function siteIndexStatus(env){
 if(!env.SITE_INDEX)return {on:false};
 const [sites,pages]=await Promise.all([rows(q(env,'SELECT markets,state,COUNT(*) n,SUM(pages) pages FROM sites GROUP BY markets,state')),q(env,'SELECT COUNT(*) n,COALESCE(SUM(length(body)),0) chars FROM pages').first()]);
 return {on:true,sites,pages:pages?.n||0,characters:pages?.chars||0};
}
