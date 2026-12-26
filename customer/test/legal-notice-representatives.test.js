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
test('only on the legal notice, only full personal names, never a company',()=>{
  assert.deepEqual(inventory('example.de','https://example.de/kontakt','Vertretungsberechtigte Geschäftsführer: Ludger Gerlemann, Anna Gerlemann'),[]);
  assert.deepEqual(inventory('example.de','https://example.de/impressum','Vertreten durch: Muster Verwaltungs GmbH, Geschäftsführer'),[]);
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
// 40 German contractors nobody had tuned for, read 24 Dec 2026: 13 firms had no person read although 12 legal notices
// name one. All names here are invented; the layouts are the pages'.
const notice=(markdown,company='Muster Stahlbau GmbH',domain='muster-stahlbau.de')=>D.officialCompanyContactInventory([read('https://'+domain+'/impressum',markdown)],{company,domain,market:'Germany'}).contacts.map(c=>[c.name,c.title]);
const rep=name=>[name,'Gesetzliche Vertretung'],md=name=>[name,'Geschäftsführer'];
test('a bare represented-by line names the legal representative, and claims no other role',()=>{
  assert.deepEqual(notice('**Vertreten durch:**\nMax Beispiel\n## Kontakt'),[rep('Max Beispiel')]);
  assert.deepEqual(notice('**Vertreten durch:**\nMax Beispiel, Jan-Ole Fixture, Eva Probe'),['Max Beispiel','Jan-Ole Fixture','Eva Probe'].map(rep));
  assert.deepEqual(notice('**Vertreten durch:**\nMuster GmbH, Kaufbeuren\nDiese vertreten durch:\nMax Leo Beispiel'),[rep('Max Leo Beispiel')]);
  assert.deepEqual(notice('Vertretungsberechtigte/r: Max Beispiel, Eva Probe\nTelefon: 0123'),['Max Beispiel','Eva Probe'].map(rep));
  assert.deepEqual(notice('**vertreten durch** Dipl.-Ing. Max Beispiel\nDipl.-Ing. Eva Probe\n**Redaktionell verantwortlich** Jan Fixture'),['Max Beispiel','Eva Probe'].map(rep));
  assert.deepEqual(notice('**Vertreten durch:**\nDipl.-Ing., Dipl.-Wi.-Ing. Max Beispiel\nEva Probe\n## Kontakt'),['Max Beispiel','Eva Probe'].map(rep));
});
test('a street, a place, a law office or a company under the label is nobody',()=>{
  assert.deepEqual(notice('Vertreten durch:\nMax Beispiel\nBad Musterstadt\nMusterweg 3'),[rep('Max Beispiel')]);
  for(const text of ['Muster Verwaltungs GmbH','Kanzlei Beispiel','Rechtsanwalt Beispiel','die Geschäftsleitung'])assert.deepEqual(notice('Vertreten durch:\n'+text),[],text);
});
test('degrees, separators and wordings around the managing directors',()=>{
  assert.deepEqual(notice('Geschäftsführung: Dipl. Ing. Max Leo Beispiel\nTelefon: 0123'),[md('Max Leo Beispiel')]);
  assert.deepEqual(notice('Geschäftsführer:\nDipl.-Ing. Max Beispiel, M.Sc. Eva Probe'),['Max Beispiel','Eva Probe'].map(md));
  assert.deepEqual(notice('**Geschäftsführung**\nDipl.-Ing. (TUM) Max Beispiel\nM.Eng. Eva Probe\nAlle Rechte vorbehalten.'),['Max Beispiel','Eva Probe'].map(md));
  assert.deepEqual(notice('**Vertreten durch die Geschäftsführer:**\nMax Beispiel \\| Eva Beispiel \\|Jan Beispiel'),['Max Beispiel','Eva Beispiel','Jan Beispiel'].map(md));
  assert.deepEqual(notice('**Diese vertreten durch die Geschäftsführer:**\nMax Beispiel, Eva Probe'),['Max Beispiel','Eva Probe'].map(md));
  assert.deepEqual(notice('**Vertreten durch:**\nDie Geschäftsführer Max Beispiel und Eva Probe'),['Max Beispiel','Eva Probe'].map(md));
  assert.deepEqual(notice('**Vorstand**\nDipl.-Betriebswirt Max Beispiel (Vorsitzender)\nDipl.-Ing. Eva Probe\nAufsichtsrat'),[['Max Beispiel','Vorstand'],['Eva Probe','Vorstand']]);
});
test('a group notice gives nobody of a sister company',()=>{
  assert.deepEqual(notice('**Muster Stahlbau GmbH**\nGeschäftsführer: Max Beispiel, Eva Probe.\n**TM Tiefbau Fixtureland GmbH**\nGeschäftsführer: Max Beispiel, Jan Fixture'),['Max Beispiel','Eva Probe'].map(md));
  // The general partner of a GmbH & Co. KG is no sister, and a brand the address does not show hides nobody.
  assert.deepEqual(notice('**Muster Stahlbau GmbH & Co. KG**\n**Vertreten durch:**\nBeispiel & Probe Verwaltungs GmbH\nvertreten durch die Geschäftsführer: Max Beispiel'),[md('Max Beispiel')]);
  assert.deepEqual(notice('**Beispiel & Probe GmbH**\nGeschäftsführer: Max Beispiel','Beispiel und Probe','bpbau.de'),[md('Max Beispiel')]);
});
test('the representative label supports the role, leads the company, and gives way to a printed job title',()=>{
  const url='https://muster-stahlbau.de/impressum',c={company:'Muster Stahlbau GmbH',domain:'muster-stahlbau.de',market:'Germany'},body='**Vertreten durch:**\nMax Beispiel\n## Kontakt';
  assert.equal(D.matchBuyerRoleEvidence({name:'Max Beispiel',publicName:'Max Beispiel',title:'Gesetzliche Vertretung',organization:c.company},[read(url,body)],c,{complete:true}).roleReview?.status,'supported');
  assert.ok(D.managementTitle('Gesetzliche Vertretung'));
  const row=(id,name,title,page)=>({id,name,publicName:name,title,organization:c.company,publicNameUrl:'https://muster-stahlbau.de/'+page,identityStatus:'confirmed',nameVerification:'confirmed',companyContactSource:'official_staff'});
  const card=row('a','Dipl.-Ing. Max Beispiel','Projektleiter','team'),legal=row('b','Max Beispiel','Gesetzliche Vertretung','impressum');
  for(const order of [[card,legal],[legal,card]])assert.deepEqual(D.mergeBuyerPool([],order,{decisionMakers:['Managing Director']}).map(p=>p.title),['Projektleiter']);
});
test('page parts that stood where names stand are nobody',()=>{
  for(const name of ['Friedrich Logo','Anfrage Anrede','Büro Berlin','Zum Kontakformular','Allgemeine Hinweise','Schlüsselfertiges Bauen','Firmaprofil Bæredygtighed Indsatsområder'])assert.equal(D.isNonPersonBuyerHeading?.(name)??!D.hasFullBuyerName(name),true,name);
});
test('linked leader and contact-person pages are opened, a careers or product page is not',async()=>{
  const home='https://www.muster-stahlbau.de/',links={'Ansprechpartner':'ansprechpartner/','Ihre Ansprechpartner*innen':'kontakt/ihre-ansprechpartner-innen/','Geschäftsführung':'unternehmen/ueber-uns/geschaeftsfuehrung','Mitarbeiter':'firma/wir-sind.html','Karriere':'karriere/','Mitarbeiter gesucht':'mitarbeiter-gesucht/','Hallenbau':'hallenbau/'},seen=[];
  await D.runOfficialContactResearch({company:'Muster Stahlbau GmbH',domain:'muster-stahlbau.de',website:home,market:'Germany',people:[]},{peopleFirst:true,search:async()=>[],readPage:async url=>{seen.push(url.replace(home,''));return {url,markdown:url===home?Object.entries(links).map(([label,path])=>'['+label+']('+home+path+')').join('\n'):'# Seite\nText'};}});
  for(const label of ['Ansprechpartner','Ihre Ansprechpartner*innen','Geschäftsführung','Mitarbeiter'])assert.ok(seen.includes(links[label]),label+' '+seen);
  for(const label of ['Karriere','Mitarbeiter gesucht','Hallenbau'])assert.ok(!seen.includes(links[label]),label+' '+seen);
});
// Wordings of nine German sites whose notice was read and gave nobody (26 Dec 2026). All names are invented.
test('more ways a notice names who represents the company',()=>{
  const at=(text,path='/impressum')=>inventory('example.de','https://example.de'+path,text),G='Geschäftsführer',R='Gesetzliche Vertretung';
  assert.deepEqual(at('Vertretungsberechtigte Person(en)\n\nKarla Holm'),[['Karla Holm',R]]);
  assert.deepEqual(at('Beispiel GmbH und diese vertreten durch die beiden Geschäftsführer Karla Holm & Jonas Holm.').map(p=>p[0]),['Karla Holm','Jonas Holm']);
  assert.deepEqual(at('gesetzlich vertreten durch die Herren Geschäftsführer Jonas Berg, Uwe Lindner (ebendort)'),[['Jonas Berg',G],['Uwe Lindner',G]]);
  assert.deepEqual(at('Geschäftsführer: Rechtsanwalt Jonas Berg, Dipl.-Ing. (Univ.) Uwe Lindner'),[['Jonas Berg',G],['Uwe Lindner',G]]);
  assert.deepEqual(at('That one represented by:\n\nJonas M. Berg'),[['Jonas M. Berg',R]]);
  assert.deepEqual(at('Prokurist: Uwe Lindner'),[['Uwe Lindner','Prokurist']]);
  assert.deepEqual(at('Geschäftsführer: Jonas Berg – Uwe Lindner','/kontakt/impressum/'),[['Jonas Berg',G],['Uwe Lindner',G]]);
  assert.deepEqual(at('Geschäftsführer: Jonas Berg','/?site=impressum'),[['Jonas Berg',G]]);
});
test('the represented-by block in the foot of an ordinary page counts, a policy page does not',()=>{
  const foot='Beispiel GmbH\n\nvertreten durch:\n\nFrau Dipl.-Ing. Karla Holm';
  assert.deepEqual(inventory('example.de','https://example.de/metallbau.html',foot),[['Karla Holm','Gesetzliche Vertretung']]);
  assert.deepEqual(inventory('example.de','https://example.de/datenschutz',foot),[]);
});
