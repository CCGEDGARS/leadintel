const {test}=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// 26 Dec 2026, two reading faults measured on Danish company sites with LeadIntel's own page reader.
// 1. A contact page printed about 25 plain cards "name / title / phone / address". One colleague's surname began with a
//    lower-case particle ("van"), so her name line was not seen as the start of a card and her address was attached to
//    the colleague printed above her: a wrong address on a real person.
// 2. An "Om os" page printed one card "name / Indehaver / phone / address", the only person the site names. A plain
//    name with a title was read on staff and contact pages only, so nobody was read.
// The companies, the people, the addresses and the numbers below are invented.
const card=(name,title,address)=>`${name}\n${title}\n[+45 11 22 33 44](tel:+4511223344)\n[${address}](mailto:${address})`;
const addresses=person=>[person.publicEmail,...(person.companyChannels||[]).map(channel=>channel.value)].filter(value=>/@/.test(String(value||'')));

test('a surname that begins with a lower-case particle starts its own card',()=>{
  const candidate={company:'Halpost A/S',domain:'hal-post.example',website:'https://hal-post.example/',market:'Denmark',people:[],buyerDiscovery:{}};
  for(const particle of ['van','von','de','van der','af']){
    const markdown='# Kontakt\n\nVi bygger haller i hele landet og har egne montører og smede.\n\n'+[
      card('Mads Holmegaard','CEO','mh@hal-post.example'),
      card('Henrik Lindeskov','Project Manager','hl@hal-post.example'),
      card(`Rikke ${particle} Sandholt`,'Customer Service Coordinator','rvs@hal-post.example'),
      card('Kenneth Ravnskov','Procurement Engineer','kr@hal-post.example')
    ].join('\n');
    const people=D.discoverCompanyContacts([{url:'https://hal-post.example/kontakt',markdown,sourceRead:true}],candidate,[]);
    const above=people.find(person=>person.name==='Henrik Lindeskov');
    assert.ok(above,particle);
    assert.deepEqual([...new Set(addresses(above))],['hl@hal-post.example'],`"${particle}": the colleague above keeps only the own address`);
    for(const person of people)assert.ok(!addresses(person).includes('rvs@hal-post.example')||/Sandholt/.test(person.name),`"${particle}": ${person.name}`);
  }
});

test('a particle alone is no name',()=>{
  assert.equal(D.discoverCompanyContacts([{url:'https://hal-post.example/kontakt',markdown:'# Kontakt\n\n'+card('Salg van','Sales Manager','salg@hal-post.example'),sourceRead:true}],{company:'Halpost A/S',domain:'hal-post.example',website:'https://hal-post.example/',market:'Denmark',people:[],buyerDiscovery:{}},[]).length,0);
});

test('the owner card on an about page is read with its own address',()=>{
  const candidate={company:'Eksempel Metal',domain:'eksempel-metal.example',website:'https://eksempel-metal.example/',market:'Denmark',people:[],buyerDiscovery:{}};
  const markdown=['# Om os','','Eksempel Metal er etableret i 2011 af smedemester Torben Vestergaard og har værksted i Hobro, hvorfra vi kører ud i hele Nordjylland.','','Vi lægger vægt på god service og et flot resultat.','',card('Torben Vestergaard','Indehaver','tv@eksempel-metal.example')].join('\n');
  const people=D.discoverCompanyContacts([{url:'https://eksempel-metal.example/om-os/',markdown,sourceRead:true}],candidate,[]);
  assert.equal(people.length,1);
  assert.equal(people[0].name,'Torben Vestergaard');
  assert.equal(people[0].title,'Indehaver');
  assert.equal(people[0].publicEmail,'tv@eksempel-metal.example');
});

test('a name and a title on an about page with no phone or address of their own stay unread',()=>{
  const candidate={company:'Eksempel Metal',domain:'eksempel-metal.example',website:'https://eksempel-metal.example/',market:'Denmark',people:[],buyerDiscovery:{}};
  const markdown='# Om os\n\nVi har løst opgaver for mange kunder.\n\nBirgit Lundholm\nIndkøbschef\n\nFlot arbejde og god service fra start til slut.';
  assert.equal(D.discoverCompanyContacts([{url:'https://eksempel-metal.example/om-os/',markdown,sourceRead:true}],candidate,[]).length,0);
});

test('a customer shown on an about page under the customer\'s company name stays unread',()=>{
  const candidate={company:'Eksempel Metal',domain:'eksempel-metal.example',website:'https://eksempel-metal.example/',market:'Denmark',people:[],buyerDiscovery:{}};
  for(const picture of ['![Birgit Lundholm](https://eksempel-metal.example/img/birgit-lundholm.jpg)\n\n','']){
    const markdown=['# Om os','','Vi bygger haller i hele landet og har egne montører og smede.','','## Andet Firma A/S','','Flot arbejde og god service fra start til slut, vi bruger dem igen til vores næste hal i foråret.','',picture+'Birgit Lundholm','Indkøbschef','[bl@andet-firma.example](mailto:bl@andet-firma.example)'].join('\n');
    assert.deepEqual(D.discoverCompanyContacts([{url:'https://eksempel-metal.example/om-os/',markdown,sourceRead:true}],candidate,[]),[]);
  }
});
