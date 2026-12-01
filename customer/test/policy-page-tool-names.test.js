const {test}=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// Live, 1 Dec 2026 (job ad488031): a privacy policy lists the services a site uses under headings of their own. The heading
// "Google Tag Manager" was split into a person "Google Tag" with the title "Manager" and saved as a buyer.
const candidate={company:'Eksempel Hydraulik A/S',domain:'eksempel-hydraulik.dk',website:'https://eksempel-hydraulik.dk/',market:'Denmark'};
const row=(path,markdown)=>({url:candidate.website+path,markdown,sourceRead:true,metadata:{sourceURL:candidate.website+path},extractedAt:new Date().toISOString()});
const policy='# Privacy Policy of Eksempel Hydraulik\n## Types of Data collected\n### Tag management\n### Google Tag Manager\nPersonal Data: Trackers; Usage Data\n### Analytics\n### Example Insights Director\nPersonal Data: Usage Data\n## Contact information\n### Owner and Data Controller\nEKSEMPEL HYDRAULIK A/S\nTlf.: +45 98 93 69 44\n**Owner contact email:** info@eksempel-hydraulik.dk';
const names=rows=>D.officialCompanyContactInventory(rows,candidate).contacts.map(person=>person.name);

test('service names in a privacy or cookie policy are not people',()=>{
 for(const path of ['privacy-policy/','da/privatlivspolitik/','cookies/','hytek/gdpr-for-kunder/'])assert.deepEqual(names([row(path,policy)]),[],path);
});

test('a named person with a role line of their own on a policy page stays a person, and other pages split headings as before',()=>{
 const dpo='# Privacy policy\n### Karla Holm\nData Protection Officer\n[karla.holm@eksempel-hydraulik.dk](mailto:karla.holm@eksempel-hydraulik.dk)';
 assert.deepEqual(names([row('privacy-policy/',dpo)]),['Karla Holm']);
 assert.deepEqual(names([row('management/','# Management\n### Karla Holm Managing Director\n[+45 12 34 56 78](tel:+4512345678)')]),['Karla Holm']);
});

// Read on 1 Dec 2026 with the platform's reader settings: a contact page of 94,000 characters, 59,000 of them inline
// "data:" pictures (icons in the menu and a map). The staff section starts at character 83,000, behind the 60,000 the
// inventory reads, so the page gave no people at all.
test('inline pictures do not push a staff section out of the part of the page that is read',()=>{
 const icon='[![](data:image/svg+xml,'+'%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%20150%2054%27%3E%3C/svg%3E'.repeat(12)+')]('+candidate.website+')';
 const staff='## Management\n\n![](https://eksempel-hydraulik.dk/uploads/karla.png)\n\n#### Karla Holm\n\nCEO\n\n[kh@eksempel-hydraulik.dk](mailto:kh@eksempel-hydraulik.dk)\n\n[+45 4244 0444](tel:42440444)';
 const markdown='# Contact\n\n'+Array.from({length:70},()=>icon).join('\n\n')+'\n\n'+staff;
 assert.ok(markdown.indexOf('## Management')>60000,'the fixture puts the staff section behind the limit: '+markdown.indexOf('## Management'));
 const inventory=D.officialCompanyContactInventory([row('contact/',markdown)],candidate);
 assert.deepEqual(inventory.contacts.map(person=>[person.name,person.title]),[['Karla Holm','CEO']]);
 // The same person gets the card's address: matching reads the page under the same limit.
 const person=D.matchPublicBuyerDetails([{...inventory.contacts[0]}],[row('contact/',markdown)],candidate.domain,candidate.company)[0];
 assert.equal(person.publicEmail,'kh@eksempel-hydraulik.dk');
});

// Live, 1 Dec 2026 (jobs 6f327378 and 15b56616): four of six saved "buyers" of one company were its section headings —
// "Reach Out · Project Managers", "Project Managers · Project Engineers", "Project Engineers · Sales and Marketing",
// "Surface Treatment · Warehouse" — and another run saved "Partnership Manufacturing".
test('section headings of a contact page are not people',()=>{
 for(const heading of ['Reach Out','Project Managers','Project Engineers','Sales and Marketing','Surface Treatment','Partnership Manufacturing','Workshop Managers','Get In Touch'])assert.equal(D.hasFullBuyerName(heading),false,heading);
 for(const name of ['Karla Holm','Jonas R Berg','Morten Hausted Bruun','Marie-Louise Bloch Nielsen','Søren N. Fredsø'])assert.equal(D.hasFullBuyerName(name),true,name);
 const sections='# Contact\n\n#### Reach Out\n\n## Project Managers\n\n![](https://eksempel-hydraulik.dk/u/k.png)\n\n#### Karla Holm\n\nProject Manager\n\n[kh@eksempel-hydraulik.dk](mailto:kh@eksempel-hydraulik.dk)\n\n## Project Engineers\n\n## Sales and Marketing\n\n## Surface Treatment\n\n## Warehouse';
 assert.deepEqual(names([row('contact/',sections)]),['Karla Holm']);
});
