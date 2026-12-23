import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Owner decision, 12 Dec 2026 (Ercon Denmark runs 3799c503, 34c104f6, f627ec64): contractors that verifiably do the work the offer serves
// never publish a dated need. Run f627ec64 kept the reviewer's reasons: contractors the profile ranks first were held at
// 55–79 because 'the pages name no steel scope, subcontracting or workforce-hiring need'. Strength now measures fit to
// the profile's own definition; use of the offer is inferred, and dated events only add the separate bonus.
async function setup(t){const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.version=1;await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:f.version++,payload:f.payload});return f;}
async function request(f,body,params={},waits=[]){return app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),f.env,{waitUntil:p=>waits.push(p)});}
async function tick(f){const waits=[],noop=async()=>{};await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>waits.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);}
async function finish(f,id){for(let i=0;i<12;i++){await tick(f);const list=await readCompanyList(f.env,workspaceId,id);if(['complete','incomplete'].includes(list.status))return list;}assert.fail('Company-list scheduler did not finish');}
const stateOf=(f,id)=>JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);

test('a reviewed profile fit without any dated event can clear an 80 minimum, and the review prompt says so',async t=>{
 const f=await setup(t),prompts=[],base=profileServices({count:3,observe:p=>prompts.push(p)});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,generate:async p=>{
  const answer=await base.generate(p);
  if(p.stage==='assess')answer.signalMatches=[];
  if(p.stage==='review')answer.profileStrengths=(answer.supportedProfileIds||[]).map(profileId=>({profileId,strength:p.candidate.company==='Factory0'?82:78,reason:'Band 70-79: plausible use; a named project type would lift it.'}));
  return answer;
 }};
 const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint,waits=[];
 const r=await request(f,{action:'start',name:'Fit without event',count:3,budget:100,minimumScore:80,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:fingerprint},{},waits);
 await Promise.all(waits);const started=await r.json();assert.ok(r.ok,JSON.stringify(started));
 const list=await finish(f,started.list?.id||started.id),state=stateOf(f,list.id);
 assert.deepEqual(state.results.map(x=>[x.company,x.score,x.signalBonus]),[['Factory0',82,0]],JSON.stringify(state.reviews?.slice(-3)));
 const low=state.reviews.filter(x=>/Reviewed score 78 is below the required 80/.test(x.reason));
 assert.ok(low.length,'the gate itself is unchanged');
 for(const x of low)assert.match(x.reason,/icp-core 78: Band 70-79: plausible use; a named project type would lift it\. Reviewer: \S/,'the rejection keeps the reviewer\'s own reasons');
 const instructions=prompts.find(p=>p.stage==='review').instructions;
 assert.match(instructions,/80–89 when the read pages show the company is the kind of customer the definition names and does the work the definition describes\./);
 assert.match(instructions,/The company never has to publish that it buys, subcontracts, hires or needs the selected offer; its use of the offer is inferred from the definition\./);
 assert.match(instructions,/A company the read pages show in a named segment and doing that segment's work scores at least 80 even when its pages are short\. Never lower a grade because the pages do not show project scale, references, the seller's own product or service, or how the company would use it; those only rank within a band\./,'thin pages are not a reason to grade a confirmed segment member under 80');
 assert.doesNotMatch(instructions,/documented operations are thin or unclear/,'the old thin-pages escape hatch is gone');
 assert.match(instructions,/Give each grade a one-sentence reason naming its band and, below 80, what evidence the next band would need\./);
 assert.match(instructions,/A missing published need, tender, hiring post, named scope of work or other dated buying event never lowers profile strength\./);
 assert.match(instructions,/The commercial application is confirmed when the read pages show the company does the work a selected profile's definition describes; a missing published need for the offer is never a gap\./);
 const assess=prompts.find(p=>p.stage==='assess').instructions;
 assert.match(assess,/supported when a quoted operation shows the company is the kind of customer a selected profile's definition names and does the work that definition describes\./);
 assert.match(assess,/a missing published need, dated event, headcount or turnover never makes commercial fit unknown\./);
});

// Controlled review responses, not a reconstruction of the unavailable run 8.
// The contractor names come from the Danish comparator. No live demand is asserted.
test('NCC Danmark and Per Aarsleff: a missing optional event must not decide a core grade',async()=>{
 const {eventGradeConflict}=await import('../src/company-list-research.js');
 const criteria={signalMode:'boost',profiles:[{type:'core',id:'core'}],minimumScore:80};
 const gap='Needs dated buying event';
 const ncc={company:'NCC Danmark',decision:'needs_evidence',gaps:[gap]};
 const pa={company:'Per Aarsleff',decision:'pass',supportedProfileIds:['core'],profileStrengths:[{profileId:'core',strength:76,reason:'No dated buying signal.'}]};
 for(const review of [ncc,pa]){
  assert.equal(eventGradeConflict(review,criteria),true);
  assert.equal(eventGradeConflict(review,{...criteria,signalMode:'require'}),false);
  for(const type of ['opportunity-led','trigger-led'])assert.equal(eventGradeConflict(review,{...criteria,profiles:[{type}]}),false);
 }
 assert.equal(eventGradeConflict({...ncc,gaps:[gap,'Identity unclear']},criteria),false);
 for(const mixed of ['Missing identity and dated buying event','No dated buying event and no local operations','No dated buying event. Identity unclear.']){
  assert.equal(eventGradeConflict({...ncc,gaps:[mixed]},criteria),false);
 }
 assert.equal(eventGradeConflict({...ncc,marketConfirmed:false},criteria),false);
 assert.equal(eventGradeConflict({...ncc,gaps:gap},criteria),false);
 assert.equal(eventGradeConflict({...ncc,gaps:[],reason:'No dated event found.'},{...criteria,profiles:[{type:'lookalike'}]}),true);
 assert.equal(eventGradeConflict({...pa,supportedProfileIds:[]},criteria),false);
 assert.equal(eventGradeConflict({...ncc,decision:'reject'},criteria),false);
 assert.equal(eventGradeConflict({...pa,profileStrengths:[{strength:76,reason:'Operations unclear.'}]},criteria),false);
});

for(const lanes of [1,4])test('only one corrective review, and a second refusal still blocks the company, lanes='+lanes,async t=>{
 const f=await setup(t),base=profileServices({count:3}),calls=new Map();
 f.env.COMPANY_LIST_LANES=lanes;
 f.env.COMPANY_LIST_TEST_SERVICES={...base,generate:async p=>{
  const answer=await base.generate(p);
  if(p.stage!=='review')return answer;
  const name=p.candidate.company;
  calls.set(name,(calls.get(name)||0)+1);
  if(p.instructions.includes('Correct the optional-event grading error')&&name!=='Factory2')return answer;
  if(name==='Factory1')return {...answer,profileStrengths:[{profileId:'icp-core',strength:76,reason:'No dated buying signal.'}]};
  return {...answer,decision:'needs_evidence',gaps:['Needs dated buying event']};
 }};
 const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint,waits=[];
 const res=await request(f,{action:'start',name:'Optional event',count:3,budget:100,minimumScore:80,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:fingerprint},{},waits);
 await Promise.all(waits);const started=await res.json();assert.ok(res.ok,JSON.stringify(started));
 const list=await finish(f,started.list?.id||started.id);
 assert.deepEqual(list.results.map(r=>r.company).sort(),['Factory0','Factory1']);
 assert.deepEqual([...calls.values()],[2,2,2]);
 const state=stateOf(f,list.id);
 assert.equal(state.reviews.filter(r=>r.check==='optional_event_grade').length,3);
 assert.equal(state.reviews.filter(r=>r.check==='optional_event_grade'&&r.status==='resolved').length,2);
 const saved=await request(f,{action:'save',id:list.id,revision:list.revision});
 assert.equal(saved.status,200,await saved.clone().text());
 const reopened=(await (await request(f,null,{id:list.id})).json()).list;
 assert.equal(reopened.saved,true);
 assert.deepEqual(reopened.results.map(r=>[r.company,r.score,r.signalBonus]).sort(),[['Factory0',90,0],['Factory1',90,0]]);
 assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM crm_companies').get().n,2);
 assert.ok(list.results.every(r=>r.signalBonus===0&&r.buyingIntent==='unconfirmed'));
});

test('Danish contractors can pass the actual evidence gate with no buying date or bonus',()=>{
 const M=globalThis.LeadIntelCompanyLists;
 const config={qualityVersion:M.PROFILE_VERSION,profile:{website:'https://ercon.lv/'},references:[],markets:['Denmark'],
  profiles:[{id:'icp-core',type:'core',name:'Construction contractors'}],profileMode:'any',signalMode:'off',signals:[],weights:{}};
 // Short excerpts from each company's own contact and operations pages, checked 16 Dec 2026.
 for(const [company,url,quote,label,workUrl,work] of [
  ['NCC Danmark','https://www.ncc.dk/kontakt-os/','Hovedkontor, NCC Danmark Tobaksvejen 2A 2860 Søborg','Søborg',
   'https://www.ncc.dk/om-ncc/','NCC er en af de førende entreprenørvirksomheder i Norden.'],
  ['Per Aarsleff','https://www.aarsleff.dk/kontakt','Per Aarsleff A/S Hasselager Allé 5 8260 Viby J Danmark','Viby J',
   'https://www.aarsleff.dk/om-aarsleff/anl%C3%A6g-byggeri','planlægger og gennemfører vi komplekse projekter inden for infrastruktur, klimatilpasning, miljø, energi og byggeri.']
 ]){
  const operation={url:workUrl,quote:work,reason:'Construction activity documented by the contractor.'};
  const candidate=M.assess({company,website:url,identity:{url,quote},location:{url,quote,label,market:'Denmark'},
   commercialFit:{...operation,status:'supported'},profileMatches:[{...operation,profileId:'icp-core',strength:82}]},
   config,[{url,text:quote},{url:workUrl,text:work}]);
  assert.ok(candidate,company);
  const review={decision:'pass',reason:'Contractor operations verified.',supportedProfileIds:['icp-core'],
   identityConfirmed:true,commercialFitConfirmed:true,marketConfirmed:true,exclusionsChecked:true};
  const result=M.reviewResult(candidate,review,config);
  assert.equal(result.score,82);
  assert.equal(result.signalBonus,0);
  assert.equal(result.buyingIntent,'unconfirmed');
  assert.equal(M.reviewResult(candidate,review,{...config,signalMode:'require'}),null);
 }
});

// Denmark trial 3, 23 Dec 2026: gap wordings as the reviewer wrote them for companies it had found and read. The
// criteria are the ones every Ercon list uses: core, lookalike and trigger-led profiles in "any" mode, signals boost.
test('a list that also selects a trigger-led profile rechecks a core grade refused over an optional signal',async()=>{
 const {eventGradeConflict}=await import('../src/company-list-research.js');
 const criteria={signalMode:'boost',profileMode:'any',profiles:[{type:'core',id:'core'},{type:'lookalike',id:'look'},{type:'trigger-led',id:'trig'}],minimumScore:80};
 const refused=gaps=>({decision:'needs_evidence',gaps});
 for(const gaps of [
  ['Headcount and turnover unverified (reference only)','No verified dated buying signal tied to steel or workforce demand'],
  ['No dated buying signals found; buying intent unconfirmed','Headcount and turnover unverified (reference only)'],
  ['No dated buying signal found (reference only; optional in boost mode).','Company size and turnover not stated on read pages (reference only, not scored).'],
  ['Trigger-led match requires a signal matching the saved hall definition; the only dated event found is a bridge renovation contract.'],
  ["Commercial application to seller's steel fabrication/workforce rental offer not evidenced (no subcontracting or staffing demand shown).",'No dated buying event within the past year found on the read pages.'],
 ])assert.equal(eventGradeConflict(refused(gaps),criteria),true,gaps[0]);
 for(const gaps of [
  ['No dated buying signal or explicit subcontracting demand was evidenced.','Role as contractor versus pure metalworking subcontractor is unclear.'],
  ['Headcount and turnover unverified (reference only)'],
  ['No dated buying signal and no Danish operations shown'],
  ['Identity, market, selected signal or commercial-fit evidence is incomplete.'],
 ])assert.equal(eventGradeConflict(refused(gaps),criteria),false,gaps[0]);
 assert.equal(eventGradeConflict(refused(['No dated buying signal found.']),{...criteria,profileMode:'all'}),false);
 assert.equal(eventGradeConflict(refused(['No dated buying signal found.']),{...criteria,signalMode:'require'}),false);
 assert.equal(eventGradeConflict(refused(['No dated buying signal found.']),{...criteria,profiles:[{type:'core'},{type:'opportunity-led'}]}),false);
 assert.equal(eventGradeConflict({...refused(['No dated buying signal found.']),identityConfirmed:false},criteria),false);
});
