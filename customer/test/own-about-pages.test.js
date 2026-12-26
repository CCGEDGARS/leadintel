'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
global.window=global;require('../discovery-engine.js');const D=global.LeadIntelDiscovery;
// At 14 of 76 Danish and German companies with no or few people the site's own about or legal page was linked and left
// out, while a guessed address used up a read (26 Dec 2026). Companies and people here are invented.
async function reads(domain,company,home,pages={}){
 const asked=[],base='https://'+domain,site={'/':home,...pages};
 const candidate={company,domain,website:base+'/',market:domain.endsWith('.dk')?'Denmark':'Germany',people:[],buyerDiscovery:{}};
 await D.runOfficialContactResearch(candidate,{rows:[],search:async()=>[],siteOnly:true,peopleFirst:true,maxPages:6,maxDurationMs:5000,readPage:async url=>{
  const u=new URL(url),path=u.pathname+u.search;asked.push(path);if(!(path in site))throw Object.assign(Error('not found'),{status:404});
  return {url,markdown:site[path],links:[],metadata:{sourceURL:url,statusCode:200},sourceRead:true};}});
 return {asked,people:(candidate.buyerDiscovery.officialContactInventory?.contacts||[]).map(p=>p.name)};
}
const filler='\n\nVi har bygget stålhaller i hele landet i mange år og leverer til tiden.';

test('"Om Holm" is the about page, and the staff page linked from it is read',async()=>{
 const out=await reads('holm-staal.dk','Holm Stål A/S','[Om Holm](https://holm-staal.dk/omhs/) [Kontakt](https://holm-staal.dk/kontakt/)'+filler,{'/kontakt/':'Kontakt os'+filler,
  '/omhs/':'[Medarbejdere](https://holm-staal.dk/omhs/medarbejdere/)'+filler,'/omhs/medarbejdere/':'#### Karla Holm\n\nAdministrerende direktør\n\n[kh@holm-staal.dk](mailto:kh@holm-staal.dk)'});
 assert.ok(out.asked.includes('/omhs/medarbejdere/'));assert.ok(!out.asked.includes('/om-os/'),'no guess beside the linked page');
 assert.deepEqual(out.people,['Karla Holm']);
});
test('a legal page behind a query string is read by its label',async()=>{
 const out=await reads('beispiel-mv.de','Beispiel Metall','[Impressum & Datenschutz](https://beispiel-mv.de/?site=impressum) [Kontakt](https://beispiel-mv.de/?site=kontakt)'+filler,{'/?site=impressum':'# Impressum\n\nGeschäftsführer: Jonas Berg'+filler});
 assert.ok(out.asked.includes('/?site=impressum'));assert.deepEqual(out.people,['Jonas Berg']);
});
test('a link about something else is no about page, and without one the guess stays',async()=>{
 const out=await reads('holm-staal.dk','Holm Stål A/S','[Om stålhaller](https://holm-staal.dk/viden/haller/) [Om cookies](https://holm-staal.dk/cookies/)'+filler);
 assert.ok(!out.asked.includes('/viden/haller/'));assert.ok(!out.asked.includes('/cookies/'));assert.ok(out.asked.includes('/om-os/'));
});
