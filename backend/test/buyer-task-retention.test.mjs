import test from 'node:test';
import assert from 'node:assert/strict';
import {storageDb} from './workspace-storage-fixture.mjs';
import {pruneSupersededBuyerTasks,restoreArchivedBuyerTasks,PRUNED_TASK_BODY,TASK_BODY_SQL} from '../src/buyer-task-retention.js';

function seed(DB){
 const job=(id,domain,status,phase)=>DB.raw.prepare("INSERT INTO buyer_research_jobs(id,workspace_id,requested_by,session_hash,domain,context_key,input_json,result_json,status,phase) VALUES(?,?,?,?,?,?,?,?,?,?)").run(id,'storage-w1','storage-owner','h',domain,'ctx','{}',JSON.stringify({people:[{name:'Kept Person'}]}),status,phase);
 const task=(jobId,key,kind,status='complete')=>DB.raw.prepare("INSERT INTO buyer_research_tasks(job_id,task_key,kind,status,result_json) VALUES(?,?,?,?,?)").run(jobId,key,kind,status,JSON.stringify({text:'x'.repeat(5000),extractedAt:new Date().toISOString()}));
 job('old','a.dk','complete','done');job('new','a.dk','complete','done');job('solo','b.dk','complete','done');job('older-b','b.dk','complete','done');
 // b.dk's newest is running, so older-b is not yet replaced by a finished run.
 DB.raw.prepare("UPDATE buyer_research_jobs SET status='running',phase='contacts' WHERE id='solo'").run();
 DB.raw.prepare("UPDATE buyer_research_jobs SET updated_at=datetime('now','-2 days')").run();
 job('stale','c.dk','complete','done');DB.raw.prepare("UPDATE buyer_research_jobs SET updated_at=datetime('now','-40 days') WHERE id='stale'").run();task('stale','r3','read');
 task('old','r1','read');task('old','s1','search');task('old','i1','independent');task('old','f1','read','failed');
 task('new','r1','read');task('older-b','r2','read');
}
const body=(DB,job,key)=>DB.raw.prepare('SELECT result_json FROM buyer_research_tasks WHERE job_id=? AND task_key=?').get(job,key).result_json;
const used=DB=>DB.raw.prepare("SELECT records_bytes FROM workspace_storage_accounts WHERE workspace_id='storage-w1'").get().records_bytes;

test('only page/search bodies of runs replaced by a newer finished run are trimmed, with a recoverable archive',async()=>{
 const DB=storageDb();seed(DB);const before=used(DB);
 const result=await pruneSupersededBuyerTasks({DB});
 assert.equal(result.pruned,3);assert.equal(body(DB,'stale','r3'),PRUNED_TASK_BODY,'idle beyond 30 days');
 assert.equal(body(DB,'old','r1'),PRUNED_TASK_BODY);assert.equal(body(DB,'old','s1'),PRUNED_TASK_BODY);
 assert.notEqual(body(DB,'old','i1'),PRUNED_TASK_BODY,'independent tasks kept');
 assert.notEqual(body(DB,'new','r1'),PRUNED_TASK_BODY,'latest run kept');
 assert.notEqual(body(DB,'older-b','r2'),PRUNED_TASK_BODY,'not replaced by a finished run');
 assert.match(DB.raw.prepare("SELECT result_json FROM buyer_research_jobs WHERE id='old'").get().result_json,/Kept Person/,'people stay');
 assert.ok(used(DB)<before-9000,'quota usage drops');
 assert.equal(DB.raw.prepare('SELECT count(*) n FROM buyer_research_task_archive').get().n,3);
 assert.equal((await pruneSupersededBuyerTasks({DB})).pruned,0,'idempotent');
 const restored=await restoreArchivedBuyerTasks({DB},'storage-w1');
 assert.equal(restored.restored,3);assert.match(body(DB,'old','r1'),/extractedAt/);
});

test('a replaced run touched in the last day is left alone',async()=>{
 const DB=storageDb();seed(DB);DB.raw.prepare("UPDATE buyer_research_jobs SET updated_at=CURRENT_TIMESTAMP WHERE id='old'").run();
 await pruneSupersededBuyerTasks({DB});
 assert.notEqual(body(DB,'old','r1'),PRUNED_TASK_BODY);
});

test('storage summary groups usage by area and reports growth per run and cleaned bytes',async()=>{
 const {storageSummary}=await import('../src/storage-breakdown.js');
 const DB=storageDb();seed(DB);await pruneSupersededBuyerTasks({DB});
 const used=DB.raw.prepare("SELECT records_bytes FROM workspace_storage_accounts WHERE workspace_id='storage-w1'").get().records_bytes;
 const summary=await storageSummary({DB},'storage-w1',used);
 const find=summary.areas.find(a=>a.key==='find_buyers');
 assert.ok(find&&find.bytes>0);assert.equal(summary.areas.reduce((s,a)=>s+a.bytes,0),used,'areas add up to the meter');
 assert.ok(summary.find_buyers_runs_sampled>=3);assert.ok(summary.find_buyers_per_run_bytes>0);
 assert.ok(summary.cleaned_last_30_days_bytes>=15000);assert.match(summary.retention,/latest run per company/);assert.match(summary.retention,/canceled/);
});

test('canceled runs after 1 day and stopped runs after 7 days are archived; active and fresh runs are not',async()=>{
 const DB=storageDb();
 const job=(id,domain,status,phase,age)=>{DB.raw.prepare("INSERT INTO buyer_research_jobs(id,workspace_id,requested_by,session_hash,domain,context_key,input_json,result_json,status,phase) VALUES(?,?,?,?,?,?,?,?,?,?)").run(id,'storage-w1','storage-owner','h',domain,'ctx','{}',JSON.stringify({people:[{name:'Kept '+id,source:'https://'+domain}]}),status,phase);DB.raw.prepare(`UPDATE buyer_research_jobs SET updated_at=datetime('now','-${age}') WHERE id=?`).run(id);DB.raw.prepare("INSERT INTO buyer_research_tasks(job_id,task_key,kind,status,result_json) VALUES(?,?,?,?,?)").run(id,'r','read','complete',JSON.stringify({text:'y'.repeat(4000)}));};
 job('canceled-old','a.dk','canceled','dossier','2 days');
 job('canceled-fresh','b.dk','canceled','dossier','2 hours');
 job('stopped-old','c.dk','needs_review','contacts','8 days');
 job('stopped-recent','d.dk','needs_review','contacts','3 days');
 job('finished-latest','e.dk','needs_review','done','8 days');
 job('queued-old','f.dk','queued','contacts','20 days');
 job('running-old','g.dk','running','dossier','20 days');
 await pruneSupersededBuyerTasks({DB});
 assert.equal(body(DB,'canceled-old','r'),PRUNED_TASK_BODY);
 assert.equal(body(DB,'stopped-old','r'),PRUNED_TASK_BODY);
 for(const kept of ['canceled-fresh','stopped-recent','finished-latest','queued-old','running-old'])assert.notEqual(body(DB,kept,'r'),PRUNED_TASK_BODY,kept+' kept');
 assert.match(DB.raw.prepare("SELECT result_json FROM buyer_research_jobs WHERE id='stopped-old'").get().result_json,/Kept stopped-old/,'people and sources stay');
 const archived=DB.raw.prepare("SELECT result_json FROM buyer_research_task_archive WHERE job_id='stopped-old'").get();assert.match(archived.result_json,/yyyy/,'backup holds the full body');
 assert.equal((await restoreArchivedBuyerTasks({DB},'storage-w1')).restored,2);assert.match(body(DB,'stopped-old','r'),/yyyy/);
});

test('cross-job reuse readers still see an archived page body',async()=>{
 const DB=storageDb();seed(DB);await pruneSupersededBuyerTasks({DB});
 assert.equal(body(DB,'old','r1'),PRUNED_TASK_BODY);
 const row=DB.raw.prepare(`SELECT ${TASK_BODY_SQL} result_json FROM buyer_research_tasks t WHERE t.job_id='old' AND t.task_key='r1'`).get();
 assert.match(row.result_json,/extractedAt/);
 const kept=DB.raw.prepare(`SELECT ${TASK_BODY_SQL} result_json FROM buyer_research_tasks t WHERE t.job_id='new' AND t.task_key='r1'`).get();
 assert.match(kept.result_json,/extractedAt/);
});

test('finished runs idle for a day are packed without losing a byte; active, fresh and small runs are left alone',async()=>{
 const {packFinishedBuyerResults}=await import('../src/buyer-task-retention.js');
 const {readBuyerCheckpoint}=await import('../src/buyer-checkpoint.js');
 const DB=storageDb();
 const big=name=>JSON.stringify({domain:'a.dk',company:'A',people:[{id:'p1',name:name,title:'Indkøbschef',workEmail:'paid@a.dk',contactResearch:{policyVersion:3,identityKey:'k'}}],
  evidence:[{url:'https://a.dk/om-os',quote:'Kilde'}],buyerDiscovery:{companyDossier:{facts:Array.from({length:300},(_,i)=>({quote:'Stålkonstruktioner og montage. '.repeat(20),sourceUrl:'https://a.dk/om-os',page:i}))}}});
 const job=(id,status,result,age)=>{DB.raw.prepare("INSERT INTO buyer_research_jobs(id,workspace_id,requested_by,session_hash,domain,context_key,input_json,result_json,status,phase) VALUES(?,?,?,?,?,?,?,?,?,?)").run(id,'storage-w1','storage-owner','h','a.dk',id,'{}',result,status,'done');
  DB.raw.prepare("UPDATE buyer_research_jobs SET updated_at=datetime('now',?) WHERE id=?").run(age,id);};
 job('done-old','complete',big('Kept Person'),'-2 days');job('review-old','needs_review',big('Review Person'),'-3 days');
 job('running','running',big('Running Person'),'-2 days');job('fresh','complete',big('Fresh Person'),'-2 hours');job('small','complete',JSON.stringify({people:[{id:'s'}]}),'-2 days');
 const text=id=>DB.raw.prepare('SELECT result_json,revision FROM buyer_research_jobs WHERE id=?').get(id);
 const original={old:text('done-old'),running:text('running').result_json,fresh:text('fresh').result_json,small:text('small').result_json},before=used(DB);
 const result=await packFinishedBuyerResults({DB});
 assert.equal(result.packed,2);
 const packed=text('done-old');
 assert.match(packed.result_json,/^\{"format":"buyer-checkpoint-v1"/);assert.equal(packed.revision,original.old.revision,'revision untouched');
 assert.equal(JSON.stringify(readBuyerCheckpoint(packed.result_json)),original.old.result_json,'people, sources and paid contact restore exactly');
 assert.ok(packed.result_json.length<original.old.result_json.length/2,'at least halved');
 assert.equal(used(DB),before-result.freed,'the meter drops by exactly what was freed');
 assert.equal(text('running').result_json,original.running);assert.equal(text('fresh').result_json,original.fresh);assert.equal(text('small').result_json,original.small);
 assert.deepEqual(await packFinishedBuyerResults({DB}),{packed:0,freed:0},'idempotent');
});
