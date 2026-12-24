const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// Card layouts read on German builders' own pages on 24 Dec 2026. Names, domains and addresses are invented.
const candidate={company:'Beispiel Bau GmbH',domain:'beispiel-bau.de',market:'Germany'};
const read=(path,markdown)=>D.officialCompanyContactInventory([{url:'https://www.beispiel-bau.de'+path,markdown,sourceRead:true}],candidate).contacts;
const pairs=(path,markdown)=>read(path,markdown).map(person=>person.name+' | '+person.title);
const picture=(file,alt='')=>'!['+alt+'](https://www.beispiel-bau.de/files/'+file+')\n\n';

test('a title under a name stays with that name when a section heading and portraits stand around the cards',()=>{
  const page='# Unser Team\n\nGeschäftsführung\n\n'+picture('a1.jpg','Portrait')+'Jonas Lindner\n\nGeschäftsführer\n\n'+picture('a2.jpg','Portrait')+'Petra Vogt\n\nKfm. Leitung\n\n'+picture('a3.jpg','Portrait')+'Ralf Seidel\n\nTechn. Betriebsleiter\n\n## Karriere\n';
  assert.deepEqual(pairs('/unser-team/',page),['Jonas Lindner | Geschäftsführer','Petra Vogt | Kfm. Leitung','Ralf Seidel | Techn. Betriebsleiter']);
});

test('titles printed above portraits still go to the name below them',()=>{
  const page='# Team\n\nGeschäftsführer\n\n'+picture('a1.jpg')+'### Jonas Lindner\n\n[0451 123450](tel:0451123450)\n\nEinkaufsleiterin\n\n'+picture('a2.jpg')+'### Petra Vogt\n\n[0451 123451](tel:0451123451)\n';
  assert.deepEqual(pairs('/team/',page),['Jonas Lindner | Geschäftsführer','Petra Vogt | Einkaufsleiterin']);
});

const split=(given,family,title,mail)=>picture('x.jpg')+given+'\n\n'+family+'\n\n'+title+'\n\n[Telefon: 0451 1234-11](tel:0451 1234-11)\n\n['+mail+'](mailto:'+mail+')\n\n';
test('given name and surname on two plain lines are one person when the address carries the surname',()=>{
  const page='# Kontakt\n\n'+split('Jonas','Lindner','Oberbauleitung Hochbau','lindner@beispiel-bau.de')+split('Petra','Müller-Vogt','Leitung Einkauf & IT','p.mueller-vogt@beispiel-bau.de');
  const people=read('/kontakt',page);
  assert.deepEqual(people.map(person=>person.name+' | '+person.title),['Jonas Lindner | Oberbauleitung Hochbau','Petra Müller-Vogt | Leitung Einkauf & IT']);
  assert.equal(people[1].companyChannels[0].value,'p.mueller-vogt@beispiel-bau.de');
});

test('two capitalised lines are no person without an address that carries the second one',()=>{
  assert.deepEqual(pairs('/kontakt','# Kontakt\n\n'+split('Standort','Lübeck','Bauleitung','info@beispiel-bau.de')),[]);
});

test('an about page gives the people whose portrait carries their name, with the leading title line',()=>{
  const page='# Über uns\n\n'+picture('petra-vogt.jpg','Petra Vogt')+'Petra Vogt\n\nDipl.-Ing., Architektin\n\nGeschäftsführende Gesellschafterin\n\n'+picture('team/csm_beispiel-jonas-lindner_01e0.jpg')+'Jonas Lindner\n\nProkurist\n\n'+picture('ralf-mueller.jpg')+'Ralf Müller\n\nPolier, Bauleiter\n\n'+picture('anna-kern.jpg')+'Anna Kern\n\nBürokauffrau\n';
  const expected=['Petra Vogt | Geschäftsführende Gesellschafterin','Jonas Lindner | Prokurist','Ralf Müller | Polier, Bauleiter'];
  for(const path of ['/ueber-uns.html','/unternehmen/','/de/ueber-uns/'])assert.deepEqual(pairs(path,page),expected,path);
});

test('an about page names nobody from a picture without the name, and other pages are not read this way',()=>{
  assert.deepEqual(pairs('/ueber-uns/','# Über uns\n\n'+picture('halle-7.jpg','Neue Halle')+'Jonas Lindner\n\nBauleiter\n'),[]);
  assert.deepEqual(pairs('/referenzen/','# Referenzen\n\n'+picture('jonas-lindner.jpg')+'Jonas Lindner\n\nBauleiter\n'),[]);
});

test('a customer who praises the company on its about page is not its employee',()=>{
  const praise='Die Zusammenarbeit war von Anfang an gut, und unser neuer Firmensitz wurde pünktlich und im Kostenrahmen fertig.';
  for(const above of ['### Muster Caravan GmbH & Co. KG\n\n'+praise+'\n\n','### Muster Caravan GmbH\n\n','### Kundenstimmen\n\n',praise+'\n\n'])assert.deepEqual(pairs('/ueber-uns/','# Über uns\n\n'+above+picture('Jonas-Lindner-150x150.jpg','Jonas Lindner, Geschäftsführer von Muster Caravan')+'Jonas Lindner\n\nGeschäftsführer\n'),[],above);
});

test('a cookie notice is no person',()=>{
  assert.deepEqual(pairs('/unser-team/','# Team\n\n## Individuelle Datenschutz-Präferenzen\n\nPräferenzen Datenschutzerklärung Leitung\n'),[]);
});

test('on a page with more than sixty people the purchasing head at the end is kept and stands before estimators',()=>{
  const letters='abcdefghijklmnopqrstuvwxyz',word=index=>letters[index%26].toUpperCase()+'e'+letters[(index*7+3)%26]+letters[Math.floor(index/26)]+'ner';
  let page='# Kontakt\n\n';for(let index=0;index<64;index++)page+=split('Jonas',word(index),'Kalkulation Hochbau',word(index).toLowerCase()+'@beispiel-bau.de');
  page+=split('Petra','Vogtland','Leitung Einkauf','vogtland@beispiel-bau.de');
  const found=D.discoverCompanyContacts([{url:'https://www.beispiel-bau.de/kontakt',markdown:page,sourceRead:true}],candidate,[]);
  assert.equal(found.length,60);assert.ok(found.some(person=>person.name==='Petra Vogtland'));
  const pool=D.mergeBuyerPool([],found,{decisionMakers:'Procurement Director; Project Manager',targetMarkets:'Germany'});
  assert.equal(pool.find(person=>/Einkauf|Kalkulation/.test(person.title)).name,'Petra Vogtland');
});
