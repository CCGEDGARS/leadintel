const test=require('node:test');
const assert=require('node:assert/strict');
const D=require('../discovery-engine.js');
const stamp=new Date().toISOString();
const profile={website:'https://seller.example/',priorityOffers:'warehouse automation',idealCustomer:'warehouse operators',targetMarkets:'Denmark',exclusions:'none'};
const quote='We operate a warehouse in Denmark where our teams pick and sort stock for daily distribution to commercial clients.';
const candidate={company:'Example',domain:'nordic.example',market:'Denmark',evidence:[{url:'https://nordic.example/operations',sourceRead:true,verifiedAt:stamp,text:quote}]};
function read(buyerRole,relationship){
 const row={domain:candidate.domain,relationship,buyerRole,fit:97,offerId:'offer-0',reason:'The warehouse operates a distribution line that may require automation.',evidence:[{sourceId:'source-0',quote}]};
 return D.parseBuyerFit(JSON.stringify({companies:[row]}),[candidate],profile)[0];
}
test('missing relationship does not turn a negative or unverified label into a checked customer',()=>{
 for(const role of ['not a buyer','Not a potential customer','non-buyer','Distributor','Supplier','Vendor','not verified','undetermined','No fit']){
  const r=read(role);
  assert.notEqual(r.buyerFit?.relationship,'buyer',role);
  const reopened=JSON.parse(JSON.stringify({...r,researchedAt:stamp}));
  const q=D.assessCompanyQualification(reopened,profile,{},{},Date.now());
  assert.equal(q.checked,false,role);assert.equal(q.automaticEligible,false,role);
 }
});
test('a malformed or directly contradictory role needs review even at 97 points',()=>{
 for(const role of [{},['buyer'],true,9,'not a buyer','unverified','direct competitor']){
  const r=read(role,'buyer');
  assert.equal(r.buyerFit,undefined,JSON.stringify(role));assert.ok(r.buyerFitIssueCode);
 }
});
test('real operating roles still qualify when the legacy classification is absent',()=>{
 for(const role of ['warehouse operator','supplier quality engineer','supplier management team','buyer']){
  const r=read(role);assert.equal(r.buyerFit?.relationship,'buyer',role);
  assert.equal(r.buyerFit.fit,97);
 }
});
test('a distributor can purchase the confirmed offer when buyer is explicitly established',()=>{
 const explicit=read('Distributor','buyer');
 assert.equal(explicit.buyerFit?.relationship,'buyer');assert.equal(explicit.buyerFit.fit,97);
 assert.notEqual(read('Distributor').buyerFit?.relationship,'buyer');
 assert.equal(read('Distributor (not a buyer)','buyer').buyerFit,undefined);
});
