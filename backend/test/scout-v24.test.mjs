import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {rememberedRoutes,coverageWindow} from '../src/scout-coverage.js';
import {buyerJobsFixture,workspaceId,foreignWorkspaceId} from './buyer-research-jobs-fixture.mjs';
import {researchExternal,extractReview} from '../src/scout-external.js';
import {localQueries,localRoles} from '../src/scout-local-search.js';
import {compactBuyerCheckpoint} from '../src/buyer-checkpoint.js';
const ui=createRequire(import.meta.url)('../../customer/company-dossier-ui.js');
const D=globalThis.LeadIntelDiscovery;
const url='https://forge.example/team';
const c={crmId:'abc',company:'Forge AB',market:'Sweden',domain:'forge.example',buyerRoles:['Procurement Manager','Production Manager'],scoutCompanyListId:'list',
 people:[{name:'Eva Lind',title:'Inköpsansvarig',publicNameUrl:url}]};

test('route memory requires a recent completed read and all identity dimensions in SQLite',async t=>{
 const {DB,users}=await buyerJobsFixture(t);
 const row={workspace_id:workspaceId,id:'new',domain:c.domain};
 DB.raw.prepare(`INSERT INTO buyer_research_jobs(id,workspace_id,requested_by,session_hash,domain,context_key,input_json,result_json,status)
 VALUES('old',?,?,?,?,'x',?,?,'needs_review')`).run(workspaceId,users.owner.id,users.owner.sessionTokenHash,c.domain,JSON.stringify({candidate:c,scoutCompanyListId:'list'}),compactBuyerCheckpoint(JSON.stringify({...c,padding:'x'.repeat(50000)})));
 assert.deepEqual(await rememberedRoutes(DB,row,c),[]);
 DB.raw.prepare("INSERT INTO buyer_research_tasks(job_id,task_key,kind,request_value,status,result_json) VALUES('old','k','read',?,'complete',?)").run(url,JSON.stringify({url,sourceRead:true}));
 assert.deepEqual(await rememberedRoutes(DB,row,c),[url]);
 for(const diff of [{crmId:'new'},{company:'Other AB'},{market:'Norway'},{domain:'other.example'}])assert.deepEqual(await rememberedRoutes(DB,row,{...c,...diff}),[]);
 assert.deepEqual(await rememberedRoutes(DB,{...row,workspace_id:foreignWorkspaceId},c),[]);
 DB.raw.exec("UPDATE buyer_research_jobs SET updated_at=datetime('now','-31 days')");
 assert.deepEqual(await rememberedRoutes(DB,row,c),[]);
});
test('adaptive waves prioritize missing procurement, then stop',()=>{
 const pending=['/about','/kontakt/','/inkop'].map(path=>({url:'https://forge.example'+path,priority:0}));
 for(const count of [0,1,2,3,7])assert.equal(coverageWindow(pending,count,['procurement']),Math.max(3-count,0));
 assert.match(pending[0].url,/inkop/);
});
test('offer-specific gaps use official titles only and never assert authority',()=>{
 const data={...c,people:[...c.people,{name:'Per West',title:'Production Manager',publicNameUrl:'https://other.example/team'}]};
 const map=D.scoutCommittee(data,'workforce rental and steel');
 assert.equal(map.people.length,1);assert.equal(map.paths.length,2);
 assert.ok(map.paths.every(p=>p.missing.includes('operations')&&!p.missing.includes('procurement')));
 assert.match(ui.render(data,{profile:{priorityOffers:'steel'}}),/Purchasing authority is unconfirmed/);
 assert.match(ui.render(data,{language:'lv',profile:{priorityOffers:'steel'}}),/Metālapstrāde/);
});
test('local responsibility phrases are search terms only',()=>{
 for(const [market,term,title] of [['Sweden','inhyrd personal','Inköpsansvarig'],['Norway','innleid arbeidskraft','Innkjøpsansvarlig'],['Denmark','indlejet arbejdskraft','Indkøbsansvarlig']]){
  const target={...c,market,missingFunctions:['workforce']};
  assert.ok(localQueries(target)[1].includes(term));assert.ok(localRoles(target).includes(title));assert.ok(!localRoles(target).includes(term));
 }
});
test('reverse lookup pivots only on a dated publication and obeys the remaining allowance',async()=>{
 for(const billing of [true,false]){
  const queries=[];
  const result=await researchExternal(c,{interrupt:()=>false,index:async q=>{queries.push(q);return ['https://event.example/speakers']},
   page:async u=>extractReview(c,u,'Eva Lind | Inköpsansvarig | Forge AB | 2026-10-10'+(billing?'\nInvoice':''),Date.parse('2026-12-01'))});
  assert.equal(queries.length,2);assert.equal(queries[1].includes('Eva Lind'),!billing);assert.equal(result.items[0].status,'unconfirmed');
 }
});
import {rankScoutStaff} from '../src/scout-buyer-evidence.js';
test('expand local priority only for a scoped directory pass before taking ten',()=>{
 const people=[...Array.from({length:10},()=>({title:'Bogholder'})),{title:'Indkøbsansvarlig'}];
 const target={...c,market:'Denmark'};
 assert.equal(rankScoutStaff(people,target),people);
 assert.equal(rankScoutStaff(people,target,true)[0].title,'Indkøbsansvarlig');
});
test('one remaining search cannot trigger another lookup',async()=>{
 let calls=0;
 const review=await researchExternal({...c,searchLimit:1,readLimit:2},{index:async()=>{calls++;return ['https://expo.example/show','https://event.example/show','https://third.example/show']},page:async()=>[],interrupt:()=>false});
 assert.equal(calls,1);assert.equal(review.reads,2);
});
