import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import {importAesKey,encryptSecret} from '../src/oauth.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Live Step 4 run, 11 Dec 2026 (Anthropic, Sonnet 5.5 selected): bulk checks ran on Claude Haiku 5.5 with no thinking
// setting, so Haiku thought at its default level, spent the whole 3,500-token allowance and wrote no text. 41 of 47
// calls ended that way; each was reported as "Anthropic unavailable" and three in a row stopped the list.
// These tests go through the workspace's own Anthropic key and the provider's HTTP answer.
// One fixture per main engine: the selected model, its bulk tier, and the provider's own way of saying an answer ran
// out of tokens before any text (Edgars, 11 Dec 2026: the fix must hold for OpenAI and Gemini as main driver too).
const engines={
 anthropic:{selected:'claude-sonnet-5-5',bulk:'claude-haiku-5-5',url:/^https:\/\/api\.anthropic\.com\/v1\/messages$/,
  prompt:body=>JSON.parse([body.messages[0].content].flat().map(part=>part.text??part).join('')),model:(_url,body)=>body.model,
  empty:()=>Response.json({content:[{type:'thinking',thinking:''}],stop_reason:'max_tokens',usage:{input_tokens:9000,output_tokens:3500}}),
  text:t=>Response.json({content:[{type:'text',text:t}],stop_reason:'end_turn',usage:{input_tokens:1000,output_tokens:100}}),
  // Live run 11 Dec 2026, 20:41 UTC: adaptive/low Haiku still hit the 3,500 cap on 43 of 108 calls, so bulk JSON work
  // runs without thinking; the selected model (review, escalated retry) keeps adaptive thinking.
  bulkSettings:body=>{assert.deepEqual(body.thinking,{type:'disabled'});assert.deepEqual(body.output_config,{effort:'low'});assert.equal(body.max_tokens,3500);},
  selectedSettings:body=>{assert.deepEqual(body.thinking,{type:'adaptive'});assert.deepEqual(body.output_config,{effort:'low'});}},
 openai:{selected:'gpt-6.1-sol',bulk:'gpt-6-luna',url:/^https:\/\/api\.openai\.com\/v1\/responses$/,
  prompt:body=>JSON.parse(body.input),model:(_url,body)=>body.model,
  empty:()=>Response.json({status:'incomplete',incomplete_details:{reason:'max_output_tokens'},output:[{type:'reasoning',summary:[]}],usage:{input_tokens:9000,output_tokens:3500}}),
  text:t=>Response.json({output_text:t,usage:{input_tokens:1000,output_tokens:100}}),
  bulkSettings:body=>{assert.deepEqual(body.reasoning,{effort:'low'});assert.equal(body.max_output_tokens,3500);}},
 gemini:{selected:'gemini-3.1-pro-preview',bulk:'gemini-3.8-flash',url:/^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\//,
  prompt:body=>JSON.parse(body.contents[0].parts[0].text),model:url=>decodeURIComponent(String(url).match(/models\/([^:]+):/)[1]),
  empty:()=>Response.json({candidates:[{content:{parts:[]},finishReason:'MAX_TOKENS'}],usageMetadata:{promptTokenCount:9000,candidatesTokenCount:0,thoughtsTokenCount:3500}}),
  text:t=>Response.json({candidates:[{content:{parts:[{text:t}]},finishReason:'STOP'}],usageMetadata:{promptTokenCount:1000,candidatesTokenCount:100}}),
  bulkSettings:body=>{assert.deepEqual(body.generationConfig.thinkingConfig,{thinkingLevel:'low'});assert.equal(body.generationConfig.maxOutputTokens,3500);}}
};
async function setup(t,answer,provider='anthropic'){
 const engine=engines[provider];
 const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.version=1;
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:f.version++,payload:f.payload});
 try{f.DB.raw.exec(fs.readFileSync(new URL('../migrations/0010_workspace_ai_integrations.sql',import.meta.url),'utf8'));}catch{}
 f.env.OAUTH_TOKEN_ENCRYPTION_KEY=Buffer.alloc(32,7).toString('base64');
 f.DB.raw.prepare('INSERT INTO workspace_ai_integrations(workspace_id,provider,encrypted_api_key,key_hint,model,active) VALUES(?,?,?,?,?,1)').run(workspaceId,provider,await encryptSecret('empty-answer-fixture-key',await importAesKey(f.env.OAUTH_TOKEN_ENCRYPTION_KEY)),'fixture',engine.selected);
 const services=profileServices({count:1}),served=[];
 f.env.COMPANY_LIST_TEST_SERVICES={search:services.search,read:services.read};
 f.env.COPILOT_FETCH_IMPL=async(url,init={})=>{
  assert.match(String(url),engine.url);
  const body=JSON.parse(init.body),prompt=engine.prompt(body),call={stage:prompt.stage,model:engine.model(url,body),body,...await answer(prompt,services.generate,served)};
  served.push(call);
  return call.empty?engine.empty():engine.text(JSON.stringify(call.value));
 };
 return {f,served,engine};
}
async function request(f,body,params={},waits=[]){return app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil:p=>waits.push(p)});}
const input={action:'start',name:'Empty answer list',count:1,budget:100,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden']};
async function start(f){const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint,waits=[],r=await request(f,{...input,contextFingerprint:fingerprint},{},waits);assert.equal(r.status,200,await r.clone().text());const body=await r.json();await Promise.all(waits);return body.list;}
async function tick(f,now=Date.now()){const waits=[],noop=async()=>{};await app.scheduled({cron:'* * * * *',scheduledTime:now},f.env,{waitUntil:p=>waits.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);}
async function finish(f,id){for(let i=0;i<14;i++){const list=await readCompanyList(f.env,workspaceId,id);if(['complete','incomplete'].includes(list.status))return list;await tick(f,list.progress.nextAttemptAt?list.progress.nextAttemptAt+1:Date.now());}assert.fail('Company-list scheduler did not finish');}
const stateOf=(f,id)=>JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);

for(const provider of Object.keys(engines)){
test(provider+': bulk calls are sent the low reasoning effort and the 3,500-token allowance',async t=>{
 const {f,served,engine}=await setup(t,async(prompt,fixture)=>({value:await fixture(prompt)}),provider);
 const list=await finish(f,(await start(f)).id);
 assert.equal(list.status,'complete',list.progress.reason);
 const bulk=served.filter(c=>c.model===engine.bulk);
 assert.ok(bulk.length,'setup: bulk stages route to '+engine.bulk);
 for(const call of bulk)engine.bulkSettings(call.body);
 const selected=served.filter(c=>c.model===engine.selected);
 if(engine.selectedSettings){assert.ok(selected.length,'setup: the review runs on '+engine.selected);for(const call of selected)engine.selectedSettings(call.body);}
});

test(provider+': a bulk answer that reached its output limit with no text is retried once on the selected model and the list completes',async t=>{
 let emptied=0;
 const {f,served,engine}=await setup(t,async(prompt,fixture)=>prompt.stage==='assess'&&!emptied++?{empty:true}:{value:await fixture(prompt)},provider);
 const list=await finish(f,(await start(f)).id),state=stateOf(f,list.id);
 assert.equal(list.status,'complete',list.progress.reason);assert.equal(list.results.length,1);
 assert.equal(served.filter(c=>c.empty).length,1,'setup: one bulk answer was empty');
 const escalated=state.receipts.filter(r=>r.routing==='escalated');
 assert.equal(escalated.length,1,'the empty bulk answer escalated once, inside the same operation');
 assert.equal(escalated[0].model,engine.selected);assert.equal(escalated[0].status,'complete');
 assert.equal(escalated[0].bulkInput,9000,'the empty attempt was still paid for and stays on the receipt');
});

test(provider+': answers that stay empty are never reported as a provider outage',async t=>{
 const {f}=await setup(t,async(prompt,fixture)=>prompt.stage==='plan'?{value:await fixture(prompt)}:{empty:true},provider);
 const list=await finish(f,(await start(f)).id),state=stateOf(f,list.id);
 assert.doesNotMatch(String(list.progress.reason||''),/temporarily unavailable/i);
 assert.notEqual(state.failureCode,'provider_temporary');
 assert.notEqual(state.failureCause?.kind,'unavailable');
});
}
