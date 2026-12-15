const test=require('node:test'),assert=require('node:assert/strict');
const integrity=require('../strategy-integrity.js');

// Opening Buyers asked for the Strategy status 136 times with nothing changed and every
// answer rebuilt and re-hashed the whole strategy (~265 ms each, measured live 15 Dec).
// The status is a pure function of the state, so an unchanged state reuses the answer.
function state(){
 return {approved:true,website:'seller.example',targetMarkets:['Denmark'],profile:{companyName:'Seller',priorityOffers:'Steel manufacturing',targetMarkets:['Denmark']},
  market:{researchResults:[{id:'r1',title:'Hall project'}],researchContextFingerprint:'',icps:[{id:'icp-1',active:true,description:'Fabricators'}],signals:[{id:'s1',name:'New hall',keywords:'hall',weight:5,active:true}]}};
}
function withBrain(fn){const previous=globalThis.LeadIntelCompanyBrain;let calls=0;globalThis.LeadIntelCompanyBrain={unrelatedSignals:()=>{calls++;return [];}};try{return fn(()=>calls);}finally{globalThis.LeadIntelCompanyBrain=previous;}}

test('the same Strategy content is checked once and the answer is reused',()=>withBrain(calls=>{
 const first=integrity.status(state()),second=integrity.status(state());
 assert.deepEqual(second,first);assert.equal(calls(),1);
}));
test('any change to the content recomputes the status',()=>withBrain(calls=>{
 const s=state();const before=integrity.status(s);
 s.market.signals[0].weight=7;integrity.status(s);assert.equal(calls(),2);
 s.approved=false;const after=integrity.status(s);assert.equal(after.code,'profile_unapproved');assert.notDeepEqual(after,before);
}));
test('a replaced Company Brain rule recomputes, and callers cannot change the remembered answer',()=>withBrain(calls=>{
 const first=integrity.status(state());first.current='mutated';first.code='mutated';
 assert.notEqual(integrity.status(state()).code,'mutated');
 const n=calls();globalThis.LeadIntelCompanyBrain={unrelatedSignals:()=>[]};integrity.status(state());
 globalThis.LeadIntelCompanyBrain={unrelatedSignals:()=>[{id:'sales'}]};const stale=integrity.status(state());
 assert.equal(stale.code,'research_stale');assert.equal(calls(),n);
}));
