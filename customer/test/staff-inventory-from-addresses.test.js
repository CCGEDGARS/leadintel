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

// The title here is one the staff page reader does not know by itself, so only the address could prove the person. It was
// "Indehaver" until 25 Dec 2026, when the reader learned the Danish owner words (danish-owner-cards.test.js).
test('an address proves nobody when it is no form of the name above it, a shared mailbox, or on another site',()=>{
 const none=(markdown,why)=>assert.deepEqual(people(markdown),[],why);
 none(`### Karla Holm\n\nLagermedarbejder\n\n${mail('xy')}`,'not a form of the name');
 none(`### Karla Holm\n\nLagermedarbejder\n\n${mail('info')}`,'the company mailbox');
 none(`### Karla Holm\n\nLagermedarbejder\n\n[kh@andet-firma.dk](mailto:kh@andet-firma.dk)`,'an address on another domain');
 none(`Vores indehaver Karla Holm kan kontaktes på ${mail('kh')} hver dag.`,'a sentence');
 none(`### Karla Holm\n\nLagermedarbejder\n\nKarla har været hos os siden 2019 og kender alle kunder.\n\n${mail('kh')}`,'a sentence between the title and the address');
 const elsewhere={...row(`### Karla Holm\n\nLagermedarbejder\n\n${mail('kh')}`),url:'https://katalog-eksempel.dk/eksempel-smedie',metadata:{sourceURL:'https://katalog-eksempel.dk/eksempel-smedie'}};
 assert.deepEqual(D.officialCompanyContactInventory([elsewhere],candidate).contacts,[],'a page on another site');
 assert.deepEqual(D.officialCompanyContactInventory([{...row(`### Karla Holm\n\nLagermedarbejder\n\n${mail('kh')}`),evidenceKind:'model_summary'}],candidate).contacts,[],'a model summary');
});

test('the neighbour\'s address makes nobody of the person above it',()=>{
 const page=`### Karla Holm\n\nLagermedarbejder\n\nTlf: [+45 8657 2011](tel:86572011)\n\n### Kim Hansen\n\nLagermedarbejder\n\n${mail('kh')}`;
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

// Read on 1 Dec 2026 (head-to-head, five fresh companies: 47 personal addresses by hand, 17 accepted by one press).
// A staff page of 16 cards printed every name as a link under a linked portrait, with "T:" and "E:" contact lines and a
// "read more" link closing the card: 7 people, no address. The portrait's link is not the name.
test('a name printed as a link under its linked portrait starts a card',()=>{
 const card=(name,title,phone,local)=>`[![${name}](https://eksempel-smedie.dk/u/p.jpg)](https://eksempel-smedie.dk/kontakt)\n\n[${name}](https://eksempel-smedie.dk/kontakt)\n\n${title}\n\nT: ${phone}\n\nE: ${mail(local)}\n\n[Læs mere →](https://eksempel-smedie.dk/medarbejder/${local})`;
 const page=['## Ledelse','Featured',card('Karla Vinding Holm','Adm. direktør / Medejer','[+45 51 84 70 64](tel: +45 51 84 70 64)','kvh'),card('Jonas Berg','Chef for pladebearbejdning','+45 51 33 83 23','jb'),card('Mette Lund','Økonomi','[+45 24 63 68 52](tel:+4524636852)','ml')].join('\n\n');
 assert.deepEqual(people(page),[['Karla Vinding Holm','Adm. direktør / Medejer'],['Jonas Berg','Chef for pladebearbejdning'],['Mette Lund','Økonomi']]);
 for(const [name,local] of [['Karla Vinding Holm','kvh'],['Jonas Berg','jb'],['Mette Lund','ml']]){
  const person=inventory(page).contacts.find(contact=>contact.name===name);
  const attached=D.matchPublicBuyerDetails([{...person}],[row(page)],candidate.domain,candidate.company)[0];
  assert.equal(D.acceptedOfficialBuyerEmail(candidate,JSON.parse(JSON.stringify(attached))),local+'@eksempel-smedie.dk',name);
 }
});

// The same day: a title in Title Case ("Senior Projektleder", "Teknisk Designer") was taken for a second name and the
// card gave nobody; a name with a lower-case particle ("Jon van Dijk") was no name at all.
test('a title in Title Case that is a role, and a name with a lower-case particle, give people from their addresses',()=>{
 const card=(name,title,local)=>`![](https://eksempel-smedie.dk/u/p.jpg)\n\n## ${name}\n\n${title}\n\n[+45 31 76 67 78](tel:+4531766778)\n\n${mail(local)}`;
 const page=['## MONTAGE',card('Karla Holm','Senior Projektleder','karla'),card('Jonas Berg','Teknisk Designer','jonas'),card('Jon van Dijk','Assisterende Værkfører','jon')].join('\n\n');
 assert.deepEqual(people(page),[['Karla Holm','Senior Projektleder'],['Jonas Berg','Teknisk Designer'],['Jon van Dijk','Assisterende Værkfører']]);
});

// Live on 2 Dec 2026 (hedema.dk, job a92e7f43): two of fourteen people with a personal address had the title "Teknisk
// Salg" under a heading with their name. Two capitalised words read like a name, the title ends in no role noun, and the
// search for the name stopped there. A title whose last word is a department ("Salg", "Indkøb", "Production Management") is a title.
test('a title in Title Case that ends in a department gives the person named above it',()=>{
 const card=(name,title,local)=>`![](https://eksempel-smedie.dk/u/p.jpg)\n#### ${name}\n${title}\n${mail(local)}\n[+45 70 00 00 01](tel:+4570000001)`;
 const page=['## Mød teamet',card('Jens Karlsen','Teknisk Salg','jk'),card('Rikke Jakobsen','Teknisk Salg','rj'),card('Søren Holm','Produktionschef','sh'),card('Mette Lund','Strategisk Indkøb','ml'),card('Malik Kaya','Daily Production Management','mk')].join('\n');
 assert.deepEqual(people(page).sort(),[['Jens Karlsen','Teknisk Salg'],['Malik Kaya','Daily Production Management'],['Mette Lund','Strategisk Indkøb'],['Rikke Jakobsen','Teknisk Salg'],['Søren Holm','Produktionschef']]);
});

test('a second name under a name is still no title',()=>{
 assert.deepEqual(people(`### Karla Holm\n\nJonas Salgaard\n\n${mail('kh')}`),[]);

});

// Live on 1 Dec 2026 (job 12cc99b2): the cards above were read, and seven of ten people got "1571341661315-" as their
// phone — digits of the portrait's address, which follows the name in the picture's alternative text. A number is never
// read out of a link's or a picture's address; the card's own number is.
test('a phone is the card\'s number, never digits of a picture or link address',()=>{
 const card=(name,title,phone,local,stamp)=>`[![${name}](https://images.eksempel-cdn.com/content/v1/57513eed8a65e2657d161445/${stamp}-GHCGUV0JRANGBJ9T9ZXP/IMG_20190822_123202.jpg)](https://eksempel-smedie.dk/kontakt)\n\n[${name}](https://eksempel-smedie.dk/kontakt)\n\n${title}\n\nT: ${phone}\n\nE: ${mail(local)}\n\n[Læs mere →](https://eksempel-smedie.dk/medarbejder-gallery/2016/10/22/${local})`;
 const page=['## Ledelse',card('Karla Vinding Holm','Adm. direktør / Medejer','[+45 51 84 70 64](tel: +45 51 84 70 64)','kvh','1571341661315'),card('Jonas Berg','Chef for pladebearbejdning','+45 51 33 83 23','jb','1616876808992'),card('Mette Lund','Økonomi','[+45 24 63 68 52](tel:+4524636852)','ml','1552822424447')].join('\n\n');
 for(const [name,phone] of [['Karla Vinding Holm','+45 51 84 70 64'],['Jonas Berg','+45 51 33 83 23'],['Mette Lund','+45 24 63 68 52']]){
  const person=inventory(page).contacts.find(contact=>contact.name===name);
  assert.equal(person.publicPhone,phone,name+': read by the inventory');
  const attached=D.matchPublicBuyerDetails([{...person}],[row(page)],candidate.domain,candidate.company)[0];
  assert.equal(attached.publicPhone,phone,name+': kept by the matcher');
 }
});
