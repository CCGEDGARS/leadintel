import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {SCHEDULED_TASKS} from '../src/operational-observability.js';
import {WATCHED_TASKS,evaluateProductionWatch,renderSummary,wranglerRows,SCHEDULER_SQL,STUCK_SQL} from '../../scripts/production-watch.mjs';

const now=Date.parse('2026-12-08T12:00:00Z');
const at=minutesAgo=>new Date(now-minutesAgo*60000).toISOString().replace('T',' ').replace(/\.\d+Z$/,'');
const healthy=()=>Object.entries(WATCHED_TASKS).map(([task,cadence])=>({task,last_seen:at(cadence===60?1:30),last_ok:at(cadence===60?1:30),last_finished:at(cadence===60?1:30),failed_1h:0,finished_1h:cadence===60?60:1,failed_3h:0,finished_3h:cadence===60?180:3}));

test('watched tasks stay in step with the scheduled tasks the Worker records',()=>{
  assert.deepEqual(WATCHED_TASKS,SCHEDULED_TASKS);
});

test('a healthy scheduler and no stuck sends is ok',()=>{
  const result=evaluateProductionWatch({scheduler:healthy(),stuck:{gmail_stuck:0,microsoft_stuck:0,queue_stuck:0}},{now});
  assert.equal(result.status,'ok');assert.deepEqual(result.findings,[]);
  assert.match(renderSummary(result),/All scheduled tasks are running/);
});

test('no receipts at all means the cron triggers stopped',()=>{
  const result=evaluateProductionWatch({scheduler:[],stuck:{}},{now});
  assert.equal(result.status,'critical');assert.equal(result.findings[0].code,'scheduler_silent');
});

test('a minute task that has not run for 20 minutes is stale, and so is the whole scheduler',()=>{
  const rows=healthy().map(row=>({...row,last_seen:at(row.task==='company_lists'?20:20)}));
  const result=evaluateProductionWatch({scheduler:rows},{now});
  assert.ok(result.findings.some(f=>f.code==='scheduler_silent'));
  assert.equal(result.tasks.company_lists.state,'stale');
});

test('one stale task is a warning, not an outage',()=>{
  const rows=healthy().map(row=>row.task==='buyer_research'?{...row,last_seen:at(25)}:row);
  const result=evaluateProductionWatch({scheduler:rows},{now});
  assert.equal(result.status,'warning');assert.equal(result.tasks.buyer_research.state,'stale');
});

test('a minute task where every run failed is critical; a single failure is not',()=>{
  const failing=healthy().map(row=>row.task==='company_lists'?{...row,failed_1h:40,finished_1h:40}:row);
  assert.equal(evaluateProductionWatch({scheduler:failing},{now}).tasks.company_lists.state,'failing');
  const once=healthy().map(row=>row.task==='company_lists'?{...row,failed_1h:1,finished_1h:1}:row);
  assert.equal(evaluateProductionWatch({scheduler:once},{now}).status,'ok');
});

test('half the minute runs failing is degraded',()=>{
  const rows=healthy().map(row=>row.task==='buyer_research'?{...row,failed_1h:30,finished_1h:60}:row);
  const result=evaluateProductionWatch({scheduler:rows},{now});
  assert.equal(result.tasks.buyer_research.state,'degraded');assert.equal(result.status,'warning');
});

test('hourly tasks: every run in 3 hours failing is critical',()=>{
  const rows=healthy().map(row=>row.task==='outreach_delivery'?{...row,failed_3h:3,finished_3h:3}:row);
  const result=evaluateProductionWatch({scheduler:rows},{now});
  assert.equal(result.tasks.outreach_delivery.state,'failing');assert.equal(result.status,'critical');
});

test('a send stuck in "sending" is critical and warns against a blind retry',()=>{
  const result=evaluateProductionWatch({scheduler:healthy(),stuck:{gmail_stuck:2}},{now});
  assert.equal(result.status,'critical');
  assert.match(result.findings[0].message,/may already have gone out/);
});

test('reads wrangler --json output and refuses a failed answer',()=>{
  assert.deepEqual(wranglerRows(JSON.stringify([{results:[{a:1}],success:true}])),[{a:1}]);
  assert.throws(()=>wranglerRows(JSON.stringify([{success:false}])));
});

test('the watch only reads: no write statements and no customer columns',()=>{
  for(const sql of [SCHEDULER_SQL,STUCK_SQL]){
    assert.doesNotMatch(sql,/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)\b/i);
    assert.doesNotMatch(sql,/workspace_id\s*(=|,)|recipient|subject|body|email_address/i);
  }
});

test('production Worker sends its logs to Cloudflare Workers Logs',()=>{
  const wrangler=fs.readFileSync(new URL('../wrangler.toml',import.meta.url),'utf8');
  assert.match(wrangler,/\[observability\]\s*\nenabled\s*=\s*true/);
});

test('a task that keeps starting but never finishes is not reported healthy',()=>{
  const rows=healthy().map(row=>row.task==='company_lists'?{...row,last_finished:at(45),finished_1h:0}:row);
  const result=evaluateProductionWatch({scheduler:rows},{now});
  assert.equal(result.tasks.company_lists.state,'not_finishing');assert.equal(result.status,'critical');
  const never=healthy().map(row=>row.task==='outreach_delivery'?{...row,last_finished:null,last_ok:null,finished_3h:0}:row);
  assert.equal(evaluateProductionWatch({scheduler:never},{now}).tasks.outreach_delivery.state,'not_finishing');
});

test('a task with no receipts while others run is reported, so the alert cannot close on it',()=>{
  const rows=healthy().filter(row=>row.task!=='source_health');
  const result=evaluateProductionWatch({scheduler:rows},{now});
  assert.equal(result.tasks.source_health.state,'missing');assert.notEqual(result.status,'ok');
  assert.ok(result.findings.some(f=>f.code==='task_missing'&&f.task==='source_health'));
});
