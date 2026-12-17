const fs=require('node:fs');
const vm=require('node:vm');
const model=require('../../attention-centre-model.js');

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
  addEventListener:(name,fn)=>{events[name]=fn;},dispatchEvent:e=>{notices.push(e.detail);events[e.type]?.(e);},
  CustomEvent:class{constructor(name,{detail}){this.type=name;this.detail=detail;}},AbortController,
  localStorage:{getItem(key){reads.push(key);return null;}},
  setInterval(){},setTimeout:schedule,clearTimeout:id=>timers.delete(id),
  fetch:(url,opts)=>new Promise(resolve=>requests.push({url,opts,resolve}))};
 vm.runInNewContext(fs.readFileSync(require.resolve('../../attention-centre.js'),'utf8'),{window,setTimeout:schedule,clearTimeout:window.clearTimeout,AbortController});
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 async function answer(start,providers=[],services=[]){
  for(const req of requests.slice(start,start+2))req.resolve({ok:true,json:async()=>({providers:req.url.includes('/ai/')?providers:services})});
  await settle();
 }
 return {window,bridge,api:window.LeadIntelAttention,events,requests,notices,timers,reads,message,summary,answer,settle};
}
module.exports=fixture;
