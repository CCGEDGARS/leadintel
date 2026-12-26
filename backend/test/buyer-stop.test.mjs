import test from 'node:test';
import assert from 'node:assert/strict';
import {websiteStaffCards} from '../src/website-contact-staff.js';

const now=Date.now(), stamp=new Date(now).toISOString();
const company='Fjordfixture ApS', domain='fjordfixture.example';
const url='https://fjordfixture.example/kontakt/';
const firm={company,domain,market:'Denmark'};
const [person]=websiteStaffCards({scoutFirstParty:true,url,sourceRead:true,extractedAt:stamp,
 markdown:'# Kontakt\n### Indkøbschef\n#### Liva Fiktlund\nE-mail: [Skriv til Liva](mailto:liva.fiktlund@fjordfixture.example)\nTelefon: [40 16 32 41](tel:40163241)\n'},firm);
const buyer={...person,id:'buyer-a',identityEvidenceDate:stamp};
const second={id:'buyer-b',name:'Elva Prøvholm',title:'Produktionschef',organization:company,publicNameUrl:url,identityEvidenceDate:stamp};
const purchase={role:'procurement',contacts:['email','phone']};
const production={role:'operations',contacts:[]};
const decide=async (people=[buyer],objectives=[purchase],patch={})=>{
 const {buyerStop}=await import('../src/buyer-stop.js');
 return buyerStop({workspaceId:'fixture-w',jobId:'fixture-j',policyVersion:'free-v1',evidenceVersion:'saved-v1',
   candidate:{...firm,people},objectives,now,...patch});
};

test('a real parsed official card satisfies email and phone with no more research',async()=>{
 const result=await decide();
 assert.equal(result.decision,'stop');
 assert.equal(result.reason,'objectives_met');
 assert.equal(result.next,null);
 assert.equal(result.complete,true);
 assert.deepEqual(result.objectives[0].satisfiedBy,['buyer-a']);
 assert.doesNotMatch(JSON.stringify(result),/Liva|40163241|@fjordfixture/);
});

test('three people in the wrong function never satisfy a required responsibility',async()=>{
 const people=[buyer,{...buyer,id:'other',name:'Nela Prøvholm',publicName:'Nela Prøvholm'},
  {...buyer,id:'third',name:'Asta Testlund',publicName:'Asta Testlund'}];
 const result=await decide(people,[purchase,production]);
 assert.equal(result.decision,'continue');
 assert.equal(result.next.kind,'find_role');
 assert.equal(result.next.role,'operations');
 assert.equal(result.next.personId,undefined);
 assert.equal((await decide([buyer,second],[purchase,production])).complete,true);
});

test('only the missing channel remains and a raw unverified value cannot satisfy it',async()=>{
 const objective={...purchase,contacts:['email','phone','linkedin']};
 const r=await decide([{...buyer,publicLinkedinUrl:'https://www.linkedin.com/in/invented-fixture-zz'}],[objective]);
 assert.equal(r.next.kind,'check_contact');
 assert.equal(r.next.personId,buyer.id);
 assert.equal(r.next.channel,'linkedin');
 assert.deepEqual(r.objectives[0].missing,[{personId:buyer.id,channels:['linkedin']}]);
});

test('pending, former, foreign, stale, future and conflicting identities do not qualify',async()=>{
 for(const patch of [{identityStatus:'pending'},{title:'Former Procurement Manager'},{organization:'Otherfixture GmbH'},
   {publicNameUrl:'https://otherfixture.example/team'},{identityEvidenceDate:'2001-02-01'},
   {identityEvidenceDate:'2099-01-01'},{identityEvidenceDate:''},{opportunityScope:{status:'review_required'}}]){
   const r=await decide([{...buyer,...patch}],[{role:'procurement'}]);
   assert.equal(r.next.kind,'find_role',JSON.stringify(patch));
 }
 const candidate={...firm,people:[buyer],publicResearch:{conflicts:[{person_id:buyer.id}]}};
 assert.equal((await decide(undefined,[purchase],{candidate})).complete,false);
});

test('no duplicate dispatch while running or after an exhausted or refused check',async()=>{
 const first=await decide([]), key=first.next.key;
 for(const [status,reason] of [['running','in_flight'],['complete','sources_exhausted'],['refused','publisher_refused']]){
   const r=await decide([],undefined,{history:[{key,status}]});
   assert.equal(r.reason,reason);
   assert.equal(r.complete,false);
   assert.equal(r.next,null);
 }
 assert.equal((await decide([],undefined,{history:[{key,status:'retryable'}]})).next.attempt,2);
 assert.equal((await decide([],undefined,{history:[{key,status:'retryable'},{key,status:'retryable'}]})).reason,'retry_limit');
});

test('one exhausted responsibility does not prevent independent work and a resume skips satisfied checks',async()=>{
 const {next}=await decide([],[production,purchase]);
 const history=[{key:next.key,status:'complete'}];
 const r=await decide([],[production,purchase],{history});
 assert.equal(r.next.role,'procurement');
 assert.equal((await decide([buyer],[production,purchase],{history})).reason,'sources_exhausted');
 assert.equal((await decide([second,buyer],[production,purchase],{history})).complete,true);
});

test('workspace, company, job, evidence, policy and person changes invalidate prior completion',async()=>{
 const objective={role:'operations',contacts:['email']};
 const {next}=await decide([second],[objective]);
 const history=[{key:next.key,status:'complete'}];
 for(const patch of [{workspaceId:'other'},{jobId:'other'},{policyVersion:'other'},{evidenceVersion:'other'},
  {candidate:{...firm,people:[{...second,name:'Lina Testholm'}]}},{candidate:{...firm,company:'Newfixture ApS',people:[]}}]){
  const r=await decide([second],[objective],{history,...patch});
  assert.equal(r.decision,'continue');
  assert.notEqual(r.next.key,next.key);
 }
 assert.match(next.key,/^[a-f0-9]{64}$/);
});

test('hard stops, unknown allowances and cancellation never authorize another operation',async()=>{
 for(const [patch,reason] of [[{canceled:true},'canceled'],[{deadlineAt:now},'time_limit'],[{remaining:0},'budget_limit'],
   [{remaining:null},'budget_unknown'],[{providerAvailable:false},'provider_unavailable'],[{publisherRefused:true},'publisher_refused']]){
  const r=await decide([],undefined,patch);
  assert.equal(r.reason,reason);
  assert.equal(r.next,null);
  assert.equal(r.complete,false);
 }
 assert.equal((await decide(undefined,undefined,{remaining:0})).reason,'objectives_met');
});

test('coverage counts distinct people, preserves the better contact and respects selected buyer scope',async()=>{
 const another={...second,title:'Indkøbschef'};
 assert.equal((await decide([another,buyer])).complete,true);
 assert.equal((await decide([buyer,{...buyer,id:'copy'}],[{role:'procurement',minimum:2}])).complete,false);
 const r=await decide([buyer,another],[{...purchase,personId:another.id}]);
 assert.equal(r.next.personId,another.id);
 assert.equal(r.next.channel,'email');
 assert.equal((await decide([buyer],[{...purchase,personId:'absent'}])).reason,'selected_identity_missing');
});

test('empty scope, malformed receipts and cross-workspace contact options fail closed',async()=>{
 await assert.rejects(decide([],[]),/objective/i);
 await assert.rejects(decide([],[{role:'operations',contacts:['send']}]),/channel/i);
 await assert.rejects(decide([],undefined,{history:[{key:'invalid',status:'done'}]}),/receipt/i);
 await assert.rejects(decide([],undefined,{contactOptions:{workspaceId:'other'}}),/workspace/i);
});

test('after reload an exhausted contact can fall back to another eligible person only in open scope',async()=>{
 const people=[second,{...second,id:'buyer-c',name:'Inga Prøvlund'}];
 const objective={role:'operations',contacts:['email']};
 const first=await decide(people,[objective]);
 const history=JSON.parse(JSON.stringify([{key:first.next.key,status:'complete'}]));
 const resumed=await decide(people,[objective],{history});
 assert.equal(resumed.next.personId,'buyer-c');
 assert.equal(resumed.next.channel,'email');
 const selected=await decide(people,[{...objective,personId:second.id}],{history});
 assert.equal(selected.reason,'sources_exhausted');
 assert.equal(selected.next,null);
});

test('reject disputed profiles, foreign workspace rosters and duplicate identities by ID',async()=>{
 assert.equal((await decide([{...buyer,linkedinProfileReview:{status:'review_required'}}],[{role:'procurement'}])).complete,false);
 await assert.rejects(decide([],undefined,{candidate:{...firm,workspaceId:'other',people:[buyer]}}),/workspace/i);
 await assert.rejects(decide([buyer,buyer]),/duplicate/i);
});
