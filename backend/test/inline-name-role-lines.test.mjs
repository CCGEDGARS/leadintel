import test from 'node:test';
import assert from 'node:assert/strict';
import '../../customer/discovery-engine.js';
import {inlineNameRoleLines,websiteStaffCards} from '../src/website-contact-staff.js';

// Fictional company and people. The layouts are the ones a German portrait page printed on 23 Dec 2026.
const input={company:'Muster Hallenbau GmbH',domain:'muster-hallenbau.example'};
const page=markdown=>({url:'https://www.muster-hallenbau.example/portrait/',markdown,sourceRead:true});
const rows=people=>people.map(person=>person.name+' | '+person.title);

test('leaders printed as "Name • Title" and again as "Surname, First (Title)" are read once, with both titles',()=>{
 const md='# Portrait\n\nHans Muster • Geschäftsleitung / Vertrieb – Nord\n\n###### Unser Weg\n\nSeit 1990 bauen wir Hallen.\n\nOtto Beispiel • Prokurist / Vertrieb – Süd\n\n###### Das Team\n\nMuster, Hans (Geschäftsführer)\n\nBeispiel, Otto (Prokurist)\n\nKlein, Rita\n';
 assert.deepEqual(rows(inlineNameRoleLines(page(md),input)),['Hans Muster | Geschäftsleitung / Vertrieb – Nord / Geschäftsführer','Otto Beispiel | Prokurist / Vertrieb – Süd']);
 const cards=websiteStaffCards(page(md),input);
 assert.ok(cards.some(person=>person.name==='Hans Muster'&&person.publicNameUrl===page(md).url&&person.companyContactSource==='official_staff'));
});

test('footers, menus and a single headline with a separator are not people',()=>{
 const md='Copyright 2025 • Muster Steel A/S • CVR: 3176 7024\n\nMuster Staal A/S © 2026 • Alle rettigheder forbeholdes\n\nStahlbau | Hallenbau | Geschäftsführung\n\nNeue Halle – Leiter Fertigung\n';
 assert.deepEqual(inlineNameRoleLines(page(md),input),[]);
});

test('one "Surname, First (Title)" line is enough, a name without a management title is not',()=>{
 assert.deepEqual(rows(inlineNameRoleLines(page('Muster, Hans (Geschäftsführer)\n\nKlein, Rita (Hamburg)\n'),input)),['Hans Muster | Geschäftsführer']);
});

test('former leaders and history sections are left out',()=>{
 const md='## Geschichte\n\nKarl Alt • Geschäftsführer\n\nFritz Alt • Prokurist\n\n## Heute\n\nHans Muster | Geschäftsführer\n\nOtto Beispiel | Prokurist\n\nEmil Vorbei – ehemaliger Geschäftsführer\n';
 assert.deepEqual(rows(inlineNameRoleLines(page(md),input)),['Hans Muster | Geschäftsführer','Otto Beispiel | Prokurist']);
});

test('only the company\'s own read page counts',()=>{
 const md='Hans Muster • Geschäftsführer\n\nOtto Beispiel • Prokurist\n';
 assert.deepEqual(inlineNameRoleLines({url:'https://verzeichnis.example/muster',markdown:md,sourceRead:true},input),[]);
 assert.deepEqual(inlineNameRoleLines({...page(md),sourceRead:false},input),[]);
});
