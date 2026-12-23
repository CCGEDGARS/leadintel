// Trade-fair exhibitor directories as a company source (owner request 23 Dec 2026, after reading a national export
// agency's stand pages: its exporters meet buyers at fairs, and the fair's own exhibitor list is where those companies
// are printed). Measured the same day on two fairs run on Koelnmesse's site software: with a country code in the
// address, one page read returns that country's exhibitors, twenty to a page, each as a link to the fair's own page
// for the exhibitor. This module only builds that address and reads the returned links. It reads nothing itself,
// knows no fair by name and no industry: the directory address comes from the seller's own event or profile.
const DIRECTORY_PATH=/^\/[a-z0-9-]+-(?:exhibitors\/list-of-exhibitors|aussteller\/ausstellerverzeichnis)\/?$/i;
const EXHIBITOR_PATH=/^\/(?:exhibitor|aussteller)\/[^/]+\/?$/i;
const PAGE_SIZE=20;
const parse=value=>{try{const url=new URL(String(value||''));return url.protocol==='https:'&&!url.username&&!url.password?url:null;}catch{return null;}};

// A directory this module can filter by country, or '' when the address has another shape (then the caller keeps its
// ordinary search and says the directory could not be filtered, never an empty participant list presented as complete).
export function fairDirectoryCountryUrl(directoryUrl,countryCode,start=0){
 const url=parse(directoryUrl),code=String(countryCode||'').trim().toUpperCase();
 if(!url||!DIRECTORY_PATH.test(url.pathname)||!/^[A-Z]{2}$/.test(code)||!Number.isInteger(start)||start<0||start%PAGE_SIZE)return '';
 return url.origin+url.pathname.replace(/\/?$/,'/')+'?route=aussteller/blaettern&&start='+start+'&paginatevalues='+encodeURIComponent(JSON.stringify({stichwort:'',suchart:'alle',land:code}));
}

// Exhibitors printed on one directory page: the fair's own exhibitor pages only, each once, named as the fair names it.
// `more` says a full page came back, so the next page may hold more; it is never a claim that the list is complete.
export function fairDirectoryExhibitors(pageUrl,links){
 const page=parse(pageUrl),found=[],seen=new Set();
 if(!page||!Array.isArray(links))return {exhibitors:found,more:false,nextStart:0};
 for(const link of links){
  const url=parse(link?.url),name=String(link?.text||'').split(/\r?\n/).map(line=>line.replace(/\s+/g,' ').trim()).find(Boolean)||'';
  if(!url||url.origin!==page.origin||!EXHIBITOR_PATH.test(url.pathname)||url.search||seen.has(url.pathname))continue;
  if(name.length<2||name.length>160||!/\p{L}/u.test(name)||/^(?:details?|more|mehr|weiter|read more|zum aussteller)$/i.test(name))continue;
  seen.add(url.pathname);found.push({name,sourceUrl:url.origin+url.pathname});
 }
 const start=Number(page.searchParams.get('start'))||0;
 return {exhibitors:found,more:found.length>=PAGE_SIZE,nextStart:start+PAGE_SIZE};
}
