import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';
async function setup(t){const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.version=1;await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:f.version++,payload:f.payload});return f;}
async function request(f,body,params={},waits=[]){return app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),f.env,{waitUntil:p=>waits.push(p)});}
async function tick(f){const waits=[],noop=async()=>{};await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>waits.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);}
async function finish(f,id){for(let i=0;i<12;i++){await tick(f);const list=await readCompanyList(f.env,workspaceId,id);if(['complete','incomplete'].includes(list.status))return list;}assert.fail('Company-list scheduler did not finish');}
const stateOf=(f,id)=>JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);

// Owner request, 23 Dec 2026: the user picks how strong a match a list keeps: 60, 70 or 80 of 100.
// 80 stays the default and the strongest choice; the real score is never changed.
async function run(t,minimumScore,{signals=false,plans=[]}={}){
 const f=await setup(t),base=profileServices({count:3});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,generate:async p=>{
  if(p.stage==='plan')plans.push(p);
  const answer=await base.generate(p);
  if(!signals&&p.stage==='assess')answer.signalMatches=[];
  if(p.stage==='review')answer.profileStrengths=(answer.supportedProfileIds||[]).map(profileId=>({profileId,strength:{Factory0:82,Factory1:74,Factory2:63}[p.candidate.company],reason:'Plausible use of the offer on its own site.'}));
  return answer;
 }};
 const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint,waits=[];
 const r=await request(f,{action:'start',name:'Match strength',count:3,budget:100,...(minimumScore===undefined?{}:{minimumScore}),profileIds:['icp-core'],profileMode:'any',signalMode:signals?'boost':'off',...(signals?{signalIds:['hiring']}:{}),markets:['Sweden'],contextFingerprint:fingerprint},{},waits);
 await Promise.all(waits);const started=await r.json();assert.ok(r.ok,JSON.stringify(started));
 const list=await finish(f,started.list?.id||started.id);
 return {list,state:stateOf(f,list.id)};
}
const kept=state=>state.results.map(x=>[x.company,x.score]).sort();

test('at 80 the list keeps strong matches only, as before',async t=>{
 const {list,state}=await run(t,80);
 assert.equal(list.criteria.minimumScore,80);
 assert.deepEqual(kept(state),[['Factory0',82]]);
});
test('at 70 the list also keeps a 74, with its real score',async t=>{
 const {list,state}=await run(t,70);
 assert.equal(list.criteria.minimumScore,70);
 assert.deepEqual(kept(state),[['Factory0',82],['Factory1',74]]);
 assert.ok(state.reviews.some(x=>/Reviewed score 63 is below the required 70/.test(x.reason)),'the 63 is refused with the chosen limit named');
});
test('at 60 the list also keeps a 63',async t=>{
 const {state}=await run(t,60);
 assert.deepEqual(kept(state),[['Factory0',82],['Factory1',74],['Factory2',63]]);
});
test('a value that is not offered is not accepted as a limit',async t=>{
 for(const value of [50,90,'70']){const {list}=await run(t,value);assert.equal(list.criteria.minimumScore,undefined,String(value));}
});

test('a company under the limit keeps its proof and its buying signals, and the planner is not sent them',async t=>{
 const plans=[],{state}=await run(t,80,{signals:true,plans}),under=state.reviews.filter(x=>/is below the required 80/.test(x.reason));
 assert.ok(under.length>=1,JSON.stringify(state.reviews.map(x=>x.reason)));
 for(const x of under){
  assert.match(x.proof.fit.quote,/builds automated production equipment/);assert.match(x.proof.fit.url,/^https:/);
  assert.deepEqual(x.proof.signals.map(s=>s.id),['hiring']);assert.ok(x.proof.signals[0].score>0&&x.proof.signals[0].quote&&x.proof.signals[0].url);
 }
 assert.ok(plans.every(p=>(p.gaps||[]).every(g=>!('proof' in g))));
});
