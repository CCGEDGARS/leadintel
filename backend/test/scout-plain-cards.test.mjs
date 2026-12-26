import test from 'node:test';
import assert from 'node:assert/strict';
import {recoverPlainCards} from '../src/scout-plain-cards.js';
import {officialStaffRoster} from '../src/website-contact-staff.js';
const D=globalThis.LeadIntelDiscovery;
const candidate={company:'Fixture North A/S',domain:'fixture.example'};
const page={url:'https://fixture.example/contact/',sourceRead:true,markdown:'# Fixture North A/S\n#### Leadership\n\nEmma Louise Linden\nCEO\nMobile +45 2000 0001\nell@fixture.example (ob@fixture.example)\n\n\n\nErik Poul Dahl\nPipe Foreman\nMobile +45 2000 0002\nepd@fixture.example\n\n\n\nJohan Hansen\nPipe Foreman\nMobile +45 2000 0003\njh@fixture.example'};
const prior=D.discoverCompanyContacts([page],candidate,[]);
test('plain directory recovers the missed card without changing its neighbours',()=>{
 const old=structuredClone(prior);
 assert.equal(prior.length,2);
 const extra=recoverPlainCards([page],candidate,prior);
 assert.deepEqual(extra.map(p=>[p.name,p.title,p.publicEmail,p.publicPhone.replace(/\D/g,''),p.publicNameUrl]),
  [['Erik Poul Dahl','Pipe Foreman','epd@fixture.example','4520000002',page.url]]);
 assert.deepEqual(prior,old);
 const all=[...prior,...extra];
 assert.equal(officialStaffRoster([page],candidate,[],all).length,3);
 assert.deepEqual(recoverPlainCards([page],candidate,all),[]);
});
test('refusals, archives, external sites, ambiguous and shared details remain excluded',()=>{
 for(const patch of [{sourceRead:false},{scoutHold:'publisher_refused'},{archived:true},{navigationOnly:true},{url:'https://other.example/team/'},
  {url:'https://fixture.example/news/'},{markdown:'## Former staff\n'+page.markdown},
  ...[['0002','0003'],['epd@','jh@'],['Erik Poul Dahl','Other Projects'],['epd@','info@'],['Leadership','Erik Poul Dahl']].map(([a,b])=>({markdown:page.markdown.replace(a,b)}))]){
  assert.deepEqual(recoverPlainCards([{...page,...patch}],candidate,prior),[]);
 }
});
