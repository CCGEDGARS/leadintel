import test from 'node:test';
import assert from 'node:assert/strict';
import {step1Fixture} from './step1-journey-fixture.mjs';
import {workspaceId,sessionToken} from './step5-journey-fixture.mjs';

const headers={Cookie:'leadintel_session='+sessionToken,'Content-Type':'application/json'};
const search=f=>fetch(f.origin+'/api/ai/web-search?workspace_id='+workspaceId,{method:'POST',headers,body:JSON.stringify({query:'Swedish manufacturers announcing new factories',max_results:3})});
const grounded=()=>Response.json({candidates:[{content:{parts:[{text:'Controlled summary'}]},groundingMetadata:{webSearchQueries:['factory'],groundingChunks:[{web:{uri:'https://factory.example/news',title:'Factory announcement'}}]}}]});

test('Claude-only customer research enters authenticated HTTP and invokes its grounded adapter',async()=>{
 const f=await step1Fixture();try{
  await f.connectControlledAi('anthropic');const response=await search(f),result=await response.json();
  assert.equal(response.status,200);assert.equal(result.provider,'anthropic');assert.equal(result.web_search,true);assert.equal(result.results.length,3);
  assert.ok(result.results.every(r=>r.evidenceKind==='model_summary'));
  assert.deepEqual(result.attempts.map(r=>r.provider),['anthropic']);
  assert.ok(f.externalCalls.every(c=>new URL(c.url).hostname==='api.anthropic.com'));
  assert.deepEqual(f.DB.raw.prepare("SELECT entity_id FROM audit_events WHERE event_type='ai.web_search_completed'").all().map(r=>r.entity_id),['anthropic']);
  const foreign=await fetch(f.origin+'/api/ai/web-search?workspace_id=foreign',{method:'POST',headers,body:JSON.stringify({query:'Q'})});assert.equal(foreign.status,403);assert.equal(f.externalCalls.length,1);
 }finally{await f.close();}
});

test('saved researcher overrides main engine; Automatic follows the active engine even with OpenAI connected',async()=>{
 const f=await step1Fixture();try{
  await f.connectControlledAi('anthropic');await f.connectControlledAi('openai');
  const stale=await fetch(f.origin+'/api/integrations/ai/research-settings?workspace_id='+workspaceId,{method:'PUT',headers,body:JSON.stringify({primary:'anthropic',secondary:'gemini'})});assert.equal(stale.status,409);
  const saved=await fetch(f.origin+'/api/integrations/ai/research-settings?workspace_id='+workspaceId,{method:'PUT',headers,body:JSON.stringify({primary:'anthropic',secondary:'openai'})});assert.equal(saved.status,200);
  assert.equal((await (await search(f)).json()).provider,'anthropic');
  await fetch(f.origin+'/api/integrations/ai/research-settings?workspace_id='+workspaceId,{method:'PUT',headers,body:JSON.stringify({primary:null,secondary:null})});
  f.DB.raw.prepare('UPDATE workspace_ai_integrations SET active=0 WHERE workspace_id=?').run(workspaceId);
  f.DB.raw.prepare('UPDATE workspace_ai_integrations SET active=1 WHERE provider=? AND workspace_id=?').run('anthropic',workspaceId);
  assert.equal((await (await search(f)).json()).provider,'anthropic');assert.equal(f.externalCalls.length,2);
 }finally{await f.close();}
});

test('a failed Claude search uses one connected fallback and retains both execution receipts',async()=>{
 const f=await step1Fixture({externalFetch:async url=>url.hostname==='api.anthropic.com'?Response.json({error:{type:'overloaded_error'}},{status:503}):url.hostname==='generativelanguage.googleapis.com'?grounded():null});try{
  await f.connectControlledAi('gemini');await f.connectControlledAi('anthropic');
  const response=await search(f),result=await response.json();assert.equal(response.status,200);assert.equal(result.provider,'gemini');
  assert.deepEqual(result.attempts.map(r=>[r.provider,r.status]),[['anthropic','failed'],['gemini','complete']]);assert.equal(f.externalCalls.length,2);
 }finally{await f.close();}
});

test('a stale saved researcher falls back to the connected provider and an ungrounded Claude response cannot manufacture evidence',async()=>{
 const f=await step1Fixture({externalFetch:async url=>url.hostname==='api.anthropic.com'?Response.json({content:[{type:'text',text:'Made-up https://fake.example/news'}]}):null});try{
  await f.connectControlledAi('anthropic');let response=await search(f);assert.equal(response.status,502);let result=await response.json();assert.equal(result.attempts[0].status,'failed');assert.equal(result.results,undefined);
  // A row that still names a disconnected provider (pre-0094 data) must not block research:
  // the role is treated as Automatic and the connected provider runs instead.
  f.DB.raw.prepare('INSERT INTO workspace_research_settings(workspace_id,primary_provider) VALUES(?,?)').run(workspaceId,'openai');
  response=await search(f);result=await response.json();
  assert.equal(result.attempts[0].provider,'anthropic');assert.notEqual(result.code,'AI_SEARCH_PROVIDER_NOT_CONNECTED');assert.equal(f.externalCalls.length,2);
 }finally{await f.close();}
});

test('membership loss after Claude dispatch prevents fallback and returning customer evidence',async()=>{
 let f;f=await step1Fixture({externalFetch:async url=>{if(url.hostname!=='api.anthropic.com')return null;f.DB.raw.prepare('DELETE FROM workspace_members WHERE workspace_id=?').run(workspaceId);return Response.json({content:[{type:'server_tool_use',name:'web_search'},{type:'web_search_tool_result',content:[]}],usage:{}});}});try{
  await f.connectControlledAi('gemini');await f.connectControlledAi('anthropic');const response=await search(f);assert.equal(response.status,403);assert.equal(f.externalCalls.length,1);
 }finally{await f.close();}
});

test('Claude search billing failures retain actionable sanitized diagnostics',async()=>{
 const f=await step1Fixture({externalFetch:async url=>url.hostname==='api.anthropic.com'?Response.json({error:{type:'invalid_request_error',message:'Your credit balance is too low. sk-sensitive-do-not-log'}},{status:400}):null});try{
  await f.connectControlledAi('anthropic');const response=await search(f),result=await response.json();
  assert.equal(response.status,502);assert.match(result.error,/credits_exhausted/);assert.match(result.attempts[0].reason,/Billing & credits/);assert.doesNotMatch(JSON.stringify(result),/sk-sensitive/);assert.equal(f.externalCalls.length,1);
 }finally{await f.close();}
});

test('Perplexity research selection saves, reloads, searches and falls back using workspace credentials',async()=>{
 let searchStatus=200,dossier=false;
 const f=await step1Fixture({externalFetch:async (url,options)=>{
  if(url.hostname==='factory.example')return new Response('<html><body><main><p>Alex Smith is Operations Director at Example. Example manufactures industrial valves and pumps for manufacturing and water treatment customers.</p></main></body></html>',{headers:{'Content-Type':'text/html'}});
  if(url.hostname==='api.openai.com'){
   assert.equal(dossier,false,'the Perplexity dossier must extract its own evidence');
   const row={url:'https://factory.example/news',title:'Factory',description:'Factory plans',date:''};
   return Response.json({output:[{type:'web_search_call',status:'completed',action:{sources:[row]}},{type:'message',content:[{type:'output_text',text:JSON.stringify({results:[row]})}]}]});
  }
  if(url.hostname!=='api.perplexity.ai')return null;
  assert.equal(new Headers(options.headers).get('Authorization'),'Bearer pplx-workspace-test-key');
  assert.notEqual(url.pathname,'/chat/completions','Sonar Chat Completions ended on 27 September 2026');
  if(url.pathname==='/v1/agent'){
   assert.equal(dossier,true);
   const body=JSON.parse(options.body);assert.deepEqual(Object.keys(body).sort(),['input','instructions','max_output_tokens','model']);assert.equal(body.model,'perplexity/sonar');
   assert.match(body.input,/Alex Smith is Operations Director/);
   return Response.json({status:'completed',model:'perplexity/sonar',tools:[],output:[{type:'message',role:'assistant',status:'completed',content:[{type:'output_text',annotations:[],text:JSON.stringify({people:[{name:'Alex Smith',title:'Operations Director',organization:'Example',status:'current',evidenceId:'s0p0'}],facts:[],channels:[]})}]}],usage:{input_tokens:107,output_tokens:55}});
  }
  const {query,max_results}=JSON.parse(options.body);
  if(Array.isArray(query))return Response.json({error:{type:'invalid_request'}},{status:400});
  if(dossier){
   assert.match(query,/^Example factory\.example /);
   assert.equal(max_results,8);
  }else{
   assert.equal(query,'Swedish manufacturers announcing new factories');
   assert.equal(max_results,3);
  }
  return searchStatus===200
   ?Response.json({results:[{url:'https://factory.example/news',title:'Factory announcement',snippet:'Plans for a new factory'}]})
   :Response.json({error:'Unavailable'},{status:searchStatus});
 }});
 try{
  await f.connectControlledAi('openai');
  const endpoint=f.origin+'/api/integrations/ai/research-settings?workspace_id='+workspaceId;
  const save=fullResearchPolicy=>fetch(endpoint,{method:'PUT',headers,body:JSON.stringify({primary:'perplexity',secondary:'openai',fullResearchPolicy})});
  assert.equal((await save()).status,409);
  const connected=await fetch(f.origin+'/api/integrations/services/provider?workspace_id='+workspaceId,{method:'PUT',headers,body:JSON.stringify({provider:'perplexity',api_key:'pplx-workspace-test-key'})});
  assert.equal(connected.status,200);
  assert.equal((await save()).status,200);
  const selection={primary_provider:'perplexity',secondary_provider:'openai'};
  const reload=async()=> (await fetch(endpoint,{headers})).json();
  assert.deepEqual(await reload(),{...selection,full_research_policy:'ask'});
  assert.equal((await save('free_only')).status,200);
  assert.equal((await save()).status,200);
  assert.deepEqual(await reload(),{...selection,full_research_policy:'free_only'});
  assert.equal((await save('ask')).status,200);
  const response=await search(f),result=await response.json();
  assert.equal(response.status,200);
  assert.equal(result.provider,'perplexity');
  assert.deepEqual(result.attempts.map(r=>[r.provider,r.status]),[['perplexity','complete']]);
  assert.equal(result.results[0].evidenceKind,'search_excerpt');
  assert.equal(f.DB.raw.prepare("SELECT count(*) AS n FROM audit_events WHERE event_type='service.perplexity_search'").get().n,1);
  assert.equal(f.DB.raw.prepare('SELECT provider FROM workspace_ai_integrations WHERE active=1').get().provider,'openai');
  searchStatus=503;
  const fallback=await (await search(f)).json();
  assert.equal(fallback.provider,'openai');
  assert.deepEqual(fallback.attempts.map(r=>[r.provider,r.status]),[['perplexity','failed'],['openai','complete']]);
  searchStatus=200;
  dossier=true;
  const dossierUrl=f.origin+'/api/ai/company-dossier?workspace_id='+workspaceId;
  const researched=await fetch(dossierUrl,{method:'POST',headers,body:JSON.stringify({company:'Example',domain:'factory.example',incremental:true})});
  assert.equal(researched.status,200);
  const resultDossier=await researched.json();
  assert.deepEqual(resultDossier.passes.map(pass=>[pass.provider,pass.status]),[['perplexity','complete']]);
  assert.equal(resultDossier.people[0].name,'Alex Smith');
  assert.equal(resultDossier.status,'partial','a second independent search is still required');
  const checkpoint=await (await fetch(dossierUrl+'&domain=factory.example',{headers})).json();
  assert.equal(checkpoint.dossier.passes[0].provider,'perplexity');
  assert.equal(checkpoint.dossier.receipts[0].readCount,1);
 }finally{await f.close();}
});
