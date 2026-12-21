import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

async function setup(t){const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.version=1;await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:f.version++,payload:f.payload});return f;}
async function request(f,body,params={},waits=[]){return app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),f.env,{waitUntil:p=>waits.push(p)});}
async function tick(f){const waits=[],noop=async()=>{};await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>waits.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);}
async function finish(f,id){for(let i=0;i<35;i++){await tick(f);const list=await readCompanyList(f.env,workspaceId,id);if(['complete','incomplete'].includes(list.status))return list;}assert.fail('Company-list scheduler did not finish');}
const stateOf=(f,id)=>JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);

for(const [lanes,sparse] of [[1,false],[4,false],[8,true]])test('30 places across two industry and eight planned searches, lanes='+lanes+' sparse='+sparse,async t=>{
 const f=await setup(t),base=profileServices(),queries=Array.from({length:8},(_,i)=>'equipment search '+i),searched=[];
 f.env.COMPANY_LIST_LANES=lanes;
 f.env.COMPANY_LIST_TEST_SERVICES={...base,
  registry:async({company})=>({status:'found',id:company,industry:{code:'280000'}}),
  generate:p=>p.stage==='plan'?{queries:p.round?[]:queries}:base.generate(p),
  search:async q=>{
   const index=searched.push(q)-1;
   if(sparse&&index===0)return [];
   return Array.from({length:10},(_,i)=>({url:'https://factory'+(index*10+i)+'.example/'}));
  }
 };
 const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint,waits=[];
 const res=await request(f,{action:'start',name:'Search coverage',count:30,budget:500,target:{industries:['25','28']},profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:fingerprint},{},waits);
 await Promise.all(waits);const started=await res.json();assert.ok(res.ok,JSON.stringify(started));
 const list=await finish(f,started.list?.id||started.id),state=stateOf(f,list.id);
 assert.equal(state.results.length,30,JSON.stringify([state.reviews.slice(0,1),searched]));
 assert.equal(new Set(searched).size,10);
 const counts=Array(10).fill(0);
 for(const row of state.results)counts[Math.floor(Number(row.company.slice(7))/10)]++;
 if(sparse){
  assert.equal(counts[0],0);
  assert.ok(counts.slice(1).every(n=>n===3||n===4),JSON.stringify(counts));
 }else assert.deepEqual(counts,Array(10).fill(3));
 assert.equal((await readCompanyList(f.env,workspaceId,list.id)).results.length,30);
});

for(const lanes of [1,4])test('Denmark specialist searches survive scheduler reload and duplicate plan text, lanes='+lanes,async t=>{
 const f=await buyerJobsFixture(t),main=profileMain(),searched=[];
 main.targetMarkets=['Denmark'];
 Object.assign(main.market.icps[0],{description:'Construction contractors',offers:'Steel fabrication and installation'});
 f.payload.main={...f.payload.main,...main};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 f.env.COMPANY_LIST_LANES=lanes;
 f.env.COMPANY_LIST_TEST_SERVICES={...profileServices(),
  registerDiscovery:async()=>({status:'zero_results',rows:[]}),
  generate:async p=>{assert.equal(p.stage,'plan');return {queries:p.round?[]:['site:dk stålhaller totalentreprise halbyggeri erhvervsbyggeri','industrial projects Denmark']};},
  search:async q=>{searched.push(q);return [];}
 };
 const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint,waits=[];
 const res=await request(f,{action:'start',name:'Specialist coverage',count:30,budget:400,target:{industries:['08','24','25','28','33','35','38','41','42','43','71']},profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Denmark'],contextFingerprint:fingerprint},{},waits);
 await Promise.all(waits);const started=await res.json();assert.ok(res.ok,JSON.stringify(started));
 const list=await finish(f,started.list?.id||started.id),state=stateOf(f,list.id);
 assert.equal(searched.length,5,JSON.stringify(searched));
 assert.equal(searched.filter(q=>q.includes('stålhaller')).length,1);
 assert.equal(searched.filter(q=>q.includes('værksted')).length,1);
 assert.deepEqual([...searched].sort(),[...state.queries].sort());
 assert.equal(list.results.length,0);
});
