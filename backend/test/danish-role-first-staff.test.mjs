import test from 'node:test';
import assert from 'node:assert/strict';
import {websiteStaffCards,officialStaffRoster} from '../src/website-contact-staff.js';

const D=globalThis.LeadIntelDiscovery;
const input={company:'Fixture Steel A/S',domain:'fixture-steel.example'};
const page={scoutFirstParty:true,url:'https://fixture-steel.example/kontakt/',sourceRead:true,extractedAt:new Date().toISOString(),markdown:`
# Kontakt

### Indkøbschef
#### Bente Eksempel
E-mail: [Skriv til Bente](mailto:be@fixture-steel.example)
Telefon: [40 13 00 01](tel:40130001)

### Tilbudsansvarlig
#### Jacob Eksempel
E-mail: [Skriv til Jacob](mailto:je@fixture-steel.example)

### Projektleder
#### Lene Eksempel
#### Reception
E-mail: [Skriv til kontoret](mailto:info@fixture-steel.example)
`};

test('a Danish role-first official staff card retains the adjacent name and its own public contact',()=>{
 const people=D.mergeBuyerPool([],websiteStaffCards(page,input),{});
 assert.deepEqual(people.map(({name,title})=>[name,title]),[['Bente Eksempel','Indkøbschef'],['Jacob Eksempel','Tilbudsansvarlig']]);
 const candidate={...input,people,buyerDiscovery:{pool:people}};
 const data=people.map(person=>D.confirmedBuyerContactData(candidate,person));
 assert.deepEqual(data.map(x=>x.email),['be@fixture-steel.example','je@fixture-steel.example']);
 assert.equal(data[0].phone,'40 13 00 01');
 assert.ok(!data[1].phone);
 assert.deepEqual(officialStaffRoster([page],input,[],people).map(p=>p.name),['Bente Eksempel','Jacob Eksempel']);
});

test('the same headings cannot confirm identity on unverified, external, or non-directory pages',()=>{
 for(const r of [{...page,sourceRead:false},{...page,url:'https://outside.example/kontakt/'},{...page,url:'https://fixture-steel.example/news/'}]){
  assert.ok(!websiteStaffCards(r,input).some(x=>['Bente Eksempel','Jacob Eksempel'].includes(x.name)));
 }
});

test('a shared switchboard number and conflicting address stay out of role-first cards',()=>{
 const markdown=page.markdown.replace('mailto:je@fixture-steel.example)','mailto:other@fixture-steel.example) je@fixture-steel.example')
  .replace('E-mail: [Skriv til kontoret]', 'Telefon: [40 13 00 01](tel:40130001)\nE-mail: [Skriv til kontoret]');
 const people=websiteStaffCards({...page,markdown},input);
 assert.deepEqual(people.map(person=>person.name),['Bente Eksempel']);
 assert.equal(people[0].publicEmail,'be@fixture-steel.example');
 assert.equal(people[0].publishedStaffCard.phone,'');
 assert.ok(!people[0].publicPhone);
});
