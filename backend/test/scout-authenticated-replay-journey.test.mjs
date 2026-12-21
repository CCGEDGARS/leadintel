import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {journeyFixture,sessionToken,workspaceId} from './step5-journey-fixture.mjs';
import {compare} from '../../scripts/scout-shadow/app-preview.mjs';

const require=createRequire(import.meta.url);
const scanner=require('../../customer/website-scanning.js');

test('Scout preserves the signed-in workspace and the existing Companies to Buyers path in an isolated replay', {timeout:30000}, async t=>{
 const fixture=await journeyFixture({durableJobs:true});
 try {
  const request=(path,{body,cookie=true}={})=>fetch(fixture.origin+path,{method:body?'POST':'GET',
   headers:{...(cookie?{Cookie:'leadintel_session='+sessionToken}:{}),...(body?{'Content-Type':'application/json'}:{})},
   ...(body?{body:JSON.stringify(body)}:{})});
  const unauth=await request('/api/session',{cookie:false});
  assert.equal((await unauth.json()).authenticated,false);
  const session=await request('/api/session');
  assert.equal((await session.json()).authenticated,true);
  const scope='?workspace_id='+workspaceId;
  const before=await request('/api/customer/state'+scope);
  assert.equal(before.status,200);
  const snapshot=await before.json();
  assert.ok(snapshot.payload.discovery.selectedProspects.some(row=>row.domain==='forge.example'));
  const crossWorkspace=await request('/api/buyers/research?workspace_id=other-test-tenant');
  assert.equal(crossWorkspace.status,403);

  const website='https://forge.example/',quote='Forge Industries manufactures industrial pumps for factory automation.';
  const calls=fixture.calls.length;
  const compared=await compare({id:'local-scan',name:'Forge Industries',website,identityStatus:'verified',identityUrl:website,officialText:quote},scanner);
  assert.deepEqual(compared,{quotes:[quote],urls:[website]});
  assert.equal(fixture.calls.length,calls);
  const after=await (await request('/api/customer/state'+scope)).json();
  assert.equal(after.version,snapshot.version);
  assert.deepEqual(after.payload,snapshot.payload);

  const bad=await request('/api/buyers/research'+scope,{body:{action:'start',candidate:fixture.candidate,paidResearch:true}});
  assert.equal(bad.status,400);
  const start=await request('/api/buyers/research'+scope,{body:{action:'start',candidate:fixture.candidate,paidResearch:false}});
  assert.equal(start.status,200,await start.clone().text());
  const {job}=await start.json();
  assert.ok(job.id);
  for(let i=0;i<8;i++){
   await fixture.runJobs(job.id);
   if(!['queued','running'].includes(fixture.DB.raw.prepare('SELECT status FROM buyer_research_jobs WHERE id=?').get(job.id).status))break;
  }
  const done=await request('/api/buyers/research'+scope+'&job_id='+encodeURIComponent(job.id));
  assert.equal(done.status,200);
  const result=(await done.json()).job;
  assert.ok(!['queued','running'].includes(result.status),'existing Buyer pipeline must return a terminal outcome');
  assert.equal(result.candidate.domain,'forge.example');
  assert.equal(result.candidate.crmId,fixture.candidate.crmId);
  assert.ok(result.candidate.people.some(p=>p.publicEmail==='robert@forge.example'),'published fixture contact must survive');
  for(const name of ['additional_contact_attempts','gmail_messages','outreach_automation_queue'])assert.equal(fixture.DB.raw.prepare('SELECT count(*) n FROM '+name).get().n,0);
  assert.ok(fixture.externalCalls.every(call=>new URL(call.url).hostname.endsWith('.example')),'unplanned external traffic is blocked');
  t.diagnostic(JSON.stringify({scoutRequests:0,workspaceVersionUnchanged:true,buyerStatus:result.status,publicBuyerFixtureFound:true,paidContactLookups:0,deliveryAttempts:0,providerMode:'replay'}));
 }finally{await fixture.close();}
});
