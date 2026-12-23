import test from 'node:test';import assert from 'node:assert/strict';
import app from '../src/app.js';import {runBuyerResearchJobs} from '../src/buyer-research-runner.js';import {startBuyerJob,readBuyerJob} from '../src/buyer-research-store.js';
import {rememberedRoutes} from '../src/scout-coverage.js';import {buyerJobsFixture,workspaceId,foreignWorkspaceId} from './buyer-research-jobs-fixture.mjs';
// Learning for every Find buyers search (23 Dec 2026): the pages where this workspace last found a company's people are
// read first by the next search of the same company, also when neither search came from a Scout list.
const hidden='https://forge.example/om-oss/vart-folk';
const prior=f=>{
 const candidate={...structuredClone(f.candidate),crmId:'crm-1',market:'Sweden'};
 candidate.people=[{...candidate.people[0],publicNameUrl:hidden}];
 f.DB.raw.prepare(`INSERT INTO buyer_research_jobs(id,workspace_id,requested_by,session_hash,domain,context_key,input_json,result_json,status)
  VALUES('old',?,?,?,?,'x',?,?,'complete')`).run(workspaceId,f.users.owner.id,f.users.owner.sessionTokenHash,candidate.domain,JSON.stringify({candidate}),JSON.stringify(candidate));
 f.DB.raw.prepare("INSERT INTO buyer_research_tasks(job_id,task_key,kind,request_value,status,result_json) VALUES('old','k','read',?,'complete',?)").run(hidden,JSON.stringify({url:hidden,sourceRead:true}));
 return candidate;
};
test('an ordinary earlier search is remembered only when asked, only in its own workspace and for 30 days',async t=>{
 const f=await buyerJobsFixture(t),candidate=prior(f),row={workspace_id:workspaceId,id:'new',domain:candidate.domain};
 assert.deepEqual(await rememberedRoutes(f.DB,row,candidate),[],'Scout-list searches keep their own history');
 assert.deepEqual(await rememberedRoutes(f.DB,row,candidate,new Map(),{anyJob:true}),[hidden]);
 assert.deepEqual(await rememberedRoutes(f.DB,{...row,workspace_id:foreignWorkspaceId},candidate,new Map(),{anyJob:true}),[]);
 for(const diff of [{crmId:'other'},{company:'Other AB'},{market:'Norway'}])assert.deepEqual(await rememberedRoutes(f.DB,row,{...candidate,...diff},new Map(),{anyJob:true}),[]);
 f.DB.raw.exec("UPDATE buyer_research_jobs SET updated_at=datetime('now','-31 days')");
 assert.deepEqual(await rememberedRoutes(f.DB,row,candidate,new Map(),{anyJob:true}),[]);
});
for(const remembered of [true,false])test(`Find buyers ${remembered?'reads the remembered staff page that no link leads to':'without history never reads that page'}`,async t=>{
 const f=await buyerJobsFixture(t),candidate=remembered?prior(f):{...structuredClone(f.candidate),crmId:'crm-1',market:'Sweden'};
 const job=await startBuyerJob(f.env,workspaceId,f.users.owner,{action:'start',candidate:{...candidate,people:[]}}),reads=[];
 const services={search:async()=>[],read:async url=>{reads.push(url);return {url,markdown:url===hidden?'# Vårt folk\n\n### Robert Lund\nHead of Procurement\nrobert.lund@forge.example':'# Forge Industries\n\nWe build things.',metadata:{sourceURL:url}};},dossier:async()=>({status:'complete',people:[],facts:[],channels:[],passes:[]})};
 const noop=async()=>({completed:0});
 for(let i=0;i<4;i++){const pending=[];await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>pending.push(p)},{runBuyerResearchJobs:(env,options)=>runBuyerResearchJobs(env,{...options,jobId:job.id,maxJobs:1,services}),runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(pending);}
 const saved=await readBuyerJob(f.env,workspaceId,{id:job.id}),diagnostics=JSON.parse(saved.diagnostic_json||'[]');
 assert.equal(reads.includes(hidden),remembered,reads.join(' '));
 assert.equal(diagnostics.some(d=>d.code==='buyer_prior_route'),remembered);
 if(remembered)assert.ok(reads.indexOf(hidden)<=1,'remembered page is among the first reads: '+reads.join(' '));
});
