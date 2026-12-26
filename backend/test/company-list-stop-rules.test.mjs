import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {handleCompanyListsRoute,runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import {reserveGroundedSearch,settleGroundedSearch,groundedSearchFee,searchCallFee,groundedSearchesMost,spendLedger,resumeReasoningStep} from '../src/company-list-spend.js';
import {createBuyerSourceSearch} from '../src/buyer-source-search.js';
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

test('AI web searches settle at measured cost; no pause at a search count, a pause only at $5',()=>{
 const s={};
 // gpt-6-luna: $0.10 / $0.50 per million. 2,000 in + 500 out = $0.00045 plus the $0.035 fee.
 for(let i=0;i<20;i++){const ticket=reserveGroundedSearch(s,['gpt-6-luna']);settleGroundedSearch(s,ticket,[{provider:'openai',model:'gpt-6-luna',status:'complete',usage:{input_tokens:2000,output_tokens:500}}]);}
 assert.equal(spendLedger(s).used,20*(450+groundedSearchFee),'twenty searches ran with no count-based stop, each charged its measured cost');
 const ticket=reserveGroundedSearch(s,['gpt-6-luna']);settleGroundedSearch(s,ticket,[]);
 assert.equal(spendLedger(s).used,20*(450+groundedSearchFee),'a search that never called a provider costs nothing');
});

test('a request that made several web searches is charged for each of them',()=>{
 const s={};
 // gpt-6.1-sol: $2 / $10 per million. 28,000 in + 1,200 out = $0.068; four searches at $0.01 = $0.04, not one flat $0.035.
 const four=reserveGroundedSearch(s,['gpt-6.1-sol']);
 settleGroundedSearch(s,four,[{provider:'openai',model:'gpt-6.1-sol',status:'complete',searchCalls:4,usage:{input_tokens:28000,output_tokens:1200}}]);
 assert.equal(spendLedger(s).used,68000+4*searchCallFee);
 // Anthropic can search fifteen times in one request: the reservation holds that much before the call.
 const many=reserveGroundedSearch(s,['claude-sonnet-5-5']);
 assert.ok(many.reserved>=groundedSearchesMost*searchCallFee);
 settleGroundedSearch(s,many,[{provider:'anthropic',model:'claude-sonnet-5-5',status:'complete',searchCalls:15,usage:{input_tokens:1000,output_tokens:100}}]);
 assert.equal(spendLedger(s).used,68000+4*searchCallFee+3000+15*searchCallFee);
 // A request that searched once costs one search, and one that reports no count keeps the flat fee.
 const one=reserveGroundedSearch(s,['gpt-6-luna']);
 settleGroundedSearch(s,one,[{provider:'openai',model:'gpt-6-luna',searchCalls:1,usage:{input_tokens:2000,output_tokens:500}},{provider:'gemini',model:'gpt-6-luna',usage:{input_tokens:2000,output_tokens:500}}]);
 assert.equal(spendLedger(s).used,68000+4*searchCallFee+3000+15*searchCallFee+450+searchCallFee+450+groundedSearchFee);
});

test('an expensive research model is reserved at its worst case, and an unmeasured attempt keeps it, so $5 is never overrun',()=>{
 const s={};
 // claude-fable-5-1 worst case: 30k in x $10 + 15k out x $50 = $1.05, plus the fee; main + fallback reserve both.
 const ticket=reserveGroundedSearch(s,['claude-fable-5-1','gpt-6-luna']);
 assert.ok(ticket.reserved>1050000,'the reservation covers three 5k-token turns on the selected model');
 settleGroundedSearch(s,ticket,[{provider:'anthropic',model:'claude-fable-5-1',status:'failed'}]);
 assert.equal(spendLedger(s).used,1050000+groundedSearchesMost*searchCallFee,'a cut-off attempt with no usage keeps its worst case, the most searches one request can make included');
 settleGroundedSearch(s,ticket,[]);
 assert.equal(spendLedger(s).used,1050000+groundedSearchesMost*searchCallFee,'a ticket settles only once');
 for(let i=0;i<3;i++){const t=reserveGroundedSearch(s,['claude-fable-5-1']);settleGroundedSearch(s,t,[{model:'claude-fable-5-1',usage:{input_tokens:30000,output_tokens:15000}}]);}
 assert.throws(()=>reserveGroundedSearch(s,['claude-fable-5-1']),e=>e.code==='research_spend','the next worst case would pass $5: the run pauses at the checkpoint');
 assert.ok(spendLedger(s).used<=resumeReasoningStep,'spend never passed the approved $5');
});

test('the shared search settles the reservation with the attempts that actually ran, including fallback',async()=>{
 const settled=[];
 const search=createBuyerSourceSearch({},'w',{preferGrounded:true,beforeGrounded:async()=>({id:'t1'}),afterGrounded:async(attempts,ticket)=>settled.push({attempts,ticket}),
  grounded:async()=>({status:'complete',results:[{url:'https://a.example/'}],attempts:[{provider:'anthropic',model:'claude-fable-5-1',status:'failed'},{provider:'openai',model:'gpt-6-luna',status:'complete',usage:{input_tokens:10,output_tokens:10}}]})});
 const rows=await search('steel contractors Denmark');
 assert.equal(rows.length,1);
 assert.equal(settled.length,1);assert.equal(settled[0].ticket.id,'t1');assert.equal(settled[0].attempts.length,2,'primary and fallback attempts both reach the ledger');
 const failing=createBuyerSourceSearch({},'w',{preferGrounded:true,beforeGrounded:async()=>({id:'t2'}),afterGrounded:async(attempts,ticket)=>settled.push({attempts,ticket}),
  credential:async()=>{throw Error('no key');},perplexityCredential:async()=>{throw Error('no key');},
  grounded:async()=>{throw Object.assign(Error('provider down'),{researchAttempts:[{provider:'openai',model:'gpt-6-luna',status:'failed'}]});}});
 await failing('steel contractors Denmark').catch(()=>{});
 assert.equal(settled.length,2);assert.equal(settled[1].ticket.id,'t2');assert.equal(settled[1].attempts[0].status,'failed','a failed attempt is settled too (at its worst case)');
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
