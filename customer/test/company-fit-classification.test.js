const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// Step 4 company fit: the AI assessment is untrusted formatting as well as untrusted content.
// A capitalised or decorated non-buyer label must never default to a buyer and pass the 80+ gate.
const profile={website:'https://seller.example/',priorityOffers:'leadership training; warehouse automation',idealCustomer:'companies operating warehouses',targetMarkets:'Denmark',exclusions:'none'};
const now=new Date().toISOString(),quote='We operate a distribution warehouse in Denmark where our teams pick, sort and move inventory through storage and dispatch operations.';
const candidate={company:'Nordic',domain:'nordic.example',market:'Denmark',evidence:[{url:'https://nordic.example/operations',sourceRead:true,verifiedAt:now,text:'We provide leadership training services to business customers. '+quote}]};
const base={domain:candidate.domain,fit:85,relationship:'buyer',offerId:'offer-1',reason:'The stated warehouse operations are a specific inferred application for automation.',buyerRole:'warehouse operator',evidence:[{sourceId:'source-0',quote}]};
const parse=(over={})=>D.parseBuyerFit(JSON.stringify({companies:[{...base,...over}]}),[candidate],profile)[0];

test('capitalised or decorated non-buyer classifications are never scored as buyers',()=>{
 for(const [label,expected] of [['Competitor','competitor'],['competitor ','competitor'],['COMPETITOR','competitor'],['Direct competitor','competitor'],['Reseller','reseller'],['Distributor','reseller'],['Material supplier','supplier'],['Unrelated','unrelated'],['Not a buyer','unrelated'],['Competitor, not a buyer','competitor']]){
  const result=parse({relationship:label});
  assert.equal(result.buyerFit?.relationship,expected,label);
  const q=D.assessCompanyQualification({...result,researchedAt:now},profile,{},{},Date.now());
  assert.equal(q.automaticEligible,false,label+' must not reach automatic flow');
  assert.equal(q.checked,false,label+' must not be a checked buyer');
  assert.ok(q.gaps.includes('No relevant buyer relationship established from the operating evidence'),label);
 }
});

test('buyer classifications remain buyers regardless of case',()=>{
 for(const label of ['buyer','Buyer',' BUYER ','Potential buyer','Customer']){
  assert.equal(parse({relationship:label}).buyerFit?.relationship,'buyer',label);
 }
});

test('an honest insufficient-evidence answer is not reported as a provider failure',()=>{
 for(const over of [{evidenceStatus:'Insufficient',fit:null,offerId:null,evidence:[]},{evidenceStatus:' INSUFFICIENT ',fit:null,offerId:null,evidence:[]},{relationship:'Unverified',fit:null,offerId:null,evidence:[]},{relationship:'Unknown - insufficient operating evidence',fit:null,offerId:null,evidence:[]}]){
  const result=parse(over);
  assert.equal(result.buyerFit,undefined);
  assert.equal(result.buyerFitIssueCode,'insufficient_evidence',JSON.stringify(over));
 }
});

test('an unrecognised stated classification is rejected for retry instead of defaulting to buyer',()=>{
 const result=parse({relationship:'partner'});
 assert.equal(result.buyerFit,undefined);
 assert.equal(result.buyerFitIssueCode,'invalid_assessment');
 assert.match(result.buyerFitIssue,/did not classify/);
});

test('a missing classification keeps the existing buyer-category inference',()=>{
 assert.equal(parse({relationship:undefined}).buyerFit?.relationship,'buyer');
 assert.equal(parse({relationship:undefined,buyerRole:'competitor in warehouse automation'}).buyerFit?.relationship,'unrelated');
 assert.equal(parse({relationship:undefined,buyerRole:'unverified'}).buyerFitIssueCode,'insufficient_evidence');
});

test('equivalent identifier formats resolve only to the exact supplied choices',()=>{
 for(const over of [{offerId:1},{offerId:'1'},{offerId:'Offer-1'},{offerId:'Warehouse automation'},{offerId:undefined,purchase:'warehouse automation'},{evidence:[{sourceId:0,quote}]},{evidence:[{sourceId:'Source-0',quote}]},{evidence:[{sourceId:'source-0',quoteId:1}]},{fit:'85'},{fit:' 85 '}]){
  const result=parse(over);
  assert.equal(result.buyerFit?.fit,85,JSON.stringify(over));
  assert.equal(result.buyerFit?.purchase,'warehouse automation',JSON.stringify(over));
 }
 for(const over of [{offerId:2},{offerId:'offer-9'},{offerId:'robotics'},{offerId:-1},{offerId:1.5},{offerId:'offer-9',purchase:'warehouse automation'}])assert.equal(parse(over).buyerFitIssue,'The assessment did not select a confirmed offer.',JSON.stringify(over));
 for(const over of [{evidence:[{sourceId:1,quote}]},{evidence:[{sourceId:'source-0',quoteId:99}]},{evidence:[{sourceId:'source-0',quote:'We invented this sentence about a robotic warehouse purchase.'}]}])assert.match(parse(over).buyerFitIssue,/did not cite an exact official first-party quote/,JSON.stringify(over));
 for(const fit of ['85 points','85%','high',101,-1])assert.equal(parse({fit}).buyerFitIssue,'The assessment did not contain a valid fit score.',String(fit));
});

test('need status is read case-insensitively and stays inferred unless evidenced',()=>{
 assert.equal(parse({needStatus:'Evidenced'}).buyerFit.needStatus,'evidenced');
 assert.equal(parse({needStatus:'evidenced'}).buyerFit.needStatus,'evidenced');
 assert.equal(parse({needStatus:'likely'}).buyerFit.needStatus,'inferred');
 assert.equal(parse({}).buyerFit.needStatus,'inferred');
});

test('a saved normalised assessment still re-verifies after reload',()=>{
 const saved=parse({relationship:'Competitor',offerId:1});
 const reloaded=JSON.parse(JSON.stringify(saved));
 const verified=D.verifiedBuyerFit(reloaded,profile);
 assert.equal(verified?.relationship,'competitor');
 assert.equal(verified?.purchase,'warehouse automation');
 assert.equal(verified?.fit,85);
});

test('only an omitted relationship can fall back to the buyer category',()=>{
 for(const relationship of ['',null,false,85,{}]){
  const result=parse({relationship});
  assert.equal(result.buyerFit,undefined,JSON.stringify(relationship));
  assert.equal(result.buyerFitIssueCode,'invalid_assessment');
 }
});

test('missing evidence stays reviewable without retrying a healthy provider',async()=>{
 let calls=0;
 const result=await D.researchBuyerFit([candidate],profile,async()=>{
  calls++;
  return JSON.stringify({companies:[{...base,evidenceStatus:' Insufficient ',fit:null,offerId:null,evidence:[]}]});
 });
 assert.equal(calls,1);
 assert.equal(result[0].buyerFitIssueCode,'insufficient_evidence');
});

test('score order keeps previous scores visible without offering current-company actions',()=>{
 const fs=require('node:fs'),source=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');
 const body=source.match(/function companyDisplayGroups\(view\)\{[\s\S]*?\n\}/)[0];
 const groupsFor=new Function(body+';return companyDisplayGroups;')();
 const row=(company,score,stale=false,eligible=true)=>({company,domain:company.toLowerCase()+'.example',stale,qualification:{qualificationKind:'company',score,eligible,commercial:{}}});
 const view=D.rankCompanyResults({candidates:[row('Relevant',84),row('Strong',97)],potentialMatches:[row('Previous',91,true),row('Pending',null,true,false)]},{assess:c=>c.qualification,isCurrent:c=>!c.stale});
 const groups=groupsFor(view);
 assert.deepEqual(groups.ranked.map(r=>[r.candidate.company,r.scoreState,r.actionable]),[['Strong','current',true],['Previous','previous',false],['Relevant','current',true]]);
 assert.deepEqual(groups.unranked.map(r=>r.candidate.company),['Pending']);
});

test('a stated non-buyer keeps its low score without an offer or a buyer category',()=>{
 for(const over of [{buyerRole:''},{buyerRole:'',offerId:null},{buyerRole:undefined,offerId:null}]){
  const result=parse({fit:0,relationship:'unrelated',evidenceStatus:'sufficient',...over});
  assert.equal(result.buyerFit?.fit,0,JSON.stringify(over));
  assert.equal(result.buyerFit.relationship,'unrelated');
  assert.equal(result.buyerFit.buyerRole,'Not a buyer');
  assert.equal(result.buyerFit.purchase,over.offerId===null?'':'warehouse automation');
  assert.equal(D.verifiedBuyerFit(JSON.parse(JSON.stringify(result)),profile)?.fit,0,'still valid after a reload');
  const q=D.assessCompanyQualification({...result,researchedAt:now},profile,{},{},Date.now());
  assert.equal(q.automaticEligible,false);
 }
 assert.match(parse({buyerRole:''}).buyerFitIssue,/buyer category was missing/);
 assert.match(parse({offerId:null}).buyerFitIssue,/did not select a confirmed offer/);
 assert.match(parse({relationship:'unrelated',buyerRole:'',evidence:[]}).buyerFitIssue,/did not cite/);
});

test('the reason names the offer, never the internal offer number',()=>{
 const fit=parse({reason:'Its warehouses support the sorting component of offer-1 in daily work.',openQuestion:'Is Offer-1 or offer-7 sourced outside?'}).buyerFit;
 assert.equal(fit.reason,'Its warehouses support the sorting component of "warehouse automation" in daily work.');
 assert.equal(fit.openQuestion,'Is "warehouse automation" or the offer sourced outside?');
});
