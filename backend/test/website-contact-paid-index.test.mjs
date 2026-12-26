import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {upsertCrmCompany} from '../src/crm.js';
import {startWebsiteContacts,readWebsiteContacts} from '../src/website-contact-store.js';
import {runWebsiteContactJobs,PAID_INDEX_LIMIT} from '../src/website-contact-runner.js';

// Edgars, 26 Dec 2026 ("Yes, up to $0.15 a scan"): the website scan's free index (DuckDuckGo) refuses our server,
// so the managers it found stayed on "needs review". A scan the owner starts with paidSearch asks the paid search
// instead, only for a query the free index failed on (unreadable answer or an HTTP refusal) and at most 30 times a scan. The company and person are invented.
const refused=async()=>{throw Error('Public web index unavailable. Company sources were checked.');};
async function scan(t,body,{who='owner',publicIndex=refused}={}){
 const f=await buyerJobsFixture(t),real=globalThis.fetch,asked=[],user=f.users[who];
 const owner={workspaceId,userId:f.users.owner.id,role:'owner',sessionHash:f.users.owner.sessionTokenHash};
 const detail=await upsertCrmCompany(f.DB,owner,{company_name:'Finance Group',website:'https://finance.example/'}),company=detail.company||detail;
 globalThis.fetch=async input=>{const url=new URL(typeof input==='string'?input:input.url);
  if(url.hostname.endsWith('finance.example'))return new Response('<html><body><h1>Finance Group</h1><p>Finance Group provides financing services to industry.</p><h3>Anna Andersson</h3><p>Chief Executive Officer</p><p>anna.andersson@finance.example</p></body></html>',{headers:{'content-type':'text/html'}});
  return new Response('',{status:404});};
 t.after(()=>{globalThis.fetch=real;});
 try{
  const context={workspaceId,userId:user.id,role:who,sessionHash:user.sessionTokenHash};
  let row=await startWebsiteContacts(f.env,context,{companyId:company.id,action:'shortlist',managementLimit:10,withoutFirecrawl:true,...body});
  const services={apollo:async()=>({people:[]}),checkPerson:async(candidate,person)=>{person.contactResearch={checks:{}};return {complete:true};},independent:async()=>({status:'not_configured'}),publicIndex,
   paidIndex:async query=>{asked.push(query);return [{url:'https://www.linkedin.com/in/anna-andersson-finance',title:'Anna Andersson - Chief Executive Officer - Finance Group | LinkedIn',description:'Chief Executive Officer at Finance Group',evidenceKind:'search_excerpt'}];}};
  for(let i=0;i<14;i++){row=await readWebsiteContacts(f.env,workspaceId,{id:row.id});if(!['queued','running'].includes(row.status))break;await runWebsiteContactJobs(f.env,{jobId:row.id,windowMs:3000,services});}
  row=await readWebsiteContacts(f.env,workspaceId,{id:row.id});
  return {state:JSON.parse(row.state_json),asked};
 }finally{globalThis.fetch=real;}
}

test('without the switch a refused free index is never replaced by the paid search',async t=>{
 const {state,asked}=await scan(t,{});
 assert.equal(asked.length,0);assert.equal('paidSearches' in state,false);
 assert.ok(state.tasks.some(task=>task.kind==='public_index'&&task.status==='failed'),'the fixture reaches the public index');
});

test('with the owner\'s switch the paid search answers only the queries the free index failed on, and counts them',async t=>{
 const {state,asked}=await scan(t,{paidSearch:true});
 assert.ok(asked.length>0&&asked.length<=PAID_INDEX_LIMIT);
 assert.equal(state.paidSearches,asked.length);assert.equal(state.paidSearchUsdMicros,asked.length*5000);
 assert.ok(state.tasks.some(task=>task.kind==='public_index'&&task.status==='complete'));
 // An outright HTTP refusal of the free index (the real reader's error) counts as well.
 const http=await scan(t,{paidSearch:true},{publicIndex:async()=>{throw Error('Website returned 403');}});
 assert.ok(http.asked.length>0);assert.equal(http.state.paidSearches,http.asked.length);
 // A free index that answers is never paid for.
 const free=await scan(t,{paidSearch:true},{publicIndex:async()=>[]});
 assert.equal(free.asked.length,0);
});

test('a researcher, who is not the owner, cannot switch the paid search on',async t=>{
 const {state,asked}=await scan(t,{paidSearch:true},{who:'researcher'});
 assert.equal(asked.length,0);assert.equal('paidSearch' in state,false);
});
