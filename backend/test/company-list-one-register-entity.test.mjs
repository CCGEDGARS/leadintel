import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import {recordMarketMap} from '../src/company-market-map.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

async function setup(t){const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.version=1;await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:f.version++,payload:f.payload});return f;}
async function request(f,body,params={},waits=[]){return app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil:p=>waits.push(p)});}
const input={action:'start',name:'Sized list',count:3,budget:100,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden']};
async function start(f,change={},expected=200){const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint,waits=[],r=await request(f,{...input,contextFingerprint:fingerprint,...change},{},waits);assert.equal(r.status,expected,await r.clone().text());const body=await r.json();await Promise.all(waits);return body.list||body;}
async function tick(f){const waits=[],noop=async()=>{};await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>waits.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);}
async function finish(f,id){for(let i=0;i<12;i++){await tick(f);const list=await readCompanyList(f.env,workspaceId,id);if(['complete','incomplete'].includes(list.status))return list;}assert.fail('Company-list scheduler did not finish');}
const stateOf=(f,id)=>JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);
const found=(company,employees)=>({status:'found',registry:'SE-TEST',country:'SE',id:'55'+company.replace(/\D/g,'').padStart(6,'0'),name:company.toUpperCase()+' AB',city:'Stockholm',active:true,statusLabel:'ACTIVE',industry:{code:'289900',label:'Manufacture of special-purpose machinery'},employees:{count:employees},revenue:null,marketingProtected:false,source:{name:'Test register',url:'https://register.example/'+company,checkedAt:'2026-11-20T12:00:00.000Z'}});

// Found in the live list of 1 Dec 2026 (a195b057): one registered company was kept twice among five — once under its
// own site and once under a hosted careers page ("dansteel.career.emply.com"). Both rows carried the same register
// entry (DK-CVR 10092922). One register entry is one company, whatever address the search found it under.
const target={industries:['28'],registryOnly:true};
test('a company the register knows under one entry is kept once, even when it is found under two addresses',async t=>{
 const f=await setup(t);
 f.env.COMPANY_LIST_TEST_SERVICES={...profileServices({count:3}),registry:async query=>query.company==='Factory2'?found('Factory2',80):found('Factory0',120)};
 const list=await finish(f,(await start(f,{target,count:2})).id),state=stateOf(f,list.id);
 assert.deepEqual(state.results.map(r=>r.company),['Factory0','Factory2'],'Factory1 is the register entry of Factory0 under another address');
 assert.deepEqual(state.results.map(r=>r.target.register.id),['55000000','55000002']);
 assert.equal(list.status,'complete');
});

test('companies the register could not name are never taken for one another',async t=>{
 const f=await setup(t);
 f.env.COMPANY_LIST_TEST_SERVICES={...profileServices({count:3}),registry:async()=>({status:'unavailable',registry:'SE-TEST',country:'SE'})};
 const list=await finish(f,(await start(f,{target:{employees:{min:25,max:250},industries:['28'],registryOnly:true},count:2})).id),state=stateOf(f,list.id);
 assert.deepEqual(state.results.map(r=>r.company),['Factory0','Factory1']);
});

// Denmark test 8 (24 Dec 2026): a "new companies only" list kept two companies of earlier lists again, each found under
// a second web address with the same register entry.
const earlier=(f,register)=>recordMarketMap(f.env,workspaceId,'earlier',{markets:['Sweden'],profiles:[{id:'icp-core'}]},{seen:[],reviews:[],results:[{domain:'first-address.example',website:'https://first-address.example/',company:'Factory0',score:85,registerKey:register}]});
const mapRow=(f,domain)=>{const r=f.DB.raw.prepare("SELECT state,row_json FROM company_market_map WHERE domain=?").get(domain);return r&&{state:r.state,...JSON.parse(r.row_json)};};
test('a company an earlier list holds is not kept again under a second web address, in this list or the next',async t=>{
 const f=await setup(t),asked=[];await earlier(f,'SE-TEST:55000000');
 const services=profileServices({count:3}),read=services.read;
 f.env.COMPANY_LIST_TEST_SERVICES={...services,read:async(...a)=>{asked.push(String(a[0]));return read(...a);},registry:async query=>({...found(query.company,80),ownerConfirmed:true})};
 const list=await finish(f,(await start(f,{target,count:2})).id),state=stateOf(f,list.id);
 assert.deepEqual(state.knownRegisters,['SE-TEST:55000000']);
 assert.deepEqual(state.results.map(r=>r.company),['Factory1','Factory2']);
 assert.equal(state.reviews.find(r=>/factory0/.test(r.url)).check,'known_register_entry');
 assert.deepEqual(state.knownSkipped,['factory0.example'],'counted with the companies left out');
 assert.deepEqual([mapRow(f,'factory0.example').state,mapRow(f,'factory0.example').retry],['refused',false],'not left as a site nobody read');
 assert.equal(mapRow(f,'first-address.example').state,'graded','the company held stays');
 asked.length=0;
 const next=stateOf(f,(await start(f,{target,count:2,name:'Next list'})).id);
 assert.ok(next.knownDomains.includes('factory0.example'),'the second address is known to the next list');
});

test('an entry the register does not tie to the company itself removes nothing',async t=>{
 const f=await setup(t);await earlier(f,'SE-TEST:55000000');
 f.env.COMPANY_LIST_TEST_SERVICES={...profileServices({count:3}),registry:async query=>({...found(query.company,80),ownerConfirmed:false})};
 const list=await finish(f,(await start(f,{target,count:2})).id);
 assert.deepEqual(stateOf(f,list.id).results.map(r=>r.company),['Factory0','Factory1'],'a printed number can be a parent company\'s');
});

test('pausing a list writes what it found to the market map, so the next list knows it',async t=>{
 const f=await setup(t),services=profileServices({count:3});let stop;const reached=new Promise(r=>{stop=r;}),gate=[];
 f.env.COMPANY_LIST_TEST_SERVICES={...services,read:async(...a)=>{if(/factory1/.test(String(a[0]))){stop();await new Promise(r=>gate.push(r));}return services.read(...a);},registry:async query=>({...found(query.company,80),ownerConfirmed:true})};
 const {id}=await start(f,{target,count:3}).then(list=>list);
 const running=(async()=>{for(let i=0;i<6;i++)await tick(f);})();await reached;
 assert.equal((await request(f,{action:'pause',id,revision:0})).status,200);
 const kept=stateOf(f,id).results.map(r=>r.domain);
 assert.deepEqual(kept,['factory0.example']);assert.equal(mapRow(f,'factory0.example')?.state,'graded');
 for(const open of gate)open();await running;
});
