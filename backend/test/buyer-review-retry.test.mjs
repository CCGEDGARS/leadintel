import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {startBuyerJob} from '../src/buyer-research-store.js';
import {runBuyerResearchJobs} from '../src/buyer-research-runner.js';

// Live, 25 Dec 2026: a worker was cut off while the final AI review ran. The search stood still until its lease ended,
// 3.5 minutes later, and then finished without a review, because an unanswered request is never sent again.
async function started(t){
 const f=await buyerJobsFixture(t),job=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,peopleFirst:true,fullResearch:true});
 const home='https://'+f.candidate.domain+'/',name=f.candidate.company,reads=[],seen={reviews:0};
 const row={url:home+'kontakt',title:'Kontakt '+name,description:'Robert Lund, Head of Procurement, '+name,markdown:'Robert Lund, Head of Procurement, '+name};
 const services={search:async()=>[row],peopleSearch:async()=>[],apollo:async()=>({people:[]}),registry:async()=>({status:'unavailable'}),independent:async()=>({rows:[]}),
  read:async url=>{reads.push(url);return {url,title:name,markdown:'# '+name+'\n'+name+' builds industrial halls. Robert Lund is Head of Procurement.',links:[home+'kontakt/',home+'projekt/hal-4/'],metadata:{title:name,sourceURL:url,statusCode:200}};},
  review:async()=>{seen.reviews++;return {supervisor:{status:'complete'},provider:'fixture'};}};
 const run=now=>runBuyerResearchJobs(f.env,{jobId:job.id,services,maxJobs:1,windowMs:50000,fullWindowMs:170000,...(now?{now}:{})});
 const get=()=>f.DB.raw.prepare('SELECT status,phase,lease_until,diagnostic_json FROM buyer_research_jobs WHERE id=?').get(job.id);
 return {f,job,home,reads,seen,services,run,get};
}
const review=async(f,id)=>f.DB.raw.prepare("SELECT status,attempts FROM buyer_research_tasks WHERE job_id=? AND phase='review'").get(id);

test('a final review whose worker was cut off is asked once more, and not a third time',async t=>{
 const s=await started(t),set=sql=>s.f.DB.raw.prepare(sql).run(s.job.id);
 set("UPDATE buyer_research_jobs SET phase='review' WHERE id=?");
 let lease=0;const answer=s.services.review;s.services.review=async()=>{lease=s.get().lease_until-Date.now();return answer();};
 await s.run();assert.equal(s.seen.reviews,1);assert.equal(s.get().phase,'done');
 // Long enough for a 45-second answer, short enough that a dead worker is noticed in two minutes.
 assert.ok(lease>60000&&lease<=121000,String(lease));
 set("UPDATE buyer_research_tasks SET status='running',attempts=1,result_json='{}' WHERE job_id=? AND phase='review'");
 set("UPDATE buyer_research_jobs SET phase='review',status='running',lease_token='dead',lease_until=1 WHERE id=?");
 await s.run();assert.equal(s.seen.reviews,2);assert.equal(s.get().phase,'done');assert.equal((await review(s.f,s.job.id)).status,'complete');
 set("UPDATE buyer_research_tasks SET status='running',attempts=2,result_json='{}' WHERE job_id=? AND phase='review'");
 set("UPDATE buyer_research_jobs SET phase='review',status='running',lease_token='dead',lease_until=1 WHERE id=?");
 await s.run();assert.equal(s.seen.reviews,2);assert.equal(s.get().status,'needs_review');assert.match(s.get().diagnostic_json,/no confirmed outcome/);
});

test('a page printed with and without its last slash is opened once in a search',async t=>{
 const s=await started(t);
 for(let i=0;i<14&&['queued','running'].includes(s.get().status);i++){s.f.DB.raw.prepare('UPDATE buyer_research_jobs SET next_at=0 WHERE id=?').run(s.job.id);await s.run();}
 const contact=s.reads.filter(url=>/kontakt\/?$/.test(url));
 assert.equal(contact.length,1,JSON.stringify(s.reads));
 assert.equal(new Set(s.reads.map(url=>url.replace(/\/+$/,''))).size,s.reads.length,JSON.stringify(s.reads));
});
