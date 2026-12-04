import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Owner cost decision, 4 Dec 2026 (live Ercon Denmark run): a fresh list re-searched and
// re-read everything earlier lists of the same workspace had already paid to learn, including
// ~10 directory pages that named no usable companies. A new list now starts from prior lists'
// matches in a shared market and never re-reads a list page an earlier list found fruitless.

async function setup(t,services){
 const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.version=1;
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:f.version++,payload:f.payload});
 f.env.COMPANY_LIST_TEST_SERVICES=services;
 return f;
}
function insertPriorList(f,{markets=['Sweden'],results=[],reviews=[]}={}){
 const state={phase:'complete',results,reviews,pending:[],seen:[],queries:[],checked:40,operations:120,allowance:200,receipts:[]};
 f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json) VALUES(?,?,?,?,'complete',?,?)")
  .run(crypto.randomUUID(),workspaceId,f.users.owner.id,'fixture-session-hash',JSON.stringify({name:'Earlier list',count:10,markets,profileIds:['icp-core'],profileMode:'any',signalMode:'off'}),JSON.stringify(state));
}
async function request(f,body,params={},waits=[]){return app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil:p=>waits.push(p)});}
const input={action:'start',name:'Reuse list',count:2,budget:100,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden']};
// The kick-off slice runs in waitUntil and starts consuming seeded candidates at once,
// so onCreated reads the stored state after the insert and before that background work.
async function start(f,onCreated){const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint,waits=[],r=await request(f,{...input,contextFingerprint:fingerprint},{},waits);assert.equal(r.status,200,await r.clone().text());const body=await r.json();await onCreated?.(body.list);await Promise.all(waits);return body.list;}
async function tick(f,now=Date.now()){const waits=[],noop=async()=>{};await app.scheduled({cron:'* * * * *',scheduledTime:now},f.env,{waitUntil:p=>waits.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);}
async function finish(f,id){for(let i=0;i<14;i++){const list=await readCompanyList(f.env,workspaceId,id);if(['complete','incomplete'].includes(list.status))return list;await tick(f,list.progress.nextAttemptAt?list.progress.nextAttemptAt+1:Date.now());}assert.fail('Company-list scheduler did not finish');}
const stateOf=(f,id)=>JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);

test('a new list starts from prior matches in a shared market, before any search',async t=>{
 const services=profileServices({count:2});
 const f=await setup(t,services);
 insertPriorList(f,{markets:['Sweden'],results:[{domain:'factory7.example',website:'https://factory7.example/',company:'Factory7'},{domain:'factory8.example',website:'https://factory8.example/',company:'Factory8'}]});
 insertPriorList(f,{markets:['Germany'],results:[{domain:'other.example',website:'https://other.example/',company:'Other'}]});
 const {id}=await start(f,list=>{
  const state=stateOf(f,list.id);
  assert.deepEqual(state.pending.map(p=>p.url),['https://factory7.example/','https://factory8.example/'],'the shared-market matches are queued first');
  assert.ok(state.pending.every(p=>p.reused),'seeded candidates are marked as reused');
  assert.ok(!state.pending.some(p=>p.url.includes('other.example')),'another market matches are not assumed to fit');
  assert.equal(state.receipts[0].operation,'knowledge_reuse');
 });
 const list=await finish(f,id);
 assert.equal(list.status,'complete',list.progress.reason);
 assert.deepEqual(list.results.map(r=>r.domain).sort(),['factory7.example','factory8.example'],'the reused candidates were verified afresh and matched');
});

test('a list page an earlier list found fruitless is never read again, and the skip is on the record',async t=>{
 const reads=[];
 const services=profileServices({count:2});
 const base=services.search,read=services.read;
 services.search=async q=>[{url:'https://dead-directory.example/members'},...(await base(q))];
 services.read=async url=>{reads.push(url);return read(url);};
 const f=await setup(t,services);
 insertPriorList(f,{markets:['Sweden'],reviews:[{url:'https://dead-directory.example/members',status:'resolved',reason:'This page lists companies; 0 of the 12 it names are queued for their own check.',check:'listed_companies',at:new Date().toISOString()}]});
 const {id}=await start(f,list=>{
  assert.deepEqual(stateOf(f,list.id).knownListPages,['dead-directory.example'],'the fruitless page is known before research starts');
 });
 const list=await finish(f,id);
 assert.equal(list.status,'complete',list.progress.reason);
 assert.ok(!reads.some(u=>u.includes('dead-directory.example')),'the fruitless directory was not read again');
 assert.ok(stateOf(f,id).reviews.some(r=>r.check==='reused_list_page'),'the skip is recorded for the receipts view');
});
