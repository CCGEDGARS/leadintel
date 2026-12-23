const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// Layout of a German "Ansprechpartner" page (seitz-stahlbau.de, read 22 Dec 2026), with fictional people.
const page=`## Firmengründung

### Nachruf

Otto Muster

† 04.03.2024

Muster Stahlbau GmbH

### Otto Muster

Schlossermeister

Muster Stahlbau GmbH

## Geschäftsführung

### Paul Muster

Diplom-Ingenieur (FH)

Geschäftsführung

Muster Stahlbau GmbH

### Lea Probe

Fremdsprachenassistentin

Assistentin der Geschäftsführung

Muster Stahlbau GmbH

## Werkstattleitung

### Karl Werk

Schweißfachmann

Werkstattleitung · Einkauf

Muster Stahlbau GmbH

## Einkauf

### Hanna Kauf

Groß- und Außenhandelskaufmann

Einkauf

Muster Stahlbau GmbH

## Buchhaltung

### Eva Konto

Buchhaltung

Muster Stahlbau GmbH

## Kontakt

Telefon +49 6562 0000-0
`;
const run=()=>{const out=D.officialCompanyContactInventory([{url:'https://muster-stahlbau.example/ansprechpartner/',markdown:page,sourceRead:true}],{company:'Muster Stahlbau GmbH',domain:'muster-stahlbau.example'});return new Map(out.contacts.map(p=>[p.name,p.title]));};
test('a stacked German team card is titled by its function, not by the qualification on its first line',()=>{
 const people=run();
 assert.equal(people.get('Paul Muster'),'Geschäftsführung');
 assert.equal(people.get('Karl Werk'),'Werkstattleitung · Einkauf');
 assert.equal(people.get('Hanna Kauf'),'Einkauf');
 assert.equal(people.get('Lea Probe'),'Assistentin der Geschäftsführung');
 assert.equal(people.has('Eva Konto'),false,'a card with no role line stays out');
});
test('a person named in an obituary is not offered as a buyer',()=>{
 assert.equal(run().has('Otto Muster'),false);
});
test('every title is one line of the card, so the card text still quotes it',()=>{
 for(const title of run().values())assert.ok(page.split('\n').includes(title),title);
});
// Layout of dena-stahlform.de/unternehmen/ansprechpartner/ (read 22 Dec 2026), with fictional people.
const team=`# Ansprechpartner

## Geschäftsführung

Tom Leiter

Telefon: 0049 (0)541 00000-0

* * *

## Team Verwaltung

Uwe Vor

**Arbeitsvorbereitung**

Telefon: 0049 (0)541 00000-44

[uwe.vor@probe-stahl.example](mailto:uwe.vor@probe-stahl.example)

Vera Verkauf

**Vertrieb Export**

Telefon: 0049 (0)541 00000-66

[vera.verkauf@probe-stahl.example](mailto:vera.verkauf@probe-stahl.example)

Quentin Qualität

**Qualitätssicherung**

Telefon: 0049 (0)541 00000-62

[quentin.qualitaet@probe-stahl.example](mailto:quentin.qualitaet@probe-stahl.example)

Ina Kauf

**Operativer Einkauf**

Telefon: 0049 (0)541 00000-30

[ina.kauf@probe-stahl.example](mailto:ina.kauf@probe-stahl.example)

Max Lager

**Leitung Materialwirtschaft**

Telefon: 0049 (0)541 00000-31

[max.lager@probe-stahl.example](mailto:max.lager@probe-stahl.example)
`;
const teamCandidate={company:'Probe Stahl GmbH',domain:'probe-stahl.example'},teamRow={url:'https://probe-stahl.example/unternehmen/ansprechpartner/',markdown:team,sourceRead:true};
test('an Ansprechpartner page is read as a staff page, and a leader under a role heading takes it as title',()=>{
 const people=new Map(D.officialCompanyContactInventory([teamRow],teamCandidate).contacts.map(p=>[p.name,p.title]));
 assert.equal(people.get('Ina Kauf'),'Operativer Einkauf');
 assert.equal(people.get('Max Lager'),'Leitung Materialwirtschaft');
 assert.equal(people.get('Tom Leiter'),'Geschäftsführung');
});
test('German buying and management roles rank ahead of sales and quality staff in the ten shown',()=>{
 const people=D.discoverCompanyContacts([teamRow],teamCandidate,[]);
 const order=D.retainBuyerIdentities(people,{buyerRoles:'Purchasing manager, production manager'},teamCandidate).map(p=>p.name);
 const at=name=>order.includes(name)?order.indexOf(name):Infinity;
 for(const name of ['Tom Leiter','Ina Kauf','Max Lager'])assert.ok(at(name)<at('Vera Verkauf')&&at(name)<at('Quentin Qualität'),order.join(', '));
});
test('the employer line and a two-word qualification inside a named card are no people',()=>{
 const names=D.discoverCompanyContacts([{url:'https://muster-stahlbau.example/ansprechpartner/',markdown:page.replace('Schweißfachmann','Metallbauer Konstruktionstechnik'),sourceRead:true}],{company:'Muster Stahlbau GmbH',domain:'muster-stahlbau.example'},[]).map(p=>p.name);
 assert.equal(names.includes('Metallbauer Konstruktionstechnik'),false);assert.equal(names.some(n=>/GmbH/i.test(n)),false);
});
// Image-then-name cards whose role heading is two capitalised words (rsb-stahl.de layout, read 22 Dec 2026, fictional people).
const imageCards=`# Unser Team

## Arbeitsvorbereitung

![](https://probe-stahl.example/uploads/Anna-Plan.jpg)Anna Plan

#### Leitung Arbeitsvorbereitung

[03 1111 – 430](tel:0049311111430)

[a.plan@probe-stahl.example](mailto:a.plan@probe-stahl.example)

![](https://probe-stahl.example/uploads/Udo-Vorbereit.jpg)Udo Vorbereit

#### Arbeitsvorbereitung

[03 1111 – 421](tel:0049311111421)

[u.vorbereit@probe-stahl.example](mailto:u.vorbereit@probe-stahl.example)

## Technik

![](https://probe-stahl.example/uploads/Rolf-Werk.jpg)Rolf Werk

#### Leiter Produktion

[03 1111 – 700](tel:0049311111700)

[r.werk@probe-stahl.example](mailto:r.werk@probe-stahl.example)

![](https://probe-stahl.example/uploads/Kai-Wartung.jpg)Kai Wartung

#### Leiter Instandhaltung

[03 1111 – 454](tel:0049311111454)

[k.wartung@probe-stahl.example](mailto:k.wartung@probe-stahl.example)
`;
test('a two-word role heading ending the card above does not hide the next person',()=>{
 const people=new Map(D.officialCompanyContactInventory([{url:'https://probe-stahl.example/kontakt/ansprechpartner/',markdown:imageCards,sourceRead:true}],{company:'Probe Stahl GmbH',domain:'probe-stahl.example'}).contacts.map(p=>[p.name,p.title]));
 assert.equal(people.get('Anna Plan'),'Leitung Arbeitsvorbereitung');
 assert.equal(people.get('Udo Vorbereit'),'Arbeitsvorbereitung');
 assert.equal(people.get('Rolf Werk'),'Leiter Produktion');
 assert.equal(people.get('Kai Wartung'),'Leiter Instandhaltung');
});
test('a slogan above the first role heading is no person',()=>{
 const page2=`# Ansprechpartner\n\nPersönlich. Kompetent. Verlässlich.\n\n## Geschäftsleitung\n\n![](https://probe-silo.example/a.jpg)\n\n#### Jan Probe\n\nGeschäftsführer\n`;
 const names=D.officialCompanyContactInventory([{url:'https://probe-silo.example/de/unternehmen/ansprechpartner',markdown:page2,sourceRead:true}],{company:'Probe Silo GmbH',domain:'probe-silo.example'}).contacts.map(p=>p.name);
 assert.deepEqual(names,['Jan Probe']);
});
test('German production-control and procurement functions count as roles',()=>{
 const page3=`## Fertigung\n\n![](https://probe-stahl.example/b.jpg)Bea Steuer\n\n#### Fertigungssteuerung\n\n[03 1111 – 460](tel:0049311111460)\n\n[b.steuer@probe-stahl.example](mailto:b.steuer@probe-stahl.example)\n\n![](https://probe-stahl.example/c.jpg)Carl Lager\n\n#### Materialwirtschaft\n\n[03 1111 – 461](tel:0049311111461)\n\n[c.lager@probe-stahl.example](mailto:c.lager@probe-stahl.example)\n`;
 const people=new Map(D.officialCompanyContactInventory([{url:'https://probe-stahl.example/kontakt/ansprechpartner/',markdown:page3,sourceRead:true}],{company:'Probe Stahl GmbH',domain:'probe-stahl.example'}).contacts.map(p=>[p.name,p.title]));
 assert.equal(people.get('Bea Steuer'),'Fertigungssteuerung');assert.equal(people.get('Carl Lager'),'Materialwirtschaft');
});
