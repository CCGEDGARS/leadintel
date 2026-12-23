const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// German staff pages name the department as the role. Layouts of elf-hallen.de/unser-team/ and
// hallenbau-merkl.de/buero/ (read live 22 Dec 2026), with fictional people.
const profile={decisionMakers:'Executive leadership; Procurement Director; CEO; Managing Director; Operations Director; Production Manager; HR Director; Procurement Manager; Project Manager; Technical Manager'};
const card=(name,role,mail)=>`![](<Base64-Image-Removed>)\n\n#### ${name}\n\n${role}\n\n0160 80 60 000\n\n05531 990 56 000\n\n${mail}@muster-hallen.example\n`;
const sales=['Anton Alt','Berta Bach','Carl Conrad','Dora Dorn','Emil Eich','Frieda Falk','Gustav Gross','Hanna Hahn','Ingo Imhof','Jana Jung','Karl Kurz','Lena Lang'];
const team=`# Unser Team\n\n## Ihre Ansprechpartner\n\n### Außendienst / Gebietsverkaufsleiter\n\n${sales.map((name,i)=>card(name,'Gebietsverkaufsleiter','v'+i)).join('\n')}\n### Abteilungsleiter/innen\n\n${card('Rita Rechner','Buchhaltung \\| Dipl.-Kffr.','rita.rechner')}\n${card('Dominik Planer','Arbeitsvorbereitung','dominik.planer')}\n${card('Philipp Kauf','Einkauf','philipp.kauf')}\n${card('Malte Werk','Produktion','malte.werk')}\n`;
const candidate={company:'Muster Hallen GmbH',domain:'muster-hallen.example'};
const shortlist=(markdown,url)=>{const found=D.discoverCompanyContacts([{url,markdown,sourceRead:true}],candidate,[]);return D.retainBuyerIdentities(D.mergeBuyerPool([],found,profile),profile,candidate);};

test('purchasing, production and work-planning staff outrank a page of sales reps',()=>{
  const kept=shortlist(team,'https://muster-hallen.example/unser-team/').map(person=>person.name);
  assert.equal(kept.length,10);
  assert.deepEqual(kept.slice(0,3).sort(),['Dominik Planer','Malte Werk','Philipp Kauf']);
});

test('German department and leadership titles fill the profile roles; juniors and sales do not',()=>{
  const role=title=>D.selectDecisionMakers([{id:'p',name:'Anna Beispiel',title}],profile,20)[0]?.matchedBuyerRole||'';
  for(const title of ['Einkauf','Leiter Einkauf','Einkäuferin','Operativer Einkauf','Leitung Materialwirtschaft','Beschaffung'])assert.match(role(title),/Procurement/,title);
  for(const title of ['Produktion','Fertigungsleiter','Arbeitsvorbereitung','Betriebsleiter','Werkleiter','Werkstattleitung'])assert.match(role(title),/Operations|Production/,title);
  for(const title of ['Projektleiter','Bauleitung'])assert.equal(role(title),'Project Manager',title);
  assert.equal(role('Technischer Leiter'),'Technical Manager');
  for(const title of ['Geschäftsführer','Geschäftsführerin','Geschäftsleitung / Vertrieb - Nord','Inhaber','Geschäftsführender Gesellschafter'])assert.equal(role(title),'Executive leadership',title);
  for(const title of ['Gebietsverkaufsleiter','Vertriebsassistentin','Buchhaltung','Produktionsmitarbeiter','Auszubildende Einkauf','Assistenz Einkauf','Prokuristin – Ass. Geschäftsführung','Assistentin der Geschäftsführung','Sekretariat / Geschäftsführung'])assert.equal(role(title),'',title);
});

test('an office page with initials, a plain name and a plain role line is read as staff',()=>{
  const office=`Postanschrift, Kontakt, Büro\n\nMUSTER Hallen GmbH\n\nK.K.\n\nKlara Klein\n\nVertriebsassistentin\n\n###### Kontaktmöglichkeit\n\nKlara Klein\n\nVertriebsassistentin\n\n0961 39163-0\n\n[info@muster-hallen.example](mailto:info@muster-hallen.example)\n\nH.M.\n\nHarald Muster\n\nGeschäftsleitung / Vertrieb - Nord\n\nR.B.\n\nResi Beispiel\n\nEinkauf\n\n###### Kontaktmöglichkeit\n\nResi Beispiel\n\nEinkauf\n\n0961 39163-41\n\n[einkauf@muster-hallen.example](mailto:einkauf@muster-hallen.example)\n\nEinkauf / Montagedisposition / Verkauf\n\n###### Wir suchen zuverlässige, flexible Verstärkung für unser Team.\n\nTätigkeitsschwerpunkte **Einkauf / Montagedisposition / Verkauf**.\n\nJ.M.\n\nJörg Probe\n\nBauleitung\n\n###### Kontaktmöglichkeit\n\nJörg Probe\n\nBauleitung\n\n0961 39163-40\n`;
  const kept=shortlist(office,'https://www.muster-hallen.example/buero/');
  assert.deepEqual(kept.slice(0,3).map(person=>person.name+' | '+person.title),['Harald Muster | Geschäftsleitung / Vertrieb - Nord','Resi Beispiel | Einkauf','Jörg Probe | Bauleitung']);
  assert.equal(kept.length,4);
  // The same lines on a product page about office buildings are not a staff page.
  assert.equal(shortlist(office,'https://www.muster-hallen.example/buerogebaeude/').length,0);
});

test('an academic degree in brackets after a plain name is not part of the name', () => {
  const md = '# Ansprechpartner\nWir sind für Sie da\nJonas Beispiel (MBA)\ngeschäftsführender Gesellschafter\n05922 90460\nAnna Muster (Dipl.-Ing.)\nProkurist | Einkauf / Controlling\n05922 9046-27\nKarl Probe (Dipl.-Ing. SFI)\nVertrieb / Projektleitung\n05922 9046-30\nPeter Werk\nFertigungsleitung\n05922 9046-43\n';
  const found = D.discoverCompanyContacts([{ url: 'https://stahl.example/ansprechpartner/', markdown: md, sourceRead: true }], { company: 'Beispiel Stahl GmbH', domain: 'stahl.example' }, []);
  assert.deepEqual(found.map(p => p.name).sort(), ['Anna Muster', 'Jonas Beispiel', 'Karl Probe', 'Peter Werk']);
});
