import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {readCompanyList,runCompanyListJobs} from '../src/company-lists.js';
import {recordMarketMap} from '../src/company-market-map.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// 24 Dec 2026: 418 Danish companies stood refused over the proof or an unread page, and each new list searched the web
// again instead of going back to them. A Scout list with no search results at all must still read and keep them.
const noop=async()=>{};

test('a Scout list first reads what earlier lists found: refused companies get a second try, unread sites are read, a twice-refused site rests',async t=>{
 const f=await buyerJobsFixture(t),base=profileServices({count:6}),searches=[],reads=[];
 f.payload.main={...f.payload.main,...profileMain()};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{COMPANY_LIST_LANES:1,SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId});
 await recordMarketMap(f.env,workspaceId,'earlier',{markets:['Sweden'],profiles:[{id:'icp-core'}]},{seen:['https://factory4.example/'],results:[],reviews:[
  {url:'https://factory5.example/',status:'needs_evidence',check:'company_or_website_missing',at:'2026-12-13T10:00:00Z'},
  {url:'https://factory1.example/',company:'Factory1',status:'needs_evidence',check:'identity_page_not_read',at:'2026-12-13T10:00:00Z'},
  {url:'https://factory2.example/',status:'needs_evidence',check:'company_or_website_missing',at:'2026-12-13T10:00:00Z'},
  {url:'https://factory3.example/',company:'Factory3',status:'needs_evidence',check:'commercial_not_supported',at:'2026-12-13T10:00:00Z'}]});
 // Factory5 was refused by a second list since: it rests, and a search that finds it again must not have it read.
 const recent=new Date(Date.now()-864e5).toISOString();
 await recordMarketMap(f.env,workspaceId,'later',{markets:['Sweden'],profiles:[{id:'icp-core'}]},{seen:[],results:[],reviews:[
  {url:'https://factory5.example/',status:'needs_evidence',check:'company_or_website_missing',at:recent}]});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,registry:async({company})=>({status:'found',id:company,industry:{code:'280000'}}),
  generate:p=>p.stage==='plan'?{queries:[]}:base.generate(p),
  search:async q=>{searches.push(q);return searches.length===1?[{url:'https://factory5.example/',title:'Factory5'}]:[];},
  read:async u=>{reads.push(u);return base.read(u);}
 };
 const send=(params={},body,waits=[])=>app.fetch(new Request(f.env.APP_ORIGIN+'/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),f.env,{waitUntil:p=>waits.push(p)});
 const {options}=await (await send({options:'1'})).json(),waits=[];
 const reply=await send({},{action:'start',name:'Second tries',count:4,budget:200,minimumScore:80,target:{industries:['28']},profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:options.contextFingerprint},waits);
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
 assert.deepEqual(state.results.map(r=>r.company).sort(),['Factory1','Factory2','Factory4'],JSON.stringify({reads,reviews:state.reviews.map(r=>[r.url,r.check,r.status])}));
 assert.ok(!reads.some(u=>/factory3/.test(u)),'a company refused for what it is gets no second try');
 assert.ok(searches.length>0&&!reads.some(u=>/factory5/.test(u)),'a company refused twice is not read again when a search finds it: '+JSON.stringify({searches,reads}));
 assert.equal(list.progress.refusedLeftOut,1,'and the list says how many were left unread');
 const rows=f.DB.raw.prepare("SELECT domain,state,json_extract(row_json,'$.retried') retried FROM company_market_map WHERE workspace_id=? ORDER BY domain").all(workspaceId);
 assert.deepEqual(rows.map(r=>[r.domain,r.state]),[['factory1.example','graded'],['factory2.example','graded'],['factory3.example','refused'],['factory4.example','graded'],['factory5.example','refused']]);
});
