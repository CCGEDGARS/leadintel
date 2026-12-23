const {test}=require('node:test'),assert=require('node:assert/strict');
require('../discovery-engine.js');
const D=globalThis.LeadIntelDiscovery;
// Fictional company and people; the two layouts were read on real company pages on 23 Dec 2026.
const candidate={company:'Musterwerk Stahl GmbH',domain:'musterwerk.example'};
const read=(url,markdown)=>D.discoverCompanyContacts([{url,markdown,sourceRead:true}],candidate,[]).map(person=>person.name+' | '+person.title);

test('several people under one department heading each take the heading as their title',()=>{
 const page=['## **Affärschef**','','**Nora Lindqvist**','','Tel: [08-555 010 15](tel:08-555 010 15) mobil: [070-555 01 93](tel:070-555 01 93)','','e-post: [nora@musterwerk.example](mailto:nora@musterwerk.example)','','**Tobias Wikander**','','Tel: [08-555 010 26](tel:08-555 010 26)','','e-post: [tobias@musterwerk.example](mailto:tobias@musterwerk.example)','','## **Produktionschef**','','**Edvin Persson**','','Tel: [08-555 010 25](tel:08-555 010 25)','','e-post: [edvin@musterwerk.example](mailto:edvin@musterwerk.example)','','**Malte Klintberg**','','Tel: [08-555 010 10](tel:08-555 010 10)','','e-post: [malte@musterwerk.example](mailto:malte@musterwerk.example)'].join('\n');
 assert.deepEqual(read('https://www.musterwerk.example/kontakt/',page),['Nora Lindqvist | Affärschef','Tobias Wikander | Affärschef','Edvin Persson | Produktionschef','Malte Klintberg | Produktionschef']);
});

test('a name with no contact line of its own, or with prose between it and the heading, takes no section title',()=>{
 const noContact=['## **Affärschef**','','**Nora Lindqvist**','','Tel: [08-555 010 15](tel:08-555 010 15)','','**Tobias Wikander**','','Vi finns i Bromma sedan 1958 och tar gärna emot besök.'].join('\n');
 assert.deepEqual(read('https://www.musterwerk.example/kontakt/',noContact),['Nora Lindqvist | Affärschef']);
 const prose=['## **Affärschef**','','**Nora Lindqvist**','','Tel: [08-555 010 15](tel:08-555 010 15)','','Våra kunder säger att vi levererar i tid.','','**Tobias Wikander**','','Tel: [08-555 010 26](tel:08-555 010 26)'].join('\n');
 assert.deepEqual(read('https://www.musterwerk.example/kontakt/',prose),['Nora Lindqvist | Affärschef']);
});

test('a heading that is no role gives no title',()=>{
 const page=['## **Öppettider**','','**Nora Lindqvist**','','Tel: [08-555 010 15](tel:08-555 010 15)','','**Tobias Wikander**','','Tel: [08-555 010 26](tel:08-555 010 26)'].join('\n');
 assert.deepEqual(read('https://www.musterwerk.example/kontakt/',page),[]);
});

test('a card line with a landline and a mobile, each labelled, keeps the person\'s number',()=>{
 const page=['## **Affärschef**','','**Nora Lindqvist**','','Tel: [08-555 010 15](tel:08-555 010 15) mobil: [070-555 01 93](tel:070-555 01 93)','','**Tobias Wikander**','','Tel.: [08-555 010 26](tel:08-555 010 26) Mobil: [0739 555 011](tel:0739 555 011)'].join('\n');
 const people=D.discoverCompanyContacts([{url:'https://www.musterwerk.example/kontakt/',markdown:page,sourceRead:true}],candidate,[]);
 assert.deepEqual(people.map(person=>[person.name,person.publicPhone]),[['Nora Lindqvist','08-555 010 15'],['Tobias Wikander','08-555 010 26']]);
});
test('prose that mentions a number after a label word is still no number line',()=>{
 const page=['## **Affärschef**','','**Nora Lindqvist**','','Ring gärna växeln, numret är 08-555 010 00, så hjälper vi dig vidare.','','e-post: [nora@musterwerk.example](mailto:nora@musterwerk.example)'].join('\n');
 const people=D.discoverCompanyContacts([{url:'https://www.musterwerk.example/kontakt/',markdown:page,sourceRead:true}],candidate,[]);
 assert.deepEqual(people.map(person=>[person.name,person.publicPhone||'']),[['Nora Lindqvist','']]);
});
