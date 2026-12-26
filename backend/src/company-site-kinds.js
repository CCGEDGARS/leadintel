// Which unread company sites look like the companies this workspace keeps (Scout program, tasks 4 and 5; 25 Dec 2026).
//
// By then 145 Danish and 339 German winners of public contracts had never been read, and a list reads forty of them at
// most, in an order that knows only the trade of the contract. Of the first thirty German ones about six were builders
// or metal companies. Every list has already said of hundreds of sites whether they are the right kind, so the words of
// those front pages sort the unread ones: in this order fifteen of the first thirty were. Checked on sites it had
// not learned from, it put a kept company before a refused one 90 (Denmark) and 87 (Germany) times in 100.
//
// It decides the reading order and nothing else. No company is left out by it, none is graded by it, and every company
// read passes the same checks as before: the words are too weak to refuse anyone (264 of 312 German sites passed zero).
// What is a good word comes from this workspace's own kept and refused companies, so it holds for any kind of seller
// and never crosses to another workspace. Free: our own reader, no AI, no provider. The site's robots.txt is followed.
import {fetchDirectPublicPage} from './service-integrations.js';
import {readRobots,robotsAllow} from './company-own-pages.js';
import {closedSites,markOpened,metDomains,offerSites,unreadSites} from './company-market-map.js';
import {scoutPublisher} from './scout-primary.js';
import {contractWinnerSites,winnersInOrder} from './public-contract-winners.js';
import {apolloCompanySites} from './apollo-companies.js';
import {heldFrontPages,unmetSites} from './site-index.js';

const DAY=864e5,RUN_MS=3e5,PAGE_MS=10000,AT_ONCE=3,WORDS=8000,STRONGEST=25;
export const SITE_KINDS_PER_HOUR=160;
// Fewer examples than this say nothing yet, and the order stays as it is.
export const ENOUGH=20;
// Apollo is asked for more only while fewer sites than this wait for a score, and fewer than this stand unread: a list
// reads some sixty of them, so a larger stock would only push out what searches and people found. Companies filed under
// the kept ones' own trade words are mostly the right kind, so those are asked for up to the largest stock.
const WAITING=300,STOCK=1000,LARGEST=1500;   // unreadSites gives at most 1,500, a larger mark is never met
// How many companies the engine's own search may add for a country in one hour (site-index.js unmetSites).
export const ENGINE_FINDS=50;
const sql=(env,q,...v)=>env.DB.prepare(q).bind(...v);
const parse=(v,f=null)=>{try{return JSON.parse(v)??f;}catch{return f;}};
const clean=(v,max=200)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,max);

// The words of one page, each once. Addresses are left out: they name the site, not its work.
export function pageWords(page){
 const text=[page?.metadata?.title,page?.title,page?.markdown].filter(Boolean).join('\n').replace(/\]\([^)]*\)/g,'] ').replace(/https?:\/\/\S+/g,' ').toLowerCase().slice(0,60000);
 return [...new Set(text.match(/\p{L}{4,29}/gu)||[])].slice(0,3000);
}
// A model is {kept,refused,words:{word:[pages of kept companies, pages of refused ones]}}.
export function learn(model,words,kept){
 const side=kept?0:1;model[kept?'kept':'refused']++;
 for(const word of words){const at=Object.hasOwn(model.words,word)?model.words[word]:(model.words[word]=[0,0]);at[side]++;}
 return model;
}
// A lesson taken back: the company's verdict changed after its page had taught the other side. The page may have
// changed since, so no count falls below zero.
export function unlearn(model,words,kept){
 const side=kept?0:1,key=kept?'kept':'refused';model[key]=Math.max(0,model[key]-1);
 for(const word of words)if(Object.hasOwn(model.words,word))model.words[word][side]=Math.max(0,model.words[word][side]-1);
 return model;
}
// What a judged site's front page taught, per domain: 2 as a kept company, 3 as a refused one, minus the day number when
// the page could not be read. Older rows hold 1 (taught, side not noted) and 0 (not read, day not noted).
const KEPT=2,REFUSED=3,dayOf=ms=>Math.floor(ms/DAY);
// Due again: a page that could not be read, a month later (a company whose site was down for an hour taught nothing for
// ever before 26 Dec 2026), and a company whose verdict changed since its page taught the other side.
const lessonDue=(mark,kept,now)=>mark===undefined||mark===0||(mark<0?dayOf(now)+mark>=30:mark>1&&mark!==(kept?KEPT:REFUSED));
// How much a page looks like the kept companies: the mean of its strongest words, above zero for "like kept".
export function likeness(model,words){
 if(!(model?.kept>=ENOUGH&&model?.refused>=ENOUGH))return null;
 const weights=[];
 for(const word of words){
  const at=Object.hasOwn(model.words,word)?model.words[word]:null;if(!at||at[0]+at[1]<4)continue;
  weights.push(Math.log((at[0]+1)/(model.kept+2))-Math.log((at[1]+1)/(model.refused+2)));
 }
 return weights.length?Math.round(1000*weights.sort((a,b)=>Math.abs(b)-Math.abs(a)).slice(0,STRONGEST).reduce((a,b)=>a+b,0)/STRONGEST)/1000:0;
}
// The trade words of the kept companies: words their front pages carry at least twice as often as the refused ones do,
// and that at least two of them have in their own address ("stahlbau" in ten German ones, "smede" in six Danish ones).
// A page word alone is not enough: "flexibilität" is as typical of the kept pages and names no trade. They come from
// this workspace's own verdicts, so a law firm's are other words, and none is written here. The most used first; a
// shorter word goes when a longer one that holds it names at least half as many companies ("stahl", "stahlbau").
const plain=text=>String(text||'').toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/ß/g,'ss').replace(/ø/g,'o').replace(/æ/g,'ae').replace(/[^a-z0-9]/g,'');
const spelled=text=>plain(String(text||'').toLowerCase().replace(/[åÅ]/g,'aa').replace(/[øöØÖ]/g,'oe').replace(/[æäÆÄ]/g,'ae').replace(/[üÜ]/g,'ue'));
export const TRADE_WORDS=4;
// A trade word stands on the front page of at least one kept company in seven. A surname or a company's own name is
// in two addresses and on few pages: on 26 Dec 2026 Apollo would have been asked for "pedersen" (10 of 169 kept Danish
// pages, two addresses) and "aarsleff" beside "stål" (68), "montage" (63) and "smede" (37).
const SHARE=0.15;
export function tradeWords(model,keptDomains,max=TRADE_WORDS){
 if(!(model?.kept>=ENOUGH&&model?.refused>=ENOUGH))return [];
 const names=[...new Set(keptDomains||[])].map(domain=>plain(String(domain).split('.').slice(0,-1).join('.'))).filter(Boolean),found=[];
 for(const [word,at] of Object.entries(model.words||{})){
  if(at[0]<4||at[0]<SHARE*model.kept||(at[0]+1)/(model.kept+2)<2*(at[1]+1)/(model.refused+2))continue;
  const forms=[...new Set([plain(word),spelled(word)])].filter(form=>form.length>=5);if(!forms.length)continue;
  const named=names.filter(name=>forms.some(form=>name.includes(form))).length;
  if(named>=2)found.push({word,forms,named,pages:at[0]});
 }
 const holds=(long,short)=>long.word!==short.word&&long.forms.some(l=>short.forms.some(s=>l.length>s.length&&l.includes(s)));
 const words=[];
 for(const one of found.filter(short=>!found.some(long=>holds(long,short)&&2*long.named>=short.named)).sort((a,b)=>b.named-a.named||b.pages-a.pages||a.word.localeCompare(b.word))){
  // "stål" and "staal" are one word in two spellings: the commoner one is asked for.
  if(words.length<max&&!words.some(w=>w.forms.some(form=>one.forms.includes(form))))words.push(one);
 }
 return words.map(w=>w.word);
}
// The search engine asks with more words than Apollo, and not by company names: the words that stand on kept front pages
// far more often than on refused ones (at least one kept page in eight, at least 3.5 times as often, the refused side
// counted with three pages more so that a word of twelve kept pages and no refused one does not pass). Two spellings a
// short ending apart are one word. On 26 Dec 2026 Denmark gave stålkonstruktion(er), erhvervsbyggeri, altaner,
// specialopgaver, rustfrit, tegning, totalentreprise(r), smedearbejde, hovedentreprise; "montage" (70 kept pages, 27
// refused) and "stål" were not among them, and they were the words that let shops and trade bodies through.
export const ENGINE_WORDS=10;
const OFTEN=3.5,EIGHTH=0.12;
export function engineWords(model,max=ENGINE_WORDS){
 if(!(model?.kept>=ENOUGH&&model?.refused>=ENOUGH))return [];
 const strong=Object.entries(model.words||{}).filter(([word,at])=>word.length>=5&&at[0]>=4&&at[0]>=EIGHTH*model.kept)
  .map(([word,at])=>({word,often:((at[0]+1)/(model.kept+2))/((at[1]+3)/(model.refused+6))})).filter(one=>one.often>=OFTEN).sort((a,b)=>b.often-a.often||a.word.localeCompare(b.word));
 const near=(a,b)=>{const [short,long]=a.length<=b.length?[a,b]:[b,a];return long.startsWith(short)&&long.length-short.length<=2;},groups=[];
 for(const {word} of strong){const group=groups.find(forms=>forms.some(form=>near(form,word)));if(group)group.push(word);else if(groups.length<max)groups.push([word]);}
 return groups;
}
// The commonest words stay. A word seen once so far may come back, so it goes only when there is no room.
function trimmed(words){
 const all=Object.entries(words);
 return all.length<=WORDS?words:Object.fromEntries(all.sort((a,b)=>b[1][0]+b[1][1]-a[1][0]-a[1][1]).slice(0,WORDS));
}
// The unread sites, the likest first. A site not scored yet stands in the middle, in the order it came; one that refused
// us or did not open stands last, since a list could not read it either. Without any score the order does not change.
export function byKind(domains,sites){
 const scores=domains.map(d=>sites?.[d]?.s).filter(Number.isFinite).sort((a,b)=>a-b);
 if(!scores.length)return domains;
 const middle=scores[Math.floor(scores.length/2)],worth=d=>{const row=sites[d];return Number.isFinite(row?.s)?row.s:row?.x?-Infinity:middle;};
 return domains.map((d,i)=>({d,i,w:worth(d)})).sort((a,b)=>a.w===b.w?a.i-b.i:b.w-a.w).map(x=>x.d);
}

const marketOf=criteria=>{const markets=(criteria?.markets||[]).map(m=>String(m||'').trim().toLowerCase()).filter(Boolean);return markets.length===1?markets[0]:'';};
const definition=criteria=>(criteria?.profiles||[]).map(p=>p?.id).filter(Boolean).sort().join('+');
const saved=async(env,workspaceId,market)=>parse((await sql(env,'SELECT row_json FROM company_site_kinds WHERE workspace_id=? AND market=?',workspaceId,market).first())?.row_json);
// The scores of one country, for the start of a list; none when it was sorted for other customers.
export async function siteScores(env,workspaceId,criteria){
 try{const market=marketOf(criteria),row=market?await saved(env,workspaceId,market):null;return row&&row.definition===definition(criteria)?row.sites||{}:{};}
 catch(error){console.warn('[site-kinds] scores not read',clean(error?.message||error));return {};}
}
// For a running list: how like the kept companies a page it has just read is. Null while nothing is learned for these
// customer profiles in this country; then the list checks its pages in the order it found them, as before.
export async function pageLikeness(env,workspaceId,criteria){
 try{
  const market=marketOf(criteria),row=market?await saved(env,workspaceId,market):null;
  return row&&row.definition===definition(criteria)&&row.model?page=>likeness(row.model,pageWords(page)):null;
 }catch(error){console.warn('[site-kinds] model not read',clean(error?.message||error));return null;}
}
// For the start of a list. It never stops one: without an answer the order stays as it is.
export async function sortedByKind(env,workspaceId,domains,criteria){
 try{
  const market=marketOf(criteria),row=market&&domains.length?await saved(env,workspaceId,market):null;
  return row&&row.definition===definition(criteria)?byKind(domains,row.sites):domains;
 }catch(error){console.warn('[site-kinds] order not read',clean(error?.message||error));return domains;}
}

// What the free Apollo source did for a country, for the screen: null before its first turn.
export async function apolloSource(env,workspaceId,market){
 const got=(await saved(env,workspaceId,clean(market,90).toLowerCase()))?.apollo;
 return got?{status:got.full?'enough_waiting':got.status,triedAt:got.triedAt,added:got.added||0}:null;
}

// The trade words the next turn would ask Apollo for, for the owner's check of the source.
const ofDefinition=who=>{const wanted=new Set(String(who||'').split('+').filter(Boolean));return r=>{const ids=String(r.profiles||'').split('+').filter(Boolean);return wanted.size?ids.some(id=>wanted.has(id)):!ids.length;};};
export async function savedTradeWords(env,workspaceId,market){
 const place=clean(market,90).toLowerCase(),row=await saved(env,workspaceId,place);if(!row)return [];
 const kept=(await sql(env,`SELECT domain,json_extract(row_json,'$.profiles') profiles FROM company_market_map WHERE workspace_id=? AND market=? AND state='graded' AND json_extract(row_json,'$.below') IS NULL ORDER BY updated_at DESC,domain LIMIT 3000`,workspaceId,place).all()).results||[];
 return tradeWords(row.model,kept.filter(ofDefinition(row.definition)).map(r=>r.domain));
}

// Every hour: first the judged sites of a workspace and country are learned from, then its unread contract winners
// and the unread sites of its map are scored. A site is scored again once half as many examples more are known. The order asked for is the newest
// list's: its industries say which contracts, its customer profiles say whose verdicts count.
export async function runSiteKinds(env,{now=Date.now(),limit=SITE_KINDS_PER_HOUR,robots=readRobots,read=(url,signal)=>fetchDirectPublicPage(url,{signal}),winners=contractWinnerSites,apollo=apolloCompanySites,held=heldFrontPages,engine=unmetSites}={}){
 const at=new Date(now).toISOString(),started=Date.now(),late=()=>Date.now()-started>RUN_MS,count={places:0,learned:0,relearned:0,scored:0,unopened:0,unsaved:0,unasked:0,apollo:0,reopened:0,lent:0,engine:0};
 const lists=(await sql(env,`SELECT workspace_id,json_extract(input_json,'$.markets') markets,json_extract(input_json,'$.profiles') profiles,json_extract(input_json,'$.target.industries') industries FROM company_lists
  WHERE updated_at>=datetime(?,'-45 days') AND json_array_length(input_json,'$.markets')=1 AND json_array_length(input_json,'$.target.industries')>0 AND json_extract(input_json,'$.taskId') IS NULL ORDER BY updated_at DESC LIMIT 400`,at).all()).results||[];
 const places=new Map();
 for(const l of lists){
  const criteria={markets:parse(l.markets,[]),profiles:parse(l.profiles,[]),target:{industries:parse(l.industries,[])}},market=marketOf(criteria),key=l.workspace_id+'\0'+market;
  if(market&&!places.has(key))places.set(key,{workspaceId:l.workspace_id,market,criteria});
 }
 const seen=new Map(((await sql(env,'SELECT workspace_id,market,updated_at FROM company_site_kinds').all()).results||[]).map(r=>[r.workspace_id+'\0'+r.market,r.updated_at]));
 const queue=[...places].sort(([a],[b])=>String(seen.get(a)||'').localeCompare(String(seen.get(b)||''))).map(([,place])=>place);
 let left=limit;
 for(const [i,{workspaceId,market,criteria}] of queue.entries()){
  if(left<=0||late())break;
  // What one place does not use the others may: one that used up its share comes back at the end of the queue. The first
  // live run gave half of its eighty reads to two workspaces that had nothing to read (25 Dec 2026).
  let share=Math.max(20,Math.ceil(left/(queue.length-i)));
  const who=definition(criteria),old=await saved(env,workspaceId,market);
  const row=old?.definition===who?old:{definition:who,model:{kept:0,refused:0,words:{}},learned:{},sites:{},...(old?.apollo?{apollo:old.apollo}:{})};
  // A front page the search engine holds is not opened again and costs none of the hour's reads. On 26 Dec 2026, 515
  // Danish sites waited for a score at 160 reads an hour while the engine already held the pages of nearly all of them.
  const open=async(all,use)=>{
   const have=await held(env,all,{now}).catch(error=>{count.unasked++;console.warn('[site-kinds] held pages not read',clean(error?.message||error));return new Map();}),domains=[];
   for(const domain of all){const words=have.has(domain)?pageWords(have.get(domain)):[];if(words.length>=ENOUGH){count.lent++;use(domain,words,'');}else domains.push(domain);}
   let next=0;
   await Promise.all(Array.from({length:Math.min(AT_ONCE,domains.length)},async()=>{
    for(let domain;share>0&&left>0&&!late()&&(domain=domains[next++]);){
     share--;left--;let words=[],why='';
     try{
      const url='https://'+domain+'/',rules=await robots(domain,AbortSignal.timeout(PAGE_MS));
      if(!robotsAllow(rules,url))why='refused';
      else{const page=await read(url,AbortSignal.timeout(PAGE_MS));words=pageWords(page?.data||page);if(words.length<ENOUGH)why='empty';}
     }catch(error){why=[401,403,429,451].includes(Number(error?.status))?'refused':'failed';}
     if(why)count.unopened++;use(domain,words,why);
    }
   }));
  };
  // Only a verdict on what the company is teaches: a missing proof or an unread page says nothing about its kind.
  const judged=(await sql(env,`SELECT domain,state,json_extract(row_json,'$.profiles') profiles FROM company_market_map WHERE workspace_id=? AND market=? AND ((state='graded' AND json_extract(row_json,'$.below') IS NULL)
   OR (state='refused' AND json_extract(row_json,'$.check') IN ('excluded','commercial_not_supported'))) ORDER BY updated_at DESC,domain LIMIT 3000`,workspaceId,market).all()).results||[];
  const mine=judged.filter(ofDefinition(who));
  // One of each in turn, so that a run that stops early has examples of both.
  // Never met first; then changed verdicts and pages that could not be read a month ago.
  const mark=r=>Object.hasOwn(row.learned,r.domain)?row.learned[r.domain]:undefined,met=r=>mark(r)===undefined?0:1;
  const news=mine.filter(r=>lessonDue(mark(r),r.state==='graded',now)).sort((a,b)=>met(a)-met(b)),sides=[news.filter(r=>r.state==='graded'),news.filter(r=>r.state!=='graded')],lessons=[];
  for(let n=0;n<Math.max(sides[0].length,sides[1].length);n++)for(const side of sides)if(side[n])lessons.push(side[n]);
  const kept=new Map(lessons.map(r=>[r.domain,r.state==='graded']));
  await open([...kept.keys()],(domain,words,why)=>{
   const before=Object.hasOwn(row.learned,domain)?row.learned[domain]:undefined,side=kept.get(domain);
   // A changed verdict whose page cannot be read today keeps its old lesson and is asked again the next hour.
   if(why){if(!(before>1))row.learned[domain]=-dayOf(now);return;}
   if(before>1){unlearn(row.model,words,before===KEPT);row.model.turned=(row.model.turned||0)+1;count.relearned++;}
   row.learned[domain]=side?KEPT:REFUSED;learn(row.model,words,side);count.learned++;
  });
  // A lesson taken back and given to the other side leaves the number of examples as it was, yet changes the model
  // twice, so it counts as two examples more: saved scores of sites are then made again like after any other growth.
  const known=row.model.kept+row.model.refused+2*(row.model.turned||0),ready=row.model.kept>=ENOUGH&&row.model.refused>=ENOUGH;
  if(ready&&share>0&&!late()){
   // The scores so far: the day's new winners replace the list of sites, not what is known of a site that stays unread.
   const before=row.sites;
   if(!row.asked||Date.parse(row.asked)<=now-DAY){
    const found=await winners(criteria,{now}).catch(error=>{count.unasked++;console.warn('[site-kinds] contract winners not asked',clean(error?.message||error));return null;});
    // An incomplete answer is used, and asked for again the next hour.
    if(found?.sites?.length){
     const {sites}=winnersInOrder(found,await metDomains(env,workspaceId,found.sites,criteria));
     row.sites=Object.fromEntries(sites.map(d=>[d,before[d]||{}]));if(found.status==='checked')row.asked=at;
    }
   }
   // Sites found by a search or brought by a person, and read by no list yet, are sorted with them.
   let unread=await unreadSites(env,workspaceId,criteria);
   const take=()=>{for(const d of unread)if(!Object.hasOwn(row.sites,d)&&scoutPublisher('https://'+d+'/'))row.sites[d]=before[d]||{};};take();
   // Once a day the customer's own Apollo account names more companies, without credits: first those filed under the
   // trade words of the kept companies, then those of the chosen industries.
   const words=tradeWords(row.model,mine.filter(r=>r.state==='graded').map(r=>r.domain)),waiting=()=>Object.values(row.sites).filter(s=>!s.x&&!Number.isFinite(s.s)).length;
   if(!row.apollo?.at||Date.parse(row.apollo.at)<=now-DAY){
    const stocked=unread.length>=STOCK;
    const full=unread.length>=LARGEST||(stocked&&!words.length)||waiting()>=WAITING;
    if(full)row.apollo={...row.apollo,full:true,triedAt:at};
    else{
      const found=await apollo(env,workspaceId,criteria,{next:row.apollo?.next,words,wordsOnly:stocked}).catch(error=>({status:'unreachable',sites:[],next:row.apollo?.next||{},problem:clean(error?.message||error)}));
      const {added}=found.sites.length?await offerSites(env,workspaceId,market,found.sites,{ownSite:scoutPublisher,via:'apollo',now:at}):{added:0};
      // Asked again the next hour without an answer, and also after a refusal of the key or the settings: once the user has
      // put it right, the source works and its reason disappears from the screen.
      row.apollo={...(['checked','partial','not_run'].includes(found.status)?{at}:{}),triedAt:at,status:found.status,next:found.next,added:(row.apollo?.added||0)+added,...(found.problem?{problem:found.problem}:{})};
      count.apollo+=added;if(added){unread=await unreadSites(env,workspaceId,criteria);take();}
    }
   }
   // Sites no list could open are read first, they are few: one that opens now and looks like the kept companies is
   // given back to the next list for one more try (company-market-map.js closedSites).
   const closed=new Set((await closedSites(env,workspaceId,market).catch(error=>{count.unasked++;console.warn('[site-kinds] closed sites not read',clean(error?.message||error));return [];})).filter(d=>scoutPublisher('https://'+d+'/'))),again=[];
   for(const d of closed)if(!Object.hasOwn(row.sites,d))row.sites[d]=before[d]||{};
   // A closed site is tried once whatever this job noted about it before the list refused it (an old score or a failed
   // read would rest it for a month or for ever); `c` marks that this try was made.
   const retry=(d,s)=>closed.has(d)&&!s.c;
   const first=([d,s])=>retry(d,s)?0:Number.isFinite(s.s)?2:1;
   const score=async()=>{
    const due=Object.entries(row.sites).filter(([d,s])=>retry(d,s)||(s.x?Date.parse(s.at)<=now-30*DAY:!Number.isFinite(s.s)||known>=1.5*s.n)).sort((a,b)=>first(a)-first(b)).map(([d])=>d);
    await open(due,(domain,words,why)=>{row.sites[domain]={...(why?{x:why,at}:{s:likeness(row.model,words),n:known}),...(closed.has(domain)?{c:at}:{})};if(!why)count.scored++;if(closed.has(domain)&&row.sites[domain].s>0)again.push(domain);});
   };
   await score();
   // Every hour the search engine names companies of this country that the workspace has never met and whose pages carry
   // the trade words of the kept ones. Only while few sites wait: what was just scored is no longer waiting.
   if(words.length&&unread.length<STOCK&&waiting()<WAITING&&!late()){
    // First the companies that carry three of the learned words; when fewer than an hour's share are left, the ones with
    // two, marked as the second choice (site_index_2) so that what lists make of each group can be counted apart.
    const strong=engineWords(row.model),ask=more=>engine(env,workspaceId,{market,words,strong,...more}).catch(error=>{count.unasked++;console.warn('[site-kinds] engine not asked',clean(error?.message||error));return [];});
    const found=await ask({limit:ENGINE_FINDS}),next=found.length<ENGINE_FINDS&&strong.length?await ask({second:true,limit:ENGINE_FINDS-found.length}):[];
    let added=0;
    for(const [sites,via] of [[found,'site_index'],[next,'site_index_2']])if(sites.length)added+=(await offerSites(env,workspaceId,market,sites,{ownSite:scoutPublisher,via,now:at})).added;
    if(added){count.engine+=added;row.engine={at,added:(row.engine?.added||0)+added};unread=await unreadSites(env,workspaceId,criteria);take();await score();}
   }
   if(again.length)count.reopened+=await markOpened(env,workspaceId,market,again,at).catch(error=>{count.unasked++;console.warn('[site-kinds] opened sites not marked',clean(error?.message||error));return 0;});
  }
  if(share<=0)queue.push(queue[i]);
  row.model.words=trimmed(row.model.words);if(i<places.size)count.places++;
  try{await sql(env,`INSERT INTO company_site_kinds(workspace_id,market,row_json,updated_at) VALUES(?,?,?,?) ON CONFLICT(workspace_id,market) DO UPDATE SET row_json=excluded.row_json,updated_at=excluded.updated_at`,workspaceId,market,JSON.stringify(row),at).run();}
  catch(error){count.unsaved++;console.warn('[site-kinds] not saved',clean(error?.message||error));}
 }
 // A source that could not be asked is no empty answer: the hour is recorded as partial, never as a completed run.
 return {status:count.unsaved||count.unasked?'partial':'completed',...count};
}
