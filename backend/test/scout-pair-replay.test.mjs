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
  assert.equal(arm.scoped,arm.mode==='scout_first');
  if(arm.scoped){
   assert.equal(arm.people[0]?.publicEmail,'rl@anchor.example');
   assert.equal(arm.people[0]?.publicEmailUrl,'https://anchor.example/kontakt/');
   assert.equal(arm.people[0]?.title,'Indkøbschef');
  }else assert.equal(arm.people.some(p=>p.publicEmail==='rl@anchor.example'),false,'ordinary reader does not parse the alternate layout');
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


test('scoped Buyers keeps the foreign branch only in source records in the primary and recovery paths',async t=>{
 const D=globalThis.LeadIntelDiscovery;
 for(const a of await runner.runScopedScoutPair(t,'branch')){
  const c=a.buyer.candidate,profile={decisionMakers:['Head of Procurement']};
  assert.equal(c.market,'Denmark');
  const foreign=a.people.find(p=>p.name==='Diana West'),local=a.people.find(p=>p.name==='Robert Lund');
  assert.equal(a.scoped,true);
  assert.ok(a.branchRead>0);assert.equal(foreign,undefined);
  assert.ok(local,JSON.stringify(a.people.map(p=>[p.name,p.title])));
  assert.equal(local.buyerQualification.eligible,true);
  const shortlist=D.rankedBuyerShortlist(a.people,profile,c).people;
  assert.ok(!shortlist.some(p=>p.name==='Diana West'));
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
  // 10 until 22 Dec 2026, plus one Danish register status check per assessed company (CPH Steel kept while bankrupt).
  assert.equal(a.companies.progress.operations,12);
  assert.equal(a.buyer.candidate.domain,'anchor.example');
  assert.deepEqual(a.paidOrDelivery,[0,0,0]);
  assert.deepEqual(a.unexpectedRequests,[]);
 }
});

for(const lanes of [1,8]) for(const probe of ['capped-recovery','unreadable-recovery']) test('Scout starts ordinary recovery before weak hits exhaust a fixed allowance, lanes='+lanes+' '+probe,async t=>{
 const [ordinary,scout]=await runner.runScoutPair(t,probe,{lanes});
 assert.equal(scout.criteria.budget,18);
 assert.ok(scout.companies.progress.operations<=18);
 assert.equal(scout.searches.length,2,'One local search and one ordinary search, not an extra retry');
 assert.equal(scout.companies.receipts.filter(r=>r.scout?.stage==='ordinary_recovery').length,1);
 assert.deepEqual(scout.companies.results.map(x=>x.domain).sort(),ordinary.companies.results.map(x=>x.domain).sort());
 assert.equal(scout.buyer.candidate.domain,'anchor.example');
 assert.deepEqual(scout.paidOrDelivery,[0,0,0]);
 t.diagnostic(JSON.stringify({scout:scout.companies.progress.operations,ordinary:ordinary.companies.progress.operations,qualified:scout.companies.results.length,buyer:scout.buyer.status}));
});

test('an empty early ordinary plan leaves Scout’s queued publishers available',async t=>{
 const [,scout]=await runner.runScoutPair(t,'empty-recovery');
 assert.equal(scout.searches.length,1,'Empty fallback is not dispatched or retried');
 assert.ok(scout.companies.receipts.some(r=>r.scout?.stage==='ordinary_recovery'));
 assert.deepEqual(scout.companies.results.map(x=>x.domain).sort(),['anchor.example','local.example']);
 assert.ok(scout.companies.progress.operations<=18);
 assert.deepEqual(scout.paidOrDelivery,[0,0,0]);
});

for(const lanes of [1,8]) test('linked but unqualified pages cannot starve Scout recovery, lanes='+lanes,async t=>{
 const [ordinary,scout]=await runner.runScoutPair(t,'linked-recovery',{lanes});
 assert.equal(scout.criteria.budget,30);
 assert.equal(ordinary.searches.length,1);
 assert.equal(scout.searches.length,2,'Scout seed and one ordinary search');
 const dispatch=scout.companies.receipts.filter(r=>r.operation==='search')[1];
 assert.equal(dispatch.status,'complete');
 assert.ok(scout.companies.receipts.filter(r=>r.operation==='page_read'&&r.id<dispatch.id).length<8,
  'Dispatch while the first-party reader still has capacity');
 assert.deepEqual(scout.companies.results.map(result=>result.domain).sort(),ordinary.companies.results.map(result=>result.domain).sort());
 assert.equal(scout.buyer.candidate.domain,'anchor.example');
 assert.deepEqual(scout.paidOrDelivery,[0,0,0]);
 assert.deepEqual(scout.unexpectedRequests,[]);
 assert.ok(scout.companies.progress.operations<=30);
 t.diagnostic(JSON.stringify({scout:scout.companies.progress.operations,qualified:scout.companies.results.length,buyer:scout.buyer.status}));
});

for(const lanes of [1,8]) test('Scout preserves the first match and uses bounded fallback for the remaining target, lanes='+lanes,async t=>{
 const [ordinary,scout]=await runner.runScoutPair(t,'partial-recovery',{lanes});
 assert.equal(scout.criteria.budget,30);
 assert.equal(ordinary.searches.length,1);
 assert.equal(scout.searches.length,2);
 const recovery=scout.companies.receipts.find(r=>r.scout?.stage==='ordinary_recovery');
 assert.equal(recovery?.scout.remaining,1,'Recovery must occur after retaining the first company');
 assert.deepEqual(scout.companies.results.map(r=>r.domain).sort(),['anchor.example','ordinary.example']);
 assert.equal(scout.buyer.candidate.domain,'anchor.example');
 assert.equal(scout.buyer.status,'needs_review');
 assert.ok(scout.companies.progress.operations<=30);
 assert.deepEqual(scout.paidOrDelivery,[0,0,0]);
 assert.deepEqual(scout.unexpectedRequests,[]);
 t.diagnostic(JSON.stringify({scout:scout.companies.progress.operations,qualified:scout.companies.results.length,buyer:scout.buyer.status}));
});

test('the native comparison adapter exercises distinct configured search routes before point-of-use evidence',async t=>{
 const [ordinary,scout]=await runner.runScoutPair(t,'native-provider-route',{lanes:1});
 assert.deepEqual(ordinary.providerCalls,['firecrawl']);
 assert.deepEqual(scout.providerCalls,['openai']);
 assert.equal(scout.audit.receipts[0].billing,'recorded');
 assert.equal(scout.audit.receipts[0].tools,1);
 assert.equal(scout.audit.receipts[0].micros,10550);
 assert.equal(scout.audit.receipts[0].cacheWriteEstimated,true);
 assert.deepEqual(ordinary.companies.results.map(r=>r.domain).sort(),['anchor.example','ordinary.example']);
 assert.deepEqual(scout.companies.results.map(r=>r.domain).sort(),['anchor.example','local.example']);
 for(const arm of [ordinary,scout]){
  assert.equal(arm.buyer.candidate.domain,'anchor.example');
  assert.equal(arm.searches.length,1);
  assert.deepEqual(arm.unexpectedRequests,[]);
  assert.deepEqual(arm.paidOrDelivery,[0,0,0]);
 }
});

test('conflicting handoff URL and ordinary metered history cannot supply a new free Scout pass',async t=>{
 const [,scout]=await runner.runScoutPair(t,undefined,{checkScope:true});
 assert.ok(scout.scoped);assert.deepEqual(scout.paidOrDelivery,[0,0,0]);
});
