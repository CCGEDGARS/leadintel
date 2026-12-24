// A directory's free search gives a first name, a title and one surname letter. These tests cover how that
// hint becomes a full name with a public source. Every name and company here is invented.
const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
const candidate={company:'Eksempel Gruppen a/s',domain:'eksempelgruppen.dk',market:'Denmark'};
const profile={decisionMakers:'Production Manager; Foreman',companyDomain:'eksempelgruppen.dk'};
const hint=(first,letter,title)=>D.normalizeApolloPeople({people:[{id:'dir-'+first,first_name:first,last_name_obfuscated:letter,title,organization:{name:candidate.company}}]})[0];
const profileRow=(name,headline,description='')=>({url:'https://dk.linkedin.com/in/'+name.toLowerCase().replace(/[^a-z]+/g,'-'),title:name+' - '+headline,description});
const resolve=(person,rows)=>D.resolvePendingBuyerIdentities([{...person,identitySource:'apollo'}],[],candidate,profile,async()=>rows);

test('the surname letter is kept from the directory and a full mask still reads as before',()=>{
  assert.equal(hint('Jonas','B.','Formand').surnameInitial,'b');
  assert.equal(hint('Jonas','Be***g','Formand').surnameInitial,'b');
  assert.equal(hint('Jonas','Be***g','Formand').surnameMask,'be***g');
  assert.equal(hint('Jonas','B.','Formand').surnameMask,'');
  assert.equal(hint('Jonas','','Formand').surnameInitial,'');
});
test('two people share the first name: the surname letter picks the one the directory means',async()=>{
  const rows=[profileRow('Jonas Berg','Formand hos Eksempel Gruppen a/s'),profileRow('Jonas Dahl','Formand hos Eksempel Gruppen a/s')];
  const result=await resolve(hint('Jonas','B.','Formand'),rows);
  assert.equal(result.people[0].identityStatus,'confirmed');assert.equal(result.people[0].name,'Jonas Berg');
  assert.match(result.people[0].publicNameUrl,/jonas-berg/);
  const none=await resolve(hint('Jonas','','Formand'),rows);
  assert.equal(none.people[0].identityStatus,'pending','without a letter two names stay ambiguous');
});
test('a single found person with another surname letter is refused',async()=>{
  const result=await resolve(hint('Jonas','B.','Formand'),[profileRow('Jonas Dahl','Formand hos Eksempel Gruppen a/s')]);
  assert.equal(result.people[0].identityStatus,'pending');assert.equal(result.people[0].name,'Jonas');
});
test('two different people with the same letter stay ambiguous',async()=>{
  const result=await resolve(hint('Jonas','B.','Formand'),[profileRow('Jonas Berg','Formand hos Eksempel Gruppen a/s'),profileRow('Jonas Bak','Formand hos Eksempel Gruppen a/s')]);
  assert.equal(result.people[0].identityStatus,'pending');
});
test('one person printed with and without a middle name is one person',async()=>{
  const rows=[profileRow('Mette Lund','Produktionschef hos Eksempel Gruppen a/s'),{url:'https://www.branchebladet.example/nyt/ny-produktionschef',title:'Mette Holm Lund | Produktionschef | Eksempel Gruppen a/s'}];
  const result=await resolve(hint('Mette','L.','Production Manager'),rows);
  assert.equal(result.people[0].identityStatus,'confirmed');assert.match(result.people[0].name,/^Mette (?:Holm )?Lund$/);
  });
test('a nickname in brackets inside the name does not hide the person',async()=>{
  const result=await resolve(hint('Erik','D.','Foreman'),[profileRow('Erik ( Eksempel ) Dahl','Foreman at Eksempel Gruppen a/s')]);
  assert.equal(result.people[0].identityStatus,'confirmed');assert.equal(result.people[0].name,'Erik Dahl');
});
test('the profile page network line is no job, the opening current job entry is',async()=>{
  const network='Karla kan introducere dig til 2 personer hos Eksempel Gruppen a/s. E-mail eller ...';
  const onlyNetwork=await resolve(hint('Karla','H.','Foreman'),[profileRow('Karla Holm','Foreman, workshop ...',network)]);
  assert.equal(onlyNetwork.people[0].identityStatus,'pending','being able to introduce someone is not employment');
  const current=await resolve(hint('Karla','H.','Foreman'),[profileRow('Karla Holm','Foreman, workshop ...','Foreman. Eksempel Gruppen a/s. feb. 2021 – nu 5 år 10 ... '+network)]);
  assert.equal(current.people[0].identityStatus,'confirmed');assert.equal(current.people[0].title,'Foreman');
  const ended=await resolve(hint('Karla','H.','Foreman'),[profileRow('Karla Holm','Foreman, workshop ...','Foreman. Eksempel Gruppen a/s. feb. 2019 – mar. 2021 2 år ... '+network)]);
  assert.equal(ended.people[0].identityStatus,'pending','an ended job entry is not current employment');
});
test('the Danish profile label for the current employer is read like the Swedish and English one',()=>{
  const row=label=>({url:'https://dk.linkedin.com/in/jonas-berg',title:'Jonas Berg - Formand | LinkedIn',description:'Formand · '+label+': Eksempel Gruppen a/s · Uddannelse: Teknisk Skole · Beliggenhed: Odense'});
  for(const label of ['Experience','Erfarenhet','Erfaring','Berufserfahrung'])assert.equal(D.tracePublicBuyers([row(label)],candidate.company,{...profile,decisionMakers:'Formand'}).people.map(p=>p.name).join(),'Jonas Berg',label);
  assert.equal(D.tracePublicBuyers([{...row('Erfaring'),description:'Formand · Erfaring: Andet Firma A/S · Beliggenhed: Odense'}],candidate.company,{...profile,decisionMakers:'Formand'}).people.length,0);
});
test('a title made only of dashes is no title',()=>{
  const people=D.tracePublicBuyers([{url:'https://dk.linkedin.com/in/jonas-berg',title:'Jonas Berg - -- - Eksempel Gruppen a/s',description:'Erfaring: Eksempel Gruppen a/s · Beliggenhed: Odense'}],candidate.company,{...profile,collectAllCompanyContacts:true,includeIndexedCompanyContacts:true}).people;
  assert.equal(people.length,0);
});
test('a first name printed without its accent still finds the person',async()=>{
  const found=await resolve(hint('Jorgen','O.','Produktionschef'),[profileRow('Jørgen Østlund','Produktionschef hos Eksempel Gruppen a/s')]);
  assert.equal(found.people[0].identityStatus,'confirmed');assert.equal(found.people[0].name,'Jørgen Østlund');
  const other=await resolve(hint('Jorgen','O.','Produktionschef'),[profileRow('Jørn Østlund','Produktionschef hos Eksempel Gruppen a/s')]);
  assert.equal(other.people[0].identityStatus,'pending','another first name is another person');
});
test('the profile top card "Name. Job. Employer, school. Place" is read, and only for the target as employer',async()=>{
  const card=(job,employer)=>[profileRow('Erik Dahl','Værkfører','Erik Dahl. '+job+'. '+employer+' Teknisk Skole. Odense, Region Syddanmark, Danmark. 312 følgere')];
  const found=await resolve(hint('Erik','D.','Værkfører'),card('Værkfører','Eksempel Gruppen a/s'));
  assert.equal(found.people[0].identityStatus,'confirmed');assert.equal(found.people[0].title,'Værkfører');
  const branch=await resolve(hint('Erik','D.','Værkfører'),card('Værkfører Eksempel Asfalt a/s','Eksempel Gruppen a/s'));
  assert.equal(branch.people[0].title,'Værkfører','the employer is not part of the job title');
  for(const rows of [card('Værkfører','Andet Firma A/S'),card('Tidligere værkfører','Eksempel Gruppen a/s'),card('Værkfører hos Andet Firma A/S','Eksempel Gruppen a/s'),card('Glad for heste','Eksempel Gruppen a/s')])
    assert.equal((await resolve(hint('Erik','D.','Værkfører'),rows)).people[0].identityStatus,'pending',rows[0].description);
});
test('a current job entry in the middle of the snippet counts, an ended one does not',async()=>{
  const rows=end=>[profileRow('Karla Holm','Nyt kapitel','Se fælles forbindelser med Karla. Karla kan introducere dig til 10+ personer hos Eksempel Gruppen a/s ... Produktionschef. Eksempel Gruppen a/s. nov. 2023 – '+end+'. Odense')];
  const found=await resolve(hint('Karla','H.','Produktionschef'),rows('nu 3 år'));
  assert.equal(found.people[0].identityStatus,'confirmed');assert.equal(found.people[0].title,'Produktionschef');
  assert.equal((await resolve(hint('Karla','H.','Produktionschef'),rows('jan. 2025 1 år'))).people[0].identityStatus,'pending');
});
test('the job title carries no name, no "serving as" and no cut-off dots',()=>{
  const title=(headline,description)=>D.tracePublicBuyers([profileRow('Mette Lund',headline,description)],candidate.company,{...profile,decisionMakers:'Produktionschef'}).people[0]?.title;
  assert.equal(title('Produktionschef hos ...','Mette Lund · Produktionschef hos Eksempel Gruppen a/s · Se fælles forbindelser'),'Produktionschef');
  assert.equal(title('Produktionschef / Production Manager ...','Produktionschef · Erfaring: Eksempel Gruppen a/s · Beliggenhed: Odense'),'Produktionschef / Production Manager');
  assert.equal(title('Eksempel Gruppen a/s','Mette Lund is currently serving as Produktionschef at Eksempel Gruppen a/s.'),'Produktionschef');
});

// German employer names. A register name ends in "AG" or "GmbH & Co. KG", profiles write the bare name or "… Gruppe",
// and the directory keeps a third spelling for the same web domain.
const german={company:'Musterbau Nord GmbH & Co. KG',domain:'musterbau-nord.de',market:'Germany'},germanProfile={decisionMakers:'Purchasing Manager',companyDomain:german.domain};
const germanHint=(first,letter,title,organization,extra={})=>D.traceIdentityBuyers({people:[{id:'de-'+first,first_name:first,last_name_obfuscated:letter,title,organization:{name:organization},searchedByDomain:true,...extra}]},german,{...germanProfile,collectAllCompanyContacts:true}).people;
const resolveGerman=async(people,rows,queries=[])=>D.resolvePendingBuyerIdentities(people,[],german,germanProfile,async query=>{queries.push(query);return rows;});

test('a German employer is the same with and without its legal form, two stated forms are two entities',()=>{
  for(const name of ['Musterbau Nord','Musterbau Nord GmbH & Co. KG','Musterbau Nord GmbH & Co KG'])assert.equal(D.sameGermanEmployer(name,german.company),true,name);
  for(const form of ['AG','SE','KG','OHG','GmbH','GmbH & Co. KGaA'])assert.equal(D.sameGermanEmployer('Musterbau Nord '+form,'Musterbau Nord'),true,form);
  assert.equal(D.sameGermanEmployer('Musterbau Nord Firmengruppe','Musterbau Nord'),true);
  assert.equal(D.sameGermanEmployer('Musterbau Nord AG','Musterbau Nord GmbH'),false);
  assert.equal(D.sameGermanEmployer('Musterbau Nord GmbH',german.company),false,'the general partner is another entity');
  assert.equal(D.sameGermanEmployer('Musterbau Nord GmbH ...',german.company),true,'a cut title does not state another form');
  assert.equal(D.sameGermanEmployer('Musterbau Süd AG','Musterbau Nord AG'),false);
  assert.equal(D.companyNameMatches('Example GmbH','Example'),false,'the general rule keeps a foreign group apart from its German subsidiary');
});
test('a purchaser of a German company is read from a public headline, a subsidiary of a Danish group is not',()=>{
  const headline=employer=>[profileRow('Jana Kern','Leiterin Einkauf bei '+employer)],wanted={decisionMakers:'Einkauf'};
  const read=(employer,company,companyDomain)=>D.tracePublicBuyers(headline(employer),company,{...wanted,companyDomain}).people;
  assert.equal(read('Musterbau Nord AG','Musterbau Nord','musterbau-nord.de').length,1);
  assert.equal(read('Musterbau Nord','Musterbau Nord GmbH & Co. KG','mn-gruppe.com').length,1);
  assert.equal(read('Eksempel Stål GmbH','Eksempel Stål','eksempel-holding.dk').length,0);
  assert.equal(read('Eksempel Stål GmbH','Eksempel Stål A/S','eksempel-holding.dk').length,0);
});
test('the directory name for the searched domain is the employer, a search by company name proves nothing',()=>{
  const [person]=germanHint('Jana','K.','Buyer','Musterbau Nord Unternehmensgruppe');
  assert.equal(person.organization,german.company);assert.equal(person.directoryEmployer,'Musterbau Nord Unternehmensgruppe');
  assert.deepEqual(germanHint('Jana','K.','Buyer','Musterbau Nord Unternehmensgruppe',{searchedByDomain:false}),[]);
  assert.deepEqual(germanHint('Jana','K.','Buyer','Ganz Andere Holding'),[],'a name that shares nothing with the company stays out');
  assert.deepEqual(germanHint('Jana','K.','Buyer',''),[]);
});
test('a German purchaser known by first name and letter gets a full name from the profile headline',async()=>{
  const queries=[],people=germanHint('Jana','K.','Shopping','Musterbau Nord Firmengruppe');
  for(const headline of ['Einkäuferin bei Musterbau Nord Firmengruppe','Einkaufsleiterin bei Musterbau Nord GmbH ...','Leiterin Einkauf bei Musterbau Nord']){
    const result=await resolveGerman(people,[profileRow('Jana Kern',headline)],queries);
    assert.equal(result.people[0].identityStatus,'confirmed',headline);assert.equal(result.people[0].name,'Jana Kern');
    assert.equal(result.people[0].organization,german.company);assert.match(result.people[0].title,/^\p{L}+(?: Einkauf)?$/u,'the title holds no employer');
    assert.equal(D.retainBuyerIdentities(result.people,germanProfile,german).length,1,'the later gates keep the person');
  }
  assert.ok(queries.every(query=>query.includes('"Musterbau Nord" (')&&query.includes('"Einkauf"')&&!query.includes('Shopping')),queries[0]);
});
test('colleagues in other jobs, former staff and people of other companies stay out',async()=>{
  const people=germanHint('Jana','K.','Buyer','Musterbau Nord Firmengruppe');
  for(const headline of ['Leitung Finanzbuchhaltung bei Musterbau Nord','Einkäuferin bei Musterbau Süd AG','ehemalige Einkäuferin bei Musterbau Nord','Einkäuferin bei Kaufhaus Beispiel']){
    const result=await resolveGerman(people,[profileRow('Jana Kern',headline)]);
    assert.equal(result.people[0].identityStatus,'pending',headline);
  }
  const two=await resolveGerman(people,[profileRow('Jana Kern','Einkäuferin bei Musterbau Nord'),profileRow('Jana Kolb','Einkäuferin bei Musterbau Nord Firmengruppe')]);
  assert.equal(two.people[0].identityStatus,'pending','two purchasers with the same letter stay ambiguous');
});
