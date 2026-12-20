import test from 'node:test';
import assert from 'node:assert/strict';
import * as scout from '../src/scout-primary.js';

test('Scout completes in-flight evidence, then reads a new publisher before revisiting',()=>{
 const tasks=[{url:'https://one.no/service',depth:1},{url:'https://one.no/products'},{url:'https://two.no/'},{url:'https://three.no/',page:{}}];
 assert.equal(typeof scout.scoutPublisherOrder,'function');
 assert.deepEqual(scout.scoutPublisherOrder(tasks,new Set(['one.no']),url=>new URL(url).hostname).map(t=>t.url),[tasks[3].url,tasks[2].url,tasks[0].url,tasks[1].url]);
 assert.equal(tasks[0].depth,1);
});
test('a missing local factory directs one known link, not a generic contact or a foreign page',()=>{
 const a='https://one.no/';const urls=[a+'service',a+'kontakt',a+'produksjon#elementor-action%3Aopen','https://foreign.no/factory',a+'produksjon'];
 assert.equal(typeof scout.scoutGapLink,'function');
 assert.equal(scout.scoutGapLink(a,['Own manufacturing site in Norway not established.'],urls),a+'produksjon');
 assert.equal(scout.scoutGapLink(a,['No published buying intent.'],urls),'');
});
test('fallback recovery counts readable pages separately from charge receipts and retained company proof',()=>{
 assert.equal(typeof scout.scoutFallbackOutcome,'function');
 const trace=[{provider:'direct',status:'failed'},{provider:'firecrawl',status:'succeeded',sent:true,reportedCredits:2}];
 const bill=scout.scoutFallbackOutcome(trace);assert.deepEqual(bill,{attempted:1,recovered:1,reportedCredits:2,unreportedAttempts:0});
 assert.deepEqual(scout.scoutFallbackOutcome([{provider:'firecrawl',status:'failed',sent:false}]),null);
 assert.deepEqual(scout.scoutFallbackOutcome([{provider:'firecrawl',status:'failed',sent:true}]),{attempted:1,recovered:0,reportedCredits:0,unreportedAttempts:1});
 const url='https://one.no/factory',audit={reads:[{url,providers:trace}]};
 assert.equal(scout.scoutFallbackSupportsMatch({audit,commercialFit:{url:'https://one.no/contact'}}),false);
 assert.equal(scout.scoutFallbackSupportsMatch({audit,commercialFit:{url}}),true);
});
