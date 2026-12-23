const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// Layouts of walter-stahlbau.de/Kontakt/, hallenbau-merkl.de/buero/ and dena-stahlform.de contact page
// (saved production reads, 22-23 Dec 2026), with fictional companies, people and numbers.
const candidate={company:'Muster Stahlbau GmbH',domain:'muster-stahlbau.example'};
const phones=(markdown,path)=>D.officialCompanyContactInventory([{url:'https://muster-stahlbau.example'+path,markdown,sourceRead:true}],candidate).routes.filter(route=>route.kind==='phone');

test('the only labelled number on a contact page is the company line, and the fax is not',()=>{
  const found=phones('# Kontakt\n\nMuster Stahlbau GmbH\n\nIndustriestr. 1\n\n39999 Musterstadt\n\n**Tel.: 03999 800433**\n\n**Fax: 03999 800434**\n\ninfo@muster-stahlbau.example\n','/Kontakt/');
  assert.deepEqual(found.map(route=>route.value),['03999 800433']);
  assert.equal(found[0].purpose,'company_contact');
  assert.equal(found[0].url,'https://muster-stahlbau.example/Kontakt/');
  assert.match(found[0].quote,/Tel\.: 03999 800433/);
});

test('on a staff page only the switchboard extension is the company line, not the direct lines',()=>{
  const bare=phones('# Büro\n\nMuster Stahlbau GmbH\n\n0999 39100-0\n\n#### Rita Rechner\n\nEinkauf\n\n0999 39100-30\n\n#### Dominik Planer\n\nBauleitung\n\n0999 39100-41\n','/buero/');
  assert.deepEqual(bare.map(route=>route.value),['0999 39100-0']);
  const labelled=phones('# Ansprechpartner\n\nZentrale\n\nTelefon: 0049 (0)599 93700-0\n\n### Rita Rechner\n\nEinkauf\n\nTelefon: 0049 (0)599 93700-41\n\n### Dominik Planer\n\nFertigung\n\nTelefon: 0049 (0)599 93700-44\n','/company/contact-person/');
  assert.deepEqual(labelled.map(route=>route.value),['0049 (0)599 93700-0']);
});

test('postcodes, dates and unlabelled direct numbers never become a company line',()=>{
  assert.deepEqual(phones('# Kontakt\n\n39999 Musterstadt\n\n0160 80 60 000\n\n01 02 2026\n\nTel.: 03999 800433\n\nTel.: 03999 800499\n','/kontakt/'),[]);
});

test('a country code printed in brackets keeps a clean number',()=>{
  const found=phones('# Kontakt\n\n### Kontakt os\n\n[(+45) 59 00 00 22](tel:+4559000022)\n\ninfo@muster-stahlbau.example\n','/kontakt/');
  assert.ok(found.some(route=>route.value==='+45 59 00 00 22'),JSON.stringify(found.map(route=>route.value)));
  assert.ok(!found.some(route=>/^\+45\)/.test(route.value)));
});
