import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {getResearchCosts} from '../src/research-costs.js';
import {compactBuyerCheckpoint} from '../src/buyer-checkpoint.js';

const period={start:'2026-04-01',end:'2026-05-01'};
const measured=value=>({value,status:'measured'}), estimate=value=>({value,status:'estimated'}), unknown={value:null,status:'unknown'};
function fixture(t){
  const sql=new DatabaseSync(':memory:');
  t.after(()=>sql.close());
  sql.exec(`CREATE TABLE company_lists(id TEXT PRIMARY KEY,workspace_id TEXT,status TEXT,created_at TEXT,state_json TEXT);
    CREATE TABLE buyer_research_jobs(id TEXT PRIMARY KEY,workspace_id TEXT,status TEXT,created_at TEXT,input_json TEXT,result_json TEXT);
    CREATE TABLE buyer_research_credits(job_id TEXT,window_started_at TEXT,reported INTEGER,unreported_estimate INTEGER,requests INTEGER,unreported_requests INTEGER);`);
  const db={prepare(q){const s=sql.prepare(q);return {bind(...args){return {first:()=>s.get(...args),all:()=>({results:s.all(...args)})}}}}};
  const list=(id,state,w='one',date='2026-04-06')=>sql.prepare('INSERT INTO company_lists VALUES(?,?,?,?,?)').run(id,w,'complete',date,JSON.stringify(state));
  const buyer=(id,input,result,w='one')=>sql.prepare('INSERT INTO buyer_research_jobs VALUES(?,?,?,?,?,?)').run(id,w,'complete','2026-04-07',JSON.stringify(input),compactBuyerCheckpoint(JSON.stringify(result)));
  const credits=(...args)=>sql.prepare('INSERT INTO buyer_research_credits VALUES(?,?,?,?,?,?)').run(...args);
  const read=async options=>(await getResearchCosts(db,'one',period,options)).bySearch;
  return {list,buyer,credits,read,sql};
}

test('list reasoning ledger includes search fees and recovery reads never count twice',async t=>{
  const {list,read}=fixture(t);
  list('harbour',{results:[{domain:'a.example'},{domain:'b.example'}],reasoningSpend:{used:360000,limit:5000000},
    modelUse:{'anthropic:model':{calls:3}},scoutFallback:{attempted:1,reportedCredits:1,unreportedAttempts:0},
    scoutAudit:{receipts:[{provider:'openai',id:'ai',billing:'recorded',micros:120000},
      {provider:'firecrawl',id:'r',stage:'recovery_read',billing:'recorded',credits:1},
      {provider:'firecrawl',id:'s',stage:'firecrawl_recovery',billing:'recorded',credits:2}]}});
  const [r]=(await read()).rows;
  assert.deepEqual(r.aiUsdMicros,estimate(360000));
  assert.deepEqual(r.outputs,measured(2));
  assert.deepEqual(r.aiUsdMicrosPerOutput,estimate(180000));
  assert.deepEqual(r.firecrawlCredits,measured(3));
  assert.deepEqual(r.firecrawlCreditsPerOutput,measured(1.5));
  assert.deepEqual(r.providers.find(x=>x.provider==='anthropic').uses,measured(3));
  assert.deepEqual(r.allInUsdMicrosPerOutput,unknown);
});

test('buyer windows add once, estimated usage is split, packed results exclude prior and duplicate IDs',async t=>{
  const {buyer,credits,read}=fixture(t);
  const old={id:'prior'},fresh={id:'fresh'};
  buyer('crew',{aiSpendMicros:22000,candidate:{people:[old]}},{people:[old,fresh,fresh],private:'hidden'.repeat(10000),
    publicResearch:{accountability:{tools:[{provider:'apollo',attempted:2,reason:'hidden'}]}}});
  credits('crew','a',2,0,1,0);credits('crew','b',3,2,2,1);
  const [r]=(await read()).rows;
  assert.deepEqual(r.outputs,estimate(1));
  assert.deepEqual(r.aiUsdMicrosPerOutput,estimate(22000));
  assert.deepEqual(r.firecrawlReported,measured(5));
  assert.deepEqual(r.firecrawlCredits,estimate(7));
  assert.deepEqual(r.firecrawlCreditsPerOutput,estimate(7));
  assert.deepEqual(r.providers.find(x=>x.provider==='apollo').uses,measured(2));
  assert.doesNotMatch(JSON.stringify(r),/hidden|prior|fresh/);
});

test('missing spend, zero outputs and old unpriced requests do not become free outcomes',async t=>{
  const {buyer,credits,list,read}=fixture(t);
  buyer('empty',{candidate:{people:[]}},{people:[]});
  credits('empty','old',0,0,1,1);
  list('legacy',{results:[],scoutAudit:{receipts:[{provider:'firecrawl',billing:'unknown',credits:0}]}});
  for(const r of (await read()).rows){
    for(const k of ['aiUsdMicros','aiUsdMicrosPerOutput','firecrawlCredits','firecrawlCreditsPerOutput'])assert.deepEqual(r[k],unknown);
    assert.equal(r.outputs.value,0);
  }
});

test('workspace, date and stable pages isolate jobs without exposing provider payloads',async t=>{
  const {list,buyer,read}=fixture(t);
  list('foreign',{},'two');buyer('outsider',{}, {},'two');list('late',{},'one',period.end);
  for(let i=0;i<13;i++)list('search-'+i,{results:[],secret:'private'});
  const first=await read(),second=await read({before:first.next});
  assert.ok(first.next);
  const rows=[...first.rows,...second.rows];
  assert.equal(new Set(rows.map(r=>r.id)).size,13);
  assert.equal(rows.length,13);
  assert.doesNotMatch(JSON.stringify(rows),/foreign|outsider|late|private/);
});

test('conflicting duplicate receipts, partial fallback and damaged checkpoints stay unknown',async t=>{
  const {list,buyer,read}=fixture(t);
  const receipt={provider:'firecrawl',stage:'firecrawl_recovery',billing:'recorded',requestId:'same',credits:2};
  list('repeat',{results:[{}],scoutAudit:{receipts:[receipt,receipt]}});
  list('bad',{scoutAudit:{receipts:[receipt,{...receipt,credits:1}]}});
  list('partial',{scoutFallback:{attempted:2,reportedCredits:3,unreportedAttempts:1}});
  buyer('damaged',{}, {format:'buyer-checkpoint-v1',snapshot:{}});
  const rows=(await read()).rows;
  assert.deepEqual(rows.find(r=>r.id==='repeat').firecrawlCredits,measured(2));
  for(const r of rows.filter(r=>r.id!=='repeat'))assert.deepEqual(r.firecrawlCredits,unknown);
  assert.deepEqual(rows.find(r=>r.id==='damaged').outputs,unknown);
});

test('missing optional tables leave other search families readable',async t=>{
  const {list,read,sql}=fixture(t);
  list('safe',{results:[],reasoningSpend:{used:0}});
  sql.exec('DROP TABLE buyer_research_jobs');
  const r=await read();
  assert.equal(r.rows[0].id,'safe');
  assert.ok(r.unavailable.includes('buyers'));
  assert.deepEqual(r.rows[0].firecrawlCredits,unknown);
});

test('ordinary lists use retained Firecrawl events only when complete and keep measured zero distinct',async t=>{
  const {list,read}=fixture(t);
  const receipts=[{providers:[{provider:'firecrawl',sent:true,reportedCredits:2},{provider:'browser',status:'succeeded'}]}];
  list('ordinary',{receipts,operations:1});
  list('truncated',{receipts,operations:8});
  list('free',{receipts:[{providers:[{provider:'firecrawl',sent:true,reportedCredits:0}]}],operations:1});
  const rows=(await read()).rows;
  assert.deepEqual(rows.find(r=>r.id==='ordinary').firecrawlCredits,measured(2));
  assert.deepEqual(rows.find(r=>r.id==='truncated').firecrawlCredits,unknown);
  assert.deepEqual(rows.find(r=>r.id==='free').firecrawlCredits,measured(0));
});
