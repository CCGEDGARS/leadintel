// Winners of public contracts as companies a list reads (Scout program, task 4; owner, 24 Dec 2026). By then the
// Danish map held four sites nobody had read: lists filled from what earlier searches had found, and that stock was
// used up. Every contract above the EU threshold is published in TED with the winner's name and often its website:
// 307 Danish construction awards in twelve months, 1,724 German ones with a website in six. The notices are official,
// free, may be reused, and need no login and no AI.
//
// A notice only says where to look. The company is read on its own pages and passes every check of the list, like a
// company a search found. The trades come from the industries chosen for the list, so any kind of seller has them.
import {countryDomain} from './company-market-map.js';

const TED_SEARCH='https://api.ted.europa.eu/v3/notices/search';
const FIELDS=['publication-number','main-classification-proc','winner-name','winner-country','winner-internet-address','winner-email','buyer-internet-address','buyer-email'];
const PAGE=250,PAGES=3,DAYS=365,DAY=864e5;
export const CONTRACT_WINNERS='Winners of public contracts (TED)';
// Countries whose public buyers publish in TED, as the codes TED prints.
const TED_COUNTRY={at:'AUT',be:'BEL',bg:'BGR',hr:'HRV',cy:'CYP',cz:'CZE',dk:'DNK',ee:'EST',fi:'FIN',fr:'FRA',de:'DEU',gr:'GRC',hu:'HUN',ie:'IRL',it:'ITA',lv:'LVA',lt:'LTU',lu:'LUX',mt:'MLT',nl:'NLD',pl:'POL',pt:'PRT',ro:'ROU',sk:'SVK',si:'SVN',es:'ESP',se:'SWE',no:'NOR',is:'ISL',li:'LIE',ch:'CHE'};
// What public buyers call the work of an industry: NACE division -> the start of the procurement code (CPV) of the
// contracts its companies win. An industry that does not sell to public buyers under a code of its own (wholesale,
// retail, public administration) has none.
const TRADES={'01':'03 77','02':'77','05':'09','06':'09','08':'14','10':'15','11':'15','13':'19 395','14':'18','15':'19','16':'4419 4422','17':'30197 22','18':'798','19':'09','20':'24','21':'336','22':'195 441','23':'441','24':'4433 4431','25':'4421 4431 446 45223 4526','26':'30 32 33 38','27':'31','28':'42 43','29':'34','30':'345 346 347','31':'39','32':'33 37','33':'50 51','35':'09 65','36':'65','37':'904','38':'905','39':'907','41':'4521 45','42':'45221 45222 4523 4524 4525 45','43':'45','49':'60','50':'606','51':'604','52':'63','53':'64','55':'551','56':'553 555','58':'22 48','59':'92','61':'642','62':'72 48','63':'72','64':'661','65':'665','66':'66','68':'70','69':'791 792','70':'794','71':'71','72':'73','73':'793','74':'799 795','75':'852','78':'796','79':'635','80':'797','81':'909 773','82':'799 795','85':'80','86':'851','87':'853','88':'853','90':'923','91':'925','93':'926','95':'503','96':'98'};
const clean=(v,max=200)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,max);
const flat=v=>v==null?[]:Array.isArray(v)?v.flatMap(flat):typeof v==='object'?Object.values(v).flatMap(flat):[clean(v,300)].filter(Boolean);
const host=v=>{try{return new URL(/^https?:\/\//i.test(v)?v:'https://'+v).hostname.replace(/^www\./,'').toLowerCase();}catch{return '';}};

export const contractTrades=industries=>[...new Set((industries||[]).flatMap(code=>(TRADES[code]||'').split(' ')).filter(code=>/^\d{2,8}$/.test(code)))].slice(0,20);
export const contractQuery=(alpha3,trades,since)=>`winner-country=${alpha3} AND classification-cpv IN (${trades.map(code=>code.padEnd(8,'0')).join(' ')}) AND form-type=result AND publication-date>=${since.replace(/-/g,'')} SORT BY publication-number DESC`;

// Which of the chosen trades a contract is about, as the place of its winners in the reading order: a trade of its
// own (buildings, bridges, steel structures) or a whole project under a general code first, and last what only the
// broad code covers. A list reads forty of these sites at most. By date alone the first thirty German ones were
// mostly painters, floor layers and electricians, for a seller who had chosen construction and metal products.
const WHOLE='whole',REST='rest';
function tradeOf(subject,trades){
 const own=trades.filter(code=>subject.startsWith(code)&&!trades.some(other=>other!==code&&other.startsWith(code))).sort((a,b)=>b.length-a.length)[0];
 if(own)return own;
 const general=subject.replace(/0+$/,'');
 return trades.some(code=>code.startsWith(general))?WHOLE:REST;
}
// The websites the notices print for their winners: one from every trade in turn, the newest contract first. Pure.
// Not used: a notice whose own subject is another trade (an adviser's or a gardener's contract that also names building
// work); one with winners from several countries, since it does not say which site is whose; the buyer's own site.
// Without a website the winner's e-mail address names it, when the address carries the company's name: that leaves out
// mail providers in every country without a list of them.
export const winnerSites=(notices,scope)=>inTurns(winnerGroups(notices,scope));
function winnerGroups(notices,{alpha3,trades}){
 const groups=new Map([...trades,WHOLE,REST].map(trade=>[trade,new Set()]));
 for(const n of notices||[]){
  const subject=flat(n?.['main-classification-proc'])[0]||'';
  if(!trades.some(code=>subject.startsWith(code)))continue;
  const countries=flat(n['winner-country']);if(!countries.length||countries.some(code=>code!==alpha3))continue;
  const buyers=new Set([...flat(n['buyer-internet-address']),...flat(n['buyer-email']).map(mail=>mail.split('@').pop())].map(host));
  const words=flat(n['winner-name']).flatMap(name=>name.toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'').split(/[^\p{L}\p{N}]+/u)).filter(word=>word.length>=4);
  let found=flat(n['winner-internet-address']).map(host);
  if(!found.some(Boolean))found=flat(n['winner-email']).map(mail=>/^[^@\s]+@([^@\s]+\.[a-z]{2,})$/i.exec(mail)?.[1]).filter(Boolean).map(host).filter(site=>words.some(word=>site.split('.').slice(0,-1).join('').replace(/-/g,'').includes(word)));
  for(const site of found)if(site.includes('.')&&!buyers.has(site))groups.get(tradeOf(subject,trades)).add(site);
 }
 return groups;
}
// Every trade in turn, and a trade whose winners became companies here before more often than one whose winners did
// not. The first paid list with this source (Germany, 25 Dec 2026) read thirty winners and kept eight: builders, and
// none of the makers and dealers of goods (drones, school equipment, printing) that the other chosen industries
// brought in equal number. What a trade gave is read from the workspace's own market map, so it holds for any seller;
// a trade nobody has read yet counts as an even chance, which leaves the plain order where nothing is known.
const chance=({kept=0,read=0}={})=>(kept+1)/(read+2);
function inTurns(groups,gave=new Map()){
 const named=[...groups].filter(([trade])=>trade!==REST).map(([trade,sites])=>({sites:[...sites],at:0,taken:0,chance:chance(gave.get(trade))})),sites=new Set();
 for(;;){
  let next=null;
  for(const group of named)if(group.at<group.sites.length&&(!next||group.chance/(group.taken+1)>next.chance/(next.taken+1)))next=group;
  if(!next)break;
  sites.add(next.sites[next.at++]);next.taken++;
 }
 return [...sites,...[...groups.get(REST)||[]].filter(site=>!sites.has(site))];
}
// The unread sites in that order, and what each trade gave so far. `met` holds the sites the workspace has met:
// domain -> true (kept), false (read and refused for what it is) or null (met, but not judged).
export function winnersInOrder({groups=[]},met){
 const gave=new Map(),order=[];
 for(const [trade,sites] of groups.flatMap(country=>[...country])){
  const row=gave.get(trade)||{kept:0,read:0,unread:0};gave.set(trade,row);
  for(const site of sites){const was=met.get(site);if(was===undefined)row.unread++;else if(was!==null){row.read++;if(was)row.kept++;}}
 }
 for(const country of groups)order.push(...inTurns(new Map([...country].map(([trade,sites])=>[trade,[...sites].filter(site=>!met.has(site))])),gave));
 return {sites:[...new Set(order)],trades:Object.fromEntries([...gave].filter(([,row])=>row.read||row.unread))};
}

// TED's own limits are far above this use (700 requests a minute), yet the first live reads from the Worker lost one
// to three of three pages asked at the same moment, a different number each time (24 Dec 2026). So the pages are asked
// one after the other, and one refused for the moment (429 or a server fault) is asked again after the wait TED
// names. Any other refusal is final.
export async function tedPage(body,{fetch,url,signal,pause}){
 for(let attempt=1;;attempt++){
  const response=await fetch(url,{method:'POST',signal,headers:{'Content-Type':'application/json',Accept:'application/json','User-Agent':'LeadIntel market research'},body:JSON.stringify(body)});
  if(response.ok){const payload=await response.json();if(!Array.isArray(payload?.notices))throw new Error('unexpected answer');return payload;}
  const detail=clean(await response.text().catch(()=>''),160);
  if(attempt===3||response.status!==429&&response.status<500)throw new Error('HTTP '+response.status+(detail?' '+detail:''));
  const named=Number(response.headers.get('retry-after'));
  await pause(named>0?Math.min(named*1000,3000):attempt*700);
 }
}

// The sites for a list, or why there are none. It never stops a list: what TED does not answer in time is left out.
export async function contractWinnerSites(criteria,{fetch=globalThis.fetch,now=Date.now(),timeoutMs=8000,url=TED_SEARCH,pause=ms=>new Promise(done=>setTimeout(done,ms))}={}){
 const trades=contractTrades(criteria?.target?.industries),countries=[...new Set((criteria?.markets||[]).slice(0,3).map(market=>TED_COUNTRY[countryDomain(market)]).filter(Boolean))];
 if(!trades.length||!countries.length)return {status:'not_run',sites:[]};
 const since=new Date(now-DAYS*DAY).toISOString().slice(0,10),signal=AbortSignal.timeout(timeoutMs),sites=[],groups=[];let read=0,problem='';
 for(const alpha3 of countries){
  const notices=[];
  for(let page=1;page<=PAGES;page++){
   try{
    const payload=await tedPage({query:contractQuery(alpha3,trades,since),fields:FIELDS,limit:PAGE,page,paginationMode:'PAGE_NUMBER'},{fetch,url,signal,pause});
    read++;notices.push(...payload.notices);
    if(payload.notices.length<PAGE)break;
   }catch(error){problem=clean(error?.message||error,240);console.warn('[contract-winners] TED page not read',problem);break;}
  }
  const found=winnerGroups(notices,{alpha3,trades});groups.push(found);sites.push(...inTurns(found));
 }
 return {status:!problem?'checked':read?'partial':'unreachable',sites:[...new Set(sites)],...(sites.length?{groups}:{}),...(problem?{problem}:{})};
}
