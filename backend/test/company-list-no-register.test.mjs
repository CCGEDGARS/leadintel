import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Every country but Denmark: the application reads no business register there. The industry then stands on the company's
// own words alone, and the assessment gives that quote for only 63 of 164 kept companies (Danish lists, December 2026).
// The review every candidate gets is now asked for it; the proof itself is unchanged.
const LANES=[1,8];
async function begin(t,lanes,registry,{count=6,industries=['28'],services={}}={}){
 const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.env.COMPANY_LIST_LANES=lanes;
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 f.env.COMPANY_LIST_TEST_SERVICES={...profileServices({count}),...services,registry};
 f.req=(body,params={})=>app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{});
 const fingerprint=(await (await f.req(null,{options:'1'})).json()).options.contextFingerprint;
 const r=await f.req({action:'start',name:'No register',count,budget:300,minimumScore:80,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],target:{industries,registryOnly:false},contextFingerprint:fingerprint});
 assert.equal(r.status,200,await r.clone().text());f.id=(await r.json()).list.id;
 f.state=()=>JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(f.id).state_json);
 f.status=()=>f.DB.raw.prepare('SELECT status FROM company_lists WHERE id=?').get(f.id).status;
 f.resume=async()=>{const list=await readCompanyList(f.env,workspaceId,f.id);return f.req({action:'resume',id:f.id,revision:list.revision,contextFingerprint:fingerprint});};
 // One slice, begun when the list's own rest is over.
 f.slice=()=>runCompanyListJobs(f.env,{jobId:f.id,now:Math.max(Date.now(),f.state().nextAttemptAt||0)+1});
 f.run=async(most=60)=>{let n=0;while(['queued','running'].includes(f.status())&&n<most){await f.slice();n++;}return n;};
 return f;
}
const none=async()=>({status:'unsupported'});
const stated=(candidate,division='28',quote=`${candidate.company} builds automated production equipment.`)=>({division,url:candidate.website,quote});
const kept=async f=>(await readCompanyList(f.env,workspaceId,f.id)).results;

for(const lanes of LANES)for(const [kind,industries,division] of [['equipment maker',['28'],'28'],['law firm',['69'],'69']])
 test(`the review supplies the industry quote where no register is read (${kind}, lanes=${lanes})`,async t=>{
  const asked=[],calls={assess:0,review:0};
  const f=await begin(t,lanes,none,{industries,services:profileServices({count:6,observe:p=>{if(p.stage in calls)calls[p.stage]++;if(p.stage==='review')asked.push(p);},reviewChange:c=>({industry:stated(c,division)})})});
  await f.run();
  const results=await kept(f);
  assert.equal(results.length,6);
  for(const r of results){
   const check=r.target.checks.find(c=>c.key==='industry');
   assert.equal(check.status,'match');assert.ok(check.evidence.quote.includes(r.company));assert.equal(check.evidence.url,r.website);
   assert.equal(r.industryOpen,undefined);
  }
  assert.ok(asked.every(p=>/has no industry statement yet/.test(p.instructions)&&p.candidate.industryOpen===undefined));
  assert.deepEqual(calls,{assess:6,review:6},'no extra AI call');
 });

for(const lanes of LANES)test(`no proof requirement is lowered: a missing, invented, foreign or outside statement is refused (lanes=${lanes})`,async t=>{
 const answer={Factory0:c=>({industry:stated(c)}),Factory1:()=>({}),Factory2:c=>({industry:stated(c,'28','We are the leading maker of production equipment in Sweden.')}),
  Factory3:c=>({industry:stated(c,'56')}),Factory4:c=>({industry:{...stated(c),url:'https://portal.example/factory4'}}),Factory5:c=>({industry:stated(c,'machinery')})};
 const f=await begin(t,lanes,none,{services:profileServices({count:6,reviewChange:c=>answer[c.company](c)})});
 await f.run();
 assert.deepEqual((await kept(f)).map(r=>r.company),['Factory0']);
 const why=Object.fromEntries(f.state().reviews.filter(r=>r.company).map(r=>[r.company,r.check]));
 assert.deepEqual(why,{Factory1:'industry_not_stated',Factory2:'industry_quote_not_on_page',Factory3:'industry_outside_selection',Factory4:'industry_quote_not_on_page',Factory5:'industry_quote_not_on_page'});
});

test('a quote the assessment already gave needs no question, and a register that is read keeps deciding',async t=>{
 const asked=[],base=profileServices({count:6});
 const services={...base,generate:async p=>{if(p.stage==='review')asked.push(p.instructions);const value=await base.generate(p);return p.stage==='assess'?{...value,industry:{division:'28',url:value.website,quote:value.identity.quote}}:value;}};
 const f=await begin(t,8,none,{services});await f.run();
 assert.equal((await kept(f)).length,6);assert.ok(asked.every(text=>!/has no industry statement yet/.test(text)));
 const g=await begin(t,8,async()=>({status:'not_found',registry:'SE-TEST',country:'SE'}),{services:profileServices({count:6,reviewChange:c=>({industry:stated(c)})})});await g.run();
 assert.equal((await kept(g)).length,0);assert.ok(g.state().reviews.every(r=>r.check==='register_industry_unknown'));
});

test('a true quote from a read page of another site proves nothing about the company',()=>{
 const M=globalThis.LeadIntelCompanyLists,quote='Factory0 builds automated production equipment.',own='https://factory0.example/',other='https://portal.example/factory0';
 const candidate={company:'Factory0',domain:'factory0.example',industryOpen:true},criteria={minimumScore:80,target:{industries:['28'],registryOnly:false}};
 const pages=[{url:own,text:'Welcome to our company website.',readAt:'2026-12-24T10:00:00Z'},{url:other,text:quote,readAt:'2026-12-24T10:00:00Z'}];
 const settle=(url,division='28',read=pages)=>M.settleIndustry(candidate,{industry:{division,url,quote}},criteria,read).gap?.check;
 assert.equal(settle(other),'industry_quote_not_on_page');assert.equal(settle(own),'industry_quote_not_on_page');
 const ownRead=[{...pages[0],text:quote}];
 assert.equal(settle(own,'28',ownRead),undefined);assert.equal(settle(own,'56',ownRead),'industry_outside_selection');
});
