import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveDirectoryMail} from '../src/scout-directory-mail.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {startBuyerJob,readBuyerJob} from '../src/buyer-research-store.js';
import {readBuyerCheckpoint} from '../src/buyer-checkpoint.js';
import {runBuyerResearchJobs} from '../src/buyer-research-runner.js';

const D=globalThis.LeadIntelDiscovery;
const now=Date.now(),extractedAt=new Date(now).toISOString();
const company='Fixture North A/S',domain='fixture.example',website='https://'+domain+'/';
const staff={sourceRead:true,url:website+'contact/',extractedAt,markdown:'# Fixture North A/S\n#### Leadership\n\nEmma Louise Linden\nCEO\nMobile +45 2000 0001\nell@fixture.example (ob@fixture.example)\n\nLars Bertelsen\nCOO\nMobile +45 2000 0002\nlb@fixture.example'};
const doc={sourceRead:true,url:website+'brochure.pdf',extractedAt,markdown:'- Otto Bauer — CEO — ob@fixture.example — +45 2000 0003\n- Emma L. Linden — Vice-CEO — ell@fixture.example — +45 2000 0001'};
const owner={company,domain,website,market:'Denmark',buyerRoles:['CEO']};
const people=D.discoverCompanyContacts([staff],owner,[]);
const ceo=people.find(p=>p.title==='CEO');
test('only two independent assignments can resolve a paired directory address',()=>{
 assert.ok(ceo?.publicPhone);
 assert.ok(!ceo.publicEmail);
 const candidate={...owner,people,buyerDiscovery:{pool:structuredClone(people)}};
 resolveDirectoryMail(candidate,[staff,doc],now);
 for(const rows of [candidate.people,candidate.buyerDiscovery.pool]){
  const p=rows.find(p=>p.title==='CEO');
  assert.equal(p.id,ceo.id);
  assert.equal(p.publicEmail,'ell@fixture.example');
  assert.equal(p.publicEmailUrl,staff.url);
  assert.equal(p.directoryMailProof.document,doc.url);
  assert.ok(doc.markdown.includes(p.directoryMailProof.quote));
  assert.equal(D.confirmedBuyerContactData(candidate,p,{now}).email,p.publicEmail);
  assert.equal(p.publicPhone,ceo.publicPhone);
 }
});
test('refuse conflicts, partial, unrelated, stale or unread documents and preserve prior decisions',()=>{
 for(const patch of [{sourceRead:false},{scoutHold:'publisher_refused'},{url:'https://other.example/team.pdf'},
  {extractedAt:'2020-01-01'},{evidenceKind:'search_excerpt'},{markdown:doc.markdown.split('\n')[1]},
  ...[['0001','0009'],['0003','0001'],['Emma L.','Emma R.'],['Linden','Lind'],['Otto Bauer','Emma Louise Linden']].map(([a,b])=>({markdown:doc.markdown.replace(a,b)}))]){
  const c={...owner,people:[ceo]};
  resolveDirectoryMail(c,[staff,{...doc,...patch}],now);
  assert.equal(c.people[0],ceo);
 }
 for(const change of [{publicEmail:'manual@fixture.example'},{identityStatus:'pending'},{publicEmailSourceCheck:{status:'failed'}}]){
  const p={...ceo,...change},c={...owner,people:[p]};
  resolveDirectoryMail(c,[staff,doc],now);
  assert.equal(c.people[0],p);
 }
});
test('saved buyer job reopens with the directory role and both receipts, without a new provider call',async t=>{
 const f=await buyerJobsFixture(t);
 let calls=0;
 const deny=async()=>{calls++;throw Error('offline');};
 t.mock.method(globalThis,'fetch',deny);
 const job=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,candidate:{...owner,people:[]},peopleFirst:true,fullResearch:true,decisionMakers:true,withoutFirecrawl:true});
 const db=f.DB.raw;
 const result={...owner,people,buyerDiscovery:{pool:people}};
 db.prepare("UPDATE buyer_research_jobs SET phase='done',result_json=? WHERE id=?").run(JSON.stringify(result),job.id);
 for(const p of [doc,staff])db.prepare("INSERT INTO buyer_research_tasks(job_id,task_key,phase,kind,request_value,status,result_json) VALUES(?,?,'official','read',?,'complete',?)")
  .run(job.id,p.url,p.url,JSON.stringify({...p,metadata:{sourceURL:p.url,statusCode:200}}));
 await runBuyerResearchJobs(f.env,{jobId:job.id,maxJobs:1,windowMs:60000,services:{read:deny,search:deny,review:deny,apollo:deny}});
 for(let i=0;i<2;i++){
  const saved=await readBuyerJob(f.env,workspaceId,{id:job.id});
  assert.equal(saved.status,'complete');
  const person=readBuyerCheckpoint(saved.result_json).people.find(p=>p.title==='CEO');
  assert.equal(person.publicEmail,'ell@fixture.example');
  assert.equal(person.directoryMailProof.document,doc.url);
 }
 assert.equal(calls,0);
});
