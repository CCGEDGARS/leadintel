import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

async function setup(t,lanes){const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.version=1;await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:f.version++,payload:f.payload});if(lanes)f.env.COMPANY_LIST_LANES=String(lanes);return f;}
async function request(f,body,params={},waits=[]){return app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil:p=>waits.push(p)});}
async function start(f,change={}){const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint,waits=[],r=await request(f,{action:'start',name:'Pages per site',count:3,budget:300,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:fingerprint,...change},{},waits);assert.equal(r.status,200,await r.clone().text());const body=await r.json();await Promise.all(waits);return body.list||body;}
async function tick(f,now=Date.now()){const waits=[],noop=async()=>{};await app.scheduled({cron:'* * * * *',scheduledTime:now},f.env,{waitUntil:p=>waits.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);}
async function finish(f,id,limit=30){for(let i=0;i<limit;i++){const list=await readCompanyList(f.env,workspaceId,id);if(['complete','incomplete'].includes(list.status))return list;await tick(f,list.progress.nextAttemptAt?list.progress.nextAttemptAt+1:Date.now());}assert.fail('Company-list scheduler did not finish');}
const stateOf=(f,id)=>JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);
const host=url=>new URL(url).hostname;

// Live list of 2 Dec 2026 (4bfce1b5, 25 asked, 600 operations): 82 of the 253 queued pages sat on six websites that
// gave one company between them (18, 14, 14, 13, 12 and 11 pages), while 95 % of the companies the lists kept had at
// most four pages of their own site queued and 98 % at most six. The allowance ran out with 20 of 25 kept.
// One website gets six pages in a list; what the search or a follow-up offers beyond that is not queued.
const SITE='wholesaler9.example';

// Ten search hits on one website that never qualifies, then the three factories.
function searchHits(){
 const base=profileServices({count:3}),reads=[];
 return {reads,services:{...base,
  search:async query=>/first/.test(query)?Array.from({length:10},(_,i)=>({url:`https://${SITE}/products/${i}`})):base.search(),
  read:async url=>{reads.push(url);return host(url)===SITE?{url,markdown:`Wholesaler9 sells steel plates and profiles from stock. Product page ${url}`}:base.read(url);},
  generate:async p=>{
   if(p.stage==='plan')return {queries:p.round?[]:['first query','second query']};
   if(p.stage==='assess'&&host(p.pages.at(-1).url)===SITE)return {company:'Wholesaler9',website:`https://${SITE}/`,gaps:['No manufacturing operation is stated.'],followupUrls:[]};
   return base.generate(p);
  }}};
}

// One search hit on a website whose every page proposes three further pages of the same website.
function followUps(){
 const base=profileServices({count:3}),reads=[];
 return {reads,services:{...base,
  search:async query=>/first/.test(query)?[{url:`https://${SITE}/a`}]:base.search(),
  read:async url=>{reads.push(url);if(host(url)!==SITE)return base.read(url);const path=new URL(url).pathname;return {url,markdown:`Wholesaler9 sells steel plates and profiles from stock. `+[1,2,3].map(n=>`[More ${n}](https://${SITE}${path}${n})`).join(' ')};},
  generate:async p=>{
   if(p.stage==='plan')return {queries:p.round?[]:['first query','second query']};
   const page=p.pages.at(-1);
   if(p.stage==='assess'&&host(page.url)===SITE){const path=new URL(page.url).pathname;return {company:'Wholesaler9',website:`https://${SITE}/`,gaps:['No manufacturing operation is stated.'],followupUrls:[1,2,3].map(n=>`https://${SITE}${path}${n}`)};}
   return base.generate(p);
  }}};
}

for(const lanes of [0,8]){
 const how=lanes?`${lanes} lanes`:'one lane';
 test(`a website gets at most six pages from search hits (${how})`,async t=>{
  const f=await setup(t,lanes),{reads,services}=searchHits();
  f.env.COMPANY_LIST_TEST_SERVICES=services;
  const list=await finish(f,(await start(f)).id),state=stateOf(f,list.id);
  assert.equal(reads.filter(url=>host(url)===SITE).length,6,'pages read on the one website');
  assert.equal(state.seen.filter(url=>host(url)===SITE).length,6,'pages queued on the one website');
  assert.deepEqual(state.results.map(r=>r.company).sort(),['Factory0','Factory1','Factory2']);
  assert.equal(list.status,'complete');
 });
 test(`a website gets at most six pages from follow-ups (${how})`,async t=>{
  const f=await setup(t,lanes),{reads,services}=followUps();
  f.env.COMPANY_LIST_TEST_SERVICES=services;
  const list=await finish(f,(await start(f)).id),state=stateOf(f,list.id);
  assert.equal(reads.filter(url=>host(url)===SITE).length,6,'pages read on the one website');
  assert.equal(state.seen.filter(url=>host(url)===SITE).length,6,'pages queued on the one website');
  assert.deepEqual(state.results.map(r=>r.company).sort(),['Factory0','Factory1','Factory2']);
  assert.equal(list.status,'complete');
 });
}
