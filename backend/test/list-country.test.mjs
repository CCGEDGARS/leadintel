import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {readCompanyList,runCompanyListJobs} from '../src/company-lists.js';
import {forListCountry,searchesForList,strategyMarketsLeftOut} from '../src/list-country.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

test('only a list that shares no country with the Strategy is read for its own country',()=>{
 assert.deepEqual(strategyMarketsLeftOut(['Germany'],['Denmark']),['Denmark']);
 assert.deepEqual(strategyMarketsLeftOut(['Deutschland'],['Germany']),[]);
 for(const [list,saved] of [[['Denmark'],['Denmark']],[['denmark'],['Denmark','Norway']],[['Germany','Denmark'],['Denmark']],[['Germany'],[]]])assert.deepEqual(strategyMarketsLeftOut(list,saved),[]);
});

test('the profile text names the country of the list, and nothing else in it changes',()=>{
 const criteria={markets:['Germany'],strategyMarkets:['Denmark'],
  profiles:[{id:'core',type:'core',description:'Contractors in Denmark (Danmark), not in Denmarkville. Partners from Poland.',exclusions:'Shops in DENMARK'}],
  references:[{name:'Example A/S',summary:'A workshop in Denmark'}],profile:{website:'https://seller.example/',idealCustomer:'Contractors in Denmark',exclusions:''}};
 const before=JSON.stringify(criteria),read=forListCountry(criteria);
 assert.equal(read.profiles[0].description,'Contractors in Germany (Germany), not in Denmarkville. Partners from Poland.');
 assert.equal(read.profiles[0].exclusions,'Shops in Germany');
 assert.equal(read.profile.idealCustomer,'Contractors in Germany');
 assert.equal(read.references[0].summary,'A workshop in Denmark','a fact about a reference stays as it is');
 assert.match(read.countryOfThisList,/^This list is for Germany\./);
 assert.equal(read.strategyMarkets,undefined);
 assert.equal(JSON.stringify(criteria),before,'the saved criteria are not changed');
 const {strategyMarkets,...own}=criteria;assert.equal(forListCountry(own),own);
});

test('a search for the Strategy country alone is dropped, and a plan of nothing else asks for the country of the list',()=>{
 const criteria={markets:['Germany'],strategyMarkets:['Denmark']},own=['Stahlbau Deutschland','Stahlbau Export Denmark Hamburg','Metallbau Lohnfertiger'];
 assert.deepEqual(searchesForList(['stålkonstruktioner industrimontage Danmark producent',...own],criteria),own);
 assert.deepEqual(searchesForList(['steel halls Denmark'],criteria),['steel halls Germany']);
 assert.deepEqual(searchesForList([],criteria),[]);
 assert.deepEqual(searchesForList(['smed Danmark'],{markets:['Denmark']}),['smed Danmark']);
});

const noop=async()=>{};
async function run(t,market){
 const f=await buyerJobsFixture(t),base=profileServices(),prompts=[],searches=[],main=profileMain();
 main.market.icps[0].description='Manufacturers of production equipment in Sweden, such as Volvex';
 f.payload.main={...f.payload.main,...main};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,registry:async({company})=>({status:'found',id:company,industry:{code:'280000'}}),
  search:async q=>{searches.push(q);return base.search(q);},
  generate:async p=>{prompts.push(p);return p.stage==='plan'?{queries:p.round?[]:['maskintillverkare Sverige','machine builders '+market],namedCompanies:['Volvex']}:base.generate(p);}};
 const send=(params,body,waits=[])=>app.fetch(new Request(f.env.APP_ORIGIN+'/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil:p=>waits.push(p)});
 const {options}=await (await send({options:'1'})).json(),waits=[];
 const reply=await send({},{action:'start',name:market,count:10,minimumScore:80,target:{industries:['28']},profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:[market],contextFingerprint:options.contextFingerprint},waits);
 assert.ok(reply.ok,JSON.stringify(await reply.clone().json()));
 const {list:{id}}=await reply.json();await Promise.all(waits);
 for(let i=0;i<35;i++){
  const jobs=[];
  await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>jobs.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});
  await Promise.all(jobs);if(['complete','incomplete'].includes((await readCompanyList(f.env,workspaceId,id)).status))break;
 }
 return {prompts,searches};
}

test('a list for another country plans, searches and checks for that country',async t=>{
 const {prompts,searches}=await run(t,'Spain');
 assert.ok(prompts.some(p=>p.stage==='plan')&&prompts.some(p=>p.stage==='assess'));
 for(const p of prompts){
  assert.match(p.criteria.profiles[0].description,/equipment in Spain/,p.stage);
  assert.match(p.criteria.countryOfThisList,/^This list is for Spain/);
 }
 assert.ok(searches.includes('machine builders Spain'),JSON.stringify(searches));
 assert.ok(!searches.some(q=>/Sverige|Volvex/.test(q)),JSON.stringify(searches));
});

test('a list for the Strategy country reads and searches as before',async t=>{
 const {prompts,searches}=await run(t,'Sweden');
 for(const p of prompts){assert.match(p.criteria.profiles[0].description,/equipment in Sweden/);assert.ok(!('countryOfThisList' in p.criteria)&&!('strategyMarkets' in p.criteria));}
 assert.ok(searches.includes('machine builders Sweden'),JSON.stringify(searches));
});
