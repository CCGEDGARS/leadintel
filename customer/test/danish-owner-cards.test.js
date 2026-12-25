const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// Danish staff pages of small firms print the owner as a name and one word, often without an e-mail. On 25 Dec 2026 the
// 84 saved Danish sites showed that "Indehaver" and "Ejer" alone were no title for the staff page reader, although the
// ranking knew them: six owners were dropped, one of them the only person the site names. All names here are invented.
const company='Eksempel Stål ApS',domain='eksempel-staal.dk';
const read=markdown=>D.discoverCompanyContacts([{url:'https://'+domain+'/om-os/',title:'Om os',markdown,links:[],sourceRead:true}],{company,domain,website:'https://'+domain+'/',market:'Denmark',people:[]},[]);

for(const title of ['Indehaver','Ejer','Medejer','Medindehaver','**Indehaver**','Indehaver – virksomheds ejer','Medejer/'])test('an owner card without an e-mail is read: '+title,()=>{
  const people=read('# Om os\n\n## Anna Eksempel\n\n'+title+'\n');
  assert.deepEqual(people.map(person=>person.name),['Anna Eksempel']);
  const ranked=D.selectDecisionMakers(people.map(person=>({...person,id:person.name})),{decisionMakers:'Procurement Manager'},10);
  assert.equal(ranked[0]?.matchedBuyerRole,'Executive leadership');
});

test('each owner keeps the title of the own card',()=>{
  const people=read('# Medarbejdere\n\n## Anna Eksempel\n\nIndehaver\n\n## Bo Prøvesen\n\nVærkfører\n\n## Carla Mønster\n\nMedejer\n');
  assert.deepEqual(people.map(person=>person.name+' / '+person.title).sort(),['Anna Eksempel / Indehaver','Bo Prøvesen / Værkfører','Carla Mønster / Medejer']);
});

test('a customer or a former owner is not the owner',()=>{
  for(const title of ['Kunde / Ejer','Tidligere ejer','Ejer af kunderelationer','Ejerforening'])
    assert.notEqual(D.selectDecisionMakers([{id:'p',name:'Anna Eksempel',title}],{decisionMakers:'Procurement Manager'},10)[0]?.matchedBuyerRole,'Executive leadership',title);
});
