import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {handleCompanyListsRoute,runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import {reserveGroundedSearch,groundedSearchEstimate,spendLedger,resumeReasoningStep} from '../src/company-list-spend.js';
import app from '../src/app.js';

// Owner rule, 9 Dec 2026: a company-list run is interrupted only at the target or the $5 AI reasoning checkpoint.
// (1) AI web searches are charged to the $5 ledger instead of pausing at a separate three-search cap.
// (2) A list paused under the old three-search cap resumes without a search approval.
// (3) Same-trade companies that buy capacity or workforce are judged as buyers (Ercon → Denmark Tier C ruling).
const referenceQuote='Builds automated production equipment for factories';
async function setup(t){const f=await buyerJobsFixture(t);f.payload.main.referenceCustomers={rows:[{id:'r1',companyName:'Reference',website:'https://reference.example/'}],analyses:{r1:{sourceEvidence:[{field:'capabilities',quote:referenceQuote,url:'https://reference.example/'}]}}};const {putCustomerState}=await import('../src/customer-state.js');await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});return f;}
const input={action:'start',name:'Swedish matches',count:10,signalIds:['lookalike'],referenceIds:['current:r1'],markets:['Sweden']};
function services(seen=[]){return {search:async()=>Array.from({length:10},(_,i)=>({url:`https://factory${i}.example/`})),read:async url=>({url,markdown:`Factory${new URL(url).hostname.match(/\d+/)[0]} builds automated production equipment. Operates from Stockholm in Sweden.`}),generate:async p=>{seen.push(p);if(p.stage==='review')return {decision:'pass',identityConfirmed:true,marketConfirmed:true,commercialFitConfirmed:true,exclusionsChecked:true,supportedSignalIds:p.candidate.matches.map(m=>m.signalId),reason:'Official company operations and location support the selected reference comparison and seller application.',gaps:[]};if(p.stage==='plan')return {queries:['Sweden production equipment manufacturers']};const page=p.pages.at(-1),company=page.text.split(' ')[0];return {company,website:page.url,commercialFit:{status:'supported',url:page.url,quote:`${company} builds automated production equipment.`,reason:'Relevant to the supplied seller offer.'},identity:{url:page.url,quote:`${company} builds automated production equipment.`},location:{market:'Sweden',label:'Stockholm',url:page.url,quote:'Operates from Stockholm in Sweden.'},matches:[{signalId:'lookalike',url:page.url,quote:`${company} builds automated production equipment.`,referenceId:'current:r1',referenceQuote,strength:90,reason:'Both build automated production equipment.'}]};}};}
async function route(f,body,role='owner',params={},waits=[]){return handleCompanyListsRoute(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users[role].token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{}, {waitUntil:p=>waits.push(p)});}
async function tick(f,now=Date.now()){const waits=[],noop=async()=>{};await app.scheduled({cron:'* * * * *',scheduledTime:now},f.env,{waitUntil:p=>waits.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);}

test('AI web searches are charged to the $5 ledger; no pause at a search count, a pause only at $5',()=>{
 const s={};
 for(let i=0;i<10;i++)reserveGroundedSearch(s);
 assert.equal(spendLedger(s).used,10*groundedSearchEstimate,'ten searches ran with no count-based stop and were charged');
 const fit=Math.floor(resumeReasoningStep/groundedSearchEstimate);
 for(let i=10;i<fit;i++)reserveGroundedSearch(s);
 assert.throws(()=>reserveGroundedSearch(s),e=>e.code==='research_spend','the only stop is the $5 reasoning checkpoint');
});

test('a standard list paused under the old three-search cap resumes without a search approval and reaches its target',async t=>{
 const f=await setup(t);f.env.COMPANY_LIST_TEST_SERVICES=services();
 const waits=[],{list:first}=await (await route(f,input,'owner',{},waits)).json();await Promise.all(waits);
 f.DB.raw.prepare("UPDATE company_lists SET status='incomplete',state_json=json_set(state_json,'$.failureCode','search_budget','$.groundedQueries',3),lease_until=0 WHERE id=?").run(first.id);
 let list=await readCompanyList(f.env,workspaceId,first.id);
 assert.equal(list.failureCode,'search_budget');
 const w2=[],resumed=await route(f,{action:'resume',id:list.id,revision:list.revision},'owner',{},w2);
 assert.equal(resumed.status,200,await resumed.clone().text());await Promise.all(w2);
 for(let i=0;i<10;i++){list=await readCompanyList(f.env,workspaceId,first.id);if(list.status==='complete')break;await tick(f);}
 assert.equal(list.status,'complete');
});

test('assessment and review are told that same-trade capacity and workforce buyers are buyers, not competitor exclusions',async t=>{
 const f=await setup(t),seen=[];f.env.COMPANY_LIST_TEST_SERVICES=services(seen);
 const waits=[],{list:first}=await (await route(f,input,'owner',{},waits)).json();await Promise.all(waits);
 for(let i=0;i<10;i++){if((await readCompanyList(f.env,workspaceId,first.id)).status==='complete')break;await tick(f);}
 for(const stage of ['assess','review']){
  const calls=seen.filter(p=>p.stage===stage);
  assert.ok(calls.length,'the '+stage+' stage ran');
  for(const p of calls){
   assert.match(p.instructions,/same trade as the seller is not a competitor exclusion by itself/);
   assert.match(p.instructions,/overflow production or installation capacity, or hires in skilled workforce/);
  }
 }
});
