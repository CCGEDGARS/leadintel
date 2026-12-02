import test from 'node:test';
import assert from 'node:assert/strict';
import '../../customer/discovery-engine.js';
const D=globalThis.LeadIntelDiscovery;
const andrew={id:'a',name:'Andrew Cook',publicName:'Andrew Cook',title:'Founder',publicNameUrl:'https://exaco.com/meet-our-staff/'};
const row=employer=>[{url:'https://www.linkedin.com/in/andrew-cook-28080811',title:'Andrew Cook - VP at '+employer,description:'VP at '+employer+' · Experience: Exaco OpCo · Location: Austin'}];
test('a LinkedIn employer that adds only a generic trading word is the same company (EXACO, 2 Dec 2026)',()=>{
 for(const employer of ['Exaco Trading','Exaco USA Ltd.','Exaco Trading Co'])
  assert.equal(D.matchPublicLinkedInProfiles([andrew],row(employer),'EXACO')[0].publicLinkedinUrl,'https://www.linkedin.com/in/andrew-cook-28080811',employer);
});
test('any other word makes it another employer',()=>{
 for(const employer of ['Exaco Holdings','Arcadia GlassHouse','Exacoustics','North Park Group'])
  assert.equal(D.matchPublicLinkedInProfiles([andrew],row(employer),'EXACO')[0].publicLinkedinUrl,undefined,employer);
});
