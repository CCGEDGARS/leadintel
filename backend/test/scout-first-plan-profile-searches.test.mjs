import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {readCompanyList,runCompanyListJobs} from '../src/company-lists.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Denmark trial 3 (23 Dec 2026): Scout's fixed first phrases filled the list and the kinds of company the profile
// names first were never searched. The first plan must hold the profile planner's searches beside Scout's own.
const scout='tillverkare produktionsutrustning specialmaskiner referenser Sverige';
const planned='main contractors industrial buildings Sweden';
const noop=async()=>{};

for(const [budget,broad] of [[120,true],[40,false]])test('Scout first plan '+(broad?'adds':'leaves out')+' the profile planner searches at allowance '+budget,async t=>{
 const f=await buyerJobsFixture(t),base=profileServices(),actions=[];
 f.payload.main={...f.payload.main,...profileMain()};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{COMPANY_LIST_LANES:1,SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,registry:async({company})=>({status:'found',id:company,industry:{code:'280000'}}),
  generate:p=>{
   if(p.stage==='plan'){actions.push(['plan',p.round]);return {queries:actions.filter(a=>a[0]==='plan').length===1?[scout,planned]:[]};}
   return base.generate(p);
  },
  search:async q=>{
   actions.push(['search',q]);
   if(q===scout)return [{url:'https://factory0.example/'}];
   if(q===planned)return [1,2,3].map(i=>({url:'https://factory'+i+'.example/'}));
   if(/^largest .* Sweden list/.test(q))return [];
   throw Error('Unexpected public research URL or query');
  },
  read:async u=>base.read(u)
 };
 const send=(params={},body,waits=[])=>app.fetch(new Request(f.env.APP_ORIGIN+'/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),f.env,{waitUntil:p=>waits.push(p)});
 const {options}=await (await send({options:'1'})).json(),waits=[];
 const reply=await send({},{action:'start',name:'First plan breadth',count:3,budget,minimumScore:80,target:{industries:['28']},profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:options.contextFingerprint},waits);
 assert.ok(reply.ok,JSON.stringify(await reply.clone().json()));
 const {list:{id}}=await reply.json();
 await Promise.all(waits);
 let list;
 for(let i=0;i<35;i++){
  const jobs=[];
  await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>jobs.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});
  await Promise.all(jobs);
  list=await readCompanyList(f.env,workspaceId,id);
  if(['complete','incomplete'].includes(list.status))break;
 }
 assert.equal(list.status,'complete',JSON.stringify(actions));
 const firstPlan=actions.findIndex(a=>a[0]==='plan'),firstSearch=actions.findIndex(a=>a[0]==='search');
 assert.equal(firstPlan<firstSearch,broad,JSON.stringify(actions));
 assert.ok(actions.some(a=>a[0]==='search'&&a[1]===planned),JSON.stringify(actions));
 assert.equal(actions.filter(a=>a[0]==='search'&&a[1]===scout).length,1,'the shared phrase is searched once');
 assert.ok(list.progress.operations<=budget);
});
