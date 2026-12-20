import test from 'node:test';
import assert from 'node:assert/strict';
import * as runner from './scout-pair-replay-fixture.mjs';

test('same Danish brief and budget drive both authentic app flows to Buyer review', async t=>{
 const both=await runner.runScoutPair(t);
 const [ordinary,scout]=both;
 assert.deepEqual(both.map(x=>x.mode),['ordinary','scout_first']);
 assert.deepEqual(ordinary.criteria,scout.criteria);
 assert.equal(ordinary.criteria.minimumScore,80);
 for(const arm of both){
  assert.equal(arm.companies.status,'complete');
  assert.equal(arm.companies.results.length,2);
  assert.ok(arm.companies.progress.operations<=arm.criteria.budget);
  assert.ok(arm.companies.results.every(r=>r.score>=80&&r.quality&&r.matches.some(m=>m.url&&m.quote)));
  assert.ok(arm.assessed.includes('Excluded Contractor'));
  assert.ok(!arm.companies.results.some(r=>r.domain==='excluded.example'));
  assert.ok(arm.buyer.candidate.crmId);
  assert.equal(arm.buyer.candidate.domain,'anchor.example');
  assert.ok(['needs_review','complete'].includes(arm.buyer.status));
  assert.equal(arm.people[0]?.publicEmail,'rl@anchor.example');
  assert.equal(arm.people[0]?.publicEmailUrl,'https://anchor.example/kontakt/');
  assert.equal(arm.people[0]?.title,'Indkøbschef');
  assert.deepEqual(arm.paidOrDelivery,[0,0,0]);
  assert.deepEqual(arm.unexpectedRequests,[]);
 }
 assert.ok(ordinary.companies.results.some(r=>r.domain==='ordinary.example'));
 assert.ok(scout.companies.results.some(r=>r.domain==='local.example'));
 assert.ok(scout.companies.receipts.some(r=>r.scout?.stage==='primary_search'));
 t.diagnostic(JSON.stringify(both.map(x=>({mode:x.mode,status:x.companies.status,
  operations:x.companies.progress.operations,qualified:x.companies.results.length,excludedLeak:0,
  buyer:x.buyer.status,publishedContact:x.people.length>0,hosted:false,paidCalls:0}))));
});


test('native Buyers keeps the foreign branch in source records but excludes it from both local shortlists',async t=>{
 const D=globalThis.LeadIntelDiscovery;
 for(const a of await runner.runScoutPair(t,'branch')){
  const c=a.buyer.candidate,profile={decisionMakers:['Head of Procurement']};
  assert.equal(c.market,'Denmark');
  const foreign=a.people.find(p=>p.name==='Diana West'),local=a.people.find(p=>p.name==='Robert Lund');
  assert.ok(foreign&&local,JSON.stringify(a.people.map(p=>[p.name,p.title])));
  assert.equal(foreign.buyerQualification.eligible,false);
  assert.match(foreign.buyerQualification.gaps.join(' '),/branch role.*target market/i);
  assert.equal(local.buyerQualification.eligible,true);
  const shortlist=D.rankedBuyerShortlist(a.people,profile,c).people;
  assert.ok(!shortlist.some(p=>p.id===foreign.id));
  assert.ok(shortlist.some(p=>p.id===local.id));
  assert.deepEqual(a.paidOrDelivery,[0,0,0]);
 }
});


test('native Scout saves fallback proof and cost separately without enlarging the Companies allowance',async t=>{
 const [ordinary,scout]=await runner.runScoutPair(t,'fallback');
 assert.equal(ordinary.companies.progress.scoutFallback,undefined);
 assert.deepEqual(scout.companies.progress.scoutFallback,{attempted:1,recovered:1,reportedCredits:2,unreportedAttempts:0,matchesWithRecoveredProof:1});
 assert.equal(scout.companies.progress.allowance,ordinary.companies.progress.allowance);
 assert.equal(scout.companies.progress.operations,ordinary.companies.progress.operations);
 assert.deepEqual(scout.paidOrDelivery,[0,0,0]);
});


test('native Scout seed response carries scoped search routing through scheduler and Buyer handoff',async t=>{
 const [ordinary,scout]=await runner.runScoutPair(t,'route');
 assert.ok(scout.companies.receipts.some(r=>r.scout?.stage==='primary_search'));
 assert.ok(!ordinary.companies.receipts.some(r=>r.scout?.stage==='primary_search'));
 for(const a of [ordinary,scout]){
  assert.equal(a.companies.progress.operations,10);
  assert.equal(a.buyer.candidate.domain,'anchor.example');
  assert.deepEqual(a.paidOrDelivery,[0,0,0]);
  assert.deepEqual(a.unexpectedRequests,[]);
 }
});
