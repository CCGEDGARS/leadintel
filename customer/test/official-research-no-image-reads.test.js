const {test}=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// Live on 2 Dec 2026 (Buyers job a92e7f43): the official phase read thirteen addresses like
// "/f/thumb?src=%2Ff%2Fblog%2Farticle%2F….jpg&w=370&h=300" as pages of the company. The picture filter looked at the
// path only, and only for links found on a page. A picture is never a contact source, whichever way its address arrives.
const candidate={company:'Eksempel Smedie A/S',domain:'eksempel-smedie.dk',website:'https://eksempel-smedie.dk/',market:'Denmark'};
const site='https://eksempel-smedie.dk/',thumb=name=>`${site}f/thumb?src=%2Ff%2Fblog%2Farticle%2F${name}.jpg&w=370&h=300`;
const pages={[site]:`# Eksempel Smedie\nVi svejser og bukker stål for industrien.\n[Kontakt](${site}kontakt) [Mød teamet](${thumb('team')}) [Kontakt os](${site}media/kontakt.PNG)`,
 [site+'kontakt']:'# Kontakt\nEksempel Smedie A/S, Smedevej 1, 8700 Horsens. Telefon 70 00 00 00, info@eksempel-smedie.dk'};
async function run(search){
 const reads=[];
 await D.runOfficialContactResearch({...candidate,people:[]},{rows:[],peopleFirst:true,search,maxDurationMs:5000,
  readPage:async url=>{reads.push(url);const markdown=pages[url];if(!markdown)throw new Error('not a page');return {url,markdown,links:[],metadata:{sourceURL:url,statusCode:200},sourceRead:true,extractedAt:new Date().toISOString()};}});
 return reads;
}
test('a picture address linked from a company page is not read as a contact source',async()=>{
 const reads=await run(async()=>[]);
 assert.ok(reads.includes(site+'kontakt'),reads.join(' '));
 assert.deepEqual(reads.filter(url=>/thumb|\.png/i.test(url)),[]);
});
test('a picture address returned by a search is not read as a contact source',async()=>{
 const reads=await run(async()=>[{url:thumb('medarbejdere')},{url:site+'f/kontakt-team.webp'},{url:site+'kontakt'}]);
 assert.ok(reads.includes(site+'kontakt'),reads.join(' '));
 assert.deepEqual(reads.filter(url=>/thumb|\.webp/i.test(url)),[]);
});
