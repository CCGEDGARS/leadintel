import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';
import {listEnvironment,usageSummary} from '../src/research-plan.js';
import {requireWorkspaceServiceCredential} from '../src/service-integrations.js';
import app from '../src/app.js';

async function setup(t){
 const f=await buyerJobsFixture(t);
 f.payload.main={...f.payload.main,...profileMain()};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 const call=async(path,method='GET',body)=>app.fetch(new Request(f.env.APP_ORIGIN+'/api/'+path+'?workspace_id='+workspaceId,{
  method,headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},
  ...(body?{body:JSON.stringify(body)}:{})}),f.env,{});
 const settings='integrations/ai/research-settings';
 const save=(mode,revision='',extra={})=>call(settings,'PUT',{researchPlan:{mode,revision,...extra}});
 const prepare=async()=>(await (await app.fetch(new Request(f.env.APP_ORIGIN+'/api/company-lists?workspace_id='+workspaceId+'&options=1',{headers:{Cookie:'leadintel_session='+f.users.owner.token}}),f.env,{})).json()).options;
 const start=async(opts=undefined)=>call('company-lists','POST',{action:'start',name:'Mode check',count:1,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:(opts||await prepare()).contextFingerprint});
 return {f,save,prepare,start,reload:async()=>(await call(settings)).json()};
}
test('saved mode survives reopen, rejects stale tabs, preserves free-only policy and isolates list approvals',async t=>{
 const {f,save,reload,start,prepare}=await setup(t);
 const old=await prepare();
 assert.equal(old.researchPlan.mode,'balanced');
 assert.equal((await save('wrong')).status,400);
 assert.equal((await save('economy','',{checkpoint:6})).status,400);
 assert.equal((await save('economy','',{paused:['perplexity']})).status,200);
 const plan=(await reload()).researchPlan;
 assert.deepEqual(plan.paused,['perplexity']);
 assert.equal(plan.initialUsd,1);
 assert.equal((await save('deep')).status,409);
 assert.equal((await start(old)).status,409);
 const {list}=await (await start()).json();
 assert.equal(list.progress.allowance,20);
 assert.equal(list.progress.reasoningSpend.limit,1000000);
 assert.equal((await save('deep',plan.revision,{checkpoint:2})).status,200);
 assert.equal((await reload()).researchPlan.initialUsd,2);
 assert.equal((await readCompanyList(f.env,workspaceId,list.id)).criteria.researchPlan.mode,'economy');
 f.DB.raw.prepare("UPDATE workspace_research_settings SET full_research_policy='free_only' WHERE workspace_id=?").run(workspaceId);
 assert.equal((await save('balanced',(await reload()).researchPlan.revision)).status,200);
 assert.equal((await reload()).full_research_policy,'free_only');
 assert.equal((await start()).status,403);
});
test('deep research follows one extra page on the company domain and keeps its audit',async t=>{
 const {f,save,start}=await setup(t);
 assert.equal((await save('deep')).status,200);
 const {list}=await (await start()).json();
 const services=profileServices({count:1}),read=services.read;
 services.read=async url=>{
  const result=await read(url);
  return {...result,markdown:result.markdown+(url.endsWith('products')?' Product line includes assembly robots.':''),links:['https://factory0.example/products']};
 };
 await runCompanyListJobs(f.env,{jobId:list.id,services,lanes:1});
 const after=await readCompanyList(f.env,workspaceId,list.id);
 assert.equal(after.results.length,1,JSON.stringify(after.incompleteChecks).slice(-600));
 assert.equal(new Set(after.results[0].audit.reads.map(r=>r.url)).size,2);
});
test('source pause and metering are local to the job',async()=>{
 const state={},env={},run=listEnvironment(env,{paused:['firecrawl']},state);
 await assert.rejects(requireWorkspaceServiceCredential(run,'one','firecrawl'),/paused/);
 assert.equal(env.pausedListSources,undefined);
 run.recordListUsage('firecrawl',{sent:false});
 run.recordListUsage('firecrawl',{sent:true,reportedCredits:2});
 run.recordListUsage('perplexity',{sent:true,outcome:'interrupted'});
 const {searchUsage}=usageSummary(state);
 assert.equal(searchUsage.firecrawl.requests,1);
 assert.equal(searchUsage.firecrawl.credits,2);
 assert.equal(searchUsage.perplexity.unknown,1);
});
test('Deep Research does not count mirrored pages or another publisher as a second check',async t=>{
 const {f,save,start}=await setup(t);
 assert.equal((await save('deep')).status,200);
 const {list}=await (await start()).json();
 const services=profileServices({count:1}),read=services.read;
 services.read=async url=>({...await read(url),links:['https://factory0.example/products','https://factory2.example/']});
 await runCompanyListJobs(f.env,{jobId:list.id,services,lanes:1});
 const after=await readCompanyList(f.env,workspaceId,list.id);
 assert.equal(after.results.length,0);
 assert.ok(after.incompleteChecks.some(c=>c.check==='second_source'));
});
