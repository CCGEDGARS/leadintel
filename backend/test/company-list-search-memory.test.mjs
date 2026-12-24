import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import app from '../src/app.js';
import {putCustomerState} from '../src/customer-state.js';
import {priorListKnowledge,readCompanyList,runCompanyListJobs} from '../src/company-lists.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// 24 Dec 2026, edgars-latvia: across four Danish lists the searches worded around tenders, expansions and "2026" kept
// no company in 13 of 14 uses, while two plain "kind of company" searches kept 2 to 5 each, and every new list
// planned from nothing. A new list now starts from what the workspace's earlier searches gave.
const insert=(f,id,input,state,at)=>f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json,created_at,updated_at) VALUES(?,?,?,?,'complete',?,?,?,?)")
 .run(id,workspaceId,f.users.owner.id,'fixture-session-hash',JSON.stringify(input),JSON.stringify(state),at,at);
const criteria={markets:['Denmark'],profiles:[{id:'icp-core'}],count:30};

test('a new list knows which earlier searches gave proven companies and which gave none',async t=>{
 const f=await buyerJobsFixture(t);
 // Ended short of its target: its zeros are real.
 insert(f,'short',criteria,{results:[{domain:'a.example'},{domain:'b.example'}],queryIndex:3,searchShares:[2,0,0,0],
  queries:['stålmontage entreprenør Danmark','udbud stålkonstruktioner 2026','largest Civil engineering companies in Denmark list by number of employees','never ran']},'2026-12-24T08:00:00Z');
 // Filled up: its later searches show zero only because their results were not read.
 insert(f,'full',{...criteria,count:2},{results:[{domain:'c.example'},{domain:'d.example'}],queryIndex:3,searchShares:[1,1,0],
  queries:['Stålmontage  entreprenør Danmark','halbyggeri totalentreprise','metalvirksomhed udvidelse 2026']},'2026-12-23T08:00:00Z');
 insert(f,'other-market',{...criteria,markets:['Sweden']},{results:[],queryIndex:1,searchShares:[0],queries:['svensk sökning']},'2026-12-22T08:00:00Z');
 insert(f,'other-profile',{...criteria,profiles:[{id:'icp-trigger-led'}]},{results:[],queryIndex:1,searchShares:[0],queries:['anden profil']},'2026-12-21T08:00:00Z');
 const {searchMemory}=await priorListKnowledge(f.env,workspaceId,criteria);
 assert.deepEqual(searchMemory.gave,[{query:'stålmontage entreprenør Danmark',companies:3},{query:'halbyggeri totalentreprise',companies:1}],'the same search in two lists adds up');
 assert.deepEqual(searchMemory.none,['udbud stålkonstruktioner 2026'],'no zero from a full list, another market, another profile, a search that never ran or the list\'s own "largest companies" search');
 assert.equal((await priorListKnowledge(f.env,workspaceId,{...criteria,markets:['Norway']})).searchMemory,undefined);
});

// The four lists after the market map (24 Dec 2026) began with leftovers, had no first-round shares and so left the
// planner nothing, though each had written down what every search gave.
test('a list that began with leftovers teaches the next plan what each of its searches gave',async t=>{
 const f=await buyerJobsFixture(t);
 const searchYield=[
  {source:'public_contracts',query:'Winners of public contracts',found:40,unseen:20,kept:4},
  {query:'industrihal stålmontage hovedentreprenør Aarhus',found:10,unseen:8,kept:3},
  {query:'maskinbygger montageservice Fyn',found:10,unseen:8,kept:0},
  {query:'smedefirma Vejle',found:10,unseen:1,kept:0},
  {query:'largest Construction of buildings companies in Denmark list by number of employees',found:10,unseen:9,kept:0}
 ];
 insert(f,'leftovers',criteria,{results:[{domain:'a.example'}],queryIndex:4,searchYield},'2026-12-24T18:00:00Z');
 insert(f,'filled',{...criteria,count:1},{results:[{domain:'b.example'}],queryIndex:1,searchYield:[{query:'halbyggeri Odense',found:10,unseen:7,kept:0}]},'2026-12-24T17:00:00Z');
 const {searchMemory}=await priorListKnowledge(f.env,workspaceId,criteria);
 assert.deepEqual(searchMemory.gave,[{query:'industrihal stålmontage hovedentreprenør Aarhus',companies:3}],'the winners of public contracts are not a search the planner can write');
 assert.deepEqual(searchMemory.none,['maskinbygger montageservice Fyn'],'no zero from one unseen site, the list\'s own searches or a list that filled up');
});

const noop=async()=>{};
test('a Scout list shows its planner the earlier searches and never runs again one that gave none',async t=>{
 const f=await buyerJobsFixture(t),base=profileServices({count:6}),searches=[],plans=[];
 f.payload.main={...f.payload.main,...profileMain()};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{COMPANY_LIST_LANES:1,SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId});
 insert(f,'earlier',{markets:['Sweden'],profiles:[{id:'icp-core'}],count:30},{results:[{domain:'kept.example'}],queryIndex:2,searchShares:[1,0],queries:['good earlier search','dead earlier search']},'2026-12-23T08:00:00Z');
 f.env.COMPANY_LIST_TEST_SERVICES={...base,registry:async({company})=>({status:'found',id:company,industry:{code:'280000'}}),
  generate:p=>{if(p.stage!=='plan')return base.generate(p);plans.push(p);return {queries:p.round?[]:['Dead  Earlier Search','fresh search']};},
  search:async q=>{searches.push(q);return q==='fresh search'?[{url:'https://factory1.example/'}]:[];},
  read:async u=>base.read(u)
 };
 const send=(params={},body,waits=[])=>app.fetch(new Request(f.env.APP_ORIGIN+'/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),f.env,{waitUntil:p=>waits.push(p)});
 const {options}=await (await send({options:'1'})).json(),waits=[];
 const reply=await send({},{action:'start',name:'Learns',count:1,budget:200,minimumScore:80,target:{industries:['28']},profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:options.contextFingerprint},waits);
 assert.ok(reply.ok,JSON.stringify(await reply.clone().json()));
 const {list:{id}}=await reply.json();
 await Promise.all(waits);
 for(let i=0;i<40;i++){
  const jobs=[];
  await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>jobs.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});
  await Promise.all(jobs);
  if(['complete','incomplete'].includes((await readCompanyList(f.env,workspaceId,id)).status))break;
 }
 assert.ok(plans.length>0,'the planner was asked');
 assert.deepEqual(plans[0].earlierSearches,{gaveProvenCompanies:[{query:'good earlier search',companies:1}],gaveNone:['dead earlier search']});
 assert.match(plans[0].instructions,/earlierSearches reports earlier lists/);
 assert.match(plans[0].instructions,/each kind of company the selected profiles describe a search of its own/,'one search per kind of buyer, worded like the company\'s own site');
 assert.match(plans[0].instructions,/at most two of the searches may be worded around events/);
 assert.ok(searches.includes('fresh search'),JSON.stringify(searches));
 assert.ok(!searches.some(q=>/dead\s+earlier\s+search/i.test(q)),'the search that gave none is not paid for again: '+JSON.stringify(searches));
});
