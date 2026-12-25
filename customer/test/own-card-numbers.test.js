const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');

// Every person, company and number here is invented; the layouts are the ones Danish staff pages print.
const site='nordhal.dk',url='https://nordhal.dk/medarbejdere/',firm={company:'Nordhal A/S',domain:site,market:'Denmark'};
const read=(markdown,company=firm,at=url)=>{
  const rows=[{url:at,markdown,sourceRead:true,extractedAt:new Date().toISOString()}];
  return D.matchPublicBuyerDetails(D.discoverCompanyContacts(rows,company,[]),rows,company.domain,company.company);
};
const phones=(markdown,company=firm,at=url)=>Object.fromEntries(read(markdown,company,at).map(person=>[person.name,D.confirmedBuyerContactData(company,person).phone]));
const last8=value=>String(value||'').replace(/\D/g,'').slice(-8);

test('a number on a person’s own card is read in every way Danish staff pages print it',()=>{
  const card=line=>`# Medarbejdere\n\n### Mette Lindgaard\n\nIndkøbschef\n\n${line}\n\n### Søren Vestby\n\nProjektleder\n\n[sv@nordhal.dk](mailto:sv@nordhal.dk)`;
  for(const line of ['**Mobil** 51 17 00 24','Mobil: 51 17 00 24','51 17 00 24','51170024','_smartphone_ [(+45) 51 17 00 24](tel:+4551170024)','[M 51 17 00 24](tel:51170024)','[ml@nordhal.dk](mailto:ml@nordhal.dk)\n\n51 17 00 24','Tlf. +45 5117 0024']){
    const found=phones(card(line));
    assert.equal(last8(found['Mette Lindgaard']),'51170024',line);
    assert.ok(!found['Søren Vestby'],'a card without a number stays without one: '+line);
  }
});

test('the company’s number, a fax, a register number and a neighbour’s number are nobody’s own',()=>{
  const people=phones(`# Kontakt\n\nTelefon 97 12 00 00\n\n### Mette Lindgaard\n\nIndkøbschef\n\n97 12 00 00\n\n### Søren Vestby\n\nProjektleder\n\nCVR 12 34 56 78\n\nFax 97 12 00 01\n\n### Karen Holmsted\n\nDirektør\n\n![Portræt](https://nordhal.dk/a.jpg)\n\n### Jens Aagren\n\nVærkfører\n\nMobil 40 11 00 22`);
  assert.ok(!people['Mette Lindgaard'],'the switchboard printed on a card is not a direct number');
  assert.ok(!people['Søren Vestby']);
  assert.ok(!people['Karen Holmsted'],'the next card’s number is not hers');
  assert.equal(last8(people['Jens Aagren']),'40110022');
});

test('a person without a number does not take the one under the next office',()=>{
  const people=phones(`## Øvrige\n\nIndkøbschef\n\nMette Lindgaard\n\n**Arbejdsmiljø**\n\nSkovvej 18\n\n8520 Lystrup\n\nSøren Vestby, [sv@nordhal.dk](mailto:sv@nordhal.dk)\n\n+45 41 66 00 71`);
  assert.ok(!people['Mette Lindgaard']);
});

test('eight digits without a country code count only on a Danish or Norwegian site or after a Danish label',()=>{
  const german={company:'Nordhal GmbH',domain:'nordhal-bau.de',market:'Germany'};
  const page=line=>`# Team\n\n### Mette Lindgaard\n\nEinkaufsleiterin\n\n${line}`;
  assert.ok(!phones(page('51170024'),german,'https://nordhal-bau.de/team/')['Mette Lindgaard']);
  assert.equal(last8(phones(page('+49 171 5117 0024'),german,'https://nordhal-bau.de/team/')['Mette Lindgaard']),'51170024');
});

const staff=`# Medarbejdere\n\n### Mette Lindgaard\n\nIndkøbschef\n\n**Mobil** 51 17 00 24\n\n[ml@nordhal.as](mailto:ml@nordhal.as)`;
async function search(markdown){
  const rows=[{url,markdown,sourceRead:true,extractedAt:new Date().toISOString()}],candidate={...firm,people:read(markdown).map((person,index)=>({...person,id:'p'+index}))},queries=[];let grounded=0;
  await D.runMandatoryBuyerResearch(candidate,{rows,search:async query=>{queries.push(query);return [];},readPage:async()=>{throw new Error('not saved');},crossCheck:async()=>{grounded++;return {provider:'grounded',results:[]};}});
  return {candidate,person:candidate.people[0],queries,grounded};
}

test('nothing is searched for that the person’s own card prints, also at the firm’s second domain',async()=>{
  const {candidate,person,queries,grounded}=await search(staff),plan=D.buyerResearchQueryPlan(candidate,person);
  assert.deepEqual(queries,plan.linkedin,'only the LinkedIn search is left');
  assert.equal(grounded,0);
  for(const key of ['official','public','direct_email','phone'])assert.ok(D.buyerResearchCheckPassed(candidate,person,key),key);
  assert.equal(person.contactResearch.checks.deep.status,'not_needed');assert.ok(D.buyerResearchCheckPassed(candidate,person,'deep'));
  assert.equal(D.acceptedOfficialBuyerEmail(candidate,person),'','an address at another domain is shown, never accepted as a work email by this');
});

test('a private mailbox or two addresses on the card still get their searches',async()=>{
  for(const line of ['[mette@gmail.com](mailto:mette@gmail.com)','[ml@nordhal.as](mailto:ml@nordhal.as) [ml@halgruppen.dk](mailto:ml@halgruppen.dk)']){
    const {candidate,person,queries}=await search(staff.replace(/\[ml@.*$/,line)),plan=D.buyerResearchQueryPlan(candidate,person);
    for(const query of plan.direct_email)assert.ok(queries.includes(query),line);
  }
});

test('a person printed twice, once with the switchboard above the mobile, keeps the mobile',()=>{
  const people=phones(`# Medarbejdere\n\nReception +45 97 12 00 00\n\n## Ledelse\n\n#### Mette Lindgaard\n\nDirektør\n\nml@nordhal.dk\n\n+45 51 17 00 24\n\n## Anlæg\n\n#### Mette Lindgaard\n\nDirektør\n\nBeton & Anlæg\n\nml@nordhal.dk\n\nTelefon: +45 97 12 00 00\n\nMobil: +45 51 17 00 24`);
  assert.equal(last8(people['Mette Lindgaard']),'51170024');
});
