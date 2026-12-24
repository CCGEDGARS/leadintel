import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {startBuyerJob} from '../src/buyer-research-store.js';
import {runBuyerResearchJobs} from '../src/buyer-research-runner.js';

// Measured on live jobs, 22-24 Dec 2026: of 30 full buyer searches none completed and 26 were cut off. Two that ran alone spent 9 minutes on the
// company background and over 12 on searches for contacts the company's own page had printed in the first ten seconds.
// Names and contacts now come first, the background after them, and the last three minutes belong to the review.
const NAMES=['Robert Lund','Alice Peters'];
async function search(t,{printed=true,slowSearchMs=0,known=true}={}){
 const f=await buyerJobsFixture(t),team='https://'+f.candidate.domain+'/team';
 const card=(name,i)=>'## '+name+'\nHead of Procurement\n'+(printed?name.toLowerCase().replace(' ','.')+'@'+f.candidate.domain+'\nPhone: +45 20 12 34 5'+i:'');
 const candidate={...f.candidate,people:!known?[]:NAMES.map((name,i)=>({id:'p'+i,name,publicName:name,title:'Head of Procurement',organization:f.candidate.company,publicNameUrl:team}))};
 const page=url=>({url,title:candidate.company,sourceRead:true,markdown:'# '+candidate.company+'\n'+candidate.company+' designs and manufactures industrial products.\n'+NAMES.map(card).join('\n'),links:[],metadata:{title:candidate.company,sourceURL:url,statusCode:200}});
 let now=Date.now();const started=now,events=[],queries=[];
 const services={read:async url=>page(url),search:async query=>{queries.push(query);now+=slowSearchMs;return [];},peopleSearch:async()=>[],apollo:async()=>({people:[]}),registry:async()=>({status:'unavailable'}),
  plan:async()=>({queries:[],findMorePeople:false,provider:'fixture'}),independent:async()=>({status:'not_configured'}),
  dossier:async()=>{const checkedAt=new Date().toISOString();return {version:1,domain:candidate.domain,status:'complete',checkedAt,continuation:false,passes:[],conflicts:[],people:[]};},
  review:async()=>({supervisor:{status:'complete'},provider:'fixture'})};
 const job=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,candidate,peopleFirst:true,fullResearch:true});
 let row;for(let i=0;i<90;i++){
  row=f.DB.raw.prepare('SELECT * FROM buyer_research_jobs WHERE id=?').get(job.id);
  if(!['queued','running'].includes(row.status))break;
  if(events.at(-1)!==row.phase)events.push(row.phase);
  f.DB.raw.prepare('UPDATE buyer_research_jobs SET next_at=0 WHERE id=?').run(job.id);
  await runBuyerResearchJobs(f.env,{jobId:job.id,services,clock:()=>now,windowMs:50000});now+=10000;
 }
 return {row,events,queries,minutes:(now-started)/60000,diagnostics:JSON.parse(row.diagnostic_json),result:JSON.parse(row.result_json)};
}

test('a full search checks names and contacts before the company background, then reviews and ends',async t=>{
 const run=await search(t);
 assert.deepEqual(run.events.filter(phase=>phase!=='identities'),['official','contacts','dossier','review']);
 assert.equal(run.row.phase,'done');assert.ok(!run.diagnostics.some(row=>row.code==='run_window'));
 for(const name of NAMES){
  const own=run.queries.filter(q=>q.includes('"'+name+'"'));
  assert.equal(own.length,3,name+' is printed with email and phone: one profile search and two job checks are left of eleven');
  assert.equal(own.filter(q=>q.startsWith('site:linkedin.com')).length,1);assert.equal(own.filter(q=>q.includes('appointment OR')||q.includes('conference OR')).length,2);
 }
});

test('a slow full search keeps its last minutes for the review instead of being cut off',async t=>{
 const run=await search(t,{printed:false,slowSearchMs:75000});
 assert.ok(run.minutes<30,'ended after '+run.minutes+' minutes');
 assert.equal(run.row.phase,'done');assert.ok(!run.diagnostics.some(row=>row.code==='run_window'),JSON.stringify(run.diagnostics));
 assert.ok(run.diagnostics.some(row=>row.code==='full_search_finishing'));assert.ok(run.events.includes('review'));
 assert.deepEqual(run.result.people.map(p=>p.name).sort(),[...NAMES].sort(),'nobody is lost');
});

test('a search cut off while the website is still being read keeps the people it already read',async t=>{
 const run=await search(t,{slowSearchMs:11*60000,known:false});
 assert.equal(run.row.status,'needs_review');assert.ok(run.diagnostics.some(row=>row.code==='run_window'),JSON.stringify(run.diagnostics));
 assert.deepEqual(run.events,['official']);
 assert.deepEqual((run.result.people||[]).map(p=>p.name).sort(),[...NAMES].sort());
});
