const {test}=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// Measured 24 Dec 2026 on the 32 best-scoring Danish companies of the market map (own site only, six pages each): people
// were read at 22 companies and a purchasing or production person was kept at 9. Four card layouts gave no people at
// all, and two ranking faults dropped the only purchaser or production head a company prints. Each layout below is the
// page's own shape; every name, address and number is invented.
const candidate={company:'Eksempel Entreprise A/S',domain:'eksempel-entreprise.dk',website:'https://eksempel-entreprise.dk/',market:'Denmark'};
const url=candidate.website+'kontakt/';
const row=(markdown,at=url)=>({url:at,markdown,sourceRead:true,metadata:{sourceURL:at},extractedAt:new Date().toISOString()});
const names=(markdown,at)=>D.officialCompanyContactInventory([row(markdown,at)],candidate).contacts.map(person=>[person.name,person.title]);
const found=(markdown,at)=>D.discoverCompanyContacts([row(markdown,at)],candidate,[]);

const departments='# Kontakt\n\n**Indkøb**\n\nEksempelvej 4\n\n6500 Vojens\n\nTelefon+45 73 00 00 50\n\nE-mail [post@eksempel-entreprise.dk](mailto:post@eksempel-entreprise.dk)\n\nStrategisk indkøber\n\nMette Lund, [mel@eksempel-entreprise.dk](mailto:mel@eksempel-entreprise.dk)\n\n+45 30 00 09 78\n\n\n**Produktion**\n\nEksempelvej 4\n\n6500 Vojens\n\nTelefon+45 73 00 00 50\n\nE-mail [post@eksempel-entreprise.dk](mailto:post@eksempel-entreprise.dk)\n\nProduktionschef\n\nJonas Berg, [job@eksempel-entreprise.dk](mailto:job@eksempel-entreprise.dk)\n\n+45 30 00 09 79\n\n\n**Økonomi**\n\nEksempelvej 4\n\nE-mail [post@eksempel-entreprise.dk](mailto:post@eksempel-entreprise.dk)\n\nØkonomidirektør\n\nErik Dahl\n\n+45 30 00 09 80\n';

test('a title on the line above a plain name is read when the person\'s own number or address stands below',()=>{
 assert.deepEqual(names(departments),[['Mette Lund','Strategisk indkøber'],['Jonas Berg','Produktionschef'],['Erik Dahl','Økonomidirektør']]);
});

test('such a card keeps its own address and number, never the department mailbox of the next section',()=>{
 const people=found(departments),mette=people.find(person=>person.name==='Mette Lund'),erik=people.find(person=>person.name==='Erik Dahl');
 assert.equal(mette.publicEmail,'mel@eksempel-entreprise.dk');
 assert.match(mette.publicEmailEvidence.quote,/^Mette Lund Strategisk indkøber /);
 assert.equal(erik.publicEmail||'','');
});

test('a plain name with a line above it is no person without a contact line of its own',()=>{
 assert.deepEqual(names('# Kontakt\n\nHvad siger kunderne\n\nKarla Holm\n\nVi fik en flot hal til tiden og til den aftalte pris\n\nGod service\n\nJonas Berg\n\nAlt forløb efter planen\n'),[]);
 assert.deepEqual(names('# Kontakt\n\nEksempelvej 4\n\nKarla Holm\n\n+45 30 00 09 78\n'),[]);
});

test('a card inside one table cell with line breaks is read',()=>{
 const page='# Kontakt\n\n|     |     |\n| --- | --- |\n|  | ## Kontakt os<br>**Karla Holm**<br>Salgsdirektør<br>[kah@eksempel-entreprise.dk](mailto:kah@eksempel-entreprise.dk) [+45 22 00 52 02](tel:+45 22 00 52 02)<br>[Hent vCard](https://eksempel-entreprise.dk/vcard/kah) |\n\n|     |     |\n| --- | --- |\n|  | **Jonas Berg**<br>Indkøbschef<br>[job@eksempel-entreprise.dk](mailto:job@eksempel-entreprise.dk) [+45 22 00 52 03](tel:+45 22 00 52 03) |\n';
 assert.deepEqual(names(page),[['Karla Holm','Salgsdirektør'],['Jonas Berg','Indkøbschef']]);
});

test('department links between a name and its title are skipped; the title is the role line',()=>{
 const card=(name,departments,title,local)=>`## ${name}\n\n${departments.map(d=>`[${d}](https://eksempel-entreprise.dk/afdeling/${d.toLowerCase()}/)`).join(', ')}\n\n${title}\n\n+45 30 00 09 78\n\n[${local}@eksempel-entreprise.dk](mailto:${local}@eksempel-entreprise.dk)`;
 const page='# Kontakt\n\n'+[card('Karla Holm',['Direktion','Jylland'],'Adm. direktør','kah'),card('Jonas Berg',['Produktion','Jylland'],'Produktionschef','job'),card('Mette Lund',['Administration'],'Indkøber','mel')].join('\n\n');
 assert.deepEqual(names(page),[['Karla Holm','Adm. direktør'],['Jonas Berg','Produktionschef'],['Mette Lund','Indkøber']]);
});

test('a linked bold name with its title and numbers that link to the contact file is read',()=>{
 const card=(name,title,slug)=>`[![](https://eksempel-entreprise.dk/img/${slug}.jpg)](https://eksempel-entreprise.dk/kontakt/medarbejder/${slug})\n\n[**${name}**](https://eksempel-entreprise.dk/kontakt/medarbejder/${slug}?PID=1 "${name}")\n\n${title}\n\n[D 96 00 21 59](https://eksempel-entreprise.dk/Download.aspx?File=%2fvCards%2f${slug}.vcf)\n\n[M 20 00 46 11](https://eksempel-entreprise.dk/Download.aspx?File=%2fvCards%2f${slug}.vcf)`;
 const page='# Kontakt\n\n'+[card('Karla Holm','Direktør','karla-holm'),card('Jonas Berg','Projektchef Teknik','jonas-berg'),card('Mette Lund','Indkøbschef','mette-lund')].join('\n\n');
 assert.deepEqual(names(page),[['Karla Holm','Direktør'],['Jonas Berg','Projektchef Teknik'],['Mette Lund','Indkøbschef']]);
});

// Ranking. The reader found the company's only purchaser and its production director, and both fell out of the ten.
const profile={decisionMakers:'Managing Director, Purchasing Manager, Production Manager, Project Manager, Technical Manager'};
const person=(name,title,index)=>({id:'p'+index,name,publicName:name,title,organization:candidate.company,publicNameUrl:url,identitySource:'public',identityStatus:'confirmed',nameVerification:'confirmed',companyContactSource:'official_staff'});
const FIRST=['Anders','Bent','Carl','Dan','Egon','Finn','Gert','Hans','Ib','Jan','Kaj','Leif','Mads','Niels','Ole','Poul','Rune','Svend','Tage','Ulf','Viggo','Aksel','Birger','Claus','Ejnar','Frode','Gorm','Helge','Ivar','Jesper','Knud','Lars','Mogens','Otto','Preben'];
const many=(title,count,from)=>Array.from({length:count},(_,i)=>person(FIRST[(from+i)%FIRST.length]+' Eksempelsen'+(from+i),title,from+i));

test('the only purchaser of a large staff page stays in the pool and in the ten',()=>{
 const staff=[person('Karla Holm','Adm. direktør',0),...many('Tilbudschef',2,1),...many('Afdelingschef',14,3),...many('Projektchef',14,17),...many('Projektleder',6,31),person('Mette Lund','Strategisk indkøber',90)];
 const pool=D.mergeBuyerPool([],staff,profile);
 assert.ok(pool.some(item=>item.name==='Mette Lund'),'purchaser is in the pool');
 const kept=D.retainBuyerIdentities(pool,profile,candidate);
 assert.ok(kept.some(item=>item.name==='Mette Lund'),'purchaser is in the ten');
});

test('a production director has a buyer role and takes the operational place before other managers',()=>{
 const staff=[person('Karla Holm','Administrerende direktør',0),person('Tina Dahl','HR-chef',1),...many('Afdelingschef',6,2),...many('Projektchef',5,8),person('Jonas Berg','Produktionsdirektør for Nedrivning',40)];
 const kept=D.retainBuyerIdentities(D.mergeBuyerPool([],staff,profile),profile,candidate);
 assert.ok(kept.some(item=>item.name==='Jonas Berg'),'production director is in the ten');
});

// An invented person. On a management page the lines "YouTube Disclaimer / For at afspille denne video skal du acceptere
// cookies fra" were kept as a person named "YouTube Disclaimer" (24 Dec 2026): any line under a name-shaped line counted
// as a title. A sentence is no title; a bare department under a real name still is.
test('a sentence under a name-shaped line is no person; a short department line under a name still is',()=>{
 const at=candidate.website+'om-os/management';
 const notice='Video Oplysning\n\nFor at afspille denne video skal du acceptere cookies fra\namerikanske udbydere.\n';
 assert.deepEqual(found(notice,at).map(person=>person.name),[]);
 assert.deepEqual(found('Karla Holm\n\nKvalitetssikring\n',at).map(person=>[person.name,person.title]),[['Karla Holm','Kvalitetssikring']]);
 assert.deepEqual(found('Karla Holm\n\nAnsvarlig for kvalitet og miljø i hele koncernen\n',at).map(person=>[person.name,person.title]),[['Karla Holm','Ansvarlig for kvalitet og miljø i hele koncernen']]);
});
