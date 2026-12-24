import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {readCompanyList,runCompanyListJobs} from '../src/company-lists.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Denmark list of 24 Dec 2026 (aecb9760): 88 of 149 paid checks were directory and top-list pages, several naming 27
// to 29 companies, and none of those companies was queued: in a Scout run the list-page step was switched off. The
// list ended "search exhausted" with 11 of 30. A list page in a Scout run hands its companies on like any other.
const LIST='https://directory9.example/largest-machinery-companies';
const scout='tillverkare produktionsutrustning specialmaskiner referenser Sverige';
const noop=async()=>{};
const page='# Largest companies\n'+[0,1,2].map(i=>`- [Factory${i}](https://factory${i}.example/)`).join('\n')+'\n- Factory3 (no link)';
const listed=[...[0,1,2].map(i=>({company:'Factory'+i,website:`https://factory${i}.example/`})),{company:'Factory3',website:''}];

test('a list page read in a Scout run hands its companies on',async t=>{
 const f=await buyerJobsFixture(t),base=profileServices({count:6}),searches=[];
 f.payload.main={...f.payload.main,...profileMain()};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{COMPANY_LIST_LANES:1,SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,registry:async({company})=>({status:'found',id:company,industry:{code:'280000'}}),
  generate:p=>{
   if(p.stage==='plan')return {queries:p.round?[]:[scout]};
   if(p.stage==='assess'&&p.pages.at(-1).url===LIST)return {company:'',website:'',listed,gaps:['This page is a list of many companies, not one prospect.'],followupUrls:[]};
   return base.generate(p);
  },
  search:async q=>{
   searches.push(q);
   if(/^largest .* Sweden list/.test(q))return [{url:LIST}];
   if(/^Factory3 /.test(q))return [{url:'https://factory3.example/',title:'Factory3'}];
   return [];
  },
  read:async u=>u===LIST?{url:u,markdown:page}:base.read(u)
 };
 const send=(params={},body,waits=[])=>app.fetch(new Request(f.env.APP_ORIGIN+'/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),f.env,{waitUntil:p=>waits.push(p)});
 const {options}=await (await send({options:'1'})).json(),waits=[];
 const reply=await send({},{action:'start',name:'Scout list page',count:4,budget:200,minimumScore:80,target:{industries:['28']},profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:options.contextFingerprint},waits);
 assert.ok(reply.ok,JSON.stringify(await reply.clone().json()));
 const {list:{id}}=await reply.json();
 await Promise.all(waits);
 let list;
 for(let i=0;i<40;i++){
  const jobs=[];
  await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>jobs.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});
  await Promise.all(jobs);
  list=await readCompanyList(f.env,workspaceId,id);
  if(['complete','incomplete'].includes(list.status))break;
 }
 const state=JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);
 assert.deepEqual(state.results.map(r=>r.company).sort(),['Factory0','Factory1','Factory2','Factory3'],JSON.stringify({searches,reviews:state.reviews.map(r=>[r.url,r.check,r.status])}));
 assert.equal(state.reviews.find(r=>r.url===LIST).check,'listed_companies');
 assert.ok(searches.some(q=>/^Factory3 /.test(q)),'a company the page only names is searched by its name');
});
