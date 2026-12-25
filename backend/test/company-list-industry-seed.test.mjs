import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import app from '../src/app.js';
import {isSizeListSearch} from '../src/list-size-searches.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

async function setup(t,lanes){const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.version=1;await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:f.version++,payload:f.payload});if(lanes)f.env.COMPANY_LIST_LANES=String(lanes);return f;}
async function request(f,body,params={},waits=[]){return app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil:p=>waits.push(p)});}
async function start(f,change={}){const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint,waits=[],r=await request(f,{action:'start',name:'Industry lists',count:3,budget:300,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:fingerprint,...change},{},waits);assert.equal(r.status,200,await r.clone().text());const body=await r.json();await Promise.all(waits);return body.list||body;}
async function tick(f,now=Date.now()){const waits=[],noop=async()=>{};await app.scheduled({cron:'* * * * *',scheduledTime:now},f.env,{waitUntil:p=>waits.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);}
async function finish(f,id,limit=30){for(let i=0;i<limit;i++){const list=await readCompanyList(f.env,workspaceId,id);if(['complete','incomplete'].includes(list.status))return list;await tick(f,list.progress.nextAttemptAt?list.progress.nextAttemptAt+1:Date.now());}assert.fail('Company-list scheduler did not finish');}
const stateOf=(f,id)=>JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);
const found=company=>({status:'found',registry:'SE-TEST',country:'SE',id:'55'+company.replace(/\D/g,'').padStart(6,'0'),name:company.toUpperCase()+' AB',city:'Stockholm',active:true,statusLabel:'ACTIVE',industry:{code:'289900',label:'Manufacture of special-purpose machinery'},employees:{count:80},revenue:null,marketingProtected:false,source:{name:'Test register',url:'https://register.example/'+company,checkedAt:'2026-11-20T12:00:00.000Z'}});

// Live list of 2 Dec 2026 (4bfce1b5): of 25 manufacturers a hand search took from public lists of the register's
// branch, 21 never appeared among the list's search hits. The plan is told to search for companies' own websites, and
// its 24 queries did. A search for a list of the largest companies of the selected industry and market returns such
// lists (four spellings tried on 2 Dec 2026; each returned pages naming 6 to 9 of those 25). The application adds one
// such search per selected industry and market before the plan's own queries; the plan is unchanged.
const SEED='largest Machinery and equipment companies in Sweden list by number of employees';
function recorded(){const base=profileServices({count:3}),searches=[];return {searches,services:{...base,search:async query=>{searches.push(query);return base.search();},registry:async query=>found(query.company)}};}

for(const lanes of [0,8]){
 const how=lanes?`${lanes} lanes`:'one lane';
 test(`a list with selected industries first searches for lists of that industry's largest companies (${how})`,async t=>{
  const f=await setup(t,lanes),{searches,services}=recorded();
  f.env.COMPANY_LIST_TEST_SERVICES=services;
  const list=await finish(f,(await start(f,{target:{industries:['28'],registryOnly:true}})).id),state=stateOf(f,list.id);
  assert.deepEqual(state.queries.slice(0,2),[SEED,'Sweden production equipment manufacturers']);
  assert.equal(searches[0],SEED);
  assert.equal(list.status,'complete');
 });
}

test('a list without selected industries searches only what the plan asks',async t=>{
 const f=await setup(t),{searches,services}=recorded();
 f.env.COMPANY_LIST_TEST_SERVICES=services;
 const list=await finish(f,(await start(f)).id),state=stateOf(f,list.id);
 assert.deepEqual(state.queries,['Sweden production equipment manufacturers']);
 assert.deepEqual(searches,['Sweden production equipment manufacturers']);
});

test('the plan does not see register or list wording added to its instructions',async t=>{
 const plans=[],f=await setup(t),base=profileServices({count:3});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,generate:async p=>{if(p.stage==='plan')plans.push(p.instructions);return base.generate(p);},registry:async query=>found(query.company)};
 await finish(f,(await start(f,{target:{industries:['28'],registryOnly:true}})).id);
 assert.ok(plans.length>0);
 for(const instructions of plans)assert.match(instructions,/do not search company registers or business directories/);
});

// Ercon Denmark, 12 Dec 2026 (run e5553078): 11 selected industries seeded only 08, 24, 25 and 28 because seeds went
// in division-code order, so the profile's first priority (construction contractors, 41-43) never got a list.
test('industry lists are seeded in the order the selected profile names them, not by division code',async t=>{
 const f=await setup(t),{searches,services}=recorded();
 const main=f.payload.main;main.market={...main.market,icps:main.market.icps.map(p=>p.id==='icp-core'?{...p,description:'First priority: construction and civil infrastructure contractors that hire in skilled workforce. Second priority: mining companies, metalworking companies and machinery makers.'}:p)};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:f.version++,payload:f.payload});
 f.env.COMPANY_LIST_TEST_SERVICES=services;
 const list=await finish(f,(await start(f,{target:{industries:['08','25','28','41','42','43'],registryOnly:true}})).id),state=stateOf(f,list.id);
 const seeded=state.queries.filter(isSizeListSearch);
 assert.deepEqual(seeded,['största byggföretag i Sverige lista antal anställda',...['Specialised construction activities','Civil engineering','Other mining and quarrying'].map(label=>`largest ${label} companies in Sweden list by number of employees`)]);
 assert.equal(searches[0],seeded[0]);
});
