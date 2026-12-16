import test from 'node:test';
import assert from 'node:assert/strict';
import {journeyFixture,workspaceId,sessionToken,sourceText,sourceUrl} from './step5-journey-fixture.mjs';
import {startBuyerJob} from '../src/buyer-research-store.js';
import {sha256} from '../src/security.js';

test('website Find buyers, finder outage, resume and reopen never grant a contact budget',async t=>{
 const caps=[],mailboxes=[];
 const publicText=sourceText.replace('[alice@forge.example](mailto:alice@forge.example)','');
 const f=await journeyFixture({durableJobs:true,durableWebsite:true,researchServices:{
  read:async url=>({url,markdown:url===sourceUrl?publicText:'Forge Industries',sourceRead:true,links:url===sourceUrl?[]:[sourceUrl],extractedAt:new Date().toISOString()}),
  publicIndex:async()=>[],registry:async()=>({status:'not_found'}),
  mailboxVerify:async(...args)=>{mailboxes.push(args[2]);return [];},
  emailWaterfall:async(_env,_workspace,domain,names,options)=>{
   caps.push(options.maxCredits);throw Error('Controlled finder outage');
  }
 }});
 t.after(()=>f.close());
 const {payload,version}=await f.getState(),c=f.candidate,home='https://'+c.domain+'/';
 payload.main.step=2;payload.meta.discovery.visibleStep=2;
 payload.main.websiteScans={activeId:'scan',items:[{id:'scan',scopedBuyers:true,url:home,name:c.company,rows:[{id:'row',name:c.company,website:home,crmId:c.crmId,sourceUrl:home,quote:c.company,selected:true,identityStatus:'verified',identityUrl:home}]}]};
 await f.replace(payload,version);
 const user={id:'storage-owner',role:'owner',sessionTokenHash:await sha256(sessionToken)};
 const body={candidate:c,peopleFirst:true,fullResearch:true,decisionMakers:true,allowFreeFallback:true,websiteScanId:'scan',shortlistOnly:true};
 const job=await startBuyerJob(f.env,workspaceId,user,body);
 const row=()=>f.DB.raw.prepare('SELECT * FROM buyer_research_jobs WHERE id=?').get(job.id);
 for(let i=0;i<18&&['queued','running'].includes(row().status);i++)await f.runJobs(job.id);
 assert.ok(['complete','needs_review'].includes(row().status),row().status);
 const count=caps.length;
 for(const options of [{},{force:true},{resumeIncomplete:true}]){
  assert.equal((await startBuyerJob(f.env,workspaceId,user,{...body,...options})).id,job.id);
  await f.runJobs(job.id);
 }
 assert.ok(count>0,'must exercise the lookup');
 assert.equal(caps.length,count);
 assert.deepEqual([...new Set(caps)],[0]);
 assert.deepEqual(mailboxes,[]);
 assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM additional_contact_attempts').get().n,0);
});
