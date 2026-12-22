import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {runBuyerResearchJobs} from '../src/buyer-research-runner.js';
import {putCustomerState} from '../src/customer-state.js';

// Live, 30 Nov 2026, two of four fresh Full research runs (jobs 83ed221e and 29a16734): the read of the company's own
// contact page was still in flight when the first processing slice ended, nineteen seconds after the start. Full research
// retains a dispatch whose outcome is unknown and never sends it again, so the page that lists the staff with their
// addresses was never read: one run saved a single person from the business register where the page names fourteen.
// A read of the company's own page that a slice cut off is sent once more. It costs at most one page credit; a second
// cut-off and every other retained dispatch (third-party pages, searches, PDF files) stay as they were.
// The job enters through the HTTP start and the scheduler with its shared statement budget.
const NAMES=['Robert Lund','Alice Peters','Erik Holm'];
async function fullResearch(t,{ownHangs,thirdPartyHangs=0}){
 const f=await buyerJobsFixture(t);
 const team='https://'+f.candidate.domain+'/team';
 const candidate={...f.candidate,people:NAMES.map((name,i)=>({id:'p'+i,name,publicName:name,title:'Head of Procurement',organization:f.candidate.company,publicNameUrl:team,kept:true}))};
 f.payload.discovery.selectedProspects=[candidate];
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 const page=url=>({url,title:candidate.company,markdown:'# '+candidate.company+'\n'+candidate.company+' designs and manufactures industrial products.\n'+NAMES.map(n=>'## '+n+'\nHead of Procurement').join('\n'),links:[],metadata:{title:candidate.company,sourceURL:url,statusCode:200}});
 const calls=new Map(),budgets=[];let thirdParty=0;
 const hang=signal=>new Promise((_,reject)=>{const stop=()=>reject(Object.assign(Error('This operation was aborted'),{name:'AbortError'}));if(signal?.aborted)stop();else signal?.addEventListener('abort',stop,{once:true});});
 const services={
  read:async(url,signal,budget)=>{
   const n=(calls.get(url)||0)+1;calls.set(url,n);
   if(url===team)budgets.push(budget);
   // The company's own team page does not answer in its first `ownHangs` dispatches: each ends only when its slice stops.
   if(url===team&&n<=ownHangs)await hang(signal);
   if(!url.includes(candidate.domain)&&++thirdParty<=thirdPartyHangs)await hang(signal);
   return page(url);
  },
  search:async query=>{const who=NAMES.find(n=>query.includes(n))||candidate.company;return [0,1].map(i=>({url:'https://directory'+i+'.example/'+encodeURIComponent(query).slice(0,60)+'/'+i,title:who+' – '+candidate.company,description:who+', Head of Procurement at '+candidate.company,markdown:who+', Head of Procurement at '+candidate.company}));},
  peopleSearch:async()=>[],apollo:async()=>({people:[]}),registry:async()=>({status:'unavailable'}),plan:async()=>({queries:[],findMorePeople:false,provider:'fixture'}),
  review:async()=>({supervisor:{status:'complete'},provider:'fixture'}),independent:async()=>({status:'not_configured'}),independentMinimumMs:0
 };
 const start=await app.fetch(new Request(f.env.APP_ORIGIN+'/api/buyers/research?workspace_id='+workspaceId,{method:'POST',headers:{Origin:f.env.APP_ORIGIN,Cookie:'leadintel_session='+f.users.owner.token,'Content-Type':'application/json'},body:JSON.stringify({action:'start',candidate,peopleFirst:true,fullResearch:true})}),f.env,{});
 assert.equal(start.status,200,await start.clone().text());
 const id=(await start.json()).job.id,q=sql=>f.DB.raw.prepare(sql);let last=null;
 for(let i=0;i<45;i++){
  q('UPDATE buyer_research_jobs SET next_at=0 WHERE id=?').run(id);
  const waits=[];
  await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>waits.push(p)},{runWebsiteContactJobs:async()=>[],runBuyerResearchJobs:env=>runBuyerResearchJobs(env,{jobId:id,services,windowMs:900})});
  await Promise.all(waits);
  last=q('SELECT status,phase FROM buyer_research_jobs WHERE id=?').get(id);
  if(!['queued','running'].includes(last.status))break;
 }
 const own=q("SELECT status,attempts FROM buyer_research_tasks WHERE job_id=? AND kind='read' AND request_value=?").get(id,team);
 const retainedThirdParty=Number(q("SELECT count(*) AS n FROM buyer_research_tasks WHERE job_id=? AND kind='read' AND status='running' AND request_value NOT LIKE ?").get(id,'https://'+candidate.domain+'%').n);
 return {last,own,ownCalls:calls.get(team)||0,retainedThirdParty,budgets};
}

test('a read of the company\'s own page that a slice cut off is sent once more and completes',async t=>{
 const run=await fullResearch(t,{ownHangs:1});
 // Live, 22 Dec 2026: Osterholt's pages answer in 12-15 s; both reads were cut at the same 9 s Firecrawl budget.
 // The second read is the slow-site read: Firecrawl may wait up to 30 s within what is left of the slice.
 assert.deepEqual(run.budgets.map(b=>b?.slowRetry),[false,true]);
 assert.equal(run.budgets[1].slowSite,true);
 assert.equal(run.ownCalls,2,'sent again exactly once');
 assert.deepEqual({...run.own},{status:'complete',attempts:2});
 assert.equal(run.last.phase,'done',JSON.stringify(run.last));
});

test('a second cut-off of the own page is retained, and the job still finishes',async t=>{
 const run=await fullResearch(t,{ownHangs:9});
 assert.equal(run.ownCalls,2,'never a third dispatch');
 assert.equal(run.own.status,'running');
 assert.equal(run.last.phase,'done',JSON.stringify(run.last));
});

test('a third-party page read that a slice cut off stays retained',async t=>{
 const run=await fullResearch(t,{ownHangs:0,thirdPartyHangs:2});
 assert.equal(run.ownCalls,1);assert.equal(run.own.status,'complete');
 assert.equal(run.retainedThirdParty,2,'third-party dispatches are kept for review, not sent again');
 assert.equal(run.last.phase,'done',JSON.stringify(run.last));
});
