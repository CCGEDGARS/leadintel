import {isSizeListSearch} from './list-size-searches.js';

// The wording of a repeat search. Denmark test 8 (24 Dec 2026) sent word for word two searches earlier lists had
// already sent and a third with the same words in another order; the two brought no new site. Measured the same day by
// sending that list's own seven searches to one web index, top ten hits each: about 10 unseen companies of the right
// kind country-wide, about 18 with a town (a law-firm search: 5 firms country-wide, 9 more in each of two towns). And
// the towns move on from list to list, while the country-wide wording keeps returning the same sites.
// So a search an earlier list already asked goes out for a town instead of the whole country. Towns are general
// knowledge of a market, in the spelling companies use on their own pages, spread over the regions so that a few
// searches cover the country. Nothing here depends on the seller's trade.
const MARKETS=new Map(Object.entries({
 Denmark:[['Danmark'],['Aalborg','Kolding','Odense','Aarhus','Esbjerg','Herning','Køge','Viborg','Horsens','Roskilde','Randers','Silkeborg','Næstved','Holstebro','Sønderborg','København']],
 Norway:[['Norge','Noreg'],['Bergen','Trondheim','Stavanger','Drammen','Kristiansand','Tromsø','Ålesund','Fredrikstad','Hamar','Bodø','Haugesund','Skien','Oslo']],
 Sweden:[['Sverige'],['Göteborg','Malmö','Västerås','Linköping','Umeå','Jönköping','Örebro','Sundsvall','Växjö','Borås','Helsingborg','Karlstad','Luleå','Stockholm']],
 Finland:[['Suomi'],['Tampere','Turku','Oulu','Jyväskylä','Lahti','Kuopio','Vaasa','Pori','Seinäjoki','Joensuu','Lappeenranta','Helsinki']],
 Germany:[['Deutschland'],['München','Hamburg','Stuttgart','Köln','Leipzig','Hannover','Nürnberg','Bremen','Dresden','Dortmund','Frankfurt','Münster','Kassel','Rostock','Freiburg','Berlin']],
 Austria:[['Österreich'],['Linz','Graz','Salzburg','Innsbruck','Klagenfurt','Wels','Dornbirn','St. Pölten','Wien']],
 Netherlands:[['Nederland'],['Rotterdam','Eindhoven','Utrecht','Groningen','Zwolle','Breda','Arnhem','Enschede','Venlo','Leeuwarden','Amsterdam']],
 Poland:[['Polska'],['Poznań','Wrocław','Gdańsk','Kraków','Katowice','Łódź','Szczecin','Lublin','Bydgoszcz','Rzeszów','Białystok','Warszawa']],
 Estonia:[['Eesti'],['Tartu','Pärnu','Narva','Rakvere','Viljandi','Tallinn']],
 Latvia:[['Latvija'],['Liepāja','Daugavpils','Valmiera','Jelgava','Ventspils','Rēzekne','Rīga']],
 Lithuania:[['Lietuva'],['Kaunas','Klaipėda','Šiauliai','Panevėžys','Alytus','Vilnius']],
 France:[['France'],['Lyon','Lille','Nantes','Toulouse','Strasbourg','Bordeaux','Rennes','Marseille','Rouen','Dijon','Paris']],
 'United Kingdom':[['UK','Great Britain'],['Birmingham','Manchester','Leeds','Glasgow','Bristol','Sheffield','Newcastle','Nottingham','Cardiff','Belfast','Southampton','London']],
 Ireland:[['Ireland'],['Cork','Galway','Limerick','Waterford','Dundalk','Dublin']]
}));
// Below this many earlier searches a country-wide wording still finds unseen companies, so only an exact repeat is placed.
const WORN_AFTER=12;
const words=text=>String(text||'').toLowerCase().normalize('NFC').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const phrase=text=>words(text).join(' ');
const escaped=text=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const without=(query,names)=>names.reduce((text,name)=>text.replace(new RegExp(`(^|\\s)(?:(?:in|i)\\s+)?${escaped(name)}(?=[\\s,]|$)`,'giu'),'$1'),query).replace(/\s+/g,' ').trim();
const holds=(text,place)=>(' '+text+' ').includes(' '+phrase(place)+' ');
// A search for one named company, for one website, or for a country's largest companies is not a town's search.
const fixed=query=>/["“”]|\bsite:/u.test(query)||isSizeListSearch(query);

// The listed markets a search names: by the English name, the local one, or one of its towns above.
export function marketsNamed(query,markets=[]){
 const text=phrase(query);
 return markets.filter(market=>market&&[market,...(MARKETS.get(market)||[]).flat()].some(name=>holds(text,name)));
}
export const marketNames=market=>{const name=[...MARKETS.keys()].find(key=>key.toLowerCase()===String(market||'').trim().toLowerCase());return [String(market||''),...(name?MARKETS.get(name)[0]:[])];};
// The same words in another order are the same search.
export const searchForm=query=>words(query).sort().join(' ');

export function placeQueries(queries,{markets=[],asked=[]}={}){
 const earlier=asked.map(phrase),sent=new Set();
 const marketOf=query=>{
  if(markets.length===1)return markets[0];
  const text=phrase(query);
  return markets.find(market=>MARKETS.has(market)&&[market,...MARKETS.get(market)[0]].some(name=>holds(text,name)));
 };
 const key=(query,names,places)=>words(without(query,[...names,...places])).sort().join(' ');
 const used=[...earlier];
 return queries.map(query=>{
  const market=marketOf(query),entry=MARKETS.get(market);
  if(!entry||fixed(query)||!earlier.length){used.push(phrase(query));sent.add(phrase(query));return query;}
  const [local,places]=entry,names=[market,...local],text=phrase(query),named=places.some(place=>holds(text,place));
  const bare=key(query,names,[]),repeated=asked.some(old=>key(old,names,[])===bare);
  if(!repeated&&(named||earlier.length<WORN_AFTER)){used.push(text);sent.add(text);return query;}
  const base=without(query,[...names,...places]);
  if(!base)return query;
  // The town fewest searches have named so far, in the table's order; never the same wording twice.
  const count=place=>used.filter(old=>holds(old,place)).length;
  const free=places.filter(place=>{const next=phrase(base+' '+place);return !earlier.includes(next)&&!sent.has(next);});
  if(!free.length){used.push(text);sent.add(text);return query;}
  const place=free.reduce((best,next)=>count(next)<count(best)?next:best),placed=base+' '+place;
  used.push(phrase(placed));sent.add(phrase(placed));
  return placed;
 });
}
