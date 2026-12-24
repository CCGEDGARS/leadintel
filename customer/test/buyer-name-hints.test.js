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
