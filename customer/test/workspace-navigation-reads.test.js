const test=require('node:test');
const assert=require('node:assert/strict');
const isolation=require('../workspace-isolation.js');
const {MAIN_KEY,DISCOVERY_KEY,DISCOVERY_META_KEY,OUTREACH_KEY,RESEARCH_META_KEY,DELIVERY_KEY}=isolation;
const main={website:'https://www.seller.example/',step:6,approved:true,profile:{},targetMarkets:['Sweden']};
const choice={domain:'candidate.example',personId:'p1',workspaceId:'w1',channel:'email'};

function fixture(meta={website:'seller.example'}){
 const state=new Map(),reads=[];
 const storage={getItem(key){reads.push(key);return state.get(key)??null;},removeItem:key=>state.delete(key),setItem:(key,raw)=>state.set(key,raw)};
 const set=(key,obj)=>storage.setItem(key,JSON.stringify(obj));
 set(MAIN_KEY,main);set(DISCOVERY_META_KEY,meta);
 set(DISCOVERY_KEY,{selectedProspects:[{domain:choice.domain,people:[{id:'p1',kept:true}]}],rawResults:[{title:'Evidence'}]});
 set(OUTREACH_KEY,{items:[{domain:choice.domain,channel:'email',selectedPersonId:'p1',approved:true,dossier:{},messageStudioDraft:{}}],messageStudio:{originalScripts:{original:'preserved'}}});
 set(DELIVERY_KEY,{items:[{domain:choice.domain}]});
 return {storage,set,state,reads};
}

test('repeated matching websites need no bulk reads to reconcile or reject a missing handoff',()=>{
 for(const meta of [{website:'seller.example'},{sourceWebsite:'seller.example'},{fingerprint:JSON.stringify({website:'https://seller.example/'})}]){
  const f=fixture(meta),initial=[...f.state];
  for(let i=0;i<20;i++){
   assert.equal(isolation.reconcileLocalWorkspace(f.storage,main).reason,'same-website');
   assert.equal(isolation.hasSavedMessageHandoff(f.storage,main,'w1'),false);
  }
  assert.deepEqual([...f.state],initial);
  assert.equal(f.reads.filter(k=>k!==DISCOVERY_META_KEY).length,0);
 }
});

test('one read for a matching buyer, no reuse across workspace, changed contact or revocation',()=>{
 const f=fixture({website:'seller.example',scriptBuyer:choice});
 assert.equal(isolation.hasSavedMessageHandoff(f.storage,main,'other'),false);
 assert.equal(f.reads.includes(DISCOVERY_KEY),false);
 assert.equal(isolation.hasSavedMessageHandoff(f.storage,main,'w1',true),true);
 assert.equal(f.reads.filter(k=>k===DISCOVERY_KEY).length,1);
 f.set(DISCOVERY_KEY,{pipeline:[{domain:choice.domain,people:[{id:'p1',kept:false}]}]});
 assert.equal(isolation.hasSavedMessageHandoff(f.storage,main,'w1'),false);
 f.set(DISCOVERY_KEY,{pipeline:[{domain:choice.domain,people:[{id:'p2',kept:true}]}]});
 assert.equal(isolation.hasSavedMessageHandoff(f.storage,main,'w1'),false);
 f.storage.setItem(DISCOVERY_KEY,'{broken');
 assert.equal(isolation.hasSavedMessageHandoff(f.storage,main,'w1'),false);
});

test('reopening and then changing website metadata preserves the established isolation and recovery rules',()=>{
 for(const meta of [{website:'other.example'},{}]){
  const f=fixture();f.set(RESEARCH_META_KEY,{website:'seller.example'});
  assert.equal(isolation.reconcileLocalWorkspace(f.storage,main).cleared,false);
  f.set(DISCOVERY_META_KEY,meta);
  const reopened=fixture();reopened.state.clear();for(const [k,v] of f.state)reopened.state.set(k,v);
  const result=isolation.reconcileLocalWorkspace(reopened.storage,main);
  assert.equal(result.reason,meta.website?'website-changed':'legacy-unscoped');
  assert.equal(result.cleared,true);
  assert.equal(reopened.state.has(DISCOVERY_KEY),false);
  assert.equal(reopened.state.has(DELIVERY_KEY),false);
  assert.equal(reopened.state.has(RESEARCH_META_KEY),true);
  assert.deepEqual(JSON.parse(reopened.state.get(OUTREACH_KEY)),{messageStudio:{originalScripts:{original:'preserved'}}});
 }
});

test('unreadable contact and outreach collections cannot authorize a buyer handoff',()=>{
 const f=fixture({website:'seller.example',scriptBuyer:choice});
 f.set(OUTREACH_KEY,{items:{damaged:true}});
 assert.equal(isolation.hasSavedMessageHandoff(f.storage,main,'w1'),false);
 f.set(DISCOVERY_KEY,{pipeline:[null,{domain:choice.domain,people:{damaged:true}}]});
 assert.equal(isolation.hasSavedMessageHandoff(f.storage,main,'w1'),false);
});
