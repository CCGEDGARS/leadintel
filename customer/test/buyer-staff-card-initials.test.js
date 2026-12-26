const {test}=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// Read on 23 Nov 2026: seven buyer research jobs of the test workspace saved 22 people and not one e-mail address, while the
// companies' own contact pages listed an address under every name. Danish companies of this size write the address as the
// person's initials (25 of 26 on one page, 9 of 9 on another), and an address was accepted only when its text resembled the
// name. The pages below have the shape the platform's own reader makes of those two pages; every name and address is invented.
const company='Eksempel Beton',domain='eksempel-beton.dk',url='https://eksempel-beton.dk/kontakt/';
const card=(name,title,local,phone='12 34 56 78')=>`### ${name}\n${title}\n${local?`[${local}@${domain}\n](mailto:${local}@${domain})`:''}Direkte tlf.: ${phone}`;
const longCard=(name,title,local)=>`### ${name}\n${title}\n${name.split(' ')[0]} tiltrådte i 2019 og har mange års erfaring fra branchen med ansvar for regnskab, administration og indkøb samt implementering af nye systemer med fokus på digitalisering og optimering af hele virksomheden.\nTelefon\n[+45 1234 5678](tel:+4512345678)\nEmail\n[${local}@${domain}](mailto:${local}@${domain})`;
const page=(markdown,extra={})=>({url,markdown:'# Kontakt\n## Produktion\n##\n'+markdown,sourceRead:true,metadata:{sourceURL:url,source:'direct-fallback'},extractedAt:new Date().toISOString(),...extra});
const buyer=(name,title)=>({id:name,name,publicName:name,title,organization:company,companyContactSource:'official_staff',publicNameUrl:url});
const attach=(person,row)=>D.matchPublicBuyerDetails([person],[row],domain,company)[0];
const accepted=person=>D.acceptedOfficialBuyerEmail({company,domain},JSON.parse(JSON.stringify(person)));
const staff=page([card('Karla Holm','Teknisk Chef','kh'),card('Jonas Berg','Ingeniør','jb','23 45 67 89'),card('Mette Lund','Økonomichef','ml','34 56 78 90')].join('\n'));

test('an address made of the person\'s initials on the company\'s own staff card becomes that person\'s published e-mail',()=>{
 for(const [name,title,local] of [['Karla Holm','Teknisk Chef','kh'],['Jonas Berg','Ingeniør','jb'],['Mette Lund','Økonomichef','ml']]){
  const person=attach(buyer(name,title),staff);
  assert.equal(person.publicEmail,local+'@'+domain,name);
  assert.equal(person.publicEmailUrl,url);assert.equal(person.publicEmailEvidence.sourceKind,'official');assert.equal(person.publicEmailEvidence.sourceRead,true);
  assert.equal(accepted(person),local+'@'+domain,name+': accepted from the saved evidence alone, after a save and reload');
 }
});

test('several contact lines may stand between the title and the address, however long together',()=>{
 const lines='Direkte telefon: +45 12 34 56 78 / Mobil: +45 23 45 67 89\nTlf. nr.: +45 34 56 78 90 / Telefon: +45 45 67 89 01\nMobil nr.: +45 56 78 90 12 | Direkte: +45 67 89 01 23\nE-mail';
 const row=page(`### Tine Dahl\nRegnskabschef\n${lines}\n[td@${domain}](mailto:td@${domain})\n### Peter Skov\nProjektleder\n[ps@${domain}](mailto:ps@${domain})`);
 assert.ok(lines.length>160);
 const person=attach(buyer('Tine Dahl','Regnskabschef'),row);
 assert.equal(person.publicEmail,'td@'+domain);assert.equal(accepted(person),'td@'+domain);
 assert.deepEqual(D.sourcedBuyerEmails(buyer('Tine Dahl','Regnskabschef'),domain,[row],company).map(found=>found.email),['td@'+domain],'read straight from the live page, more than 160 characters after the name');
});

test('initials of all name words, or of the first and the last, or the first initial with two letters of the last name are recognised; other letters are not',()=>{
 const found=(name,title,local)=>D.sourcedBuyerEmails(buyer(name,title),domain,[page(card(name,title,local))],company).map(row=>row.email);
 assert.deepEqual(found('Karla Bech Holm','Teknisk Chef','kbh'),['kbh@'+domain]);
 assert.deepEqual(found('Karla Bech Holm','Teknisk Chef','kh'),['kh@'+domain]);
 assert.deepEqual(found('Søren Åberg','Teknisk Chef','sa'),['sa@'+domain],'ø and å count as o and a');
 assert.deepEqual(found('Karla Holm','Teknisk Chef','kb'),[]);
 assert.deepEqual(found('Karla Holm','Teknisk Chef','hk'),[]);
 assert.deepEqual(found('Karla Holm','Teknisk Chef','k'),[]);
 // 30 Nov 2026, live: a company wrote 20 of 36 staff addresses as the first initial with two letters of the last name.
 assert.deepEqual(found('Karla Holm','Teknisk Chef','kho'),['kho@'+domain]);
 assert.deepEqual(found('Karla Holm','Teknisk Chef','kol'),[]);
 // 26 Dec 2026: beginnings of the first and a later name, in order, are the card reader's rule since that day ("sifo"), so
 // the proof check accepts them too; letters that skip inside a name still are not.
 assert.deepEqual(found('Karla Holm','Teknisk Chef','khol'),['khol@'+domain]);
 assert.deepEqual(found('Karla Holm','Teknisk Chef','kolm'),[]);
});

test('a neighbour\'s address is never taken, even when the initials are the same',()=>{
 const row=page([card('Karla Holm','Teknisk Chef',''),card('Kim Hansen','Ingeniør','kh','23 45 67 89')].join('\n'));
 const karla=attach(buyer('Karla Holm','Teknisk Chef'),row);
 assert.equal(karla.publicEmail||'','');assert.equal(accepted(karla),'');
 assert.deepEqual(D.sourcedBuyerEmails(buyer('Karla Holm','Teknisk Chef'),domain,[row],company),[]);
 assert.equal(attach(buyer('Kim Hansen','Ingeniør'),row).publicEmail,'kh@'+domain);
});

test('a card with an address that is not the person\'s initials, or with two addresses, gives no e-mail',()=>{
 const other=attach(buyer('Karla Holm','Teknisk Chef'),page(card('Karla Holm','Teknisk Chef','xy')));
 assert.equal(other.publicEmail||'','');
 const two=page(`### Karla Holm\nTeknisk Chef\n[kh@${domain}](mailto:kh@${domain})\n[jb@${domain}](mailto:jb@${domain})\nDirekte tlf.: 12 34 56 78`);
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),two).publicEmail||'','');
 assert.deepEqual(D.sourcedBuyerEmails(buyer('Karla Holm','Teknisk Chef'),domain,[two],company),[]);
});

test('a department mailbox that happens to equal the initials is not a personal address',()=>{
 for(const [name,title,local] of [['Ida Thomsen','IT-chef','it'],['Per Rask','Kommunikationschef','pr'],['Quinn Aagaard','Kvalitetschef','qa']]){
  const row=page(card(name,title,local));
  assert.equal(attach(buyer(name,title),row).publicEmail||'','',local);
  assert.deepEqual(D.sourcedBuyerEmails(buyer(name,title),domain,[row],company),[],local);
 }
});

test('the card must be on the company\'s own site and read by the platform; the saved title may differ from the card\'s',()=>{
 const text=card('Karla Holm','Teknisk Chef','kh');
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),page(text,{sourceRead:false})).publicEmail||'','','a search excerpt is not a read page');
 const elsewhere={...page(company+'\n'+text),url:'https://katalog-eksempel.dk/eksempel-beton',metadata:{sourceURL:'https://katalog-eksempel.dk/eksempel-beton'}};
 assert.equal(attach({...buyer('Karla Holm','Teknisk Chef'),publicNameUrl:elsewhere.url},elsewhere).publicEmail||'','','a listing on another site');
 // Until 1 Dec 2026 another saved title than the card's gave nothing. Measured on six companies' pages that day, it was the
 // reason for 12 of 19 missed addresses: the saved title comes from a register or a profile, in another language or wording.
 assert.equal(attach(buyer('Karla Holm','Indkøbschef'),page(text)).publicEmail,'kh@'+domain,'another saved title, one card for the name on the page');
 assert.deepEqual(D.sourcedBuyerEmails(buyer('Karla Holm','Indkøbschef'),domain,[page(text)],company).map(row=>row.email),['kh@'+domain]);
 assert.equal(attach(buyer('Karla Holm',''),page(text)).publicEmail||'','','a saved person without any title');
});

test('an address written as the name keeps working as before',()=>{
 const row=page(card('Karla Holm','Teknisk Chef','karla.holm'));
 const person=attach(buyer('Karla Holm','Teknisk Chef'),row);
 assert.equal(person.publicEmail,'karla.holm@'+domain);assert.equal(accepted(person),'karla.holm@'+domain);
});

test('a whole research pass over such a page ends with the address accepted and without the deeper searches',async()=>{
 const candidate={company,domain,buyerRoles:'Teknisk Chef',people:[buyer('Karla Holm','Teknisk Chef')]},queries=[];
 const report=await D.runMandatoryBuyerResearch(candidate,{rows:[staff],search:async query=>{queries.push(query);return [];},readPage:async()=>staff});
 const [karla]=candidate.people;
 assert.equal(karla.publicEmail,'kh@'+domain);assert.equal(D.acceptedOfficialBuyerEmail(candidate,karla),'kh@'+domain);
 assert.equal(karla.contactResearch.checks.deep.status,'not_needed');assert.match(karla.contactResearch.checks.deep.reason,/Published company email already found/);
 for(const query of D.buyerDeepContactQueries(candidate,karla))assert.ok(!queries.includes(query));
 assert.equal(report.status,'complete');
});

// Found by a second reader on the first version of this change (23 Nov 2026): initials are two letters, so wherever the card's
// end is not certain a neighbour's or a department's address could be taken. Every page below gave a wrong address then.
const link=local=>`[${local}@${domain}](mailto:${local}@${domain})`;
const nothing=(name,title,markdown,why,extra)=>{
 const row={...page(markdown),...extra},person=attach(buyer(name,title),row);
 assert.equal(person.publicEmail||'','',why+': attached');assert.equal(accepted(person),'',why+': accepted');
 assert.deepEqual(D.sourcedBuyerEmails(buyer(name,title),domain,[row],company),[],why+': listed as a finding');
};

test('initials count only on a card whose end is certain: the next person in any form ends it',()=>{
 const karla='### Karla Holm\nTeknisk Chef\nDirekte tlf.: 12 34 56 78\n';
 nothing('Karla Holm','Teknisk Chef',karla+'Kim Hansen\nIngeniør\n'+link('kh'),'next card as plain lines');
 nothing('Karla Holm','Teknisk Chef',karla+'**Kim Hansen, Ingeniør**\n'+link('kh'),'next card bold with its title');
 nothing('Karla Holm','Teknisk Chef',karla+'**Kim Hansen – Ingeniør**\n'+link('kh'),'next card bold with a dash');
 nothing('Karla Holm','Teknisk Chef',karla+'__Kim Hansen__\nIngeniør\n'+link('kh'),'next card underlined');
 nothing('Karla Holm','Teknisk Chef',karla+'- Kim Hansen, Ingeniør, '+link('kh'),'next card a list item');
 nothing('Karla Holm','Teknisk Chef',karla+'![Foto](https://eksempel-beton.dk/kim.jpg)\nKim Hansen\n'+link('kh'),'a portrait between the cards');
 nothing('Karla Holm','Teknisk Chef',karla+'![Kim Hansen](https://eksempel-beton.dk/kim.jpg)\n'+link('kh'),'only a portrait between the cards');
 nothing('Karla Holm','Teknisk Chef',karla+'---\nDirekte tlf.: 23 45 67 89\n'+link('kh'),'only a rule between the cards');
 nothing('Karla Holm','Teknisk Chef',karla+'**Kirsten la Hede**\nIngeniør\nTlf. 23 45 67 89\n'+link('kh'),'a name with a particle');
 nothing('Karla Bech Holm','Teknisk Chef','### Karla Bech Holm\nTeknisk Chef\nDirekte tlf.: 12 34 56 78\nKim Holm\nIngeniør\n'+link('kh'),'three name words, a neighbour with the first and last initial');
});

test('initials need a card that starts with a heading or a bold name, and no second address hidden behind a link label',()=>{
 nothing('Karla Holm','Teknisk Chef',`Karla Holm\nTeknisk Chef\nTlf. 12 34 56 78\n${link('kh')}`,'plain lines are not a card');
 nothing('Karla Holm','Teknisk Chef',`Kontakt\nKarla Holm\nTeknisk Chef\nTlf. 12 34 56 78\n[E-mail](mailto:kho@${domain})\nKim Hansen\nIngeniør\nTlf. 23 45 67 89\n${link('kh')}`,'own address behind a label, neighbour\'s in the open');
 nothing('Karla Holm','Teknisk Chef',`### Karla Holm\nTeknisk Chef\n[Send mail](mailto:karla@${domain})\n${link('kh')}`,'two addresses, one behind a label');
 // Since 30 Nov 2026 "kho" is a recognised form of her name: her own address is taken, the neighbour's "kh" still is not.
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),page(`### Karla Holm\nTeknisk Chef\n[E-mail](mailto:kho@${domain})\nKim Hansen\nIngeniør\n${link('kh')}`)).publicEmail,'kho@'+domain,'her own address behind a label inside her card, the neighbour\'s in the open after it');
 nothing('Karla Holm','Teknisk Chef',`### Karla Holm\nTeknisk Chef\n[E-mail](mailto:kol@${domain})\nKim Hansen\nIngeniør\n${link('kh')}`,'an address that is no form of her name behind a label, the neighbour\'s initials in the open after it');
 nothing('Karla Holm','Teknisk Chef',`### Karla Holm\nTeknisk Chef\n[E-mail](mailto:karla@${domain})\n${link('kh')}`,'two addresses, the first behind an e-mail label');
 const bold=attach(buyer('Karla Holm','Teknisk Chef'),page(`**Karla Holm**\nTeknisk Chef\n${link('kh')}\n**Kim Hansen**\nIngeniør\n${link('kih')}`));
 assert.equal(bold.publicEmail,'kh@'+domain,'a bold name starts a card');
});

test('a mailbox with a label of its own is a department\'s, wherever it stands',()=>{
 nothing('Erik Larsen','Afdelingsleder',`### Mette Lund\nØkonomichef\n${link('ml')}\n### Erik Larsen\nAfdelingsleder\nDirekte tlf.: 12 34 56 78\n\nEl-afdeling: ${link('el')}\nCVR 12345678`,'after the last card');
 nothing('Anders Petersen','Bogholder',`### Anders Petersen\nBogholder\nKreditorer: ${link('ap')}`,'on the card, labelled');
 nothing('Kaj Sørensen','Servicechef',`### Kaj Sørensen\nServicechef\nKundeservice\n${link('ks')}`,'label on the line above');
 for(const [name,title,local] of [['Jens Ole Bak','Personalechef','job'],['Dorte Pia Olsen','Jurist','dpo'],['Vera Vinter Skov','Projektleder','vvs'],['Carl Erik Olsen','Direktør','ceo'],['Per Otto Steen Thomsen','Lagerchef','post']])
  nothing(name,title,`### ${name}\n${title}\n${link(local)}`,local+'@ is a function mailbox');
 const own=attach(buyer('Tine Dahl','Regnskabschef'),page(`### Tine Dahl\nRegnskabschef\nTelefon\n[+45 1234 5678](tel:+4512345678)\nE-mail: ${link('td')}`));
 assert.equal(own.publicEmail,'td@'+domain,'an e-mail label is not a department');
});

test('a model\'s summary of a page is never a staff card for initials',()=>{
 nothing('Karla Holm','Teknisk Chef',`### Karla Holm\nTeknisk Chef\n${link('kh')}`,'model summary',{evidenceKind:'model_summary'});
});

test('the title may differ in letter case between the card and the saved person, and the address is still accepted after a reload',()=>{
 const person=attach(buyer('Karla Holm','Teknisk Chef'),page(`### Karla Holm\nTeknisk chef\n${link('kh')}`));
 assert.equal(person.publicEmail,'kh@'+domain);assert.equal(accepted(person),'kh@'+domain);
});

test('the saved proof of an initials address is the card\'s name, title and address, and nothing of a neighbour',()=>{
 const row=page([card('Tine Dahl','Regnskabschef','td'),card('Peter Skov','Projektleder','ps')].join('\n'));
 const person=attach(buyer('Tine Dahl','Regnskabschef'),row);
 assert.equal(person.publicEmailEvidence.quote,'Tine Dahl Regnskabschef td@'+domain);
});

test('the address has to stand within eight lines of the title, and capitalised contact labels do not end the card',()=>{
 const filler=n=>Array.from({length:n},(_,i)=>`Tlf. 12 34 56 7${i}`).join('\n');
 nothing('Karla Holm','Teknisk Chef',`### Karla Holm\nTeknisk Chef\n${filler(8)}\n${link('kh')}`,'ninth line after the title');
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),page(`### Karla Holm\nTeknisk Chef\n${filler(7)}\n${link('kh')}`)).publicEmail,'kh@'+domain,'eighth line');
 const labels=attach(buyer('Karla Holm','Teknisk Chef'),page(`### Karla Holm\nTeknisk Chef\nDirekte Telefon\n12 34 56 78\nMobil Telefon\n23 45 67 89\nE-mail\n${link('kh')}\n### Kim Hansen\nIngeniør`));
 assert.equal(labels.publicEmail,'kh@'+domain);
});

// Second round of the same reader: a list of the shapes a neighbour's card may take never ends, so the rule now lists what a
// card may hold instead. Each page below gave Karla the address of the person after her.
test('whatever the next card looks like, it ends this one: only contact lines belong to a card',()=>{
 const karla='### Karla Holm\nTeknisk chef\nTlf. 12 34 56 78\n',kim='\nIngeniør\nTlf. 23 45 67 89\n'+link('kh');
 for(const [next,why] of [['Kim Hansen (barsel)'+kim,'a note in brackets after the name'],['Kim'+kim,'a first name only'],['Kim Ole Bech Juul Hansen'+kim,'a name of five words'],['kim hansen'+kim,'a name in lower case'],
  ['Ingeniør, Kim Hansen\nTlf. 23 45 67 89\n'+link('kh'),'the title before the name'],['Projektleder: Kim Hansen\nTlf. 23 45 67 89\n'+link('kh'),'the title and a colon before the name'],
  ['Kim Hansen / Ingeniør\nTlf. 23 45 67 89\n'+link('kh'),'a slash'],['Kim Hansen · Ingeniør\nTlf. 23 45 67 89\n'+link('kh'),'a middle dot'],['Kim Hansen: Ingeniør\nTlf. 23 45 67 89\n'+link('kh'),'a colon'],
  ['Kim Hansen (barsel)\nIngeniør\nE-mail:\n'+link('kh'),'an e-mail label above the address'],['Kim Hansen er vores nye ingeniør i produktionen fra marts.\n'+link('kh'),'a sentence that names somebody else'],
  ['Afdeling Nord\n'+link('kh'),'a line that is neither contact nor text'],['Åbningstider: 7-16\n'+link('kh'),'a labelled line of another kind']])
  nothing('Karla Holm','Teknisk Chef',karla+next,why);
 nothing('Karla Holm','Teknisk Chef',(karla+'Kim Hansen (barsel)'+kim).replace(/\n/g,'\r\n'),'Windows line endings');
});

test('an address on the name line or the title line is the card\'s own and counts against any other',()=>{
 const kim='Tlf. 12 34 56 78\nKim Hansen (barsel)\nIngeniør\nTlf. 23 45 67 89\n'+link('kh');
 nothing('Karla Holm','Teknisk Chef',`### [Karla Holm](mailto:kho@${domain})\nTeknisk chef\n${kim}`,'the name is a mail link');
 nothing('Karla Holm','Teknisk Chef',`### Karla Holm\n[Teknisk chef](mailto:kho@${domain})\n${kim}`,'the title is a mail link');
 // A title line that says more than the saved title is still the card's title line (since 1 Dec 2026).
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),page(`### Karla Holm\nTeknisk chef og indkøber\n${link('kh')}`)).publicEmail,'kh@'+domain,'the title line holds more than the saved title');
 nothing('Karla Holm','Teknisk Chef',`### Karla Holm\n[Teknisk chef](mailto:kho@${domain})\nTlf. 12 34 56 78\n${link('kh')}`,'an address behind the title and a second one below, nothing but contact lines between');
});

test('a card may hold phone and e-mail lines in the usual Danish forms',()=>{
 const ok=(markdown,why)=>assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),page(markdown)).publicEmail,'kh@'+domain,why);
 ok(`### Karla Holm\nTeknisk Chef\nDirekte tlf.: 12 34 56 78\nMobil: +45 23 45 67 89\nE-mail: ${link('kh')}`,'labels with numbers, the address after an e-mail label');
 ok(`### Karla Holm\nTeknisk Chef\n- Tlf. 12 34 56 78\n- ${link('kh')}`,'list items');
 ok(`**Karla Holm**\nTeknisk Chef\n[+45 1234 5678](tel:+4512345678)\n${link('kh')}\n**Kim Hansen**\nIngeniør\n${link('kih')}`,'a phone link, a bold name');
 ok(`### Karla Holm\nTeknisk Chef\n${link('kh')}\nDirekte tlf.: 12 34 56 78\n### Kim Hansen\nIngeniør\n${link('kih')}`,'the address first, the phone after it');
 ok(`### Karla Holm\nTeknisk Chef\nTlf. nr.: 12 34 56 78\nDirekte: 12 34 56 78 / Mobil: 23 45 67 89\n${link('kh')}`,'a number label, two numbers on a line');
 ok(`### Karla Holm\nTeknisk Chef\nT: +45 12 34 56 78\nM: +45 23 45 67 89\nE: ${link('kh')}`,'one-letter labels');
});

// Third round: a sentence was allowed between the title and the address, and a sentence can say anything.
test('a sentence between the title and the address ends the card, whatever it says',()=>{
 const karla='### Karla Holm\nTeknisk chef\nTlf. 12 34 56 78\n';
 for(const [next,why] of [
  ['K. Hansen, tlf. 23 45 67 89\n'+link('kh'),'a name with a phone number'],['Kim, ingeniør: 23 45 67 89\n'+link('kh'),'a first name, a title and a number'],['Ingeniør, direkte 23 45 67 89\n'+link('kh'),'a title and a number'],
  ['Kim er vores nye ingeniør og træffes bedst om formiddagen\nMail: '+link('kh'),'a sentence about a colleague'],['Kirsten la Hede overtager alle henvendelser om tekniske spørgsmål\n'+link('kh'),'a sentence naming a colleague'],
  ['i min fravær kontakt venligst min kollega på nedenstående mail\n'+link('kh'),'a sentence sending the reader to a colleague'],['Karla Holmgaard overtager alle henvendelser om tekniske spørgsmål\n'+link('kh'),'a longer name that starts like hers'],
  ['Karla Holm har været i virksomheden siden 2011 og leder den tekniske afdeling.\n'+link('kh'),'even a sentence about herself']])
  nothing('Karla Holm','Teknisk Chef',karla+next,why);
 nothing('Karen Svendsen','Kundechef',`### Karen Svendsen\nKundechef\nTlf. 12 34 56 78\nHenvendelser om ordrer og levering sendes til vores kundeservice\n${link('ks')}`,'a sentence naming a department');
 nothing('Tine Dahl','Regnskabschef',[longCard('Tine Dahl','Regnskabschef','td'),longCard('Peter Skov','Projektleder','ps')].join('\n'),'a biography paragraph before the contact lines: a known miss');
});

// Live, 23 Nov 2026 23:02: the release did nothing on the very page it was written for. In production that page is read by
// Firecrawl, whose text puts the card's portrait on a line of its own between the title and the address, and a picture ended
// the card. The cards below have the shape of the text the platform received that evening (kept with the session's evidence).
const portraitCard=(name,title,local,alt='',phone='12 34 56 78')=>`### ${name}\n\n${title}\n\n![${alt}](https://${domain}/wp-content/uploads/2024/05/${local}-scaled.jpg)\n\n[${local}@${domain}](mailto:${local}@${domain}) Direkte tlf.: ${phone}\n`;
test('the card\'s own portrait may stand between the title and the contact lines',()=>{
 const row=page([portraitCard('Karla Holm','Teknisk Chef','kh'),portraitCard('Jonas Berg','Ingeniør','jb','Jonas Berg'),'## Administration\n\n* * *\n',portraitCard('Mette Lund','Økonomichef','ml')].join('\n'));
 for(const [name,title,local] of [['Karla Holm','Teknisk Chef','kh'],['Jonas Berg','Ingeniør','jb'],['Mette Lund','Økonomichef','ml']]){
  const person=attach(buyer(name,title),row);
  assert.equal(person.publicEmail,local+'@'+domain,name);assert.equal(accepted(person),local+'@'+domain,name);
  assert.deepEqual(D.sourcedBuyerEmails(buyer(name,title),domain,[row],company).map(found=>found.email),[local+'@'+domain],name);
  assert.equal(person.publicEmailEvidence.quote,`${name} ${title} ${local}@${domain}`);
 }
});

test('a picture anywhere else in the card, a second picture, or one that names somebody else ends the card',()=>{
 const picture=(alt,file)=>`![${alt}](https://${domain}/wp-content/uploads/2024/05/${file}.jpg)`,address=`${link('kh')} Direkte tlf.: 23 45 67 89`;
 nothing('Karla Holm','Teknisk Chef',`### Karla Holm\n\nTeknisk Chef\n\nTlf. 12 34 56 78\n\n${picture('','kim')}\n\n${address}`,'a picture after a contact line: the next card\'s portrait');
 nothing('Karla Holm','Teknisk Chef',`### Karla Holm\n\nTeknisk Chef\n\n${picture('','karla')}\n\n${picture('','kim')}\n\n${address}`,'two pictures');
 nothing('Karla Holm','Teknisk Chef',`### Karla Holm\n\nTeknisk Chef\n\n${picture('Kim Hansen','kim')}\n\n${address}`,'a picture that names somebody else');
 nothing('Karla Holm','Teknisk Chef',`### Karla Holm\n\nTeknisk Chef\n\n${picture('Portræt','x')}\n\n${address}`,'a picture with any other text');
 nothing('Karla Holm','Teknisk Chef',`### Karla Holm\n\nTeknisk Chef\n\n${picture('','karla')}\n\nKim Hansen\n\n${address}`,'the portrait, then another person');
 nothing('Karla Holm','Teknisk Chef',`### Karla Holm\n\nTeknisk Chef\n\n${picture('','karla')}\n\n${link('kh')}\n\n${link('jb')}`,'the portrait, then two addresses');
 nothing('Karla Holm','Teknisk Chef',`### Karla Holm\n\nTeknisk Chef\n\n[![](https://${domain}/k.jpg)](mailto:kho@${domain})\n\nMail: ${link('kh')}`,'a picture that is a mail link hides a second address');
 nothing('Karla Holm','Teknisk Chef',`### Karla Holm\n\nTeknisk Chef\n\n![](k.jpg)(kho@${domain})\n\nMail: ${link('kh')}`,'an address glued to the picture');
});

test('the card is walked from the heading it was recognised by, not from another mention of the name',()=>{
 nothing('Karla Holm','Teknisk Chef',`### [Karla](mailto:x@${domain}) Holm\nTeknisk chef\nDirekte 12 34 56 78\n## Projekter\nKarla Holm\nTeknisk chef\n${link('kh')}`,'the heading holds a mail link, a plain mention follows further down');
 nothing('Karla Holm','Teknisk Chef',`Karla Holm\nTeknisk Chef\n${link('kh')}\n### Karla Holm\nTeknisk Chef\nDirekte tlf.: 12 34 56 78\n### Kim Hansen\nIngeniør`,'a plain mention first, the heading after it');
});

test('nested staff headings keep labelled local numbers and initials on the right card after reload',()=>{
 const company={company:'Fjord Engineering A/S',domain:'fjord-engineering.dk',buyerSearchMode:'user_selected_target',buyerRoles:['Production Manager']};
 const url='https://fjord-engineering.dk/contact/',row={url,sourceRead:true,markdown:[
 '#### Pia Beck Jensen','##### Production Manager','Telefon: 25 16 94 20','E-mail: pb@fjord-engineering.dk',
 '#### Poul Brand','##### Production Manager','Telefon: 25 16 94 21','E-mail: pb@fjord-engineering.dkpb@fjord-engineering.dk',
 '#### Anna Lund','##### Production Manager','Telefon: 25 16 94 23','E-mail: al@fjord-engineering.dk (pb@fjord-engineering.dk)',
 '## Office','Telefon: 25 16 94 23'
 ].join('\n')};
 const buyers=['Pia Beck Jensen','Poul Brand','Anna Lund'].map((name,i)=>({id:'p'+i,name,title:'Production Manager',organization:company.company}));
 const people=D.matchPublicBuyerDetails(buyers,[row],company.domain,company.company);
 const restored=D.normalizeDiscoveryState({selectedProspects:[{...company,people}]}).selectedProspects[0].people;
 assert.equal(D.acceptedOfficialBuyerEmail(company,restored[0]),'pb@fjord-engineering.dk');
 assert.equal(D.confirmedBuyerPhone(company,restored[0]),'25 16 94 20');
 assert.equal(restored[1].publicEmail,'');assert.equal(restored[2].publicEmail,'');assert.equal(restored[2].publicPhone,'');
 assert.equal(D.validResearchEmail('pb@fjord-engineering.dkpb@fjord-engineering.dk',company.domain),false);
});

// Read live on 30 Nov 2026: a company's own contact page listed 36 people as portrait, title, name heading, phone link,
// address link — the title ABOVE the name — and ten saved buyers got no address although six of them stood on that page.
// The reader's markdown puts a blank line between all of these lines and escapes a "+" that starts a number.
const above=(name,title,local,phone='+45 12 34 56 78')=>`![](https://${domain}/uploads/${local}-468x500.jpg)\n\n${title}\n\n#### ${name}\n\n[${phone.replace(/^\+ /,'\\+ ')}](tel:${phone})\n\n[${local}@${domain}](mailto:${local}@${domain})`;
const team=cards=>page(['## Team','#### Administration',...cards].join('\n\n'));
const titleAbove=team([above('Karla Holm','Teknisk Chef','kh'),above('Jonas Berg','Ingeniør','jb','+ 45 23 45 67 89'),above('Mette Lund','Økonomichef','ml','+45 34 56 78 90')]);

test('a card with the title directly above the name heading gives the person the card\'s initials address',()=>{
 for(const [name,title,local] of [['Karla Holm','Teknisk Chef','kh'],['Jonas Berg','Ingeniør','jb'],['Mette Lund','Økonomichef','ml']]){
  const person=attach(buyer(name,title),titleAbove);
  assert.equal(person.publicEmail,local+'@'+domain,name);
  assert.equal(person.publicEmailUrl,url);assert.equal(person.publicEmailEvidence.sourceKind,'official');
  assert.equal(accepted(person),local+'@'+domain,name+': accepted from the saved evidence alone');
 }
});

test('the line above the name must be a title line, and the card must hold one address of the person',()=>{
 const none=(person,row,why)=>assert.equal(attach(person,row).publicEmail||'','',why);
 assert.equal(attach(buyer('Karla Holm','Økonomichef'),titleAbove).publicEmail,'kh@'+domain,'another saved title than the one printed above the name (accepted since 1 Dec 2026)');
 none(buyer('Nina Holm','Teknisk Chef'),titleAbove,'a person who is not on the page');
 none(buyer('Karla Holm','Teknisk Chef'),team([above('Karla Holm','Teknisk Chef','jb')]),'an address that is not the person\'s initials');
 none(buyer('Karla Holm','Teknisk Chef'),team([above('Karla Holm','Teknisk Chef','kh')+`\n\n[jb@${domain}](mailto:jb@${domain})`]),'two addresses in the card');
 none(buyer('Karla Holm','Teknisk Chef'),team([`Kontakt vores tekniske chef på [kh@${domain}](mailto:kh@${domain}) eller ring.\n\nTeknisk Chef\n\n#### Karla Holm\n\nSkriv gerne til Jonas på [jb@${domain}](mailto:jb@${domain}).`]),'prose around the name is not a card');
 none(buyer('Karla Holm','Teknisk Chef'),team([`Teknisk Chef\n\nVi glæder os til at høre fra dig.\n\n#### Karla Holm\n\n[kh@${domain}](mailto:kh@${domain})`]),'a sentence between the title and the name');
 none(buyer('Karla Holm','Teknisk Chef'),team([`Vores afdeling ledes af en erfaren Teknisk Chef\n\n#### Karla Holm\n\n[kh@${domain}](mailto:kh@${domain})`]),'the title only inside a sentence above the name');
 none(buyer('Karla Holm','Teknisk Chef'),team([`Vi har travlt i denne uge.\n\nTeknisk Chef\n\n#### Karla Holm\n\n[kh@${domain}](mailto:kh@${domain})`]),'the title line does not start a block');
});

test('the neighbouring card\'s address is never taken when the own card has none',()=>{
 const row=team([`![](https://${domain}/uploads/kh.jpg)\n\nTeknisk Chef\n\n#### Karla Holm\n\n[+45 12 34 56 78](tel:+45 12 34 56 78)`,above('Jonas Berg','Ingeniør','jb')]);
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),row).publicEmail||'','');
 assert.equal(attach(buyer('Jonas Berg','Ingeniør'),row).publicEmail,'jb@'+domain);
});

test('a card address may be the first initial with the first two letters of the last name; search guesses do not grow',()=>{
 // Seen live on 30 Nov 2026: one company wrote 20 of its 36 staff addresses this way ("mth" for a Michael Thomasen).
 const row=team([above('Karla Holm','Teknisk Chef','kho'),above('Jonas Berg','Ingeniør','jbe','+ 45 23 45 67 89'),above('Mette Søndergaard Lund','Økonomichef','mlu','+45 34 56 78 90')]);
 for(const [name,title,local] of [['Karla Holm','Teknisk Chef','kho'],['Jonas Berg','Ingeniør','jbe'],['Mette Søndergaard Lund','Økonomichef','mlu']]){
  const person=attach(buyer(name,title),row);
  assert.equal(person.publicEmail,local+'@'+domain,name);assert.equal(accepted(person),local+'@'+domain,name+': accepted after a reload');
 }
 const below=page([card('Karla Holm','Teknisk Chef','kho'),card('Jonas Berg','Ingeniør','jb','23 45 67 89')].join('\n'));
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),below).publicEmail,'kho@'+domain,'the same form on a card with the title under the name');
 for(const local of ['hol','kh1','kol','xkh'])assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),team([above('Karla Holm','Teknisk Chef',local)])).publicEmail||'','',local+' is not a form of the name');
 assert.ok(!JSON.stringify(D.buyerResearchQueryPlan({company,domain},buyer('Karla Holm','Teknisk Chef'))).includes('kho@'),'not a search guess');
});

// The same page through the platform's free reader (direct read, 30 Nov 2026, live): no portrait line, no blank lines, the phone
// label starts on a new line, and Cloudflare's address protection leaves the address twice in a link label that spans two
// lines, followed by the text "[email protected]" and a /cdn-cgi/l/email-protection target instead of mailto.
const direct=(name,title,local,phone='+45 12 34 56 78')=>`${title}\n#### ${name}\n[\n${phone}](tel:${phone})\n${local?`[${local}@${domain}\n${local}@${domain} [email protected] ](https://${domain}/cdn-cgi/l/email-protection#650e081725161100170e004b010e)`:''}`;
const directTeam=cards=>page(['## Team','#### Administration',...cards].join('\n'));

test('the free reader\'s shape of a title-above card gives the same address',()=>{
 const row=directTeam([direct('Karla Holm','Teknisk Chef','kh'),direct('Jonas Berg','Ingeniør','jbe','+45 23 45 67 89'),direct('Mette Lund','Økonomichef','ml','+45 34 56 78 90')]);
 for(const [name,title,local] of [['Karla Holm','Teknisk Chef','kh'],['Jonas Berg','Ingeniør','jbe'],['Mette Lund','Økonomichef','ml']]){
  const person=attach(buyer(name,title),row);
  assert.equal(person.publicEmail,local+'@'+domain,name);assert.equal(accepted(person),local+'@'+domain,name+': accepted after a reload');
 }
 const plain=directTeam([direct('Karla Holm','Teknisk Chef','kh').replace('[email protected]','[email protected]')]);
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),plain).publicEmail,'kh@'+domain,'the placeholder with an ordinary space');
 const own=directTeam([direct('Karla Holm','Teknisk Chef',''),direct('Jonas Berg','Ingeniør','jb')]);
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),own).publicEmail||'','','a card without an address never takes the next card\'s');
 assert.equal(attach(buyer('Jonas Berg','Ingeniør'),own).publicEmail,'jb@'+domain);
 assert.equal(attach(buyer('Karla Holm','Økonomichef'),row).publicEmail,'kh@'+domain,'another saved title than the one above the name (accepted since 1 Dec 2026)');
});

// Read live on 30 Nov 2026 (a fresh full run, 13 people with addresses on the company's own page, none attached): every card
// starts with the portrait on a line of its own, and the picture's alternative text is the person's name. That is the first
// place the name occurs, it is not a heading, and the card under it was never looked at.
const portrait=(name,title,local,phone='Direkte +45 12 34 56 78')=>`![${name}](https://${domain}/uploads/${name.replace(/ /g,'-')}-crop.jpg)\n\n#### ${name}\n\n${title}\n\n${phone}\n\n[${local}@${domain}](mailto:${local}@${domain})`;

test('a portrait whose alternative text is the person\'s name above the name heading does not hide the card',()=>{
 const row=page(['## kontakt',portrait('Karla Holm','TEKNISK CHEF','kh'),portrait('Jonas Berg','INGENIØR','jb','Mobil +45 23 45 67 89'),portrait('Mette Lund','ØKONOMICHEF','mlu','Direkte +45 34 56 78 90')].join('\n\n'));
 for(const [name,title,local] of [['Karla Holm','TEKNISK CHEF','kh'],['Jonas Berg','INGENIØR','jb'],['Mette Lund','ØKONOMICHEF','mlu']]){
  const person=attach(buyer(name,title),row);
  assert.equal(person.publicEmail,local+'@'+domain,name);assert.equal(accepted(person),local+'@'+domain,name+': accepted after a reload');
 }
 assert.equal(attach(buyer('Karla Holm','Indkøbschef'),row).publicEmail,'kh@'+domain,'another saved title than the card\'s (accepted since 1 Dec 2026)');
 const picturesOnly=page(`![Karla Holm](https://${domain}/uploads/karla.jpg)\n\nVores tekniske chef kan kontaktes på [kh@${domain}](mailto:kh@${domain}).`);
 assert.equal(attach(buyer('Karla Holm','TEKNISK CHEF'),picturesOnly).publicEmail||'','','a picture with the name and prose is not a card');
});

test('a second role line directly under the title belongs to the card; a name or a sentence there still ends it',()=>{
 // Seen live on 30 Nov 2026: "#### <name> / DIREKTØR / EJER OG STIFTER / Mobil … / <initials>@…".
 const two=(second,local='kh')=>page(`#### Karla Holm\n\nDIREKTØR\n\n${second}\n\nMobil +45 12 34 56 78\n\n[${local}@${domain}](mailto:${local}@${domain})\n\n#### Jonas Berg\n\nINGENIØR\n\n[jb@${domain}](mailto:jb@${domain})`);
 for(const second of ['EJER OG STIFTER','Ejer og stifter','Salg og indkøb','Head of Production'])assert.equal(attach(buyer('Karla Holm','DIREKTØR'),two(second)).publicEmail,'kh@'+domain,second);
 assert.equal(accepted(attach(buyer('Karla Holm','DIREKTØR'),two('EJER OG STIFTER'))),'kh@'+domain,'accepted after a reload');
 for(const second of ['Kim Hansen','Karla har været hos os siden 2019 og kender alle vores kunder.','Skriv til Kim på nedenstående adresse','Se også vores salgsafdeling på www.eksempel.dk'])assert.equal(attach(buyer('Karla Holm','DIREKTØR'),two(second)).publicEmail||'','',second);
 const three=page(`#### Karla Holm\n\nDIREKTØR\n\nEJER\n\nSTIFTER\n\nBESTYRELSESFORMAND\n\n[kh@${domain}](mailto:kh@${domain})`);
 assert.equal(attach(buyer('Karla Holm','DIREKTØR'),three).publicEmail||'','','more than two further role lines is not a card we know');
});

// Measured on 1 Dec 2026 over six companies' own contact pages as live jobs read them: 9 of 28 saved buyers who stand on
// such a page with an address got it, and for about twelve of the other nineteen the only reason was that the saved title
// differs from the card's — the page is in English and the title was saved in Danish, or it came from another source.
// The title line anchors the card's shape; who the card belongs to is proven by the full name being the only such card on the
// company's own page and by the address being a form of that name.
const dane=(name,title,local)=>`![${name}](https://${domain}/uploads/${local}-300x300.png)\n\n${name}\n\n${title}\n\n[${local}@${domain}](mailto:${local}@${domain})`;

test('the card\'s title may differ from the saved title when the name is the page\'s only such card and the address is a form of the name',()=>{
 const row=page(['## Management',dane('Karla Holm','Chief Technical Officer','kh'),dane('Jonas Berg','Strategic Purchaser','jbe'),dane('Mette Lund','Project Manager / Supply Chain & Engineering','ml')].join('\n\n'));
 for(const [name,saved,local] of [['Karla Holm','Teknisk Chef','kh'],['Jonas Berg','Strategisk Indkøber','jbe'],['Mette Lund','Projektleder','ml']]){
  const person=attach(buyer(name,saved),row);
  assert.equal(person.publicEmail,local+'@'+domain,name);
  assert.equal(accepted(person),local+'@'+domain,name+': accepted from the saved evidence alone, after a save and reload');
 }
 const heading=page(`### Karla Holm\nChief Technical Officer\nTlf. 12 34 56 78\n${link('kh')}\n### Jonas Berg\nIngeniør\n${link('jb')}`);
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),heading).publicEmail,'kh@'+domain,'the same under a heading name');
 const above=page(`![](https://${domain}/u/kh.jpg)\n\nChief Technical Officer\n\n#### Karla Holm\n\n[+45 12 34 56 78](tel:+45 12 34 56 78)\n\n${link('kh')}`);
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),above).publicEmail,'kh@'+domain,'and with the title above the name');
});

test('a differing title still needs one card for the name, a role label as the title line and an address of the name',()=>{
 const none=(person,markdown,why)=>assert.equal(attach(person,page(markdown)).publicEmail||'','',why);
 const karla=buyer('Karla Holm','Teknisk Chef');
 none(karla,[dane('Karla Holm','Chief Technical Officer','kh'),dane('Karla Holm','Receptionist','kho')].join('\n\n'),'two cards carry the name');
 none(karla,dane('Karla Holm','Chief Technical Officer','jb'),'the address is no form of the name');
 none(karla,dane('Karla Holm','Kim Hansen','kh'),'a name where the title should be');
 none(karla,dane('Karla Holm','Karla har arbejdet hos os siden 2019 og kender alle kunder.','kh'),'a sentence where the title should be');
 none(karla,dane('Karla Holm','Tlf. 12 34 56 78','kh'),'a contact line where the title should be');
 none(karla,dane('Karla Holm','Vores afdeling ledes af en erfaren chef','kh'),'a clause without a full stop where the title should be');
 none(karla,`Vores tekniske chef Karla Holm\n\nChief Technical Officer\n\n${link('kh')}`,'the name inside a sentence is not a card');
 none(buyer('Karla Holm',''),dane('Karla Holm','Chief Technical Officer','kh'),'a saved person without any title');
});

test('the person\'s own portrait above a plain name starts the card; another person\'s portrait does not',()=>{
 const own=page(`## Management\n\n![Karla Holm](https://${domain}/u/kh.png)\n\nKarla Holm\n\nTeknisk Chef\n\n${link('kh')}`);
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),own).publicEmail,'kh@'+domain);
 const other=page(`Vi glæder os til at høre fra dig.\n\n![Kim Hansen](https://${domain}/u/kim.png)\n\nKarla Holm\n\nTeknisk Chef\n\n${link('kh')}`);
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),other).publicEmail||'','','a plain name under somebody else\'s picture');
});

// Measured on 1 Dec 2026 with the benchmark of six companies' own pages as live jobs read them (28 buyers with an address
// under their name): after the differing title, these four shapes were what still hid a card.
test('one person printed under several departments is one card when every copy leads to the same address',()=>{
 const twice=page(['#### Administration',dane('Karla Holm','Chief Technical Officer','kh'),dane('Jonas Berg','Ingeniør','jb'),'#### Production',dane('Karla Holm','Chief Technical Officer','kh')].join('\n\n'));
 const person=attach(buyer('Karla Holm','Teknisk Chef'),twice);
 assert.equal(person.publicEmail,'kh@'+domain);assert.equal(accepted(person),'kh@'+domain);
 const namesakes=page([dane('Karla Holm','Chief Technical Officer','kh'),dane('Karla Holm','Receptionist','kho')].join('\n\n'));
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),namesakes).publicEmail||'','','two people of one name');
 const oneWithout=page([dane('Karla Holm','Chief Technical Officer','kh'),'#### Karla Holm\n\nChief Technical Officer\n\nVi glæder os til at høre fra dig.\n\n-\n\n-\n\n-\n\n-\n\n-\n\n-\n\n-\n\n-'].join('\n\n'));
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),oneWithout).publicEmail||'','','a second card of the name without an address');
});

test('a saved title in Title Case is a role when it holds a word of a trade or a function',()=>{
 const row=page(dane('Jonas Berg','Strategic Purchaser','jbe'));
 for(const saved of ['Strategisk Indkøber','Technical Documentation Employee','Strategic Purchaser']){
  const person=attach(buyer('Jonas Berg',saved),row);
  assert.equal(person.publicEmail,'jbe@'+domain,saved);assert.equal(accepted(person),'jbe@'+domain,saved+': after a reload');
 }
 assert.equal(attach(buyer('Jonas Berg','Kim Hansen'),row).publicEmail||'','','a name saved as the title');
});

test('the card under the bold or heading name is read even when a sentence mentions the person first',()=>{
 const news=page(`Karla Holm, Teknisk Chef hos ${company}, udtaler:\n\n_"Vi glæder os til samarbejdet."_\n\n**For yderligere information:**\n\n**Karla Holm**\n\nTeknisk Chef\n\nPhone: +45 12 34 56 78\n\nEmail: [karla@${domain}](mailto:karla@${domain})\n\n![](https://${domain}/u/foto.jpg)`);
 const person=attach(buyer('Karla Holm','Teknisk Chef'),news);
 assert.equal(person.publicEmail,'karla@'+domain);assert.equal(accepted(person),'karla@'+domain);
 const prose=page(`Karla Holm, Teknisk Chef hos ${company}, udtaler:\n\nSkriv til [kh@${domain}](mailto:kh@${domain}).`);
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),prose).publicEmail||'','','a mention in a sentence alone is still no card');
});

test('three letters with the first initial and the last name\'s initial may hold a letter of a name the page does not print',()=>{
 for(const local of ['kbh','khv']){
  const person=attach(buyer('Karla Holm','Teknisk Chef'),page(dane('Karla Holm','Teknisk Chef',local)));
  assert.equal(person.publicEmail,local+'@'+domain,local);assert.equal(accepted(person),local+'@'+domain,local+': after a reload');
 }
 for(const local of ['kbv','bkh','kbhv','kb'])assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),page(dane('Karla Holm','Teknisk Chef',local))).publicEmail||'','',local);
 // "ceo" and other function mailboxes stay refused whoever the card names.
 assert.equal(attach(buyer('Carl Eriksen Olsen','Direktør'),page(dane('Carl Eriksen Olsen','Direktør','ceo'))).publicEmail||'','','a function mailbox');
 assert.ok(!JSON.stringify(D.buyerResearchQueryPlan({company,domain},buyer('Karla Holm','Teknisk Chef'))).includes('kbh@'),'not a search guess');
});

// Read on 1 Dec 2026 with the platform's own reader settings (a company's staff page, 18 people, none attached): under the
// title every card has a heading "CONTACT", mostly with the first name in any letter case, then the address as plain text.
const contactHeading=(name,title,local,heading)=>`### ${name}\n\n${title}\n\n### ${heading}\n\n${local}@${domain}\n\n+45 2886 1953`;

test('a heading "Contact" or "Contact <first name>" between the title and the contact lines belongs to the card',()=>{
 const row=page(['PROJECT MANAGERS',contactHeading('Karla Holm','TEKNISK CHEF','kh','CONTACT KARLA'),contactHeading('Jonas Berg','Ingeniør','jonas','Contact Jonas'),contactHeading('Mette Lund','Purchasing manager','ml','CONTACT')].join('\n\n'));
 for(const [name,title,local] of [['Karla Holm','TEKNISK CHEF','kh'],['Jonas Berg','Ingeniør','jonas'],['Mette Lund','Purchasing manager','ml'],['Mette Lund','Indkøbschef','ml']]){
  const person=attach(buyer(name,title),row);
  assert.equal(person.publicEmail,local+'@'+domain,name+' / '+title);assert.equal(accepted(person),local+'@'+domain,name+': after a reload');
 }
 const none=(markdown,why)=>assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),page(markdown)).publicEmail||'','',why);
 none(contactHeading('Karla Holm','Teknisk Chef','kh','CONTACT JONAS'),'the heading names somebody else');
 none(contactHeading('Karla Holm','Teknisk Chef','kh','Contact our team'),'another heading');
 none(contactHeading('Karla Holm','Teknisk Chef','kh','Jonas Berg'),'the next person\'s heading');
 none(`### Karla Holm\n\nTeknisk Chef\n\n+45 2886 1953\n\n### CONTACT\n\nkh@${domain}`,'a contact heading after the card\'s contact lines starts something else');
 none(`### Karla Holm\n\nTeknisk Chef\n\n### CONTACT KARLA\n\n### CONTACT KARLA\n\nkh@${domain}`,'only one such heading');
});

// Read on 1 Dec 2026 with the platform's reader settings: a contact page prints each card's contact lines as a numbered list.
test('a card whose contact lines are a numbered list gives the address',()=>{
 const numbered=(name,title,local)=>`![${name}](https://${domain}/files/${local}.jpeg)\n\n${name}\n\n${title}\n\n1. [${local}@${domain}](mailto:${local}@${domain})\n2. [+45 63 63 16 01](tel:+4563631601)\n3. [+45 40 26 16 08](tel:+4540261608)`;
 const row=page(['- CVR: 12345678',numbered('Karla Holm','Teknisk Chef','kh'),numbered('Jonas Berg','Produktionschef','jb')].join('\n\n'));
 for(const [name,title,local] of [['Karla Holm','Teknisk Chef','kh'],['Jonas Berg','Produktionschef','jb']]){
  const person=attach(buyer(name,title),row);
  assert.equal(person.publicEmail,local+'@'+domain,name);assert.equal(accepted(person),local+'@'+domain,name+': after a reload');
 }
 const two=page(`### Karla Holm\nTeknisk Chef\n1. [kh@${domain}](mailto:kh@${domain})\n2. [jb@${domain}](mailto:jb@${domain})`);
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),two).publicEmail||'','','two addresses in a numbered card');
 const prose=page(`### Karla Holm\nTeknisk Chef\n1. Skriv til os i dag\n2. [kh@${domain}](mailto:kh@${domain})`);
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),prose).publicEmail||'','','a numbered sentence is still a sentence');
});

// Read on 1 Dec 2026: four cards of one staff page write the link as "mailto:%20address" (an encoded space before the
// address). The label and the target are one address, not two.
test('an encoded space in a mailto target does not make a second address',()=>{
 const spaced=(name,title,local,shown=local)=>`![](https://${domain}/u/${local}.png)\n\n#### ${name}\n\n${title}\n\n[${shown}@${domain}](mailto:%20${shown}@${domain})\n\n[+45 5077 7679](tel:%20+4550777679)`;
 const row=page(['## Project Managers',spaced('Karla Holm','Teknisk Chef','kh'),spaced('Jonas Berg','Ingeniør','jbe','JBE')].join('\n\n'));
 for(const [name,title,local] of [['Karla Holm','Teknisk Chef','kh'],['Jonas Berg','Ingeniør','jbe']]){
  const person=attach(buyer(name,title),row);
  assert.equal(person.publicEmail,local+'@'+domain,name);assert.equal(accepted(person),local+'@'+domain,name+': after a reload');
 }
 const other=page(`#### Karla Holm\n\nTeknisk Chef\n\n[kh@${domain}](mailto:%20jb@${domain})`);
 assert.equal(attach(buyer('Karla Holm','Teknisk Chef'),other).publicEmail||'','','a label and a target that differ are still two addresses');
});

// Four card shapes from the staff pages of 20 companies no run had touched (read on 1 Dec 2026 with the platform's reader
// settings); each hid every card of its page.
test('a phone and an address with their labels on one line are contact lines',()=>{
 const row=page(`#### Karla Holm\n\nEjer & Direktør\n\nTelefon: **[+45 23 39 69 40](tel:+4523396940)** E-mail: **[kh@${domain}](mailto:kh@${domain})**\n\n![](https://${domain}/u/jb.jpg)\n\n#### Jonas Berg\n\nSalgschef\n\nTelefon: [**+45 40 26 11 13**](tel:+4540261113)\n\nE-mail: **[jb@${domain}](mailto:jb@${domain})**`);
 for(const [name,title,local] of [['Karla Holm','Ejer & Direktør','kh'],['Jonas Berg','Salgschef','jb']]){
  const person=attach(buyer(name,title),row);
  assert.equal(person.publicEmail,local+'@'+domain,name);assert.equal(accepted(person),local+'@'+domain,name+': after a reload');
 }
 const two=page(`#### Karla Holm\n\nDirektør\n\nTelefon: [+45 23 39 69 40](tel:+4523396940) E-mail: [kh@${domain}](mailto:kh@${domain}) E-mail: [jb@${domain}](mailto:jb@${domain})`);
 assert.equal(attach(buyer('Karla Holm','Direktør'),two).publicEmail||'','','two addresses on the line');
 const words=page(`#### Karla Holm\n\nDirektør\n\nTelefon: [+45 23 39 69 40](tel:+4523396940) eller skriv til [kh@${domain}](mailto:kh@${domain})`);
 assert.equal(attach(buyer('Karla Holm','Direktør'),words).publicEmail||'','','words between the two are still a sentence');
});

test('a title printed as a heading above a plain name starts the card',()=>{
 const titled=(title,name,local)=>`![](https://${domain}/u/${local}.jpg)\n\n## ${title}\n\n${name}\n\nEmail: [${local}@${domain}](mailto:${local}@${domain})\n\nMobil: [51 57 39 00](tel:51573900)`;
 const row=page([titled('DIREKTØR','Karla H. Holm','khh'),titled('SALGSCHEF','Jonas Berg','jb'),titled('PRODUKT OG UDVIKLINGSCHEF','Mette Lund','ml')].join('\n\n'));
 for(const [name,title,local] of [['Karla H. Holm','Direktør','khh'],['Jonas Berg','Salgschef','jb'],['Mette Lund','Udviklingschef','ml']]){
  const person=attach(buyer(name,title),row);
  assert.equal(person.publicEmail,local+'@'+domain,name);assert.equal(accepted(person),local+'@'+domain,name+': after a reload');
 }
 const prose=page(`## Vi glæder os til at høre fra dig\n\nKarla Holm\n\nEmail: [kh@${domain}](mailto:kh@${domain})`);
 assert.equal(attach(buyer('Karla Holm','Direktør'),prose).publicEmail||'','','a heading that is a clause is no title');
 const neighbour=page(`## DIREKTØR\n\nKarla Holm\n\nMobil: [51 57 39 00](tel:51573900)\n\n## LAGER\n\nKim Hansen\n\nEmail: [kh@${domain}](mailto:kh@${domain})`);
 assert.equal(attach(buyer('Karla Holm','Direktør'),neighbour).publicEmail||'','','the next card\'s address');
});

test('a small picture in front of a phone or an address on its own line belongs to that line',()=>{
 const icon=`![](https://${domain}/u/ikon-300x300.png)`;
 const row=page(`![](https://${domain}/u/karla.png)\n\nKarla Holm\n\nService Coordinator\n\n${icon}[24 90 61 65](tel:+45 24 90 61 65)\n\n${icon}[kh@${domain}](mailto:kh@${domain})\n\n![](https://${domain}/u/jonas.png)\n\nJonas Berg\n\nIngeniør\n\n${icon}[20 33 47 59](tel:+45  20 33 47 59)\n\n${icon}[jonas@${domain}](mailto:jonas@${domain})`);
 for(const [name,title,local] of [['Karla Holm','Service Coordinator','kh'],['Jonas Berg','Ingeniør','jonas']]){
  const person=attach(buyer(name,title),row);
  assert.equal(person.publicEmail,local+'@'+domain,name);assert.equal(accepted(person),local+'@'+domain,name+': after a reload');
 }
 const second=page(`### Karla Holm\n\nIngeniør\n\n![](https://${domain}/u/a.png)\n\n![Kim Hansen](https://${domain}/u/kim.png)[kh@${domain}](mailto:kh@${domain})`);
 assert.equal(attach(buyer('Karla Holm','Ingeniør'),second).publicEmail||'','','a picture that names somebody else still ends the card');
});
