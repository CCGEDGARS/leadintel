const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// The staff page reader kept its own list of role words. A title the ranking already knew from the shared word table
// was therefore not a role on the page and the person was never read: on 23 Dec 2026 a fixed check read 82 of 133
// legal, finance, HR, IT, marketing and compliance titles (Finnish 0 of 11, French 0 of 10, Polish 0 of 10, Dutch 4 of
// 11) and missed plain industrial ones in the same languages. The reader now follows the shared table.
const candidate={company:'Acme',domain:'acme.example'};
const people=markdown=>D.officialCompanyContactInventory([{url:'https://acme.example/kontakt/medarbejdere',sourceRead:true,markdown}],candidate).contacts;
const card=title=>'# Kontakt\n\n### Anna Eksempel\n\n'+title+'\n\nTel: +45 12 34 56 78\n\n### Bo Testsen\n\nProduktionschef\n\nTel: +45 12 34 56 79\n';
const reads=title=>people(card(title)).some(person=>person.name==='Anna Eksempel'&&person.title===title);
const titles={
  Finnish:['Tuotantopäällikkö','Ostopäällikkö','Toimitusjohtaja','Talousjohtaja','Henkilöstöjohtaja','Lakiasiainjohtaja','Markkinointipäällikkö'],
  French:['Directeur des achats','Directeur général','Directeur juridique','Directeur financier','DRH','Responsable conformité'],
  Polish:['Kierownik produkcji','Dyrektor zakupów','Prezes zarządu','Dyrektor prawny','Dyrektor finansowy','Dyrektor personalny'],
  Dutch:['Hoofd Inkoop','Productieleider','Algemeen directeur','Bedrijfsjurist','Financieel directeur','Hoofd ICT'],
  Latvian:['Iepirkumu direktors','Valdes loceklis','Juridiskais direktors','Finanšu direktors'],
  Nordic:['Koncernjurist','Bolagsjurist','Personvernombud','Dataskyddsombud'],
  German:['Syndikusrechtsanwalt','Justiziar','Datenschutzbeauftragter'],
  English:['General Counsel']
};
for(const [language,list] of Object.entries(titles))test(language+' titles from the shared word table are read as a role on a staff page',()=>{
  for(const title of list)assert.ok(reads(title),language+': '+title);
});

test('a junior title, a sentence and a long line are still not a role',()=>{
  for(const line of ['Stagiair','Harjoittelija','Nous sommes une équipe de direction engagée auprès de nos clients.','Dyrektor zakupów odpowiada za wszystkie zakupy materiałów w naszej firmie'])assert.equal(people(card(line)).some(person=>person.name==='Anna Eksempel'),false,line);
});

test('the person next to the new title is read as before',()=>{
  assert.deepEqual(people(card('Talousjohtaja')).filter(person=>person.name==='Bo Testsen').map(person=>person.title),['Produktionschef']);
});

// Replay of saved pages, 23 Dec 2026 (DENA Stahlform): the newly read data protection officer stood before the quality
// assurance contact in page order and took his place among the ten kept people of an industrial seller.
test('staff of a function the profile does not ask for go last among people without a matched role',()=>{
  const industrial={decisionMakers:'Executive leadership; Procurement Director; Production Manager; Project Manager; Technical Manager'};
  const rows=[['Sandra Kötter','Managementbeauftragte / Datenschutzbeauftragte'],['Dirk Dennig','Qualitätssicherung'],['Tom Berger','Einkauf'],['Max Braun','Geschäftsführer']];
  const markdown='# Team\n\n'+rows.map(([name,title],index)=>'### '+name+'\n\n'+title+'\n\nTel: +49 961 1234 '+(10+index)+'\n').join('\n');
  const order=profile=>D.retainBuyerIdentities(D.mergeBuyerPool([],D.discoverCompanyContacts([{url:'https://acme.example/team',markdown,sourceRead:true}],candidate,[]),profile),profile,candidate).map(person=>person.name);
  assert.deepEqual(order(industrial),['Max Braun','Tom Berger','Dirk Dennig','Sandra Kötter']);
  const services={decisionMakers:'General Counsel; Head of Compliance'},kept=order(services);
  assert.ok(kept.indexOf('Sandra Kötter')<kept.indexOf('Dirk Dennig'),kept.join(';'));
});
