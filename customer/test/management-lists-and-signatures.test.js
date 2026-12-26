const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// 26 Dec 2026: page layouts seen on Danish contractors' sites. Every name, company, address and number here is invented.
const candidate={company:'Elmvang Byg A/S',domain:'elmvang.example',website:'https://elmvang.example/',market:'Denmark',people:[],buyerDiscovery:{}};
const read=(markdown,path='/kontakt/')=>D.discoverCompanyContacts([{url:'https://elmvang.example'+path,markdown,links:[],sourceRead:true,metadata:{sourceURL:'https://elmvang.example'+path,statusCode:200}}],candidate,[]);
const titles=people=>Object.fromEntries(people.map(person=>[person.name,person.title]));
test('a management list of plain title and name lines is read, and the office block below is nobody\'s card',()=>{
 const people=read('## Hovedkontor\n**Elmvang Byg A/S** Testvej 4\n0000 Prøveby\nTelefon +45 55 55 01 00\nE-mail [post@elmvang.example](mailto:post@elmvang.example)\nAdministrerende direktør\nTobias Elmgaard\nVicedirektør\nSigne Rorholt\nØkonomidirektør\nViggo Tranekjær\nHR-direktør\nAsta Lund Brohave\n**Elmvang Holding A/S** Testvej 14\n0000 Prøveby\nTelefon +45 55 55 01 99\nE-mail [holding@elmvang.example](mailto:holding@elmvang.example)\nGroup CEO\nOtto Skov-Elmvang\nGroup COO\nEbbe Fjordside\n\n## Anlæg\n');
 assert.deepEqual(titles(people),{'Tobias Elmgaard':'Administrerende direktør','Signe Rorholt':'Vicedirektør','Viggo Tranekjær':'Økonomidirektør','Asta Lund Brohave':'HR-direktør','Otto Skov-Elmvang':'Group CEO','Ebbe Fjordside':'Group COO'});
 for(const person of people){assert.equal(person.publicEmail||'','',person.name);assert.equal(person.publicPhone||'','',person.name);}
});
test('the short forms of leaders\' titles are management titles',()=>{
 for(const title of ['CEO','Group CEO','Group COO','CFO','Co-CEO','Deputy CEO','CEO, Adm. direktør','COO – Group Manufacturing','VP Sales'])assert.equal(D.managementTitle(title),true,title);
 for(const title of ['Ceonsulent','Svejser','Kontorassistent'])assert.equal(D.managementTitle(title),false,title);
});
test('a customer\'s signature under their words is not the company\'s staff',()=>{
 const people=read('# Elmvang Byg\n\n## Vi bygger haller\n\nHoldet forstår at finde løsninger og siger aldrig nej til en opgave, ligegyldigt om den er lille eller stor.\n**Halfdan Prøvegaard** Group CEO & Founder | Eksempel Bilpleje\nJeg har altid brugt Elmvang Byg og derfor var de valget til vores nye værksted i byen\n**Gorm Testrup** CEO Eksempel Autolakering\nKan kun give mine bedste anbefalinger til holdet bag\n**Esben Fiktiv** CEO Prøveparkens Autolakering\n','/');
 assert.deepEqual(people.map(person=>person.name),[]);
 const staff=read('# Kontakt\n\n**Tobias Elmgaard** Produktionschef\n[+45 55 55 01 01](tel:+4555550101)\n[te@elmvang.example](mailto:te@elmvang.example)\n\nVi har åbent alle hverdage fra klokken syv til klokken seksten hele året.\n**Signe Rorholt** Indkøbschef\n[+45 55 55 01 02](tel:+4555550102)\n');
 assert.deepEqual(staff.map(person=>person.name).sort(),['Signe Rorholt','Tobias Elmgaard']);
});
test('a label is no title and a list of departments is no person',()=>{
 const people=read('### Følg os\n## Medarbejdere\nDirektion\nAdministration\nSalg\nIndkøb\nAdministrerende direktør / indehaver\n### Tobias Elmgaard\nArbejdsområde:\nAdministrerende direktør\n[+45 55 55 01 01](tel:+45 55 55 01 01)\n[te@elmvang.example](mailto:te@elmvang.example)\nSalgsdirektør/indehaver\n### Signe Rorholt\nArbejdsområde:\nSalg, marketing og administration\n[+45 55 55 01 02](tel:+45 55 55 01 02)\n[sr@elmvang.example](mailto:sr@elmvang.example)\nIndkøbschef\n### Viggo Tranekjær\nArbejdsområde:\nIndustribyggeri\n[+45 55 55 01 03](tel:+45 55 55 01 03)\n[vt@elmvang.example](mailto:vt@elmvang.example)\n');
 assert.deepEqual(titles(people),{'Tobias Elmgaard':'Administrerende direktør / indehaver','Signe Rorholt':'Salgsdirektør/indehaver','Viggo Tranekjær':'Indkøbschef'});
});
test('a card proven by its address takes the title above the name when the line below is a label or a contact line',()=>{
 const people=read('# Kontakt\n\nIndkøbschef\n### Viggo Tranekjær\nArbejdsområde:\nIndustribyggeri\n[+45 55 55 01 03](tel:+45 55 55 01 03)\n[vt@elmvang.example](mailto:vt@elmvang.example)\nBogholder\n### Asta Brohave\nArbejdsområde:\nBogføring og økonomi\n[+45 55 55 01 04](tel:+45 55 55 01 04)\n[ab@elmvang.example](mailto:ab@elmvang.example)\n');
 assert.deepEqual(titles(people),{'Viggo Tranekjær':'Indkøbschef','Asta Brohave':'Bogholder'});
 const cards=read('# Kontakt\n\nProjektleder\n**Tobias Elmgaard**\nMobil: [+45 55 55 01 01](tel:+4555550101)\nE-mail: [te@elmvang.example](mailto:te@elmvang.example)\nQA/Tech support\n**Signe Rorholt**\nMobil: [+45 55 55 01 02](tel:+4555550102)\nE-mail: [sr@elmvang.example](mailto:sr@elmvang.example)\nProject Support\n**Viggo Tranekjær**\nMobil: [+45 55 55 01 03](tel:+4555550103)\nE-mail: [vt@elmvang.example](mailto:vt@elmvang.example)\n');
 assert.deepEqual(titles(cards),{'Tobias Elmgaard':'Projektleder','Signe Rorholt':'QA/Tech support','Viggo Tranekjær':'Project Support'});
 for(const person of cards)assert.match(person.publicEmail||'',/@elmvang\.example$/,person.name);
});
test('a customer who signs with another employer after the title is not staff, the company\'s own people are',()=>{
 const people=read('# Elmvang\n\n### Referencer\n## Vi har samarbejdet med internationale koncerner i over 30 år.\n**Halfdan Prøvegaard**\nAftersales Purchasing - Eksempel Process Engineering A/S\nElmvang er en af vore absolut bedste leverandører som til stadighed beviser, at de er troværdige, professionelle og fleksible.\n**Gorm Testrup**\nProcurement Regional Category Manager - Eksempel Industri A/S\nElmvang er klassificeret som Preferred Supplier, vores højeste niveau på leverandører, fordi de er professionelle\n**Esben Fiktiv**\nRegional Category Manager – Eksempel Procurement - Eksempel Industri A/S\nElmvang er en af få leverandører som har kompetencer til bearbejdning af komplekse emner i vanskelige materialer\n## Kontakt\n','/');
 assert.deepEqual(people.map(person=>person.name),[]);
 const own=read('# Ledelse\n\n**Tobias Elmgaard**\nAdm. direktør - Elmvang Byg A/S\nTobias har ledet virksomheden siden starten og har ansvaret for den daglige drift\n**Signe Rorholt**\nIndkøbschef - Elmvang Byg A/S\nSigne står for alle indkøb af stål og materialer til vores projekter\n','/om-os/');
 assert.deepEqual(own.map(person=>person.name).sort(),['Signe Rorholt','Tobias Elmgaard']);
});
const pageAt=(path,markdown)=>({url:'https://elmvang.example'+path,markdown,links:[],sourceRead:true,metadata:{sourceURL:'https://elmvang.example'+path,statusCode:200}});
const danishCards='# Kontakt\n\n#### Tobias Elmgaard\nAnsvarlig\nTilbud og produktion\nTlf.: [+45 55 55 01 00](tel:55550100)\nE-mail: [tobias@elmvang.example](mailto:tobias@elmvang.example)\n#### Signe Rorholt\nAnsvarlig\nProduktion/drift & ordreafvikling\nTlf.:  [+45 55 55 01 00](tel:+4555550100)\nE-mail: [signe@elmvang.example](mailto:signe@elmvang.example)\n';
const englishCopy='# Contact\n\n#### Tobias Elmgaard\nResponsible person\nOffers and production\nPhone: [+45 55 55 01 00 00](tel:55550100)\nE-mail: [tobias@elmvang.example](mailto:tobias@elmvang.example)\n#### Signe Rorholt\nResponsible person\nProduction/operations & order fulfillment\nPhone:  [+45 55 55 01 09](tel:+4555550109)\nE-mail: [signe@elmvang.example](mailto:signe@elmvang.example)\n';
test('a bare word of responsibility takes the area on the next line as the title',()=>{
 const people=D.discoverCompanyContacts([pageAt('/kontakt/',danishCards)],candidate,[]);
 assert.deepEqual(titles(people),{'Tobias Elmgaard':'Tilbud og produktion','Signe Rorholt':'Produktion/drift & ordreafvikling'});
});
test('a translated copy of the contact page does not replace the card read from the site\'s own language',()=>{
 const people=D.discoverCompanyContacts([pageAt('/kontakt/',danishCards),pageAt('/en/contact-us/',englishCopy)],candidate,[]);
 assert.deepEqual(titles(people),{'Tobias Elmgaard':'Tilbud og produktion','Signe Rorholt':'Produktion/drift & ordreafvikling'});
 for(const person of people){assert.equal(person.publicPhone,'+45 55 55 01 00',person.name);assert.equal(person.publicNameUrl,'https://elmvang.example/kontakt/',person.name);}
 const only=D.discoverCompanyContacts([pageAt('/en/contact-us/',englishCopy)],candidate,[]);
 assert.deepEqual(titles(only),{'Tobias Elmgaard':'Offers and production','Signe Rorholt':'Production/operations & order fulfillment'});
});
test('a language folder that is the site\'s own language is the original, whichever page is read first',()=>{
 const german={company:'Beispiel Stahlbau GmbH',domain:'example.de',website:'https://example.de/',market:'Germany',people:[],buyerDiscovery:{}};
 const at=(path,markdown)=>({url:'https://example.de'+path,markdown,links:[],sourceRead:true,metadata:{sourceURL:'https://example.de'+path,statusCode:200}});
 const english=at('/contact/','# Contact\n\n#### Jonas Winterfeld\nManaging Director\nPhone: [+49 30 5550 0100](tel:+493055500100)\nE-mail: [j.winterfeld@example.de](mailto:j.winterfeld@example.de)\n');
 const original=at('/de/kontakt/','# Kontakt\n\n#### Jonas Winterfeld\nGeschäftsführer\nTelefon: [+49 30 5550 0177](tel:+493055500177)\nE-Mail: [j.winterfeld@example.de](mailto:j.winterfeld@example.de)\n');
 for(const pages of [[english,original],[original,english]]){
  const [person]=D.discoverCompanyContacts(pages,german,[]);
  assert.equal(person.title,'Geschäftsführer');assert.equal(person.publicPhone,'+49 30 5550 0177');assert.equal(person.publicNameUrl,'https://example.de/de/kontakt/');
 }
 // On a site whose own language is not known from its address, a German folder is not taken as a copy: the later page stands, as before.
 const unknown={...german,domain:'beispiel-stahlbau.example',website:'https://beispiel-stahlbau.example/'},on=(path,title)=>({url:'https://beispiel-stahlbau.example'+path,markdown:'# Kontakt\n\n#### Jonas Winterfeld\n'+title+'\nTelefon: [+49 30 5550 0177](tel:+493055500177)\nE-Mail: [j.winterfeld@beispiel-stahlbau.example](mailto:j.winterfeld@beispiel-stahlbau.example)\n',links:[],sourceRead:true,metadata:{sourceURL:'https://beispiel-stahlbau.example'+path,statusCode:200}});
 assert.equal(D.discoverCompanyContacts([on('/contact/','Managing Director'),on('/de/kontakt/','Geschäftsführer')],unknown,[])[0].title,'Geschäftsführer');
});
const inventory=(markdown,path='/kontakt/')=>D.officialCompanyContactInventory([pageAt(path,markdown)],candidate).contacts;
test('the last person of a management list keeps the address made of their own name, and an office block still belongs to nobody',()=>{
 const signe=inventory('## Ledelse\nAdministrerende direktør\nTobias Elmgaard\nProduktionschef\nSigne Rorholt\n[+45 55 55 01 22](tel:+4555550122)\n[sr@elmvang.example](mailto:sr@elmvang.example)\n').find(person=>person.name==='Signe Rorholt');
 assert.equal(signe.publicPhone,'+45 55 55 01 22');assert.deepEqual((signe.companyChannels||[]).map(channel=>channel.value),['sr@elmvang.example']);
 const office=inventory('## Ledelse\nAdministrerende direktør\nTobias Elmgaard\nProduktionschef\nSigne Rorholt\nTelefon +45 55 55 01 00\nE-mail [post@elmvang.example](mailto:post@elmvang.example)\n').find(person=>person.name==='Signe Rorholt');
 assert.equal(office.publicPhone||'','');assert.deepEqual(office.companyChannels||[],[]);
});
test('the company\'s own words about an employee above the name are not a customer\'s quotation',()=>{
 const staff=inventory('# Vores team\n\nTobias leder vores produktion og har ansvaret for hele fabrikken i Prøveby.\n\n**Tobias Elmgaard** Produktionschef\n\n','/om-os/team/');
 assert.deepEqual(titles(staff),{'Tobias Elmgaard':'Produktionschef'});
 const customer=inventory('# Referencer\n\nVi har i mange år haft et godt og langvarigt partnerskab med Elmvang.\n\n**Viggo Tranekjær** CEO Nordhavn Logistik A/S\n\n','/');
 assert.deepEqual(titles(customer),{});
 // The Danish word "hans" (his) is not the first name Hans, and a line that ends with another company stays a signature.
 const pronoun=inventory('# Referencer\n\nVi valgte Elmvang efter hans anbefaling og er meget tilfredse med resultatet.\n\n**Hans Jørgen Brohave** CEO Nordhavn Logistik A/S\n\n','/');
 assert.deepEqual(titles(pronoun),{});
});
