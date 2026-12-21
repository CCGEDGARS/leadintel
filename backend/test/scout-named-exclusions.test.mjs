import test from 'node:test';
import assert from 'node:assert/strict';
import * as gate from '../src/company-list-named-exclusions.js';
const company=(name,host='bravida.dk')=>({company:name,domain:host,website:'https://'+host+'/'});
const decide=(rules,candidate)=>gate.namedCompanyExclusion(candidate,{profile:{exclusions:rules}});
test('named Danish company is blocked after identity matches, regardless of provider verdict',()=>{
 for(const rule of ['Bravida Danmark A/S','Exclude Bravida Danmark A/S.','No private consumers; Bravida Danmark A/S; unrelated industries']){
  assert.equal(decide(rule,company('BRAVIDA DANMARK A/S'))?.kind,'legal_name');
  assert.equal(decide(rule,company('Bravida Danmark'))?.kind,'legal_name');
 }
});
test('distinct legal entities and a mere mention do not trigger the named-company rule',()=>{
 for(const name of ['Bravida Denmark Service A/S','Bravida Sverige AB','Bravida Danmark ApS','NCC Danmark A/S']){
  assert.equal(decide('Bravida Danmark A/S',{...company(name,'other.example'),commercialFit:{quote:'We work with Bravida Danmark A/S.'}}),null,name);
 }
});
test('bare domains and exact company labels use whole identity, not a string substring',()=>{
 assert.equal(decide('Exclude https://www.bravida.dk/',company('Unrelated Display Name'))?.kind,'domain');
 for(const host of ['faux-bravida.dk','bravida.dk.other.example','department.bravida.dk']){
  assert.equal(decide('bravida.dk',company('Other',host)),null,host);
 }
 assert.equal(decide('Company: Bravida',company('Bravida'))?.kind,'exact_name');
 assert.equal(decide('Company: Bravida',company('Bravida Danmark A/S')),null);
});
test('free-form criteria are not guessed into organization identities',()=>{
 for(const text of ['No in-house fabrication; exclude private consumers; suppliers only','Exclude all firms except Bravida Danmark A/S','Don’t exclude Bravida Danmark A/S','supplier to Bravida Danmark A/S','Bravida Danmark A/S and suppliers','unknown says https://bravida.dk']){
  assert.equal(decide(text,company('Bravida Danmark A/S')),null,text);
 }
});
test('IDN domains normalize; malformed URL and disagreement across identity fields fail closed to no rule',()=>{
 const fixture={company:'Øst Industri A/S',domain:'øst.dk',website:'https://www.øst.dk/engineering/'};
 assert.equal(decide('øst.dk',fixture)?.kind,'domain');
 for(const rule of ['https://x@øst.dk/','https://øst.dk:999/','https://øst.dk/project?test=1','https://øst.dk/project','*.øst.dk'])assert.equal(decide(rule,fixture),null,rule);
 assert.equal(decide('øst.dk',{...fixture,website:'https://other.example/'}),null);
});

test('native Companies rejects explicitly excluded identities even when the providers would both approve them',async t=>{
 const {runScopedScoutPair}=await import('./scout-pair-replay-fixture.mjs');
 for(const lanes of [1,8]){
  for(const arm of await runScopedScoutPair(t,'native',{lanes})){
   assert.equal(arm.companies.status,'complete');
   assert.equal(arm.companies.results.length,2);
   assert.ok(arm.assessed.includes('Excluded Contractor'));
   assert.ok(!arm.companies.results.some(result=>result.domain==='excluded.example'),arm.mode+' '+lanes);
   assert.ok(arm.companies.incompleteChecks.some(x=>x.check==='named_company_exclusion'&&x.status==='rejected'&&x.company==='Excluded Contractor'));
   assert.equal(arm.buyer.candidate.domain,'anchor.example');
   assert.equal(arm.people[0]?.publicEmailUrl,'https://anchor.example/kontakt/');
   assert.deepEqual(arm.unexpectedRequests,[]);
   assert.deepEqual(arm.paidOrDelivery,[0,0,0]);
  }
 }
});

test('resuming a saved assessment rejects the excluded identity before requesting another review',async t=>{
 const {runScopedScoutPair}=await import('./scout-pair-replay-fixture.mjs');
 for(const lanes of [1,8]){
  for(const arm of await runScopedScoutPair(t,'resume',{lanes})){
   assert.equal(arm.companies.status,'complete');
   assert.equal(arm.companies.results.length,2);
   assert.ok(!arm.companies.results.some(result=>result.domain==='excluded.example'));
   assert.ok(arm.companies.incompleteChecks.some(x=>x.check==='named_company_exclusion'));
   assert.ok(!arm.reviewed.includes('Excluded Contractor'));
   assert.equal(arm.buyer.candidate.domain,'anchor.example');
  }
 }
});

test('saved exclusions cannot be handed to Buyers or bulk-saved, even when both providers missed them', async t=>{
 const {runScopedScoutPair}=await import('./scout-pair-replay-fixture.mjs');
 for(const opts of [{lanes:1,spill:false},{lanes:8,spill:true}]){
  for(const arm of await runScopedScoutPair(t,'handoff',opts)){
   assert.equal(arm.buyer.candidate.domain,'anchor.example');
   assert.match(arm.buyer.status,/^(?:complete|needs_review)$/);
   assert.equal(arm.people[0]?.publicEmailUrl,'https://anchor.example/kontakt/');
   assert.deepEqual(arm.unexpectedRequests,[]);
   assert.deepEqual(arm.paidOrDelivery,[0,0,0]);
  }
 }
});
