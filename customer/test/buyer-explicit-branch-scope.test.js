const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
const company={company:'Nordic Filters AS',domain:'nordic.example',market:'Norway',buyerSearchMode:'user_selected_target',buyerRoles:['Executive leadership','Procurement Director']};
const profile={decisionMakers:company.buyerRoles};
const url='https://nordic.example/kontakt/';
const sourced=(name,title,alias)=>D.discoverCompanyContacts([{url,sourceRead:true,extractedAt:new Date().toISOString(),markdown:'### '+name+'\n'+title+'\n'+alias+'@nordic.example'}],company)[0];
const eligible=(p,c=company)=>D.qualifyBuyer(p,profile,c).eligible;

test('an official foreign branch title stays visible but cannot occupy a local shortlist slot after reopen',()=>{
 const local=sourced('Erik Hansen','Managing Director, Norway','erik'),foreign=sourced('Diana White','Managing Director, UK','diana');
 assert.ok(local&&foreign);assert.equal(eligible(local),true);
 assert.equal(eligible(foreign),false);
 assert.ok(D.qualifyBuyer(foreign,profile,company).gaps.some(g=>/branch role.*target market/i.test(g)));
 const retained=D.retainBuyerIdentities([foreign,local],profile,company);
 const [saved]=D.normalizeDiscoveryState({selectedProspects:[{...company,people:JSON.parse(JSON.stringify(retained))}]}).selectedProspects;
 assert.equal(saved.people.find(p=>p.name===foreign.name)?.buyerQualification.eligible,false);
 assert.deepEqual(D.confirmedBuyerShortlist(saved.people,profile,saved,{confirmedContact:()=>true}).people.map(p=>p.name),[local.name]);
 assert.equal(eligible(foreign,{...company,market:'United Kingdom'}),true);
});

test('explicit parenthetical or separated branch labels hold even if a different country field says local',()=>{
 const p=sourced('Anna Berg','Procurement Director','anna');
 for(const title of ['Procurement Director (Sweden)','Procurement Director – Denmark','Procurement Director · Germany','Procurement Director, U.K.','Procurement Director | United States'])assert.equal(eligible({...p,title,country:'Norway'}),false,title);
 for(const title of ['Procurement Director, Norway','Procurement Director (Corporate)','Procurement Director, Global Operations','Procurement Director, UK & Norway','Procurement Director, IT','Procurement Director of UK Operations'])assert.equal(eligible({...p,title}),true,title);
 assert.equal(eligible({...p,title:'Procurement Director, UK'},{...company,market:''}),true,'an unknown target is not a mismatch');
 assert.equal(eligible({...p,title:'Procurement Director',publicPhone:'+442012345678'}),true,'a country calling code is not branch proof');
 assert.equal(eligible({...p,title:'Procurement Director, UK',publicNameUrl:'https://third-party.example/people/anna'}),true,'a third-party identity page does not determine branch scope');
 assert.equal(eligible({...p,title:'Procurement Director, Georgia'},{...company,market:'United States'}),true,'an ambiguous state or country label is not foreign-branch proof');
});
