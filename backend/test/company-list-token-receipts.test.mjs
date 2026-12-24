import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import {importAesKey,encryptSecret} from '../src/oauth.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Live, 24 Nov 2026: a customer's list made 93 reasoning calls in three minutes and reached the monthly spending limit
// of the customer's provider account. Nothing stored said how many tokens a call or the list had used, so what a list
// costs could only be guessed. The provider's answer carries the counts; the list keeps them: on the receipt of the
// call, and summed per model for the whole list, because only the last 250 receipts are kept.
// These tests go through the workspace's own reasoning provider (a connected key and the provider's HTTP answer),
// not through the `generate` test service, which has no token counts.
async function setup(t,{answer=(prompt,fixture)=>fixture(prompt),anthropic=false}={}){
 const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.version=1;
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:f.version++,payload:f.payload});
 try{f.DB.raw.exec(fs.readFileSync(new URL('../migrations/0010_workspace_ai_integrations.sql',import.meta.url),'utf8'));}catch{}
 f.env.OAUTH_TOKEN_ENCRYPTION_KEY=Buffer.alloc(32,7).toString('base64');
 f.DB.raw.prepare('INSERT INTO workspace_ai_integrations(workspace_id,provider,encrypted_api_key,key_hint,model,active) VALUES(?,?,?,?,?,1)').run(workspaceId,anthropic?'anthropic':'openai',await encryptSecret('token-receipts-fixture-key',await importAesKey(f.env.OAUTH_TOKEN_ENCRYPTION_KEY)),'fixture',anthropic?'claude-sonnet-5-5':'gpt-6.1-sol');
 const services=profileServices({count:1}),served=[];
 f.env.COMPANY_LIST_TEST_SERVICES={search:services.search,read:services.read};
 // The provider's HTTP answer: the fixture's reasoning answer as text, with the token counts a provider reports.
 f.env.COPILOT_FETCH_IMPL=async(url,init={})=>{
  assert.match(String(url),anthropic?/^https:\/\/api\.anthropic\.com\/v1\/messages$/:/^https:\/\/api\.openai\.com\/v1\/responses$/);
  const body=JSON.parse(init.body),content=body.messages?.[0].content,parts=Array.isArray(content)?content:null;
  const prompt=JSON.parse(anthropic?(parts?parts.map(part=>part.text).join(''):content):body.input),call={parts,stage:prompt.stage,model:body.model,...await answer(prompt,services.generate,served.length)};
  served.push(call);
  if(call.http)return new Response(JSON.stringify({error:{message:'upstream failed'}}),{status:call.http,headers:{'Content-Type':'application/json'}});
  if(anthropic)return Response.json({content:[{type:'text',text:call.text}],usage:{input_tokens:call.input-(call.reused||0),cache_read_input_tokens:call.reused||0,output_tokens:call.output}});
  return new Response(JSON.stringify({output_text:call.text,usage:{input_tokens:call.input,output_tokens:call.output}}),{status:200,headers:{'Content-Type':'application/json'}});
 };
 return {f,served};
}
const sizes={plan:[400,40],assess:[9000,700],review:[3000,150]};
const priced=async(prompt,fixture)=>({text:JSON.stringify(await fixture(prompt)),input:sizes[prompt.stage][0],output:sizes[prompt.stage][1]});
async function request(f,body,params={},waits=[]){return app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil:p=>waits.push(p)});}
const input={action:'start',name:'Counted list',count:1,budget:100,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden']};
async function start(f){const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint,waits=[],r=await request(f,{...input,contextFingerprint:fingerprint},{},waits);assert.equal(r.status,200,await r.clone().text());const body=await r.json();await Promise.all(waits);return body.list;}
async function tick(f,now=Date.now()){const waits=[],noop=async()=>{};await app.scheduled({cron:'* * * * *',scheduledTime:now},f.env,{waitUntil:p=>waits.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);}
async function finish(f,id){for(let i=0;i<14;i++){const list=await readCompanyList(f.env,workspaceId,id);if(['complete','incomplete'].includes(list.status))return list;await tick(f,list.progress.nextAttemptAt?list.progress.nextAttemptAt+1:Date.now());}assert.fail('Company-list scheduler did not finish');}
const stateOf=(f,id)=>JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);
const sum=(rows,key)=>rows.reduce((n,row)=>n+(row[key]||0),0);

test('every reasoning call of a list keeps the tokens the provider reported, and the list keeps their sum per model',async t=>{
 const {f,served}=await setup(t,{answer:priced});
 const list=await finish(f,(await start(f)).id);
 assert.equal(list.status,'complete',list.progress.reason);assert.equal(list.results.length,1);
 assert.ok(served.some(c=>c.stage==='plan')&&served.some(c=>c.stage==='assess')&&served.some(c=>c.stage==='review'),'setup: the three kinds of call were made');
 const state=stateOf(f,list.id),asked=state.receipts.filter(r=>['analysis','evidence_review'].includes(r.operation));
 assert.equal(asked.length,served.length,'one receipt per call');
 for(const receipt of asked){
  assert.equal(receipt.provider,'openai');
  // Bulk stages route to the small tier; the final review keeps the selected model.
  const review=receipt.operation==='evidence_review';
  assert.equal(receipt.model,review?'gpt-6.1-sol':'gpt-6-luna',receipt.operation+' '+receipt.target);
  assert.equal(receipt.routing,review?undefined:'bulk');
  const [input,output]=review?sizes.review:receipt.target==='search plan'?sizes.plan:sizes.assess;
  assert.equal(receipt.input,input,receipt.operation+' '+receipt.target);assert.equal(receipt.output,output);
 }
 const byModel=model=>served.filter(c=>c.model===model);
 assert.ok(byModel('gpt-6-luna').length&&byModel('gpt-6.1-sol').length,'setup: both tiers were asked');
 assert.deepEqual(state.modelUse,{
  'openai:gpt-6-luna':{calls:byModel('gpt-6-luna').length,input:sum(byModel('gpt-6-luna'),'input'),output:sum(byModel('gpt-6-luna'),'output')},
  'openai:gpt-6.1-sol':{calls:byModel('gpt-6.1-sol').length,input:sum(byModel('gpt-6.1-sol'),'input'),output:sum(byModel('gpt-6.1-sol'),'output')}
 });
 // A page read, a search or a register check is not a reasoning call and carries no token counts.
 for(const receipt of state.receipts.filter(r=>!asked.includes(r)))assert.equal(Object.hasOwn(receipt,'input')||Object.hasOwn(receipt,'output'),false,receipt.operation);
});

test('an answer that cannot be used was still paid for and is counted; a call the provider refused is not',async t=>{
 let refused=0,unusable=0;
 const {f,served}=await setup(t,{answer:async(prompt,fixture,index)=>{
  if(prompt.stage==='assess'&&!refused++)return {http:500};
  if(prompt.stage==='assess'&&!unusable++)return {text:'I could not decide.',input:9000,output:25};
  return priced(prompt,fixture);
 }});
 const list=await finish(f,(await start(f)).id),state=stateOf(f,list.id);
 const paid=served.filter(c=>!c.http);
 assert.ok(served.some(c=>c.http===500),'setup: one call was refused');assert.ok(paid.some(c=>c.text==='I could not decide.'),'setup: one answer was unusable');
 // The unusable bulk answer escalates to the selected model inside the same
 // operation; both attempts are paid and both are counted per model.
 const byModel=model=>paid.filter(c=>c.model===model);
 assert.deepEqual(state.modelUse,{
  'openai:gpt-6-luna':{calls:byModel('gpt-6-luna').length,input:sum(byModel('gpt-6-luna'),'input'),output:sum(byModel('gpt-6-luna'),'output')},
  'openai:gpt-6.1-sol':{calls:byModel('gpt-6.1-sol').length,input:sum(byModel('gpt-6.1-sol'),'input'),output:sum(byModel('gpt-6.1-sol'),'output')}
 });
 const escalated=state.receipts.filter(r=>r.routing==='escalated');
 assert.equal(escalated.length,1,'the unusable bulk answer escalated once');
 assert.equal(escalated[0].bulkInput,9000);assert.equal(escalated[0].bulkOutput,25);
 assert.equal(escalated[0].model,'gpt-6.1-sol');assert.equal(escalated[0].bulkAnswer,'no_json');
 const failed=state.receipts.filter(r=>r.status==='failed'&&r.operation==='analysis');
 assert.equal(failed.filter(r=>!Object.hasOwn(r,'input')).length,1,'the refused call has none');
});

test('a list researched through the test reasoning service keeps no token counts',async t=>{
 const {f}=await setup(t);f.env.COMPANY_LIST_TEST_SERVICES=profileServices({count:1});
 const list=await finish(f,(await start(f)).id),state=stateOf(f,list.id);
 assert.equal(list.status,'complete');assert.equal(Object.hasOwn(state,'modelUse'),false);
});

test('a spend-paused list resumes only after the explicit $5 approval (3 Dec 2026: the approval applies to every path, not only Ask tasks)',async t=>{
 const {f,served}=await setup(t,{answer:priced});
 const {id}=await start(f);
 const state=stateOf(f,id);
 Object.assign(state,{phase:'planning',results:[],pending:[],queries:[],queryIndex:0,seen:[],round:0,roundStart:null,noProgressRounds:0,
  checked:20,yieldBaseline:{checked:0,matches:0},operations:100,allowance:400,failureCode:'research_spend',
  reasoningSpend:{used:999999,limit:1000000}});
 f.DB.raw.prepare("UPDATE company_lists SET status='incomplete',state_json=?,lease_until=0 WHERE id=?").run(JSON.stringify(state),id);
 const before=served.length,paused=await readCompanyList(f.env,workspaceId,id),waits=[];
 const refused=await request(f,{action:'resume',id,revision:paused.revision},{},[]);
 assert.equal(refused.status,400,'a plain resume does not silently reopen spending');
 assert.match((await refused.json()).error,/\$5/);
 const stale=await request(f,{action:'resume',id,revision:paused.revision,additionalReasoningUsd:1},{},[]);
 assert.equal(stale.status,400,'the old $1 step is refused, so a stale page cannot under-approve');
 const resumed=await request(f,{action:'resume',id,revision:paused.revision,additionalReasoningUsd:5},{},waits);
 assert.equal(resumed.status,200,await resumed.clone().text());
 await Promise.all(waits);
 const complete=await finish(f,id);
 assert.equal(complete.status,'complete',complete.progress.reason);
 assert.equal(complete.results.length,1);
 assert.ok(complete.progress.operations>100);
 assert.ok(complete.progress.reasoningSpend.used>1000000);
 assert.ok(served.length>before);
});

test('bulk stages route to the provider small tier; review and escalations keep the selected model (owner cost decision, 4 Dec 2026)',async()=>{
 const {routeStageModel}=await import('../src/company-list-spend.js');
 assert.deepEqual(routeStageModel({provider:'openai',model:'gpt-6-astra',stage:'plan'}),{model:'gpt-6-luna',tier:'bulk'});
 assert.deepEqual(routeStageModel({provider:'openai',model:'gpt-6-astra',stage:'assess'}),{model:'gpt-6-luna',tier:'bulk'});
 assert.deepEqual(routeStageModel({provider:'openai',model:'gpt-6-astra',stage:'review'}),{model:'gpt-6-astra',tier:'selected'},'the final judgment stays on the selected model');
 assert.deepEqual(routeStageModel({provider:'openai',model:'gpt-6-astra',stage:'assess',escalated:true}),{model:'gpt-6-astra',tier:'selected'},'an escalated retry uses the selected model');
 assert.deepEqual(routeStageModel({provider:'anthropic',model:'claude-opus-5-5',stage:'assess'}),{model:'claude-haiku-5-5',tier:'bulk'});
 assert.deepEqual(routeStageModel({provider:'gemini',model:'gemini-3.1-pro-preview',stage:'plan'}),{model:'gemini-3.8-flash',tier:'bulk'});
 assert.deepEqual(routeStageModel({provider:'openai',model:'gpt-6-luna',stage:'assess'}),{model:'gpt-6-luna',tier:'selected'},'an already-cheap selection is never rerouted');
 assert.deepEqual(routeStageModel({provider:'perplexity',model:'sonar',stage:'assess'}),{model:'sonar',tier:'selected'},'unknown providers and unpriced models stay untouched');
 const fs=await import('node:fs');
 const runner=fs.readFileSync(new URL('../src/company-list-research.js',import.meta.url),'utf8');
 assert.match(runner,/routeStageModel\(\{provider:name,model:selectedModel,stage:prompt\.stage\}\)/,'the production path routes by stage');
 assert.match(runner,/receipt\.routing='bulk'/,'bulk-tier calls are visible on their receipts');
 assert.match(runner,/receipt\.routing='escalated'/,'escalations are visible on their receipts');
 assert.match(runner,/const settle=reserveReasoning\(s,model,system\+payload,3500,\{enforceLimit:true,scout:scoutEnabled\}\)/,'the common reservation honors the ledger');
 assert.match(runner,/const settleRetry=reserve\(model\);/,'the escalated attempt is on the ledger too');
});

test('one checkpoint size: the first ceiling and every approval are $5 (owner amendment, 4 Dec 2026)',async()=>{
 const {spendLedger,spendIncrement,defaultReasoningLimit,resumeReasoningStep}=await import('../src/company-list-spend.js');
 assert.equal(defaultReasoningLimit(),5*spendIncrement,'the confusing $1 first pause is gone');
 assert.equal(spendLedger({allowance:400}).limit,5*spendIncrement,'the allowance does not scale the first ceiling');
 assert.equal(resumeReasoningStep,5*spendIncrement,'each approval adds $5');
});

test('the run pauses only at the money checkpoint: the yield guard never pauses a run (owner decision, 4 Dec 2026)',async()=>{
 const fs=await import('node:fs');
 const runner=fs.readFileSync(new URL('../src/company-list-research.js',import.meta.url),'utf8');
 assert.ok(!runner.includes("'research_yield')"),'no code path throws research_yield any more');
 assert.match(runner,/if\(s\.results\.length>baseline\.matches\)s\.yieldBaseline=\{checked:s\.checked,matches:s\.results\.length\};/,'the progress baseline is still kept');
 assert.ok(runner.includes("['research_yield','research_price','search_budget','time_budget']"),'legacy lists paused under the old guard still resume cleanly');
});

test('parallel calls reserve once per attempt, retaining reservations after failure or restart',async()=>{
 const {reserveReasoning,researchPrompt}=await import('../src/company-list-spend.js');
 const state={reasoningSpend:{used:0,limit:50000}};
 const settle=reserveReasoning(state,'gpt-6.1-sol','x'.repeat(2000),3500);
 const persisted=structuredClone(state);
 assert.throws(()=>reserveReasoning(persisted,'gpt-6.1-sol','retry',3500),/budget/);
 assert.throws(()=>reserveReasoning(state,'gpt-6.1-sol','parallel',3500),/budget/);
 settle({input_tokens:500,output_tokens:50});
 assert.equal(state.reasoningSpend.used,1500);
 const page={url:'https://example.org',text:'Cited https://example.org/contact',links:['https://example.org/contact','https://example.org/jobs','https://example.org/jobs'],receipt:{providers:['internal']}};
 assert.deepEqual(researchPrompt({pages:[page]}).pages,[{url:page.url,text:page.text,links:['https://example.org/jobs']}]);
});

test('opted-in Scout Companies sends Astra only for review and records the model, with the original route preserved for other workspaces',async t=>{
 for(const optedIn of [true,false]){
  const {f,served}=await setup(t,{answer:priced});
  Object.assign(f.env,{SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:optedIn?workspaceId:'unrelated-workspace',SCOUT_DISCOVERY_REVIEW_MODEL:'gpt-6.3-astra'});
  const list=await finish(f,(await start(f)).id);
  assert.equal(list.status,'complete',list.progress.reason);
  assert.equal(list.results.length,1);
  assert.ok(served.some(x=>x.stage==='assess'));
  assert.ok(served.some(x=>x.stage==='review'));
  const selected=optedIn?'gpt-6.3-astra':'gpt-6.1-sol';
  for(const call of served)assert.equal(call.model,call.stage==='review'?selected:'gpt-6-luna');
  const state=stateOf(f,list.id);
  assert.equal(state.receipts.find(r=>r.operation==='evidence_review').model,selected);
  assert.ok(state.modelUse['openai:'+selected].input>0);
  assert.equal(Boolean(state.scoutFirstQueries?.length),optedIn);
 }
});

test('the company checks of a list mark the customer brief as shared, and the reused tokens are kept and priced',async t=>{
 const reused=2000;
 const {f,served}=await setup(t,{anthropic:true,answer:async(prompt,fixture)=>({...await priced(prompt,fixture),...(prompt.stage==='plan'?{}:{reused})})});
 const list=await finish(f,(await start(f)).id),state=stateOf(f,list.id);
 assert.equal(list.status,'complete',list.progress.reason);
 for(const call of served)assert.equal(Boolean(call.parts),call.stage!=='plan',call.stage);
 for(const stage of ['assess','review']){
  const shared=new Set(served.filter(c=>c.stage===stage).map(c=>c.parts[0].text));
  assert.equal(shared.size,1,stage+' calls open with the same words');
  assert.doesNotMatch([...shared][0],/"pages":|"candidate":/);
 }
 const review=state.modelUse['anthropic:claude-sonnet-5-5'],reviews=served.filter(c=>c.stage==='review').length;
 assert.deepEqual(review,{calls:reviews,input:3000*reviews,output:150*reviews,cacheRead:reused*reviews});
 const receipt=state.receipts.find(r=>r.operation==='evidence_review');
 assert.equal(receipt.input,3000);assert.equal(receipt.cacheRead,reused);
 assert.ok(Number.isFinite(state.results[0].audit.firstScore),'the small model score stays with the kept company');
});

test('an answer with a remark around it is read from the small model, without a second paid call',async t=>{
 const {f}=await setup(t,{answer:async(prompt,fixture)=>{const call=await priced(prompt,fixture);return prompt.stage==='assess'?{...call,text:'The page names one company.\n'+call.text+'\nNo date was found.'}:call;}});
 const list=await finish(f,(await start(f)).id),state=stateOf(f,list.id);
 assert.equal(list.status,'complete',list.progress.reason);
 assert.equal(state.receipts.some(r=>r.routing==='escalated'),false);
});
