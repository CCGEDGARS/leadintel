import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {startBuyerJob,readBuyerJob,parse} from '../src/buyer-research-store.js';
import {runBuyerResearchJobs} from '../src/buyer-research-runner.js';
import app from '../src/app.js';

const authRefusal=()=>Object.assign(Error('AI web search request failed (401)'),{status:401});
const runScheduled=async(f,job,services)=>{
 const waits=[],noop=async()=>({completed:0});
 await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>waits.push(p)},{
  runBuyerResearchJobs:(env,options)=>runBuyerResearchJobs(env,{...options,maxJobs:1,jobId:job.id,services}),
  runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop
 });
 await Promise.all(waits);
 return readBuyerJob(f.env,workspaceId,{id:job.id});
};

test('a provider that rejects its key pauses the run for the user instead of grinding the window (live Ercon case, 3 Dec)',async t=>{
 const f=await buyerJobsFixture(t),job=await startBuyerJob(f.env,workspaceId,f.users.owner,f.body);
 const services={
  search:async()=>{throw authRefusal();},
  read:async()=>{throw authRefusal();},
  independent:async()=>({status:'not_configured',results:[]}),
  review:async()=>{throw authRefusal();}
 };
 const saved=await runScheduled(f,job,services);
 assert.equal(saved.status,'needs_review','a dead provider must pause, not requeue for another silent slice');
 const diagnostics=parse(saved.diagnostic_json,[]);
 const diagnostic=diagnostics.findLast(d=>d.code==='provider_unavailable');
 assert.ok(diagnostic,'the pause carries a provider_unavailable diagnostic: '+JSON.stringify(diagnostics));
 assert.match(diagnostic.reason,/Reconnect the provider/i,'the reason names the recovery');
 assert.match(diagnostic.reason,/completed checks are saved/i,'the reason says saved work is retained');
 // The paused phase is the phase the slice started in: resume continues there.
 assert.equal(saved.phase,'official');
});

test('one transient refusal does not pause the run',async t=>{
 const f=await buyerJobsFixture(t),job=await startBuyerJob(f.env,workspaceId,f.users.owner,f.body);
 let failures=0;
 const services={
  search:async()=>{if(failures++===0)throw authRefusal();return [];},
  read:async url=>({url,markdown:'Robert Lund — Head of Procurement — Forge Industries',metadata:{sourceURL:url}}),
  independent:async()=>({status:'not_configured',results:[]})
 };
 const saved=await runScheduled(f,job,services);
 assert.notEqual(saved.status,'needs_review','a single refusal is transient; the slice carries on');
 const diagnostics=parse(saved.diagnostic_json,[]);
 assert.equal(diagnostics.some(d=>d.code==='provider_unavailable'),false,JSON.stringify(diagnostics));
});

test('websites that refuse reads never pause the run as a provider key failure (Scout-first Kaj Bech, 22 Dec)',async t=>{
 const f=await buyerJobsFixture(t),job=await startBuyerJob(f.env,workspaceId,f.users.owner,f.body);
 // Two association directories answered 403 in one slice; the run stopped and asked to reconnect a provider that was fine.
 const siteRefusal=()=>Object.assign(Error('Website returned 403'),{status:403,publisher:true});
 const services={
  search:async()=>[],
  read:async()=>{throw siteRefusal();},
  independent:async()=>({status:'not_configured',results:[]})
 };
 const saved=await runScheduled(f,job,services);
 const diagnostics=parse(saved.diagnostic_json,[]);
 assert.equal(diagnostics.some(d=>d.code==='provider_unavailable'),false,'a website refusal is not a provider outage: '+JSON.stringify(diagnostics));
 assert.equal(diagnostics.some(d=>/authorization changed/.test(d.reason||'')),false,'the reason names the website, not authorization');
});
