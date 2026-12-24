'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
require('../discovery-engine.js');
const D=globalThis.LeadIntelDiscovery;
// Invented company and people. The layout is a real one: each department has its own page under the contact page.
const root='https://eksempelbyg.dk/';
const menu=['kontakt/','kontakt/ledelse/','kontakt/entreprise/','kontakt/find-vej/','kontakt/privatlivspolitik/','kontakt/entreprise/sag-12/','kontakt/tak/','projekter/entreprise/'].map(path=>`[${path.split('/').at(-2)}](${root+path})`).join('\n\n');
const run=async options=>{
  const candidate={company:'Eksempel Byg A/S',domain:'eksempelbyg.dk',website:root,market:'Denmark',people:[]},calls=[];
  await D.runOfficialContactResearch(candidate,{rows:[],search:async()=>[],readPage:async url=>{calls.push(url.replace(root,'/'));return {url,markdown:menu+'\n\n### Mette Lund\n\nDirektør\n\nml@eksempelbyg.dk'};},maxPages:8,maxDurationMs:20000,...options});
  return calls;
};
test('a buyer search reads the department page under the contact page, after the named staff pages',async()=>{
  const calls=await run({peopleFirst:true,siteOnly:true});
  assert.ok(calls.includes('/kontakt/entreprise/'),calls.join());
  assert.ok(calls.indexOf('/kontakt/ledelse/')<calls.indexOf('/kontakt/entreprise/'));
  for(const path of ['/kontakt/find-vej/','/kontakt/tak/','/kontakt/entreprise/sag-12/','/projekter/entreprise/'])assert.ok(!calls.includes(path),path);
});
test('other contact research keeps its narrower choice of pages',async()=>{
  assert.ok(!(await run({})).includes('/kontakt/entreprise/'));
});
