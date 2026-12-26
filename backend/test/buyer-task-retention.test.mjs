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

test('page/search bodies of every finished run idle for a day are moved to a recoverable archive',async()=>{
 const DB=storageDb();seed(DB);const before=used(DB);
 const result=await pruneSupersededBuyerTasks({DB});
 assert.equal(result.pruned,5);assert.equal(body(DB,'stale','r3'),PRUNED_TASK_BODY,'idle beyond 30 days');
 assert.equal(body(DB,'old','r1'),PRUNED_TASK_BODY);assert.equal(body(DB,'old','s1'),PRUNED_TASK_BODY);
 assert.notEqual(body(DB,'old','i1'),PRUNED_TASK_BODY,'independent tasks kept');
 assert.equal(body(DB,'new','r1'),PRUNED_TASK_BODY,'the newest finished run is moved too (26 Dec 2026)');
 assert.equal(body(DB,'older-b','r2'),PRUNED_TASK_BODY,'finished, whatever the newer run does');
 assert.match(DB.raw.prepare("SELECT result_json FROM buyer_research_task_archive WHERE job_id='new' AND task_key='r1'").get().result_json,/extractedAt/,'the archive holds the whole body');
 assert.match(DB.raw.prepare("SELECT result_json FROM buyer_research_jobs WHERE id='old'").get().result_json,/Kept Person/,'people stay');
 assert.ok(used(DB)<before-9000,'quota usage drops');
 assert.equal(DB.raw.prepare('SELECT count(*) n FROM buyer_research_task_archive').get().n,5);
 assert.equal((await pruneSupersededBuyerTasks({DB})).pruned,0,'idempotent');
 const restored=await restoreArchivedBuyerTasks({DB},'storage-w1');
 assert.equal(restored.restored,5);assert.match(body(DB,'old','r1'),/extractedAt/);
});

test('a finished run touched in the last day is left alone',async()=>{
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
 assert.ok(summary.cleaned_last_30_days_bytes>=15000);// The text names the rule that runs: every finished or stopped run after 1 idle day, copies kept 30 and 60 days.
 assert.match(summary.retention,/finished or stopped .* not been used for 1 day;/);assert.match(summary.retention,/deleted 30 days after it was moved, or 60 days after the run was last used/);assert.doesNotMatch(summary.retention,/latest run per company|7 days|canceled/);
});

test('canceled and stopped runs are archived after 1 day; active and fresh runs are not',async()=>{
 const DB=storageDb();
 const job=(id,domain,status,phase,age)=>{DB.raw.prepare("INSERT INTO buyer_research_jobs(id,workspace_id,requested_by,session_hash,domain,context_key,input_json,result_json,status,phase) VALUES(?,?,?,?,?,?,?,?,?,?)").run(id,'storage-w1','storage-owner','h',domain,'ctx','{}',JSON.stringify({people:[{name:'Kept '+id,source:'https://'+domain}]}),status,phase);DB.raw.prepare(`UPDATE buyer_research_jobs SET updated_at=datetime('now','-${age}') WHERE id=?`).run(id);DB.raw.prepare("INSERT INTO buyer_research_tasks(job_id,task_key,kind,status,result_json) VALUES(?,?,?,?,?)").run(id,'r','read','complete',JSON.stringify({text:'y'.repeat(4000)}));};
 job('canceled-old','a.dk','canceled','dossier','2 days');
 job('canceled-fresh','b.dk','canceled','dossier','2 hours');
 job('stopped-old','c.dk','needs_review','contacts','2 days');
 job('stopped-recent','d.dk','needs_review','contacts','3 hours');
 job('finished-latest','e.dk','needs_review','done','8 days');
 job('queued-old','f.dk','queued','contacts','20 days');
 job('running-old','g.dk','running','dossier','20 days');
 await pruneSupersededBuyerTasks({DB});
 assert.equal(body(DB,'canceled-old','r'),PRUNED_TASK_BODY);
 assert.equal(body(DB,'stopped-old','r'),PRUNED_TASK_BODY);
 assert.equal(body(DB,'finished-latest','r'),PRUNED_TASK_BODY,'finished and idle a day');
 for(const kept of ['canceled-fresh','stopped-recent','queued-old','running-old'])assert.notEqual(body(DB,kept,'r'),PRUNED_TASK_BODY,kept+' kept');
 assert.match(DB.raw.prepare("SELECT result_json FROM buyer_research_jobs WHERE id='stopped-old'").get().result_json,/Kept stopped-old/,'people and sources stay');
 const archived=DB.raw.prepare("SELECT result_json FROM buyer_research_task_archive WHERE job_id='stopped-old'").get();assert.match(archived.result_json,/yyyy/,'backup holds the full body');
 assert.equal((await restoreArchivedBuyerTasks({DB},'storage-w1')).restored,3);assert.match(body(DB,'stopped-old','r'),/yyyy/);
});

test('an archived body stays until its run has been idle 60 days, the moment it left before the 26 Dec change',async()=>{
 const DB=storageDb();seed(DB);await pruneSupersededBuyerTasks({DB});
 const left=()=>DB.raw.prepare('SELECT job_id FROM buyer_research_task_archive ORDER BY job_id').all().map(row=>row.job_id).join();
 DB.raw.prepare("UPDATE buyer_research_task_archive SET archived_at=datetime('now','-31 days')").run();
 DB.raw.prepare("UPDATE buyer_research_jobs SET updated_at=datetime('now','-45 days') WHERE id='new'").run();
 DB.raw.prepare("UPDATE buyer_research_jobs SET updated_at=datetime('now','-61 days') WHERE id='old'").run();
 await pruneSupersededBuyerTasks({DB});
 assert.equal(left(),'new,older-b,stale','runs idle 2, 40 and 45 days keep their bodies; the run idle 61 days (old) does not');
 assert.match(DB.raw.prepare(`SELECT ${TASK_BODY_SQL} result_json FROM buyer_research_tasks t WHERE t.job_id='new' AND t.task_key='r1'`).get().result_json,/extractedAt/);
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

// 26 Dec 2026: the newest finished run's bodies are archived too. A run that is
// opened again builds its evidence from every saved read of the run (allRows in
// buyer-research-runner): an archived read must still be there, word for word.
test('a run opened again still reads its own archived page bodies',async t=>{
 const {default:app}=await import('../src/app.js');const {runBuyerResearchJobs}=await import('../src/buyer-research-runner.js');
 const {startBuyerJob}=await import('../src/buyer-research-store.js');const {buyerJobsFixture,workspaceId}=await import('./buyer-research-jobs-fixture.mjs');const {sha256}=await import('../src/security.js');
 const f=await buyerJobsFixture(t),D=globalThis.LeadIntelDiscovery,job=await startBuyerJob(f.env,workspaceId,f.users.owner,f.body),source='https://industry.example/people/robert-lund',text='Robert Lund — Head of Procurement at Forge Industries. robert.lund@forge.example';
 f.DB.raw.prepare("UPDATE buyer_research_jobs SET phase='contacts' WHERE id=?").run(job.id);
 const key=await sha256('read|'+source);
 f.DB.raw.prepare("INSERT INTO buyer_research_tasks(job_id,task_key,kind,phase,request_value,status,attempts,result_json) VALUES(?,?,'read','contacts',?,'complete',1,?)").run(job.id,key,source,JSON.stringify({url:source,markdown:text,sourceRead:true,extractedAt:new Date().toISOString(),metadata:{sourceURL:source}}));
 f.DB.raw.prepare("INSERT INTO buyer_research_task_archive(job_id,task_key,workspace_id,result_json) SELECT job_id,task_key,?,result_json FROM buyer_research_tasks WHERE job_id=? AND task_key=?").run(workspaceId,job.id,key);
 f.DB.raw.prepare('UPDATE buyer_research_tasks SET result_json=? WHERE job_id=? AND task_key=?').run(PRUNED_TASK_BODY,job.id,key);
 const originalRun=D.runMandatoryBuyerResearch;let seen;const reads=[];
 t.mock.method(D,'runMandatoryBuyerResearch',async(c,options)=>{seen??=options.rows.find(r=>r.url===source);return originalRun(c,options);});
 const services={search:async()=>[],read:async url=>{reads.push(url);return {url,markdown:'Robert Lund — Head of Procurement at Forge Industries',metadata:{sourceURL:url}};},independent:async()=>({status:'complete',web_search:true,results:[{url:source}]})};
 const pending=[],noop=async()=>({completed:0});
 await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>pending.push(p)},{runBuyerResearchJobs:(env,options)=>runBuyerResearchJobs(env,{...options,maxJobs:1,jobId:job.id,services}),runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(pending);
 assert.equal(seen?.markdown,text,'the archived body reaches the research step');assert.equal(seen.sourceRead,true);
 assert.ok(!reads.includes(source),'and the page is not fetched a second time');
});

// Codex review of PR 1585: once the archive copy has expired, TASK_BODY_SQL gives
// NULL. Reopening a finished run must still answer with its saved buyers.
test('reopening a finished run whose archived page bodies have expired does not fail',async t=>{
 const {recoverOfficialBuyers}=await import('../src/fast-research-evidence.js');
 const {startBuyerJob}=await import('../src/buyer-research-store.js');const {buyerJobsFixture,workspaceId}=await import('./buyer-research-jobs-fixture.mjs');
 const f=await buyerJobsFixture(t),job=await startBuyerJob(f.env,workspaceId,f.users.owner,f.body);
 f.DB.raw.prepare("INSERT INTO buyer_research_tasks(job_id,task_key,kind,phase,request_value,status,attempts,result_json) VALUES(?,'gone','read','official','https://forge.example/team','complete',1,?)").run(job.id,PRUNED_TASK_BODY);
 const row={id:job.id,workspace_id:workspaceId,status:'complete',domain:'forge.example'},candidate={...f.body.candidate,people:[]};
 await assert.doesNotReject(recoverOfficialBuyers(f.env,row,{decisionMakers:['Head of Procurement'],fullResearch:true},candidate));
});
