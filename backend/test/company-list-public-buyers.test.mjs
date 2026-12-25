import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// The paid list of 25 December 2026 for US public buyers: a state's award page names counties by their short name, and
// a county's own page does not say that it runs a radio network. The award line of the state is the proof.
const AWARDS='https://www.governor.ny.gov/awards',OWN='https://www.hamiltoncountyny.gov/',NAMESAKE='https://www.hamiltonwatch.com/';
const line='Hamilton County will replace the core of its public safety radio network.';
const pages={[AWARDS]:`# New York awards radio funding\n| County | Project |\n| Hamilton | ${line} |`,[OWN]:'Hamilton County, New York. The county seat is Lake Pleasant, New York. Welcome to the county offices.',[NAMESAKE]:'Hamilton makes watches for the United States market and ships them everywhere.'};

async function run(t,target,lanes){
 const f=await buyerJobsFixture(t),main=profileMain();
 f.payload.main={...f.payload.main,...main,targetMarkets:['United States']};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 if(lanes)f.env.COMPANY_LIST_LANES=String(lanes);
 const searches=[],reads=[],asked=[],base=profileServices();
 f.env.COMPANY_LIST_TEST_SERVICES={...base,
  search:async query=>{searches.push(query);return /^Hamilton/.test(query)?[{url:NAMESAKE,title:'Hamilton Watch United States'},{url:OWN,title:'Hamilton County, New York'}]:[{url:AWARDS}];},
  read:async url=>{reads.push(url);return {url,markdown:pages[url]||'Nothing to read here for this address at all.'};},
  generate:async p=>{
   if(p.stage==='plan')return {queries:p.round?[]:['site:*.gov county radio system']};
   if(p.stage!=='assess')return base.generate(p);
   asked.push(p);const page=p.pages.at(-1);
   if(page.url===AWARDS)return {company:'',website:'',listed:[{company:'Hamilton',fullName:'Hamilton County',place:'New York'}],gaps:[]};
   if(page.url!==OWN||!p.pages.some(x=>x.url===AWARDS))return {company:'',website:'',gaps:['No proof of a radio network.']};
   const proof={url:AWARDS,quote:line};
   return {company:'Hamilton County',website:OWN,identity:{url:OWN,quote:'Hamilton County, New York.'},location:{market:'United States',label:'Lake Pleasant',url:OWN,quote:'The county seat is Lake Pleasant, New York.'},commercialFit:{status:'supported',...proof,reason:'Runs a public safety radio network.'},industry:{division:'84',url:OWN,quote:'Welcome to the county offices.'},profileMatches:[{profileId:'icp-core',...proof,strength:85,reason:'Runs a public safety radio network.'}],signalMatches:[]};
  }};
 const headers={Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},address='https://app.fixture.test/api/company-lists?workspace_id='+workspaceId,waits=[];
 const {options}=await (await app.fetch(new Request(address+'&options=1',{headers}),f.env,{waitUntil(){}})).json();
 const reply=await app.fetch(new Request(address,{method:'POST',headers,body:JSON.stringify({action:'start',name:'Counties',count:1,budget:100,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['United States'],target,contextFingerprint:options.contextFingerprint})}),f.env,{waitUntil:p=>waits.push(p)});
 assert.equal(reply.status,200,await reply.clone().text());const body=await reply.json();await Promise.all(waits);
 let list=body.list||body;
 for(let i=0;i<30&&!['complete','incomplete'].includes(list.status);i++){
  const noop=async()=>{},jobs=[],now=list.progress?.nextAttemptAt?list.progress.nextAttemptAt+1:Date.now();
  await app.scheduled({cron:'* * * * *',scheduledTime:now},f.env,{waitUntil:p=>jobs.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});
  await Promise.all(jobs);list=await readCompanyList(f.env,workspaceId,list.id);
 }
 return {searches,reads,asked,state:JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(list.id).state_json)};
}

for(const lanes of [0,8])test(`a county on a state award page is found by its full name and kept on the state's own words (${lanes||'one'} lanes)`,async t=>{
 const {searches,reads,state}=await run(t,{industries:['84']},lanes);
 assert.ok(searches.includes('Hamilton County New York United States'),JSON.stringify(searches));
 assert.ok(!searches.some(query=>query.includes('site:*')),'no search with a site wildcard');
 assert.ok(!reads.includes(NAMESAKE),'the watch maker is not opened');
 assert.deepEqual(state.results.map(r=>[r.company,r.domain,r.commercialFit.url]),[['Hamilton County','hamiltoncountyny.gov',AWARDS]],JSON.stringify(state.reviews));
});

test('a list for other industries asks and searches exactly as before',async t=>{
 const {searches,asked}=await run(t,{industries:['28']});
 assert.ok(searches.includes('Hamilton United States'));
 for(const p of asked){assert.doesNotMatch(p.instructions,/fullName/);assert.equal(p.pages.length,1);}
});
