import test from 'node:test';
import assert from 'node:assert/strict';
import {websiteStaffCards} from '../src/website-contact-staff.js';
const D=globalThis.LeadIntelDiscovery;

// German hold-out, 22 Dec 2026: a Kontakt page that lists people as a bold function label over a salutation gave
// nobody (Walter Stahlbau: 0 people, its buyer "Einkauf: Frau ..." missed), and section headings were saved as people.
const input={domain:'stahlbau.example',company:'Beispiel Stahlbau GmbH'};
const page=markdown=>({url:'https://stahlbau.example/Kontakt/',markdown,sourceRead:true});

test('a bold function label with a salutation names the person and the function the company gives them',()=>{
 const md='# Kontakt\n\n**Ansprechpartner:**\n\n**Geschäftsführer:** Herr Paul Muster\n\n**Assistentin der Geschäftsführung:**\n\nFrau Erika Beispiel\n\n**Einkauf:**\n\nFrau Hanna Probe\n\n**Leiter Fertigung:** Herr Dipl.-Ing. Karl Werk\n\n**BEISPIEL STAHLBAU GmbH**\n\n**Tel.: 03933 000000**\n\n**Unsere Geschäftszeiten:**\n\n**Montag - Donnerstag**';
 assert.deepEqual(websiteStaffCards(page(md),input).map(p=>[p.name,p.title]),[
  ['Paul Muster','Geschäftsführer'],['Erika Beispiel','Assistentin der Geschäftsführung'],['Hanna Probe','Einkauf'],['Karl Werk','Leiter Fertigung']]);
});

test('without a salutation, on another site or on an unread page, a label names nobody',()=>{
 assert.deepEqual(websiteStaffCards(page('**Einkauf:**\n\nEinkaufsabteilung Nord'),input),[]);
 assert.deepEqual(websiteStaffCards({...page('**Einkauf:** Frau Hanna Probe'),url:'https://other.example/kontakt'},input),[]);
 assert.deepEqual(websiteStaffCards({...page('**Einkauf:** Frau Hanna Probe'),sourceRead:false},input),[]);
});

test('German section headings, possessive headings and company names are not people',()=>{
 for(const heading of ['Ihre Ansprechpartner','Unser Leistungsportfolio','Individuelle Planung','Beruflicher Werdegang','Seitz Stahlbau Gmbh','Home Leistungen Galerie Team Kontakt','Muster Hallenbau GmbH & Co. KG','Our Team Members'])
  assert.equal(D.hasFullBuyerName(heading),false,heading);
 for(const name of ['Heike Lorenzat','Paul Walter','Katharina Metzner','Jan Eichholz','Jasmin Eichholz','Agata Planck','Erik Ek'])
  assert.equal(D.hasFullBuyerName(name),true,name);
});

test('people listed under another company on the same page are not this company\'s people',()=>{
 const md='## Muttergesellschaft: Holding GmbH\n\n**Geschäftsführer:** Herr Paul Muster\n\n## Beispiel Stahlbau GmbH\n\n**Einkauf:**\n\nFrau Hanna Probe\n\n**SCHWESTER BAU GmbH**\n\n**Leiter Fertigung:** Herr Karl Werk';
 assert.deepEqual(websiteStaffCards(page(md),input).map(p=>p.name),['Hanna Probe']);
});

test('people under a former-management or history section are not current buyers',()=>{
 const md='## Ehemalige Geschäftsführung\n\n**Geschäftsführer / CEO:** Herr Paul Muster\n\n## Unser Team\n\n**Einkauf:**\n\nFrau Hanna Probe\n\n**Ehemaliger Leiter Fertigung:** Herr Karl Werk';
 assert.deepEqual(websiteStaffCards(page(md),input).map(p=>p.name),['Hanna Probe']);
});

test('one person under several functions keeps every function, whatever the page order',()=>{
 for(const md of ['**Vertrieb:** Frau Hanna Probe\n\n**CEO:** Frau Hanna Probe','**CEO:** Frau Hanna Probe\n\n**Vertrieb:** Frau Hanna Probe']){
  const people=websiteStaffCards(page(md),input);
  assert.equal(people.length,1);
  assert.match(people[0].title,/CEO/);assert.match(people[0].title,/Vertrieb/);
 }
});

test('a bulleted contact card (name, function, phone, email) names the person and the function',()=>{
 const md='# Ansprechpartner\n\n![](https://stahlbau.example/img/a.jpg)\n\n- Paul Muster (MBA)\n- geschäftsführender Gesellschafter\n- 05922 90460\n- [muster@holding.example](mailto:muster@holding.example)\n\n'+
  '- Hanna Probe (Dipl.-Ing.)\n- Prokurist \\| Einkauf / Controlling\n- 05922 9046-27\n- [probe@stahlbau.example](mailto:probe@stahlbau.example)\n\n'+
  '- Karl Werk\n- Fertigungsleitung\n- 05922 9046-39\n\n'+
  '- [Startseite](https://stahlbau.example/)\n- [Kontakt](https://stahlbau.example/kontakt/)\n- [Impressum](https://stahlbau.example/impressum/)\n\n'+
  '- Beispiel Stahlbau GmbH\n- Industriestraße 1\n- 48455 Musterstadt\n\n'+
  '- Erika Ohne\n- Vertrieb\n- [Mehr erfahren](https://stahlbau.example/team/)\n\n'+
  '- Otto Alt\n- Ehemaliger Geschäftsführer\n- 05922 90461';
 assert.deepEqual(websiteStaffCards(page(md),input).map(p=>[p.name,p.title]),[
  ['Paul Muster','geschäftsführender Gesellschafter'],['Hanna Probe','Prokurist | Einkauf / Controlling'],['Karl Werk','Fertigungsleitung']]);
 assert.deepEqual(websiteStaffCards({...page(md),url:'https://other.example/Kontakt/'},input),[]);
});
