import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {handleCompanyListsRoute} from '../src/company-lists.js';
import {recordProviderCredit} from '../src/provider-credit-health.js';

// 5 Dec 2026, the owner (Layer-2 process rule). Credit failures were recorded on every run but never consulted
// before one started: with an exhausted main engine the customer built criteria, pressed Start, and the run died
// on its first AI call (the 4–5 Dec OpenAI outage). The builder options now carry the engine's last known state,
// so the preview can warn before any spend. Advisory, never blocking, and a preflight error never breaks options.

async function options(f){
 const response=await handleCompanyListsRoute(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,options:'1'}),{headers:{Cookie:'leadintel_session='+f.users.owner.token}}),f.env,{}, {waitUntil:()=>{}});
 assert.equal(response.status,200);
 return (await response.json()).options;
}
const addEngine=(f,provider,active=0)=>f.DB.raw.prepare('INSERT INTO workspace_ai_integrations(workspace_id,provider,encrypted_api_key,key_hint,model,active) VALUES(?,?,?,?,?,?)').run(workspaceId,provider,'opaque-'+provider,'hidden',provider==='openai'?'gpt-6.1-sol':provider==='anthropic'?'claude-sonnet-5-5':'gemini-3.8-flash',active);

test('no connected engine: the preflight says missing',async t=>{
 const f=await buyerJobsFixture(t);
 assert.deepEqual((await options(f)).enginePreflight,{status:'missing'});
});

test('a healthy active engine: the preflight is ok and names it',async t=>{
 const f=await buyerJobsFixture(t);addEngine(f,'openai',1);
 assert.deepEqual((await options(f)).enginePreflight,{status:'ok',provider:'openai',model:'gpt-6.1-sol'});
});

test('a recorded credit failure surfaces before the run, with the configured alternatives',async t=>{
 const f=await buyerJobsFixture(t);addEngine(f,'openai',1);addEngine(f,'anthropic');addEngine(f,'gemini');
 await recordProviderCredit(f.env,{workspaceId,provider:'openai',kind:'failed'});
 const preflight=(await options(f)).enginePreflight;
 assert.equal(preflight.status,'credits');
 assert.equal(preflight.provider,'openai');
 assert.deepEqual(preflight.alternatives.sort(),['anthropic','gemini']);
});

test('a recorded recovery clears the warning',async t=>{
 const f=await buyerJobsFixture(t);addEngine(f,'openai',1);
 await recordProviderCredit(f.env,{workspaceId,provider:'openai',kind:'failed'});
 await recordProviderCredit(f.env,{workspaceId,provider:'openai',kind:'recovered'});
 assert.equal((await options(f)).enginePreflight.status,'ok');
});

test('another provider’s failure does not taint the active engine',async t=>{
 const f=await buyerJobsFixture(t);addEngine(f,'anthropic',1);addEngine(f,'openai');
 await recordProviderCredit(f.env,{workspaceId,provider:'openai',kind:'failed'});
 assert.equal((await options(f)).enginePreflight.status,'ok');
});

test('a broken preflight read never takes the builder options down',async t=>{
 const f=await buyerJobsFixture(t);
 f.DB.raw.exec('DROP TABLE workspace_ai_integrations');
 const payload=await options(f);
 assert.equal(payload.enginePreflight,null);
 assert.ok(Array.isArray(payload.markets),'the rest of the options still arrive');
});

// 5 Dec 2026, same owner decision, second seam: the web research provider (Firecrawl, always the customer's
// own key) dies the same death. The preflight carries it only when a key is configured — an unconfigured
// workspace falls back to grounded search and gets no false alarm.
const addFirecrawl=f=>f.DB.raw.prepare("INSERT INTO workspace_service_integrations(workspace_id,provider,encrypted_api_key,key_hint) VALUES(?,?,?,?)").run(workspaceId,'firecrawl','opaque-fc','hidden');

test('an exhausted configured Firecrawl key is carried beside the engine state',async t=>{
 const f=await buyerJobsFixture(t);addEngine(f,'openai',1);addFirecrawl(f);
 await recordProviderCredit(f.env,{workspaceId,provider:'firecrawl',kind:'failed'});
 const preflight=(await options(f)).enginePreflight;
 assert.equal(preflight.status,'ok','the engine itself stays ok');
 assert.deepEqual(preflight.web,{provider:'firecrawl',status:'credits'});
});

test('an unconfigured workspace gets no Firecrawl alarm, even with a stale failure record',async t=>{
 const f=await buyerJobsFixture(t);addEngine(f,'openai',1);
 await recordProviderCredit(f.env,{workspaceId,provider:'firecrawl',kind:'failed'});
 assert.equal((await options(f)).enginePreflight.web,undefined);
});

test('a recorded Firecrawl recovery clears the web warning',async t=>{
 const f=await buyerJobsFixture(t);addEngine(f,'openai',1);addFirecrawl(f);
 await recordProviderCredit(f.env,{workspaceId,provider:'firecrawl',kind:'failed'});
 await recordProviderCredit(f.env,{workspaceId,provider:'firecrawl',kind:'recovered'});
 assert.equal((await options(f)).enginePreflight.web,undefined);
});
