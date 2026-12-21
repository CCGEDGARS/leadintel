import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs} from '../src/company-lists.js';
import {runBuyerResearchJobs} from '../src/buyer-research-runner.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';
import {observeCompanies} from '../../scripts/scout-shadow/observe-companies.mjs';

const pages = [10,10,9,9];
const queries = ['automation plants','factory equipment','machinery builders','assembly specialists'];
const noop=async()=>({completed:0});
const companionJobs={runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop};

async function fixture(t, lanes) {
 const f=await buyerJobsFixture(t);
 const original=globalThis.fetch, unexpected=[], requested=[];
 let selected, publish=false;
 function select(row,show){selected=row;publish=show}
 function staff(){
  return publish ? '<h1>'+selected.company+'</h1><h3>Robert Lund</h3><div>Head of Procurement</div><div><a href="mailto:robert@'+selected.domain+'">robert@'+selected.domain+'</a></div><div>'+selected.company+'</div>' : '<p>No confirmed staff details are listed on this page.</p>';
 }
 globalThis.fetch=async input=>{
  const url=new URL(input?.url||input);
  if(!selected||url.hostname!==selected.domain||!/^factory[0-9]+[.]example$/.test(url.hostname)){
   unexpected.push('network');throw Error('Network disabled for replay');
  }
  requested.push(url.pathname);
  return new Response('<html><body>'+staff()+'</body></html>',{headers:{'Content-Type':'text/html'}});
 };
 t.after(()=>{globalThis.fetch=original;assert.equal(unexpected.length,0,'Unexpected external request')});
 f.payload.discovery={selectedProspects:[],candidates:[],pipeline:[]};
 f.payload.main={...f.payload.main,...profileMain()};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 let reads=0;
 const searches=[],seen=[],base=profileServices();
 f.env.COMPANY_LIST_LANES=lanes;
 f.env.COMPANY_LIST_TEST_SERVICES={...base,
  generate:p=>p.stage==='plan'?{queries:p.round?[]:queries}:base.generate(p),
  search:async q=>{
   searches.push(q);
   const i=queries.indexOf(q);
   if(i<0)throw Error('Unexpected search');
   return Array.from({length:pages[i]},(_,j)=>({url:'https://factory'+(10*i+j)+'.example/'}));
  },
  read:async url=>{
   seen.push(url);
   // The first twenty pages lack readable evidence. Never qualify from a snippet.
   if(++reads<=20)return {url,markdown:''};
   return base.read(url);
  }
 };
 const call=async(path,body,params={},expected=200)=>{
  const waits=[];
  const request=new Request(f.env.APP_ORIGIN+'/api/'+path+'?'+new URLSearchParams({workspace_id:workspaceId,...params}),{
   method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},
   ...(body?{body:JSON.stringify(body)}:{})
  });
  const reply=await app.fetch(request,f.env,{waitUntil:p=>waits.push(p)});
  const payload=await reply.json();
  await Promise.all(waits);
  assert.equal(reply.status,expected,payload.error||path);
  return payload;
 };
 const tick=async jobs=>{
  const waits=[];
  await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>waits.push(p)},{...companionJobs,...jobs});
  await Promise.all(waits);
 };
 const count=table=>f.DB.raw.prepare('SELECT count(*) n FROM '+table).get().n;
 const {contextFingerprint}=(await call('company-lists',null,{options:'1'})).options;
 const start=async (budget=180)=>(await call('company-lists',{action:'start',name:'Controlled continuity',count:4,minimumScore:80,budget,
  profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint})).list.id;
 const watch=(listId,maxChecks=12)=>observeCompanies({listId,workspaceId,maxChecks,deadline:Date.now()+30000,
  read:async scope=>({workspaceId, ...await call('company-lists',null,{id:scope.listId})}),
  waitForCheckpoint:async({notBefore})=>{
   assert.ok(notBefore<=Date.now(),'Never skip retry backoff');
   await tick({runCompanyListJobs});
  }
 });
 return {call,tick,count,start,watch,searches,seen,select,requested};
}

for (const lanes of [1,8]) for(const publish of [false,true]) test('same list survives sparse evidence and reaches free Buyer review, lanes='+lanes+' published='+publish,async t=>{
 const {call,tick,count,start,watch,searches,seen,select,requested}=await fixture(t,lanes);
 const listId=await start();
 const first=(await call('company-lists',null,{id:listId})).list;
 assert.equal(count('buyer_research_jobs'),0);
 if(lanes===1){
  assert.equal(first.status,'queued');
  assert.equal((await watch(listId,1)).reason,'pending');
  await call('company-lists',{action:'buyer',id:listId,domain:'factory0.example',revision:first.revision},{},409);
  assert.equal(count('crm_companies'),0);
 }
 const result=await watch(listId);
 assert.equal(result.reason,'complete',JSON.stringify(result));
 const {list}=result;
 assert.equal(count('company_lists'),1);
 assert.equal(searches.length,4);
 assert.equal(new Set(searches).size,4);
 assert.equal(new Set(seen).size,seen.length);
 assert.equal(list.results.length,4);
 assert.ok(list.results.every(r=>r.score>=80 && r.quality && r.matches.some(m=>m.quote && m.url)));
 assert.ok(list.results.every(r=>!seen.slice(0,20).some(u=>new URL(u).hostname===r.domain)));
 const target=list.results[0];
 const {candidate}=await call('company-lists',{action:'buyer',id:listId,domain:target.domain,revision:list.revision});
 assert.ok(candidate.crmId);
 assert.equal(candidate.domain,target.domain);
 select(candidate,publish);
 const pick={...candidate,buyerRoles:['Head of Procurement'],buyerSearchMode:'user_selected_target'};
 await call('buyers/research',{action:'start',candidate:pick,paidResearch:true},{},400);
 const {job}=await call('buyers/research',{action:'start',candidate:pick,paidResearch:false});
 assert.ok(job.id);
 const getBuyer=async()=>(await call('buyers/research',null,{job_id:job.id})).job;
 for(let i=0;i<8;i++){
  const saved=await getBuyer();
  if(!['queued','running'].includes(saved.status))break;
  await tick({runBuyerResearchJobs:(env,opts)=>runBuyerResearchJobs(env,{...opts,jobId:job.id,services:{search:async()=>[],read:async url=>({url,markdown:'No confirmed staff details are listed on this page.',links:[]})}})});
 }
 const buyer=await getBuyer();
 assert.equal(buyer.candidate.domain,target.domain);
 assert.equal(buyer.candidate.crmId,candidate.crmId);
 assert.ok(['needs_review','complete'].includes(buyer.status),buyer.status);
 assert.ok(requested.length>0);
 const people=buyer.candidate.people||[];
 if(publish) {
  assert.ok(people.some(p=>p.publicEmail==='robert@'+candidate.domain && (p.publicName||p.name)==='Robert Lund'),JSON.stringify(people.map(p=>[p.name,p.title,p.publicEmail])));
 }else assert.equal(people.length,0);
 assert.equal(count('buyer_research_jobs'),1);
 for(const table of ['additional_contact_attempts','gmail_messages','outreach_automation_queue'])assert.equal(count(table),0);
 t.diagnostic(JSON.stringify({lanes,initial:first.status,checkpoints:result.checked,searches:searches.length,hits:pages.reduce((a,b)=>a+b),read:seen.length,unreadable:20,qualified:list.results.length,buyerStatus:buyer.status,contacts:people.length}));
});
test('explicit allowance remains a stop even with more sources queued',async t=>{
 const {count,start,watch}=await fixture(t,1);
 const id=await start(10);
 const result=await watch(id);
 assert.equal(result.reason,'incomplete');
 assert.equal(result.operations,10);
 assert.equal(count('company_lists'),1);
 assert.equal(count('buyer_research_jobs'),0);
 assert.equal(count('crm_companies'),0);
});

const snapshot=(list={},scope=workspaceId)=>({workspaceId:scope,list:{
 id:'test-list',status:'queued',revision:3,progress:{operations:7,count:0},criteria:{count:4,budget:180},...list
}});
function observe(records,overrides={}){
 return observeCompanies({listId:'test-list',workspaceId,deadline:500,now:()=>100,
  read:()=>records.shift(),waitForCheckpoint:noop,...overrides});
}
for(const [title,records,reason] of [
 ['workspace changes',[snapshot(),snapshot({},'foreign')],'scope_changed'],
 ['list changes',[snapshot(),snapshot({id:'replaced'})],'scope_changed'],
 ['criteria change',[snapshot(),snapshot({criteria:{count:3,budget:180}})],'criteria_changed'],
 ['old revision',[snapshot(),snapshot({revision:2})],'stale_checkpoint'],
 ['operation count reset',[snapshot(),snapshot({progress:{operations:0}})],'stale_checkpoint'],
 ['partial success label',[snapshot({status:'complete',results:[{}]})],'unverified_completion'],
 ['canceled list',[snapshot({status:'canceled'})],'canceled'],
 ['missing status',[snapshot({status:undefined})],'unverified_state'],
 ['retry after deadline',[snapshot({progress:{operations:7,nextAttemptAt:501}})],'deferred'],
 ['retry too early',[snapshot({progress:{operations:7,nextAttemptAt:300}})],'deferred'],
 ['failed run',[snapshot({status:'failed'})],'failed']
])test('no list released on '+title,async()=>{
 const out=await observe([...records]);assert.equal(out.reason,reason);assert.ok(!out.list);
});
test('a stalled read does not outlive the observation window',async()=>{
 const outcome=await observe([],{read:()=>new Promise(()=>{}),deadline:Date.now()+60,now:Date.now});
 assert.equal(outcome.reason,'deadline');assert.ok(!outcome.list);
});
test('cancellation interrupts an in-flight wait',async()=>{
 const ctrl=new AbortController();
 const outcome=await observe([snapshot()],{signal:ctrl.signal,waitForCheckpoint:()=>{ctrl.abort();return new Promise(()=>{});}});
 assert.equal(outcome.reason,'canceled');assert.equal(outcome.checked,1);
});
test('observer stops at a hard check count, even when the revision never moves',async()=>{
 const outcome=await observe([],{maxChecks:3,read:()=>snapshot()});
 assert.equal(outcome.reason,'pending');assert.equal(outcome.checked,3);
});

test('after two reviewed matches, a real allowance stop preserves both without opening Buyers',async t=>{
 const {call,start,watch,count,seen,searches}=await fixture(t,1);
 // 1 plan + 4 searches + 20 empty reads + 2 x (read, assess, review).
 const id=await start(31);
 const outcome=await watch(id);
 const {list}=await call('company-lists',null,{id});
 assert.equal(outcome.reason,'incomplete');
 assert.equal(list.failureCode,'allowance');
 assert.equal(list.progress.operations,31);
 assert.equal(list.results.length,2);
 assert.equal(searches.length,4); assert.equal(seen.length,22);
 assert.equal(count('buyer_research_jobs'),0);
 assert.equal(count('crm_companies'),0);
 const reread=await watch(id);
 assert.equal(reread.reason,'incomplete'); assert.equal(reread.revision,outcome.revision);
 assert.equal(seen.length,22);
});
test('a saved partial list keeps its evidence and its original search receipt IDs on completion',async t=>{
 const {call,start,watch,count,searches}=await fixture(t,1);
 const id=await start();
 const initial=await watch(id,3);
 assert.equal(initial.reason,'pending');
 assert.equal(count('buyer_research_jobs'),0);
 const {list:partial}=await call('company-lists',null,{id});
 assert.ok(partial.results.length>0&&partial.results.length<4);
 const completed=await watch(id);
 assert.equal(completed.reason,'complete');
 assert.equal(completed.list.id,partial.id);
 assert.equal(searches.length,4);
 for (const saved of partial.results)
  assert.deepEqual(completed.list.results.find(r=>r.domain===saved.domain),saved);
 for(const receipt of partial.receipts.filter(r=>r.status==='complete'))
  assert.deepEqual(completed.list.receipts.find(r=>r.id===receipt.id),receipt);
 assert.equal(count('buyer_research_jobs'),0);
});
test('pausing after the first slice never resumes or selects a company',async t=>{
 const {call,start,watch,count,seen}=await fixture(t,1);
 const id=await start();
 const before=seen.length;
 await call('company-lists',{action:'pause',id});
 assert.equal((await watch(id)).reason,'canceled');
 assert.equal(seen.length,before);
 assert.equal(count('buyer_research_jobs'),0);
});
