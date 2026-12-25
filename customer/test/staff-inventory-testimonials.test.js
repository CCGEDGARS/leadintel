const {test}=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// Read on 1 Dec 2026 (head-to-head): a company's contact page carried three customer testimonials, each signed with a bold
// name, a title and the customer's company. One press of "Find buyers" saved the three signers as the company's own buyers
// (a customer's maintenance manager among them). A signature under a quotation, with no phone or address of its own, is
// not a member of staff. Every name below is invented.
const candidate={company:'Eksempel Smedie A/S',domain:'eksempel-smedie.dk',website:'https://eksempel-smedie.dk/',market:'Denmark'};
const url=candidate.website+'kontakt/',mail=local=>`[${local}@eksempel-smedie.dk](mailto:${local}@eksempel-smedie.dk)`;
const row=markdown=>({url,markdown,sourceRead:true,metadata:{sourceURL:url},extractedAt:new Date().toISOString()});
const people=markdown=>D.officialCompanyContactInventory([row(markdown)],candidate).contacts.map(person=>[person.name,person.title]);
const staff=`## Medarbejdere\n\n### Karla Holm\n\n**Direktør**\n\n**E-mail:** ${mail('kh')}\n\n**Mobil:** [30 66 57 01](tel:+4530665701)`;

test('the signers of customer testimonials on a contact page are not the company\'s staff',()=>{
 const quotes=[
  `- _"Vi har igennem flere år arbejdet sammen med Eksempel Smedie i forskellige henseender._\n\n\n\n_Uanset opgaven, er den altid udført af kompetente fagfolk. Derfor benytter vi fortsat Eksempel Smedie til mange af vores opgaver.”_\n\n\n\n**Jonas Berg**\n\n\nMaintenance Manager\n\n\n\nAndet Firma A/S`,
  `- ”Jeg oplever altid en stor velvillighed når der er behov for akut hjælp._\n\n\n\n_Godt med en hurtig tilbagemelding med et overslag på priser så vi kan komme videre med vores kunde.”_\n\n\n\n**Mette Lund** Salgschef\n\n\n\nTredje Beton`,
  `- _"Vi oplever altid dygtige og kompetente medarbejdere, som afleverer opgaverne i høj kvalitet.”_\n\n\n\n**Erik Dahl Poulsen**\n\n\nTechnical Manager\n\n\n\nFjerde Fabrik A/S`].join('\n\n');
 assert.deepEqual(people(quotes+'\n\n'+staff),[['Karla Holm','Direktør']]);
});

test('a member of staff with a phone or an address in the card stays, also under a quotation',()=>{
 const page=`_"Vi sætter en ære i at levere til tiden.”_\n\n**Jonas Berg**\n\nProduktionschef\n\nMobil: [30 29 85 87](tel:+4530298587)\n\nE-mail: ${mail('jb')}\n\n`+staff;
 assert.deepEqual(people(page),[['Jonas Berg','Produktionschef'],['Karla Holm','Direktør']]);
});

// Read on 25 Dec 2026 (saved staff pages of 80 Danish companies): a contact page printed the quotes apart from the names,
// so only the heading above them says who these people are. One company's own address was read as the title of its name.
test('names under a heading of customers\' words are not staff in any reader; a card with its own phone is',()=>{
 const own='## Ledelsen\n\n#### Jens Hallager\n\nCEO\n\n#### Ole Hallager\n\nMurerformand\n\n',signed='### Mario Lund-Nielsen\n\nSales Director I Gadens Forening\n\n### Gerda Lundsen\n\nBranch Manager I Nordlys Logistics\n\n';
 const read=markdown=>D.discoverCompanyContacts([row(markdown)],{...candidate,people:[]},[]).map(person=>person.name).sort();
 for(const heading of ['# Hvad siger voreskunderomos?','## Det siger vores kunder','## Kundeudtalelser','## Was unsere Kunden sagen','## Das sagen unsere Kunden','## Testimonials','## Vad säger våra kunder?'])assert.deepEqual(read(own+heading+'\n\n'+signed),['Jens Hallager','Ole Hallager'],heading);
 assert.deepEqual(read(own+'## Kundeudtalelser\n\n'+signed+`### Karla Holm\n\nIndkøbschef\n\n**Mobil:** [30 66 57 01](tel:+4530665701)\n`),['Jens Hallager','Karla Holm','Ole Hallager']);
 assert.deepEqual(read('## Vores kunder\n\n'+own),['Jens Hallager','Ole Hallager'],'a heading about customers alone says nothing');
 assert.deepEqual(read(own+'### Hallager Steel\n\nVærkstedsvej 17, 4600 Køge\n'),['Jens Hallager','Ole Hallager']);
});
