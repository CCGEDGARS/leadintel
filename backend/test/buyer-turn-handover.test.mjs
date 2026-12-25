import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';
import {runBuyerResearchLanes} from '../src/buyer-research-lanes.js';

// The jobs table as the scheduler sees it, on a clock the test moves. A turn takes the job when it is free and due.
function setup({status='running',leaseUntil=0,nextAt=0}={}){
  const sql=new DatabaseSync(':memory:');
  sql.exec("CREATE TABLE buyer_research_jobs(id TEXT,status TEXT,lease_until INTEGER,next_at INTEGER)");
  sql.prepare('INSERT INTO buyer_research_jobs VALUES(?,?,?,?)').run('job',status,leaseUntil,nextAt);
  let time=0;const turns=[],asked=[],events=[];
  const env={DB:{prepare:text=>{const statement=sql.prepare(text);let values=[];return {bind(...v){values=v;return this;},async first(){return statement.get(...values)||null;}};}}};
  const jobs={async runBuyerResearchJobs(_env,options){
    asked.push(options);
    const free=sql.prepare("UPDATE buyer_research_jobs SET status='running',lease_until=? WHERE status IN ('queued','running') AND lease_until<? AND next_at<=? RETURNING id").get(options.now+200000,options.now,options.now);
    if(!free)return [];
    turns.push(options.now);return [{id:free.id,status:'queued'}];
  }};
  const at=(ms,run)=>events.push({ms,run});
  const sleep=async ms=>{time+=ms;for(const event of events.filter(event=>event.ms<=time&&!event.done)){event.done=true;event.run(sql);}};
  return {sql,env,jobs,turns,asked,at,options:{clock:()=>time,sleep},time:()=>time};
}
const release=sql=>sql.exec("UPDATE buyer_research_jobs SET status='queued',lease_until=0");

test('a trigger that finds the search busy takes it over when the earlier turn ends, not a minute later',async()=>{
  const f=setup({leaseUntil:90000});f.at(11000,release);
  await runBuyerResearchLanes(f.jobs,f.env,0,f.options);
  assert.equal(f.turns.length,1);assert.ok(f.turns[0]>=11000&&f.turns[0]<=19000,String(f.turns[0]));
  // The new turn keeps the long slice; only the trigger's first question may repair interrupted jobs.
  assert.ok(f.asked.every(options=>options.fullWindowMs===170000));
  assert.equal(f.asked.filter(options=>options.recover!==false).length,1);
});

test('a search that was free when the trigger came gets one turn from it, as before',async()=>{
  const f=setup({status:'queued'}),run=f.jobs.runBuyerResearchJobs;
  f.jobs.runBuyerResearchJobs=async(...args)=>{const done=await run(...args);if(done.length)release(f.sql);return done;};
  let once=true;const claim=f.jobs.runBuyerResearchJobs;f.jobs.runBuyerResearchJobs=async(...args)=>{if(!once)return [];once=false;return claim(...args);};
  await runBuyerResearchLanes(f.jobs,f.env,1,f.options);
  assert.equal(f.asked.length,1);assert.equal(f.time(),0);
});

test('the wait ends before the next trigger, and at once when no search is left',async()=>{
  const busy=setup({leaseUntil:900000});await runBuyerResearchLanes(busy.jobs,busy.env,0,busy.options);
  assert.equal(busy.turns.length,0);assert.ok(busy.time()<=58000,String(busy.time()));
  const finished=setup({leaseUntil:90000});finished.at(4000,sql=>sql.exec("UPDATE buyer_research_jobs SET status='complete',lease_until=0"));
  await runBuyerResearchLanes(finished.jobs,finished.env,0,finished.options);
  assert.equal(finished.turns.length,0);assert.ok(finished.time()<=8000,String(finished.time()));
  const idle=setup({status:'complete'});await runBuyerResearchLanes(idle.jobs,idle.env,0,idle.options);
  assert.equal(idle.asked.length,2);assert.equal(idle.time(),0);
});

test('a search due in a few seconds is taken when it is due; an invocation with little allowance does not wait',async()=>{
  const due=setup({status:'queued',nextAt:15000});await runBuyerResearchLanes(due.jobs,due.env,1,due.options);
  assert.equal(due.turns.length,1);assert.ok(due.turns[0]>=15000&&due.turns[0]<=23000);
  const poor=setup({leaseUntil:90000});poor.env.bookInvocationBudget={hasRoom:()=>false};
  await runBuyerResearchLanes(poor.jobs,poor.env,0,poor.options);assert.equal(poor.time(),0);
});
