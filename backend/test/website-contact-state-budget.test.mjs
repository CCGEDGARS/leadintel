import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {upsertCrmCompany} from '../src/crm.js';
import {startWebsiteContacts,readWebsiteContacts,fitWebsiteContactState,WEBSITE_CONTACT_STATE_BUDGET} from '../src/website-contact-store.js';
import {runWebsiteContactJobs} from '../src/website-contact-runner.js';
import app from '../src/app.js';

// D1 refuses a value over 2 MB. Measured 11 Dec 2026: the largest Ercon website-contact row was 1.59 MB, 1.29 MB of it
// stored page bodies, and the old rotation could keep 60 bodies of up to 60,000 characters (3.6 MB). Every write now
// fits a 1.5 MB budget by archiving the oldest bodies first.
const bytes=text=>new TextEncoder().encode(text).length;
const read=(i,size=60000)=>({kind:'read',value:'https://big.example/p'+i,status:'complete',attempts:1,result:{url:'https://big.example/p'+i,title:'Page '+i,markdown:'x'.repeat(size),links:['https://big.example/a']}});
const search=i=>({kind:'search',value:'q'+i,status:'complete',attempts:1,result:[{url:'https://big.example/s'+i,title:'S',snippet:'y'.repeat(4000)}]});

test('a state inside the budget is stored unchanged',()=>{
 const state={tasks:[read(1,1000)],people:[],coverage:{}};
 assert.equal(fitWebsiteContactState(state),JSON.stringify(state));assert.equal(state.tasks[0].archived,undefined);
});

test('an oversized state archives the oldest bodies first, keeps their receipts, and lands under the budget',()=>{
 const state={tasks:[...Array.from({length:40},(_,i)=>read(i)),search(1)],people:[{id:'p1',name:'Kept Person'}],coverage:{}};
 assert.ok(bytes(JSON.stringify(state))>2000000,'setup: over the D1 value limit');
 const json=fitWebsiteContactState(state);
 assert.ok(bytes(json)<=WEBSITE_CONTACT_STATE_BUDGET,String(bytes(json)));
 assert.equal(state.tasks[0].archived,true);assert.equal(state.tasks[0].result.markdown,undefined);
 assert.deepEqual({url:state.tasks[0].result.url,title:state.tasks[0].result.title},{url:'https://big.example/p0',title:'Page 0'},'the receipt stays');
 assert.deepEqual(state.tasks[0].result.links,['https://big.example/a'],'discovered links stay so unvisited pages remain planned');
 assert.equal(state.tasks[40].archived,undefined,'search results are kept while page bodies can still be archived');
 assert.equal(state.tasks[39].archived,undefined,'the newest bodies stay readable');assert.equal(state.tasks[39].result.markdown.length,60000);
 assert.equal(state.coverage.rotatedBodies,true);assert.deepEqual(JSON.parse(json).people,[{id:'p1',name:'Kept Person'}]);
});

test('archive markers are counted, so the loop never stops one task early',()=>{
 const make=()=>({tasks:[read(1,5000),read(2,5000)],people:[],coverage:{}});
 const probe=make();probe.coverage.rotatedBodies=true;probe.tasks[0].result={url:probe.tasks[0].result.url,title:'Page 1',links:['https://big.example/a'],archived:true};probe.tasks[0].archived=true;probe.tasks[0].attempts=0;
 const budget=bytes(JSON.stringify(probe))-5,state=make();
 const json=fitWebsiteContactState(state,budget);
 assert.ok(bytes(json)<=budget);assert.equal(state.tasks[1].archived,true,'the second body was archived to fit');
});

test('a state that cannot fit even without bodies fails with a named code instead of a database error',()=>{
 const state={tasks:[],people:[{id:'p',note:'z'.repeat(WEBSITE_CONTACT_STATE_BUDGET)}],coverage:{}};
 assert.throws(()=>fitWebsiteContactState(state),e=>e.code==='STATE_TOO_LARGE');
});

test('a running job whose saved state is over the limit is stored under the budget at its next save',async t=>{
 const f=await buyerJobsFixture(t),context={workspaceId,userId:f.users.owner.id,role:'owner',sessionHash:f.users.owner.sessionTokenHash};
 const detail=await upsertCrmCompany(f.DB,context,{company_name:'Big Pages Group',website:'https://big.example/'});
 const job=await startWebsiteContacts(f.env,context,{companyId:detail.company.id}),state=JSON.parse(job.state_json);
 state.tasks=[...(state.tasks||[]),...Array.from({length:40},(_,i)=>read(i))];
 f.DB.raw.prepare('UPDATE website_contact_jobs SET state_json=? WHERE id=?').run(JSON.stringify(state),job.id);
 const services={read:async url=>({url,markdown:'# Big Pages Group\nBig Pages Group builds steel structures.'}),search:async()=>[],checkPerson:async()=>({})};
 const waits=[],noop=async()=>({});
 await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>waits.push(p)},{runWebsiteContactJobs:(env,o)=>runWebsiteContactJobs(env,{...o,jobId:job.id,windowMs:5000,services}),runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop,runCompanyListJobs:noop});
 await Promise.all(waits);
 const row=await readWebsiteContacts(f.env,workspaceId,{id:job.id});
 assert.ok(bytes(row.state_json)<=WEBSITE_CONTACT_STATE_BUDGET,'stored '+bytes(row.state_json)+' bytes');
 assert.ok(JSON.parse(row.state_json).tasks.some(t=>t.archived),'old bodies were archived');
});
