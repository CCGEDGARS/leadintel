import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {readCompanyList,runCompanyListJobs} from '../src/company-lists.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Denmark run 5 (23 Dec 2026): the Core profile printed "such as NCC, Aarsleff and MT Højgaard" and no planned search
// named one of them. The first plan now searches each company a selected profile prints, and only those: a name the
// planner adds from its own knowledge, or a word the profile prints in lower case, is dropped. Names here are invented.
const scout='tillverkare produktionsutrustning specialmaskiner referenser Sverige';
const planned='main contractors industrial buildings Sweden';
const noop=async()=>{};

test('the first Scout plan searches each company the selected profile itself names, and no other name',async t=>{
 const f=await buyerJobsFixture(t),base=profileServices(),searches=[],plans=[];
 const main=profileMain();
 main.market.icps[0].description='Manufacturers of production equipment of any size, including large ones such as Nordverk, Alfa Maskin and ÖSTRA Mekan.';
 f.payload.main={...f.payload.main,...main};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{COMPANY_LIST_LANES:1,SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,registry:async({company})=>({status:'found',id:company,industry:{code:'280000'}}),
  generate:p=>{
   if(p.stage==='plan'){plans.push(p);return {queries:plans.length===1?[scout,planned]:[],namedCompanies:['Nordverk','alfa maskin','ÖSTRA Mekan','Volvo','equipment','Nordverk']};}
   return base.generate(p);
  },
  search:async q=>{
   searches.push(q);
   if(q===scout)return [{url:'https://factory0.example/'}];
   if(q===planned)return [1,2,3].map(i=>({url:'https://factory'+i+'.example/'}));
   return [];
  },
  read:async u=>base.read(u)
 };
 const send=(params={},body,waits=[])=>app.fetch(new Request(f.env.APP_ORIGIN+'/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),f.env,{waitUntil:p=>waits.push(p)});
 const {options}=await (await send({options:'1'})).json(),waits=[];
 const reply=await send({},{action:'start',name:'Named companies',count:3,budget:120,minimumScore:80,target:{industries:['28']},profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:options.contextFingerprint},waits);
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
 const state=JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);
 const named=state.queries.filter(q=>q.startsWith('"'));
 assert.deepEqual(named,['"Nordverk" Sweden','"Alfa Maskin" Sweden','"ÖSTRA Mekan" Sweden'],JSON.stringify(state.queries));
 assert.ok(!state.queries.some(q=>/Volvo|"equipment"/i.test(q)),'a name the profile does not print as a name is not searched');
 assert.ok(state.queries.indexOf(named[0])<state.queries.indexOf(planned),'named companies come before the broad searches');
 assert.match(plans[0].instructions,/namedCompanies/);
});
