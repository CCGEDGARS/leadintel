const {test}=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// Live, 1 Dec 2026 (job 3040af71): a staff page prints each card as a bold name, the title, "Mobile: …" and "E-mail:
// first-name address". The run saved the address for six people, the Buyers card showed one as accepted. The address had
// been attached with proof that reads back; a later step replaced that proof with the raw text of the card ("Name** CFO
// Mobile: [..](tel:..) E-mail: [..](mailto:..)"), which does not. Names and addresses below are invented.
const candidate={company:'Eksempel Stainless A/S',domain:'eksempel-stainless.dk',website:'https://eksempel-stainless.dk/',market:'Denmark'};
const url=candidate.website+'en/about-us/contact-our-staff.aspx';
const card=(name,title,local,image='img_1143')=>`![${image}](https://eksempel-stainless.dk/Files/${image}.png)\n\n**${name}**\n\n${title}\n\nMobile: [+45 23 23 59 93](tel:+45 23 23 59 93)\n\nE-mail: [${local}@eksempel-stainless.dk](mailto:${local}@eksempel-stainless.dk)`;
const page=cards=>({url,markdown:'# Contact our staff\n\n## Kalundborg\n\n'+cards.join('\n\n'),sourceRead:true,metadata:{sourceURL:url},extractedAt:new Date().toISOString()});
const staff=[['Karla Holm','CEO','karla'],['Jonas Berg','CFO','jonas'],['Mette Lund','Project Manager','mette'],['Erik Dahl','Stock Manager','erik']];

test('a first-name address on a bold-name card stays accepted after company contacts are discovered',()=>{
 const people=D.discoverCompanyContacts([page(staff.map(([name,title,local],index)=>card(name,title,local,'img_'+index)))],candidate);
 for(const [name,,local] of staff){
  const person=people.find(row=>row.name===name);assert.ok(person,name+' is found');
  assert.equal(person.publicEmail,local+'@eksempel-stainless.dk',name);
  assert.equal(D.acceptedOfficialBuyerEmail(candidate,JSON.parse(JSON.stringify(person))),local+'@eksempel-stainless.dk',name+': accepted from the saved proof alone');
  assert.doesNotMatch(person.publicEmailEvidence.quote,/\*\*|\]\(/,'the saved proof holds no markup');
 }
});

test('the same cards under heading names are accepted as before',()=>{
 const headed=staff.map(([name,title,local])=>`### ${name}\n${title}\nMobile: [+45 23 23 59 93](tel:+45 23 23 59 93)\nE-mail: [${local}@eksempel-stainless.dk](mailto:${local}@eksempel-stainless.dk)`);
 const people=D.discoverCompanyContacts([page(headed)],candidate);
 for(const [name,,local] of staff)assert.equal(D.acceptedOfficialBuyerEmail(candidate,JSON.parse(JSON.stringify(people.find(row=>row.name===name)))),local+'@eksempel-stainless.dk',name);
});

test('a card that prints somebody else\'s address gives that person no address',()=>{
 const people=D.discoverCompanyContacts([page([card('Karla Holm','CEO','karla'),card('Jonas Berg','QA manager','karla','img_2')])],candidate);
 const jonas=people.find(row=>row.name==='Jonas Berg');
 assert.equal(jonas?D.acceptedOfficialBuyerEmail(candidate,JSON.parse(JSON.stringify(jonas))):'','');
});

// The same page puts zero-width spaces before "Mobile:" and after the address in some cards.
test('zero-width spaces around a card\'s contact lines do not hide the card',()=>{
 const spaced=card('Karla Holm','CEO','kh').replace('Mobile:','\u200bMobile:').replace(/\)$/,') \u200b\u200b');
 const people=D.discoverCompanyContacts([page([spaced,card('Jonas Berg','CFO','jb','img_2')])],candidate);
 const karla=people.find(row=>row.name==='Karla Holm');
 assert.equal(D.acceptedOfficialBuyerEmail(candidate,JSON.parse(JSON.stringify(karla))),'kh@eksempel-stainless.dk');
});

// Proof saved before this fix keeps the raw form. It reads back once the bold marker after the name is dropped; nothing
// else of it is changed, so a link whose target is another address still counts as a second address.
test('proof already saved in the raw form of a bold-name card is accepted',()=>{
 const saved=(quote)=>({id:'p',name:'Karla Holm',publicName:'Karla Holm',title:'CFO',organization:candidate.company,companyContactSource:'official_staff',publicNameUrl:url,identityStatus:'confirmed',nameVerification:'confirmed',publicEmail:'karla@eksempel-stainless.dk',publicEmailUrl:url,publicEmailEvidence:{version:2,url,quote,sourceKind:'official',sourceRead:true,checkedAt:new Date().toISOString()}});
 assert.equal(D.acceptedOfficialBuyerEmail(candidate,saved('Karla Holm** CFO Mobile: [+45 23 23 59 93](tel:+45 23 23 59 93) E-mail: [karla@eksempel-stainless.dk](mailto:karla@eksempel-stainless.dk)')),'karla@eksempel-stainless.dk');
 assert.equal(D.acceptedOfficialBuyerEmail(candidate,saved('Karla Holm** CFO Mobile: [+45 23 23 59 93](tel:+45 23 23 59 93) E-mail: [karla@eksempel-stainless.dk](mailto:karla@eksempel-stainless.dk) E-mail: [jonas@eksempel-stainless.dk](mailto:jonas@eksempel-stainless.dk)')),'','two addresses in the saved card');
 assert.equal(D.acceptedOfficialBuyerEmail(candidate,saved('Jonas Berg** CFO E-mail: [karla@eksempel-stainless.dk](mailto:karla@eksempel-stainless.dk)')),'','another person\'s card');
});

// Live, 1 Dec 2026 (job 15b56616): the page prints "Christian Mosevang · Direktør · cm@…", the address was accepted. The
// business register then gave the same person a middle name; the saved proof starts with the page's form of the name and
// was no longer read back, so the managing director's address dropped out of the card.
test('proof that names the person as the page prints them reads back after the saved name gained or lost a middle name',()=>{
 const saved=(name,quote,email='kh@eksempel-stainless.dk')=>({id:'p',name,publicName:name,title:'Direktør',organization:candidate.company,companyContactSource:'official_staff',publicNameUrl:url,identityStatus:'confirmed',nameVerification:'confirmed',publicEmail:email,publicEmailUrl:url,publicEmailEvidence:{version:2,url,quote,sourceKind:'official',sourceRead:true,checkedAt:new Date().toISOString()}});
 const accepted=person=>D.acceptedOfficialBuyerEmail(candidate,person);
 assert.equal(accepted(saved('Karla Bech Holm','Karla Holm Direktør kh@eksempel-stainless.dk')),'kh@eksempel-stainless.dk','a middle name added by another source');
 assert.equal(accepted(saved('Karla Holm','Karla Bech Holm Direktør kbh@eksempel-stainless.dk','kbh@eksempel-stainless.dk')),'kbh@eksempel-stainless.dk','the page prints the middle name');
 assert.equal(accepted(saved('Karla Holm','Karla Holm Direktør kh@eksempel-stainless.dk')),'kh@eksempel-stainless.dk','the same name, as before');
 assert.equal(accepted(saved('Karla Bech Holm','Karla Holt Direktør kh@eksempel-stainless.dk')),'','another last name');
 assert.equal(accepted(saved('Karla Bech Holm','Kim Holm Direktør kh@eksempel-stainless.dk')),'','another first name');
 assert.equal(accepted(saved('Karla Bech Holm','Karla Dahl Holm Direktør kh@eksempel-stainless.dk')),'','another middle name');
});
