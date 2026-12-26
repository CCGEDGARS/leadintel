import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {benchmark,freshScout} from '../src/scout-benchmark.js';
import {handleBuyerResearchRoute} from '../src/buyer-research-routes.js';
const key={apiKey:'fixture'};
const fake=(hits,status=200)=>({
 credential:async()=>key,robots:async()=>'',
 read:async url=>({data:{metadata:{url},markdown:'Welcome'}}),
 fetchImpl:async(url,opts)=>{
  hits.push(url);
  assert.equal(typeof JSON.parse(opts.body).query,'string');
  return Response.json({results:[]},{status});
 }
});
test('single durable reservation across simultaneous commands, reopen and all six domains',async t=>{
 const {env}=await buyerJobsFixture(t),hits=[],services=fake(hits);
 const initial=await benchmark(env,workspaceId,null);
 assert.equal(initial.length,6);
 for(const row of initial){
  await Promise.all([1,2].map(()=>benchmark(env,workspaceId,row.domain,services)));
  await benchmark(env,workspaceId,row.domain,services);
 }
 const rows=await benchmark(env,workspaceId,null);
 assert.equal(hits.length,30);
 assert.ok(hits.every(url=>url==='https://api.perplexity.ai/search'));
 assert.equal(rows.reduce((sum,r)=>sum+r.listMicros,0),150000);
 assert.ok(rows.every(r=>r.firecrawl===0&&r.answered===5&&r.people.length===0));
 await assert.rejects(benchmark(env,workspaceId,'outside.example',services));
});
test('refusal stops direct reads, rate limits stop search including retries',async t=>{
 const {env}=await buyerJobsFixture(t),hits=[],services=fake(hits,429);
 let reads=0;
 services.read=async()=>{reads++;throw Object.assign(Error(),{status:403});};
 const row=await freshScout(env,workspaceId,{company:'Forge',domain:'forge.example',buyerRoles:['CEO','COO']},key,services);
 assert.equal(reads,1);assert.equal(hits.length,1);assert.equal(row.status,'partial');assert.equal(row.answered,0);
});
test('published department cards survive search outage, with sources',async t=>{
 const {env}=await buyerJobsFixture(t),services=fake([],503);
 services.read=async url=>({data:{metadata:{url},links:['https://forge.example/contact','https://other.example/team'],markdown:url.endsWith('/contact')?
 '  * ###### Department Director\n\n* * *\n\nEmma Linden\n+45 2123 4567\nel@forge.example\n\n  * ###### Regional Manager\n\n* * *\n\nAnna Berg\n+45 2123 4568\nab@forge.example':'Welcome'}});
 const row=await freshScout(env,workspaceId,{company:'Forge',domain:'forge.example',buyerRoles:['Department Director','Regional Manager']},key,services);
 assert.equal(row.pages.length,2);assert.equal(row.people.length,2);
 assert.ok(row.people.every(p=>p.source==='https://forge.example/contact'&&p.phone[1]===p.source));
});
test('normal research membership never permits the owner benchmark in another workspace',async t=>{
 const {env,users}=await buyerJobsFixture(t);
 for(const token of ['',users.owner.token,users.sales.token]){
  const request=new Request('https://api.example/api/buyers/research?benchmark=fresh-scout&workspace_id='+workspaceId,{headers:{cookie:'leadintel_session='+token}});
  assert.equal((await handleBuyerResearchRoute(request,env)).status,token?403:401);
 }
});
test('storage trigger counts two writes, RETURNING recovers only the original stale launch once',async t=>{
 const {env,DB}=await buyerJobsFixture(t),hits=[],services=fake(hits);
 const legacy={status:'reserved',started:'2026-12-26T20:58:24.539Z',ceilingMicros:50000};
 const initial=await benchmark(env,workspaceId,null);
 const insert=DB.raw.prepare("INSERT INTO scout_benchmarks(workspace_id,domain,updated_at,row_json) VALUES(?,?,datetime('now','-10 minutes'),?)");
 const changes=()=>DB.raw.prepare('SELECT total_changes() AS n').get().n;
 const before=changes();
 insert.run(workspaceId,initial[0].domain,JSON.stringify(legacy));
 assert.equal(changes()-before,2);
 for(const [i,extra] of [{claim:'locked'},{status:'finished'},{started:'2026-12-26T21:15:00.000Z'}].entries()){
  insert.run(workspaceId,initial[i+1].domain,JSON.stringify({...legacy,...extra}));
 }
 const ready=await benchmark(env,workspaceId,null);
 assert.deepEqual(ready.slice(0,4).map(r=>r.status),['ready','reserved','finished','reserved']);
 for(const {domain} of ready.slice(0,4))await Promise.all([1,2].map(()=>benchmark(env,workspaceId,domain,services)));
 const reopened=await benchmark(env,workspaceId,null);
 assert.deepEqual(reopened[0].previousReservation,legacy);
 assert.equal(reopened[0].answered,5);assert.equal(hits.length,5);
 assert.equal(reopened[1].status,'reserved');
});
