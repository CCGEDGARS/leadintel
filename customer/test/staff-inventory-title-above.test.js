const {test}=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// Live rows, 30 Nov 2026: a contact page prints every card as portrait / title / "#### Name" / phone / address — about
// 36 people. Above the team section the page has headings that look like names (its divisions). The layout "title above the
// name" was recognised only from the first such heading, so the inventory found one "person" on the page, a division with
// the first card's title. Names and addresses below are invented.
const candidate={company:'Eksempel Maskinfabrik A/S',domain:'eksempel-maskin.dk',website:'https://eksempel-maskin.dk/',market:'Denmark'};
const url=candidate.website+'kontakt/';
const row=markdown=>({url,markdown,sourceRead:true,metadata:{sourceURL:url},extractedAt:new Date().toISOString()});
const above=(name,title,local)=>`![](https://eksempel-maskin.dk/uploads/${local}-468x500.jpg)\n\n${title}\n\n#### ${name}\n\n[+45 20 33 80 62](tel:+45 20 33 80 62)\n\n[${local}@eksempel-maskin.dk](mailto:${local}@eksempel-maskin.dk)`;
const direct=(name,title,local)=>`${title}\n#### ${name}\n[\n+45 20 33 80 62](tel:+45 20 33 80 62)\n[${local}@eksempel-maskin.dk\n${local}@eksempel-maskin.dk [email protected] ](https://eksempel-maskin.dk/cdn-cgi/l/email-protection#650e081725161100170e004b010e)`;
const people=[['Karla Holm','Adm. Direktør / CEO','kh'],['Jonas Berg','Produktionschef','jb'],['Mette Lund','Indkøbschef','ml'],['Erik Dahl','Projektleder','ed']];
const head='# Kontakt\n\n##### **Spåntagende Bearbejdning**\n\n+45 98 38 18 44\n\ninfo@eksempel-maskin.dk\n\n#### Eksempel Reparation\n\n+45 98 38 18 45\n\n## Team **Eksempel**\n\n- Administrationen\n- Produktion';
const names=markdown=>D.officialCompanyContactInventory([row(markdown)],candidate).contacts.map(person=>[person.name,person.title]);

test('cards with the title above the name are read although a division heading stands before the first card',()=>{
 assert.deepEqual(names(head+'\n\n'+people.map(p=>above(...p)).join('\n\n')),people.map(([name,title])=>[name,title]));
});

test('the same page through the free reader gives the same people',()=>{
 assert.deepEqual(names(head.replace(/\n\n/g,'\n')+'\n'+people.map(p=>direct(...p)).join('\n')),people.map(([name,title])=>[name,title]));
});

test('cards with the title under the name keep their own title, with or without contact lines',()=>{
 const below=people.map(([name,title,local])=>`#### ${name}\n\n${title}\n\n[+45 20 33 80 62](tel:+45 20 33 80 62)\n\n[${local}@eksempel-maskin.dk](mailto:${local}@eksempel-maskin.dk)`).join('\n\n');
 assert.deepEqual(names(head+'\n\n'+below),people.map(([name,title])=>[name,title]));
 const compact=people.map(([name,title])=>`#### ${name}\n${title}`).join('\n');
 assert.deepEqual(names('# Ledelse\n'+compact),people.map(([name,title])=>[name,title]));
});

// Read on 1 Dec 2026: a management section lists "Henrik R Jensen · COO" and "Tinna W Knudsen · CFO" style names. A middle
// initial without a full stop made the heading no name, and both were missing from the people of that page.
test('a one-letter middle initial is part of a name; a one-letter first or last name is not',()=>{
 const card=(name,title,local)=>`#### ${name}\n\n${title}\n\n[${local}@eksempel-maskin.dk](mailto:${local}@eksempel-maskin.dk)\n\n[+45 6011 1354](tel:60111354)`;
 const page='## Management\n\n'+[card('Karla Holm','CEO','kh'),card('Jonas R Berg','COO','jrb'),card('Mette W. Lund','CFO','mwl'),card('Erik D','CTO','ed'),card('K Dahl','Head of Sales','kd')].join('\n\n');
 assert.deepEqual(names(page),[['Karla Holm','CEO'],['Jonas R Berg','COO'],['Mette W. Lund','CFO']]);
 const person=D.matchPublicBuyerDetails([{...D.officialCompanyContactInventory([row(page)],candidate).contacts[1]}],[row(page)],candidate.domain,candidate.company)[0];
 assert.equal(person.publicEmail,'jrb@eksempel-maskin.dk');
});
