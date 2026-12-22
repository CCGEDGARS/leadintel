import test from 'node:test';
import assert from 'node:assert/strict';

// Denmark list 7a96f965 (22 Dec 2026) ended at 21/30 with $2.57 of its approved money unspent: after Scout's own
// queries, a Scout list kept one planned query per round and none once its Firecrawl recovery had been considered.
// Edgars decided Scout searches first and the ordinary route steps in when Scout runs dry, so a Scout list below
// target must keep the ordinary planner's full plan.
const offer='Steel fabrication and installation. Skilled workforce rental.';
const description='First priority: Danish general contractors and steel workshops whose operations fit subcontracted fabrication or supplemental skilled workforce.';

test('a Scout list below target searches every query the ordinary planner returns',async t=>{
 const [{default:app},{buyerJobsFixture,workspaceId},{putCustomerState},{readCompanyList,runCompanyListJobs}]=await Promise.all([
  import('../src/app.js'),import('./buyer-research-jobs-fixture.mjs'),import('../src/customer-state.js'),import('../src/company-lists.js')
 ]);
 const f=await buyerJobsFixture(t);
 const base=f.payload.main,searched=[];let plans=0;
 f.payload.main={...base,targetMarkets:['Denmark'],
  answers:{...base.answers,priority_offers:offer,ideal_customer:description},
  profile:{...base.profile,priorityOffers:offer,idealCustomer:description},
  market:{...base.market,icps:[{id:'icp-core',active:true,type:'core',description}]}};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId,COMPANY_LIST_LANES:1,
  COMPANY_LIST_TEST_SERVICES:{
   registerDiscovery:async()=>({status:'found',rows:[]}),
   search:async q=>{searched.push(q);return [];},
   generate:async p=>{assert.equal(p.stage,'plan');plans++;return {queries:['gap '+plans+' a','gap '+plans+' b','gap '+plans+' c']};},
   read:async()=>{throw new Error('Empty fixture search cannot produce a page read');}
  }});
 const url=f.env.APP_ORIGIN+'/api/company-lists?workspace_id='+workspaceId;
 const headers={Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'};
 const {options}=await (await app.fetch(new Request(url+'&options=1',{headers}),f.env,{})).json();
 const resp=await app.fetch(new Request(url,{method:'POST',headers,body:JSON.stringify({action:'start',name:'Danish gap plan',
  count:30,budget:20,minimumScore:80,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Denmark'],
  contextFingerprint:options.contextFingerprint})}),f.env,{});
 assert.equal(resp.status,200,await resp.clone().text());
 const {list:{id}}=await resp.json();let list;
 for(let i=0;i<40;i++){
  await runCompanyListJobs(f.env,{jobId:id});
  list=await readCompanyList(f.env,workspaceId,id);
  if(!['queued','running'].includes(list.status))break;
 }
 for(const q of ['gap 1 a','gap 1 b','gap 1 c'])assert.ok(searched.includes(q),q+' was planned but never searched: '+JSON.stringify(searched));
 assert.ok(plans>=2,'the planner ran only '+plans+' time(s)');
 assert.equal(list.failureCode,'search_exhausted');
});
