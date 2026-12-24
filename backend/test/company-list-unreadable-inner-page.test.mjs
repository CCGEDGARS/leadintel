import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {readCompanyList,runCompanyListJobs} from '../src/company-lists.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Denmark runs 3 to 5 (23 Dec 2026): the only search hit for one company was a page deep in its site that could not be
// read, and the company was dropped without its home page being tried. Names here are invented.
const noop=async()=>{};
for(const scout of [false,true])test('an inner page that cannot be read queues the same site\'s home page once'+(scout?' (Scout)':''),async t=>{
 const f=await buyerJobsFixture(t),base=profileServices(),reads=[];
 f.payload.main={...f.payload.main,...profileMain()};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{COMPANY_LIST_LANES:1},scout?{SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId}:{});
 let planned=0;
 f.env.COMPANY_LIST_TEST_SERVICES={...base,registry:async({company})=>({status:'found',id:company,industry:{code:'280000'}}),
  generate:p=>p.stage==='plan'?{queries:planned++?[]:['equipment makers Sweden']}:base.generate(p),
  search:async q=>q==='equipment makers Sweden'?[{url:'https://factory1.example/halls/storage'},{url:'https://factory2.example/'},{url:'https://factory3.example/'}]:[],
  read:async u=>{reads.push(u);return /\/halls\//.test(u)?{markdown:'',url:u}:base.read(u);}
 };
 const send=(params={},body,waits=[])=>app.fetch(new Request(f.env.APP_ORIGIN+'/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),f.env,{waitUntil:p=>waits.push(p)});
 const {options}=await (await send({options:'1'})).json(),waits=[];
 const reply=await send({},{action:'start',name:'Unreadable inner page',count:3,budget:120,minimumScore:80,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:options.contextFingerprint},waits);
 assert.ok(reply.ok,JSON.stringify(await reply.clone().json()));
 const {list:{id}}=await reply.json();
 await Promise.all(waits);
 let list;
 for(let i=0;i<35;i++){
  const jobs=[];
  await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>jobs.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});
  await Promise.all(jobs);
  list=await readCompanyList(f.env,workspaceId,id);
  if(['complete','incomplete'].includes(list.status))break;
 }
 const state=JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);
 assert.ok(state.results.some(r=>r.domain==='factory1.example'),'the company is kept from its home page: '+JSON.stringify([state.results.map(r=>r.domain),reads,state.reviews.slice(-4)]));
 assert.equal(reads.filter(u=>/factory1\.example\/halls/.test(u)).length,1,'the failed page is read once');
 const note=state.reviews.find(r=>r.check==='unreadable_page_home_next');
 assert.equal(note?.status,'resolved');
 assert.equal(note?.cause,'empty_page','the record says why the page was not read');
});

test('an unreadable page keeps the cause the readers reported: refused, too slow, gone',async t=>{
 const scout=true;
 const f=await buyerJobsFixture(t),base=profileServices(),reads=[];
 f.payload.main={...f.payload.main,...profileMain()};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{COMPANY_LIST_LANES:1},scout?{SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId}:{});
 let planned=0;
 f.env.COMPANY_LIST_TEST_SERVICES={...base,registry:async({company})=>({status:'found',id:company,industry:{code:'280000'}}),
  generate:p=>p.stage==='plan'?{queries:planned++?[]:['equipment makers Sweden']}:base.generate(p),
  search:async q=>q==='equipment makers Sweden'?[{url:'https://factory1.example/'},{url:'https://factory2.example/'},{url:'https://factory3.example/'}]:[],
  read:async u=>{reads.push(u);
   const fail=(code,trace)=>{throw Object.assign(Error('unread'),{code,researchTrace:[{provider:'direct',operation:'extract',status:'failed',results:0,...trace}]});};
   if(/factory1\./.test(u))fail('SCOUT_SOURCE_REFUSED',{failureKind:'http',httpStatus:403});
   if(/factory2\./.test(u))fail('SCOUT_NO_PAGE',{failureKind:'timeout',reason:'Extraction deadline exceeded'});
   if(/factory3\./.test(u))fail('SCOUT_NO_PAGE',{failureKind:'http',httpStatus:530});
   return base.read(u);}
 };
 const send=(params={},body,waits=[])=>app.fetch(new Request(f.env.APP_ORIGIN+'/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),f.env,{waitUntil:p=>waits.push(p)});
 const {options}=await (await send({options:'1'})).json(),waits=[];
 const reply=await send({},{action:'start',name:'Unreadable inner page',count:3,budget:120,minimumScore:80,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:options.contextFingerprint},waits);
 assert.ok(reply.ok,JSON.stringify(await reply.clone().json()));
 const {list:{id}}=await reply.json();
 await Promise.all(waits);
 let list;
 for(let i=0;i<35;i++){
  const jobs=[];
  await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>jobs.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});
  await Promise.all(jobs);
  list=await readCompanyList(f.env,workspaceId,id);
  if(['complete','incomplete'].includes(list.status))break;
 }
 const state=JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);
 const cause=host=>state.reviews.find(r=>r.check==='unreadable_page'&&r.url.includes(host))?.cause;
 assert.deepEqual([cause('factory1.'),cause('factory2.'),cause('factory3.')],['refused','too_slow','site_down'],JSON.stringify(state.reviews.map(r=>[r.url,r.check,r.cause])));
 assert.equal(reads.filter(u=>/factory1\./.test(u)).length,1,'a site that refused the reader is asked once and by no other reader');
});
