import test from 'node:test';
import assert from 'node:assert/strict';
import {runBuyerResearchJobs} from '../src/buyer-research-runner.js';
import {startBuyerJob,readBuyerJob} from '../src/buyer-research-store.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
const scoutEnv=env=>Object.assign(env,{SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId});
async function run(f,id,services){
 let job;
 for(let i=0;i<40;i++){
  await runBuyerResearchJobs(f.env,{jobId:id,maxJobs:1,windowMs:60000,services});
  job=await readBuyerJob(f.env,workspaceId,{id});
  if(!['queued','running'].includes(job.status))break;
  f.DB.raw.prepare('UPDATE buyer_research_jobs SET next_at=0,lease_until=0 WHERE id=?').run(id);
 }
 return job;
}
const page=(url,person='### Robert Lund\nHead of Procurement\nrobert.lund@forge.example')=>({url,markdown:url.includes('/team')?person:'[Team](https://forge.example/team)\nForge Industries builds presses.',metadata:{sourceURL:url}});
test('HTTP 200 verification is a terminal hold through a second pass',async t=>{
 const f=await buyerJobsFixture(t);scoutEnv(f.env);
 const started=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,candidate:{...f.candidate,people:[]},peopleFirst:true,scoutFirst:true});
 const scoutDone=()=>JSON.parse(f.DB.raw.prepare('SELECT input_json FROM buyer_research_jobs WHERE id=?').get(started.id).input_json).scoutPassDone===true;
 const team='https://forge.example/team',log={S:[],O:[]};
 const job=await run(f,started.id,{search:async()=>[{url:team,title:'Forge Industries team',description:'Forge Industries Head of Procurement Robert Lund'}],read:async url=>{log[scoutDone()?'O':'S'].push(url);
  if(url===team)return page(url,'Please wait while your request is being verified...');return page(url);}});
 assert.ok(!['queued','running'].includes(job.status),job.status);
 const task=f.DB.raw.prepare("SELECT result_json FROM buyer_research_tasks WHERE job_id=? AND kind='read' AND request_value=?").get(started.id,team);
 const saved=JSON.parse(task.result_json);
 assert.equal(saved.scoutHold,'publisher_refused');
 assert.equal(saved.sourceRead,false);
 assert.equal(saved.markdown,undefined);
 assert.ok(log.S.includes(team),'the Scout pass asked once: '+JSON.stringify(log));
 assert.equal(log.S.filter(url=>url===team).length,1);
 assert.ok(!log.O.includes(team),'the ordinary pass leaves the refused page alone: '+JSON.stringify(log.O));
});
