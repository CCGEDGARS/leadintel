import '../../customer/discovery-engine.js';
import {scoutPublisher} from './scout-primary.js';
import {localQueries,localRoles,reverseQuery} from './scout-local-search.js';
const D=globalThis.LeadIntelDiscovery;
const fold=s=>String(s||'').normalize('NFC').trim().replace(/\s+/gu,' ').toLowerCase();
const publisher=url=>new URL(url).hostname.split('.').slice(/\.(?:co\.uk|com\.au|co\.nz|com\.br)$/.test(new URL(url).hostname)?-3:-2).join('.');
function allowed(url,c){
 if(!scoutPublisher(url)||url.length>350)return false;
 const u=new URL(url);
 return !u.search&&!u.hash&&!D.isBlockedDomain(D.canonicalDomain(url))&&
 publisher(url)!==publisher('https://'+c.domain)&&!/(?:^|\.)(linkedin|facebook|instagram|twitter|x|youtube)\.com$/i.test(u.hostname);
}
const historical=/former|previous|retired|no longer|tidigare|tidligere|forhenværende|ehemalig|voormalig|entinen|pension|f\.\s*d\.|ex[- ]|vacancy|vacature|ledig stilling|jobbannons|ställena|stellenangebot|haemme/i;
const billing=/invoice|billing|accounts payable|faktura|fakturering|rechnung|factuur|laskutus|iban|bankgiro|payment due/i;

// A single delimited record must bind employer, name and a requested title.
// Preserve only those fields. No snippets, documents, addresses or numbers.
export function extractReview(c,url,body,now=Date.now()){
 if(!allowed(url,c)||typeof body!=='string')return [];
 const text=body.slice(0,80000).normalize('NFC');
 const roles=new Set(localRoles(c).map(fold));
 const german=/^(de|deutschland|germany)$/i.test(c.market);
 if(german){
  const wanted=String(c.buyerRoles||'');
  for(const [request,stem] of [[/procure|purchas|einkauf/i,'Einkaufs'],[/project|projekt/i,'Projekt'],[/production|produktion/i,'Produktions'],[/workshop|werkstatt/i,'Werkstatt'],[/montage|installation/i,'Montage']]){
   if(request.test(wanted))for(const suffix of ['leiter','leiterin','leitung'])roles.add(fold(stem+suffix));
  }
 }
 const invoice=billing.test(url+' '+text.slice(0,1000));
 const out=[];
 let excluded=false;
 for(const raw of text.split('\n')){
  if(german&&/^#{1,6} /.test(raw))excluded=historical.test(raw)||/archiv|ausgeschieden|stellenanzeige/i.test(raw);
  if(excluded)continue;
  if(raw.length>320||historical.test(raw))continue;
  const line=raw.replace(/[*#]/g,'').trim().replace(german?/^\|\s*|\s*\|$/g:/^$/, '');
  const date=line.match(/\b20\d\d-\d\d-\d\d\b/)?.[0]||'';
  const fields=line.split(/\s*[,|;•–—]\s*|\s+-\s+/).filter(Boolean).map(s=>s.trim());
  const i=fields.findIndex(s=>fold(s)===fold(c.company));
  if(i<0||fields.length>4)continue;
  const title=fields.find(s=>roles.has(fold(s)));
  const names=fields.filter(s=>s!==title&&fold(s)!==fold(c.company)&&/^\p{Lu}[\p{L}'’-]+(?: \p{Lu}[\p{L}'’-]+){1,3}$/u.test(s)&&D.hasFullBuyerName(s));
  if(!title||names.length!==1||fields.length!==(date?4:3)||date&&!fields.includes(date))continue;
  const time=Date.parse(date);
  if(date&&(!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==date||time>now||now-time>365*86400000))continue;
  out.push({name:names[0],title,url,date,referenceOnly:invoice||billing.test(raw),order:fields.filter(s=>s!==date).map(s=>s===title?'r':s===names[0]?'n':'c').join('')});
  if(out.length>=6)break;
 }
 return out;
}
export function reconcileReview(rows){
 const groups=new Map();
 for(const row of rows){
  const key=fold(row.name)+'|'+fold(row.title);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(row);
 }
 return [...groups.values()].map(group=>{
  const first=group[0],dated=group.filter(r=>r.date&&!r.referenceOnly);
  const corroborated=dated.some(a=>dated.some(b=>publisher(a.url)!==publisher(b.url)&&a.date!==b.date&&a.order!==b.order));
  return {name:first.name,title:first.title,status:corroborated?'corroborated':'unconfirmed',
   sources:[...new Map(group.map(({url,date,referenceOnly})=>[url,{url,date,referenceOnly}])).values()]};
 }).sort((a,b)=>a.status.localeCompare(b.status)).slice(0,8);
}
export async function researchExternal(c,{index,page,interrupt,links:existing=[],now=Date.now()}){
 const hosts=new Set(),rows=[];
 let searches=0,reads=0,failed=0;
 const queries=localQueries(c);
 for(const step of [0,1,2]){
  if(step>(c.searchLimit??2))break;
  // Pivot from a read, non-financial publication to an independent publisher.
  const lead=rows.find(r=>!r.referenceOnly&&r.date);
  const query=step===2&&lead?reverseQuery(c,lead):queries[step-1];
  let links;
  try{if(query){searches++;links=await index(query);}else links=existing;}
  catch(e){if(interrupt(e))throw e;failed++;break;}
  for(const url of links){
   if(!allowed(url,c)||hosts.has(publisher(url)))continue;
   hosts.add(publisher(url));reads++;
   try{rows.push(...await page(url,now));}
   catch(e){if(interrupt(e))throw e;failed++;}
   if(reads>=(c.readLimit??3)||rows.length)break;
  }
  if(reads>=(c.readLimit??3)||reconcileReview(rows).some(r=>r.status==='corroborated'))break;
 }
 return {company:c.company,domain:c.domain,market:c.market,searches,reads,failed,items:reconcileReview(rows)};
}
