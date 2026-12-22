import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {handleCompanyListsRoute,runCompanyListJobs} from '../src/company-lists.js';
import {scoutBillingHold} from '../src/scout-discovery.js';

for(const [kind,state] of [
 ['quota',{scoutAudit:{stop:'scout_quota',receipts:[{billing:'recorded'}]}}],
 ['search',{scoutAudit:{receipts:[{billing:'reserved'}]}}],
 ['reasoning',{scoutReasoningHold:true}],
 ['missing receipt',{scoutAudit:{receipts:[{billing:'unknown'}]}}],
]){
 test('A retained '+kind+' hold blocks new dispatch after a rollback and stays visible on reload',async t=>{
  const {DB,env,users:{owner}}=await buyerJobsFixture(t);
  env.SCOUT_DISCOVERY_MODE='off';
  const id='held-list',message=kind==='quota'?'scout_quota':'scout_spend_unknown';
  const saved={...state,queries:[],pending:[],results:[],reviews:[],checked:1,operations:2,allowance:20,reasoningSpend:{used:1234,limit:5000000}};
  const input={count:2,name:'Fixture',markets:['Norway'],budget:20};
  DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json) VALUES(?,?,?,?,'canceled',?,?)")
   .run(id,workspaceId,owner.id,owner.sessionTokenHash,JSON.stringify(input),JSON.stringify(saved));
  const call=(query={},body)=>handleCompanyListsRoute(new Request(env.APP_ORIGIN+'/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...query}),{
   method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+owner.token,Origin:env.APP_ORIGIN,'Content-Type':'application/json'},
   ...(body?{body:JSON.stringify(body)}:{})
  }),env);
  const {list}=await (await call({id})).json();
  assert.equal(list.progress.scoutHold,message);
  assert.equal((await (await call()).json()).lists[0].progress.scoutHold,message);
  for(const action of ['resume','extend','buyer']){
   const attempt=await call({},{id,revision:list.revision,action,domain:'maker.example',count:1,budget:10});
   assert.equal(attempt.status,409);
   assert.match((await attempt.json()).error,/billing hold/);
  }
  assert.equal((await (await call({id})).json()).list.revision,list.revision);
  let dispatches=0;
  DB.raw.prepare("UPDATE company_lists SET status='queued' WHERE id=?").run(id);
  await runCompanyListJobs(env,{jobId:id,services:{generate:async()=>dispatches++,search:async()=>dispatches++,read:async()=>dispatches++}});
  const job=(await (await call({id})).json()).list;
  assert.equal(dispatches,0);assert.equal(job.status,'incomplete');assert.equal(job.failureCode,message);
  assert.deepEqual(job.progress.reasoningSpend,saved.reasoningSpend);
 });
}
test('An ordinary list, an expired allowance and a recorded Scout receipt do not create a billing hold',()=>{
 for(const state of [{},{failureCode:'allowance'},{scoutAudit:{receipts:[{billing:'recorded'}]}}])assert.equal(scoutBillingHold(state),'');
});

test('A stale or repurposed list pointer never silently starts an ordinary job or a paid lookup',async t=>{
 const {startBuyerJob}=await import('../src/buyer-research-store.js');
 const {DB,env,users:{owner},body}=await buyerJobsFixture(t);
 const base={...body,peopleFirst:true,fullResearch:true,scoutCompanyListId:'old-list'};
 await assert.rejects(startBuyerJob(env,workspaceId,owner,base),{status:409});
 env.SCOUT_DISCOVERY_MODE='scout_first';
 env.SCOUT_DISCOVERY_WORKSPACE=workspaceId;
 for(const change of [{paidResearch:true},{paidEmailLimit:1},{websiteScanId:'other'},{fullResearch:false},{peopleFirst:false},{}])
  await assert.rejects(startBuyerJob(env,workspaceId,owner,{...base,...change}),{status:409});
 assert.equal(DB.raw.prepare('SELECT count(*) n FROM buyer_research_jobs').get().n,0);
 assert.equal(DB.raw.prepare('SELECT count(*) n FROM additional_contact_attempts').get().n,0);
});

// Lists stopped before reasoning reservations were kept as charges held only the pending ids.
for(const [kind,extra,held] of [
 ['legacy pending reasoning',{},false],
 ['pending reasoning beside an unsettled search',{scoutAudit:{receipts:[{billing:'reserved'}]}},true],
 // Denmark list 7a96f965, 22 Dec 2026: a Firecrawl search cut at 6 s left this receipt and stop behind.
 ['a slow Firecrawl search left unknown',{scoutAudit:{stop:'scout_spend_unknown',receipts:[{provider:'openai',billing:'recorded'},
  {provider:'firecrawl',stage:'firecrawl_recovery',reservedMicros:0,reservedCredits:2,billing:'unknown',status:'failed',at:'2026-12-22T16:04:16.920Z'}]}},false],
 // Codex P2 on PR 1386: a page read charged above its one credit throws before credits are copied.
 ['a page read charged above its reservation',{scoutAudit:{stop:'scout_spend_unknown',receipts:[
  {provider:'firecrawl',stage:'recovery_read',reservedCredits:1,billing:'unknown',status:'failed',at:'2026-12-22T16:04:16.920Z'}]}},true],
 ['a Firecrawl search left unknown by current code',{scoutAudit:{stop:'scout_spend_unknown',receipts:[
  {provider:'firecrawl',stage:'firecrawl_recovery',reservedMicros:0,reservedCredits:2,billing:'unknown',status:'failed',at:'2026-12-22T18:00:00.000Z'}]}},true],
 ['a Firecrawl charge above its reservation',{scoutAudit:{stop:'scout_spend_unknown',receipts:[
  {provider:'firecrawl',reservedMicros:0,reservedCredits:2,credits:4,billing:'unknown'}]}},true],
 ['an unknown AI web search',{scoutAudit:{stop:'scout_spend_unknown',receipts:[{provider:'openai',reservedMicros:370000,billing:'unknown'}]}},true],
]){
 test('Resume through the route: '+kind+(held?' stays held':' is released'),async t=>{
  const {DB,env,users:{owner}}=await buyerJobsFixture(t);
  const id='legacy-list';
  const saved={...extra,failureCode:'scout_spend_unknown',scoutReasoningPending:[48],queries:[],pending:[],results:[],reviews:[],checked:12,operations:62,allowance:20,reasoningSpend:{used:340318,limit:5000000}};
  DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json) VALUES(?,?,?,?,'incomplete',?,?)")
   .run(id,workspaceId,owner.id,owner.sessionTokenHash,JSON.stringify({count:2,name:'Fixture',markets:['Denmark'],budget:20}),JSON.stringify(saved));
  const call=(query={},body)=>handleCompanyListsRoute(new Request(env.APP_ORIGIN+'/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...query}),{
   method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+owner.token,Origin:env.APP_ORIGIN,'Content-Type':'application/json'},
   ...(body?{body:JSON.stringify(body)}:{})
  }),env);
  const {list}=await (await call({id})).json();
  // The customer UI hides Resume while progress.scoutHold is set, so the projection must agree with the route.
  const library=(await (await call()).json()).lists[0];
  assert.equal(list.progress.scoutHold,held?'scout_spend_unknown':undefined);
  assert.equal(library.progress.scoutHold,held?'scout_spend_unknown':undefined);
  if(!held)assert.equal(list.failureCode,'');
  const attempt=await call({},{id,revision:list.revision,action:'resume'});
  if(held){assert.equal(attempt.status,409);assert.match((await attempt.json()).error,/billing hold/);return;}
  assert.equal(attempt.status,200,await attempt.clone().text());
  const row=DB.raw.prepare('SELECT status,state_json FROM company_lists WHERE id=?').get(id);
  const state=JSON.parse(row.state_json);
  assert.notEqual(state.failureCode,'scout_spend_unknown');
  assert.deepEqual(state.scoutReasoningPending,[]);
  assert.equal(state.reasoningSpend.used,340318);
  assert.equal(row.status,'queued');
 });
}
