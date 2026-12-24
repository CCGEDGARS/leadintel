import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Read on 1 Dec 2026: in 19 company lists of one workspace the evidence check refused 385 answers the model had given
// in full, and every refusal was saved with the same sentence. Which check had refused could only be found by replaying
// the answer by hand. The saved review now carries the name of the check; the sentence the list shows stays as it was,
// and the planning request gets the reviews as before.
async function setup(t){const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.version=1;await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:f.version++,payload:f.payload});return f;}
async function request(f,body,params={},waits=[]){return app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil:p=>waits.push(p)});}
async function start(f){const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint,waits=[],r=await request(f,{action:'start',name:'Refused check',count:3,budget:100,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:fingerprint},{},waits);assert.equal(r.status,200,await r.clone().text());const body=await r.json();await Promise.all(waits);return body.list;}
async function tick(f,now=Date.now()){const waits=[],noop=async()=>{};await app.scheduled({cron:'* * * * *',scheduledTime:now},f.env,{waitUntil:p=>waits.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);}
async function finish(f,id){for(let i=0;i<14;i++){const list=await readCompanyList(f.env,workspaceId,id);if(['complete','incomplete'].includes(list.status))return list;await tick(f,list.progress.nextAttemptAt?list.progress.nextAttemptAt+1:Date.now());}assert.fail('Company-list scheduler did not finish');}
const stateOf=(f,id)=>JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);

test('a full answer the evidence check refuses is saved with the name of the check',async t=>{
 const f=await setup(t),plans=[],base=profileServices({count:3,observe:p=>{if(p.stage==='plan')plans.push(p);}});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,generate:async p=>{
  const answer=await base.generate(p);
  // Factory0's answer is complete, but it names the group's holding company, and its identity quote is a line of
  // the page that does not name that company. (A quote on factory0.example for "Factory0" itself identifies it.)
  return p.stage==='assess'&&answer.company==='Factory0'?{...answer,company:'Factory0 Holding',identity:{url:answer.website,quote:'builds automated production equipment.'}}:answer;
 }};
 const list=await finish(f,(await start(f)).id),state=stateOf(f,list.id);
 assert.deepEqual(state.results.map(r=>r.company),['Factory1','Factory2']);
 const refused=state.reviews.find(r=>new URL(r.url).hostname==='factory0.example');
 assert.equal(refused.status,'needs_evidence');
 assert.equal(refused.reason,'Identity, market, selected signal or commercial-fit evidence is incomplete.','the sentence the list shows is unchanged');
 assert.equal(refused.check,'identity_not_named');
 // 6 Dec 2026 (Codex review on #1203): the lead pool counts checked companies, so an assessment-stage gap names
 // the assessed company and its stage — it is a checked non-match, not a directory page and not a close call.
 assert.equal(refused.company,'Factory0 Holding');
 // 23 Dec 2026: the refused answer keeps what it claimed, so a saved run can be graded again; the planner does not get it.
 assert.equal(refused.claimed.company,'Factory0 Holding');
 assert.equal(refused.claimed.identity.quote,'builds automated production equipment.');
 assert.equal(new URL(refused.claimed.identity.url).hostname,'factory0.example');
 assert.ok(JSON.stringify(refused.claimed).length<2500);
 assert.ok(plans.every(p=>(p.gaps||[]).every(g=>!('claimed' in g)&&!('check' in g))),'planning requests carry neither field');
 assert.equal(refused.stage,'assessment');
 const later=plans.filter(p=>(p.gaps||[]).length);
 assert.ok(later.length,'a later planning request carries the reviews');
 for(const p of later)for(const gap of p.gaps)assert.equal(Object.hasOwn(gap,'check'),false,'the planning request is as before');
});

test('the model is told which company is the seller, and an answer without gaps keeps its shape',async t=>{
 // Run 6 (13 Dec 2026): 36 assessments refused a prospect as "the seller's own site" because the seller's website and
 // offers sat unlabeled inside criteria.profile, and 125 refusals carried no reason beyond the generic sentence.
 const f=await setup(t),assessed=[],base=profileServices({count:3,observe:p=>{if(p.stage==='assess')assessed.push(p);}});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,generate:async p=>{
  const answer=await base.generate(p);
  return p.stage==='assess'&&answer.company==='Factory0'?{company:'',website:'',gaps:[]}:answer;
 }};
 const list=await finish(f,(await start(f)).id),state=stateOf(f,list.id);
 assert.ok(assessed.length>0);
 for(const p of assessed){
  assert.ok(p.criteria.seller?.website,'the seller is named as the seller');
  assert.equal(p.criteria.profile.website,undefined,'the seller website is not left inside the customer profile');
 }
 const refused=state.reviews.find(r=>new URL(r.url).hostname==='factory0.example');
 assert.equal(refused.reason,'Identity, market, selected signal or commercial-fit evidence is incomplete.');
 assert.equal(refused.answer,'no company, no website, no gaps');
 assert.equal(list.incompleteChecks.find(r=>r.url===refused.url).answer,'no company, no website, no gaps');
});

for(const lanes of ['','8'])test('a company\'s own page answered as an empty list is assessed once more as that company\'s page'+(lanes?' (production lanes)':''),async t=>{
 // Run 7 (13 Dec 2026, dfde3f97): aarsleff.com/about came back as company:"", listed:[] with no gap, so Per Aarsleff
 // was never assessed. 29 refusals had this shape. Production runs list jobs in lanes (COMPANY_LIST_LANES=8,
 // Codex review on #1289), so both paths are checked.
 const f=await setup(t),retries=[],base=profileServices({count:3});if(lanes)f.env.COMPANY_LIST_LANES=lanes;
 f.env.COMPANY_LIST_TEST_SERVICES={...base,generate:async p=>{
  const answer=await base.generate(p);
  if(p.stage!=='assess'||answer.company!=='Factory0')return answer;
  if(String(p.instructions).includes('These pages are not a list of companies')){retries.push(p);return answer;}
  return {company:'',website:'',listed:[],gaps:[]};
 }};
 const list=await finish(f,(await start(f)).id),state=stateOf(f,list.id);
 assert.equal(retries.length,1,'one more assessment, once');
 assert.ok(state.results.some(r=>r.company==='Factory0'),'the company is assessed and kept on its own pages');
 assert.equal(state.reviews.find(r=>new URL(r.url).hostname==='factory0.example'&&r.answer),undefined);
});

test('a company\'s own page refused with a gap ("no prospect page was supplied") is assessed once more as that company\'s page',async t=>{
 // Scout trial 2 (22 Dec 2026, ea978e76): 20 of 58 checks answered company:"" with a gap such as "No prospect company
 // pages were supplied; the read pages are NCC's own website". ncc.dk and koncepthal.dk were never assessed.
 const f=await setup(t),retries=[],base=profileServices({count:3});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,generate:async p=>{
  const answer=await base.generate(p);
  if(p.stage!=='assess'||answer.company!=='Factory0')return answer;
  if(String(p.instructions).includes('These pages are not a list of companies')){retries.push(p);return answer;}
  return {company:'',website:'',listed:[],gaps:['No prospect company pages were supplied; the read pages are Factory0\'s own website.']};
 }};
 const list=await finish(f,(await start(f)).id),state=stateOf(f,list.id);
 assert.equal(retries.length,1,'one more assessment, once');
 assert.ok(state.results.some(r=>r.company==='Factory0'),'the company is assessed and kept on its own pages');
});

test('the second question names the owner of the website, and a gap without a name is asked about once when the page prints it',async t=>{
 // German list of 24 Dec 2026 (d64ce5da): zueblin.de and koester-bau.de came back without a name twice; hks-querfurt.de and
 // spaleck.de with a gap such as "company name not stated" and no second question.
 const f=await setup(t),retries=[],base=profileServices({count:3});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,
  read:base.read&&(async(url,...rest)=>{const page=await base.read(url,...rest),data=page.data||page;if(new URL(url).hostname==='factory0.example'){for(const key of ['markdown','text'])if(data[key])data[key]+='\nFactory0 GmbH, Example Street 1';}return page;}),
  generate:async p=>{
   const answer=await base.generate(p);
   if(p.stage!=='assess'||answer.company!=='Factory0')return answer;
   if(String(p.instructions).includes('These pages are not a list of companies')){retries.push(p);return answer;}
   return {company:'',website:'',listed:[],gaps:['Company name not stated with a quotable identity line.']};
  }};
 const list=await finish(f,(await start(f)).id),state=stateOf(f,list.id);
 assert.equal(retries.length,1,'one more assessment, once');
 assert.match(retries[0].instructions,/owner of this website is called "Factory0 GmbH"/);
 assert.match(retries[0].instructions,/website to https:\/\/factory0\.example\//);
 assert.ok(state.results.some(r=>r.company==='Factory0'));
});

test('a portal without a company name on its page is not asked about twice, and an owner the answer still leaves out is refused',async t=>{
 const f=await setup(t),asked=[],base=profileServices({count:3});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,generate:async p=>{
  const answer=await base.generate(p);
  if(p.stage!=='assess'||answer.company!=='Factory0')return answer;
  asked.push(p);return {company:'',website:'',listed:[],gaps:['The page is a directory of data sets.']};
 }};
 const list=await finish(f,(await start(f)).id),state=stateOf(f,list.id);
 assert.ok(!asked.some(p=>String(p.instructions).includes('These pages are not a list of companies')));
 assert.ok(!state.results.some(r=>r.company==='Factory0'),'the name on the page alone keeps nobody');
});

for(const named of [false,true])test(named?'a named company with a gap still gets its linked page read':'a site that names no company gets no further reads of its contact and about pages',async t=>{
 const f=await setup(t),read=[],base=profileServices({count:3});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,
  read:async(url,...rest)=>{read.push(url);const page=await base.read(url,...rest);return new URL(url).hostname==='factory0.example'?{...page,markdown:page.markdown+' [Contact](https://factory0.example/contact)'}:page;},
  generate:async p=>{
   const answer=await base.generate(p);
   if(p.stage!=='assess'||answer.company!=='Factory0')return answer;
   return {company:named?'Factory0':'',website:named?answer.website:'',listed:[],gaps:['The page is a directory of data sets.'],followupUrls:['https://factory0.example/contact']};
  }};
 await finish(f,(await start(f)).id);
 assert.equal(read.includes('https://factory0.example/contact'),named);
});
