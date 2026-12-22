import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {planBuyerSearch,PLAN_OUTPUT_TOKENS} from '../src/buyer-search-plan.js';
import {importAesKey,encryptSecret} from '../src/oauth.js';

// Live, 1-22 Dec 2026: 50 of 72 Find buyers search plans fell back to rules with "planning model: no text returned",
// in Alberts' workspace (OpenAI gpt-6-luna) and in edgars-latvia (Anthropic Sonnet, planned on Haiku 5.5).
// The call allowed 220 output tokens and left reasoning at the provider default, so thinking used the whole
// allowance before any JSON. These tests read the request bodies the adapters actually send.
const json=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
async function setup(t,provider,model,answer){
 const f=await buyerJobsFixture(t);
 try{f.DB.raw.exec(fs.readFileSync(new URL('../migrations/0010_workspace_ai_integrations.sql',import.meta.url),'utf8'));}catch{}
 f.env.OAUTH_TOKEN_ENCRYPTION_KEY=Buffer.alloc(32,7).toString('base64');
 f.DB.raw.prepare('INSERT INTO workspace_ai_integrations(workspace_id,provider,encrypted_api_key,key_hint,model,active) VALUES(?,?,?,?,?,1)').run(workspaceId,provider,await encryptSecret('plan-budget-fixture-key',await importAesKey(f.env.OAUTH_TOKEN_ENCRYPTION_KEY)),'fixture',model);
 f.bodies=[];
 f.env.COPILOT_FETCH_IMPL=async(url,init={})=>{f.bodies.push(JSON.parse(init.body));return answer();};
 return f;
}
const input=f=>({candidate:{...f.candidate,people:[]},profile:{priorityOffers:'Workforce rental',decisionMakers:'CEO, Production Manager'},queries:['a','b','c','d'],pages:[]});

test('OpenAI GPT-6 planning asks for low reasoning with room for the answer',async t=>{
 const f=await setup(t,'openai','gpt-6-luna',()=>json(200,{output_text:'{"indices":[1],"findMorePeople":true}',usage:{input_tokens:400,output_tokens:20}}));
 const plan=await planBuyerSearch(f.env,workspaceId,input(f));
 assert.equal(f.bodies.length,1);
 const body=f.bodies[0];
 assert.equal(body.reasoning?.effort,'low',JSON.stringify(body));
 assert.ok(body.max_output_tokens>=1000,'allowance '+body.max_output_tokens);
 assert.equal(plan.provider,'openai');assert.deepEqual(plan.queries,['b']);
});

test('Anthropic planning on Haiku 5.5 turns thinking off with room for the answer',async t=>{
 const f=await setup(t,'anthropic','claude-sonnet-5-5',()=>json(200,{content:[{type:'text',text:'{"indices":[0,2],"findMorePeople":false}'}],usage:{input_tokens:400,output_tokens:20}}));
 const plan=await planBuyerSearch(f.env,workspaceId,input(f));
 assert.equal(f.bodies.length,1);
 const body=f.bodies[0];
 assert.equal(body.model,'claude-haiku-5-5');
 assert.deepEqual(body.thinking,{type:'disabled'},JSON.stringify(body));
 assert.ok(body.max_tokens>=1000,'allowance '+body.max_tokens);
 assert.equal(plan.provider,'anthropic');assert.deepEqual(plan.queries,['a','c']);
});

test('the allowance is the exported constant',()=>{assert.ok(PLAN_OUTPUT_TOKENS>=1000);});
