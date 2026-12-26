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

// 25 Dec 2026, 00:01: three new hourly tasks were reported as hanging seconds after their very first start; all finished.
test('a task that started for the first time moments ago is not reported as hanging; one that never finished for hours is',()=>{
  const first=minutes=>healthy().map(row=>row.task==='company_own_pages'?{...row,first_seen:at(minutes),last_seen:at(1),last_finished:null,last_ok:null,finished_3h:0}:row);
  const fresh=evaluateProductionWatch({scheduler:first(1)},{now});
  assert.equal(fresh.tasks.company_own_pages.state,'first_run');assert.equal(fresh.status,'ok');
  assert.equal(evaluateProductionWatch({scheduler:first(200)},{now}).tasks.company_own_pages.state,'not_finishing');
});

test('a task with no receipts while others run is reported, so the alert cannot close on it',()=>{
  const rows=healthy().filter(row=>row.task!=='source_health');
  const result=evaluateProductionWatch({scheduler:rows},{now});
  assert.equal(result.tasks.source_health.state,'missing');assert.notEqual(result.status,'ok');
  assert.ok(result.findings.some(f=>f.code==='task_missing'&&f.task==='source_health'));
});

// 11 Dec 2026: GitHub ran the scheduled watch only 1-2 times a day, so the Worker now runs it every hour and writes
// what it finds to the owner error log (platform_errors), at most once per finding every 6 hours.
import {runProductionWatch} from '../src/production-watch.js';
import {storageDb} from './workspace-storage-fixture.mjs';
import app from '../src/app.js';

const receipt=(DB,task,outcome,minutesAgo)=>DB.raw.prepare("INSERT INTO audit_events(id,workspace_id,event_type,entity_type,entity_id,metadata_json,created_at) VALUES(?,NULL,'operations.scheduler',?,?,?,datetime('now',?))").run(crypto.randomUUID(),task,crypto.randomUUID(),JSON.stringify({outcome}),`-${minutesAgo} minutes`);
function scheduledDb({failing}={}){
 const DB=storageDb();
 for(const [task,cadence] of Object.entries(WATCHED_TASKS)){if(task==='production_watch')continue;for(let i=1;i<=6;i++)receipt(DB,task,task===failing?'failed':'completed',cadence===60?i:30);}
 return DB;
}

test('the hourly in-Worker watch logs a failing task for the owner once, and stays quiet when healthy',async()=>{
 const healthyDb=scheduledDb();
 assert.deepEqual(await runProductionWatch({DB:healthyDb}),{status:'completed',watch:'ok',findings:0,recorded:0});
 const DB=scheduledDb({failing:'company_lists'});
 const first=await runProductionWatch({DB});
 assert.equal(first.watch,'critical');assert.equal(first.recorded,1);
 const rows=DB.raw.prepare("SELECT source,category,error_code,route,message FROM platform_errors").all();
 assert.equal(rows.length,1);assert.deepEqual({...rows[0],message:undefined},{source:'scheduler',category:'production_watch',error_code:'task_failing',route:'company_lists',message:undefined});
 assert.match(rows[0].message,/company_lists: every run in the last hour failed/);
 assert.equal((await runProductionWatch({DB})).recorded,0,'the same finding is not logged again within 6 hours');
 assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM platform_errors").get().n,1);
});

test('the watch does not judge its own run, which is still in progress while it evaluates',async()=>{
 const DB=scheduledDb();receipt(DB,'production_watch','started',0);
 assert.equal((await runProductionWatch({DB})).watch,'ok');
});

test('the actual hourly cron runs the watch and records a receipt for it',async()=>{
 const DB=scheduledDb({failing:'website_contacts'}),pending=[],noop=async()=>({});
 const jobs=new Proxy({runProductionWatch},{get:(target,key)=>target[key]||noop});
 await app.scheduled({cron:'0 * * * *',scheduledTime:Date.now()},{DB},{waitUntil:p=>pending.push(p)},jobs);await Promise.allSettled(pending);
 assert.ok(DB.raw.prepare("SELECT COUNT(*) n FROM audit_events WHERE entity_type='production_watch' AND json_extract(metadata_json,'$.outcome')='completed'").get().n>=1);
 assert.equal(DB.raw.prepare("SELECT route FROM platform_errors WHERE category='production_watch'").get().route,'website_contacts');
});

// 26 Dec 2026: a workspace reached 73 of 100 MB unseen. At 80% of the allowance
// the hourly watch tells the owner once a day, with the numbers.
test('a workspace at 80% of its storage allowance is logged for the owner once a day; below the mark it is not',async()=>{
 const {recordStorageWarnings,STORAGE_WATCH_SQL}=await import('../src/production-watch.js');
 assert.doesNotMatch(STORAGE_WATCH_SQL,/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)\b/i);
 const DB=scheduledDb();
 DB.raw.prepare("INSERT OR IGNORE INTO workspace_storage_accounts(workspace_id) VALUES('storage-w1')").run();
 const set=bytes=>DB.raw.prepare("UPDATE workspace_storage_accounts SET records_bytes=? WHERE workspace_id='storage-w1'").run(bytes);
 const rows=()=>DB.raw.prepare("SELECT workspace_id,source,category,error_code,message FROM platform_errors WHERE category='storage_near_limit'").all();
 set(79_999_999);assert.equal(await recordStorageWarnings({DB}),0);assert.equal(rows().length,0);
 set(81_300_000);
 const run=await runProductionWatch({DB});assert.equal(run.storage,1);assert.equal(run.watch,'ok','the scheduler verdict is not changed by a storage warning');
 assert.deepEqual(rows().map(row=>({...row})),[{workspace_id:'storage-w1',source:'scheduler',category:'storage_near_limit',error_code:'over_80_percent',message:'Workspace storage is at 81% of its allowance: 81.3 of 100.0 MB. At 100% every save is refused.'}]);
 assert.equal(await recordStorageWarnings({DB}),0,'not repeated within a day');
 DB.raw.prepare("UPDATE platform_errors SET created_at=datetime('now','-25 hours') WHERE category='storage_near_limit'").run();
 assert.equal(await recordStorageWarnings({DB}),1,'repeated the next day while it lasts');
 // Storage Plus that is paid for moves the mark to 80% of 500 MB.
 DB.raw.prepare("DELETE FROM platform_errors").run();
 DB.raw.prepare("UPDATE workspace_storage_accounts SET plan_key='plus',paid_until=unixepoch()+86400 WHERE workspace_id='storage-w1'").run();
 assert.equal(await recordStorageWarnings({DB}),0);
});
