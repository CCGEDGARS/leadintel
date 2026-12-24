// The Strategy profiles are written for the market the seller works on ("contractors in Denmark"), and a user can ask a
// list for another country. The first list for Germany (24 Dec 2026, a seller whose profiles name Denmark) sent two of
// its searches in Danish for Denmark, read seven Danish companies for a German list, and noted against German companies
// that the profile is for Denmark, although the instructions already said that the country of the list goes first.
// So the words the models read name the country of the list. The saved profiles and references are never changed, and
// a list that shares a country with the Strategy reads exactly the same words as before.
import {marketNames,marketsNamed} from './search-places.js';

const same=(a,b)=>{const names=marketNames(b).map(n=>n.trim().toLowerCase());return marketNames(a).some(n=>names.includes(n.trim().toLowerCase()));};
const escaped=text=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

// The Strategy's target markets when the list is for other countries only; otherwise nothing.
export function strategyMarketsLeftOut(listMarkets=[],strategyMarkets=[]){
 const wanted=listMarkets.filter(Boolean),saved=strategyMarkets.filter(Boolean);
 return wanted.length&&saved.length&&!saved.some(s=>wanted.some(w=>same(s,w)))?saved:[];
}
function inListCountry(text,criteria){
 const names=[...new Set(criteria.strategyMarkets.flatMap(marketNames))].filter(Boolean).sort((a,b)=>b.length-a.length);
 if(typeof text!=='string'||!names.length)return text;
 return text.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map(escaped).join('|')})(?![\\p{L}\\p{N}])`,'giu'),()=>criteria.markets.join(' or '));
}
// The criteria as a model reads them.
export function forListCountry(criteria){
 if(!criteria?.strategyMarkets?.length)return criteria;
 const {strategyMarkets,...rest}=criteria,to=text=>inListCountry(text,criteria),list=criteria.markets.join(', '),saved=strategyMarkets.join(', ');
 const texts=(object,keys)=>object&&Object.fromEntries(Object.entries(object).map(([key,value])=>[key,keys.includes(key)?to(value):value]));
 return {...rest,
  countryOfThisList:`This list is for ${list}. The profiles were first written for ${saved}; read them as written for ${list}: the kind of company they describe is wanted in ${list}. A company in ${list} is never outside a profile because of its country. Companies a profile names as examples, and the reference customers, show the kind of company; they may be from ${saved}. Write every search for ${list}, in the language used there, never for ${saved}.`,
  profiles:criteria.profiles?.map(p=>texts(p,['description','exclusions','rationale','value'])),
  profile:texts(criteria.profile,['idealCustomer','exclusions'])};
}
// Planned searches that name only a country this list is not for are dropped. A plan made of nothing else keeps its
// searches with the country of the list in them, so a list never stands without a search.
export function searchesForList(queries,criteria){
 if(!criteria?.strategyMarkets?.length)return queries;
 const own=queries.filter(q=>!marketsNamed(q,criteria.strategyMarkets).length||marketsNamed(q,criteria.markets).length);
 return own.length?own:queries.map(q=>inListCountry(q,criteria));
}
