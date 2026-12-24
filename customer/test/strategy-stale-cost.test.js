const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const load=()=>{const file=path.resolve(__dirname,'../strategy-integrity.js');delete require.cache[file];return require(file);};
// A Strategy that no longer matches its approval is the slow case: every older form of it is hashed before the answer
// is no. The page check asked again on every redraw (measured live 24 Dec 2026: 600 ms a time, 16 times after a load).
const pages=(n=40)=>Array.from({length:n},(_,i)=>({id:'e'+i,url:'https://news.example/'+i,title:'Item '+i,text:('Saved page '+i+' ').repeat(200)}));
const state=S=>({approved:true,website:'seller.example',targetMarkets:['Denmark'],answers:{priority_offers:'Steel halls',buyer_roles:'Project manager'},answerStatus:{priority_offers:'user',buyer_roles:'accepted'},
 profile:{companyName:'Seller',priorityOffers:'Steel halls',targetMarkets:['Denmark']},
 market:{strategyApproved:true,icps:[{id:'i1',active:true,description:'Fabricators'}],signals:[{id:'s1',name:'New hall',keywords:'hall',weight:5,active:true}],researchResults:pages(),
  strategyApproval:{version:1,signature:S.VERSION+':'+'a'.repeat(64)}}});
// The hash encodes each text once, so the encoder counts the hashes and their size without a clock.
function hashed(fn){const Original=globalThis.TextEncoder;let bytes=0;globalThis.TextEncoder=class extends Original{encode(text){const out=super.encode(text);bytes+=out.length;return out;}};try{fn();return bytes;}finally{globalThis.TextEncoder=Original;}}

test('an out-of-date Strategy is hashed once, not on every question',()=>{
 const S=load(),s=state(S);const first=hashed(()=>assert.equal(S.status(s).code,'strategy_stale'));assert.ok(first>100000);
 assert.equal(hashed(()=>S.status(structuredClone(s))),0);
 const again=hashed(()=>S.signature(s));assert.ok(again<first/4,`${again} of ${first} bytes hashed again`);
});
test('the open and the saved form of one workspace are both remembered when asked in turn',()=>{
 const S=load(),open=state(S),saved={...state(S),step:5};S.status(open);S.status(saved);
 assert.equal(hashed(()=>{for(let i=0;i<5;i++){S.status(open);S.status(saved);}}),0);
});
test('remembered answers equal fresh ones after every kind of change',()=>{
 const S=load(),s=state(S),same=()=>{const fresh=load();assert.deepEqual(S.status(s),fresh.status(s));assert.equal(S.signature(s),fresh.signature(s));};
 same();
 for(const change of [()=>{s.market.researchResults[3].text+=' changed';},()=>{s.answers.buyer_roles='Owner';},()=>{s.answerStatus.buyer_roles='user';},()=>{s.market.strategyApproval.signature=S.signature(s);},
  ()=>{s.market.signals[0].weight=9;},()=>{s.market.strategyApproval=S.approval(s);},()=>{s.market.icps[0].active=false;}]){const before=S.signature(s);change();same();same();assert.equal(typeof before,'string');}
});
test('approving the Strategy again is seen at once after a remembered refusal',()=>{
 const S=load(),s=state(S);assert.equal(S.status(s).current,false);s.market.strategyApproval=S.approval(s);assert.equal(S.status(s).current,true);
 s.market.researchResults[0].text='Another page';assert.equal(S.status(s).current,false);
});
