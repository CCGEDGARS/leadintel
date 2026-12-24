import test from 'node:test';
import assert from 'node:assert/strict';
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
 assert.equal(graded(steel,{segment:'Metalworking companies',doesSegmentWork:true,strength:76},'lookalike'),76);
});

test('a reviewer that confirmed everything and named only optional notes is not asked twice',()=>{
 const criteria={signalMode:'boost',minimumScore:80,profileMode:'any',profiles:[{type:'core',id:'p1'},{type:'trigger-led',id:'p2'}]};
 const review={decision:'needs_evidence',identityConfirmed:true,marketConfirmed:true,commercialFitConfirmed:true,exclusionsChecked:true,supportedProfileIds:['p1'],reason:'Checked.',
  gaps:['No dated buying signal found (optional, not a blocker)','Headcount and turnover unverified (reference only)'],profileStrengths:[{profileId:'p1',strength:84,reason:'Band 80-89: a named group.'}]};
 const settled=settleOptionalGaps(review,criteria);
 assert.deepEqual([settled.decision,settled.gaps,settled.profileStrengths],['pass',[],review.profileStrengths]);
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
 const again=(over={},opts={})=>gradedAgain(f.env,workspaceId,{...criteria,...over},{now:iso,...opts});
 assert.deepEqual(await again({profiles:[{id:'other'}]}),[],'graded for another profile');
 assert.deepEqual(await restingRefusals(f.env,workspaceId,criteria,{now:iso}),['new-74.example']);
 assert.deepEqual(await restingRefusals(f.env,workspaceId,{...criteria,minimumScore:70},{now:iso}),[],'it meets a lower minimum');
 assert.deepEqual(await restingRefusals(f.env,workspaceId,{...criteria,profiles:[{id:'p1',description:law}]},{now:iso}),[],'another definition is another question');
 assert.deepEqual(await restingRefusals(f.env,workspaceId,criteria,{now:'2027-02-24T18:00:00Z'}),[],'after 30 days it may be read again');
 assert.deepEqual(await again(),['https://old-78.example/','https://old-72.example/']);
 assert.deepEqual(await again(),[],'once');
 assert.deepEqual(await again({minimumScore:70}),['https://new-74.example/'],'a list that asks for 70 gets the company graded 74');
 assert.equal((await marketMapPage(f.env,workspaceId,'Denmark',{minimumScore:70})).totals.atOrAbove,3,'the ranked view still shows them');
});
