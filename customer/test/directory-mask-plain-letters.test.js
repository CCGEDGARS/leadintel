// Live, 26 Dec 2026 (two Danish buyer searches): the free directory printed "Casper So***n" and "Soren Jo***n", and
// the search results already held the profile of the one colleague each mask fits. Both stayed a first name only:
// the directory prints its letters without marks, the profile prints them with marks, and they were compared as
// printed. Every name and company here is invented.
const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
const candidate={company:'Eksempel Gruppen a/s',domain:'eksempelgruppen.dk',market:'Denmark'};
const profile={decisionMakers:'Project Manager; Purchasing Manager',companyDomain:'eksempelgruppen.dk'};
const hint=(first,mask,title)=>D.normalizeApolloPeople({people:[{id:'dir-'+first,first_name:first,last_name_obfuscated:mask,title,organization:{name:candidate.company}}]})[0];
const profileRow=(name,headline)=>({url:'https://dk.linkedin.com/in/'+name.toLowerCase().normalize('NFD').replace(/[^a-z]+/g,'-'),title:name+' - '+headline});
const resolve=(person,rows)=>D.resolvePendingBuyerIdentities([{...person,identitySource:'apollo'}],[],candidate,profile,async()=>rows);

test('a mask printed without marks fits the surname the profile prints with them',async()=>{
  for(const [first,mask,full] of [['Viggo','So***n','Viggo Holm Søndersen'],['Soren','Jo***n','Søren Jønholtsen'],['Malthe','Mu***r','Malthe Mühlbacher'],['Asger','Ba***k','Asger Bækholmsvik']]){
    const result=await resolve(hint(first,mask,'Project Manager'),[profileRow(full,'Project Manager at Eksempel Gruppen a/s'),profileRow(first+' Dahlqvist','Project Manager at Eksempel Gruppen a/s')]);
    assert.equal(result.people[0].identityStatus,'confirmed',full);
    assert.equal(result.people[0].name,full);
  }
});
test('a surname that does not fit the mask is still refused',async()=>{
  const result=await resolve(hint('Viggo','So***n','Project Manager'),[profileRow('Viggo Sandersen','Project Manager at Eksempel Gruppen a/s')]);
  assert.equal(result.people[0].identityStatus,'pending');assert.equal(result.people[0].name,'Viggo');
});
test('a first name from the directory joins the full name already found, with no search',()=>{
  const pending={...hint('Soren','Jo***n','Project Manager'),identitySource:'apollo'};
  const found={id:'p1',name:'Søren Jønholtsen',publicName:'Søren Jønholtsen',title:'Projektleder',organization:candidate.company,identityStatus:'confirmed',publicNameUrl:'https://dk.linkedin.com/in/soren-jonholtsen',publicLinkedinUrl:'https://dk.linkedin.com/in/soren-jonholtsen'};
  const merged=D.mergeBuyerPool([found],[pending],profile);
  assert.equal(merged.length,1);assert.equal(merged[0].name,'Søren Jønholtsen');assert.equal(merged[0].identityStatus,'confirmed');
  const other=D.mergeBuyerPool([{...found,name:'Søren Jansholt',publicName:'Søren Jansholt'}],[pending],profile);
  assert.equal(other.length,2,'another surname stays a second person');
});
