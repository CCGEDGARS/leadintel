const test=require('node:test'),assert=require('node:assert/strict');
globalThis.window=globalThis;require('../evidence-policy.js');const D=require('../discovery-engine.js');
// Live 24 Dec 2026: two confirmed people held a name source on one LinkedIn address and another saved LinkedIn address.
// Loading cleared the name, the source and the address of both.
const A='https://dk.linkedin.com/in/anna-berg-1a2b',B='https://www.linkedin.com/in/Anna-Berg-1a2b',OTHER='https://www.linkedin.com/in/annaberg';
const person=(over={})=>({id:'public-anna',name:'Anna Berg',title:'Purchasing Manager',organization:'Example Steel',companyContactSource:'public_identity',identityStatus:'confirmed',nameVerification:'confirmed',publicName:'Anna Berg',publicNameUrl:A,publicLinkedinUrl:A,...over});
const load=row=>D.normalizeDiscoveryState({selectedProspects:[{company:'Example Steel',domain:'example-steel.dk',buyerSearchMode:'user_selected_target',buyerRoles:'Purchasing Manager',people:[row]}]}).selectedProspects[0].people[0];
test('merging two copies found under two LinkedIn addresses keeps one address, whatever the order, and loading keeps it',()=>{
 const profile={decisionMakers:'Purchasing Manager'},copies=()=>[person(),person({publicNameUrl:B,publicLinkedinUrl:B})];
 const [one]=D.mergeBuyerPool(copies(),[],profile),[two]=D.mergeBuyerPool(copies().reverse(),[],profile);
 for(const row of [one,two]){assert.equal(row.publicNameUrl,row.publicLinkedinUrl);assert.equal(row.publicNameUrl,A);}
 const kept=load(one);assert.equal(kept.publicName,'Anna Berg');assert.equal(kept.publicNameUrl,A);assert.equal(kept.publicLinkedinUrl,A);
});
test('a person already saved with two addresses keeps the name and source, and loading twice is stable',()=>{
 const kept=load(person({publicLinkedinUrl:B}));
 assert.equal(kept.publicName,'Anna Berg');assert.equal(kept.publicNameUrl,A);assert.equal(kept.publicLinkedinUrl,A);assert.equal(kept.companyContactSource,'public_identity');
 assert.equal(JSON.stringify(load(kept)),JSON.stringify(kept));
});
test('the address the user confirmed, then the checked one, wins over the page that names them',()=>{
 const confirmed=load(person({publicLinkedinUrl:B,linkedinConfirmedUrl:B,linkedinConfirmedAt:'2026-12-20T10:00:00.000Z',linkedinConfirmationMethod:'manual'}));
 assert.equal(confirmed.publicLinkedinUrl,B);assert.equal(confirmed.publicNameUrl,B);
 const checked=load(person({publicLinkedinUrl:B,linkedinIdentityEvidence:{url:B,name:'Anna Berg',organization:'Example Steel',checkedAt:'2026-12-20T10:00:00.000Z'}}));
 assert.equal(checked.publicLinkedinUrl,B);
});
test('a name from an unproven other page is still not accepted',()=>{
 const row=load(person({publicNameUrl:'https://news.example/anna'}));assert.equal(row.publicNameUrl,'');assert.equal(row.publicName,'');
});
test('the language ending of a profile address is not another profile',()=>{
 const row=load(person({publicNameUrl:A+'/en'}));assert.equal(row.publicName,'Anna Berg');assert.equal(row.publicNameUrl,row.publicLinkedinUrl);
 const merged=D.mergeBuyerPool([person(),person({id:'x',publicNameUrl:A+'/en',publicLinkedinUrl:A+'/en'})],[],{decisionMakers:'Purchasing Manager'});assert.equal(merged.length,1);
});
test('two different profiles are not joined into one source',()=>{
 const row=load(person({publicLinkedinUrl:OTHER}));assert.equal(row.publicNameUrl,'');
});
