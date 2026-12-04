import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {handleCompanyListsRoute,runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import app from '../src/app.js';

// Whole-run caps (3 Dec 2026, audit finding 4; amended 4 Dec 2026): a blank
// budget runs to the target with the $5 reasoning checkpoint as the brake and
// the allowance as a gauge; an explicit limit stays a real cap whose stop is
// only raised by an explicit approval; one run works inside one 45-minute
// window either way.
const referenceQuote='Builds automated production equipment for factories';
async function setup(t){const f=await buyerJobsFixture(t);f.payload.main.referenceCustomers={rows:[{id:'r1',companyName:'Reference',website:'https://reference.example/'}],analyses:{r1:{sourceEvidence:[{field:'capabilities',quote:referenceQuote,url:'https://reference.example/'}]}}};const {putCustomerState}=await import('../src/customer-state.js');await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});return f;}
const input={action:'start',name:'Swedish matches',count:10,signalIds:['lookalike'],referenceIds:['current:r1'],markets:['Sweden']};
function services(n=10){return {search:async()=>Array.from({length:n},(_,i)=>({url:`https://factory${i}.example/`})),read:async url=>({url,markdown:`Factory${new URL(url).hostname.match(/\d+/)[0]} builds automated production equipment. Operates from Stockholm in Sweden.`}),generate:async p=>{if(p.stage==='review')return {decision:'pass',identityConfirmed:true,marketConfirmed:true,commercialFitConfirmed:true,exclusionsChecked:true,supportedSignalIds:p.candidate.matches.map(m=>m.signalId),reason:'Official company operations and location support the selected reference comparison and seller application.',gaps:[]};if(p.stage==='plan')return {queries:['Sweden production equipment manufacturers']};const page=p.pages.at(-1),company=page.text.split(' ')[0];return {company,website:page.url,commercialFit:{status:'supported',url:page.url,quote:`${company} builds automated production equipment.`,reason:'Relevant to the supplied seller offer.'},identity:{url:page.url,quote:`${company} builds automated production equipment.`},location:{market:'Sweden',label:'Stockholm',url:page.url,quote:'Operates from Stockholm in Sweden.'},matches:[{signalId:'lookalike',url:page.url,quote:`${company} builds automated production equipment.`,referenceId:'current:r1',referenceQuote,strength:90,reason:'Both build automated production equipment.'}]};}};}
async function route(f,body,role='owner',params={},waits=[]){return handleCompanyListsRoute(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users[role].token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{}, {waitUntil:p=>waits.push(p)});}
async function tick(f,now=Date.now()){const waits=[],noop=async()=>{};await app.scheduled({cron:'* * * * *',scheduledTime:now},f.env,{waitUntil:p=>waits.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);}

test('a blank budget runs to the target; the allowance is a gauge, not a pause (owner decision, 4 Dec 2026)',async t=>{
 const f=await setup(t);f.env.COMPANY_LIST_TEST_SERVICES=services();
 const waits=[],{list}=await (await route(f,input,'owner',{},waits)).json();await Promise.all(waits);
 const saved=await readCompanyList(f.env,workspaceId,list.id);
 assert.equal(saved.progress.allowance,400,'the recommended 40 operations per requested company stays visible as a gauge');
 assert.ok(saved.progress.runToTarget,'a blank limit means run to the target, as the form promises');
 for(let i=0;i<10;i++){if((await readCompanyList(f.env,workspaceId,list.id)).status==='complete')break;await tick(f);}
 assert.equal((await readCompanyList(f.env,workspaceId,list.id)).status,'complete');
});

test('an allowance stop resumes only with an explicit added allowance; matches are kept',async t=>{
 const f=await setup(t);f.env.COMPANY_LIST_TEST_SERVICES=services();
 const waits=[],{list:first}=await (await route(f,{...input,budget:10},'owner',{},waits)).json();await Promise.all(waits);await tick(f);
 let list=await readCompanyList(f.env,workspaceId,first.id);
 assert.equal(list.status,'incomplete');assert.equal(list.failureCode,'allowance');
 const kept=list.results.length;assert.ok(kept>0&&kept<10);
 const refused=await route(f,{action:'resume',id:list.id,revision:list.revision});
 assert.equal(refused.status,400,'plain resume does not silently remove the cap');
 assert.match((await refused.json()).error,/Add 10 to 5,000 operations/);
 list=await readCompanyList(f.env,workspaceId,first.id);
 assert.equal(list.progress.operations,10,'the refused resume ran nothing');
 const w2=[];assert.equal((await route(f,{action:'resume',id:list.id,revision:list.revision,budget:200},'owner',{},w2)).status,200);await Promise.all(w2);
 for(let i=0;i<10;i++){list=await readCompanyList(f.env,workspaceId,first.id);if(list.status==='complete')break;await tick(f);}
 assert.equal(list.status,'complete');assert.equal(list.progress.allowance,210);
 assert.ok(list.results.length>=kept,'earlier matches preserved');
});

test('a blank-limit list paused under the old allowance rule resumes to the target without a new cap',async t=>{
 const f=await setup(t);f.env.COMPANY_LIST_TEST_SERVICES=services();
 const waits=[],{list:first}=await (await route(f,input,'owner',{},waits)).json();await Promise.all(waits);
 // Recreate the pre-amendment state: blank limit, allowance spent, paused.
 f.DB.raw.prepare("UPDATE company_lists SET status='incomplete',input_json=json_remove(input_json,'$.runToTarget'),state_json=json_set(state_json,'$.failureCode','allowance','$.operations',400,'$.phase','researching'),lease_until=0 WHERE id=?").run(first.id);
 let list=await readCompanyList(f.env,workspaceId,first.id);
 assert.equal(list.failureCode,'allowance');assert.ok(!list.progress.runToTarget,'setup: an old-rule paused list');
 const w2=[];assert.equal((await route(f,{action:'resume',id:list.id,revision:list.revision},'owner',{},w2)).status,200,'resume needs no added cap any more');await Promise.all(w2);
 for(let i=0;i<10;i++){list=await readCompanyList(f.env,workspaceId,first.id);if(list.status==='complete')break;await tick(f);}
 assert.equal(list.status,'complete','the resumed list ran to its target');
 assert.ok(list.progress.runToTarget,'the list now follows the run-to-target rule');
});

test('one run works inside one 45-minute window; resume opens a fresh window',async t=>{
 const f=await setup(t);f.env.COMPANY_LIST_TEST_SERVICES=services();
 const waits=[],{list:first}=await (await route(f,input,'owner',{},waits)).json();await Promise.all(waits);
 let list=await readCompanyList(f.env,workspaceId,first.id);
 if(list.status!=='complete'){
  f.DB.raw.prepare("UPDATE company_lists SET state_json=json_set(state_json,'$.run.startedAt',?) WHERE id=?").run(Date.now()-46*60000,first.id);
  await tick(f);
  list=await readCompanyList(f.env,workspaceId,first.id);
  assert.equal(list.status,'incomplete');
  assert.equal(list.failureCode,'time_budget');
  assert.match(list.progress.reason,/45-minute/);
  const w2=[];assert.equal((await route(f,{action:'resume',id:list.id,revision:list.revision},'owner',{},w2)).status,200);await Promise.all(w2);
  for(let i=0;i<10;i++){list=await readCompanyList(f.env,workspaceId,first.id);if(list.status==='complete')break;await tick(f);}
 }
 assert.equal(list.status,'complete');
});

test('Pause stops a hot run even with a stale revision; it is idempotent (owner run, 3 Dec: pause lost the revision race ~900 operations)',async t=>{
 const f=await setup(t);
 let entered,release;const seen=new Promise(r=>entered=r),gate=new Promise(r=>release=r),base=services();
 f.env.COMPANY_LIST_TEST_SERVICES={...base,read:async url=>{entered();await gate;return base.read(url);}};
 const waits=[],{list:first}=await (await route(f,input,'owner',{},waits)).json();
 await seen;
 // The runner has checkpointed since the page loaded: the client's revision is stale.
 const stale=await route(f,{action:'pause',id:first.id,revision:first.revision-1||0});
 assert.equal(stale.status,200,await stale.clone().text());
 release();await Promise.all(waits);
 const list=await readCompanyList(f.env,workspaceId,first.id);
 assert.equal(list.status,'canceled');
 assert.match(list.progress.reason,/Paused by you/);
 const again=await route(f,{action:'pause',id:first.id,revision:999});
 assert.equal(again.status,200,'pausing a stopped list is a calm no-op');
 assert.equal((await readCompanyList(f.env,workspaceId,first.id)).status,'canceled');
 // Delete and resume stay strict about the revision.
 assert.equal((await route(f,{action:'delete',id:first.id,revision:list.revision-1})).status,409);
});
