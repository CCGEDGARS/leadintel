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
import {countryDomain} from './company-market-map.js';

const DAY=864e5,RUN_MS=150e3,PAGE_MS=10000,AT_ONCE=4,BODY=20000,LINKS=60;
export const INDEX_SITES_PER_RUN=40,INDEX_PAGES=8;
// How many sites have their links followed in one run, and how many sites may name an address before it is taken for
// something every site links to: an agency, an authority, a portal.
export const FOLLOWED_PER_RUN=300,NAMED_BY=3;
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

// Following links (26 Dec 2026). The engine held only sites a list or a search had already met, so a question to it
// could name no company that was new. The 1,001 Danish sites read by then linked to 782 Danish addresses nobody had
// met: customers named in references, partners, suppliers. They are read like the others, for free, and the words on
// their pages say which are companies of the kind asked for.
// Only sites of the market maps are followed, so the engine grows one step around what customers found and not across
// the whole web. An address is taken for the country of the site that names it when it carries that country's ending,
// and it must be a plain address (name.dk): a sub-address is a service, a shop or a login.
const plainIn=(site,ending)=>{if(!ending||!site.endsWith('.'+ending))return false;const name=site.slice(0,-ending.length-1).replace(/\.(?:co|com)$/,'');return Boolean(name)&&!name.includes('.');};
const noCompanySites=async(env,at)=>new Set((await rows(env.DB.prepare(`SELECT DISTINCT m.domain FROM company_market_map m WHERE m.state='refused' AND COALESCE(json_extract(m.row_json,'$.check'),'') IN (${NO_SITE})
  AND EXISTS(SELECT 1 FROM company_lists l WHERE l.workspace_id=m.workspace_id AND l.updated_at>=datetime(?,'-45 days')) LIMIT 20000`).bind(at))).map(row=>row.domain));
async function followLinks(env,{inMap,known,never,at}){
 const sources=await rows(q(env,"SELECT domain,markets,links_json FROM sites WHERE state='read' AND (followed_at IS NULL OR followed_at<=read_at) ORDER BY read_at,domain LIMIT ?",FOLLOWED_PER_RUN));
 if(!sources.length)return {followed:0,found:0};
 // A found address stays counted after it is read: an agency met through one site first is named by many later.
 const counted=new Set((await rows(q(env,'SELECT domain FROM found_sites LIMIT 50000'))).map(row=>row.domain));
 const endings=new Map(),ending=market=>{if(!endings.has(market))endings.set(market,countryDomain(market));return endings.get(market);},found=new Map();
 for(const source of sources){
  if(!inMap.has(source.domain))continue;
  const places=source.markets.split('|').filter(Boolean);let links=[];try{links=JSON.parse(source.links_json)||[];}catch{/* no trail */}
  for(const link of links){
   const site=clean(link?.d,120).toLowerCase(),market=places.find(place=>plainIn(site,ending(place)));
   if(!market||known.has(site)&&!counted.has(site)||never.has(site)||!scoutPublisher('https://'+site+'/'))continue;
   if(!found.has(site))found.set(site,{market,by:new Set()});found.get(site).by.add(source.domain);
  }
 }
 const save=[...found].flatMap(([site,{market,by}])=>[...by].map(source=>q(env,`INSERT INTO found_sites(domain,market,sources_json,found_at) VALUES(?1,?2,json_array(?3),?4)
  ON CONFLICT(domain) DO UPDATE SET sources_json=json_insert(found_sites.sources_json,'$[#]',?3)
  WHERE json_array_length(found_sites.sources_json)<8 AND NOT EXISTS(SELECT 1 FROM json_each(found_sites.sources_json) WHERE value=?3)`,site,market,source,at)));
 save.push(q(env,'UPDATE sites SET followed_at=?1 WHERE domain IN (SELECT value FROM json_each(?2))',at,JSON.stringify(sources.map(source=>source.domain))));
 for(let i=0;i<save.length;i+=80)await env.SITE_INDEX.batch(save.slice(i,i+80));
 return {followed:sources.length,found:found.size};
}

// Refusals that say the address is no company's own site: a directory, a list page, a second address, a closed company.
// These are facts about the address, the same for every customer. A seller's own site or its reference customer
// (own_or_reference_site) is not one of them: it is a real company that only this seller must not be offered, and its
// own market map already keeps it from that seller (unmetSites). Until 26 Dec 2026 it stood in this list, so one
// workspace's reference customers were never read for any other workspace.
const NO_SITE="'company_or_website_missing','listed_site_not_found','same_register_entry','known_register_entry','register_inactive'";
// Every few minutes: company sites of the market maps that are not in the engine yet or are due again. Kept companies
// first, then the unread ones, in workspaces that used company lists in the last 45 days. What room is left goes to
// the sites those link to.
export async function runSiteIndex(env,{now=Date.now(),limit=INDEX_SITES_PER_RUN,...readers}={}){
 if(!env.SITE_INDEX)return {status:'completed',off:true};
 const at=new Date(now).toISOString(),started=Date.now(),count={read:0,refused:0,unanswered:0,pages:0,unsaved:0,followed:0,found:0,linked:0};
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
 // What a list has judged to be no company's own site is not read because another site links to it, also when the
 // list judged it after the link was found.
 let never=new Set(),following=false;
 try{never=await noCompanySites(env,at);Object.assign(count,await followLinks(env,{inMap:new Set(met.map(row=>row.domain)),known,never,at}));following=count.followed>=FOLLOWED_PER_RUN;}
 catch(error){following=true;console.warn('[site-index] links not followed',clean(error?.message||error,200));}
 // Found sites are read once every site's links are counted: until then an agency looks like a single reference.
 if(due.length<limit&&!following){
  // An address named by many sites is left; one that did not answer is asked again when its month is over.
  for(const row of await rows(q(env,`SELECT f.domain,f.market,s.domain held FROM found_sites f LEFT JOIN sites s ON s.domain=f.domain
   WHERE json_array_length(f.sources_json)<=?1 AND (s.domain IS NULL OR s.next_at<=?2) ORDER BY s.domain IS NOT NULL,f.found_at,f.domain LIMIT ?3`,NAMED_BY,at,limit))){
   if(!taken.has(row.domain)&&!never.has(row.domain)&&scoutPublisher('https://'+row.domain+'/')){taken.add(row.domain);due.push({domain:row.domain,market:row.market,again:row.held?1:0,linked:1});}
  }
 }
 // The customers' own sites before those found by a link, and sites never read before those read a month ago. Within
 // that the countries take turns: the map is read in the order of its addresses, so without turns a country with
 // thousands of waiting sites would be read out before a small one got its first (26 Dec 2026: no site was waiting, the
 // engine had read 4,000 in eleven hours; the turns are for the day several customers start at once).
 const turns=new Map();for(const item of due){const key=(item.linked||0)+'|'+item.again+'|'+item.market,turn=turns.get(key)||0;item.turn=turn;turns.set(key,turn+1);}
 due.sort((a,b)=>(a.linked||0)-(b.linked||0)||a.again-b.again||a.turn-b.turn);
 let next=0;
 const batch=due.slice(0,limit);
 await Promise.all(Array.from({length:Math.min(AT_ONCE,batch.length)},async()=>{
  for(let item;Date.now()-started<RUN_MS&&(item=batch[next++]);){
   try{
    // Held already, met now in a second country: its pages are known, only the country is new.
    if(item.only){await q(env,'UPDATE sites SET markets=markets||? WHERE domain=?',item.market+'|',item.domain).run();continue;}
    const site=await readSite(item.domain,readers);await saveSite(env,item.domain,item.market,site,now);
    if(item.linked){
     count.linked++;
     // A linked address that never answered is often an old link: it is asked again in a month, not in three days.
     if(site.state==='failed')await q(env,'UPDATE sites SET next_at=? WHERE domain=? AND pages=0',new Date(now+AGAIN.read*DAY).toISOString(),item.domain).run();
    }
    count[site.state==='failed'?'unanswered':site.state]++;count.pages+=site.pages.length;
   }catch(error){count.unsaved++;console.warn('[site-index] not saved',clean(error?.message||error,200));}
  }
 }));
 return {status:count.unsaved?'partial':'completed',due:due.length,waiting:Math.max(0,due.length-batch.length),...count};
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
async function rankSites(env,{ideas,place,scope=null}){
 const where=`s.state='read' AND (?1='' OR instr(s.markets,'|'||?1||'|')>0) AND (?2 IS NULL OR s.domain IN (SELECT value FROM json_each(?2)))`;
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
 return {size,all,ranked:[...companies.values()].sort((a,b)=>b.score-a.score||a.domain.localeCompare(b.domain))};
}
export async function searchSites(env,{query,market='',only=null,limit=30,offset=0}={}){
 const place=marketKey(market),ideas=ideasOf(query);if(!env.SITE_INDEX||!ideas.length||only&&!only.length)return {total:0,companies:[]};
 const {size,all,ranked}=await rankSites(env,{ideas,place,scope:only?JSON.stringify(only):null}),page=ranked.slice(offset,offset+limit);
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

// Companies of a country that this workspace has never met and whose pages carry its trade words, the best first: the
// engine's own finds for the next list. A trade word also finds its compounds ("stål" finds "stålkonstruktioner").
// Measured on 1,001 Danish sites, 26 Dec 2026, with the three words learned from the kept companies: of the sites that
// carried two or three of them the lists had kept 103 and refused 32 for their kind; of those with one or none, 65 and
// 154. So one word of several is not enough.
// A firm that builds websites or advertising for others is linked from the foot of its clients' sites and names their
// trades on its own pages, so trade words alone take it for one of them: on 26 Dec 2026 it was 1 of the first 10 Danish
// offers and 3 of the first 11 German ones. Its front-page title says what it is. A workspace whose own trade words
// name that business still gets them.
const SITE_MAKER=/\b(web ?design\w*|web ?bureau\w*|web ?agentur\w*|web ?agency|web ?udvikling|web ?entwicklung|reklamebureau\w*|werbeagentur\w*|internetagentur\w*|digitalagentur\w*|kreativagentur\w*|seo ?agentur\w*|social ?media ?agentur\w*|(online|digital\w*|internet) ?(marketing|markedsføring|werbung)|marketing ?(bureau|agentur|agency|partner)\w*|(digital\w*|kreativt) (reklame)?bureau\w*|advertising agency|hjemmesider|seo)\b/iu;
// Every business the title names is weighed: "Webdesign & Online Marketing" is no stranger to a workspace that sells marketing.
export function siteMaker(title,words=[]){
 const named=[...String(title||'').matchAll(new RegExp(SITE_MAKER.source,'giu'))].map(match=>tokens(match[0]).join(' ')),own=(Array.isArray(words)?words:[]).map(word=>tokens(word).join(' ')).filter(word=>word.length>2);
 return named.length>0&&!named.some(name=>own.some(word=>name.includes(word)));
}
// Trade bodies, chambers, magazines, portals, fairs, schools, named web shops and a company's separate careers site write
// about a trade without doing its work. After the agencies were gone they were about 27 of 184 German and 4 of 48 Danish
// sites the trade words named (26 Dec 2026). The front-page title or the address says what they are; of about 1,900
// front pages that lists had judged, the same words named 44, none of them a kept company. Two wider signs were
// measured and left out: a shopping basket on the front page (it also stands at makers with a web shop, one kept
// company among them) and the size of a group (lists keep large contractors).
const NO_BUYER=/(?<![\p{L}\p{N}])(\p{L}*verband|\p{L}*vereinigung|verein|e\. ?v|(handwerks|handels|ingenieur|architekten)kammer|allianz für|initiative|\p{L}*forening|\p{L}*forbund|\p{L}*organisation|kontrolordning|\p{L}*magazine?|\p{L}*magasin\p{L}*|nachrichten\p{L}*|\p{L}*news|nyheder|\p{L}*portal|blog|\p{L}*messe|videnscent\p{L}*|\p{L}*uddannelse\p{L}*|ausbildung|berufsbildung\p{L}*|karriere\p{L}*|jobs|jobbörse|b2b[- ]?marktplatz|(online|web|profi|internet)[- ]?shop|pressebüro|media service)(?![\p{L}\p{N}])/iu;
const NO_BUYER_HOST=/(?<![a-z0-9])(karriere|careers?|jobs?|ausbildung|shop)(?![a-z0-9])|(?<!work)shop\.[a-z.]+$/i;
// These names are endings of longer words ("Stahlbauverband"), so a trade word inside the name excuses nothing: only a
// workspace whose own trade words are such names (it sells to associations or to shops) keeps them.
export function noBuyer(title,domain='',words=[]){
 if((Array.isArray(words)?words:[]).some(word=>NO_BUYER.test(String(word||''))))return false;
 return NO_BUYER.test(String(title||''))||NO_BUYER_HOST.test(String(domain||'').toLowerCase());
}
// `strong` are the words the workspace's sorter learned from kept and refused front pages, each a list of spellings
// (company-site-kinds.js engineWords). Six or more of them replace the trade words, are matched as whole words, and a
// company needs three. Measured on the judged Danish sites of one workspace (26 Dec 2026): two of the three trade
// words named 117 of 189 kept and 42 of 168 wrong-kind companies, three of the nine learned words 89 and 16; among the
// unmet sites the shops, trade bodies and agencies fell away. Germany: 40 of 56 and 8 of 28 became 38 and 4.
// Checked again the same day on sites the words were NOT learned from (five parts, each judged with words learned from
// the other four, twenty shuffles; an outside review had rightly said the numbers above came from the learning sites
// themselves). Denmark: three words name 35% of the kept and 8% of the wrong-kind companies, two words 61% and 17%, so
// of ten companies named seven to eight are right either way and the third word loses four kept companies in ten.
// Germany: three words 73% and 21%, two words 82% and 33%. So the companies with three words are offered first and,
// when those run out, the ones with exactly two (`second`), which the caller marks as its second choice.
// The first live run (26 Dec 2026, 10:01 UTC) showed what the German words were worth: of 25 companies offered about
// 12 were software, web, transport or shop sites. The German words had been learned from 55 kept pages only and are
// everyday words: "alles" stands on 47% of all German sites the engine holds, "fertigung", "stahl", "präzise" on 25 to
// 29%; the Danish ones stand on 6 to 15%. A learned word found on more than three sites in ten of a country (COMMON)
// therefore counts for nothing, once the country has sites enough to say so (COMMON_FROM). Held out, Germany went from
// 84 to 93 right of 100 named, with 62% of the kept companies still found; Denmark does not change.
export const STRONG_WORDS=6,COMMON=0.3,COMMON_FROM=200;
export async function unmetSites(env,workspaceId,{market,words,strong,second=false,limit=50}={}){
 const place=marketKey(market),learned=(Array.isArray(strong)?strong:[]).map(forms=>[...new Set((Array.isArray(forms)?forms:[forms]).map(form=>tokens(form).join(' ')).filter(Boolean))]).filter(forms=>forms.length).slice(0,12);
 const ideas=learned.length>=STRONG_WORDS?learned.map(forms=>forms.map(form=>'"'+form+'"').join(' OR ')):[...new Set((Array.isArray(words)?words:[]).map(value=>tokens(value).join(' ')).filter(Boolean))].slice(0,6).map(value=>'"'+value+'" *');
 if(!env.SITE_INDEX||!workspaceId||!place||!ideas.length||second&&learned.length<STRONG_WORDS)return [];
 const need=learned.length>=STRONG_WORDS?3:Math.min(2,ideas.length),own=[...(Array.isArray(words)?words:[]),...learned.flat()];
 const {ranked,size}=await rankSites(env,{ideas,place}),rare=Math.log(1+1/COMMON),count=company=>learned.length>=STRONG_WORDS&&size>=COMMON_FROM?company.hits.filter(hit=>hit.weight>=rare).length:company.hits.length;
 const fit=ranked.filter(company=>(second?count(company)===need-1:count(company)>=need)&&!siteMaker(company.title,own)&&!noBuyer(company.title,company.domain,own)).map(company=>company.domain).slice(0,3000),found=[];
 for(let i=0;i<fit.length&&found.length<limit;i+=300){
  const part=fit.slice(i,i+300),met=new Set((await rows(env.DB.prepare('SELECT domain FROM company_market_map WHERE workspace_id=? AND market=? AND domain IN (SELECT value FROM json_each(?))').bind(workspaceId,place,JSON.stringify(part)))).map(row=>row.domain));
  for(const domain of part)if(!met.has(domain)&&found.length<limit)found.push(domain);
 }
 return found;
}
// The front pages the engine holds, for a job that would otherwise open the same sites again (company-site-kinds.js).
export async function heldFrontPages(env,domains,{now=Date.now(),days=45}={}){
 const held=new Map(),since=new Date(now-days*DAY).toISOString(),all=[...new Set(domains||[])].slice(0,4000);if(!env.SITE_INDEX||!all.length)return held;
 for(let i=0;i<all.length;i+=100){
  for(const row of await rows(q(env,"SELECT domain,title,body FROM pages WHERE kind='home' AND read_at>=?1 AND domain IN (SELECT value FROM json_each(?2))",since,JSON.stringify(all.slice(i,i+100)))))held.set(row.domain,{title:row.title,markdown:row.body});
 }
 return held;
}
