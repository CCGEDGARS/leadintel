import test from 'node:test';
import assert from 'node:assert/strict';
import {storageDb} from './workspace-storage-fixture.mjs';
import {importAesKey,encryptSecret} from '../src/oauth.js';
import {handleCompanyListsRoute} from '../src/company-lists.js';
import {sha256} from '../src/security.js';

async function setup(t,model='gpt-6.1-sol',missing=false){
 const workspace='edgars-latvia',DB=storageDb(),calls=[];
 const env={DB,SCOUT_DISCOVERY_INDEX:'openai',SCOUT_DISCOVERY_WORKSPACE:workspace,SCOUT_DISCOVERY_MODE:'scout_first',OAUTH_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,14).toString('base64')};
 const oldFetch=globalThis.fetch;
 t.after(()=>{globalThis.fetch=oldFetch;DB.raw.close();});
 t.mock.method(Date,'now',()=>Date.parse('2026-12-21T12:15:00Z'));
 DB.raw.prepare("INSERT INTO sessions(user_id,token_hash,expires_at) VALUES('owner-edgars',?,datetime('now','+1 day'))").run(await sha256('session'));
 const key=await importAesKey(env.OAUTH_TOKEN_ENCRYPTION_KEY);
 const encrypted=await encryptSecret('fixture-only',key);
 DB.raw.prepare("INSERT INTO workspace_ai_integrations(workspace_id,provider,model,active,key_hint,encrypted_api_key) VALUES(?,'openai',?,1,'offline',?)").run(workspace,model,encrypted);
 DB.raw.prepare("INSERT INTO workspace_service_integrations(workspace_id,provider,key_hint,encrypted_api_key) VALUES(?,'firecrawl','offline',?)").run(workspace,encrypted);
 globalThis.fetch=async(input,init)=>{
  const body=JSON.parse(init.body),host=new URL(input).hostname;
  calls.push({host,body});
  const results=[{url:'https://maker.example/steel',title:'Steel',description:'Source',date:''}];
  if(host==='api.firecrawl.dev')return Response.json({success:true,data:{web:results},creditsUsed:2});
  return Response.json({id:'response-1',status:'completed',model,output:[{id:'search-1',type:'web_search_call',status:'completed',action:{type:'search',sources:results}}],
   usage:missing?undefined:{input_tokens:100,output_tokens:30,input_tokens_details:{cache_write_tokens:0}},output_text:JSON.stringify({results})});
 };
 const run=async(arm,method='POST',ws=workspace,origin='https://leadintel.ccgroup.lv')=>{
  const res=await handleCompanyListsRoute(new Request('https://example.org/api/company-lists?workspace_id='+ws+'&index_check='+arm,{method,headers:{Cookie:'leadintel_session=session',Origin:origin,'X-LeadIntel-Operation-Id':'once'}}),env);
  return {code:res.status,...await res.json()};
 };
 return {run,calls,DB};
}
test('owner comparison isolates providers and persists across concurrent clicks and reload',async t=>{
 const {run,calls,DB}=await setup(t);
 assert.equal((await run('openai','GET')).status,'unused');
 await Promise.all([run('openai'),run('openai')]);
 const scout=await run('openai','GET'),fire=await run('firecrawl');
 assert.equal(scout.status,'completed',JSON.stringify(scout));
 assert.equal(fire.status,'completed',JSON.stringify(fire));
 assert.equal(scout.report.receipts[0].micros,10500);
 assert.equal(fire.report.receipts[0].credits,2);
 assert.deepEqual(await run('firecrawl'),fire);
 assert.equal(calls.length,2);
 assert.equal(calls[0].body.max_tool_calls,1);
 assert.equal(calls[1].body.limit,10);
 assert.equal(calls[1].body.query,scout.query);
 assert.equal(DB.raw.prepare('SELECT count(*) n FROM company_lists').get().n,0);
});
test('unknown spend blocks repeated dispatch without backup',async t=>{
 const {run,calls}=await setup(t,'gpt-6.1-sol',true);
 assert.equal((await run('openai')).status,'failed');
 assert.equal((await run('openai')).report.receipts[0].billing,'unknown');
 assert.equal(calls.length,1);
});
test('other workspace, unauthorized origin, expensive index and arbitrary route do not dispatch',async t=>{
 const {run,calls}=await setup(t,'gpt-6.3-astra');
 assert.equal((await run('openai','POST','storage-w1')).code,403);
 assert.equal((await run('openai','POST',undefined,'https://example.org')).code,403);
 assert.equal((await run('perplexity')).code,403);
 assert.equal((await run('openai')).report.failure,'budget');
 assert.equal(calls.length,0);
});
test('owner page uses the authenticated first-party transport for both requests',async()=>{
 const {readFileSync}=await import('node:fs');
 const {proxyRequest}=await import('../../customer/api/backend.mjs');
 const html=readFileSync(new URL('../../admin/scout-check.html',import.meta.url),'utf8');
 const path=html.match(/const url='(\/api\/company-lists\?[^']+)'/)[1];
 const origin='https://leadintel.ccgroup.lv';
 const result=await proxyRequest(new Request(origin+path+'openai&route=company-lists',{method:'POST',headers:{Origin:origin,Cookie:'leadintel_session=fixture','X-LeadIntel-Operation-Id':'once'}}),async(url,init)=>{
  assert.equal(new URL(url).searchParams.get('index_check'),'openai');
  assert.equal(init.headers.get('Cookie'),'leadintel_session=fixture');
  assert.equal(init.headers.get('Origin'),origin);
  assert.equal(init.headers.get('X-LeadIntel-Operation-Id'),'once');
  return Response.json({ok:true});
 });
 assert.equal(result.status,200);
});
