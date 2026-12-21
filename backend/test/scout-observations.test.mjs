import test from 'node:test';
import assert from 'node:assert/strict';
import {scoutObservation,scoutGap,summarizeScout} from '../src/scout-observations.js';
import {sourceKey,scoutSourceKey} from '../src/company-list-research.js';

test('alias comparison prevents repeat recovery reads and keeps path case and content selectors distinct',()=>{
 const first='https://www.maker.example/product/?utm_source=abc',same='https://maker.example/product';
 assert.equal(scoutSourceKey(first),scoutSourceKey(same));
 assert.notEqual(sourceKey(first),sourceKey(same));
 for(const path of ['/Product','/product?id=other','/product#/item/12'])assert.notEqual(scoutSourceKey(first),scoutSourceKey('https://maker.example'+path));
});
test('per-receipt diagnostics do not convert guesses to charges or change decisions',()=>{
 const ordinary={results:[]};summarizeScout(ordinary,3);assert.deepEqual(ordinary,{results:[]});
 const state={results:[{score:94}],scoutAudit:{receipts:[{id:'one',billing:'recorded',micros:123,usable:3,excludedRows:1},{id:'two',billing:'recorded',credits:2,usable:0},{id:'three',billing:'unknown',credits:50}],skips:[{reason:'duplicate_query'}]}};
 const task={scoutReceiptId:'one',page:{}};
 for(const k of ['reads','kept','duplicateSources'])scoutObservation(state,task,k);
 scoutGap(state,task,'rejected','excluded');
 scoutGap(state,task,'needs_evidence','wrong_market');
 scoutGap(state,{scoutReceiptId:'one'},'needs_evidence','');
 summarizeScout(state,3);
 const a=state.scoutAudit.summary;
 assert.equal(a.unfilled,2);assert.equal(a.unknown,1);
 for(const key of ['reads','kept','duplicateSources','duplicateQueries','wrongEvidence','weakEvidence','wastedReads','exclusions'])assert.equal(a[key],1,key);
 assert.equal(a.searchCreditsWithoutMatch,2);assert.equal(a.searchMicrosWithoutMatch,0);
 assert.deepEqual(state.results,[{score:94}]);
});

test('the public search history distinguishes discovery and recovery from extraction without exposing request IDs',async()=>{
 const {scoutRouteProgress}=await import('../src/scout-observations.js');
 assert.deepEqual(scoutRouteProgress({}),{});
 const rows=[
  {stage:'scout_discovery',provider:'openai',requestId:'do-not-return',query:'private',remaining:2,status:'succeeded',billing:'recorded',outcomes:{kept:1}},
  {stage:'firecrawl_recovery',provider:'firecrawl',remaining:1,status:'failed',billing:'unknown',credits:0},
  {stage:'recovery_read',provider:'firecrawl',credits:1},
 ];
 assert.deepEqual(scoutRouteProgress({scoutAudit:{receipts:rows}}),{scoutRoute:[
  {provider:'openai',remaining:2,kept:1,status:'succeeded'},
  {provider:'firecrawl',remaining:1,kept:0,status:'unknown'}
 ]});
});
