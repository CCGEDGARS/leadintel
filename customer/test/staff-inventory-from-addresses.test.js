const {test}=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// Measured on 1 Dec 2026 on the staff pages of 20 companies no run had touched, read with the platform's reader settings:
// about 110 personal addresses on the companies' own domains, 50 people found by the inventory. A card became a person only
// when its title held one of the inventory's role words, and only in the layouts it knows; "Indehaver", "Salgstekniker",
// "Bogholder", a title in italics or a name as a first-level heading gave nobody.
// A card is also a person when its address proves it: the nearest name line above an own-domain address, with the line
// beside the name as the title, counts when the strict card reading attaches that very address to that name.
// Names and addresses below are invented.
const candidate={company:'Eksempel Smedie A/S',domain:'eksempel-smedie.dk',website:'https://eksempel-smedie.dk/',market:'Denmark'};
const url=candidate.website+'kontakt/',mail=local=>`[${local}@eksempel-smedie.dk](mailto:${local}@eksempel-smedie.dk)`;
const row=markdown=>({url,markdown,sourceRead:true,metadata:{sourceURL:url},extractedAt:new Date().toISOString()});
const inventory=markdown=>D.officialCompanyContactInventory([row(markdown)],candidate);
const people=markdown=>inventory(markdown).contacts.map(person=>[person.name,person.title]);

test('cards whose titles hold no role word are people when their own address proves them',()=>{
 const page=['## Vores medarbejdere',
  `![Karla Holm](https://eksempel-smedie.dk/u/karla.png)\n\n### Karla Holm\n\nIndehaver\n\nTlf: [+45 8657 2011](tel:86572011)\n\nMail: ${mail('karla')}`,
  `![](https://eksempel-smedie.dk/u/jonas.jpg)\n\n#### Jonas Berg\n\n_Ejer og bogholder_\n\n${mail('jb')}`,
  `# Mette Lund\n\n## Salgstekniker\n\n[+45 92 15 10 42](tel:+45%2092%2015%2010%2042)\n\n${mail('ml')}`,
  `Erik Dahl\n\nLagermedarbejder\n\n[7562 3255](tel:7562 3255)\n\n${mail('eda')}`].join('\n\n');
 assert.deepEqual(people(page),[['Karla Holm','Indehaver'],['Jonas Berg','Ejer og bogholder'],['Mette Lund','Salgstekniker'],['Erik Dahl','Lagermedarbejder']]);
 const erik=inventory(page).contacts.find(person=>person.name==='Erik Dahl');
 assert.deepEqual(erik.companyChannels.map(channel=>[channel.value,channel.type]),[['eda@eksempel-smedie.dk','named_work_listing']]);
 assert.equal(erik.companyContactSource,'official_staff');assert.equal(erik.publicNameUrl,url);
 const attached=D.matchPublicBuyerDetails([{...erik}],[row(page)],candidate.domain,candidate.company)[0];
 assert.equal(D.acceptedOfficialBuyerEmail(candidate,JSON.parse(JSON.stringify(attached))),'eda@eksempel-smedie.dk');
});

test('a person the inventory already reads is kept as read, once',()=>{
 const page=`## Ledelse\n\n#### Karla Holm\n\nProduktionschef\n\n${mail('kh')}\n\n#### Jonas Berg\n\nIndehaver\n\n${mail('jb')}`;
 assert.deepEqual(people(page),[['Karla Holm','Produktionschef'],['Jonas Berg','Indehaver']]);
});

test('an address proves nobody when it is no form of the name above it, a shared mailbox, or on another site',()=>{
 const none=(markdown,why)=>assert.deepEqual(people(markdown),[],why);
 none(`### Karla Holm\n\nIndehaver\n\n${mail('xy')}`,'not a form of the name');
 none(`### Karla Holm\n\nIndehaver\n\n${mail('info')}`,'the company mailbox');
 none(`### Karla Holm\n\nIndehaver\n\n[kh@andet-firma.dk](mailto:kh@andet-firma.dk)`,'an address on another domain');
 none(`Vores indehaver Karla Holm kan kontaktes på ${mail('kh')} hver dag.`,'a sentence');
 none(`### Karla Holm\n\nIndehaver\n\nKarla har været hos os siden 2019 og kender alle kunder.\n\n${mail('kh')}`,'a sentence between the title and the address');
 const elsewhere={...row(`### Karla Holm\n\nIndehaver\n\n${mail('kh')}`),url:'https://katalog-eksempel.dk/eksempel-smedie',metadata:{sourceURL:'https://katalog-eksempel.dk/eksempel-smedie'}};
 assert.deepEqual(D.officialCompanyContactInventory([elsewhere],candidate).contacts,[],'a page on another site');
 assert.deepEqual(D.officialCompanyContactInventory([{...row(`### Karla Holm\n\nIndehaver\n\n${mail('kh')}`),evidenceKind:'model_summary'}],candidate).contacts,[],'a model summary');
});

test('the neighbour\'s address makes nobody of the person above it',()=>{
 const page=`### Karla Holm\n\nIndehaver\n\nTlf: [+45 8657 2011](tel:86572011)\n\n### Kim Hansen\n\nLagermedarbejder\n\n${mail('kh')}`;
 assert.deepEqual(people(page),[['Kim Hansen','Lagermedarbejder']]);
});

// "**Name** Title" on one line, and a title as a heading above a plain name (both read on 1 Dec 2026).
test('a bold name with its title on the same line, and a title heading above a plain name, give people from their addresses',()=>{
 const inline=`## Service og support\n\n![Portræt](https://eksempel-smedie.dk/u/k.webp)\n\n**Karla Holm** Servicetekniker\n\n+45 30 94 77 03\n\n${mail('kh')}\n\n![Portræt](https://eksempel-smedie.dk/u/j.webp)\n\n**Jonas Berg** Lagermedarbejder\n\n+45 30 94 77 04\n\n${mail('jbe')}`;
 assert.deepEqual(people(inline),[['Karla Holm','Servicetekniker'],['Jonas Berg','Lagermedarbejder']]);
 const headed=`![](https://eksempel-smedie.dk/u/k.jpg)\n\n## DIREKTØR\n\nKarla H. Holm\n\nEmail: ${mail('khh')}\n\nMobil: [51 57 39 00](tel:51573900)\n\n![](https://eksempel-smedie.dk/u/j.jpg)\n\n## BOGHOLDER\n\nJonas Berg\n\nEmail: ${mail('jb')}`;
 assert.deepEqual(people(headed),[['Karla H. Holm','DIREKTØR'],['Jonas Berg','BOGHOLDER']]);
 assert.deepEqual(people(`**Karla Holm** har arbejdet hos os siden 2019 og kender alle kunder.\n\n${mail('kh')}`),[],'a sentence after a bold name');
});
