import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {handleWebsiteContactRoute} from '../src/website-contact-routes.js';

// Owner, 16 Dec 2026: Danish register facts are mandatory in the Step 2 website scan, not only in Step 4.
const call=(f,body,user=f.users.owner)=>handleWebsiteContactRoute(new Request('https://app.fixture.test/api/websites/contacts?workspace_id='+workspaceId,{method:'POST',headers:{Cookie:'leadintel_session='+user.token,'Content-Type':'application/json'},body:JSON.stringify(body)}),f.env,{},{});
test('register-facts returns CVR facts for a Danish company, read from the register, with its source',async t=>{
 const f=await buyerJobsFixture(t),original=globalThis.fetch,urls=[];
 globalThis.fetch=async url=>{urls.push(String(url));return Response.json([{vat:26119715,name:'NORDISK STAAL A/S',city:'Frederiksværk',status:'NORMAL',enddate:null,bankrupt:false,employees:52,industrycode:251100,industrydesc:'Fremstilling af metalkonstruktioner',startdate:'2003-04-01',protected:false,website:'nordisk-staal.dk'}]);};
 t.after(()=>{globalThis.fetch=original;});
 const response=await call(f,{action:'register-facts',market:'Denmark',company:'Nordisk Staal',website:'https://nordisk-staal.dk/en/',pages:[{url:'https://nordisk-staal.dk/en/',text:'Nordisk Staal makes steel structures.'}]});
 assert.equal(response.status,200,await response.clone().text());
 const {facts}=await response.json();
 assert.equal(facts.status,'found');assert.equal(facts.id,'26119715');assert.deepEqual(facts.employees,{count:52});assert.equal(facts.founded,'2003-04-01');
 assert.equal(urls.length,1);assert.match(urls[0],/^https:\/\/apicvr\.dk\/api\/v1\/search\/company\/Nordisk%20Staal$/);
});
test('register-facts reports an unreachable register as unavailable, never as not found',async t=>{
 const f=await buyerJobsFixture(t),original=globalThis.fetch;
 globalThis.fetch=async()=>{throw new Error('network down');};
 t.after(()=>{globalThis.fetch=original;});
 const {facts}=await (await call(f,{action:'register-facts',market:'Denmark',company:'Nordisk Staal',website:'https://nordisk-staal.dk/'})).json();
 assert.equal(facts.status,'unavailable');
});
test('register-facts needs workspace access',async t=>{
 const f=await buyerJobsFixture(t);
 const response=await handleWebsiteContactRoute(new Request('https://app.fixture.test/api/websites/contacts?workspace_id='+workspaceId,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'register-facts',market:'Denmark',company:'X'})}),f.env,{},{});
 assert.ok(response.status>=400&&response.status<500);
});
test('register-facts on a generic domain accepts only an entry tied to the company, never a namesake (Codex P2)',async t=>{
 const f=await buyerJobsFixture(t),original=globalThis.fetch;
 let record={vat:11223344,name:'ACME STEEL A/S',status:'NORMAL',enddate:null,bankrupt:false,employees:40,startdate:'2001-01-01',protected:false,website:'acmesteel.dk'};
 globalThis.fetch=async url=>/\/search\/company\//.test(String(url))?Response.json([record]):Response.json(record);
 t.after(()=>{globalThis.fetch=original;});
 const ask=extra=>call(f,{action:'register-facts',market:'Denmark',company:'Acme Steel',website:'https://acme-steel.com/',requireIdentity:true,...extra}).then(r=>r.json());
 // The only Danish "Acme Steel" registers another website: a namesake, so no facts for the scanned company.
 let {facts}=await ask();
 assert.equal(facts.status,'not_found');assert.equal(facts.employees,undefined);
 // Without requireIdentity (a .dk site) the same unique legal name is accepted, as before.
 ({facts}=await ask({requireIdentity:false}));
 assert.equal(facts.status,'found');
 // The register's own website on the scanned domain ties it to the company.
 record={...record,website:'acme-steel.com'};
 ({facts}=await ask());
 assert.equal(facts.status,'found');assert.deepEqual(facts.employees,{count:40});
 // So does the CVR number printed on the company's own page.
 record={...record,website:''};
 ({facts}=await ask({pages:[{url:'https://acme-steel.com/kontakt',text:'Acme Steel A/S · CVR 11223344 · Odense'}]}));
 assert.equal(facts.status,'found');assert.equal(facts.id,'11223344');
});
