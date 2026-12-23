import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {linkedinBuyerSearchOn} from '../src/research-strategy.js';

const db=row=>({DB:{prepare:()=>({bind:()=>({first:async()=>{if(row instanceof Error)throw row;return row;}})})}});

test('LinkedIn profile search is on unless the workspace turned it off',async()=>{
 assert.equal(await linkedinBuyerSearchOn(db(null),'w'),true);
 assert.equal(await linkedinBuyerSearchOn(db({linkedin_buyer_search:1}),'w'),true);
 assert.equal(await linkedinBuyerSearchOn(db({linkedin_buyer_search:0}),'w'),false);
 assert.equal(await linkedinBuyerSearchOn(db(Error('no such column')),'w'),true);
});

test('the migration adds the switch on for existing workspaces',()=>{
 const sql=readFileSync(new URL('../migrations/0100_linkedin_buyer_search.sql',import.meta.url),'utf8');
 assert.match(sql,/linkedin_buyer_search INTEGER NOT NULL DEFAULT 1/);
});

// Runner: the company's LinkedIn profile search is the first outside call of a Find buyers search, is asked once per
// search, and is not asked at all when the workspace turned LinkedIn off.
const {runBuyerResearchJobs}=await import('../src/buyer-research-runner.js');
const {startBuyerJob,readBuyerJob}=await import('../src/buyer-research-store.js');
const {buyerJobsFixture,workspaceId}=await import('./buyer-research-jobs-fixture.mjs');
const linkedin=query=>/linkedin\.com\/in\b/.test(query);
for(const on of [true,false])test(`Find buyers ${on?'asks LinkedIn first and once':'with LinkedIn off sends no LinkedIn profile query'}`,async t=>{
 const f=await buyerJobsFixture(t);
 if(!on)f.DB.raw.prepare('INSERT INTO workspace_research_settings(workspace_id,linkedin_buyer_search) VALUES(?,0) ON CONFLICT(workspace_id) DO UPDATE SET linkedin_buyer_search=0').run(workspaceId);
 const job=await startBuyerJob(f.env,workspaceId,f.users.owner,{action:'start',candidate:{...structuredClone(f.candidate),people:[]}}),calls=[];
 const services={search:async query=>{calls.push('search '+query);return [];},read:async url=>{calls.push('read '+url);return {url,markdown:'# Forge Industries\n\nWe build things.',metadata:{sourceURL:url}};},
  dossier:async()=>({}),review:async()=>({people:[]})};
 for(let i=0;i<6;i++){
  const saved=await readBuyerJob(f.env,workspaceId,{id:job.id});
  if(!['queued','running'].includes(saved.status))break;
  await runBuyerResearchJobs(f.env,{jobId:job.id,maxJobs:1,services});
 }
 const profileQueries=calls.filter(call=>call.startsWith('search ')&&linkedin(call));
 const diagnostics=JSON.parse((await readBuyerJob(f.env,workspaceId,{id:job.id})).diagnostic_json||'[]');
 if(on){
  assert.ok(linkedin(calls[0]),'first outside call: '+calls[0]);
  assert.equal(new Set(profileQueries).size,profileQueries.length,'each LinkedIn query is sent once');
  assert.equal(diagnostics.filter(d=>d.code==='linkedin_first').length,1);
 }else{
  assert.deepEqual(profileQueries,[]);
  assert.equal(calls.some(call=>call.startsWith('read ')&&linkedin(call)),false);
  assert.equal(diagnostics.some(d=>d.code==='linkedin_first'),false);
  assert.ok(calls.length>0,'the rest of the search still runs');
 }
});
