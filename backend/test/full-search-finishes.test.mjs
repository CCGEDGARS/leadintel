import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {startBuyerJob} from '../src/buyer-research-store.js';
import {runBuyerResearchJobs,FULL_SLICE_MS} from '../src/buyer-research-runner.js';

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

// Vesti Olsen, 24 Dec 2026: 26 min 46 s, under half of it work. Each step waited for the next minute.
async function oneMinute(t,options){
 const f=await buyerJobsFixture(t),candidate={...f.candidate,people:[]},phases=[];let now=Date.now();
 const page=url=>({url,title:candidate.company,sourceRead:true,markdown:'# '+candidate.company+'\n'+candidate.company+' designs and manufactures industrial products.\n'+NAMES.map(name=>'## '+name+'\nHead of Procurement').join('\n'),links:[],metadata:{title:candidate.company,sourceURL:url,statusCode:200}});
 const services={read:async url=>page(url),search:async()=>{now+=1000;return [];},peopleSearch:async()=>[],apollo:async()=>({people:[]}),registry:async()=>({status:'unavailable'}),plan:async()=>({queries:[],findMorePeople:false,provider:'fixture'}),independent:async()=>({status:'not_configured'}),dossier:async()=>({version:1,domain:candidate.domain,status:'complete',checkedAt:new Date().toISOString(),continuation:false,passes:[],conflicts:[],people:[]}),review:async()=>({supervisor:{status:'complete'},provider:'fixture'})};
 const job=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,candidate,peopleFirst:true,...options.body});
 f.DB.raw.exec("CREATE TEMP TABLE leases(phase TEXT,until INTEGER);CREATE TEMP TRIGGER claims AFTER UPDATE OF lease_token ON buyer_research_jobs WHEN NEW.lease_token IS NOT NULL BEGIN INSERT INTO leases VALUES(NEW.phase,NEW.lease_until); END");
 const start=now;await runBuyerResearchJobs(f.env,{jobId:job.id,maxJobs:1,services,clock:()=>now,...options.run});
 return {leases:f.DB.raw.prepare('SELECT phase,until-? held FROM leases').all(start),row:f.DB.raw.prepare('SELECT * FROM buyer_research_jobs WHERE id=?').get(job.id)};
}

test('a full search goes on to its next step in the same slice',async t=>{
 const {leases,row}=await oneMinute(t,{body:{fullResearch:true},run:{fullWindowMs:FULL_SLICE_MS}});
 assert.ok(leases.length>1,JSON.stringify(leases));assert.equal(new Set(leases.map(l=>l.phase)).size>1,true);
 assert.ok(leases[0].held>=FULL_SLICE_MS+45000,'the job stays reserved for longer than the slice');
 assert.notEqual(row.phase,'official');assert.equal(row.lease_token,null);
});

test('the short search and a full search started from a page visit keep the short slice',async t=>{
 const short=await oneMinute(t,{body:{shortlistOnly:true},run:{fullWindowMs:FULL_SLICE_MS}});
 assert.equal(short.leases.length,1);assert.equal(short.leases[0].held,95000);
 const visit=await oneMinute(t,{body:{fullResearch:true},run:{windowMs:18000}});
 assert.equal(visit.leases.length,1);assert.equal(visit.leases[0].held,90000);
});

test('a new search costs few database statements (28 each before, now 4)',async t=>{
 const f=await buyerJobsFixture(t);let statements=0,searches=0;const prepare=f.DB.prepare.bind(f.DB);
 const job=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,peopleFirst:true,fullResearch:true});
 f.DB.raw.prepare("UPDATE buyer_research_jobs SET phase='contacts' WHERE id=?").run(job.id);
 f.DB.prepare=sql=>{statements++;return prepare(sql);};
 const services={search:async()=>{searches++;return [];},read:async url=>({url,markdown:'x',metadata:{sourceURL:url}}),independent:async()=>({status:'not_configured'}),apollo:async()=>({people:[]}),registry:async()=>({status:'unavailable'}),plan:async()=>({queries:[],findMorePeople:false,provider:'fixture'})};
 await runBuyerResearchJobs(f.env,{jobId:job.id,maxJobs:1,services});
 assert.ok(searches>=5,String(searches));assert.ok(statements/searches<=6,statements+' statements for '+searches+' searches');
});

test('the company background is read beside the contact checks and saved once',async t=>{
 const f=await buyerJobsFixture(t);let running=0,beside=0,calls=0,now=Date.now();
 const services={search:async()=>{if(running)beside++;now+=1000;await new Promise(resolve=>setTimeout(resolve,2));return [];},read:async url=>({url,markdown:'x',metadata:{sourceURL:url}}),independent:async()=>({status:'not_configured'}),apollo:async()=>({people:[]}),registry:async()=>({status:'unavailable'}),plan:async()=>({queries:[],findMorePeople:false,provider:'fixture'}),review:async()=>({supervisor:{status:'complete'},provider:'fixture'}),
  dossier:async()=>{calls++;running++;await new Promise(resolve=>setTimeout(resolve,20));running--;return {version:1,domain:f.candidate.domain,status:'partial',checkedAt:new Date().toISOString(),continuation:false,passes:[],conflicts:[],people:[]};}};
 const job=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,peopleFirst:true,fullResearch:true});
 f.DB.raw.prepare("UPDATE buyer_research_jobs SET phase='contacts' WHERE id=?").run(job.id);
 await runBuyerResearchJobs(f.env,{jobId:job.id,maxJobs:1,services,clock:()=>now,fullWindowMs:FULL_SLICE_MS});
 const row=f.DB.raw.prepare('SELECT phase,result_json FROM buyer_research_jobs WHERE id=?').get(job.id);
 assert.ok(beside>0,'searches ran while the background was being read');
 assert.equal(calls,1,'the background step that follows does not read it again');
 assert.equal(JSON.parse(row.result_json).buyerDiscovery.companyDossier.status,'partial');assert.ok(['review','done'].includes(row.phase),row.phase);
});

test('a failing background never costs the contact checks beside it',async t=>{
 const f=await buyerJobsFixture(t);let searches=0,now=Date.now();
 const services={search:async()=>{searches++;now+=1000;return [];},read:async url=>({url,markdown:'x',metadata:{sourceURL:url}}),independent:async()=>({status:'not_configured'}),apollo:async()=>({people:[]}),registry:async()=>({status:'unavailable'}),plan:async()=>({queries:[],findMorePeople:false,provider:'fixture'}),review:async()=>({supervisor:{status:'complete'},provider:'fixture'}),dossier:async()=>{throw Error('controlled background failure');}};
 const job=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,peopleFirst:true,fullResearch:true});
 f.DB.raw.prepare("UPDATE buyer_research_jobs SET phase='contacts' WHERE id=?").run(job.id);
 await runBuyerResearchJobs(f.env,{jobId:job.id,maxJobs:1,services,clock:()=>now,fullWindowMs:FULL_SLICE_MS});
 const row=f.DB.raw.prepare('SELECT phase,status,diagnostic_json,result_json FROM buyer_research_jobs WHERE id=?').get(job.id);
 assert.ok(searches>=5);assert.ok(['review','done'].includes(row.phase),row.phase);assert.ok(JSON.parse(row.diagnostic_json).some(entry=>entry.phase==='dossier'));
 assert.equal(JSON.parse(row.result_json).publicResearch.accountability.checkedPeople,1);
});

test('a permission withdrawn between two searches stops the next save',async t=>{
 const f=await buyerJobsFixture(t);let searches=0;
 const services={search:async()=>{if(++searches===2)f.DB.raw.prepare("UPDATE workspace_members SET role='viewer' WHERE workspace_id=? AND user_id=?").run(workspaceId,f.users.owner.id);return [];},read:async url=>({url,markdown:'x',metadata:{sourceURL:url}}),independent:async()=>({status:'not_configured'}),apollo:async()=>({people:[]}),registry:async()=>({status:'unavailable'}),plan:async()=>({queries:[],findMorePeople:false,provider:'fixture'}),dossier:async()=>({status:'complete',people:[],passes:[]})};
 const job=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,peopleFirst:true,fullResearch:true});
 f.DB.raw.prepare("UPDATE buyer_research_jobs SET phase='contacts' WHERE id=?").run(job.id);
 await runBuyerResearchJobs(f.env,{jobId:job.id,maxJobs:1,services,clock:Date.now});
 const states=f.DB.raw.prepare("SELECT status FROM buyer_research_tasks WHERE job_id=? AND phase='contacts' AND kind='search' ORDER BY rowid").all(job.id).map(entry=>entry.status);
 assert.deepEqual(states,['complete','running'],'the answer that arrived after the withdrawal is not saved');assert.equal(searches,2,'and no further search starts');
});
