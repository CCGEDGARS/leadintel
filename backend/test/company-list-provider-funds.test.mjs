import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import {importAesKey,encryptSecret} from '../src/oauth.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Live, 4 Dec 2026: the owner's OpenAI account ran out of credits mid-evening. Step 5 earned its
// two-strike honest pause on 1 Dec; this proves Step 4 through the same real boundaries (workspace
// key, provider HTTP answer, app.scheduled): the first "payment required" answer pauses the run at
// once — no three-strike grinding, no silent retries — with copy that names billing, and a plain
// resume after credits return finishes the list with everything it had already verified.
async function setup(t,{answer}){
 const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.version=1;
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:f.version++,payload:f.payload});
 try{f.DB.raw.exec(fs.readFileSync(new URL('../migrations/0010_workspace_ai_integrations.sql',import.meta.url),'utf8'));}catch{}
 f.env.OAUTH_TOKEN_ENCRYPTION_KEY=Buffer.alloc(32,7).toString('base64');
 f.DB.raw.prepare('INSERT INTO workspace_ai_integrations(workspace_id,provider,encrypted_api_key,key_hint,model,active) VALUES(?,?,?,?,?,1)').run(workspaceId,'openai',await encryptSecret('funds-fixture-key',await importAesKey(f.env.OAUTH_TOKEN_ENCRYPTION_KEY)),'fixture','gpt-6.1-sol');
 const services=profileServices({count:1}),served=[];
 f.env.COMPANY_LIST_TEST_SERVICES={search:services.search,read:services.read};
 f.env.COPILOT_FETCH_IMPL=async(url,init={})=>{
  assert.match(String(url),/^https:\/\/api\.openai\.com\/v1\/responses$/);
  const body=JSON.parse(init.body),prompt=JSON.parse(body.input),call={stage:prompt.stage,model:body.model,...await answer(prompt,services.generate,served.length)};
  served.push(call);
  if(call.http)return new Response(JSON.stringify(call.body||{error:{message:'upstream failed'}}),{status:call.http,headers:{'Content-Type':'application/json'}});
  return new Response(JSON.stringify({output_text:call.text,usage:{input_tokens:call.input,output_tokens:call.output}}),{status:200,headers:{'Content-Type':'application/json'}});
 };
 return {f,served};
}
async function request(f,body,params={},waits=[]){return app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil:p=>waits.push(p)});}
const input={action:'start',name:'Funds list',count:1,budget:100,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden']};
async function start(f){const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint,waits=[],r=await request(f,{...input,contextFingerprint:fingerprint},{},waits);assert.equal(r.status,200,await r.clone().text());const body=await r.json();await Promise.all(waits);return body.list;}
async function tick(f,now=Date.now()){const waits=[],noop=async()=>{};await app.scheduled({cron:'* * * * *',scheduledTime:now},f.env,{waitUntil:p=>waits.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);}
async function settle(f,id){for(let i=0;i<14;i++){const list=await readCompanyList(f.env,workspaceId,id);if(['complete','incomplete'].includes(list.status))return list;await tick(f,list.progress.nextAttemptAt?list.progress.nextAttemptAt+1:Date.now());}assert.fail('Company-list scheduler did not settle');}

test('an out-of-credits provider pauses the run at once, and a plain resume after credits return completes it',async t=>{
 let broke=true;
 const quota={error:{message:'You exceeded your current quota, please check your plan and billing details.',type:'insufficient_quota',code:'insufficient_quota'}};
 const {f,served}=await setup(t,{answer:async(prompt,fixture)=>broke?{http:402,body:quota}:{text:JSON.stringify(await fixture(prompt)),input:1200,output:90}});
 const {id}=await start(f);
 let list=await settle(f,id);
 assert.equal(list.status,'incomplete');
 assert.equal(list.failureCode,'funds','a 402 is a billing pause, not a generic failure');
 assert.match(list.progress.reason,/insufficient credits.*billing in Settings.*resume/i,'the copy says what happened and what to do');
 assert.equal(served.filter(c=>c.http===402).length,1,'the run stopped on the first payment-required answer instead of grinding');
 broke=false;
 const waits=[];assert.equal((await request(f,{action:'resume',id,revision:list.revision},{},waits)).status,200,'a plain resume is enough once credits are back');await Promise.all(waits);
 list=await settle(f,id);
 assert.equal(list.status,'complete',list.progress.reason);
 assert.equal(list.results.length,1,'the list finished its target after recovery');
});

// 24 Dec 2026: the Firecrawl plan ends on 3 January 2027. From then on every ordinary search starts with a 402 from it.
const noCredits={provider:'firecrawl',operation:'search',status:'failed',reason:'Public search HTTP 402'};
async function searchFails(t,trace){
 const {f}=await setup(t,{answer:async(prompt,fixture)=>({text:JSON.stringify(await fixture(prompt)),input:1200,output:90})}),services=profileServices({count:1});let asked=0;
 f.env.COMPANY_LIST_TEST_SERVICES={read:services.read,search:async q=>{if(asked++)return services.search(q);throw Object.assign(Error('Public source search unavailable; resume unfinished checks after restoring a search provider.'),{researchTrace:trace});}};
 const {id}=await start(f);return settle(f,id);
}
test('a passing error of the AI web search is retried although Firecrawl search is out of credits',async t=>{
 const list=await searchFails(t,[noCredits,{provider:'openai',operation:'search',status:'failed',reason:'Research request failed (503)'}]);
 assert.equal(list.status,'complete',list.progress.reason);assert.equal(list.results.length,1);
});
test('with no other search to ask, or an AI search that is out of credits too, the list still says so',async t=>{
 for(const rest of [[],[{provider:'grounded',operation:'search',status:'failed',reason:'Grounded public research unavailable'}],[{provider:'openai',operation:'search',status:'failed',reason:'Research request failed (402)'}]]){
  const list=await searchFails(t,[noCredits,...rest]);
  assert.equal(list.status,'incomplete');assert.equal(list.failureCode,'funds',JSON.stringify(rest));
 }
});
