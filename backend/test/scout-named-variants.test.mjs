import test from 'node:test';
import assert from 'node:assert/strict';
import {peopleQueries} from '../src/linkedin-people-search.js';
import {attachNamedVariants} from '../src/scout-named-variants.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {startBuyerJob,readBuyerJob} from '../src/buyer-research-store.js';
import {runBuyerResearchJobs} from '../src/buyer-research-runner.js';
import {readBuyerCheckpoint} from '../src/buyer-checkpoint.js';
const D=globalThis.LeadIntelDiscovery;
const company='Fixture North A/S',domain='fixture.example',website='https://'+domain+'/';
const candidate={company,domain,website,buyerRoles:['CEO','COO'],market:'Denmark'};
const staff={url:website+'team',sourceRead:true,extractedAt:new Date().toISOString(),
 markdown:'# Fixture North A/S\n#### Leadership\nEmma Møller Linden\nCEO\nMobile +45 2000 0001\nell@fixture.example\n\nErik N. Andersen\nCOO\nMobile +45 2000 0002\nen@fixture.example'};
const team=D.discoverCompanyContacts([staff],candidate,[]);
const profile=(name,id)=>({title:name+' - '+company+' | LinkedIn',url:'https://dk.linkedin.com/in/'+id,evidenceKind:'search_excerpt',
 markdown:'# '+name+'\n\n### \n\nDanmark\n\n'+company+'\n\n## Aktivitet'});
const ceo=profile('Emma Moller Linden','fixture-emma'),coo=profile('Erik Niels Andersen','fixture-erik');
test('one people request keeps the original query and adds only literal variants',()=>{
 const query=name=>peopleQueries({name,company,titles:[]});
 assert.deepEqual(query('Emma Møller Linden'),['Emma Møller Linden Fixture North','Emma Moller Linden Fixture North']);
 assert.deepEqual(query('Erik N. Andersen'),['Erik N. Andersen Fixture North','Erik Andersen Fixture North']);
 assert.equal(query('Erik Niels Andersen').length,1);
});
test('wrong employer, ambiguous profiles, activity mentions and initials cannot prove identity',()=>{
 assert.equal(team.length,2);
 for(const rows of [[ceo,{...ceo,url:ceo.url+'-2'}],[{...ceo,title:ceo.title.replace('North','North Rail')}],
  [{...ceo,markdown:ceo.markdown.replace(company,'## Activity\n'+company)}],
  [{...ceo,markdown:ceo.markdown+'\n## Experience\n- **CEO**\n**Other A/S**\n2020 - Present'}],
  [profile('Erik Ole Andersen','other')],[{...ceo,url:ceo.url+'/posts'}]]){
  const c={...candidate,people:structuredClone(team)};
  attachNamedVariants(c,[staff,...rows],Date.now());
  assert.deepEqual(c.people,team);
 }
});
test('reopen preserves spelling, phones, verified profile and unconfirmed suggestion separately',async t=>{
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
   assert.equal(D.linkedInVerification(p,c).status,p.title==='CEO'?'automatic':'review_required');
   if(p.title==='COO')assert.ok(!p.linkedinIdentityEvidence);
  }
 }
 assert.equal(calls,0);
});
