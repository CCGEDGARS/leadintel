import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {putCustomerState} from '../src/customer-state.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {settleOptionalGaps} from '../src/company-list-research.js';
import {GRADE_RULE,gradedAgain,marketMapPage,recordMarketMap,restingRefusals} from '../src/company-market-map.js';

// Denmark list 9 (24 Dec 2026, 16 new companies for $3.66): 8 firms the reviewer itself placed in a group the profile
// names were graded 72 to 78, ten score checks were bought twice, and two firms were paid for again hours after the
// list before had graded them. The cases below use another trade as well, since none of it belongs to steel.
const M=globalThis.LeadIntelCompanyLists,now=Date.parse('2026-12-24T18:00:00Z');
const steel='First priority: main contractors that hire in skilled workforce or subcontract steel work. Second priority: Metalworking companies. Mining companies.';
const law='First priority: law firms that advise on construction disputes. Second priority: tax advisers and notary offices.';
const config=(description,type='core')=>({qualityVersion:M.PROFILE_VERSION,profile:{website:'https://seller.example/'},references:[],markets:['Denmark'],profiles:[{id:'p1',type,name:'P',description}],profileMode:'any',signalMode:'off',signals:[],weights:{},minimumScore:80});
const candidate={company:'Firm',domain:'firm.example',identity:{url:'https://firm.example/'},locationEvidence:{url:'https://firm.example/'},commercialFit:{url:'https://firm.example/'},signalMatches:[],matches:[]};
const graded=(description,grade,type='core')=>M.reviewResult({...candidate,profileMatches:[{kind:'profile',profileId:'p1',type,score:75,strength:75,url:'https://firm.example/'}]},
 {decision:'pass',identityConfirmed:true,marketConfirmed:true,commercialFitConfirmed:true,exclusionsChecked:true,supportedProfileIds:['p1'],supportedSignalIds:[],reason:'Checked.',gaps:[],profileStrengths:[{profileId:'p1',reason:'Band 70-79.',...grade}]},config(description,type),now)?.score;

test('a company in a group the profile names, doing its work, is at 80; the rest keep the grade they were given',()=>{
 assert.equal(graded(steel,{segment:'Metalworking companies',doesSegmentWork:true,strength:78}),80);
 assert.equal(graded(steel,{segment:'metalworking companies.',doesSegmentWork:true,strength:72}),80);
 assert.equal(graded(law,{segment:'tax advisers',doesSegmentWork:true,strength:74}),80,'another trade');
 assert.equal(graded(steel,{segment:'Metalworking companies',doesSegmentWork:true,strength:86}),86,'a higher grade stays');
 for(const [why,grade] of [
  ['its work is not shown',{segment:'Metalworking companies',doesSegmentWork:false,strength:78}],
  ['the answer does not say whether it is',{segment:'Metalworking companies',strength:78}],
  ['the group is not in the definition',{segment:'Furniture makers',doesSegmentWork:true,strength:78}],
  ['no group is named',{segment:'',doesSegmentWork:true,strength:78}],
  ['a word for any company is no group',{segment:'companies',doesSegmentWork:true,strength:78}],
  ['an answer in the old form',{strength:78}],
 ])assert.equal(graded(steel,grade),78,why);
 assert.equal(graded(steel,{segment:'Metalworking companies',doesSegmentWork:true,strength:62}),62,'mainly other work');
 // The kept company says what the reviewer itself gave and that the rule made it 80, so a list can be counted afterwards.
 const kept=grade=>M.reviewResult({...candidate,profileMatches:[{kind:'profile',profileId:'p1',type:'core',score:55,strength:55,url:'https://firm.example/'}]},
  {decision:'pass',identityConfirmed:true,marketConfirmed:true,commercialFitConfirmed:true,exclusionsChecked:true,supportedProfileIds:['p1'],supportedSignalIds:[],reason:'Checked.',gaps:[],profileStrengths:[{profileId:'p1',reason:'R.',...grade}]},config(steel),now).profileMatches[0];
 assert.deepEqual((({assessedScore,reviewedScore,segmentRule,score})=>[assessedScore,reviewedScore,segmentRule,score])(kept({segment:'Metalworking companies',doesSegmentWork:true,strength:74})),[55,74,true,80]);
 assert.deepEqual((({assessedScore,reviewedScore,segmentRule,score})=>[assessedScore,reviewedScore,segmentRule,score])(kept({segment:'Metalworking companies',doesSegmentWork:true,strength:84})),[55,84,undefined,84]);
 assert.equal(graded(steel,{segment:'Metalworking companies',doesSegmentWork:true,strength:76},'lookalike'),76);
});

test('a reviewer that confirmed everything and named only optional notes is not asked twice',()=>{
 const criteria={signalMode:'boost',minimumScore:80,profileMode:'any',profiles:[{type:'core',id:'p1'},{type:'trigger-led',id:'p2'}]};
 const review={decision:'needs_evidence',identityConfirmed:true,marketConfirmed:true,commercialFitConfirmed:true,exclusionsChecked:true,supportedProfileIds:['p1'],reason:'Checked.',
  gaps:['No dated buying signal found (optional, not a blocker)','Headcount and turnover unverified (reference only)'],profileStrengths:[{profileId:'p1',strength:84,reason:'Band 80-89: a named group.'}]};
 const settled=settleOptionalGaps(review,criteria);
 assert.deepEqual([settled.decision,settled.gaps,settled.profileStrengths],['pass',[],review.profileStrengths]);
 assert.deepEqual((r=>[r.decision,r.gaps])(settleOptionalGaps({...review,decision:'pass'},criteria)),['pass',[]],'a pass with the same notes');
 assert.equal(settleOptionalGaps({...review,gaps:[...review.gaps,'Steel-building work is not shown; this only ranks the match within the band.']},criteria).decision,'pass','a note that only orders the match');
 assert.equal(settleOptionalGaps({...review,gaps:[...review.gaps,'The market is not shown; this only ranks the match.']},criteria).decision,'needs_evidence');
 for(const [why,over] of [
  ['a real gap',{gaps:[...review.gaps,'Identity unclear']}],
  ['the market was not confirmed',{marketConfirmed:undefined}],
  ['the fit was not confirmed',{commercialFitConfirmed:false}],
  ['no profile was supported',{supportedProfileIds:[]}],
  ['no grade was given',{profileStrengths:[]}],
  ['the grade itself was lowered for the event',{profileStrengths:[{profileId:'p1',strength:74,reason:'No dated buying signal.'}]}],
  ['the company was rejected',{decision:'reject'}],
 ]){const other={...review,...over};assert.equal(settleOptionalGaps(other,criteria),other,why);}
 assert.equal(settleOptionalGaps(review,{...criteria,signalMode:'require'}),review,'a required event stays required');
});

test('old grades of 70 to 79 are measured once more, the highest first; new ones rest while the definition stands',async t=>{
 const f=await buyerJobsFixture(t);await f.DB;
 const criteria={markets:['Denmark'],minimumScore:80,profiles:[{id:'p1',description:steel}]},iso=new Date(now).toISOString();
 const under=(domain,score,proof)=>({url:'https://'+domain+'/',company:domain,status:'rejected',at:'2026-12-24T17:00:00Z',reason:`Reviewed score ${score} is below the required 80.`,...(proof?{proof}:{})});
 const rule={rule:GRADE_RULE,fit:{quote:'We weld steel.',url:'https://x.example/'},signals:[]};
 await recordMarketMap(f.env,workspaceId,'l1',criteria,{seen:[],results:[],reviews:[under('old-72.example',72),under('old-78.example',78),under('old-62.example',62),under('new-74.example',74,rule)]});
 const again=(over={},opts={})=>gradedAgain(f.env,workspaceId,{...criteria,...over},opts);
 assert.deepEqual(await again({profiles:[{id:'other'}]}),[],'graded for another profile');
 assert.deepEqual(await restingRefusals(f.env,workspaceId,criteria,{now:iso}),['new-74.example']);
 assert.deepEqual(await restingRefusals(f.env,workspaceId,{...criteria,minimumScore:70},{now:iso}),[],'it meets a lower minimum');
 assert.deepEqual(await restingRefusals(f.env,workspaceId,{...criteria,profiles:[{id:'p1',description:law}]},{now:iso}),[],'another definition is another question');
 assert.deepEqual(await restingRefusals(f.env,workspaceId,criteria,{now:'2027-02-24T18:00:00Z'}),[],'after 30 days it may be read again');
 assert.deepEqual(await again(),['https://old-78.example/','https://old-72.example/']);
 assert.deepEqual(await again(),['https://old-78.example/','https://old-72.example/'],'a list stopped before it read them uses nothing up');
 const read=(id,reviews)=>recordMarketMap(f.env,workspaceId,id,criteria,{seen:[],results:[],regrade:['old-78.example','old-72.example'],reviews});
 await read('l2',[{url:'https://old-78.example/om',company:'old-78',status:'needs_evidence',check:'identity_quote_not_on_page',at:'2026-12-24T17:30:00Z'}]);
 assert.deepEqual(await again(),['https://old-72.example/'],'read once more without a grade: not offered a third time');
 await read('l3',[{...under('old-72.example',74,rule),at:'2026-12-24T17:40:00Z'}]);
 assert.deepEqual(await again(),[]);
 assert.deepEqual(await restingRefusals(f.env,workspaceId,criteria,{now:iso}),['new-74.example','old-72.example']);
 assert.deepEqual(await again({minimumScore:70}),['https://new-74.example/','https://old-72.example/'],'a list that asks for 70 gets the company graded 74');
 assert.equal((await marketMapPage(f.env,workspaceId,'Denmark',{minimumScore:70})).totals.atOrAbove,3,'the ranked view still shows them');
});

test('a second look that decides nothing leaves the grade; a rejection replaces it',async t=>{
 const f=await buyerJobsFixture(t);await f.DB;
 const criteria={markets:['Denmark'],minimumScore:80,profiles:[{id:'p1',description:steel}]},names=['paused','unproven','wrong'].map(n=>n+'.example');
 const review=(domain,over)=>({url:'https://'+domain+'/',company:domain,status:'needs_evidence',at:'2026-12-24T18:00:00Z',reason:'More evidence needed.',...over});
 await recordMarketMap(f.env,workspaceId,'l1',criteria,{seen:[],results:[],reviews:names.map(d=>review(d,{status:'rejected',at:'2026-12-24T17:00:00Z',reason:'Reviewed score 78 is below the required 80.'}))});
 await recordMarketMap(f.env,workspaceId,'l2',criteria,{seen:names.map(d=>'https://'+d+'/'),regrade:names,results:[],reviews:[review(names[0],{check:'optional_event_grade'}),review(names[1],{check:'commercial_not_supported'}),review(names[2],{status:'rejected',reason:'Company excluded'})]});
 const rows=f.DB.raw.prepare("SELECT domain,state,score,row_json FROM company_market_map ORDER BY domain").all().map(r=>[r.domain,r.state,r.score,Boolean(JSON.parse(r.row_json).regraded),r.row_json.includes('undecided')]);
 assert.deepEqual(rows,[['paused.example','graded',78,false,false],['unproven.example','graded',78,true,false],['wrong.example','refused',null,true,false]]);
 assert.deepEqual(await gradedAgain(f.env,workspaceId,criteria),['https://paused.example/'],'the one that got no answer is offered again');
});

test('a started list reads those companies before its other pages, and remembers which they were',async t=>{
 const f=await buyerJobsFixture(t);await f.DB;
 f.payload.main={...f.payload.main,...profileMain()};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 f.env.COMPANY_LIST_TEST_SERVICES=profileServices();
 await recordMarketMap(f.env,workspaceId,'l1',{markets:['Sweden'],minimumScore:80,profiles:[{id:'icp-core'}]},{seen:['https://unread.example/'],results:[],reviews:[{url:'https://old-78.example/',company:'Old',status:'rejected',at:new Date().toISOString(),reason:'Reviewed score 78 is below the required 80.'}]});
 const send=(params,body,waits=[])=>app.fetch(new Request(f.env.APP_ORIGIN+'/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil:p=>waits.push(p)});
 const {options}=await (await send({options:'1'})).json();
 // The list that graded it holds the page it was graded on: the second look starts there.
 f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json) VALUES('l1',?,?,'x','complete','{}',?)").run(workspaceId,f.users.owner.id,JSON.stringify({results:[],reviews:[
  {url:'https://old-78.example/news',status:'rejected',at:'2026-12-20T10:00:00Z',reason:'Reviewed score 72 is below the required 80.'},{url:'https://www.old-78.example/references',status:'rejected',at:'2026-12-19T10:00:00Z',reason:'Reviewed score 78 is below the required 80.'}]}));
 const reply=await send({},{action:'start',name:'Again',count:10,minimumScore:80,target:{industries:['28']},profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:options.contextFingerprint});
 assert.ok(reply.ok,JSON.stringify(await reply.clone().json()));
 const {list:{id}}=await reply.json(),state=JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);
 assert.deepEqual([state.pending[0].url,state.pending[0].proven,state.regrade],['https://www.old-78.example/references',true,['old-78.example']]);
});
