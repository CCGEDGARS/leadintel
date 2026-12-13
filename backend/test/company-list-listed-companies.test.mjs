import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

async function setup(t,lanes){const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.version=1;await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:f.version++,payload:f.payload});if(lanes)f.env.COMPANY_LIST_LANES=String(lanes);return f;}
async function request(f,body,params={},waits=[]){return app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil:p=>waits.push(p)});}
async function start(f,change={}){const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint,waits=[],r=await request(f,{action:'start',name:'Listed companies',count:5,budget:300,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:fingerprint,...change},{},waits);assert.equal(r.status,200,await r.clone().text());const body=await r.json();await Promise.all(waits);return body.list||body;}
async function tick(f,now=Date.now()){const waits=[],noop=async()=>{};await app.scheduled({cron:'* * * * *',scheduledTime:now},f.env,{waitUntil:p=>waits.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);}
async function finish(f,id,limit=30){for(let i=0;i<limit;i++){const list=await readCompanyList(f.env,workspaceId,id);if(['complete','incomplete'].includes(list.status))return list;await tick(f,list.progress.nextAttemptAt?list.progress.nextAttemptAt+1:Date.now());}assert.fail('Company-list scheduler did not finish');}
const stateOf=(f,id)=>JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);
const host=url=>new URL(url).hostname;

// Live list of 2 Dec 2026 (4bfce1b5): the search reached the member lists of a trade association, a suppliers'
// directory and a yellow-pages listing. Each was assessed as if it were one company, refused
// (`company_or_website_missing`, 31 pages) and at most three of its links were followed. Seven of the 25 companies a
// hand search had found are linked from those very pages; the list kept three of them.
// A page that lists companies is a source of companies: each listed company whose own site the page links is queued
// for the same checks as a search hit.
const LIST='https://association9.example/members';
const members=Array.from({length:6},(_,i)=>'Factory'+i);
const listPage='# Members\nThe association has these member companies.\n'+members.map((name,i)=>`- [${name}](https://factory${i}.example/)`).join('\n')+'\n- Factory7 (no website)\n[Follow the association](https://social9.example/association)';
// The model names five linked members, one company the page does not name, and one whose site the page does not link.
const listed=[...members.slice(0,5).map((company,i)=>({company,website:`https://factory${i}.example/`})),{company:'Ghost Works',website:'https://factory5.example/'},{company:'Factory7',website:'https://unlinked8.example/'}];

function memberList(observe=()=>{}){
 const base=profileServices({count:6}),reads=[];
 return {reads,services:{...base,
  search:async()=>[{url:LIST}],
  read:async url=>{reads.push(url);return url===LIST?{url,markdown:listPage}:base.read(url);},
  generate:async p=>{
   observe(p);
   if(p.stage==='plan')return {queries:p.round?[]:['Sweden production equipment manufacturers association members']};
   if(p.stage==='assess'&&p.pages.at(-1).url===LIST)return {company:'',website:'',listed,gaps:[],followupUrls:[]};
   return base.generate(p);
  }}};
}

for(const lanes of [0,8]){
 const how=lanes?`${lanes} lanes`:'one lane';
 test(`the companies a list page links are checked like search hits (${how})`,async t=>{
  const f=await setup(t,lanes),{reads,services}=memberList();
  f.env.COMPANY_LIST_TEST_SERVICES=services;
  const list=await finish(f,(await start(f)).id),state=stateOf(f,list.id);
  assert.deepEqual(state.results.map(r=>r.company).sort(),members.slice(0,5));
  assert.equal(list.status,'complete');
  assert.ok(!reads.some(url=>host(url)==='factory5.example'),'a company the page does not name is not queued');
  assert.ok(!reads.some(url=>host(url)==='unlinked8.example'),'a website the page does not link is not queued');
  assert.ok(!reads.some(url=>host(url)==='social9.example'),'a link the model did not list is not queued');
  const review=state.reviews.find(r=>r.url===LIST);
  assert.equal(review.check,'listed_companies');
  assert.equal(review.status,'resolved','the list page itself is not an open evidence gap');
 });
}

test('the assessment is told how to answer for a page that lists companies',async t=>{
 const prompts=[],f=await setup(t),{services}=memberList(p=>{if(p.stage==='assess')prompts.push(p.instructions);});
 f.env.COMPANY_LIST_TEST_SERVICES=services;
 await finish(f,(await start(f)).id);
 assert.ok(prompts.length>0);
 for(const instructions of prompts)assert.match(instructions,/listed:\[\{company,website\}\]/);
});

test('companies named on a company\'s own page are not taken for a list',async t=>{
 const base=profileServices({count:1}),reads=[],f=await setup(t);
 f.env.COMPANY_LIST_TEST_SERVICES={...base,
  read:async url=>{reads.push(url);const page=await base.read(url);return host(url)==='factory0.example'?{...page,markdown:page.markdown+' Customer: [Factory1](https://factory1.example/)'}:page;},
  generate:async p=>{const answer=await base.generate(p);return p.stage==='assess'?{...answer,listed:[{company:'Factory1',website:'https://factory1.example/'}]}:answer;}};
 const list=await finish(f,(await start(f,{count:2})).id),state=stateOf(f,list.id);
 assert.deepEqual(state.results.map(r=>r.company),['Factory0']);
 assert.ok(!reads.some(url=>host(url)==='factory1.example'));
});

test('an answer whose listed field is not a list is refused like any malformed answer',async t=>{
 const {services}=memberList(),f=await setup(t);
 f.env.COMPANY_LIST_TEST_SERVICES={...services,generate:async p=>p.stage==='assess'&&p.pages.at(-1).url===LIST?{company:'',website:'',listed:'Factory0, Factory1',gaps:[],followupUrls:[]}:services.generate(p)};
 const list=await finish(f,(await start(f)).id),state=stateOf(f,list.id);
 assert.deepEqual(state.results,[]);
 assert.ok(state.receipts.some(r=>r.detail==='field_not_list:listed'),JSON.stringify(state.receipts.map(r=>r.detail).filter(Boolean)));
});

// A register extract or a toplist names companies without linking them (live, 2 Dec 2026: one public page of the
// register's branch list names 16 of the 25 companies of the hand search, none with a link). A search by the
// company's name and the list's market returned the company's own website for 21 of those 25. The own website is the
// hit whose address is made of the company's name; a directory that writes about the company is not taken.
const EXTRACT='https://register9.example/branch/28';
const extractPage='# Machinery manufacturers in Sweden\n1. Factory0 AB, 120 employees\n2. Factory1 AB, 90 employees\n3. Factory2 AB, 60 employees\n4. Nowhere3 AB, 40 employees';
const named=['Factory0 AB','Factory1 AB','Factory2 AB','Nowhere3 AB'].map(company=>({company}));
function registerExtract(){
 const base=profileServices({count:4}),reads=[],searches=[];
 const hits={'Factory0 AB Sweden':['https://directory9.example/factory0','https://factory0.example/'],'Factory1 AB Sweden':['https://factory1.example/about'],'Factory2 AB Sweden':['https://factory2.example/'],'Nowhere3 AB Sweden':['https://directory9.example/nowhere3','https://register9.example/company/nowhere3']};
 return {reads,searches,services:{...base,
  search:async query=>{searches.push(query);return (hits[query]||[EXTRACT]).map(url=>({url}));},
  read:async url=>{reads.push(url);return url===EXTRACT?{url,markdown:extractPage}:base.read(url);},
  generate:async p=>{
   if(p.stage==='plan')return {queries:p.round?[]:['Sweden machinery manufacturers']};
   if(p.stage==='assess'&&p.pages.at(-1).url===EXTRACT)return {company:'',website:'',listed:named,gaps:[],followupUrls:[]};
   return base.generate(p);
  }}};
}

for(const lanes of [0,8]){
 const how=lanes?`${lanes} lanes`:'one lane';
 test(`a company a list names without a link is searched by its name and checked on its own website (${how})`,async t=>{
  const f=await setup(t,lanes),{reads,searches,services}=registerExtract();
  f.env.COMPANY_LIST_TEST_SERVICES=services;
  const list=await finish(f,(await start(f,{count:4})).id),state=stateOf(f,list.id);
  assert.deepEqual(state.results.map(r=>r.company).sort(),['Factory0','Factory1','Factory2']);
  assert.deepEqual(searches.filter(query=>/ AB Sweden$/.test(query)).sort(),['Factory0 AB Sweden','Factory1 AB Sweden','Factory2 AB Sweden','Nowhere3 AB Sweden'],'one search for each listed name');
  assert.ok(!reads.some(url=>host(url)==='directory9.example'),'a directory that writes about the company is not its own website');
  const missing=state.reviews.find(r=>r.check==='listed_site_not_found');
  assert.equal(missing?.company,'Nowhere3 AB');
  assert.equal(missing.url,EXTRACT);
  assert.equal(state.reviews.find(r=>r.check==='listed_companies').url,EXTRACT);
 });
}

test('a company named by two list pages is searched once',async t=>{
 const f=await setup(t),{searches,services}=registerExtract(),SECOND='https://register9.example/branch/28/largest';
 f.env.COMPANY_LIST_TEST_SERVICES={...services,
  search:async query=>/ AB Sweden$/.test(query)?services.search(query):(searches.push(query),[{url:EXTRACT},{url:SECOND}]),
  read:async url=>url===SECOND?{url,markdown:extractPage}:services.read(url),
  generate:async p=>p.stage==='assess'&&p.pages.at(-1).url===SECOND?{company:'',website:'',listed:named,gaps:[],followupUrls:[]}:services.generate(p)};
 await finish(f,(await start(f,{count:4})).id);
 assert.equal(searches.filter(query=>query==='Nowhere3 AB Sweden').length,1);
 assert.equal(searches.filter(query=>query==='Factory0 AB Sweden').length,1);
});

// Live list dfde3f97 (13 Dec 2026): Perplexity answered "NCC DANMARK A/S Denmark" with directories only, so NCC was never
// checked; Firecrawl's web index returned ncc.com first. One Firecrawl-only retry finds the own website.
test('a listed name whose search found only directories is looked up once more in the web index',async t=>{
 const f=await setup(t),{reads,searches,services}=registerExtract(),lookups=[];
 const tagged=(rows,provider)=>Object.defineProperty(rows,'searchProviders',{value:[provider]});
 f.env.COMPANY_LIST_TEST_SERVICES={...services,search:async(query,options={})=>{
  if(!/ AB Sweden$/.test(query))return services.search(query);
  if(options.websiteLookup){lookups.push(query);return tagged(query==='Nowhere3 AB Sweden'?[{url:'https://nowhere3.example/'}]:[],'firecrawl');}
  searches.push(query);return tagged(query==='Nowhere3 AB Sweden'?[{url:'https://directory9.example/nowhere3'}]:(await services.search(query)),'perplexity');
 }};
 const list=await finish(f,(await start(f,{count:4})).id),state=stateOf(f,list.id);
 assert.deepEqual(lookups,['Nowhere3 AB Sweden'],'only the name without an own website is looked up again');
 assert.ok(reads.some(url=>host(url)==='nowhere3.example'),'the own website found in the web index is read');
 assert.equal(state.reviews.filter(r=>r.check==='listed_site_not_found').length,0);
});
