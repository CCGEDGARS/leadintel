const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const budget=require('../state-budget.js');
const patchTools=require('../workspace-patch.js');
const persistenceSource=fs.readFileSync(require.resolve('../workspace-persistence.js'),'utf8');
const KEYS={main:'leadintel_customer_v2_state',discovery:'leadintel_customer_v2_discovery',outreach:'leadintel_customer_v2_outreach',delivery:'leadintel_customer_v2_delivery',meta:'leadintel_customer_v2_discovery_meta'};
const endpoint='https://leadintel-api.edgars-7e7.workers.dev/api/customer/state?workspace_id=w1';

// The 52-second "Saving workspace…" banner (15 Dec): the save itself was fast on
// the server, but the page thread rebuilt the whole multi-megabyte workspace for
// the full body, the changed-parts diff and the acknowledgement digest on every
// save. These tests prove that work now runs in the codec worker.
function load(values,nativeFetch){
 const timers=new Map();let timer=0;
 const root={console,URL,Request,Response,Date,Promise,TextEncoder,crypto,LeadIntelStateBudget:budget,LeadIntelWorkspacePatch:patchTools,LeadIntelServerBridge:{workspaceStateCodec:'workspace-sections-v1',workspaceCompressionCodec:'workspace-lzw-v2',session:{authenticated:true},workspace:{id:'w1'}},localStorage:{getItem:key=>values.get(key)||null,setItem:(key,value)=>{values.set(key,String(value));},removeItem:key=>values.delete(key)},sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},location:{href:'https://leadintel.ccgroup.lv/customer/'},fetch:nativeFetch,document:{readyState:'loading',querySelector:()=>null,getElementById:()=>null,addEventListener(){}},addEventListener(){},removeEventListener(){},setTimeout(fn){const id=++timer;timers.set(id,fn);return id;},clearTimeout(id){timers.delete(id);}};
 root.globalThis=root;vm.runInNewContext(persistenceSource,root);return root;
}
function localValues(payload){return new Map(Object.entries(KEYS).map(([key,storageKey])=>[storageKey,JSON.stringify(key==='meta'?payload.meta?.discovery||{}:payload[key]||{})]));}
function realWorker(workers){
 const {Worker}=require('node:worker_threads');
 return class{
  constructor(url){
   assert.match(String(url),/workspace-codec-worker\.js\?v=20261020-v1&research-storage=20261101-v1&workspace-transfer=20261110-v1&byte-decode=20261117-v1&save-body=20261215-v1$/);
   this.thread=new Worker(`const {parentPort,workerData}=require('node:worker_threads');global.self=global;global.importScripts=url=>{if(String(url).includes('workspace-patch'))require(workerData.patch);else self.LeadIntelStateBudget=require(workerData.codec);};self.postMessage=data=>parentPort.postMessage(data);require(workerData.worker);parentPort.on('message',data=>self.onmessage({data}));`,{eval:true,workerData:{codec:require.resolve('../state-budget.js'),patch:require.resolve('../workspace-patch.js'),worker:require.resolve('../workspace-codec-worker.js')}});
   workers.push(this.thread);this.thread.on('message',data=>this.onmessage?.({data}));this.thread.on('error',error=>this.onerror?.(error));
  }
  postMessage(job){this.thread.postMessage(job);}
  terminate(){this.thread.terminate();}
 };
}
function serverPayload(){
 return {main:{website:'seller.example',profile:{companyName:'Seller'}},discovery:{notes:'Saved evidence. '.repeat(400),selectedProspects:[{company:'Kitron',domain:'kitron.no'}]},outreach:{},delivery:{},meta:{discovery:{},persistence:{explicit_saved:true}}};
}

test('a changed-parts save builds its full body, diff and digest in the worker, never on the page thread',async()=>{
 const base=serverPayload(),values=localValues(base),workers=[];
 const wires=[];let serverState={version:7,payload:base};
 const root=load(values,async(input,options)=>{
  if((options?.method||'GET')==='GET')return Response.json({...serverState,patch_codec:'workspace-patch-v1'});
  const sent=JSON.parse(options.body);wires.push(sent);
  if(patchTools.isPatch(sent.payload)){
   const rebuilt=patchTools.applyPatch(budget.restoreFromSync(serverState.payload),sent.payload);
   assert.equal(await patchTools.hash(rebuilt),sent.payload.target,'the worker-built patch must hash to the workspace it intends to store');
   serverState={version:sent.version+1,payload:rebuilt};
  }else serverState={version:sent.version+1,payload:sent.payload};
  return Response.json({saved:true,version:serverState.version});
 });
 root.Worker=realWorker(workers);
 try{
  await root.fetch(endpoint);
  // After hydration, every per-save whole-workspace walk on the page is a defect.
  root.LeadIntelStateBudget={...budget,prepareForSync(){throw new Error('Transfer packing blocked the page');},orderedWorkspaceText(){throw new Error('Acknowledgement digest blocked the page');},restoreFromSync(){throw new Error('Recovery copy decoded the whole acknowledged workspace on the page');}};
  root.LeadIntelWorkspacePatch={...patchTools,createPatch(){throw new Error('Changed-parts diff blocked the page');},normalize(){throw new Error('Patch normalize blocked the page');}};
  values.set(KEYS.main,JSON.stringify({...base.main,website:'edited.example'}));
  const response=await root.fetch(endpoint,{method:'PUT',body:JSON.stringify({schema_version:1,version:7,payload:{main:JSON.parse(values.get(KEYS.main)),discovery:base.discovery,outreach:{},delivery:{},meta:{discovery:{}}}}),leadintelSaveIntent:true,leadintelExplicitSave:true});
  assert.equal(response.status,200);
  assert.equal(wires.length,1);
  assert.ok(patchTools.isPatch(wires[0].payload),'the save must go to the wire as changes only');
  assert.equal(budget.restoreFromSync(serverState.payload).main.website,'edited.example');
  // The 200 above also proves the acknowledgement digest came from the worker:
  // with the page digest stubbed to throw, a save that needed it would fail.
  root.LeadIntelStateBudget=budget;root.LeadIntelWorkspacePatch=patchTools;
  assert.equal(root.LeadIntelWorkspacePersistence.hasUnsavedChanges(),false);
 }finally{await Promise.all(workers.map(worker=>worker.terminate()));}
});

test('the next save reuses the base the worker kept, so no copy of the workspace is re-encoded on the page',async()=>{
 const base=serverPayload(),values=localValues(base),workers=[];
 const wires=[];let serverState={version:7,payload:base};
 const root=load(values,async(input,options)=>{
  if((options?.method||'GET')==='GET')return Response.json({...serverState,patch_codec:'workspace-patch-v1'});
  const sent=JSON.parse(options.body);wires.push(sent);
  if(patchTools.isPatch(sent.payload)){
   const rebuilt=patchTools.applyPatch(budget.restoreFromSync(serverState.payload),sent.payload);
   assert.equal(await patchTools.hash(rebuilt),sent.payload.target);
   serverState={version:sent.version+1,payload:rebuilt};
  }else serverState={version:sent.version+1,payload:sent.payload};
  return Response.json({saved:true,version:serverState.version});
 });
 root.Worker=realWorker(workers);
 try{
  await root.fetch(endpoint);
  const edited=version=>({schema_version:1,version,payload:{main:{...base.main,website:`edit-${version}.example`},discovery:base.discovery,outreach:{},delivery:{},meta:{discovery:{}}}});
  values.set(KEYS.main,JSON.stringify({...base.main,website:'edit-7.example'}));
  await root.fetch(endpoint,{method:'PUT',body:JSON.stringify(edited(7)),leadintelSaveIntent:true,leadintelExplicitSave:true});
  // The page now holds no serialized base; only the worker kept the promoted copy.
  values.set(KEYS.main,JSON.stringify({...base.main,website:'edit-8.example'}));
  await root.fetch(endpoint,{method:'PUT',body:JSON.stringify(edited(8)),leadintelSaveIntent:true,leadintelExplicitSave:true});
  assert.equal(wires.length,2);
  assert.ok(patchTools.isPatch(wires[1].payload),'the second save must still send changes only, from the worker-promoted base');
  assert.equal(budget.restoreFromSync(serverState.payload).main.website,'edit-8.example');
  assert.equal(serverState.version,9);
 }finally{await Promise.all(workers.map(worker=>worker.terminate()));}
});

test('the worker acknowledgement digest equals the digest the page computes for the same payload',async()=>{
 const {Worker}=require('node:worker_threads');
 const thread=new Worker(`const {parentPort,workerData}=require('node:worker_threads');global.self=global;global.importScripts=url=>{if(String(url).includes('workspace-patch'))require(workerData.patch);else self.LeadIntelStateBudget=require(workerData.codec);};self.postMessage=data=>parentPort.postMessage(data);require(workerData.worker);parentPort.on('message',data=>self.onmessage({data}));`,{eval:true,workerData:{codec:require.resolve('../state-budget.js'),patch:require.resolve('../workspace-patch.js'),worker:require.resolve('../workspace-codec-worker.js')}});
 try{
  const payload=budget.prepareForSync(serverPayload(),{maxSyncBytes:budget.MAX_SYNC_BYTES,allowSectionPacking:true,allowCompressionPacking:true,changesOnlyAvailable:true}).payload;
  const result=await new Promise((resolve,reject)=>{thread.on('message',data=>data.error?reject(new Error(data.error)):resolve(data.result));thread.postMessage({id:1,operation:'prepareWorkspaceSaveBody',value:{workspaceId:'w1',next:{schema_version:1,version:7,payload},patchWanted:false,baseText:null}});});
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(budget.orderedWorkspaceText(payload)));
  assert.equal(result.ackHash,Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join(''),'a differing digest would make the browser mistake its own save for a competing edit');
 }finally{await thread.terminate();}
});

test('without a worker the save still completes on the page path',async()=>{
 const base=serverPayload(),values=localValues(base);
 const wires=[];let serverState={version:7,payload:base};
 const root=load(values,async(input,options)=>{
  if((options?.method||'GET')==='GET')return Response.json({...serverState,patch_codec:'workspace-patch-v1'});
  const sent=JSON.parse(options.body);wires.push(sent);
  if(patchTools.isPatch(sent.payload)){
   const rebuilt=patchTools.applyPatch(budget.restoreFromSync(serverState.payload),sent.payload);
   assert.equal(await patchTools.hash(rebuilt),sent.payload.target);
   serverState={version:sent.version+1,payload:rebuilt};
  }else serverState={version:sent.version+1,payload:sent.payload};
  return Response.json({saved:true,version:serverState.version});
 });
 root.Worker=undefined;
 await root.fetch(endpoint);
 values.set(KEYS.main,JSON.stringify({...base.main,website:'fallback.example'}));
 const response=await root.fetch(endpoint,{method:'PUT',body:JSON.stringify({schema_version:1,version:7,payload:{main:JSON.parse(values.get(KEYS.main)),discovery:base.discovery,outreach:{},delivery:{},meta:{discovery:{}}}}),leadintelSaveIntent:true,leadintelExplicitSave:true});
 assert.equal(response.status,200);
 assert.equal(budget.restoreFromSync(serverState.payload).main.website,'fallback.example');
 assert.equal(root.LeadIntelWorkspacePersistence.hasUnsavedChanges(),false);
});

test('a rejected worker patch falls back to the full body in the same save',async()=>{
 const base=serverPayload(),values=localValues(base),workers=[];
 const bodies=[];let serverState={version:7,payload:base};
 const root=load(values,async(input,options)=>{
  if((options?.method||'GET')==='GET')return Response.json({...serverState,patch_codec:'workspace-patch-v1'});
  const sent=JSON.parse(options.body);bodies.push(sent);
  if(patchTools.isPatch(sent.payload))return Response.json({code:'patch_rejected'},{status:422});
  serverState={version:sent.version+1,payload:sent.payload};
  return Response.json({saved:true,version:serverState.version});
 });
 root.Worker=realWorker(workers);
 try{
  await root.fetch(endpoint);
  values.set(KEYS.main,JSON.stringify({...base.main,website:'resend.example'}));
  const response=await root.fetch(endpoint,{method:'PUT',body:JSON.stringify({schema_version:1,version:7,payload:{main:JSON.parse(values.get(KEYS.main)),discovery:base.discovery,outreach:{},delivery:{},meta:{discovery:{}}}}),leadintelSaveIntent:true,leadintelExplicitSave:true});
  assert.equal(response.status,200);
  assert.equal(bodies.length,2,'a 422 patch rejection must resend the full body once');
  assert.ok(patchTools.isPatch(bodies[0].payload));
  assert.ok(!patchTools.isPatch(bodies[1].payload));
  const trace=root.LeadIntelWorkspacePatchState.last;
  assert.equal(trace.patched,false,'the accepted request was the full retry');
  assert.equal(trace.bytes,Buffer.byteLength(JSON.stringify(bodies[1])));
  assert.equal(trace.attempts,2);
  assert.equal(trace.transferBytes,bodies.reduce((sum,row)=>sum+Buffer.byteLength(JSON.stringify(row)),0));
  for(const key of ['prepareMs','networkMs','archiveMs'])assert.ok(Number.isFinite(trace[key])&&trace[key]>=0,key);
  assert.doesNotMatch(JSON.stringify(trace),/resend|example|@|website/);
  assert.equal(budget.restoreFromSync(serverState.payload).main.website,'resend.example');
 }finally{await Promise.all(workers.map(worker=>worker.terminate()));}
});

// Codex P2 on PR 1304: one worker preparation failure made the page fallback
// hold its acknowledged base as an object (text null), so the next worker save
// could not patch and sent the full body again.
test('a save after a one-off worker failure still patches from the fallback-acknowledged base',async()=>{
 const base=serverPayload(),values=localValues(base),workers=[];
 const wires=[];let serverState={version:7,payload:base};
 const root=load(values,async(input,options)=>{
  if((options?.method||'GET')==='GET')return Response.json({...serverState,patch_codec:'workspace-patch-v1'});
  const sent=JSON.parse(options.body);wires.push(sent);
  if(patchTools.isPatch(sent.payload)){
   const rebuilt=patchTools.applyPatch(budget.restoreFromSync(serverState.payload),sent.payload);
   assert.equal(await patchTools.hash(rebuilt),sent.payload.target);
   serverState={version:sent.version+1,payload:rebuilt};
  }else serverState={version:sent.version+1,payload:sent.payload};
  return Response.json({saved:true,version:serverState.version});
 });
 const Real=realWorker(workers);let failSaveBody=true;
 root.Worker=class extends Real{
  postMessage(job){
   if(job.operation==='prepareWorkspaceSaveBody'&&failSaveBody){failSaveBody=false;setImmediate(()=>this.onmessage({data:{id:job.id,error:'Worker preparation failed once'}}));return;}
   super.postMessage(job);
  }
 };
 try{
  await root.fetch(endpoint);
  const edited=version=>({schema_version:1,version,payload:{main:{...base.main,website:`edit-${version}.example`},discovery:base.discovery,outreach:{},delivery:{},meta:{discovery:{}}}});
  values.set(KEYS.main,JSON.stringify({...base.main,website:'edit-7.example'}));
  await root.fetch(endpoint,{method:'PUT',body:JSON.stringify(edited(7)),leadintelSaveIntent:true,leadintelExplicitSave:true});
  values.set(KEYS.main,JSON.stringify({...base.main,website:'edit-8.example'}));
  await root.fetch(endpoint,{method:'PUT',body:JSON.stringify(edited(8)),leadintelSaveIntent:true,leadintelExplicitSave:true});
  assert.deepEqual(wires.map(wire=>patchTools.isPatch(wire.payload)),[true,true],'the save after a worker failure must patch from the base the page fallback acknowledged');
  assert.equal(budget.restoreFromSync(serverState.payload).main.website,'edit-8.example');
 }finally{await Promise.all(workers.map(worker=>worker.terminate()));}
});
