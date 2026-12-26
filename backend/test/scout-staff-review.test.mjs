import test from 'node:test';
import assert from 'node:assert/strict';

import {suggestStaffProfiles} from '../src/scout-staff-review.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {startBuyerJob,readBuyerJob} from '../src/buyer-research-store.js';
import {runBuyerResearchJobs} from '../src/buyer-research-runner.js';
import {readBuyerCheckpoint} from '../src/buyer-checkpoint.js';
const D=globalThis.LeadIntelDiscovery;
const company='Fixture North A/S',domain='fixture.example',website='https://'+domain+'/';
const candidate={company,domain,website,buyerRoles:['CEO','COO'],market:'Denmark'};
const staff={url:website+'team',sourceRead:true,extractedAt:new Date().toISOString(),
 markdown:'# Fixture North A/S\n#### Leadership\nEmma Linden\nCEO\nMobile +45 2000 0001\nell@fixture.example\n\nErik Andersen\nCOO\nMobile +45 2000 0002\nen@fixture.example'};
const team=D.discoverCompanyContacts([staff],candidate,[]);
const profile=(name,id)=>({title:name+' - '+company+' | LinkedIn',url:'https://dk.linkedin.com/in/'+id,evidenceKind:'search_excerpt',
 markdown:'# '+name+'\n\n### \n\nDanmark\n\n'+company+'\n\n## Aktivitet'});
const ceo=profile('Emma Linden','emma-linden-222'),coo=profile('Erik Andersen','erik-andersen-333');
test('staff suggestions never replace a link or accept ambiguous, stale or conflicting evidence',()=>{
 for(const patch of [{url:ceo.url+'2'},{title:'Emma Linden - Elsewhere'},{markdown:'Former CEO'}]){
  const c={...candidate,people:structuredClone(team)};
  suggestStaffProfiles(c,[staff,ceo,{...ceo,...patch}],Date.now());
  assert.deepEqual(c.people,team);
 }
 for(const change of [{sourceRead:false},{archived:true},{extractedAt:'2000-01-01'},{markdown:staff.markdown+'\nEmma Linden'}]){
  const c={...candidate,people:structuredClone(team)};
  suggestStaffProfiles(c,[{...staff,...change},ceo],Date.now());
  assert.deepEqual(c.people,team);
 }
 const c={...candidate,people:structuredClone(team)};
 c.people[0].publicLinkedinUrl='https://dk.linkedin.com/in/kept';
 suggestStaffProfiles(c,[staff,ceo],Date.now());
 assert.equal(c.people[0].publicLinkedinUrl,'https://dk.linkedin.com/in/kept');
});
test('reopen preserves two unverified suggestions and their original contacts',async t=>{
 const f=await buyerJobsFixture(t);
 let calls=0;
 const deny=async()=>{calls++;throw Error('offline');};
 t.mock.method(globalThis,'fetch',deny);
 const job=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,candidate:{...candidate,people:[]},peopleFirst:true,fullResearch:true,decisionMakers:true,withoutFirecrawl:true});
 const db=f.DB.raw;
 db.prepare("UPDATE buyer_research_jobs SET phase='done',result_json=? WHERE id=?").run(JSON.stringify({...candidate,people:team}),job.id);
 const put=db.prepare("INSERT INTO buyer_research_tasks(job_id,task_key,phase,kind,request_value,status,result_json) VALUES(?,?,'official',?,?,'complete',?)");
 put.run(job.id,'staff','read',staff.url,JSON.stringify({...staff,metadata:{sourceURL:staff.url,statusCode:200}}));
 put.run(job.id,'profiles','search','fixture',JSON.stringify({rows:[ceo,coo]}));
 await runBuyerResearchJobs(f.env,{jobId:job.id,maxJobs:1,windowMs:60000,services:{read:deny,search:deny,review:deny,apollo:deny}});
 for(let i=0;i<2;i++){
  const saved=await readBuyerJob(f.env,workspaceId,{id:job.id});
  const c=readBuyerCheckpoint(saved.result_json);
  for(const old of team){
   const p=c.people.find(item=>item.name===old.name);
   assert.equal(p.publicPhone,old.publicPhone);
   assert.equal(p.publicEmail,old.publicEmail);
   assert.ok(D.confirmedBuyerContactData(c,p).phone);
   assert.equal(p.publicLinkedinUrl,p.title==='CEO'?ceo.url:coo.url);
   assert.equal(D.linkedInVerification(p,c).status,'review_required');
   assert.ok(!p.linkedinIdentityEvidence);
  }
 }
 assert.equal(calls,0);
});
