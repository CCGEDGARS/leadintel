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

// Layout of a Swedish hall builder's contact page (read 23 Dec 2026), fictional company and number.
test('a number the page invites callers to ring is the company line, in a sentence and in bold',()=>{
  const swedish=phones('# Kontakta oss\n\nOm du är osäker på vem du ska kontakta är du alltid välkommen att ringa oss på **0399-340 00** eller skicka ett mail till **[info@muster-stahlbau.example](mailto:info@muster-stahlbau.example)**.\n','/kontakt/');
  assert.deepEqual(swedish.map(route=>route.value),['0399-340 00']);
  assert.equal(swedish[0].purpose,'company_contact');
  assert.match(swedish[0].quote,/ringa oss på/);
  for(const sentence of ['Ring til os på 99 18 00 22 hvis du har spørgsmål.','Rufen Sie uns an unter 03999 800433.','Call us on 0399 340 00 for a quote.'])
    assert.equal(phones('# Kontakt\n\n'+sentence+'\n','/kontakt/').length,1,sentence);
});

test('two different invited numbers, or a number with no invitation, name no company line',()=>{
  assert.deepEqual(phones('# Kontakt\n\nRinga oss på 0399-340 00 i Stockholm.\n\nRinga oss på 0399-551 10 i Malmö.\n','/kontakt/'),[]);
  assert.deepEqual(phones('# Kontakt\n\nVårt organisationsnummer är 0399-340 00 och vi svarar gärna.\n','/kontakt/'),[]);
});

// Layout of a German steel builder's contact page (read 23 Dec 2026), fictional company and number.
test('the only telephone link beside the general mailbox is the company line',()=>{
  const found=phones('# Wir sind für Sie da\n\nKontaktieren Sie uns gerne telefonisch oder per E-Mail.\n\n\n[03999 38790](tel:0399938790)\n\n[info@muster-stahlbau.example](mailto:info@muster-stahlbau.example)\n\nName\n\nTelefon\n','/kontakt/');
  assert.deepEqual(found.map(route=>route.value),['03999 38790']);
  assert.equal(found[0].purpose,'company_contact');
});

test('a telephone link beside a person\'s own address, or one of several, is not the company line',()=>{
  assert.deepEqual(phones('# Kontakt\n\n### Rita Rechner\n\nEinkauf\n\n[0171 5550123](tel:01715550123)\n\n[rita.rechner@muster-stahlbau.example](mailto:rita.rechner@muster-stahlbau.example)\n','/kontakt/'),[]);
  assert.deepEqual(phones('# Kontakt\n\n[03999 38790](tel:0399938790)\n\n[info@muster-stahlbau.example](mailto:info@muster-stahlbau.example)\n\n[03999 38791](tel:0399938791)\n','/kontakt/'),[]);
  assert.deepEqual(phones('# Kontakt\n\n[03999 38790](tel:0399938790)\n\n[info@other-company.example](mailto:info@other-company.example)\n','/kontakt/'),[]);
});
