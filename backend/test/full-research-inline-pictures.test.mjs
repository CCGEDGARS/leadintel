import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {runBuyerResearchJobs} from '../src/buyer-research-runner.js';
import {putCustomerState} from '../src/customer-state.js';

// Live, 1 Dec 2026 (job 6f327378): a company's contact page is 94,000 characters, 59,000 of them inline "data:" pictures
// (menu icons, a map), with the staff section at character 83,000. The run keeps the first 60,000 characters of a page, so
// the saved page ended before the first of 28 staff cards and the run saved two people from other pages.
// Inline pictures are emptied before the page is cut. The job enters through the HTTP start and the scheduler.
const NAMES=['Robert Lund','Alice Peters','Erik Holm'];
test('inline pictures do not push the staff section out of the page a run saves',async t=>{
 const f=await buyerJobsFixture(t),team='https://'+f.candidate.domain+'/contact/';
 const candidate={...f.candidate,people:[]};
 f.payload.discovery.selectedProspects=[candidate];
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 const icon='[![](data:image/svg+xml,'+'%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%20150%2054%27%3E%3C/svg%3E'.repeat(12)+')](https://'+f.candidate.domain+'/)';
 const staff='## Management\n\n'+NAMES.map((name,i)=>'#### '+name+'\n\nHead of Procurement\n\n['+name.split(' ').map(w=>w[0].toLowerCase()).join('')+'@'+f.candidate.domain+'](mailto:'+name.split(' ').map(w=>w[0].toLowerCase()).join('')+'@'+f.candidate.domain+')\n\n[+45 4244 044'+i+'](tel:4244044'+i+')').join('\n\n');
 const long='# Contact\n\n'+candidate.company+' designs and manufactures industrial products.\n\n'+Array.from({length:70},()=>icon).join('\n\n')+'\n\n'+staff;
 assert.ok(long.indexOf('## Management')>60000,'fixture: the staff section starts behind the cut');
 const services={
  read:async url=>({url,title:candidate.company,markdown:url===team?long:'# '+candidate.company+'\n'+candidate.company+' designs and manufactures industrial products.\n[Contact]('+team+')',links:[],metadata:{title:candidate.company,sourceURL:url,statusCode:200}}),
  search:async()=>[],peopleSearch:async()=>[],apollo:async()=>({people:[]}),registry:async()=>({status:'unavailable'}),plan:async()=>({queries:[],findMorePeople:false,provider:'fixture'}),
  review:async()=>({supervisor:{status:'complete'},provider:'fixture'}),independent:async()=>({status:'not_configured'}),independentMinimumMs:0
 };
 const start=await app.fetch(new Request(f.env.APP_ORIGIN+'/api/buyers/research?workspace_id='+workspaceId,{method:'POST',headers:{Origin:f.env.APP_ORIGIN,Cookie:'leadintel_session='+f.users.owner.token,'Content-Type':'application/json'},body:JSON.stringify({action:'start',candidate,peopleFirst:true,fullResearch:true})}),f.env,{});
 assert.equal(start.status,200,await start.clone().text());
 const id=(await start.json()).job.id,q=sql=>f.DB.raw.prepare(sql);
 for(let i=0;i<45;i++){
  q('UPDATE buyer_research_jobs SET next_at=0 WHERE id=?').run(id);
  const waits=[];
  await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>waits.push(p)},{runWebsiteContactJobs:async()=>[],runBuyerResearchJobs:env=>runBuyerResearchJobs(env,{jobId:id,services,windowMs:900})});
  await Promise.all(waits);
  if(!['queued','running'].includes(q('SELECT status FROM buyer_research_jobs WHERE id=?').get(id).status))break;
 }
 const saved=q("SELECT result_json FROM buyer_research_tasks WHERE job_id=? AND kind='read' AND request_value=?").get(id,team);
 assert.ok(saved,'the contact page was read');
 const markdown=JSON.parse(saved.result_json).markdown;
 for(const name of NAMES)assert.ok(markdown.includes('#### '+name),name+' is in the saved page');
 const job=JSON.parse(q('SELECT result_json FROM buyer_research_jobs WHERE id=?').get(id).result_json||'{}');
 assert.deepEqual((job.people||[]).map(person=>person.name).filter(name=>NAMES.includes(name)).sort(),NAMES.slice().sort(),'and its people are saved by the run');
});
