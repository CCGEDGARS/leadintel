'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
require('../discovery-engine.js');
const D=globalThis.LeadIntelDiscovery;
// Invented company and people; the menus and cards are laid out as on real Danish sites read on 24 December 2026.
const root='https://eksempelstaal.dk/';
const run=async(paths,{website=root,...options}={})=>{
  const menu=paths.map(path=>`[Side](${new URL(path,root).href})`).join('\n\n'),calls=[];
  const candidate={company:'Eksempel Stål A/S',domain:'eksempelstaal.dk',website,market:'Denmark',people:[]};
  await D.runOfficialContactResearch(candidate,{rows:[],search:async()=>[],readPage:async url=>{calls.push(url.replace(root,'/'));return {url,markdown:menu+'\n\nEksempel Stål A/S'};},peopleFirst:true,siteOnly:true,maxPages:8,maxDurationMs:20000,...options});
  return calls;
};
test('staff pages in the site language are read before their copies in other languages',async()=>{
  const calls=await run(['en/about/','no/om-oss/','sv/om-oss/','en/contact/','de/kontakt/','om-os/','kontakt/','om-os/organisation/','kontakt/ledergruppe/']);
  const own=['/om-os/','/kontakt/','/om-os/organisation/','/kontakt/ledergruppe/'];
  for(const path of own)assert.ok(calls.includes(path),path+' in '+calls.join());
  const lastOwn=Math.max(...own.map(path=>calls.indexOf(path)));
  assert.ok(calls.every((path,index)=>!/^\/(?:en|no|sv|de)\//.test(path)||index>lastOwn),calls.join());
});
test('a copy in another language is still read when the site has nothing else',async()=>{
  assert.ok((await run(['en/contact/','en/people/'])).includes('/en/people/'));
});
test('a site whose own address is the English one keeps its English pages first',async()=>{
  const calls=await run(['en/people/','de/kontakt/'],{website:root+'en/'});
  assert.ok(calls.indexOf('/en/people/')<calls.indexOf('/de/kontakt/'),calls.join());
});
test('contact-card downloads never use up a page read',async()=>{
  const calls=await run(['kontakt/','wp-content/themes/eksempel/inc/download-vcard.php?person=133','wp-content/themes/eksempel/inc/download-vcard.php?person=134','team/mette-lund.vcf','kontakt/ledelse/']);
  assert.ok(calls.includes('/kontakt/ledelse/'));
  assert.ok(!calls.some(path=>/vcard|\.vcf/.test(path)),calls.join());
});
const people=markdown=>D.discoverCompanyContacts([{url:root+'kontakt/',markdown,sourceRead:true,extractedAt:'2026-12-24T12:00:00.000Z'}],{company:'Eksempel Stål A/S',domain:'eksempelstaal.dk',market:'Denmark',people:[]},[]);
test('an italic or invisibly prefixed job title is kept without its marks',()=>{
  const found=people('## Salg\n\n**Tore Testesen** _Strategisk salgsdirektør_\n\nTel.: [(+45) 11 22 33 44](tel:+4511223344)\n\nMail: [tt@eksempelstaal.dk](mailto:tt@eksempelstaal.dk)\n\n**Mette Lund** \u200b _Produktionschef_\n\nMail: [ml@eksempelstaal.dk](mailto:ml@eksempelstaal.dk)\n');
  assert.deepEqual(found.map(person=>[person.name,person.title,person.publicEmail]).sort(),[['Mette Lund','Produktionschef','ml@eksempelstaal.dk'],['Tore Testesen','Strategisk salgsdirektør','tt@eksempelstaal.dk']]);
});
test('an underscore inside an address is kept',()=>{
  const found=people('**Tore Testesen**\n\nProduktionschef\n\nMail: [tore_testesen@eksempelstaal.dk](mailto:tore_testesen@eksempelstaal.dk)\n');
  assert.equal(found[0]?.publicEmail,'tore_testesen@eksempelstaal.dk');
});
test('a page with long encoded pictures is read quickly, and a spelled-out address is still decoded',()=>{
  const icons=Array.from({length:12},(_,i)=>'![](https://maps.eksempel.dk/i'+i+'?svg='+'g%3E%3Cpath%20fill%3D'.repeat(140)+')').join('\n\n');
  const cards=Array.from({length:25},(_,i)=>'**Tore Testesen'+'abcdefghijklmnopqrstuvwxy'[i]+'**\n\nProjektleder\n\nMail: [t'+i+'@eksempelstaal.dk](mailto:t'+i+'@eksempelstaal.dk)').join('\n\n');
  const started=process.cpuUsage(),found=people(icons+'\n\n**Mette Lund**\n\nProduktionschef\n\nMail: ml (at) eksempelstaal (dot) dk\n\n'+cards);
  const used=process.cpuUsage(started),seconds=(used.user+used.system)/1e6;
  assert.ok(seconds<5,'took '+seconds+' s');
  assert.ok(found.some(person=>person.name==='Mette Lund'&&person.publicEmail==='ml@eksempelstaal.dk'),JSON.stringify(found.find(person=>person.name==='Mette Lund')));
});
