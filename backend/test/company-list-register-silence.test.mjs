import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Denmark trial 8 (b65057c5, 24 Dec 2026): the register did not answer for three minutes and fifteen companies whose
// industry only the register could confirm were refused for good. The fixture's companies build production equipment,
// and the second target is a law firm's division, so nothing here depends on the steel trade.
const LANES=[1,8];
async function begin(t,lanes,registry,{count=6,industries=['28'],services={}}={}){
 const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.env.COMPANY_LIST_LANES=lanes;
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 f.env.COMPANY_LIST_TEST_SERVICES={...profileServices({count}),...services,registry};
 f.req=(body,params={})=>app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{});
 const fingerprint=(await (await f.req(null,{options:'1'})).json()).options.contextFingerprint;
 const r=await f.req({action:'start',name:'Silent register',count,budget:300,minimumScore:80,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],target:{industries,registryOnly:false},contextFingerprint:fingerprint});
 assert.equal(r.status,200,await r.clone().text());f.id=(await r.json()).list.id;
 f.state=()=>JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(f.id).state_json);
 f.status=()=>f.DB.raw.prepare('SELECT status FROM company_lists WHERE id=?').get(f.id).status;
 f.resume=async()=>{const list=await readCompanyList(f.env,workspaceId,f.id);return f.req({action:'resume',id:f.id,revision:list.revision,contextFingerprint:fingerprint});};
 // One slice, begun when the list's own rest is over.
 f.slice=()=>runCompanyListJobs(f.env,{jobId:f.id,now:Math.max(Date.now(),f.state().nextAttemptAt||0)+1});
 f.run=async(most=60)=>{let n=0;while(['queued','running'].includes(f.status())&&n<most){await f.slice();n++;}return n;};
 return f;
}
const entry=(company,code='289900')=>({status:'found',registry:'SE-TEST',country:'SE',id:'55'+company.replace(/\D/g,'').padStart(6,'0'),name:company+' AB',city:'Stockholm',active:true,statusLabel:'ACTIVE',industry:{code,label:'Registered activity'},employees:null,revenue:null,source:{name:'Test register',url:'https://register.example/'+company,checkedAt:'2026-12-24T12:00:00.000Z'}});
const silence={status:'unavailable',registry:'SE-TEST',country:'SE'};
const names=n=>Array.from({length:n},(_,i)=>'Factory'+i);

for(const lanes of LANES)for(const [kind,industries,code] of [['equipment maker',['28'],'289900'],['law firm',['69'],'691000']])
 test(`companies met while the register is silent are kept once it answers (${kind}, lanes=${lanes})`,async t=>{
  let quiet=true,assessed=0;const base=profileServices({count:6});
  const f=await begin(t,lanes,async({company})=>quiet?silence:entry(company,code),{industries,services:{generate:async p=>{if(p.stage==='assess')assessed++;return base.generate(p);}}});
  await f.slice();await f.slice();
  const waiting=f.state();
  assert.deepEqual(waiting.reviews,[],'nobody is refused for the register\'s silence');
  assert.equal(waiting.pending.filter(task=>task.registerWait).length,6);
  assert.ok(waiting.nextAttemptAt>Date.now(),'the list rests before it asks again');
  quiet=false;await f.run();
  assert.deepEqual((await readCompanyList(f.env,workspaceId,f.id)).results.map(r=>r.company).sort(),names(6));
  assert.equal(assessed,6,'no company is judged, and paid for, twice');
  assert.equal(f.state().registerSilent,undefined);
 });

for(const lanes of LANES)test(`a register that stays silent ends the wait under its own check, and a resumed list tries those companies again (lanes=${lanes})`,async t=>{
 let quiet=true,asked=0;
 const f=await begin(t,lanes,async({company})=>{asked++;return quiet?silence:entry(company);});
 const slices=await f.run();
 assert.equal(f.status(),'incomplete');
 const refused=f.state().reviews;
 assert.deepEqual(refused.map(r=>r.company).sort(),names(6));
 assert.ok(refused.every(r=>r.check==='register_unavailable'&&r.status==='needs_evidence'),JSON.stringify(refused));
 assert.ok(slices<=16,'the wait is bounded: '+slices);assert.ok(asked<=6+10,'one company asks per slice: '+asked);
 quiet=false;
 const resumed=await f.resume();assert.equal(resumed.status,200,await resumed.clone().text());
 await f.run();
 assert.deepEqual((await readCompanyList(f.env,workspaceId,f.id)).results.map(r=>r.company).sort(),names(6));
});

test('a company the register does not hold is still refused at once, and is not tried again for it',async t=>{
 const f=await begin(t,8,async({company})=>company==='Factory0'?{status:'not_found',registry:'SE-TEST',country:'SE'}:entry(company));
 await f.run();
 const review=f.state().reviews.find(r=>r.company==='Factory0');
 assert.equal(review.check,'register_industry_unknown');
 assert.equal((await readCompanyList(f.env,workspaceId,f.id)).results.length,5);
 await f.resume();
 assert.equal(f.state().pending.some(task=>task.url.includes('factory0')),false);
});

test('a company in the wrong industry is refused after the wait: the wait lowers no requirement',async t=>{
 let quiet=true;
 const f=await begin(t,8,async({company})=>quiet?silence:entry(company,company==='Factory1'?'561010':'289900'));
 await f.slice();quiet=false;await f.run();
 assert.deepEqual((await readCompanyList(f.env,workspaceId,f.id)).results.map(r=>r.company).sort(),names(6).filter(n=>n!=='Factory1'));
});

test('a long silence with many companies keeps the saved state small and loses none of them',async t=>{
 let quiet=true;const base=profileServices({count:10}),long='Our work in detail. '.repeat(700);
 const f=await begin(t,8,async({company})=>quiet?silence:entry(company),{count:10,services:{read:async url=>{const page=await base.read(url);return {...page,markdown:page.markdown+'\n'+long};}}});
 for(let i=0;i<4;i++)await f.slice();
 const waiting=f.state().pending.filter(task=>task.registerWait);
 assert.equal(waiting.length,10);
 assert.ok(waiting.filter(task=>task.page).length<=8,'most waiting companies hold no page');
 assert.ok(JSON.stringify(f.state()).length<700000);
 quiet=false;await f.run();
 assert.deepEqual((await readCompanyList(f.env,workspaceId,f.id)).results.map(r=>r.company).sort(),names(10).sort());
});
