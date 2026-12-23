const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const I=require('../strategy-integrity.js'),B=require('../step2-brief-schema.js');
// CI record 23 Dec 2026 (buyer-start-persistence): the strategy signature moved although no answer had changed,
// because the same answers were hashed once as first saved (answered questions only) and once after the Profile
// answer migration (all twelve ids, '' and 'missing' for the unanswered). A saved company then lost "Select for Buyers".
const state=()=>({website:'https://seller.example',targetMarkets:['Sweden'],approved:true,
  answers:{priority_offers:'industrial automation; custom machinery',ideal_customer:'manufacturers',buyer_roles:'Head of Procurement; Chief Operating Officer',exclusions:'none',buying_triggers:'new factory; capacity expansion'},
  answerStatus:{priority_offers:'user',ideal_customer:'accepted',buyer_roles:'user',exclusions:'user',buying_triggers:'user'},
  profile:{companyName:'Seller',priorityOffers:'industrial automation',customerPainPoints:'downtime'},
  market:{strategyApproved:true,icps:[{id:'core',description:'manufacturers',active:true}],signals:[{id:'expansion',name:'Expansion',keywords:'new plant',weight:5,active:true}]}});
// The digest as it was computed before the single shape existed: over the raw object, statuses read as 'user'.
function rawSignature(input){
  const scope=I.material(input),sorted=value=>Array.isArray(value)?value.map(sorted):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>[key,sorted(value[key])])):value;
  const answerStatus=Object.fromEntries(Object.entries(scope.answerStatus).map(([key,value])=>[key,value==='accepted'?'user':value]));
  return I.VERSION+':'+I.digest(JSON.stringify(sorted({...scope,answerStatus,references:{legacy:null}})));
}
const approvedOn=(shape,now)=>{now.market={...now.market,strategyApproval:{version:1,signature:rawSignature(shape),approvedAt:'2026-12-01T00:00:00.000Z'}};return now;};

test('the signature module knows the same twelve answers as the Profile schema',()=>{
  const source=fs.readFileSync(path.join(__dirname,'../strategy-integrity.js'),'utf8'),ids=JSON.parse(source.match(/const ANSWER_IDS=(\[[^\]]+\])/)[1].replaceAll("'",'"'));
  assert.deepEqual(ids,[...B.FIELD_IDS]);
});

test('identical answers give one signature whichever way they are stored',()=>{
  const short=state(),full=B.migrateState(state());
  assert.notDeepEqual(short.answers,full.answers);
  assert.notEqual(rawSignature(short),rawSignature(full),'the raw digests differ: this is the defect');
  assert.equal(I.signature(short),I.signature(full));
  assert.equal(I.researchFingerprint(short),I.researchFingerprint(full));
  const reordered=state();reordered.answers=Object.fromEntries(Object.entries(reordered.answers).reverse());
  assert.equal(I.signature(reordered),I.signature(short));
});

test('an approval made on either stored shape stays current on both, under its original identifier',()=>{
  for(const [at,now] of [[state(),state()],[state(),B.migrateState(state())],[B.migrateState(state()),B.migrateState(state())],[B.migrateState(state()),state()]]){
    const current=approvedOn(at,now);
    assert.equal(I.status(current).current,true);
    assert.equal(I.signature(current),current.market.strategyApproval.signature,'company scores carry this identifier');
  }
});

test('a real change to an answer still withdraws the approval',()=>{
  const edited=approvedOn(B.migrateState(state()),B.migrateState(state()));edited.answers.ideal_customer='hospitals';
  assert.equal(I.status(edited).code,'strategy_stale');
  const added=approvedOn(state(),state());added.answers.value_proposition='Faster commissioning';
  assert.equal(I.status(added).code,'strategy_stale');
  const drafted=approvedOn(state(),state());drafted.answerStatus.ideal_customer='draft';
  assert.equal(I.status(drafted).code,'strategy_stale');
  const goal=approvedOn(state(),state());goal.workspaceGoals={successOutcome:'Ten meetings'};
  assert.equal(I.status(goal).code,'strategy_stale');
});
