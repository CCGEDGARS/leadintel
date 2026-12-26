import test from 'node:test';
import assert from 'node:assert/strict';
import {runBuyerResearchJobs} from '../src/buyer-research-runner.js';
import {startBuyerJob,readBuyerJob} from '../src/buyer-research-store.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';

async function replay(t,phone,roles=['Head of Procurement'],email=true){
 const f=await buyerJobsFixture(t);
 Object.assign(f.env,{SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId,SCOUT_DISCOVERY_V2:'on'});
 const candidate={...f.candidate,people:[],buyerRoles:roles};
 const {id}=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,candidate,peopleFirst:true,scoutFirst:true,fullResearch:true});
 const queries=[];
 const services={publicIndex:async()=>[],committeeReader:async()=>null,search:async(q,options)=>{queries.push([q,options?.websiteLookup]);return [];},
  read:async url=>({url,markdown:url.includes('/team')?'# Forge Industries\n### Head of Procurement\n#### Liva Fiktlund\n'+(email?'E-mail: [Skriv](mailto:liva.fiktlund@forge.example)\n':'')+(phone?'Telefon: [+45 40 16 32 41](tel:+4540163241)':''):'[Team](https://forge.example/team)',sourceRead:true})};
 await runBuyerResearchJobs(f.env,{jobId:id,maxJobs:1,windowMs:60000,services});
 const job=await readBuyerJob(f.env,workspaceId,{id});
 const people=JSON.parse(job.result_json||'{}').people||[];
 const diagnostics=JSON.parse(job.diagnostic_json||'[]');
 const saved=()=>f.DB.raw.prepare("SELECT request_value,attempts FROM buyer_research_tasks WHERE job_id=? AND phase='official_recovery'").all(id);
 if(!phone){
  f.DB.raw.prepare("UPDATE buyer_research_jobs SET phase='official',phase_runs=0,lease_until=0,next_at=0 WHERE id=?").run(id);
  await runBuyerResearchJobs(f.env,{jobId:id,maxJobs:1,windowMs:60000,services});
 }
 return {people,diagnostics,queries:queries.filter(([,lookup])=>lookup).map(([q])=>q),saved:saved()};
}

test('Scout skips optional recovery only for complete requested responsibilities and contact evidence',async t=>{
 t.mock.method(globalThis,'fetch',async()=>{throw Error('Offline replay');});
 const full=await replay(t,true);
 const partial=await replay(t,false);
 const noMail=await replay(t,true,undefined,false);
 const missing=await replay(t,true,['Head of Procurement','Production Manager']);
 assert.ok(full.diagnostics.some(d=>d.code==='scout_objectives_met'));
 assert.equal(full.people[0].name,'Liva Fiktlund');
 assert.deepEqual(full.queries,[]);
 assert.equal(partial.queries.length,1);
 assert.match(partial.queries[0],/Liva Fiktlund.*phone/);
 assert.match(partial.queries[0],/-filetype:pdf/);
 assert.deepEqual(partial.saved.map(r=>r.attempts),[1]);
 assert.equal(noMail.queries.length,1);
 assert.match(noMail.queries[0],/Liva Fiktlund.*email/);
 assert.doesNotMatch(missing.queries[0],/Fiktlund/);
 assert.ok(missing.queries.length>full.queries.length);
});
