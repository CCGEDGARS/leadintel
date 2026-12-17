const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const model=require('../attention-centre-model.js');

function fixture(){
 const reads=[],requests=[],timers=new Map(),events={},notices=[];
 let serial=0;
 const schedule=(fn,ms)=>{timers.set(++serial,{fn,ms});return serial;};
 const mock=()=>({dataset:{},children:[],addEventListener(){},setAttribute(){},append(...nodes){this.children.push(...nodes);},appendChild(n){this.children.push(n);},replaceChildren(){this.children=[];},querySelector(){return null;}});
 const trigger=mock(),list=mock(),message=mock(),drawer=mock(),summary=mock();
 drawer.querySelector=s=>s==='.attention-list'?list:s==='[data-provider-check-message]'?message:null;
 trigger.querySelector=s=>s==='[data-attention-summary]'?summary:null;
 const bridge={session:{authenticated:true,user:{id:'u1'}},workspace:{id:'w1'},status:'synced'};
 const document={readyState:'complete',addEventListener(){},getElementById:id=>({'workspace-attention':trigger,'workspace-attention-drawer':drawer})[id],
  createElement:mock,querySelector:s=>s==='[data-provider-check-message]'?message:null};
 const window={document,LeadIntelServerBridge:bridge,LeadIntelAttentionModel:model,
  addEventListener:(name,fn)=>{events[name]=fn;},dispatchEvent:e=>notices.push(e.detail),
  CustomEvent:class{constructor(name,{detail}){this.detail=detail;}},AbortController,
  localStorage:{getItem(key){reads.push(key);return null;}},
  setInterval(){},setTimeout:schedule,clearTimeout:id=>timers.delete(id),
  fetch:(url,opts)=>new Promise(resolve=>requests.push({url,opts,resolve}))};
 vm.runInNewContext(fs.readFileSync(require.resolve('../attention-centre.js'),'utf8'),{window,setTimeout:schedule,clearTimeout:window.clearTimeout,AbortController});
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 async function answer(start,providers=[]){
  for(const req of requests.slice(start,start+2))req.resolve({ok:true,json:async()=>({providers:req.url.includes('/ai/')?providers:[]})});
  await settle();
 }
 return {window,bridge,api:window.LeadIntelAttention,events,requests,notices,timers,reads,message,summary,answer,settle};
}
const exhausted=[{provider:'gemini',configured:true,credit_issue:{code:'credits_exhausted',source:'customer'}}];

test('a current provider receipt avoids repeatedly opening the complete workspace for historical alerts',async()=>{
 const f=fixture();await f.answer(0);
 f.reads.length=0;
 for(let i=0;i<20;i++)f.api.refresh();
 assert.equal(f.reads.length,0);
 assert.equal(f.requests.length,2);
});

test('a stalled response body is bounded, preserves confirmed issues and allows a real manual retry',async()=>{
 const f=fixture();await f.answer(0,exhausted);
 const first=f.api.recheck();
 for(const req of f.requests.slice(2))req.resolve({ok:true,json:()=>new Promise(()=>{})});
 await f.settle();
 const deadline=[...f.timers.values()].find(t=>t.ms===45000);
 assert.ok(deadline);
 deadline.fn();await first;
 assert.ok(f.requests[2].opts.signal.aborted);
 assert.match(f.message.textContent,/could not be checked/i);
 assert.ok(f.api.list().some(item=>item.severity==='error'));
 assert.ok(f.api.list().some(item=>item.id==='provider-status-unavailable'));
 const second=f.api.recheck();
 assert.equal(f.requests.length,6);
 assert.match(f.requests[5].url,/verify=1/);
 await f.answer(4);await second;
 assert.equal(f.api.list().length,0);
 assert.equal(f.timers.size,0);
});

test('workspace switches and resets supersede late provider responses even with the same workspace id',async()=>{
 const f=fixture();
 f.bridge.workspace.id='w2';f.events['leadintel:server-ready']();
 assert.equal(f.requests.length,4);
 await f.answer(2);await f.answer(0,exhausted);
 assert.deepEqual(f.notices.map(n=>n.workspaceId),['w2']);
 assert.equal(f.api.list().length,0);
 const old=f.api.recheck();
 f.events['leadintel:workspace-reset']();
 await f.answer(4,exhausted);await old;
 assert.equal(f.api.providerStatus(),null);
 assert.equal(f.api.list().length,0);
 assert.equal(f.notices.length,1);
});

test('an explicit verification replaces passive polling once and ignores duplicate clicks',async()=>{
 const f=fixture();
 const a=f.api.recheck(),b=f.api.recheck();
 assert.equal(f.requests.length,4);
 assert.match(f.requests[3].url,/verify=1/);
 await f.answer(2);await Promise.all([a,b]);
 await f.answer(0,exhausted);
 assert.equal(f.api.list().length,0);
 assert.equal(f.notices.length,1);
});

test('bad response data triggers a cooldown, keeps status unknown, and does not block manual recovery',async()=>{
 const f=fixture();
 assert.ok([...f.timers.values()].some(t=>t.ms===15000));
 for(const req of f.requests)req.resolve({ok:true,json:async()=>({})});
 await f.settle();
 assert.equal(f.api.providerStatus(),null);
 assert.match(f.message.textContent,/could not be checked/);
 for(let i=0;i<20;i++)f.events['leadintel:tasks-changed']();
 assert.equal(f.requests.length,2);
 const retry=f.api.recheck();
 await f.answer(2);await retry;
 assert.equal(f.api.providerStatus().workspaceId,'w1');
});

test('same workspace under another user cannot reuse a previous receipt or in-flight response',async()=>{
 const f=fixture();await f.answer(0,exhausted);
 const old=f.api.recheck();f.bridge.session.user.id='u2';
 assert.equal(f.api.providerStatus(),null);
 f.events['leadintel:server-ready']();
 assert.equal(f.requests[2].opts.signal.aborted,true);
 await f.answer(4);await f.answer(2,exhausted);await old;
 assert.equal(f.notices.length,2);
 assert.equal(f.api.list().length,0);
 assert.equal(f.timers.size,1); // only the queued UI refresh remains
});

test('the status count agrees with one or several actions',()=>{
 assert.equal(model.healthSummary([{severity:'recommendation'}]).text,'1 item needs attention');
 assert.equal(model.healthSummary([{severity:'recommendation'},{severity:'recommendation'}]).text,'2 items need attention');
});
