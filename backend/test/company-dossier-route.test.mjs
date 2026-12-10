import {test} from 'node:test';import assert from 'node:assert/strict';import {handleAiRoute} from '../src/ai-routes.js';
function env(role='owner',connectedProviders=['openai','anthropic','gemini']){const saved={};return {saved,DB:{prepare(sql){let args=[];return {bind(...v){args=v;return this},async first(){if(sql.includes('JOIN users'))return {id:'u'};if(sql.includes('workspace_members'))return {role};if(sql.includes('workspace_research_settings'))return saved;if(sql.includes('FROM workspace_ai_integrations WHERE workspace_id=? AND provider=?'))return connectedProviders.includes(args[1])?{provider:args[1]}:null;return null;},async all(){return {results:[]}},async run(){if(sql.startsWith('INSERT INTO workspace_research_settings'))Object.assign(saved,{primary_provider:args[1],secondary_provider:args[2]});return {meta:{changes:1}}}}}}}}
const req=(method,body)=>new Request('https://example.com/api/integrations/ai/research-settings?workspace_id=w',{method,headers:{Cookie:'leadintel_session=test','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
test('research preferences persist per workspace and require owner writes',async()=>{const e=env();let r=await handleAiRoute(req('PUT',{primary:'anthropic',secondary:'gemini'}),e);assert.equal(r.status,200);r=await handleAiRoute(req('GET'),e);assert.equal((await r.json()).primary_provider,'anthropic');assert.equal((await handleAiRoute(req('PUT',{primary:'openai'}),env('sales'))).status,403);});
test('same provider cannot be its own independent researcher',async()=>{assert.equal((await handleAiRoute(req('PUT',{primary:'openai',secondary:'openai'}),env())).status,400);});
test('a researcher role cannot be assigned to a provider with no saved key',async()=>{
 const e=env('owner',['anthropic']);
 const rejected=await handleAiRoute(req('PUT',{primary:'anthropic',secondary:'openai'}),e);
 assert.equal(rejected.status,409);assert.match((await rejected.json()).error,/OpenAI is not connected/);
 assert.equal((await handleAiRoute(req('PUT',{primary:'anthropic',secondary:null}),e)).status,200);
});
test('dossier progress is a read-only workspace-scoped authenticated checkpoint',async()=>{
 const e=env(),request=new Request('https://example.com/api/ai/company-dossier?workspace_id=w&domain=example.com',{headers:{Cookie:'leadintel_session=test'}});
 const response=await handleAiRoute(request,e);assert.equal(response.status,200);assert.deepEqual(await response.json(),{dossier:null,updatedAt:''});assert.equal(response.headers.get('cache-control'),'no-store');
 const denied=await handleAiRoute(request,env('viewer'));assert.equal(denied.status,403);
});
