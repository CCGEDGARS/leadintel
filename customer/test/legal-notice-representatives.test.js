'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
global.window=global;require('../discovery-engine.js');const D=global.LeadIntelDiscovery;
// Live German Find buyers runs, 22 Dec 2026: the legal notice (Impressum) named the managing directors, but no
// staff-card layout matched, so Holtkamp and LG Industriebau ended with no management contacts.
const read=(url,markdown)=>({url,markdown,sourceRead:true,metadata:{sourceURL:url,statusCode:200}});
const inventory=(domain,url,markdown)=>D.officialCompanyContactInventory([read(url,markdown)],{company:'Fixture GmbH',domain,market:'Germany'}).contacts.map(c=>[c.name,c.title]);
test('a represented-by line with the role beside the name',()=>{
  assert.deepEqual(inventory('holtkamp-stahlkonstruktionen.de','https://holtkamp-stahlkonstruktionen.de/impressum/',
    '# Impressum\n**Holtkamp Stahlkonstruktionen** GmbH\nOtto-Hahn-Straße 33\n**Vertreten durch:**\nGuido Holtkamp, Geschäftsführer\n### Kontakt\nTelefon: 02502/94170'),
    [['Guido Holtkamp','Geschäftsführer']]);
});
test('a plural representative label lists every managing director',()=>{
  assert.deepEqual(inventory('lg-industriebau.de','https://www.lg-industriebau.de/impressum',
    '# Impressum\nLG Industriebauservice GmbH\nVertretungsberechtigte Geschäftsführer: Ludger Gerlemann, Anna Gerlemann, Matthias Egbers und Kevin Mannebeck\nRegistergericht: Amtsgericht Osnabrück'),
    ['Ludger Gerlemann','Anna Gerlemann','Matthias Egbers','Kevin Mannebeck'].map(n=>[n,'Geschäftsführer']));
});
test('academic prefixes are dropped and a label on its own line takes the next line',()=>{
  assert.deepEqual(inventory('example.de','https://example.de/impressum','Geschäftsführer:\nDipl.-Ing. Max Mustermann'),[['Max Mustermann','Geschäftsführer']]);
});
test('only on the legal notice, only full personal names, never a company or a bare represented-by name',()=>{
  assert.deepEqual(inventory('example.de','https://example.de/kontakt','Vertretungsberechtigte Geschäftsführer: Ludger Gerlemann, Anna Gerlemann'),[]);
  assert.deepEqual(inventory('example.de','https://example.de/impressum','Vertreten durch: Muster Verwaltungs GmbH, Geschäftsführer'),[]);
  assert.deepEqual(inventory('example.de','https://example.de/impressum','Vertreten durch:\nMax Mustermann'),[]);
  assert.deepEqual(inventory('example.de','https://example.de/impressum','Geschäftsführer: Max Mustermann, Vertrieb Nord'),[]);
});
test('the role of an imprint representative is supported by the same page',()=>{
  const url='https://holtkamp-stahlkonstruktionen.de/impressum/',body='# Impressum\n**Vertreten durch:**\nGuido Holtkamp, Geschäftsführer';
  const p={name:'Guido Holtkamp',publicName:'Guido Holtkamp',title:'Geschäftsführer',organization:'Holtkamp Stahlkonstruktionen GmbH'};
  const r=D.matchBuyerRoleEvidence(p,[read(url,body)],{company:'Holtkamp Stahlkonstruktionen GmbH',domain:'holtkamp-stahlkonstruktionen.de',market:'Germany'},{complete:true}).roleReview;
  assert.equal(r?.status,'supported',JSON.stringify(r));
});
// Same day, herrmann-industriemontagen.de/unternehmen: a German staff card ("Geschäftsführer", a national number on its
// own line, a mailto) was skipped because no German role word was known.
test('a German staff card keeps its role, e-mail and national phone number',()=>{
  const url='https://www.herrmann-industriemontagen.de/unternehmen';
  const md='### Ihre Ansprechpartner\n#### **Thilo Herrmann**\nGeschäftsführer\n03596 5099654\n[thilo.herrmann@herrmann-industriemontagen.de](mailto:thilo.herrmann@herrmann-industriemontagen.de)\n#### **Anja Beispiel**\nEinkaufsleiterin\n03596 5099655';
  const [first,second]=D.officialCompanyContactInventory([read(url,md)],{company:'Herrmann Industriemontagen GmbH',domain:'herrmann-industriemontagen.de',market:'Germany'}).contacts;
  assert.deepEqual([first.name,first.title,first.publicPhone],['Thilo Herrmann','Geschäftsführer','03596 5099654']);
  assert.equal(first.companyChannels[0].value,'thilo.herrmann@herrmann-industriemontagen.de');
  assert.deepEqual([second.name,second.title,second.publicPhone],['Anja Beispiel','Einkaufsleiterin','03596 5099655']);
});
// schreiberstahlbau.de/unternehmen.html, same day: a leadership team under "## Unser Führungsteam".
test('German leadership headings with role lines below',()=>{
  const url='https://www.schreiberstahlbau.de/unternehmen.html';
  const md='## Unser Führungsteam\n### Christian Rüdiger\nGeschäftsführer\n### Corinna Schreiber\nInhaberin, Prokuristin\n### Marcus Hardt\nVertriebsleiter, Prokurist\n## Schreiber Stahlbau';
  assert.deepEqual(D.officialCompanyContactInventory([read(url,md)],{company:'Schreiber Stahlbau GmbH',domain:'schreiberstahlbau.de',market:'Germany'}).contacts.map(c=>[c.name,c.title]),
    [['Christian Rüdiger','Geschäftsführer'],['Corinna Schreiber','Inhaberin, Prokuristin'],['Marcus Hardt','Vertriebsleiter, Prokurist']]);
});
// A person found on the page must also keep a supported role, or the card is hidden as "unconfirmed".
const support=(name,title,url,md,company,domain)=>D.matchBuyerRoleEvidence({name,publicName:name,title,organization:company},[read(url,md)],{company,domain,market:'Germany'},{complete:true}).roleReview?.status;
test('a role on the next, deeper heading supports the named heading above it (enitec.gmbh, 22 Dec 2026)',()=>{
  assert.equal(support('Markus Ungebauer','CEO','https://www.enitec.gmbh/en/yourcontact.php','### Your personal contact to ENITEC GmbH\n#### Markus Ungebauer\n##### CEO\n** +49 (0) 2323 - 94 62 550**','ENITEC GmbH','enitec.gmbh'),'supported');
  // A sibling heading at the same level is another card, never a role.
  assert.notEqual(support('Markus Ungebauer','CEO','https://www.enitec.gmbh/en/yourcontact.php','#### Markus Ungebauer\n#### CEO Statement','ENITEC GmbH','enitec.gmbh'),'supported');
});
test('a labelled list supports every listed person, and only them',()=>{
  const url='https://www.lg-industriebau.de/impressum',md='Vertretungsberechtigte Geschäftsführer: Ludger Gerlemann, Anna Gerlemann, Matthias Egbers und Kevin Mannebeck\nRegistergericht: Amtsgericht Osnabrück';
  for(const name of ['Ludger Gerlemann','Kevin Mannebeck'])assert.equal(support(name,'Geschäftsführer',url,md,'LG Industriebauservice GmbH','lg-industriebau.de'),'supported');
  assert.notEqual(support('Max Mustermann','Geschäftsführer',url,md+'\nKontakt: Max Mustermann','LG Industriebauservice GmbH','lg-industriebau.de'),'supported');
});
test('a plural label continues on the next line only up to a contact line (imsberlin.com, 22 Dec 2026)',()=>{
  const url='https://www.imsberlin.com/impressum';
  assert.deepEqual(inventory('imsberlin.com',url,'# Impressum.\nAnbieter IMS Industriemontage &\nSchweißtechnik GmbH\nVertreten durch die Geschäftsführer Andreas Pinkert\nTobias Lindner\nKontakt Telefon +49 30 826000-0'),
    [['Andreas Pinkert','Geschäftsführer'],['Tobias Lindner','Geschäftsführer']]);
  assert.deepEqual(inventory('imsberlin.com',url,'Vertreten durch die Geschäftsführer Andreas Pinkert\nTobias Lindner\nUnser Team wächst'),[['Andreas Pinkert','Geschäftsführer']]);
});
// ista-maschinenbau.de, 22 Dec 2026: home and /kontakt were read, the Impressum (the page that names the managing
// director) never was. A linked legal notice is a people page; with no staff route, a German site also tries /impressum.
for(const [label,homeMarkdown] of [['linked from the footer','# ISTA\n[Kontakt](https://www.ista-fixture.de/kontakt)\n[Impressum](https://www.ista-fixture.de/impressum)\n[Datenschutz](https://www.ista-fixture.de/datenschutz)'],['not linked','# ISTA\nWartung und Instandhaltung']])
  test('a German legal notice is read and its managing director kept: '+label,async()=>{
    const home='https://www.ista-fixture.de/',c={company:'ISTA Fixture GmbH',domain:'ista-fixture.de',website:home,market:'Germany',people:[]},events=[];
    await D.runOfficialContactResearch(c,{peopleFirst:true,search:async()=>{events.push('search');return [];},readPage:async url=>{events.push(url);
      return {url,markdown:url===home?homeMarkdown:/\/impressum$/.test(url)?'# Impressum\nISTA Fixture GmbH\nGF: Max Mustermann\nAmtsgericht Fixture':'# Kontakt\nTelefon 0123 456789'};}});
    assert.ok(events.includes(home+'impressum'),JSON.stringify(events));
    assert.deepEqual(c.buyerDiscovery.officialContactInventory.contacts.map(p=>[p.name,p.title]),[['Max Mustermann','Geschäftsführer']]);
  });
