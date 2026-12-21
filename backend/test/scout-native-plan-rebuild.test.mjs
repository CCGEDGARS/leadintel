import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {readCompanyList,runCompanyListJobs} from '../src/company-lists.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

const scout='tillverkare produktionsutrustning specialmaskiner referenser Sverige';
const standard='ordinary industrial engineering directory';
const noop=async()=>{};

for(const [lanes,scope,budget=40] of [[1,workspaceId],[8,workspaceId],[1,'unrelated'],[8,'*'],[1,workspaceId,10],[8,workspaceId,10]])test('Scout first retains ordinary recovery, scope and cap, lanes='+lanes+' scope='+scope+' budget='+budget,async t=>{
 const f=await buyerJobsFixture(t),base=profileServices(),actions=[];
 f.payload.main={...f.payload.main,...profileMain()};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{COMPANY_LIST_LANES:lanes,SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:scope});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,registry:async({company})=>({status:'found',id:company,industry:{code:'280000'}}),
  generate:p=>{
   if(p.stage==='plan'){
    actions.push(['standard',p.round,[...p.previousQueries],[...p.alreadyMatched],[...p.gaps]]);
    return {queries:actions.filter(a=>a[0]==='standard').length===1?[...(scope===workspaceId?[scout]:[]),standard]:[]};
   }
   return base.generate(p);
  },
  search:async q=>{
   actions.push(['search',q]);
   if(q===scout)return [{url:'https://factory0.example/'}];
   if(q===standard)return [1,2,3].map(i=>({url:'https://factory'+i+'.example/'}));
   if(/^largest .* Sweden list/.test(q))return [];
   throw Error('Unexpected public research URL or query');
  },
  read:async u=>{actions.push(['read',u]);return base.read(u);}
 };
 const send=(params={},body,waits=[])=>app.fetch(new Request(f.env.APP_ORIGIN+'/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),f.env,{waitUntil:p=>waits.push(p)});
 const {options}=await (await send({options:'1'})).json(),waits=[];
 const reply=await send({},{action:'start',name:'Private route replay',count:3,budget,minimumScore:80,target:{industries:['28']},profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:options.contextFingerprint},waits);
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
 if(budget===10){
  assert.equal(list.status,'incomplete',JSON.stringify(actions));
  assert.equal(list.failureCode,'allowance');
  assert.equal(list.progress.operations,10);
  assert.ok(list.results.some(r=>r.domain==='factory0.example'));
 }else{
  assert.equal(list.status,'complete',JSON.stringify(actions));
  assert.equal(list.results.length,3);
 }
 assert.ok(list.results.every(r=>r.score>=80&&r.quality));
 assert.ok(list.progress.operations<=budget);
 if(scope===workspaceId){
  assert.deepEqual(actions[0],['search',scout]);
  const plan=actions.findIndex(a=>a[0]==='standard');
  assert.ok(actions.findIndex(a=>a[0]==='read'&&a[1]==='https://factory0.example/')<plan);
  assert.deepEqual(actions[plan],['standard',0,[],[],[]]);
  assert.equal(actions.filter(a=>a[0]==='search'&&a[1]===scout).length,1,'Ordinary planner may repeat a Scout query, but dispatch does not');
  assert.ok(list.receipts.some(r=>r.provider==='scout'&&r.scout?.stage==='primary_plan'));
  assert.ok(list.receipts.some(r=>r.scout?.stage==='primary_search'));
 }else{
  assert.equal(actions[0][0],'standard');
  assert.ok(!actions.some(a=>a[1]===scout));
 }
 assert.equal(actions.some(a=>a[0]==='search'&&/^largest .* Sweden list/.test(a[1])),scope!==workspaceId,'only ordinary search spends an extra industry directory query');
 assert.ok(actions.some(a=>a[0]==='search'&&a[1]===standard));
 assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM buyer_research_jobs').get().n,0);
});

for(const lanes of [1,8])test('read Danish register results before a Scout index call, lanes='+lanes,async t=>{
 const f=await buyerJobsFixture(t),base=profileServices(),actions=[];
 f.payload.main={...f.payload.main,...profileMain(),targetMarkets:['Denmark']};
 f.payload.main.profile.targetMarkets=['Denmark'];
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{COMPANY_LIST_LANES:lanes,SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,
  registerDiscovery:async({market})=>{assert.equal(market,'Denmark');actions.push('register');return {status:'found',rows:[0,1,2].map(n=>({name:'Factory'+n,website:'https://factory'+n+'.example/'}))};},
  search:async()=>{actions.push('index');return [];},
  read:async u=>{actions.push('read');const page=await base.read(u);return {...page,markdown:page.markdown.replace('Stockholm, Sweden','Aalborg, Denmark')};},
  generate:p=>{
   if(p.stage==='plan'){actions.push('ordinary');return {queries:[]};}
   if(p.stage!=='assess')return base.generate(p);
   const page=p.pages.at(-1),company=page.text.split(' ')[0],fit={url:page.url,quote:company+' builds automated production equipment.'};
   return {company,website:page.url,identity:fit,location:{market:'Denmark',label:'Aalborg',url:page.url,quote:company+' operates in Aalborg, Denmark.'},commercialFit:{...fit,status:'supported',reason:'The company builds industrial equipment.'},profileMatches:[{...fit,profileId:'icp-core',strength:90,reason:'The company builds industrial equipment.'}],signalMatches:[]};
  }
 };
 const uri='https://app.fixture.test/api/company-lists?workspace_id='+workspaceId,headers={Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},waits=[];
 const {options}=await (await app.fetch(new Request(uri+'&options=1',{headers}),f.env,{waitUntil:p=>waits.push(p)})).json();
 const reply=await app.fetch(new Request(uri,{method:'POST',headers,body:JSON.stringify({action:'start',name:'Danish register recovery',count:3,budget:40,minimumScore:80,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Denmark'],contextFingerprint:options.contextFingerprint})}),f.env,{waitUntil:p=>waits.push(p)});
 assert.ok(reply.ok,JSON.stringify(await reply.clone().json()));
 const {list:{id}}=await reply.json();
 await Promise.all(waits);
 let list=await readCompanyList(f.env,workspaceId,id);
 for(let i=0;i<20&&!['complete','incomplete'].includes(list.status);i++){
  await runCompanyListJobs(f.env,{jobId:id});
  list=await readCompanyList(f.env,workspaceId,id);
 }
 assert.equal(list.status,'complete',JSON.stringify(actions));
 assert.deepEqual(actions,['register','read','read','read']);
 assert.equal(list.results.length,3);
 assert.ok(list.receipts.some(r=>r.scout?.stage==='primary_plan'));
});
