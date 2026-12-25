const test=require('node:test'),assert=require('node:assert/strict');
require('../discovery-engine.js');
const D=globalThis.LeadIntelDiscovery;
// Layouts of Danish builders' pages where nobody was read on 25 Dec 2026 (30 of 157 saved companies). Names and numbers are invented.
const company={company:'Hallager Stål A/S',domain:'hallager.example',website:'https://hallager.example/',market:'Denmark',people:[],buyerDiscovery:{}};
const read=(markdown,path='kontakt')=>D.discoverCompanyContacts([{url:'https://hallager.example/'+path,sourceRead:true,markdown}],company,[]).map(p=>[p.publicName,p.title]);

test('a comma behind the name in the heading, the title below',()=>{
 assert.deepEqual(read('## Medarbejdere\n**DIREKTION** |\n#### Karsten Aagesen,\nAdministrerende direktør\n+45 11 22 33 44\nDenne e-mail adresse bliver beskyttet mod spambots.\n#### Astrid Vestergaard,\nIndkøbschef\n+45 11 22 33 45','kontakt/medarbejdere'),
  [['Karsten Aagesen','Administrerende direktør'],['Astrid Vestergaard','Indkøbschef']]);
});
test('the title carries the address and the phone as links on its own line',()=>{
 const found=read('**Morten Kaas**\nAdministrerende direktør [mka@hallager.example](mailto:mka@hallager.example)[+45 11 22 33 44](tel:+45 11 22 33 44)\n**Simon Stenderup**\nAfdelingschef Specialkonstruktioner [sst@hallager.example](mailto:sst@hallager.example)[+45 11 22 33 46](tel:+45 11 22 33 46)');
 assert.deepEqual(found,[['Morten Kaas','Administrerende direktør'],['Simon Stenderup','Afdelingschef Specialkonstruktioner']]);
});
test('"(founder)" behind the name is no part of it',()=>{
 assert.deepEqual(read('# Kontakt\nMarius Højlund (founder)\nAdm. Direktør - Hallager Stål A/S\nM: 11 22 33 44\n@: marius@hallager.example\nJanus Engholm (founder)\nSalg og Markedsføring\nM: 11 22 33 45\n@: janus@hallager.example').map(p=>p[0]),['Marius Højlund','Janus Engholm']);
 assert.equal(D.isExecutiveBuyer({title:'Adm. Direktør - Hallager Stål A/S'}),true);
 assert.equal(D.isExecutiveBuyer({title:'Direktør - Europa'}),false);
});
test('a table that arrives as one cell per line, with its column heads',()=>{
 const cell=(...values)=>values.map(v=>v+' |\n|').join('\n'),gap='|\n|\n|\n|\n';
 assert.deepEqual(read('# Contact\nTelephone: +45 11 22 33 00\n'+gap+cell('**Title**','**Name**','**Mobile**','**Mail**')+'\n'+cell('Technical Director','Kristian Bagger','+45 11 22 33 44','[kba@hallager.example](mailto:kba@hallager.example)')+'\n'+cell('Head of Operations','Benny Madsbjerg','+45 11 22 33 45','[bma@hallager.example](mailto:bma@hallager.example)')+'\n'+gap,'contact-us'),
  [['Kristian Bagger','Technical Director'],['Benny Madsbjerg','Head of Operations']]);
});
test('names under a department heading take the department, a shared mailbox is nobody',()=>{
 assert.deepEqual(read('## Økonomi / Administration\n### Berit K. Mortensby\nTlf: +45 11 22 33 44\nMail: bm@hallager.example\n### Faktura Mail\nTlf: +45 11 22 33 00\nMail: faktura@hallager.example\n## Produktionsafdelingen\n### Allan Kristoffersen\nTlf: +45 11 22 33 45\nMail: ak@hallager.example\n## Vores historie\n### Hans Grundlagt\nTlf: +45 11 22 33 00'),
  [['Berit K. Mortensby','Økonomi / Administration'],['Allan Kristoffersen','Produktionsafdelingen']]);
});
test('a card link with a headline before the bold name',()=>{
 assert.deepEqual(read('[**Det handler om holdånd** **Mads Ottesen** Projektdirektør](https://hallager.example/job/moed-vores-medarbejdere/mads-ottesen)','job/moed-vores-medarbejdere'),[['Mads Ottesen','Projektdirektør']]);
});
test('key people and the management page are read before "facility management"',async()=>{
 const asked=[],link=(label,path)=>'['+label+'](https://hallager.example/'+path+'/)';
 const home=['Forside','Vi bygger stålhaller i hele Danmark og har gjort det i mange år.',link('Facility management','ydelser/facility-management'),link('Energy management','ydelser/energy-management'),link('Nøglepersoner','noeglepersoner'),link('Ledelsen i Danmark','om-hallager/ledelsen-i-danmark')].join('\n');
 await D.runOfficialContactResearch({...company},{rows:[],search:async()=>[],siteOnly:true,peopleFirst:true,maxPages:6,readPage:async url=>{asked.push(new URL(url).pathname);if(new URL(url).pathname==='/')return {url,markdown:home,links:[],metadata:{sourceURL:url,statusCode:200}};return {url,markdown:'Hallager Stål A/S bygger stålhaller i hele landet for erhverv.',links:[],metadata:{sourceURL:url,statusCode:200}};}});
 assert.ok(asked.includes('/noeglepersoner/'),asked.join());assert.ok(asked.includes('/om-hallager/ledelsen-i-danmark/'),asked.join());
 assert.equal(asked.some(path=>/facility|energy/.test(path)),false,asked.join());
});
