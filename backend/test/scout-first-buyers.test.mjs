import test from 'node:test';
import assert from 'node:assert/strict';
import {runBuyerResearchJobs} from '../src/buyer-research-runner.js';
import {startBuyerJob,readBuyerJob} from '../src/buyer-research-store.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';

// Owner, 22 Dec 2026: Scout is the main search tool and Firecrawl steps in when it fails. Find buyers on any company
// (not only one from a Scout list) runs a Scout pass over the employer's own pages, then the ordinary search fills the
// gaps, so today's ordinary result stays the floor.
const scoutEnv=env=>Object.assign(env,{SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId});
async function run(f,id,services){
 let job;
 for(let i=0;i<40;i++){
  await runBuyerResearchJobs(f.env,{jobId:id,maxJobs:1,windowMs:60000,services});
  job=await readBuyerJob(f.env,workspaceId,{id});
  if(!['queued','running'].includes(job.status))break;
  f.DB.raw.prepare('UPDATE buyer_research_jobs SET next_at=0,lease_until=0 WHERE id=?').run(id);
 }
 return job;
}
const page=(url,person='### Robert Lund\nHead of Procurement\nrobert.lund@forge.example')=>({url,markdown:url.includes('/team')?person:'[Team](https://forge.example/team)\nForge Industries builds presses.',metadata:{sourceURL:url}});

test('Scout-first Find buyers reads the employer through Scout, then runs the ordinary search on the same company',async t=>{
 const f=await buyerJobsFixture(t);scoutEnv(f.env);
 const started=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,peopleFirst:true,scoutFirst:true});
 assert.equal(JSON.parse(started.input_json).scoutFirst,true);
 const reads=[];
 const job=await run(f,started.id,{search:async()=>[],read:async url=>{reads.push(url);return page(url);}});
 assert.ok(!['queued','running'].includes(job.status),job.status);
 const input=JSON.parse(job.input_json),diagnostics=JSON.parse(job.diagnostic_json||'[]');
 assert.equal(input.scoutPassDone,true);
 assert.ok(diagnostics.some(d=>d.code==='scout_first_pass'),JSON.stringify(diagnostics.map(d=>d.code||d.reason)));
 // Both passes keep their own task receipts: the ordinary pass never reuses a Scout hold as its own read.
 const keys=f.DB.raw.prepare("SELECT count(*) n FROM buyer_research_tasks WHERE job_id=? AND kind='read'").get(started.id).n;
 assert.ok(keys>=2,String(keys));
 assert.ok(JSON.parse(job.result_json).people?.some(p=>p.name==='Robert Lund'));
});

test('the ordinary pass repeats no Scout search or read and reads only what Scout held back',async t=>{
 const f=await buyerJobsFixture(t);scoutEnv(f.env);
 const started=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,candidate:{...f.candidate,people:[]},peopleFirst:true,scoutFirst:true});
 const scoutDone=()=>JSON.parse(f.DB.raw.prepare('SELECT input_json FROM buyer_research_jobs WHERE id=?').get(started.id).input_json).scoutPassDone===true;
 const external='https://press.example/forge-industries-procurement';
 const log={S:[],O:[]};
 const job=await run(f,started.id,{
  search:async query=>{log[scoutDone()?'O':'S'].push('search '+query);return [{url:external,title:'Forge Industries procurement',description:'Forge Industries Head of Procurement'}];},
  read:async url=>{log[scoutDone()?'O':'S'].push('read '+url);return page(url);}});
 assert.ok(!['queued','running'].includes(job.status),job.status);
 assert.ok(log.S.length>0,'Scout pass ran');
 const repeated=log.O.filter(entry=>log.S.includes(entry)&&entry!=='read '+external);
 assert.deepEqual(repeated,[],'No search or page is paid for twice');
 assert.ok(!log.S.includes('read '+external),'Scout holds pages off the employer site');
 assert.ok(log.O.includes('read '+external),'The ordinary pass reads what Scout held back: '+JSON.stringify(log.O));
 assert.ok(JSON.parse(job.result_json).people?.some(p=>p.name==='Robert Lund'),'The Scout pass person is kept');
});

// Review of 26 Dec 2026 (finding 5): a page whose publisher refused Scout's own reader was asked again by the
// ordinary pass by its retry condition. Not reproduced through the runner (other guards stop the ordinary pass
// here, so this test also passes on the old line); it guards the outcome: a refusal is final for the whole run.
test('a page the publisher refused in the Scout pass is not asked again by the ordinary pass',async t=>{
 const f=await buyerJobsFixture(t);scoutEnv(f.env);
 const started=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,candidate:{...f.candidate,people:[]},peopleFirst:true,scoutFirst:true});
 const scoutDone=()=>JSON.parse(f.DB.raw.prepare('SELECT input_json FROM buyer_research_jobs WHERE id=?').get(started.id).input_json).scoutPassDone===true;
 const team='https://forge.example/team',log={S:[],O:[]};
 const job=await run(f,started.id,{search:async()=>[{url:team,title:'Forge Industries team',description:'Forge Industries Head of Procurement Robert Lund'}],read:async url=>{log[scoutDone()?'O':'S'].push(url);
  if(url===team)throw Object.assign(new Error('Publisher refused direct access'),{code:'SCOUT_SOURCE_REFUSED',status:403,researchTrace:[]});return page(url);}});
 assert.ok(!['queued','running'].includes(job.status),job.status);
 assert.ok(log.S.includes(team),'the Scout pass asked once: '+JSON.stringify(log));
 assert.equal(log.S.filter(url=>url===team).length,1);
 assert.ok(!log.O.includes(team),'the ordinary pass leaves the refused page alone: '+JSON.stringify(log.O));
});

test('without the switch or the request flag, Find buyers stays ordinary',async t=>{
 const f=await buyerJobsFixture(t);scoutEnv(f.env);
 const started=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,peopleFirst:true});
 assert.equal(JSON.parse(started.input_json).scoutFirst,undefined);
 const job=await run(f,started.id,{search:async()=>[],read:async url=>page(url)});
 assert.ok(!JSON.parse(job.diagnostic_json||'[]').some(d=>d.code==='scout_first_pass'));
});

test('Scout-first is never set outside the Scout workspace scope',async t=>{
 const f=await buyerJobsFixture(t);
 const started=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,peopleFirst:true,scoutFirst:true});
 assert.equal(JSON.parse(started.input_json).scoutFirst,undefined);
});

test('a staff page whose people are written by script is opened by our own browser during the Scout pass',async t=>{
 const f=await buyerJobsFixture(t);scoutEnv(f.env);
 const html=body=>'<!doctype html><html><head><title>Forge Industries</title></head><body>'+body+'</body></html>',team='https://forge.example/team',opened=[];
 const shell=html('<h1>Our team</h1><p>Forge Industries builds presses and here you find the people who work at our office.</p>');
 f.env.BROWSER_READER_PURPOSES='buyer_research';
 f.env.BROWSER={quickAction:async(action,{url})=>{opened.push(url);const mark='<meta name="leadintel-read" content="'+encodeURIComponent(JSON.stringify({url,status:200}))+'">';
  return new Response(JSON.stringify({success:true,result:html(mark+'<h1>Our team</h1><h3>Robert Lund</h3><p>Head of Procurement</p><p><a href="mailto:robert.lund@forge.example">robert.lund@forge.example</a></p>')}),{headers:{'X-Browser-Ms-Used':'900'}});}};
 const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});
 globalThis.fetch=async target=>{const url=String(target);
  if(url===team)return new Response(shell,{headers:{'content-type':'text/html'}});
  if(url==='https://forge.example/')return new Response(html('<h1>Forge Industries</h1><p>Forge Industries builds presses for the whole country.</p><a href="/team">Team</a>'),{headers:{'content-type':'text/html'}});
  return new Response('not found',{status:404});};
 const started=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,candidate:{...f.candidate,people:[]},peopleFirst:true,scoutFirst:true});
 const job=await run(f,started.id,{search:async()=>[]});
 assert.ok(opened.includes(team),JSON.stringify(opened));
 assert.ok(JSON.parse(job.result_json).people?.some(p=>p.name==='Robert Lund'));
});
