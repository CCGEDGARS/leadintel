// Public buyers on a list page: counties, cities, agencies. The first list for US public buyers (25 Dec 2026, a maker
// of radio links) kept 2 of 10. It read a state's award list, which prints counties as "Clinton" and "Hamilton", and
// searched those bare words: it opened a watch maker, a presidential library and namesake towns. And it refused eight
// counties because their home page does not mention the radio network the state had just paid for.
// So for a list of public buyers the name is searched with its kind and its place, both as the page writes them, and
// the page's own lines about that buyer travel with it as a source. Lists for other industries are not touched.
import '../../customer/us-market.js';

const M=globalThis.LeadIntelCompanyLists;
const PUBLIC_ADMINISTRATION='84';
export const publicBuyerList=criteria=>Boolean(criteria?.target?.industries?.includes(PUBLIC_ADMINISTRATION));
export const publicBuyersListed=' On a list page of public bodies also return for each listed entry fullName and place: fullName is the name with its kind, such as "Clinton County" where the table prints only "Clinton", and place is the state or region the page is about, such as "New York". Copy both from words on the page and leave out what the page does not say. An award, grant or budget page of a public authority that names several receiving bodies is a list page. When a supplied page of a public authority names this public body and the project it is funded for or buys, that passage is evidence of what the body runs: quote it with its url. An award is not proof of an open purchase.';

const squash=text=>String(text??'').replace(/\s+/g,' ').trim();
const letters=text=>squash(text).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'');
const words=text=>squash(text).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const has=(text,phrase)=>(' '+words(text).join(' ')+' ').includes(' '+words(phrase).join(' ')+' ');

// The full name and place the page itself supports; an invented one is dropped.
export function publicBuyer(entry,page){
 const text=squash((page?.title||'')+' '+(page?.text||'')),company=squash(entry?.company).slice(0,180);
 const full=squash(entry?.fullName).slice(0,180),place=squash(entry?.place).slice(0,80);
 const fullName=full&&has(full,company)&&has(text,full)?full:company;
 return {fullName,place:place&&has(text,place)?place:''};
}
// The lines of the list page that say more about this buyer than its name.
export function publicBuyerSource(buyer,page){
 const lines=String(page?.text||'').split(/\n+/).map(line=>line.trim()).filter(line=>has(line,buyer.fullName)&&line.length>=buyer.fullName.length+25&&line.length<=900);
 return lines.length?{url:page.url,text:lines.slice(0,3).join('\n'),links:[],readAt:page.readAt,...(page.receipt?{receipt:page.receipt}:{})}:null;
}
const codeOf=place=>Object.entries(globalThis.LeadIntelUSMarket?.states||{}).find(([,name])=>name.toLowerCase()===place.toLowerCase())?.[0]||'';
// The hit that is this public body's own website: it is headed by the full name or carries it in its address, and it
// names the place. A namesake elsewhere and a news page that mentions the name are not taken.
export function publicBuyerSite(buyer,rows){
 const first=words(buyer.fullName)[0]||'',code=codeOf(buyer.place);
 if(first.length<2)return '';
 for(const row of rows||[]){
  const url=M.url(row?.url);if(!url)continue;
  const host=new URL(url).hostname.toLowerCase(),title=squash(row.title),text=title+' '+squash(row.description);
  const headed=title.split(/\s+[|–—:-]\s+|\s*\|\s*/).some(part=>words(part).join(' ').startsWith(words(buyer.fullName).join(' ')));
  const addressed=letters(host).includes(letters(first));
  if(!has(text,buyer.fullName)&&!letters(host).includes(letters(buyer.fullName)))continue;
  if(!addressed&&!(headed&&/\.(?:gov|us)$/.test(host)))continue;
  if(buyer.place&&!has(text,buyer.place)&&!(code&&(new RegExp('\\b'+code+'\\b').test(text)||new RegExp('(?:^|\\.)[a-z-]*'+code.toLowerCase()+'\\.(?:gov|us)$').test(host))))continue;
  return url;
 }
 return '';
}
// Neither search engine answers `site:*.gov`: three of that list's first four searches used it and returned nothing.
export const withoutWildcardSites=query=>String(query??'').replace(/(?:^|\s)-?site:\S*\*\S*/gi,' ').replace(/\s+/g,' ').trim();
