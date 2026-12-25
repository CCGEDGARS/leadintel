import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

async function setup(t){const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.version=1;await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:f.version++,payload:f.payload});return f;}
async function request(f,body,params={},waits=[]){return app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil:p=>waits.push(p)});}
const input={action:'start',name:'Sized list',count:3,budget:100,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden']};
async function start(f,change={},expected=200){const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint,waits=[],r=await request(f,{...input,contextFingerprint:fingerprint,...change},{},waits);assert.equal(r.status,expected,await r.clone().text());const body=await r.json();await Promise.all(waits);return body.list||body;}
async function tick(f){const waits=[],noop=async()=>{};await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>waits.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);}
async function finish(f,id){for(let i=0;i<12;i++){await tick(f);const list=await readCompanyList(f.env,workspaceId,id);if(['complete','incomplete'].includes(list.status))return list;}assert.fail('Company-list scheduler did not finish');}

// Edgars, 25 Dec 2026: show the managers a company prints on its own site before any paid buyer search.
test('a finished list carries who buys and who leads at each company, from its own saved staff page',async t=>{
 const f=await setup(t);f.env.COMPANY_LIST_TEST_SERVICES=profileServices({count:3});
 const {id}=await start(f,{count:2}),list=await finish(f,id),[first,second]=list.results.map(r=>r.domain),url='https://'+first+'/team',at=new Date().toISOString();
 const save=f.DB.raw.prepare('INSERT INTO company_staff_pages(workspace_id,domain,next_at,row_json) VALUES(?,?,?,?)');
 save.run(workspaceId,first,at,JSON.stringify({status:'read',at,pages:'',people:[{name:'Mette Hallager',title:'Purchasing Manager',url},{name:'Jens Hallager',title:'CEO',url},{name:'Ole Hallager',title:'Welder',url}]}));
 const read=async()=>(await (await request(f,null,{id})).json()).list,shown=await read();
 assert.deepEqual(shown.results.map(r=>[r.domain,r.managers]),[[first,{readAt:at,people:[{name:'Mette Hallager',title:'Purchasing Manager',url,purchasing:true},{name:'Jens Hallager',title:'CEO',url}],more:1}],[second,undefined]]);
 f.DB.raw.prepare("UPDATE company_lists SET status='running' WHERE id=?").run(id);
 assert.ok((await read()).results.every(r=>!r.managers),'a running list is read every few seconds and does not carry them');
});
