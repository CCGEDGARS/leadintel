'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
global.window=global;require('../discovery-engine.js');const D=global.LeadIntelDiscovery;
// 225 saved Danish and German company sites, 26 Dec 2026: 33 gave no real person. The layouts below are theirs; every
// name, number and address here is invented.
const row=(url,markdown)=>({url,markdown,sourceRead:true,metadata:{sourceURL:url,statusCode:200}});
const people=(url,markdown,company='Eksempel Byg')=>D.officialCompanyContactInventory([row(url,markdown)],{company,domain:new URL(url).hostname}).contacts.map(c=>[c.name,c.title]);
const DK='https://eksempel-byg.dk/medarbejdere/',DE='https://beispiel-bau.de/kontakt/';

test('name and title on one line, the person\'s own phone and address on the next',()=>{
 const page='## Medarbejdere\n\nKarla M. Holm Administrerende direktør\n\nTlf.: 11 22 33 01 Mail: [kh@eksempel-byg.dk](mailto:kh@eksempel-byg.dk)\n\nJonas Berg Sælger\n\nTlf.: 11 22 33 02 Mail: [jb@eksempel-byg.dk](mailto:jb@eksempel-byg.dk)\n\nBo Lind Østergaard Murer formand\n\nTlf.: 11 22 33 03 Mail: [bl@eksempel-byg.dk](mailto:bl@eksempel-byg.dk)';
 assert.deepEqual(people(DK,page),[['Karla M. Holm','Administrerende direktør'],['Jonas Berg','Sælger'],['Bo Lind Østergaard','Murer formand']]);
 assert.deepEqual(people(DK,page.split('\n\n').slice(0,3).join('\n\n')),[],'one such line is no list');
});

test('a plain list of name and title on a contact page, purchasing included',()=>{
 const list='Karla Holm\n\nSekretariat / Bauhof\n\nJonas Berg\n\nBauleitung Meister\n\nUwe Lindner\n\ntechn. Einkauf/Abrechnung Dipl.-Kfm. (FH)\n\nPetra Sommer\n\nBuchhaltung\n\nCarsten Vogt\n\ntechn. Einkauf Arbeitsvorbereitung';
 const found=people(DE,'## Ihre Kontakte\n\n'+list,'Beispiel Bau GmbH');
 assert.deepEqual(found.map(p=>p[0]),['Karla Holm','Jonas Berg','Uwe Lindner','Petra Sommer','Carsten Vogt']);
 assert.equal(found[2][1],'techn. Einkauf/Abrechnung Dipl.-Kfm. (FH)');
 assert.deepEqual(people('https://beispiel-bau.de/referenzen/',list,'Beispiel Bau GmbH'),[],'a page of references is no staff page');
});

test('the title opens the sentence under the name',()=>{
 const card=(name,text)=>`### ${name}\n\n${text}\n\n`;
 const page=card('Karla Holm','Leiter Einkauf Für Lieferanten und Materialanfragen aller Art.')+card('Jonas Berg','Betriebsleitung Für alle Fragen rund um die Fertigung.')+card('Petra Sommer','Technischer Vertrieb Für Angebote und neue Projekte.');
 assert.deepEqual(people(DE,page,'Beispiel Bau GmbH'),[['Karla Holm','Leiter Einkauf'],['Jonas Berg','Betriebsleitung'],['Petra Sommer','Technischer Vertrieb']]);
});

test('a portrait text that names the person above the name and title is staff, a customer\'s praise is not',()=>{
 const url='https://beispiel-bau.de/ueber-uns/',portrait=(first,last,title)=>`${first} ist seit vielen Jahren bei uns und sorgt jeden Tag dafür, dass alles läuft.\n\n${first} ${last}\n\n${title}\n\n`;
 assert.deepEqual(people(url,portrait('Karla','Holm','Produktionsleiterin')+portrait('Jonas','Berg','Werkstattleiter')+portrait('Uwe','Lindner','Montageleiter'),'Beispiel Bau GmbH'),[['Karla Holm','Produktionsleiterin'],['Jonas Berg','Werkstattleiter'],['Uwe Lindner','Montageleiter']]);
 const praise=(name,title)=>`Wir arbeiten seit vielen Jahren gerne mit dieser Firma und sind jedes Mal sehr zufrieden.\n\n${name}\n\n${title}\n\n`;
 assert.deepEqual(people(url,praise('Karla Holm','Produktionsleiterin')+praise('Jonas Berg','Werkstattleiter')+praise('Uwe Lindner','Montageleiter'),'Beispiel Bau GmbH'),[]);
});

test('a cookie banner, a language switch, a map button and a slogan are no people',()=>{
 for(const [name,title] of [['Præferencer Statistik','Marketing'],['Preferences Statistics','Marketing'],['DE EN','Partner'],['Google Maps','Direktør'],['VI BYGGER DET.','Direktør'],['Aktuelle Projekte','Leiter Einkauf']])
  assert.deepEqual(people('https://eksempel-byg.dk/kontakt/',`### ${name}\n\n${title}\n\n**${name}**\n\n${title}`),[],name);
 assert.deepEqual(people('https://eksempel-byg.dk/kontakt/','### KARLA HOLM\n\nDirektør'),[['KARLA HOLM','Direktør']]);
});

test('a second person with the same first and last name is kept, a shorter form of a known name is not added twice',()=>{
 const line=(name,title,n)=>`${name} ${title}\n\nTlf.: 11 22 33 0${n} Mail: [p${n}@eksempel-byg.dk](mailto:p${n}@eksempel-byg.dk)\n\n`;
 const names=(...list)=>people(DK,'### Karla Marie Holm\n\nDirektør\n\n## Medarbejdere\n\n'+list.map((name,at)=>line(name,'Sælger',at+1)).join('')).map(p=>p[0]).sort();
 assert.deepEqual(names('Karla Louise Holm','Jonas Berg','Uwe Lindner'),['Jonas Berg','Karla Louise Holm','Karla Marie Holm','Uwe Lindner']);
 for(const short of ['Karla M. Holm','Karla Holm'])assert.deepEqual(names(short,'Jonas Berg','Uwe Lindner'),['Jonas Berg','Karla Marie Holm','Uwe Lindner'],short);
});
