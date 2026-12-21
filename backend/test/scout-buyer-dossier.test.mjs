import test from 'node:test';
import assert from 'node:assert/strict';
import {researchWorkspaceDossier} from '../src/company-dossier.js';
import {scoutEmployerPage} from '../src/scout-buyer-evidence.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {encryptSecret,importAesKey} from '../src/oauth.js';

const company={company:'Forge Industries',domain:'forge.example',incremental:true};
const publisher='https://forge.example/leadership',external='https://directory.example/old';
const employerPage=url=>scoutEmployerPage(url,company.domain);
async function fixture(t,third=false){
 const {env,DB}=await buyerJobsFixture(t);
 const db=DB.raw;
 env.OAUTH_TOKEN_ENCRYPTION_KEY=Buffer.alloc(32,27).toString('base64');
 const aes=await importAesKey(env.OAUTH_TOKEN_ENCRYPTION_KEY);
 const enc=provider=>encryptSecret('controlled-dossier-'+provider,aes);
 db.prepare('INSERT INTO workspace_ai_integrations(workspace_id,provider,model,active,key_hint,encrypted_api_key) VALUES(?,?,?,?,?,?)')
  .run(workspaceId,'openai','gpt-6.1-sol',1,'offline',await enc('openai'));
 db.prepare('INSERT INTO workspace_service_integrations(workspace_id,provider,key_hint,encrypted_api_key) VALUES(?,?,?,?)')
  .run(workspaceId,'perplexity','offline',await enc('perplexity'));
 if(third){
  db.prepare('INSERT INTO workspace_ai_integrations(workspace_id,provider,model,active,key_hint,encrypted_api_key) VALUES(?,?,?,?,?,?)')
   .run(workspaceId,'gemini','fixture',0,'offline',await enc('gemini'));
  db.prepare('INSERT INTO workspace_research_settings(workspace_id,primary_provider,secondary_provider) VALUES(?,?,?)')
   .run(workspaceId,'openai','perplexity');
 }
 const prior=globalThis.fetch;
 t.after(()=>{globalThis.fetch=prior;});
 const pages={openai:publisher,perplexity:publisher},calls=[],reads=[],unexpected=[];
 globalThis.fetch=async (url,init)=>{
  const u=new URL(url),params=JSON.parse(init.body);
  const api=u.hostname==='api.openai.com'?'openai':'perplexity';
  if(!['https://api.openai.com/v1/responses','https://api.perplexity.ai/search','https://api.perplexity.ai/v1/agent'].includes(u.href)||
     new Headers(init.headers).get('authorization')!=='Bearer controlled-dossier-'+api){
   unexpected.push(u.hostname);throw Error('Missing fixture');
  }
  const web=u.pathname==='/search'||params.tools?.some(t=>t.type==='web_search');
  calls.push([api,web?'search':'extract']);
  const usage={input_tokens:100,output_tokens:60};
  if(web){
   const results=[{url:pages[api],title:company.company,description:'Unverified lead',date:''}];
   return Response.json(api==='perplexity'?{results}:{usage,output_text:JSON.stringify({results}),
    output:[{id:'controlled-search',type:'web_search_call',status:'completed',action:{type:'search',sources:[{url:pages[api],type:'url'}]}}]});
  }
  const text=JSON.stringify({facts:[{text:'Forge Industries manufactures industrial equipment.',kind:'fit',evidenceId:'s0p0'}]});
  return Response.json({status:'completed',usage,output:[{type:'message',content:[{type:'output_text',text}]}]});
 };
 const run=async scoped=>researchWorkspaceDossier(env,workspaceId,company,{
  ...(scoped?{employerPage}:{}),
  readSource:async url=>{
   reads.push(url);
   if(scoped&&!employerPage(url))return {url,sourceRead:false};
   return {url,markdown:'Forge Industries manufactures industrial equipment.'};
  }
 });
 t.after(()=>assert.deepEqual(unexpected,[]));
 return {pages,calls,reads,run};
}

test('A complete ordinary dossier cannot introduce older external evidence into an employer-only job',async t=>{
 const {pages,run,calls}=await fixture(t);
 pages.openai=pages.perplexity=external;
 assert.equal((await run(false)).continuation,true);
 const previous=await run(false);assert.equal(previous.status,'complete',JSON.stringify({receipts:previous.receipts,sources:previous.sources,passes:previous.passes.map(p=>[p.provider,p.gaps,p.facts.length])}));
 assert.ok(previous.sources.includes(external));
 const before=calls.length;
 assert.equal((await run(false)).status,'complete');assert.equal(calls.length,before);
 pages.openai=pages.perplexity=publisher;
 const first=await run(true);
 assert.equal(first.status,'partial');assert.equal(first.continuation,true);
 assert.equal(first.previousSuccessful,undefined);
 assert.ok(calls.length>before);
 const full=await run(true);assert.equal(full.status,'complete');
 assert.deepEqual(full.sources,[publisher]);
 const after=calls.length;
 assert.equal((await run(true)).status,'complete');assert.equal(calls.length,after);
 assert.equal((await run(false)).status,'partial');
});

test('Two finished searches with no eligible second publisher leave an honest gap and both receipts',async t=>{
 const {run,pages,calls,reads}=await fixture(t);
 pages.perplexity='https://www.linkedin.com/company/foreign';
 const first=await run(true);assert.equal(first.continuation,true);
 const incomplete=await run(true);
 assert.equal(incomplete.status,'partial');assert.equal(incomplete.continuation,false);
 assert.equal(incomplete.receipts.length,2);
 assert.deepEqual(incomplete.receipts.map(r=>r.provider),['openai','perplexity']);
 assert.deepEqual(incomplete.sources,[publisher]);
 assert.deepEqual(reads,[publisher]);
 assert.deepEqual(calls.filter(r=>r[1]==='extract'),[['openai','extract']]);
 assert.equal(calls.filter(r=>r[1]==='search').length,4);
});

test('The first two attempts cannot close a missing source while an unused researcher is available',async t=>{
 const {run,pages,calls}=await fixture(t,true);
 pages.perplexity=external;
 assert.equal((await run(true)).continuation,true);
 const next=await run(true);
 assert.equal(next.status,'partial');assert.equal(next.continuation,true);
 assert.deepEqual(next.receipts.map(r=>r.provider),['openai','perplexity']);
 assert.deepEqual(calls.filter(r=>r[1]==='extract'),[['openai','extract']]);
});
