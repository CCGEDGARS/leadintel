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

// Two one-line card layouts read on Danish staff pages on 23 Dec 2026 (fictional people here).
const staffUrl='https://www.musterwerk.example/medarbejdere/',portrait=slug=>'[![](https://www.musterwerk.example/m/'+slug+'.jpg)]('+staffUrl+slug+'/)';
const staff=markdown=>D.discoverCompanyContacts([{url:staffUrl,markdown,sourceRead:true}],candidate,[]).map(person=>[person.name,person.title,person.publicPhone||'']);
test('a profile link whose label is the name, a line break and the title is one person with that title and the direct number',()=>{
 const page=[portrait('nora'),'','[Nora Lindqvist\\','\\','Indkøbschef]('+staffUrl+'nora/)','','D: [+45 8700 0001](tel:+45 8700 0001)','','M: [+45 2800 0001](tel:+45 2800 0001)','','E: [nl@musterwerk.example](mailto:nl@musterwerk.example)','',portrait('tobias'),'','[Tobias Wikander\\','\\','Produktionschef]('+staffUrl+'tobias/)','','D: [+45 8700 0002](tel:+45 8700 0002)'].join('\n');
 assert.deepEqual(staff(page),[['Nora Lindqvist','Indkøbschef','+45 8700 0001'],['Tobias Wikander','Produktionschef','+45 8700 0002']]);
});
test('a heading that prints the name, two spaces and the title is one person with that title',()=>{
 const page=[portrait('nora'),'','###### Nora Lindqvist  Indkøbschef, Randers','','[nl@musterwerk.example](mailto:nl@musterwerk.example)','',portrait('karl'),'','###### Karl Berg  Produktionschef, Randers','','[kb@musterwerk.example](mailto:kb@musterwerk.example)'].join('\n');
 assert.deepEqual(staff(page).map(row=>row.slice(0,2)),[['Nora Lindqvist','Indkøbschef, Randers'],['Karl Berg','Produktionschef, Randers']]);
});
test('a link or heading whose first part is no person stays as it was',()=>{
 const page=['###### Stål og Montage  Indkøbschef søges','','[Ledige Stillinger\\','\\','Produktionschef]('+staffUrl+'job/)','','[job@musterwerk.example](mailto:job@musterwerk.example)'].join('\n');
 assert.deepEqual(staff(page),[]);
});

// Two more Danish staff page layouts read on 23 Dec 2026 (fictional people).
test('a bold role above a plain name with the person\'s own phone link below is one person; two bold lines are one title',()=>{
 const card=(roles,name,phone,mail)=>[...roles.flatMap(role=>['**'+role+'**','']),name,'','[Mobil: '+phone+'](tel:+45'+phone.replace(/ /g,'')+')','','[Mail: '+mail+'@musterwerk.example](mailto:'+mail+'@musterwerk.example)',''];
 const page=['# Kontakt os','','### PRODUKTION','',...card(['Produktionschef'],'Karl Berg','28 00 43 85','kb'),...card(['Værkfører'],'Malte Klintberg','40 00 90 73','mk'),'### LEDELSE','',...card(['Adm. Direktør','Bestyrelsesmedlem'],'Jonas Holm','40 00 66 01','jh'),...card(['Bygningskonstruktør','& kvalitetssikring'],'Mia Krogh','93 00 23 88','mik'),...card(['Åbningstider'],'Mandag Fredag','75 00 00 00','info')].join('\n');
 assert.deepEqual(staff(page),[['Karl Berg','Produktionschef','28 00 43 85'],['Malte Klintberg','Værkfører','40 00 90 73'],['Jonas Holm','Adm. Direktør · Bestyrelsesmedlem','40 00 66 01'],['Mia Krogh','Bygningskonstruktør & kvalitetssikring','93 00 23 88']]);
});
test('a phone printed as a list item whose link carries a title is the person\'s number',()=>{
 const card=(name,role,mail,phone)=>['### '+name,'',role,'','Musterwerk','','- ['+mail+'@musterwerk.example](mailto:'+mail+'@musterwerk.example "'+mail+'@musterwerk.example")','','- ['+phone+'](tel:+45'+phone.replace(/ /g,'')+' "'+phone+'")','',''];
 const page=['# Medarbejdere','',...card('Nora Lindqvist','Direktør','nl','23 00 19 59'),...card('Tobias Wikander','Projektleder','tw','21 00 10 80')].join('\n');
 assert.deepEqual(staff(page),[['Nora Lindqvist','Direktør','23 00 19 59'],['Tobias Wikander','Projektleder','21 00 10 80']]);
});
