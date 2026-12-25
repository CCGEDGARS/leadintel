// What kept companies say on their own job and news pages (Scout program, task 1, step 4; 24 Dec 2026).
//
// Of the 19 kept Danish companies whose saved page still had its links, 12 linked to a job or news page. Those pages
// are public, free to read and dated or current, so they say who is hiring and who has a new project without any AI.
//
// Once a week a company's start page, job page and news page are read with our own reader. The site's robots.txt is
// followed, a site that refuses us (401, 403) is left alone for a month and never asked through another reader, and a
// job board on another host is not opened. Only titles, dates and addresses are kept. Which of them is a buying signal
// is decided when they are shown, from the signals and words in the customer's own profile.
import '../../customer/evidence-policy.js';
import {fetchDirectPublicPage,publicResearchUrl} from './service-integrations.js';

const P=globalThis.LeadIntelEvidencePolicy,DAY=864e5,WEEK=7*DAY;
export const OWN_PAGES_PER_HOUR=40;
// The hourly run shares its six connections with other work, and stops opening new sites after five minutes.
const AT_ONCE=3,RUN_MS=3e5,PAGE_MS=10000,KEEP_DAYS=180;
const sql=(env,q,...v)=>env.DB.prepare(q).bind(...v);
const parse=(v,f=null)=>{try{return JSON.parse(v);}catch{return f;}};
const clean=(v,max=160)=>String(v??'').replace(/[*_#]{1,6}|[\u200b-\u200f\ufeff]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);

// Words sites use for these pages, by language: Danish and Norwegian, Swedish, German, English, Dutch, Finnish,
// Estonian, Latvian, Lithuanian, Polish, French, Spanish, Italian. They name a page, never a trade.
const JOB_WORDS='jobs?|karriere|ledige[ -]?(?:stillinger|jobs?)|stillinger|lediga[ -]?(?:jobb|tj[aä]nster)|jobba[ -]hos[ -]oss|stellen(?:angebote|anzeigen|markt)?|offene[ -]stellen|careers?|vacanc(?:y|ies)|open[ -]positions|vacatures?|werken[ -]bij|rekry(?:tointi)?|avoimet[ -]ty[oö]paikat|t[oö][oö]pakkumised|vakances|karjera|karj[eē]ra|kariera|praca|recrutement|emploi|empleo|lavora[ -]con[ -]noi';
const NEWS_WORDS='nyhed(?:er)?|nyheter|aktuelt|aktuelles|aktuellt|neuigkeiten|news(?:room)?|press(?:e|emeddelelser|emitteilungen|releases?)?|blog|nieuws|uutiset|ajankohtaista|uudised|jaunumi|naujienos|aktualno[sś]ci|actualit[eé]s|noticias|notizie';
const word=list=>new RegExp('(?:^|[^\\p{L}])(?:'+list+')(?:$|[^\\p{L}])','iu');
const JOB=word(JOB_WORDS),NEWS=word(NEWS_WORDS);
// A page about apprentices, trainees or an open application is no vacancy.
const NO_VACANCY=/praktik|l[æäa]rling|laerling|elev(?:er|en)?(?!\p{L})|student|studie|trainee|apprentic|azubi|ausbildung|uopfordret|initiativbewerbung|spontanans|unsolicited|stagiair|harjoittelij/iu;
const CLOSED=/\b(?:lukket|besat|closed|filled|besetzt|tillsatt|vervuld)\b/iu;
const SEEKING=/(?:^|[^\p{L}])(?:s[øo]ger|s[øo]ges|s[öo]ker|s[öo]kes|suchen|sucht|gesucht|we are (?:hiring|looking for)|wanted|join us as|gezocht|zoeken|haemme|etsimme|otsime|mekl[ēe]jam|ieškome|szukamy|poszukujemy|recherche|recrute|buscamos|cerchiamo)(?:$|[^\p{L}])/iu;
const NOT_A_TITLE=/^(?:english|deutsch|dansk|svenska|norsk|suomi|eesti|latviešu|polski|français|español|nederlands|italiano)$|\?$|følgende|nedenstående|folgende|(?:nye|neue|new|nya) (?:kolleg|medarbejder|mitarbeiter|colleag|medarbetar)|om afdeling/iu;
const APPLY=/ans[øo]g|se opslag|opslaget|ans[øo]gningsfrist|ans[öo]k|bewerb|apply|l[æa]s mere|mehr erfahren|read more/iu;
const label=text=>clean(text,200),path=url=>{try{const u=new URL(url);return decodeURIComponent(u.pathname);}catch{return '';}};
const words=url=>path(url).replace(/[-_/.\d]+/g,' ');
export function pageLines(markdown){
 return String(markdown||'').split('\n').map(raw=>{
  const links=[...raw.matchAll(/\[([^\]]*)\]\((https?:[^)\s]+)\)/g)].map(m=>({text:label(m[1]),bold:label(m[1].match(/^\s*\*\*(.+?)\*\*/)?.[1]||''),url:m[2]}));
  return {text:clean(raw.replace(/\[([^\]]*)\]\([^)]*\)/g,'$1'),400),links,heading:/^\s*(?:#{1,6}\s|\*\*[^*]+\*\*\s*$)/.test(raw)};
 }).filter(line=>line.text||line.links.length);
}
const same=(url,domain)=>P.firstParty(url,domain);
const key=url=>url.replace(/[#?].*$/,'').replace(/^https?:\/\/(?:www\.)?/i,'').replace(/\/$/,'').toLowerCase();

// The company's own job page and news page, as its start page links to them. The shortest address is the overview.
export function ownPageLinks(page,domain){
 const links=pageLines(page.markdown).flatMap(line=>line.links).filter(link=>key(link.url)!==key(page.url));
 const pick=(kind,avoid)=>links.filter(link=>same(link.url,domain)&&link.text.length<=60&&!/[?]/.test(link.url)&&!/\.(?:pdf|docx?|jpe?g|png)$/i.test(path(link.url))
   &&(kind.test(link.text)||kind.test(words(link.url)))&&!(avoid&&NO_VACANCY.test(link.text+' '+words(link.url))))
  .sort((a,b)=>(kind.test(b.text)-kind.test(a.text))||path(a.url).split('/').length-path(b.url).split('/').length||a.url.length-b.url.length)[0]?.url||'';
 const board=links.find(link=>!same(link.url,domain)&&JOB.test(link.text)&&!/linkedin|facebook|instagram/i.test(link.url));
 return {jobs:pick(JOB,true),news:pick(NEWS),board:board?new URL(board.url).hostname:''};
}

// Titles of open positions on a job page. A line counts when it says that somebody is sought, when it links to an
// advertisement, or when it is a heading with an "apply" or "see the advertisement" right under it. What the start page
// also shows is the site's menu.
export function openPositions(page,home,domain){
 const menu=new Set(pageLines(home?.markdown).map(line=>line.text.toLowerCase())),lines=pageLines(page.markdown).filter(line=>!menu.has(line.text.toLowerCase())),found=new Map();
 const add=(title,url)=>{title=clean(title);if(title.replace(SEEKING,' ').replace(/^\s*(?:vi|wir|we)?\s*/iu,'').length<4||title.length>=160||NO_VACANCY.test(title)||CLOSED.test(title)||NOT_A_TITLE.test(title)||JOB.test(title)&&!SEEKING.test(title)&&title.split(' ').length<=4||APPLY.test(title)&&!SEEKING.test(title))return;
  if(!found.has(title.toLowerCase()))found.set(title.toLowerCase(),{title,url:url&&same(url,domain)?url:page.url});};
 lines.forEach((line,i)=>{
  const advert=line.links.find(link=>key(link.url)!==key(page.url)&&same(link.url,domain)&&(JOB.test(words(link.url))||/stillingsopslag|stellenanzeige/i.test(link.url)||path(link.url).startsWith(path(page.url).replace(/\/$/,'')+'/')));
  // One link round a whole advertisement: its title in bold, then place, deadline and text. It may lead to a job board.
  const whole=line.links.find(link=>link.bold&&link.text.length>=link.bold.length+15&&key(link.url)!==key(page.url)&&/ans[øo]gningsfrist|deadline|bewerbungsfrist|sista ans[öo]kningsdag|lokation|standort/i.test(link.text));
  if(whole)return add(whole.bold,whole.url);
  if(advert&&!APPLY.test(advert.text)&&line.text.length<=advert.text.length+25)return add(advert.bold||advert.text,advert.url);
  if(line.text.length<160&&!/[.:]\s+\S/.test(line.text)&&SEEKING.test(line.text))return add(line.text.replace(/:$/,''),advert?.url);
  if(line.heading&&line.text.length<120){const next=lines.slice(i+1,i+4),stop=next.findIndex(l=>l.heading),under=stop<0?next:next.slice(0,stop),cta=under.find(l=>l.text.length<60&&/opslag|ans[øo]gningsfrist|stellenanzeige|apply|bewerben/i.test(l.text));
   if(cta)add(line.text,cta.links[0]?.url);}
 });
 return [...found.values()].slice(0,20);
}

const dated=text=>P.parseDate(String(text||'').replace(/\b(\d{1,2})-(\d{1,2})-((?:19|20)\d{2})\b/,'$1.$2.$3'));
const DATE_LINE=/^(?:\D{0,14})(?:\d{1,2}[-./ ]+(?:\d{1,2}|\p{L}{3,10})[-./, ]+20\d\d|20\d\d-\d\d-\d\d)[\s>|·–-]*$/u;
const withoutDate=text=>clean(String(text).replace(/\s*\b(?:\d{1,2}[-./ ]+(?:\d{1,2}|\p{L}{3,10})[-./, ]+20\d\d|20\d\d-\d\d-\d\d)\b\s*/gu,' '));
// Dated headlines on a news page. The date stands in the headline's own link, in its address, or on a line of its own
// above or below it; the first date of the page tells which way round this site prints them.
export function datedHeadlines(page,domain,now){
 const lines=pageLines(page.markdown),found=new Map(),from=new Date(now-KEEP_DAYS*DAY).toISOString().slice(0,10),today=new Date(now).toISOString().slice(0,10);
 const add=(title,date,url)=>{title=withoutDate(title);if(title.length>120)title=title.slice(0,119).trim()+'…';if(title.length<12||!date||date<from||date>today)return;const id=title.toLowerCase();if(!found.has(id))found.set(id,{title,date,url:url&&/^https:/.test(url)?url:page.url});};
 const article=line=>line.links.find(link=>link.text.length>=12&&key(link.url)!==key(page.url)),titled=line=>article(line)||line.heading&&line.text.length>=17;
 for(const line of lines)for(const link of line.links){
  const inText=dated(link.text),address=path(link.url).match(/\/(20\d\d)\/(\d{1,2})\/(\d{1,2})(?:\/|$)/);
  if(inText)add(link.bold||link.text,inText,link.url);else if(address&&same(link.url,domain)&&!APPLY.test(link.text))add(link.text,dated(address.slice(1,4).map(n=>n.padStart(2,'0')).join('-')),link.url);
 }
 const at=lines.flatMap((line,i)=>DATE_LINE.test(line.text)&&dated(line.text)?[i]:[]);
 if(at.length){
  const below=!lines.slice(Math.max(0,at[0]-3),at[0]).some(titled);
  at.forEach((i,n)=>{
   const near=below?lines.slice(i+1,Math.min(i+4,at[n+1]??Infinity)):lines.slice(Math.max(0,i-3,(at[n-1]??-1)+1),i).reverse(),line=near.find(titled);
   if(line)add(article(line)?.text||line.text,dated(lines[i].text),article(line)?.url||near.flatMap(l=>l.links).find(l=>same(l.url,domain))?.url);
  });
 }
 return [...found.values()].sort((a,b)=>b.date.localeCompare(a.date)).slice(0,12);
}

// robots.txt, the part that speaks to every reader or to LeadIntel by name. The longest matching rule decides.
export function robotsAllow(text,url){
 const target=path(url)||'/',groups=[];let group=null,open=false;
 for(const raw of String(text||'').split(/\r?\n/)){
  const m=raw.replace(/#.*/,'').match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i);if(!m)continue;const [,name,value]=m,field=name.toLowerCase();
  if(field==='user-agent'){if(!open){group={agents:[],rules:[]};groups.push(group);}group.agents.push(value.toLowerCase());open=true;}
  else{open=false;if(group&&(field==='allow'||field==='disallow')&&value)group.rules.push([field==='allow',value]);}
 }
 const ours=groups.filter(g=>g.agents.some(a=>a==='leadintel')),rules=(ours.length?ours:groups.filter(g=>g.agents.includes('*'))).flatMap(g=>g.rules);
 let best=[true,-1];
 for(const [allow,rule] of rules){const pattern=new RegExp('^'+rule.replace(/[.+?^{}()|[\]\\]/g,'\\$&').replace(/\*/g,'.*').replace(/\$$/,'$'));if(pattern.test(target)&&(rule.length>best[1]||rule.length===best[1]&&allow))best=[allow,rule.length];}
 return best[0];
}
const refusal=status=>Object.assign(new Error('The site refused ('+status+')'),{status});
export async function readRobots(domain,signal){
 let url='https://'+domain+'/robots.txt';
 for(let hop=0;hop<3;hop++){
  const response=await fetch(url,{redirect:'manual',signal,headers:{'User-Agent':'LeadIntel/1.0 (+https://leadintel.ccgroup.lv)'}});
  if(response.status>=300&&response.status<400){const next=publicResearchUrl(response.headers.get('location')||'',url);await response.body?.cancel();if(!next||!same(next.href,domain))return '';url=next.href;continue;}
  if(response.status>=500){await response.body?.cancel();throw new Error('robots.txt '+response.status);}
  if(!response.ok){await response.body?.cancel();return '';}
  return (await response.text()).slice(0,60000);
 }
 return '';
}
const siteReader=(domain,signal)=>async url=>(await fetchDirectPublicPage(url,{signal,allowRedirect:next=>same(next,domain)})).data;

// One company: at most four pages. Always answers with a row, also when nothing could be read.
export async function readOwnPages(domain,{now=Date.now(),old=null,robots=readRobots,read}={}){
 const today=new Date(now).toISOString().slice(0,10),row={status:'read',at:new Date(now).toISOString(),jobs:[],news:[]};
 const page=async(rules,url)=>{if(!robotsAllow(rules,url))throw Object.assign(new Error('robots.txt'),{status:403});const signal=AbortSignal.timeout(PAGE_MS),data=await(read||siteReader(domain,signal))(url);return {url:data.metadata?.url||url,markdown:data.markdown};};
 try{
  const rules=await robots(domain,AbortSignal.timeout(PAGE_MS)),home=await page(rules,'https://'+domain+'/'),links=ownPageLinks(home,domain),seen=new Set([key(home.url)]);
  if(links.board)row.board=links.board;
  let missed=0;const open=async url=>{if(!url||seen.has(key(url)))return null;seen.add(key(url));try{return await page(rules,url);}catch(error){if([401,403].includes(error?.status))row.refusedPage=true;else missed++;return null;}};
  const jobs=await open(links.jobs);
  if(jobs){
   row.jobPage=jobs.url;const more=ownPageLinks(jobs,domain),list=await open(pageLines(jobs.markdown).flatMap(l=>l.links).find(l=>same(l.url,domain)&&!seen.has(key(l.url))&&/^(?:se |find |alle )?(?:ledige|offene|aktuelle|open|lediga|vacan)/i.test(l.text)&&JOB.test(l.text+' '+words(l.url)))?.url);
   if(!row.board&&more.board)row.board=more.board;
   row.jobs=[...new Map([...(list?openPositions(list,home,domain):[]),...openPositions(jobs,home,domain)].map(j=>[j.title.toLowerCase(),j])).values()].slice(0,20);
   // A page rarely says when a position was opened, so the day we first saw it is kept with it.
   const before=new Map((old?.jobs||[]).map(j=>[j.title.toLowerCase(),j.since]));for(const job of row.jobs)job.since=before.get(job.title.toLowerCase())||today;
  }
  const news=await open(links.news);if(news){row.newsPage=news.url;row.news=datedHeadlines(news,domain,now);}
  if(!links.jobs&&!links.news)row.status='no_pages';else if(missed&&!jobs&&!news)row.status='failed';
 }catch(error){row.status=[401,403].includes(error?.status)?'refused':'failed';}
 // A site that did not answer today keeps what it said last week, with the day it was read.
 if(row.status==='failed'&&old&&['read','stale'].includes(old.status))return {...old,status:'stale'};
 return row;
}
const nextRead=(status,now)=>new Date(now+(status==='refused'?30*DAY:['failed','stale'].includes(status)?2*DAY:WEEK)).toISOString();

// Every hour: the kept companies (80 and up) whose own pages are due, the never read and best scored first, in
// workspaces that built or opened a company list in the last 45 days.
export async function runOwnPages(env,{now=Date.now(),limit=OWN_PAGES_PER_HOUR,robots,read}={}){
 const due=(await sql(env,`SELECT m.workspace_id,m.domain,MAX(m.score) score,p.row_json old FROM company_market_map m LEFT JOIN company_own_pages p ON p.workspace_id=m.workspace_id AND p.domain=m.domain
  WHERE m.state='graded' AND m.score>=80 AND (p.next_at IS NULL OR p.next_at<=?) AND EXISTS(SELECT 1 FROM company_lists l WHERE l.workspace_id=m.workspace_id AND l.updated_at>=datetime(?,'-45 days'))
  GROUP BY m.workspace_id,m.domain ORDER BY p.next_at IS NOT NULL,p.next_at,score DESC,m.domain LIMIT ?`,new Date(now).toISOString(),new Date(now).toISOString(),limit).all()).results||[];
 const count={},started=Date.now();let next=0;
 await Promise.all(Array.from({length:Math.min(AT_ONCE,due.length)},async()=>{
  for(let item;Date.now()-started<RUN_MS&&(item=due[next++]);){
   const row=await readOwnPages(item.domain,{now,old:parse(item.old),...(robots?{robots}:{}),...(read?{read}:{})});// A site that does not answer is an ordinary outcome of a run, not a failed run: "failed" would say so to the watch.
   const kind=row.status==='failed'?'unanswered':row.status;count[kind]=(count[kind]||0)+1;
   try{await sql(env,`INSERT INTO company_own_pages(workspace_id,domain,next_at,row_json) VALUES(?,?,?,?)
    ON CONFLICT(workspace_id,domain) DO UPDATE SET next_at=excluded.next_at,row_json=excluded.row_json,updated_at=CURRENT_TIMESTAMP`,item.workspace_id,item.domain,nextRead(row.status,now),JSON.stringify(row)).run();}
   catch(error){count.unsaved=(count.unsaved||0)+1;console.warn('[own-pages] not saved',clean(error?.message||error,200));}
  }
 }));
 return {status:count.unsaved?'partial':'completed',due:due.length,...count};
}

// Which of the profile's signals a title speaks to. Local words name the kind of event, never a trade; the words for
// trades and jobs are the customer's own keywords.
const HIRING=/hiring|vacanc|recruit|staff|workforce|personnel|labou?r|shortage|jobs?\b|vakanc|darbinie/i,GROWTH=/expan|facilit|new site|new plant|warehouse|building|relocat|investment|paplašin/i,PROJECT=/project|contract|order|award|tender|building/i;
const GROWTH_WORDS=/udvider|(?<!til )udvidelse|(?:ny|nye) (?:afdeling|produktionsbygning(?:er)?|fabrik|hal|produktionshal|filial|lokation)|nyt (?:domicil|værksted|hovedkontor|produktionsanlæg)|nye lokaler|större lokaler|bygger ut|nya lokaler|ny fabrik|utvider|erweiter|neue[rsn]? (?:standort|werk|halle|produktionshalle|niederlassung)|neubau|expand|new (?:factory|plant|facility|site|office)|laajen|uus tehas|jauna (?:ražotne|rūpnīca)/iu;
const PROJECT_WORDS=/(?:^|[^\p{L}]|rekord|stor|million)ordre(?:n|r)?(?!\p{L})|ordrebog|kontrakt|spadestik|rejsegilde|skal (?:bygge|opføre|levere|udvide|renovere)|(?<!\p{L})(?:bygger(?! (?:ikke|bro|videre|på))|opfører)(?!\p{L})|totalentreprise|(?:vinder|vundet) .*(?:projekt|entreprise|udbud|opgave)|valgt som (?:total|hoved)entreprenør|under opførelse|auftrag|vertrag|spatenstich|richtfest|grundsteinlegung|(?<!\p{L})baut(?!\p{L})|\border\b|kontrakt|första spadtag|tilaus|urakka|contract|awarded|breaks ground|l[iī]gum|leping/iu;
const NOT_BUSINESS=/praktik|\belever\b|forsker|lærling|studie|\baward|\bpris(?:en)?\b|nomine|jubil|sponsor|\besg\b|leverandørdag|konference|messe|relation|omsætning|regnskab|holdet|kolleg|velkommen|byggeleder|aflever|hvad koster|umsatz|kollege|übergeben|turnover|colleague|handed over/iu;
const GENERAL_HIRING=/^(?:all|new )?(?:hiring|vacanc(?:y|ies)|recruit(?:ment|ing)?|staff(?:ing)?|workforce|personnel|jobs?|job ads?|bemanding|ubesatte stillinger|ledige stillinger|shortage|labou?r)(?: .*)?$/i;
const tokens=text=>clean(text,400).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
// "smed" is named by "Smede", "smeden" and "klejnsmed", not by "smedearbejde"; "svejser" not by "svejsning".
const names=(token,wanted)=>wanted.length>=4&&(token.endsWith(wanted)||token.startsWith(wanted)&&/^(?:e|r|s|n|en|er|re|ere|ne|in|innen|are)$/u.test(token.slice(wanted.length))||['e','r','er','en','ere','innen'].some(end=>token.length>wanted.length+3&&token.endsWith(wanted+end)));
export function titleNames(title,keyword,company=''){
 const own=new Set(tokens(company)),have=tokens(title).filter(t=>SEEKING.test(title)||!own.has(t)),want=tokens(keyword);
 return want.length>0&&want.join('').length>=4&&(want.length===1?have.some(t=>names(t,want[0])):want.every(w=>have.some(t=>w.length<4?t===w:names(t,w))));
}
export function ownPageEvents(row,signals,company=''){
 const events=[],used=new Set(),weight=s=>Number(s?.weight)||10;if(!row||!['read','stale'].includes(row.status))return events;
 // A headline that speaks to two signals counts for the one the customer set strongest.
 for(const signal of [...(signals||[])].sort((a,b)=>weight(b)-weight(a))){
  const keywords=[signal?.keywords].flat().flatMap(k=>String(k||'').split(/[,;\n]/)).map(k=>k.trim()).filter(Boolean),about=signal?.name+' '+keywords.join(' '),base={kind:'signal:'+signal.id,name:clean(signal.name,120),strength:100,weight:weight(signal)};
  if(HIRING.test(about)){
   const jobWords=keywords.filter(k=>!GENERAL_HIRING.test(k)),kinds=new Set();
   for(const job of row.jobs||[]){
    const kind=jobWords.length?jobWords.find(k=>titleNames(job.title,k,company)):job.title.toLowerCase();
    // Four advertisements for the same kind of worker are one need.
    if(!kind||kinds.has(kind)||kinds.size>=2)continue;kinds.add(kind);
    events.push({...base,date:job.since,seen:String(row.at).slice(0,10),quote:job.title,url:job.url});
   }
  }
  for(const item of row.news||[]){
   if(used.has(item.url+item.title))continue;
   // The customer's own keywords decide first, whatever the signal is about; those for workers only when somebody is sought.
   const own=(!HIRING.test(about)||SEEKING.test(item.title))&&keywords.some(k=>titleNames(item.title,k,company));
   if(own||!NOT_BUSINESS.test(item.title)&&(GROWTH.test(about)&&GROWTH_WORDS.test(item.title)||PROJECT.test(about)&&PROJECT_WORDS.test(item.title))){used.add(item.url+item.title);events.push({...base,date:item.date,quote:item.title,url:item.url});}
  }
 }
 return events;
}
