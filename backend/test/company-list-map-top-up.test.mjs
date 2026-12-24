import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {readCompanyList,runCompanyListJobs} from '../src/company-lists.js';
import {recordMarketMap,retryCandidates} from '../src/company-market-map.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Denmark test 7 (24 Dec 2026) kept 30 of 30 companies from sites earlier lists had found and ran no search at all:
// the map got no new site, so the next list starts poorer. Such a list now searches beside its reading.
const noop=async()=>{},pause=ms=>new Promise(r=>setTimeout(r,ms));
async function run(t,{searchFails=false,planFails=false}={}){
 const f=await buyerJobsFixture(t),base=profileServices(),log=[];
 f.payload.main={...f.payload.main,...profileMain()};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{COMPANY_LIST_LANES:8,SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId});
 const criteria={markets:['Sweden'],profiles:[{id:'icp-core'}]};
 await recordMarketMap(f.env,workspaceId,'earlier',criteria,{seen:Array.from({length:40},(_,i)=>'https://factory'+(100+i)+'.example/'),results:[],reviews:[]});
 let page=0;
 f.env.COMPANY_LIST_TEST_SERVICES={...base,registry:async({company})=>({status:'found',id:company,industry:{code:'280000'}}),
  generate:async p=>{
   if(p.stage!=='plan')return base.generate(p);
   log.push(['plan',p.previousQueries]);
   if(planFails)throw Object.assign(Error('The planner is out of credits'),{httpStatus:402});
   return {queries:['Sweden machine builders','Sweden steel workshops','Sweden plant contractors']};
  },
  search:async q=>{
   log.push(['search',q]);
   if(searchFails)throw Object.assign(Error('Public search HTTP 402'),{httpStatus:402});
   page++;return [1,2].map(i=>({url:'https://factory'+(page*10+i)+'.example/'}));
  },
  read:async u=>{log.push(['read',u]);await pause(60);return base.read(u);}
 };
 const send=(params={},body,waits=[])=>app.fetch(new Request(f.env.APP_ORIGIN+'/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),f.env,{waitUntil:p=>waits.push(p)});
 const list=async name=>{
  const {options}=await (await send({options:'1'})).json(),waits=[];
  const reply=await send({},{action:'start',name,count:10,minimumScore:80,target:{industries:['28']},profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:options.contextFingerprint},waits);
  assert.ok(reply.ok,JSON.stringify(await reply.clone().json()));
  const {list:{id}}=await reply.json();await Promise.all(waits);
  let done;
  for(let i=0;i<35;i++){
   const jobs=[];
   await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>jobs.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});
   await Promise.all(jobs);done=await readCompanyList(f.env,workspaceId,id);
   if(['complete','incomplete'].includes(done.status))break;
  }
  return {list:done,state:JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json)};
 };
 const map=()=>new Map(f.DB.raw.prepare('SELECT domain,state FROM company_market_map WHERE workspace_id=?').all(workspaceId).map(r=>[r.domain,r.state]));
 return {f,log,list,map,criteria};
}
const found=domain=>Number(domain.match(/\d+/)[0])<100;

test('a list that can fill from earlier finds still searches, reads the new sites as they come in, and leaves the rest to the next list',async t=>{
 const {f,log,list,map,criteria}=await run(t);
 const {list:first,state}=await list('First');
 assert.equal(first.status,'complete',first.progress.reason);assert.equal(first.results.length,10);
 const searches=log.filter(x=>x[0]==='search').map(x=>x[1]);
 assert.ok(searches.length>=1&&searches.length<=8,'a few searches: '+JSON.stringify(searches));
 assert.equal(new Set(searches).size,searches.length,'none twice');
 assert.equal(state.searchShares,undefined,'no lane waited for the searches');
 const reads=log.filter(x=>x[0]==='read').map(x=>new URL(x[1]).hostname),newSites=reads.findIndex(found);
 assert.ok(newSites>0,'the earlier finds are read while the search runs: '+JSON.stringify(reads));
 assert.ok(first.results.some(r=>found(r.domain)),'a new site is read before the leftovers still waiting');
 const states=map(),left=[...states].filter(([,s])=>s==='seen').map(([d])=>d);
 assert.equal(states.size,40+searches.length*2,'every site a search found is in the map');
 assert.ok(left.length>=20,'the leftovers it did not need stay unread');
 const next=await retryCandidates(f.env,workspaceId,criteria,{limit:200});
 assert.ok(left.every(d=>next.includes('https://'+d+'/')),'and the next list is offered them');
 log.length=0;await list('Second');
 const plan=log.find(x=>x[0]==='plan');
 assert.ok(plan&&searches.every(q=>plan[1].includes(q)),'the next list\'s planner is told what was already asked: '+JSON.stringify(plan));
 // Sent again word for word, a search returns the sites the map already holds (search-places.js).
 const again=log.filter(x=>x[0]==='search').map(x=>x[1]);
 assert.ok(again.length>=1&&again.filter(q=>!/^largest /.test(q)).every(q=>!searches.includes(q)&&!/Sweden/.test(q)),'an asked search goes out for a town: '+JSON.stringify(again));
});
for(const [name,option] of [['search',{searchFails:true}],['plan',{planFails:true}]])test(`a failing ${name} beside the reading does not stop a list that can fill without it`,async t=>{
 const {log,list}=await run(t,option);
 const {list:done}=await list('No credits');
 assert.equal(done.status,'complete',done.progress.reason);assert.equal(done.results.length,10);
 assert.ok(log.some(x=>x[0]===name),'it was tried');
});
