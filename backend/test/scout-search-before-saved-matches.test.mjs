import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {readCompanyList,runCompanyListJobs} from '../src/company-lists.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Denmark trial 4 (23 Dec 2026): a repeat list kept 17 of 30 companies from the workspace's earlier lists before its
// first search ran. Saved matches must not hold Scout's first searches back.
const scout='tillverkare produktionsutrustning specialmaskiner referenser Sverige';
const planned='main contractors industrial buildings Sweden';
const noop=async()=>{};

test('a repeat Scout list runs its first searches before it checks matches saved by an earlier list',async t=>{
 const f=await buyerJobsFixture(t),base=profileServices();let actions=[];
 f.payload.main={...f.payload.main,...profileMain()};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{COMPANY_LIST_LANES:8,SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,registry:async({company})=>({status:'found',id:company,industry:{code:'280000'}}),
  generate:p=>{
   if(p.stage==='plan'){actions.push(['plan',p.round]);return {queries:p.round?[]:[scout,planned]};}
   return base.generate(p);
  },
  search:async q=>{
   actions.push(['search',q]);
   if(q===scout)return [{url:'https://factory0.example/'}];
   if(q===planned)return [1,2,3,4].map(i=>({url:'https://factory'+i+'.example/'}));
   if(/^largest .* Sweden list/.test(q))return [];
   throw Error('Unexpected public research URL or query');
  },
  read:async u=>{actions.push(['read',u]);return base.read(u);}
 };
 const send=(params={},body,waits=[])=>app.fetch(new Request(f.env.APP_ORIGIN+'/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),f.env,{waitUntil:p=>waits.push(p)});
 const run=async(name,count,more={})=>{
  const {options}=await (await send({options:'1'})).json(),waits=[];
  const reply=await send({},{action:'start',name,count,budget:120,minimumScore:80,target:{industries:['28']},profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:options.contextFingerprint,...more},waits);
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
  return list;
 };
 const first=await run('First list',2);
 assert.equal(first.status,'complete',JSON.stringify(actions));
 const saved=new Set(first.results.map(r=>r.domain));
 actions=[];
 // The repeat list asks for the earlier matches again. Without that, the sites the first list found and never read
 // are read first and can fill the list with no search at all (company-market-map.js retryCandidates).
 const second=await run('Repeat list',3,{includeKnown:true});
 assert.equal(second.status,'complete',JSON.stringify(actions));
 const firstSearch=actions.findIndex(a=>a[0]==='search'),firstSaved=actions.findIndex(a=>a[0]==='read'&&saved.has(new URL(a[1]).hostname));
 assert.ok(firstSearch>=0,'the repeat list searches: '+JSON.stringify(actions));
 assert.ok(firstSaved<0||firstSearch<firstSaved,'searches come before saved matches: '+JSON.stringify(actions));
});
