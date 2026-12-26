const {test}=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// 26 Dec 2026, a large contractor scanned live: a public tender notice printed "Contact: <tender manager>, E-mail:
// <company>@<company>.dk". That general mailbox replaced the address printed on the manager's own staff card.
const site='https://proevebyg.dk/kontakt/',notice='https://ted.europa.eu/da/notice/000000-2025/pdf',now=new Date().toISOString();
const candidate={company:'Prøvebyg A/S',domain:'proevebyg.dk'};
const card={url:site,sourceRead:true,extractedAt:now,markdown:'# Tilbud\n\nTilbudschef\n**Morten Testesen**\n[+45 000 00 011](tel:+4500000011)\n[send mail](mailto:mtt@proevebyg.dk)\n'};
const tender=email=>({url:notice,sourceRead:true,extractedAt:now,markdown:'Officielt navn: Prøvebyg A/S By: Prøveby Land: Danmark Kontaktpunkt: Morten Testesen E-mail: '+email+' Telefon: +4500000000 Roller: Tilbudsgiver'});
const person={id:'p1',name:'Morten Testesen',publicName:'Morten Testesen',title:'Tilbudschef',organization:'Prøvebyg A/S',publicNameUrl:site,identityStatus:'confirmed',nameVerification:'confirmed'};
const own={...person,publicEmail:'mtt@proevebyg.dk',publicEmailUrl:site,publicEmailEvidence:{version:2,url:site,quote:'Morten Testesen Tilbudschef mtt@proevebyg.dk',sourceKind:'official',sourceRead:true,checkedAt:now}};
const match=(who,rows)=>D.matchPublicBuyerDetails([who],rows,candidate.domain,candidate.company)[0];
test('the starting address is proven by the staff card',()=>assert.equal(D.acceptedOfficialBuyerEmail(candidate,own),'mtt@proevebyg.dk'));
test('a general mailbox named after the company never becomes a person\'s address',()=>{
 for(const box of ['proevebyg@proevebyg.dk','tilbud@proevebyg.dk','firmapost@proevebyg.dk']){
  assert.equal(match(person,[tender(box)]).publicEmail||'','',box);
  assert.equal(match(own,[tender(box)]).publicEmail,'mtt@proevebyg.dk',box);
 }
});
test('another website does not replace the address on the person\'s own staff card',()=>{
 const after=match(own,[tender('morten.testesen@proevebyg.dk')]);
 assert.equal(after.publicEmail,'mtt@proevebyg.dk');assert.equal(after.publicEmailUrl,site);
 assert.equal(match(own,[tender('morten.testesen@proevebyg.dk'),card]).publicEmail,'mtt@proevebyg.dk');
});
test('a tender notice still gives a named address to a person who has none',()=>{
 assert.equal(match(person,[tender('morten.testesen@proevebyg.dk')]).publicEmail,'morten.testesen@proevebyg.dk');
 assert.equal(match(person,[tender('mtt@proevebyg.dk')]).publicEmail,'mtt@proevebyg.dk');
});
