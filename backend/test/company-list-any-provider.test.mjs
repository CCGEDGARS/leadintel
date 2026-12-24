import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import {importAesKey,encryptSecret} from '../src/oauth.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Owner requirement, 4 Dec 2026 ("check if any of them can become a main driver … there always
// 3 options to activate"): when the OpenAI account runs dry, Anthropic or Gemini must be able to
// take over as the workspace's main engine and drive a whole Step 4 run — through the real
// boundaries (workspace key row, each provider's own HTTP shape, app.scheduled) — with the bulk
// stages still routed to that provider's small tier.
const drivers={
 anthropic:{
  model:'claude-sonnet-5-5',bulk:'claude-haiku-5-5',
  host:/^https:\/\/api\.anthropic\.com\/v1\/messages$/,
  request:init=>{const body=JSON.parse(init.body);return {model:body.model,input:[body.messages[0].content].flat().map(part=>part.text??part).join('')};},
  respond:text=>({content:[{type:'text',text}],usage:{input_tokens:1500,output_tokens:120}})
 },
 gemini:{
  model:'gemini-3.1-pro-preview',bulk:'gemini-3.8-flash',
  host:/^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/[^:]+:(generateContent|streamGenerateContent)/,
  request:(init,url)=>({...JSON.parse(init.body),model:decodeURIComponent(String(url).match(/models\/([^:]+):/)[1]),input:JSON.parse(init.body).contents[0].parts[0].text}),
  respond:text=>({candidates:[{content:{parts:[{text}]},finishReason:'STOP'}],usageMetadata:{promptTokenCount:1500,candidatesTokenCount:120}})
 }
};
async function setup(t,provider){
 const driver=drivers[provider];
 const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.version=1;
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:f.version++,payload:f.payload});
 try{f.DB.raw.exec(fs.readFileSync(new URL('../migrations/0010_workspace_ai_integrations.sql',import.meta.url),'utf8'));}catch{}
 f.env.OAUTH_TOKEN_ENCRYPTION_KEY=Buffer.alloc(32,7).toString('base64');
 f.DB.raw.prepare('INSERT INTO workspace_ai_integrations(workspace_id,provider,encrypted_api_key,key_hint,model,active) VALUES(?,?,?,?,?,1)').run(workspaceId,provider,await encryptSecret('any-provider-fixture-key',await importAesKey(f.env.OAUTH_TOKEN_ENCRYPTION_KEY)),'fixture',driver.model);
 const services=profileServices({count:1}),served=[];
 f.env.COMPANY_LIST_TEST_SERVICES={search:services.search,read:services.read};
 f.env.COPILOT_FETCH_IMPL=async(url,init={})=>{
  assert.match(String(url),driver.host,'the run talks to the selected provider, no other');
  const body=driver.request(init,url),prompt=JSON.parse(body.input);
  served.push({stage:prompt.stage,model:body.model});
  return new Response(JSON.stringify(driver.respond(JSON.stringify(await services.generate(prompt)))),{status:200,headers:{'Content-Type':'application/json'}});
 };
 return {f,served,driver};
}
async function request(f,body,params={},waits=[]){return app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil:p=>waits.push(p)});}
const input={action:'start',name:'Driver list',count:1,budget:100,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden']};
async function start(f){const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint,waits=[],r=await request(f,{...input,contextFingerprint:fingerprint},{},waits);assert.equal(r.status,200,await r.clone().text());const body=await r.json();await Promise.all(waits);return body.list;}
async function tick(f,now=Date.now()){const waits=[],noop=async()=>{};await app.scheduled({cron:'* * * * *',scheduledTime:now},f.env,{waitUntil:p=>waits.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);}
async function settle(f,id){for(let i=0;i<14;i++){const list=await readCompanyList(f.env,workspaceId,id);if(['complete','incomplete'].includes(list.status))return list;await tick(f,list.progress.nextAttemptAt?list.progress.nextAttemptAt+1:Date.now());}assert.fail('Company-list scheduler did not settle');}
const stateOf=(f,id)=>JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);

for(const provider of Object.keys(drivers))test(`${provider} can be the main engine: a full Step 4 run completes on it, bulk stages on its small tier`,async t=>{
 const {f,served,driver}=await setup(t,provider);
 const {id}=await start(f);
 const list=await settle(f,id);
 assert.equal(list.status,'complete',list.progress.reason);
 assert.equal(list.results.length,1,'the run verified its match on this provider');
 const review=served.filter(c=>c.stage==='review'),bulk=served.filter(c=>c.stage!=='review');
 assert.ok(review.length&&bulk.length,'setup: both stage kinds were asked');
 assert.ok(review.every(c=>c.model===driver.model),'the final judgment stays on the selected model');
 assert.ok(bulk.every(c=>c.model===driver.bulk),'bulk stages route to this provider’s small tier');
 const use=stateOf(f,id).modelUse||{};
 assert.ok(use[provider+':'+driver.bulk]?.calls>=1&&use[provider+':'+driver.model]?.calls>=1,'per-model usage is counted for the receipts view');
});
