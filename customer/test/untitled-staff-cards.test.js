'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
require('../discovery-engine.js');
const D=globalThis.LeadIntelDiscovery;
// Invented people and company. The layout is a real one: name, phone and address, no job title.
const candidate={company:'Eksempel Staal A/S',domain:'eksempelstaal.dk',market:'Denmark',people:[]};
const profile={decisionMakers:'Production Manager'};
const hint=(first,initial,title='Production Manager')=>({...D.normalizeApolloPeople({people:[{id:'x'+first+initial,first_name:first,last_name_obfuscated:initial,title,organization:{name:candidate.company}}]})[0],identitySource:'apollo'});
const page=(markdown,over={})=>({url:'https://eksempelstaal.dk/kontakt/',title:'Kontakt',markdown,sourceRead:true,...over});
const card=(name,...lines)=>['### '+name,...lines].join('\n\n');
const contact=['Tlf: +45 11 22 33 44','Mail: jk@eksempelstaal.dk'];
const run=async(person,rows)=>(await D.resolvePendingBuyerIdentities([person],rows,candidate,profile,async()=>[])).people[0];

test('a name with contact details and no title completes the directory hint that fits it',async()=>{
  const other=card('Mette Lund','Tlf: +45 11 22 33 55','Mail: ml@eksempelstaal.dk');
  const found=await run(hint('Jonas','K.'),[page(['## Produktionsafdelingen',card('Jonas B. Kjær',...contact),other].join('\n\n'))]);
  assert.equal(found.identityStatus,'confirmed');assert.equal(found.name,'Jonas B. Kjær');
  assert.equal(found.title,'Production Manager');assert.equal(found.publicNameUrl,'https://eksempelstaal.dk/kontakt/');
});
test('a mail domain shorter than the website counts when the whole page uses it',async()=>{
  const at=(name,address)=>card(name,'Tlf: +45 11 22 33 44','Mail: '+address);
  const rows=last=>[page(['Mail: info@exs.dk',at('Jonas Kjær','jk@exs.dk'),at('Mette Lund',last)].join('\n\n'))];
  assert.equal((await run(hint('Jonas','K.'),rows('ml@exs.dk'))).identityStatus,'confirmed');
  assert.equal((await run(hint('Jonas','K.'),rows('ml@eksempelstaal.dk'))).identityStatus,'pending','a partner among the company\'s own people');
});
test('two profiles fit the letter: the one whose name the company prints is taken',async()=>{
  const profileRow=(name,slug)=>({url:'https://dk.linkedin.com/in/'+slug,title:name+' - Production Manager hos Eksempel Staal A/S | LinkedIn',description:'Production Manager hos Eksempel Staal A/S'});
  const profiles=[profileRow('Jonas Bruun Kjær','jonas-bruun-kjaer'),profileRow('Jonas Koch','jonas-koch')];
  const both=await run(hint('Jonas','K.'),profiles);
  assert.equal(both.identityStatus,'pending','without the company page nobody is picked');
  const found=await run(hint('Jonas','K.'),[...profiles,page(card('Jonas B. Kjær',...contact))]);
  assert.equal(found.identityStatus,'confirmed');assert.equal(found.name,'Jonas Bruun Kjær');assert.match(found.publicLinkedinUrl,/jonas-bruun-kjaer/);
  const neither=await run(hint('Jonas','K.'),[...profiles,page(card('Jonas Krag',...contact))]);
  assert.equal(neither.identityStatus,'pending','the company prints a third name');
});
test('no guess: two people who fit, another letter, another role, no contact, another site or an unread page',async()=>{
  const cases={
    'two people fit':[page([card('Jonas Kjær',...contact),card('Jonas Koch','Tlf: +45 11 22 33 66')].join('\n\n'))],
    'another surname letter':[page(card('Jonas Lund',...contact))],
    'the page prints another job':[page(card('Jonas Kjær','Bogholder',...contact))],
    'a job printed after the contact details':[page(card('Jonas Kjær',...contact,'Bogholder'))],
    'no contact details':[page(card('Jonas Kjær'))],
    'an address at another company':[page(card('Jonas Kjær','Mail: jk@andetfirma.dk'))],
    'another site':[page(card('Jonas Kjær',...contact),{url:'https://andetfirma.dk/kontakt/'})],
    'a page that was not read':[page(card('Jonas Kjær',...contact),{sourceRead:false})]
  };
  for(const [name,rows] of Object.entries(cases))assert.equal((await run(hint('Jonas','K.'),rows)).identityStatus,'pending',name);
});
test('one person with two identical profiles is one person; a two-part name twice is not',async()=>{
  const row=(name,slug,title='Production Manager')=>({url:'https://dk.linkedin.com/in/'+slug,title:name+' - '+title+' hos Eksempel Staal A/S | LinkedIn',description:title+' hos Eksempel Staal A/S'});
  const same=await run(hint('Jonas','K.'),[row('Jonas Bruun Kjær','jonas-bruun-kjaer-1'),row('Jonas Bruun Kjær','jonas-bruun-kjaer-2')]);
  assert.equal(same.identityStatus,'confirmed');assert.equal(same.name,'Jonas Bruun Kjær');assert.match(same.publicNameUrl,/jonas-bruun-kjaer-[12]$/);
  assert.equal((await run(hint('Jonas','K.'),[row('Jonas Kjær','jonas-kjaer-1'),row('Jonas Kjær','jonas-kjaer-2')])).identityStatus,'pending');
});
