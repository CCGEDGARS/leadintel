'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
global.window=global;require('../discovery-engine.js');const D=global.LeadIntelDiscovery;
// Live Vesti Olsen run 22 Dec 2026: the published "Adm. direktør" card was flagged
// "no independent company evidence" because the period in "Adm." ended the role quote.
const c={company:'Vesti Olsen',domain:'vesti-olsen.dk',market:'Denmark'},url='https://www.vesti-olsen.dk/kontakt/';
for(const body of ['## Direktionen\n[**Christian Vesti Olsen** Adm. direktør 21 66 57 67](https://www.vesti-olsen.dk/medarbejdere/christian-vesti-olsen/)\n[christian@vesti-olsen.dk](mailto:christian@vesti-olsen.dk)','### Christian Vesti Olsen\nAdm. direktør\n21 66 57 67\nchristian@vesti-olsen.dk'])
  test('abbreviated executive title is supported by the company page: '+body.slice(0,20),()=>{
    const p={name:'Christian Vesti Olsen',publicName:'Christian Vesti Olsen',title:'Adm. direktør',organization:'Vesti Olsen'};
    const r=D.matchBuyerRoleEvidence(p,[{url,markdown:body,sourceRead:true}],c,{complete:true}).roleReview;
    assert.equal(r?.status,'supported');assert.match(r.sources[0].quote,/Adm\. direktør/);
  });
test('a real sentence end still bounds the quote',()=>{
  const p={name:'Anna Buyer',publicName:'Anna Buyer',title:'Head of Procurement',organization:'Example'};
  const r=D.matchBuyerRoleEvidence(p,[{url:'https://example.com/news',markdown:'We met Anna Buyer. Head of Procurement Bob Smith signed.',sourceRead:true}],{company:'Example',domain:'example.com'},{complete:true}).roleReview;
  assert.notEqual(r?.status,'supported');
});
