import test from 'node:test';import assert from 'node:assert/strict';
import app from '../src/app.js';
const env={DB:{prepare(){return {bind(){return this;},async run(){return {meta:{changes:0}};},async first(){return null;},async all(){return {results:[]};}};},async batch(){return [];}}};
const minute=async runBuyerResearchJobs=>{const waits=[];const jobs=new Proxy({runBuyerResearchJobs},{get:(target,key)=>target[key]||(async()=>[])});await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},env,{waitUntil:p=>waits.push(p)},jobs);return Promise.allSettled(waits);};

test('the minute cron works Find buyers jobs in two lanes at the same time, on one shared budget',async()=>{
  let active=0,peak=0;const budgets=new Set(),limits=[],repairs=[];
  await minute(async(laneEnv,options)=>{budgets.add(laneEnv.bookInvocationBudget);limits.push(options.maxJobs);repairs.push(options.recover!==false);active++;peak=Math.max(peak,active);await new Promise(resolve=>setTimeout(resolve,20));active--;return [{status:'queued'}];});
  assert.equal(peak,2);assert.equal(budgets.size,1);assert.ok([...budgets][0]);
  // Each lane keeps the runner's own default of two jobs in a row.
  assert.deepEqual(limits,[undefined,undefined]);
  // Only the first lane repairs interrupted jobs, so one saved request is never requeued twice.
  assert.deepEqual(repairs,[true,false]);
});

test('one failing lane does not discard the other lane',async()=>{
  let calls=0,finished=0;
  await minute(async()=>{if(++calls===1)throw Error('lane failed');await new Promise(resolve=>setTimeout(resolve,10));finished++;return [{status:'queued'}];});
  assert.equal(calls,2);assert.equal(finished,1);
});
