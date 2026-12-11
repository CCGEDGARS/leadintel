import test from 'node:test';
import assert from 'node:assert/strict';
import {startBuyerJob} from '../src/buyer-research-store.js';
import {PAGE_READER_VERSION} from '../src/service-integrations.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';

const namedContact='### Robert Lund\nHead of Procurement\nPhone: +46 70 123 45 67\n[robert.lund@forge.example](mailto:robert.lund@forge.example)\nForge Industries';
const page=url=>({url,markdown:namedContact,metadata:{sourceURL:url,source:'direct-fallback'}});
const emptySearch=()=>Object.assign([],{searchProviders:['grounded'],researchTrace:[{provider:'grounded',status:'succeeded',operation:'search',results:0}]});
async function run(env,options){const {runBuyerResearchJobs}=await import('../src/buyer-research-runner.js');return runBuyerResearchJobs(env,{maxJobs:1,windowMs:4000,...options});}
function services(reads){return {search:async()=>emptySearch(),read:async url=>{reads.push(url);return page(url);},dossier:async()=>({status:'complete',people:[],facts:[],channels:[],sources:[],passes:[]}),independent:async()=>({status:'not_configured',reason:'none',results:[]}),review:async()=>({provider:'controlled-review',supervisor:{status:'complete',reviewedPersonIds:[],findings:[]},conflicts:[],summary:'ok'})};}

// Vesti Olsen 11 Dec 2026: a fresh Find buyers run reused a page read the day before by an older reader;
// its one-link staff cards no longer matched the phone checks, so every published direct line was dropped.
test('a later Find buyers run reuses only page reads made by the current page reader',async t=>{
 const f=await buyerJobsFixture(t);
 const runJob=async scanId=>{const reads=[];const job=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,peopleFirst:true,fullResearch:true,allowFreeFallback:true,websiteScanId:scanId});for(let i=0;i<40;i++){await run(f.env,{jobId:job.id,services:services(reads)});const s=f.DB.raw.prepare('SELECT status,phase FROM buyer_research_jobs WHERE id=?').get(job.id);if(!['queued','running'].includes(s.status))break;}return {job,reads};};
 const first=await runJob('scan-a-r1');
 assert.ok(first.reads.length>0,'the first run reads the official pages');
 const stored=f.DB.raw.prepare("SELECT result_json FROM buyer_research_tasks WHERE job_id=? AND kind='read' AND status='complete'").all(first.job.id).map(r=>JSON.parse(r.result_json)).filter(r=>r.sourceRead);
 assert.ok(stored.length&&stored.every(r=>r.readerVersion===PAGE_READER_VERSION),'fresh reads carry the reader version');
 const second=await runJob('scan-a-r2');
 assert.deepEqual(second.reads.filter(url=>first.reads.includes(url)),[],'current-version reads are reused across runs');
 for(const id of [first.job.id,second.job.id])for(const row of f.DB.raw.prepare("SELECT task_key,result_json FROM buyer_research_tasks WHERE job_id=? AND kind='read'").all(id)){const body=JSON.parse(row.result_json);delete body.readerVersion;f.DB.raw.prepare('UPDATE buyer_research_tasks SET result_json=? WHERE job_id=? AND task_key=?').run(JSON.stringify(body),id,row.task_key);}
 const third=await runJob('scan-a-r3');
 assert.ok(third.reads.some(url=>first.reads.includes(url)),'reads from an older reader are fetched again');
});
