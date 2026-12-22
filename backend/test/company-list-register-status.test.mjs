import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Denmark trial 2 (ea978e76, 22 Dec 2026) kept CPH Steel A/S at 82 although it went bankrupt on 5 Aug 2026: a list
// without size or industry targets never asked the CVR register. A Danish company is now checked for an active
// register entry before its evidence review, and only a number- or domain-matched closed entry removes it.
const dk=text=>String(text).replace(/Stockholm/g,'Aarhus').replace(/Sweden/g,'Denmark');
function danish(registry){
 const base=profileServices({count:3});
 return {...base,registry,
  read:async url=>{const page=await base.read(url);return {...page,markdown:dk(page.markdown)};},
  generate:async p=>{const out=await base.generate(p);return JSON.parse(dk(JSON.stringify(out)));}};
}
async function run(t,registry){
 const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 f.env.COMPANY_LIST_TEST_SERVICES=danish(registry);
 const req=(body,params={})=>app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{});
 const fingerprint=(await (await req(null,{options:'1'})).json()).options.contextFingerprint;
 const r=await req({action:'start',name:'Register status',count:3,budget:300,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Denmark'],contextFingerprint:fingerprint});
 assert.equal(r.status,200,await r.clone().text());
 const {list:{id}}=await r.json();let list;
 for(let i=0;i<30;i++){await runCompanyListJobs(f.env,{jobId:id});list=await readCompanyList(f.env,workspaceId,id);if(!['queued','running'].includes(list.status))break;}
 return {list,state:JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json)};
}
const entry=(company,active,matchBasis)=>({status:'found',registry:'DK-CVR',id:'31767024',name:company+' A/S',city:'Aarhus',active,statusLabel:active?'NORMAL':'UNDER KONKURS',matchBasis});

test('a Danish company whose own CVR entry is bankrupt is not kept',async t=>{
 const {list,state}=await run(t,async({company})=>entry(company,company!=='Factory0','number'));
 assert.deepEqual(list.results.map(r=>r.company).sort(),['Factory1','Factory2']);
 const review=state.reviews.find(r=>r.check==='register_inactive');
 assert.match(review?.reason||'',/Factory0 A\/S \(DK-CVR 31767024\) as UNDER KONKURS/);
});
test('a name-only or unreachable register answer never removes a company',async t=>{
 const {list}=await run(t,async({company})=>company==='Factory0'?entry(company,false,'name'):company==='Factory1'?{status:'unavailable'}:entry(company,true,'number'));
 assert.deepEqual(list.results.map(r=>r.company).sort(),['Factory0','Factory1','Factory2']);
});
