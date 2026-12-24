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

test('a Scout page the direct reader cannot open is read by the ordinary reader',async t=>{
 const [{default:app},{buyerJobsFixture,workspaceId},{putCustomerState},{readCompanyList,runCompanyListJobs}]=await Promise.all([
  import('../src/app.js'),import('./buyer-research-jobs-fixture.mjs'),import('../src/customer-state.js'),import('../src/company-lists.js')
 ]);
 const f=await buyerJobsFixture(t);
 const base=f.payload.main,searched=[],reads=[];let plans=0;
 f.payload.main={...base,targetMarkets:['Denmark'],
  answers:{...base.answers,priority_offers:offer,ideal_customer:description},
  profile:{...base.profile,priorityOffers:offer,idealCustomer:description},
  market:{...base.market,icps:[{id:'icp-core',active:true,type:'core',description}]}};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId,COMPANY_LIST_LANES:1,
  COMPANY_LIST_TEST_SERVICES:{
   registerDiscovery:async()=>({status:'found',rows:[]}),
   search:async q=>{searched.push(q);return q.startsWith('gap')?[]:[{url:'https://halbyg-example.dk/',title:'Halbyg Eksempel A/S totalentreprise stålhaller',description:'Totalentreprenør for stålhaller og lagerhaller i Danmark.'}];},
   generate:async p=>{plans++;return p.stage==='plan'?{queries:[]}:{};},
   read:async(url,o={})=>{reads.push([url,!!o.preferFirecrawl]);
    if(!o.preferFirecrawl)throw Object.assign(new Error('No readable first-party evidence'),{code:'SCOUT_NO_PAGE',researchTrace:[{provider:'direct',operation:'extract',status:'failed',httpStatus:530,results:0}]});
    return {data:{url,markdown:'# Halbyg Eksempel A/S\nTotalentreprenør for stålhaller og lagerhaller i Danmark. Adresse: Industrivej 1, 8600 Silkeborg.'},researchTrace:[{provider:'firecrawl',operation:'extract',status:'succeeded',results:1}]};}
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
 assert.ok(reads.some(([u,fc])=>u==='https://halbyg-example.dk/'&&fc),JSON.stringify(reads));
 assert.ok(!list.incompleteChecks?.some(c=>/halbyg-example/.test(c.url||'')&&/no readable evidence/.test(c.reason||'')),JSON.stringify(list.incompleteChecks));
});

test('a refused Scout answer that quotes an unread linked page reads that page next',async t=>{
 const [{default:app},{buyerJobsFixture,workspaceId},{putCustomerState},{readCompanyList,runCompanyListJobs}]=await Promise.all([
  import('../src/app.js'),import('./buyer-research-jobs-fixture.mjs'),import('../src/customer-state.js'),import('../src/company-lists.js')
 ]);
 const f=await buyerJobsFixture(t);
 const base=f.payload.main,searched=[],reads=[],stages=[];let plans=0;
 f.payload.main={...base,targetMarkets:['Denmark'],
  answers:{...base.answers,priority_offers:offer,ideal_customer:description},
  profile:{...base.profile,priorityOffers:offer,idealCustomer:description},
  market:{...base.market,icps:[{id:'icp-core',active:true,type:'core',description}]}};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId,COMPANY_LIST_LANES:1,
  COMPANY_LIST_TEST_SERVICES:{
   registerDiscovery:async()=>({status:'found',rows:[]}),
   search:async q=>{searched.push(q);return q.startsWith('gap')?[]:[{url:'https://halbyg-example.dk/',title:'Halbyg Eksempel A/S totalentreprise stålhaller',description:'Totalentreprenør for stålhaller og lagerhaller i Danmark.'}];},
   generate:async p=>{plans++;stages.push(p.stage);if(p.stage==='plan')return {queries:[]};
    return {company:'Halbyg Eksempel A/S',website:'https://halbyg-example.dk/',identity:{url:'https://halbyg-example.dk/',quote:'Halbyg Eksempel A/S'},
     location:{market:'Denmark',label:'Silkeborg',url:'https://halbyg-example.dk/kontakt',quote:'8600 Silkeborg'},gaps:[]};},
   read:async url=>{reads.push([url,false]);
    return {data:{url,markdown:'# Halbyg Eksempel A/S\nTotalentreprenør for stålhaller og lagerhaller i Danmark. [Kontakt](https://halbyg-example.dk/kontakt) [Cases](https://halbyg-example.dk/cases)'+(url.endsWith('/kontakt')?' Adresse: Industrivej 1, 8600 Silkeborg.':'')},researchTrace:[]};}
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
 assert.ok(reads.some(([u])=>u==='https://halbyg-example.dk/kontakt'),JSON.stringify({reads,stages}));
});

// Firecrawl's plan ends on 3 Jan 2027. A site that is down for every reader then also gets a 402 from the backup reader;
// until 24 Dec 2026 that stopped the whole Scout list as "missing funds" at the first such site.
test('a Scout list goes on when the paid backup reader is out of credits; the page is saved as unreadable',async t=>{
 const [{default:app},{buyerJobsFixture,workspaceId},{putCustomerState},{readCompanyList,runCompanyListJobs}]=await Promise.all([
  import('../src/app.js'),import('./buyer-research-jobs-fixture.mjs'),import('../src/customer-state.js'),import('../src/company-lists.js')
 ]);
 const f=await buyerJobsFixture(t);
 const base=f.payload.main,searched=[],reads=[];let plans=0;
 f.payload.main={...base,targetMarkets:['Denmark'],
  answers:{...base.answers,priority_offers:offer,ideal_customer:description},
  profile:{...base.profile,priorityOffers:offer,idealCustomer:description},
  market:{...base.market,icps:[{id:'icp-core',active:true,type:'core',description}]}};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId,COMPANY_LIST_LANES:1,
  COMPANY_LIST_TEST_SERVICES:{
   registerDiscovery:async()=>({status:'found',rows:[]}),
   search:async q=>{searched.push(q);return q.startsWith('gap')?[]:[{url:'https://halbyg-example.dk/',title:'Halbyg Eksempel A/S totalentreprise stålhaller',description:'Totalentreprenør for stålhaller og lagerhaller i Danmark.'}];},
   generate:async p=>{plans++;return p.stage==='plan'?{queries:[]}:{};},
   read:async(url,o={})=>{reads.push([url,!!o.preferFirecrawl]);
    if(!o.preferFirecrawl)throw Object.assign(new Error('No readable first-party evidence'),{code:'SCOUT_NO_PAGE',researchTrace:[{provider:'direct',operation:'extract',status:'failed',httpStatus:530,results:0}]});
    throw Object.assign(new Error('Public source extraction unavailable'),{status:502,researchTrace:[{provider:'firecrawl',operation:'extract',status:'failed',httpStatus:402,results:0,reason:'Firecrawl returned HTTP 402'}]});}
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
 assert.ok(reads.some(([u,fc])=>u==='https://halbyg-example.dk/'&&fc),JSON.stringify(reads));
 assert.notEqual(list.failureCode,'funds',JSON.stringify({status:list.status,failureCode:list.failureCode}));
 const state=JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);
 const note=state.reviews.find(r=>/halbyg-example\.dk/.test(r.url||''));
 assert.equal(note?.check,'unreadable_page',JSON.stringify(state.reviews));
 assert.equal(note?.cause,'site_down','the saved cause is the site\'s own fault, not the backup reader\'s billing');
 assert.equal(note?.backupReader,'no_credits','the review says the backup reader never tried');
 assert.equal(list.progress.backupReaderNoCredits,state.backupReaderNoCredits,'the list screen gets the count');
 const feed=f.DB.raw.prepare("SELECT error_code,message FROM platform_errors WHERE error_code='backup_reader_no_credits'").all();
 assert.equal(feed.length,1,'the owner sees one line for the list, not one per page');
 assert.ok(state.backupReaderNoCredits>=1,'the list counts reads the backup reader could not pay for');
 assert.ok(searched.some(q=>q.startsWith('gap'))||plans>0,'the list kept working after the page');
});

