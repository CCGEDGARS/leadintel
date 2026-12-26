import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {startBuyerJob,commandBuyerJob,readBuyerJob,publicBuyerJob} from '../src/buyer-research-store.js';
import {runBuyerResearchJobs} from '../src/buyer-research-runner.js';
import {observeSpecialist} from '../src/ai-task-routing.js';
import {reviewWorkspaceBuyerEvidence} from '../src/ai-routes.js';
import {importAesKey,encryptSecret} from '../src/oauth.js';
import {requestPerplexitySearch,PERPLEXITY_SEARCH_PRICE_USD_MICROS} from '../src/perplexity-request.js';
import {createBuyerAiSpend,withBuyerAiSpend,countedAiRequest,buyerAiWorstCase,buyerAiActual,buyerAiStopUsd} from '../src/buyer-ai-spend.js';

// 26 Dec 2026. A buyer search had no dollar count and no dollar stop: its AI requests left token rows only, the
// contact check left none, and the fee for each web search was not counted at all. The owner approves a test by a
// dollar amount, so the server now holds that amount for one search (body.spendStopUsd, owner only).
const sol={provider:'openai',model:'gpt-6.1-sol'};
const stopError=error=>{assert.equal(error.code,'CREDIT_LIMIT');assert.match(error.message,/AI spending stop/);return true;};
async function job(t,extra={},user='owner'){const f=await buyerJobsFixture(t),row=await startBuyerJob(f.env,workspaceId,f.users[user],{...f.body,...extra});return {f,row,input:JSON.parse(row.input_json)};}
const savedSpend=(f,id)=>JSON.parse(f.DB.raw.prepare('SELECT input_json FROM buyer_research_jobs WHERE id=?').get(id).input_json).aiSpendMicros;
const meterFor=(f,row,options={})=>createBuyerAiSpend(f.env,{jobId:row.id,workspaceId,...options});

test('only an owner sets the stop, between $0.50 and $5, and it is kept with the job',async t=>{
  assert.equal(buyerAiStopUsd(1.234),1.23);assert.equal(buyerAiStopUsd(0.49),0);assert.equal(buyerAiStopUsd(5.01),0);assert.equal(buyerAiStopUsd('x'),0);
  assert.equal((await job(t,{spendStopUsd:1.5})).input.spendStopUsd,1.5);
  assert.equal((await job(t,{spendStopUsd:1.5},'researcher')).input.spendStopUsd,undefined,'A researcher cannot set or lift a stop');
  assert.equal((await job(t)).input.spendStopUsd,undefined);
  for(const bad of [0.2,9,'much']){const f=await buyerJobsFixture(t);await assert.rejects(startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,spendStopUsd:bad}),error=>error.status===400&&/\$0\.50 and \$5/.test(error.message));}
});

test('a request costs its tokens at the model rate plus one cent for every web search it made',()=>{
  assert.equal(buyerAiActual({...sol,search:true},{usage:{input_tokens:50000,output_tokens:2000},search_calls:3}),100000+20000+30000);
  assert.equal(buyerAiActual(sol,{usage:{input_tokens:10000,output_tokens:1000}}),30000,'A reading makes no search');
  assert.ok(buyerAiActual({provider:'perplexity',model:'sonar'},{usage:{input_tokens:10000,output_tokens:1000}})>0,'A model without a listed price is never free');
  assert.equal(buyerAiWorstCase({...sol,search:true}),200000+60000+40000,'OpenAI: at most four searches in one request');
  assert.equal(buyerAiWorstCase({provider:'anthropic',model:'claude-sonnet-5-5',search:true}),200000+60000+150000,'Anthropic: at most fifteen');
});

test('without a stop every request is counted and saved, and none is refused',async t=>{
  const {f,row}=await job(t),meter=meterFor(f,row),env=withBuyerAiSpend(f.env,meter);
  for(let n=0;n<3;n++)await countedAiRequest(env,{...sol,search:true},async()=>({usage:{input_tokens:50000,output_tokens:2000},search_calls:2}));
  assert.equal(meter.used,3*140000);assert.equal(savedSpend(f,row.id),3*140000);
  assert.equal(await countedAiRequest(f.env,sol,async()=>'plain'),'plain','Outside a buyer search nothing is counted');
});

test('with a stop a request that could pass the amount is not sent, and the amount is never passed with requests in flight',async t=>{
  const {f,row}=await job(t,{spendStopUsd:0.5}),stopped=[];
  const meter=meterFor(f,row,{stopUsd:0.5,onStop:error=>stopped.push(error.code)}),env=withBuyerAiSpend(f.env,meter);
  let sent=0,release;const gate=new Promise(resolve=>{release=resolve;});
  const call=()=>countedAiRequest(env,{...sol,search:true},async()=>{sent++;await gate;return {usage:{input_tokens:60000,output_tokens:2000},search_calls:4};});
  // Each request reserves $0.30, so the second waits for the first instead of being sent beside it.
  const first=call(),second=call(),third=call();
  await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(sent,1,'Two requests in flight could cost $0.60 on a stop of $0.50');
  assert.equal(savedSpend(f,row.id),300000,'The reservation is saved before the request goes out');
  release();await first;
  // The first cost $0.18; the second ($0.30 reserved) fits, the third then cannot.
  await second;await assert.rejects(third,stopError);
  assert.equal(sent,2);assert.equal(meter.used,360000);assert.equal(savedSpend(f,row.id),360000);
  assert.ok(meter.used<=meter.limit,'Never more than the owner set');
  assert.deepEqual(stopped,['CREDIT_LIMIT'],'The job is told once');
  await assert.rejects(call(),stopError);assert.equal(sent,2);
});

test('a refused request costs nothing, a request cut off on our side stays counted at half its reservation',async t=>{
  const {f,row}=await job(t),meter=meterFor(f,row),env=withBuyerAiSpend(f.env,meter);
  await assert.rejects(countedAiRequest(env,sol,async()=>{throw Error('OpenAI request failed (429)');}),/429/);
  assert.equal(meter.used,0);
  await assert.rejects(countedAiRequest(env,sol,async()=>{throw Error('AI review timed out');}),/timed out/);
  assert.equal(meter.used,buyerAiWorstCase(sol)/2);assert.equal(savedSpend(f,row.id),buyerAiWorstCase(sol)/2);
});

test('a count that could not be saved goes in with the next one',async t=>{
  const {f,row}=await job(t);let fail=true;
  const DB={prepare:sql=>{if(fail&&/aiSpendMicros/.test(sql))throw Error('database busy');return f.env.DB.prepare(sql);}};
  const meter=createBuyerAiSpend({...f.env,DB},{jobId:row.id,workspaceId}),env=withBuyerAiSpend({...f.env,DB},meter);
  await countedAiRequest(env,sol,async()=>({usage:{input_tokens:10000,output_tokens:1000}}));
  assert.equal(savedSpend(f,row.id),undefined);
  fail=false;await meter.flush();
  assert.equal(savedSpend(f,row.id),30000);
});

// Review finding on the first push: with failing writes three slices spent $0.90 on a stop of $0.50, because each
// new slice started from the unchanged saved count.
test('with a stop a request whose reservation cannot be saved is not sent, so a new slice never gets the amount back',async t=>{
  const {f,row}=await job(t,{spendStopUsd:0.5});let fail=false,sent=0;
  const DB={prepare:sql=>{if(fail&&/aiSpendMicros/.test(sql))throw Error('database busy');return f.env.DB.prepare(sql);}},broken={...f.env,DB};
  const slice=()=>{const meter=createBuyerAiSpend(broken,{jobId:row.id,workspaceId,used:savedSpend(f,row.id),stopUsd:0.5});return withBuyerAiSpend(broken,meter);};
  const call=env=>countedAiRequest(env,{...sol,search:true},async()=>{sent++;return {usage:{input_tokens:60000,output_tokens:2000},search_calls:4};});
  await call(slice());assert.equal(sent,1);assert.equal(savedSpend(f,row.id),180000);
  fail=true;
  for(let n=0;n<3;n++)await assert.rejects(call(slice()),error=>error.code==='AI_SPEND_UNSAVED');
  assert.equal(sent,1,'Nothing is sent while the count cannot be saved');
  // A correction that cannot be saved leaves the larger reservation: saved is never less than spent.
  fail=false;const env=slice();let inside;
  const late=countedAiRequest(env,{...sol,search:true},async()=>{sent++;fail=true;inside=savedSpend(f,row.id);return {usage:{input_tokens:1000,output_tokens:100},search_calls:1};});
  await late;fail=false;
  assert.equal(inside,480000);assert.equal(savedSpend(f,row.id),480000);
  await assert.rejects(call(slice()),stopError);assert.equal(sent,2);
});

test('the search planner\'s own model request is counted, and is not sent once the stop is reached',async t=>{
  const {planBuyerSearch}=await import('../src/buyer-search-plan.js'),fs=await import('node:fs');
  const {f,row}=await job(t,{spendStopUsd:0.5});let sent=0;
  try{f.DB.raw.exec(fs.readFileSync(new URL('../migrations/0010_workspace_ai_integrations.sql',import.meta.url),'utf8'));}catch{}
  f.env.OAUTH_TOKEN_ENCRYPTION_KEY=Buffer.alloc(32,7).toString('base64');
  f.DB.raw.prepare('INSERT INTO workspace_ai_integrations(workspace_id,provider,encrypted_api_key,key_hint,model,active) VALUES(?,?,?,?,?,1)').run(workspaceId,'openai',await encryptSecret('plan-fixture-key',await importAesKey(f.env.OAUTH_TOKEN_ENCRYPTION_KEY)),'fixture','gpt-6-luna');
  f.env.COPILOT_FETCH_IMPL=async()=>{sent++;return new Response(JSON.stringify({output_text:'{"indices":[1],"findMorePeople":true}',usage:{input_tokens:4000,output_tokens:200}}),{status:200,headers:{'Content-Type':'application/json'}});};
  const input={candidate:{...f.candidate,people:[]},profile:{priorityOffers:'Workforce rental',decisionMakers:'CEO, Production Manager'},queries:['a','b','c','d'],pages:[]};
  const meter=meterFor(f,row,{stopUsd:0.5}),plan=await planBuyerSearch(withBuyerAiSpend(f.env,meter),workspaceId,input);
  assert.equal(plan.provider,'openai');assert.equal(sent,1);
  assert.equal(meter.used,400+100,'4,000 tokens in and 200 out on gpt-6-luna');assert.equal(savedSpend(f,row.id),500);
  const full=meterFor(f,row,{stopUsd:0.5,used:499000}),held=await planBuyerSearch(withBuyerAiSpend(f.env,full),workspaceId,input);
  assert.equal(sent,1,'The planner sends nothing at the stop');assert.equal(held.provider,'rules');
});

test('every specialist request of a buyer search is counted, with its searches',async t=>{
  const {f,row}=await job(t),meter=meterFor(f,row),env=withBuyerAiSpend(f.env,meter);
  await observeSpecialist(env,workspaceId,{provider:'openai',model:'gpt-6.1-sol'},'primary_web_search',async()=>({usage:{input_tokens:20000,output_tokens:1000},search_calls:2}));
  await observeSpecialist(env,workspaceId,{provider:'openai',model:'gpt-6.1-sol'},'company_dossier_extraction',async()=>({usage:{input_tokens:5000,output_tokens:1000},search_calls:0}));
  assert.equal(meter.used,(40000+10000+20000)+(10000+10000));
});

test('a Perplexity search is counted at its list price when answered, and not sent once the stop is reached',async t=>{
  const {f,row}=await job(t,{spendStopUsd:0.5}),credential={apiKey:'fixture-key'};let sent=0;
  const fetchImpl=async()=>{sent++;return Response.json({results:[{url:'https://example.test/a',title:'A'}]});};
  const meter=meterFor(f,row,{stopUsd:0.5,used:490000}),env=withBuyerAiSpend(f.env,meter);
  await requestPerplexitySearch(env,workspaceId,{credential,query:'first',fetchImpl});
  await requestPerplexitySearch(env,workspaceId,{credential,query:'second',fetchImpl});
  assert.equal(meter.used,490000+2*PERPLEXITY_SEARCH_PRICE_USD_MICROS);
  await assert.rejects(requestPerplexitySearch(env,workspaceId,{credential,query:'third',fetchImpl}),stopError);
  assert.equal(sent,2);
  const failing=meterFor(f,row,{stopUsd:0.5}),failed=await requestPerplexitySearch(withBuyerAiSpend(f.env,failing),workspaceId,{credential,query:'refused',fetchImpl:async()=>Response.json({error:'bad key'},{status:401})});
  assert.equal(failed.status,401);assert.equal(failing.used,0,'An unanswered search is not billed');
});

test('the contact check is counted and its row keeps the model and the tokens',async t=>{
  const {f,row}=await job(t),meter=meterFor(f,row),audits=[];
  const secret=btoa(String.fromCharCode(...new Uint8Array(32).fill(9))),encrypted=await encryptSecret('fixture-provider-key',await importAesKey(secret));
  const DB={prepare(sql){let args=[];return {bind(...v){args=v;return this;},async all(){return {results:[{provider:'openai',active:true}]};},
    async first(){return sql.includes('FROM workspace_research_settings')?{primary_provider:'openai',secondary_provider:null}:sql.includes('FROM workspace_ai_integrations')&&args[1]==='openai'?{provider:'openai',encrypted_api_key:encrypted,model:'gpt-6.1-sol'}:null;},
    async run(){if(sql.includes('audit_events'))audits.push(args);return {meta:{changes:1}};}};}};
  const result=await reviewWorkspaceBuyerEvidence({OAUTH_TOKEN_ENCRYPTION_KEY:secret,DB,BUYER_AI_SPEND:meter},'w',{company:'Example',people:[{id:'a',name:'Anna Buyer',role:'CEO'}],evidence:[{url:'https://example.com/team',excerpt:'Anna Buyer CEO'}]},
    {generate:async()=>({text:JSON.stringify({reviewed_person_ids:['a'],conflicts:[]}),usage:{input_tokens:12000,output_tokens:900}})});
  assert.equal(result.supervisor.status,'complete',JSON.stringify(result));
  assert.equal(meter.used,24000+9000);
  const metadata=JSON.parse(audits.flat().find(value=>typeof value==='string'&&value.includes('evidence_count')));
  assert.equal(metadata.model,'gpt-6.1-sol');assert.equal(metadata.input_tokens,12000);assert.equal(metadata.output_tokens,900);
});

// Through the real runner: the job's own environment carries the count, so a helper that sends an AI request with
// it is held by the stop, and the job pauses like the Firecrawl credit pause.
async function runnerJob(t,extra){
  const j=await job(t,extra);let asked=0;
  const ai=env=>countedAiRequest(env,{...sol,search:true},async()=>{asked++;return {usage:{input_tokens:50000,output_tokens:2000},search_calls:3};});
  t.mock.method(globalThis,'fetch',async()=>new Response('Access denied',{status:403}));
  const services={search:async()=>[],read:async()=>{throw Object.assign(Error('refused'),{publisher:true});},dossier:async env=>{await ai(env);return {status:'complete',people:[],facts:[],channels:[],sources:[],passes:[]};},independent:async()=>({status:'not_configured',results:[]}),registry:async()=>({status:'not_found'}),
    review:async env=>{await ai(env);return {provider:'controlled-review',supervisor:{status:'complete',reviewedPersonIds:[],findings:[]},conflicts:[]};}};
  const run=async()=>{for(let n=0;n<12;n++){await runBuyerResearchJobs(j.f.env,{jobId:j.row.id,maxJobs:1,windowMs:20000,services});const row=await readBuyerJob(j.f.env,workspaceId,{id:j.row.id});if(!['queued','running'].includes(row.status))return row;}return readBuyerJob(j.f.env,workspaceId,{id:j.row.id});};
  return {...j,run,asked:()=>asked};
}

test('a job whose spend has reached the owner\'s stop sends no AI request, pauses, and a resume without a higher stop pauses again',async t=>{
  const r=await runnerJob(t,{spendStopUsd:0.5});
  r.f.DB.raw.prepare("UPDATE buyer_research_jobs SET input_json=json_set(input_json,'$.aiSpendMicros',450000) WHERE id=?").run(r.row.id);
  const row=await r.run(),diagnostics=JSON.parse(row.diagnostic_json);
  assert.equal(r.asked(),0,'No AI request may be sent');
  assert.equal(row.status,'needs_review');assert.equal(diagnostics.at(-1).code,'credit_limit');assert.match(diagnostics.at(-1).reason,/AI spending stop of \$0\.50/);
  assert.equal(JSON.parse(row.input_json).aiSpendMicros,450000,'A refused request leaves the count as it was');
  assert.match((await publicBuyerJob(r.f.env,row)).progress.label,/AI spending stop/);
  await commandBuyerJob(r.f.env,workspaceId,r.f.users.owner,{action:'resume',jobId:row.id,expectedRevision:row.revision});
  const again=await r.run();
  assert.equal(r.asked(),0);assert.equal(again.status,'needs_review');assert.equal(JSON.parse(again.diagnostic_json).at(-1).code,'credit_limit');
  // The owner raises the stop on the resume: the search goes on and the earlier spend stays counted.
  await commandBuyerJob(r.f.env,workspaceId,r.f.users.owner,{action:'resume',jobId:again.id,expectedRevision:again.revision,spendStopUsd:2});
  const raised=await r.run(),input=JSON.parse(raised.input_json);
  assert.ok(r.asked()>0,'The search continues under the higher stop');
  assert.equal(input.spendStopUsd,2);assert.equal(input.aiSpendMicros,450000+r.asked()*150000);
  assert.notEqual(JSON.parse(raised.diagnostic_json).at(-1).code,'credit_limit');
});

test('a job without a stop runs as before and saves what its AI requests cost',async t=>{
  const r=await runnerJob(t),row=await r.run();
  assert.ok(r.asked()>0);assert.equal(JSON.parse(row.input_json).aiSpendMicros,r.asked()*150000);
  assert.notEqual(JSON.parse(row.diagnostic_json).at(-1)?.code,'credit_limit');
});
