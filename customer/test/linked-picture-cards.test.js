// Cards that are one link around a picture, and links that carry a quoted title. All names are invented.
const {test}=require('node:test');const assert=require('node:assert/strict');
require('../discovery-engine.js');
const D=globalThis.LeadIntelDiscovery,candidate={company:'Eksempel Byg A/S',domain:'eksempelbyg.dk',website:'https://eksempelbyg.dk/',market:'Denmark'};
const at=path=>'https://eksempelbyg.dk/'+path;
const br='\\\n\\\n';
const people=(markdown,path='om-os/ledelse')=>D.discoverCompanyContacts([{url:at(path),markdown,sourceRead:true}],candidate,[]).map(person=>person.name+' | '+person.title);
const card=(name,title,more='')=>'[![Portræt]('+at('a.webp')+')© Foto Firma'+br+name+' '+br+title+' '+br+'Mere om '+name+']('+at('ledelse/x')+' "")\n\n'+more;
const portrait=(headline,name,title)=>'[![Portræt]('+at('b.webp')+')'+br+'**'+headline+'** **'+name+'**'+(title?br+title:'')+']('+at('portraet/x')+' "'+headline+'")\n\n';

test('picture, name, title and "more about" in one link: each person keeps the own title',()=>{
  assert.deepEqual(people('# Ledelsen\n\n'+card('Karla Holm','Direktør for Eksempel Byg A/S')+card('Bo Ravn Lund','Indkøbschef')+card('Ledergruppe Danmark','Mere')),
    ['Karla Holm | Direktør for Eksempel Byg A/S','Bo Ravn Lund | Indkøbschef']);
});
test('a card whose name the reader cannot take does not hand its title to the next person',()=>{
  const found=people('# Ledelsen\n\n'+card('Ole von Dahl','Produktionsdirektør')+card('Karla Holm','Indkøbschef'));
  assert.ok(found.includes('Karla Holm | Indkøbschef'),found.join());assert.ok(!found.includes('Karla Holm | Produktionsdirektør'));
});
test('employee portraits: the article headline is no title, and a portrait without a title gives nobody one',()=>{
  const found=people('# Mød vores medarbejdere\n\n'+portrait('Han leder 200 tømrere','Bo Lund','Produktionsdirektør')+portrait('Jagten på koordinator fra vandet','Tom Hare','')+portrait('Med chefen i hælene','Karla Holm','Produktionschef')+portrait('Lone får energi','Lone Ask','Seniorprojektleder')+portrait('Formand ved et uheld','Finn Berg',''),'job/moed-vores-medarbejdere');
  assert.deepEqual(found.sort(),['Bo Lund | Produktionsdirektør','Karla Holm | Produktionschef','Lone Ask | Seniorprojektleder']);
});
test('a linked picture of a project is not a person',()=>{
  assert.deepEqual(people('# Projekter\n\n'+card('Karen Holms Skole','Nybyggeri i Odense')+card('Nordre Havn','Totalentreprise'),'om-os/team'),[]);
});
test('a staff page is reached through a link with a quoted title and through a picture card',async()=>{
  const staff='# Ledergruppe\n\nKarla Holm\n\nIndkøbschef\n\n+45 11 22 33 44\n\n[karla.holm@eksempelbyg.dk](mailto:karla.holm@eksempelbyg.dk)\n';
  const pages={
    [at('')]:'# Forside\n\n[Mød vores medarbejdere]('+at('job/moed-vores-medarbejdere')+' "Mød vores medarbejdere")\n[Ledelse]('+at('firma/ledelse')+')',
    [at('job/moed-vores-medarbejdere')]:'# Medarbejdere\n\nTekst om job i firmaet og vores hverdag.',
    [at('firma/ledelse')]:'# Ledelsen\n\n[![Gruppe]('+at('g.jpg')+')'+br+'Ledergruppe Danmark'+br+'Mere om ledergruppe Danmark]('+at('firma/ledelse/ledergruppe-danmark')+' "")',
    [at('firma/ledelse/ledergruppe-danmark')]:staff};
  const read=[];
  await D.runOfficialContactResearch({...candidate,people:[]},{rows:[],search:async()=>[],peopleFirst:true,siteOnly:true,maxPages:6,maxDurationMs:5000,
    readPage:async url=>{read.push(url);const key=Object.keys(pages).find(page=>page.replace(/\/$/,'')===url.replace(/\/$/,''));if(!key)throw Error('missing');return {url,markdown:pages[key]};}});
  assert.ok(read.includes(at('job/moed-vores-medarbejdere')),read.join());assert.ok(read.includes(at('firma/ledelse/ledergruppe-danmark')),read.join());
});
