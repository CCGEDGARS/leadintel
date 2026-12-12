const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('fs');
const path=require('path');
// 12 Dec CI trail: CRM history restored on boot rewrote identical delivery
// state, marking the workspace unsaved while the user only viewed a page.
test('saveDelivery skips identical writes so viewing never dirties the workspace',()=>{
 const ui=fs.readFileSync(path.join(__dirname,'..','delivery-ui.js'),'utf8');
 const fn=ui.match(/function saveDelivery\(\)\{[^\n]*\}/)?.[0]||'';
 assert.match(fn,/localStorage\.getItem\(DELIVERY_STORAGE_KEY\)!==text\)localStorage\.setItem\(DELIVERY_STORAGE_KEY,text\)/);
 const store=new Map(),writes=[];
 const localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>{writes.push(k);store.set(k,v);}};
 let delivery={records:[]};const LeadIntelDelivery={normalizeDeliveryState:v=>({...v})};const window={};const DELIVERY_STORAGE_KEY='d';
 const saveDelivery=new Function('localStorage','LeadIntelDelivery','window','DELIVERY_STORAGE_KEY','state',fn.replace(/delivery/g,'state.value').replace(/state\.valueState/g,'DeliveryState').replace(/Lead[A-Za-z]*state\.value/g,'LeadIntelDelivery')+';saveDelivery();');
 const state={value:delivery};
 saveDelivery(localStorage,LeadIntelDelivery,window,DELIVERY_STORAGE_KEY,state);
 saveDelivery(localStorage,LeadIntelDelivery,window,DELIVERY_STORAGE_KEY,state);
 assert.equal(writes.length,1);
 state.value={records:[{id:1}]};saveDelivery(localStorage,LeadIntelDelivery,window,DELIVERY_STORAGE_KEY,state);
 assert.equal(writes.length,2);
});
