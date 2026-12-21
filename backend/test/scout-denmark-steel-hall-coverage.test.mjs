import test from 'node:test';
import assert from 'node:assert/strict';
import {scoutPrimaryPlan} from '../src/scout-primary.js';

const offer = 'Steel fabrication and installation. Skilled workforce rental.';
const description = 'First priority: Danish general contractors, industrial-hall and steel-building contractors, civil and infrastructure contractors, steel workshops and fabricators whose documented operations fit subcontracted fabrication, erection or supplemental skilled workforce.';
const request = ({count = 30, markets = ['Denmark'], text = description} = {}) => ({
 count, markets, profiles: [{description: text}], profile: {offers: offer}
});

test('the reconstructed Danish brief reserves an independent steel-hall discovery route', () => {
 const plan = scoutPrimaryPlan(request({text: description + ' Redacted Example A/S site:invalid.example'}));
 assert.deepEqual(plan.map(t => t.topic), ['build', 'workshop', 'steelHall']);
 assert.equal(plan[2].query, 'stålhal halbyggeri lagerhal totalentreprise Danmark');
 assert.ok(plan.every(t => !/example|redacted/i.test(t.query)));
});
test('narrow intents and small lists do not spend a slot on an unrequested specialization', () => {
 assert.deepEqual(scoutPrimaryPlan(request({count: 6})).map(t => t.topic), ['build','workshop']);
 assert.deepEqual(scoutPrimaryPlan(request({text:'Danish general contractors and steel workshops.'})).map(t => t.topic), ['build','workshop']);
 assert.ok(scoutPrimaryPlan(request({markets:['Norway','Denmark']})).every(t => t.topic!=='steelHall'));
});

test('the signed-in Danish Companies job meters the extra route and keeps ordinary recovery', async t => {
 const [{default: app},{buyerJobsFixture,workspaceId},{putCustomerState},{readCompanyList,runCompanyListJobs}] = await Promise.all([
  import('../src/app.js'),import('./buyer-research-jobs-fixture.mjs'),import('../src/customer-state.js'),import('../src/company-lists.js')
 ]);
 const f=await buyerJobsFixture(t);
 const base=f.payload.main, logs=[];
 f.payload.main={...base,targetMarkets:['Denmark'],
  answers:{...base.answers,priority_offers:offer,ideal_customer:description},
  profile:{...base.profile,priorityOffers:offer,idealCustomer:description},
  market:{...base.market,icps:[{id:'icp-core',active:true,type:'core',description}]}};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId,COMPANY_LIST_LANES:1,
  COMPANY_LIST_TEST_SERVICES:{
   registerDiscovery:async()=>({status:'found',rows:[]}),
   search:async q=>{logs.push(q);return [];},
   generate:async p=>{assert.equal(p.stage,'plan');logs.push('ordinary-plan');return {queries:[]};},
   read:async()=>{throw new Error('Empty fixture search cannot produce a page read');}
  }});
 const url=f.env.APP_ORIGIN+'/api/company-lists?workspace_id='+workspaceId;
 const headers={Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'};
 const {options}=await (await app.fetch(new Request(url+'&options=1',{headers}),f.env,{})).json();
 const resp=await app.fetch(new Request(url,{method:'POST',headers,body:JSON.stringify({action:'start',name:'Danish blind routes',
  count:30,budget:20,minimumScore:80,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Denmark'],
  contextFingerprint:options.contextFingerprint})}),f.env,{});
 assert.equal(resp.status,200,await resp.clone().text());
 const {list:{id}}=await resp.json(); let list;
 for(let i=0;i<20;i++){
  await runCompanyListJobs(f.env,{jobId:id});
  list=await readCompanyList(f.env,workspaceId,id);
  if(!['queued','running'].includes(list.status))break;
 }
 const hall='stålhal halbyggeri lagerhal totalentreprise Danmark';
 assert.equal(logs.filter(q=>q===hall).length,1,JSON.stringify(logs));
 assert.ok(logs.indexOf(hall)<logs.indexOf('ordinary-plan'),JSON.stringify(logs));
 assert.ok(list.receipts.some(r=>r.target===hall&&r.operation==='search'&&r.status==='complete'));
 assert.ok(list.progress.operations<=20);
});
