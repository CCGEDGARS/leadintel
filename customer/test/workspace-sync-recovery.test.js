const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const persistence=fs.readFileSync(require.resolve('../workspace-persistence.js'),'utf8');
const bridgeSource=fs.readFileSync(require.resolve('../server-bridge.js'),'utf8');
const MAIN='leadintel_customer_v2_state',RECOVERY='leadintel_customer_v2_sync_recovery_v1';
function load(fetchImpl,{withBridge=false,quota=false,recoveryLimit=Infinity,withBudget=false,sharedValues}={}){
 const values=sharedValues||new Map([[MAIN,JSON.stringify({website:'https://seller.example',answers:{offer:'Local offer'}})],['leadintel_customer_v2_workspace','w1']]);
 const events=[],timers=new Map();let id=0;
 const storage={getItem:key=>values.get(key)??null,setItem(key,value){if(key===RECOVERY&&(quota||Buffer.byteLength(String(value))>recoveryLimit))throw new Error('Quota exceeded');values.set(key,String(value));},removeItem:key=>values.delete(key)};
 const root={console,URL,Request,Response,Headers,FormData,Blob,Date,Promise,localStorage:storage,sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},location:{href:'https://leadintel.ccgroup.lv/customer/',reload(){events.push('reload');}},fetch:fetchImpl,document:{readyState:'loading',getElementById:()=>null,querySelector:()=>null,addEventListener(){}},addEventListener(){},dispatchEvent:e=>events.push(e.type),setTimeout(fn,ms){timers.set(++id,Object.assign(fn,{ms}));return id;},clearTimeout:id=>timers.delete(id),CustomEvent:class{constructor(type){this.type=type;}}};
 if(withBudget)root.LeadIntelStateBudget=require('../state-budget.js');
 root.window=root;root.globalThis=root;
 vm.runInNewContext(fs.readFileSync(require.resolve('../workspace-sync.js'),'utf8'),root);
 vm.runInNewContext(persistence,root);
 if(withBridge){vm.runInNewContext(bridgeSource.replace('root.LeadIntelServerBridge=bridge;', 'root.__hydrate=hydrateAuthenticated;root.__enterConflict=enterConflict;root.__reconcileServerState=reconcileServerState;root.LeadIntelServerBridge=bridge;'),root);Object.assign(root.LeadIntelServerBridge,{ready:true,session:{authenticated:true},workspace:{id:'w1'},stateVersion:3,conflict:true,conflictState:{version:3,payload:{main:{website:'old.example'}}}});}
 return {root,values,events,timers};
}
const endpoint='https://leadintel.ccgroup.lv/api/customer/state?workspace_id=w1';
test('one explicit bridge save prepares its transfer payload once',async()=>{
 let requests=0;const {root}=load(async()=>{requests++;return new Response(JSON.stringify({saved:true,version:4}));},{withBridge:true,withBudget:true});
 const budget=root.LeadIntelStateBudget;let preparations=0;
 root.LeadIntelStateBudget={...budget,prepareForSync(...args){preparations++;return budget.prepareForSync(...args);}};
 Object.assign(root.LeadIntelServerBridge,{conflict:false,conflictState:null});
 const result=await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});
 assert.equal(result.saved,true);assert.equal(requests,1);assert.equal(preparations,1,'packing twice can exhaust the HTTP deadline before a request starts');
});
test('conflict-free recovery packs its backup off the page before applying the merged research',async()=>{
 let writes=0,server;const {root,values}=load(async()=>++writes===1?Response.json({current:server},{status:409}):Response.json({saved:true,version:5}),{withBridge:true,withBudget:true});
 const base=establishBase(root,values);server={version:4,payload:{...base,discovery:{people:[{id:'remote',name:'Researched buyer'}]}}};values.set(MAIN,JSON.stringify({...base.main,answers:{offer:'Local edited offer'}}));
 Object.assign(root.LeadIntelServerBridge,{conflict:false,conflictState:null});const budget=root.LeadIntelStateBudget,jobs=[];
 root.Worker=class{postMessage(job){jobs.push(job.operation);setImmediate(()=>this.onmessage({data:{id:job.id,result:budget[job.operation](job.value,job.options)}}));}terminate(){}};
 root.LeadIntelStateBudget={...budget,packRecoveryRecord(){throw new Error('Recovery packing blocked the page');}};
 const saved=await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});
 assert.equal(saved.saved,true);assert.ok(jobs.includes('packRecoveryRecord'));assert.equal(JSON.parse(values.get(MAIN)).answers.offer,'Local edited offer');assert.equal(JSON.parse(values.get('leadintel_customer_v2_discovery')).people[0].name,'Researched buyer');
 assert.ok(values.get(RECOVERY),'both versions are backed up before the merge');
});
test('an edit while background transfer preparation runs remains unsaved after the old payload is acknowledged',{timeout:20000},async()=>{
 let wire,release,started;const preparing=new Promise(resolve=>started=resolve);
 const {root,values}=load(async(input,options)=>{wire=JSON.parse(options.body).payload;return Response.json({saved:true,version:4});},{withBridge:true,withBudget:true});
 establishBase(root,values);values.set(MAIN,JSON.stringify({website:'https://seller.example',answers:{offer:'Initial explicit edit'}}));Object.assign(root.LeadIntelServerBridge,{conflict:false,conflictState:null});const budget=root.LeadIntelStateBudget;
 root.Worker=class{postMessage(job){if(job.operation==='prepareForSync'){release=()=>this.onmessage({data:{id:job.id,result:budget.prepareForSync(job.value,job.options)}});started();}else setImmediate(()=>this.onmessage({data:{id:job.id,result:budget[job.operation](job.value,job.options)}}));}terminate(){}};
 const saving=root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});await preparing;
 values.set(MAIN,JSON.stringify({website:'seller.example',answers:{offer:'Edited during background packing'}}));release();
 const result=await saving;assert.equal(result.saved,true);assert.equal(result.dirty,true);assert.equal(wire.main.answers.offer,'Initial explicit edit');assert.notEqual(wire.main.answers.offer,'Edited during background packing');
 assert.equal(root.LeadIntelWorkspacePersistence.hasUnsavedChanges(),true,'the new edit was not in the acknowledged transfer');
 assert.notEqual(root.LeadIntelWorkspacePersistence.syncedBase('w1').localPayload.main.answers.offer,'Edited during background packing');
});
test('first-party saves update the baseline and do not repeatedly autosave an unsaved draft',async()=>{
 let put;const {root}=load(async(input,options)=>{put=JSON.parse(options.body);return new Response(JSON.stringify({saved:true,version:4}));});
 const payload={main:{website:'https://seller.example'},discovery:{},outreach:{},delivery:{},meta:{}};
 await root.fetch(endpoint,{method:'PUT',body:JSON.stringify({version:3,payload}),leadintelSaveIntent:true,leadintelExplicitSave:true});
 assert.equal(put.payload.meta.persistence.explicit_saved,true);
 assert.equal(root.LeadIntelWorkspacePersistence.hasUnsavedChanges(),false);
});
test('legacy saved first-party payload is not replaced with a stale local snapshot',async()=>{
 const state={version:9,payload:{main:{website:'server.example'},discovery:{buyers:[{name:'Current buyer'}]}}};
 const {root}=load(async()=>new Response(JSON.stringify(state)));
 const actual=await(await root.fetch(endpoint)).json();assert.deepEqual(actual,state);
 assert.equal(root.LeadIntelWorkspacePersistence.isExplicitlySaved(),true);
});
test('automatic saves never choose keep-local on behalf of the user',async()=>{
 let kept=0;const {root}=load(async()=>new Response('{}'));
 root.LeadIntelServerBridge={session:{authenticated:true},workspace:{id:'w1'},conflict:true,resolveConflictKeepLocal(){kept++;return {saved:true};}};
 assert.equal(await root.LeadIntelWorkspacePersistence.saveWorkspace({automatic:true}),false);assert.equal(kept,0);
});
test('keep-local refreshes stale versions, retries a concurrent write, saves once and keeps both recovery copies',async()=>{
 const puts=[],server={version:9,payload:{main:{website:'newer.example'},discovery:{buyers:[{name:'Researched buyer'}]}}};
 const {root,values}=load(async(input,options)=>{
  if(options.method==='PUT'){const body=JSON.parse(options.body);puts.push(body);if(puts.length===1){server.version=10;return new Response(JSON.stringify({current:server}),{status:409});}return new Response(JSON.stringify({saved:true,version:11}));}
  return new Response(JSON.stringify(server));
 },{withBridge:true});
 const bridge=root.LeadIntelServerBridge;
 const a=bridge.resolveConflictKeepLocal(),b=bridge.resolveConflictKeepLocal();assert.equal(a,b,'double clicks share one resolution');
 assert.equal((await a).resolved,true);assert.deepEqual(puts.map(p=>p.version),[9,10]);
 assert.equal(puts[1].payload.main.answers.offer,'Local offer');assert.equal(bridge.conflict,false);
 const recovery=JSON.parse(values.get(RECOVERY));assert.equal(recovery.workspace_id,'w1');assert.equal(recovery.server.version,10);assert.equal(recovery.original.server.version,9);assert.equal(recovery.server.payload.discovery.buyers[0].name,'Researched buyer');
 assert.equal(root.LeadIntelWorkspacePersistence.hasUnsavedChanges(),false);
});
test('use-server fetches the current research and preserves the local draft before reload',async()=>{
 const {root,values,events}=load(async()=>new Response(JSON.stringify({version:12,payload:{main:{website:'server.example'},discovery:{buyers:[{name:'Newest buyer'}]}}})),{withBridge:true});
 assert.equal((await root.LeadIntelServerBridge.resolveConflictUseServer()).resolved,true);
 assert.equal(JSON.parse(values.get(MAIN)).website,'server.example');assert.equal(JSON.parse(values.get(RECOVERY)).local.main.answers.offer,'Local offer');assert.ok(events.includes('reload'));
 assert.equal(root.LeadIntelWorkspacePersistence.hasUnsavedChanges(),false);
});
test('use-server waits for the durable large-workspace baseline before reloading',async()=>{
 const {root,values,events}=load(async()=>new Response(JSON.stringify({version:12,payload:{main:{website:'server.example'},discovery:{buyers:[{name:'Newest buyer'}]}}})),{withBridge:true});
 const p=root.LeadIntelWorkspacePersistence;await p.captureWorkspaceSnapshot();p.markExplicitlySaved();
 values.set(MAIN,JSON.stringify({website:'https://seller.example',answers:{offer:'New local draft'}}));
 let release,started;const writing=new Promise(resolve=>{started=resolve;}),committed=new Promise(resolve=>{release=resolve;});
 root.LeadIntelAccountCache={saveRecoverySnapshot:async snapshot=>{started();await committed;values.set('durable-recovery-copy',JSON.stringify(snapshot));return 'committed-snapshot';}};
 const originalSet=root.localStorage.setItem;root.localStorage.setItem=function(key,value){if(key==='leadintel_customer_v2_workspace_saved_snapshot_v1'){
   if(!String(value).includes('leadintel-indexed-workspace-snapshot-v1'))throw Object.assign(new Error('Quota exceeded'),{name:'QuotaExceededError'});
  }return originalSet.call(this,key,value);};
 const recovery=root.LeadIntelServerBridge.resolveConflictUseServer();
 try{await writing;assert.equal(events.includes('reload'),false,'reload must wait for IndexedDB commit');}
 finally{release();}
 assert.equal((await recovery).resolved,true);assert.ok(events.includes('reload'));
 assert.equal(JSON.parse(values.get('durable-recovery-copy')).server_version,12);
 assert.equal(p.syncedBase('w1').version,12);assert.equal(p.hasUnsavedChanges(),false);
});
test('recovery download appears during conflict and hides after resolution without deleting the backup',async()=>{
 const {root,values}=load(async()=>new Response(JSON.stringify({version:12,payload:{main:{website:'server.example'}}})),{withBridge:true});
 const visibility=[];let hidden=true;
 const recovery={get hidden(){return hidden;},set hidden(value){hidden=value;visibility.push(value);}},actions={hidden:true,setAttribute(){}};
 root.document.getElementById=id=>id==='server-sync-recovery'?recovery:id==='server-conflict-actions'?actions:null;
 values.set(RECOVERY,JSON.stringify({workspace_id:'w1',local:{main:{website:'local.example'}}}));
 assert.equal((await root.LeadIntelServerBridge.resolveConflictUseServer()).resolved,true);
 assert.equal(recovery.hidden,true,'resolved conflicts must not clutter the toolbar');
 assert.ok(visibility.includes(false),'recovery remains available while conflicting');
 assert.equal(JSON.parse(values.get(RECOVERY)).local.main.answers.offer,'Local offer','backup remains intact');
});
test('a committed PUT remains acknowledged when its durable browser snapshot outlasts the network deadline',async()=>{
 let committed=false;
 const ack={saved:true,version:4};
 const {root,values}=load(async(input,options)=>{
  committed=true;
  return {ok:true,status:200,headers:new Headers({'Content-Type':'application/json'}),clone:()=>({json:async()=>ack}),json:async()=>{if(options.signal?.aborted)throw new DOMException('Aborted','AbortError');return ack;}};
 },{withBridge:true});
 root.AbortController=AbortController;root.DOMException=DOMException;
 const bridge=root.LeadIntelServerBridge;bridge.conflict=false;bridge.conflictState=null;
 let expire;const schedule=root.setTimeout;root.setTimeout=(fn,ms)=>{if(ms===40000)expire=fn;return schedule(fn,ms);};
 let release,started;const writing=new Promise(resolve=>{started=resolve;}),durable=new Promise(resolve=>{release=resolve;});
 root.LeadIntelAccountCache={saveRecoverySnapshot:async()=>{started();await durable;return 'committed-snapshot';}};
 const originalSet=root.localStorage.setItem;root.localStorage.setItem=function(key,value){if(key==='leadintel_customer_v2_workspace_saved_snapshot_v1'&&!String(value).includes('leadintel-indexed-workspace-snapshot-v1'))throw Object.assign(new Error('Quota exceeded'),{name:'QuotaExceededError'});return originalSet.call(this,key,value);};
 let settled=false;const saving=bridge.saveNow({saveIntent:true,explicitSave:true}).then(result=>({result}),error=>({error})).then(outcome=>{settled=true;return outcome;});
 try{await writing;assert.equal(committed,true);assert.equal(typeof expire,'function');expire();await new Promise(resolve=>setImmediate(resolve));assert.equal(settled,false,'network acknowledgement must retain the await for durable browser storage');}
 finally{release();}
 const outcome=await saving;assert.ifError(outcome.error);assert.equal(outcome.result.saved,true);
 assert.equal(bridge.stateVersion,4);assert.equal(bridge.conflict,false);
 assert.equal(root.LeadIntelWorkspacePersistence.syncedBase('w1').version,4);
 assert.equal(root.LeadIntelWorkspacePersistence.hasUnsavedChanges(),false);
});
test('a committed PUT stays saved when the browser recovery copy times out, so the next save uses the new version',async()=>{
 const versions=[];let version=3;
 const {root}=load(async(input,options)=>{
  if(options?.method==='PUT'){const body=JSON.parse(options.body);versions.push(body.version);if(body.version!==version)return new Response(JSON.stringify({error:'conflict'}),{status:409});version+=1;return new Response(JSON.stringify({saved:true,version}),{status:200,headers:{'Content-Type':'application/json'}});}
  return new Response(JSON.stringify({version,payload:{}}));
 },{withBridge:true});
 const bridge=root.LeadIntelServerBridge;bridge.conflict=false;bridge.conflictState=null;
 root.LeadIntelAccountCache={saveRecoverySnapshot:async()=>{throw Object.assign(new Error('Your browser could not safely preserve the workspace (TimeoutError / archive_read_timeout / timeout).'),{name:'TimeoutError',code:'browser_archive_unavailable',phase:'archive_read_timeout',category:'timeout'});}};
 const originalSet=root.localStorage.setItem;root.localStorage.setItem=function(key,value){if(key==='leadintel_customer_v2_workspace_saved_snapshot_v1'&&!String(value).includes('leadintel-indexed-workspace-snapshot-v1'))throw Object.assign(new Error('Quota exceeded'),{name:'QuotaExceededError'});return originalSet.call(this,key,value);};
 const first=await bridge.saveNow({saveIntent:true,explicitSave:true});
 assert.equal(first.saved,true);assert.equal(bridge.stateVersion,4);assert.equal(bridge.conflict,false);
 assert.equal(root.LeadIntelWorkspacePatchState.recoveryCopy.status,'deferred');
 assert.equal(root.LeadIntelWorkspacePersistence.hasUnsavedChanges(),false,'a saved workspace must not look unsaved and autosave the same content again');
 root.localStorage.setItem(MAIN,JSON.stringify({website:'https://seller.example',answers:{offer:'Edited offer'}}));
 const second=await bridge.saveNow({saveIntent:true,explicitSave:true});
 assert.equal(second.saved,true);assert.equal(root.LeadIntelWorkspacePersistence.hasUnsavedChanges(),false);assert.deepEqual(versions,[3,4],'the second save must build on the acknowledged version, never trigger a sync conflict');
});
test('PUT acknowledgement preserves HTTP status and rejects an invalid successful response',async()=>{
 const {root}=load(async()=>new Response(JSON.stringify({saved:true,version:4}),{status:201}));
 const response=await root.fetch(endpoint,{method:'PUT',body:JSON.stringify({version:3,payload:{main:{website:'seller.example'}}}),leadintelSaveIntent:true,leadintelExplicitSave:true});
 assert.equal(response.status,201);assert.equal((await response.json()).saved,true);
 const broken=load(async()=>new Response('not JSON'),{withBridge:true});broken.root.LeadIntelServerBridge.conflict=false;
 await assert.rejects(()=>broken.root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true}));
 assert.equal(broken.root.LeadIntelServerBridge.stateVersion,3);assert.equal(broken.root.LeadIntelWorkspacePersistence.isExplicitlySaved(),false);
});
test('recovery storage failure prevents an overwrite and allows a safe retry',async()=>{
 let writes=0;const {root,values}=load(async(input,options)=>{if(options.method==='PUT')writes++;return new Response(JSON.stringify({version:9,payload:{main:{website:'server.example'}}}));},{withBridge:true,quota:true});
 assert.equal((await root.LeadIntelServerBridge.resolveConflictKeepLocal()).resolved,false);assert.equal(writes,0);assert.equal(root.LeadIntelServerBridge.conflict,true);assert.equal(root.LeadIntelServerBridge.conflictState.version,3);assert.equal(JSON.parse(values.get(MAIN)).answers.offer,'Local offer');
});
test('unrelated origins cannot invoke the persistence boundary and unapproved first-party writes stay blocked',async()=>{
 let calls=0;const {root}=load(async()=>{calls++;return new Response('{}');});
 const blocked=await(await root.fetch(endpoint,{method:'PUT',body:'{}'})).json();assert.equal(blocked.saved,false);assert.equal(calls,0);
 await root.fetch('https://unrelated.example/api/customer/state',{method:'PUT',body:'{}'});assert.equal(calls,1);
});
test('a previous workspace recovery copy is never included in another workspace recovery',async()=>{
 const {root,values}=load(async(input,options)=>new Response(JSON.stringify(options.method==='PUT'?{saved:true,version:10}:{version:9,payload:{main:{website:'server.example'}}})),{withBridge:true});
 values.set(RECOVERY,JSON.stringify({workspace_id:'other-workspace',original:{local:{private:'Other seller'}}}));
 assert.equal((await root.LeadIntelServerBridge.resolveConflictKeepLocal()).resolved,true);
 assert.equal(JSON.parse(values.get(RECOVERY)).workspace_id,'w1');assert.doesNotMatch(values.get(RECOVERY),/Other seller/);
});
test('explicit local recovery refetches a missing conflict snapshot instead of leaving a dead button',async()=>{
 let reads=0,writes=0;const {root,values}=load(async(input,options)=>{if(options.method==='PUT')writes++;else reads++;return new Response(JSON.stringify(options.method==='PUT'?{saved:true,version:10}:{version:9,payload:{main:{website:'server.example'}}}));},{withBridge:true});
 root.LeadIntelServerBridge.conflictState=null;
 assert.equal((await root.LeadIntelServerBridge.resolveConflictKeepLocal()).resolved,true);
 assert.ok(reads>0);assert.equal(writes,1);assert.equal(JSON.parse(values.get(MAIN)).answers.offer,'Local offer');assert.equal(JSON.parse(values.get(RECOVERY)).workspace_id,'w1');
});

function establishBase(root,values,version=3){
 const payload={main:JSON.parse(values.get(MAIN)),discovery:{},outreach:{},delivery:{},meta:{discovery:{}}};
 root.LeadIntelWorkspacePersistence.snapshotFromServerPayload(payload,{workspaceId:'w1',version,localData:root.LeadIntelWorkspacePersistence.currentWorkspaceData(),dirty:false});
 values.set('leadintel_customer_v2_server_dirty',JSON.stringify({workspace_id:'w1',base_version:version}));
 return payload;
}
test('409 with disjoint changes preserves server research and local edits before one bounded retry',async()=>{
 const puts=[];let server;
 const {root,values}=load(async(input,options)=>{
  if(options.method==='PUT'){puts.push(JSON.parse(options.body));return puts.length===1?new Response(JSON.stringify({current:server}),{status:409}):new Response(JSON.stringify({saved:true,version:5}));}
  return new Response(JSON.stringify(server));
 },{withBridge:true});
 const base=establishBase(root,values);server={version:4,payload:{...base,discovery:{buyers:[{name:'New buyer',source:'https://buyer.example/team'}]}}};
 values.set(MAIN,JSON.stringify({...base.main,answers:{offer:'New local offer'}}));
 Object.assign(root.LeadIntelServerBridge,{conflict:false,conflictState:null});
 const result=await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});
 assert.equal(result.saved,true);assert.equal(puts.length,2);assert.equal(puts[1].version,4);assert.equal(puts[1].payload.main.answers.offer,'New local offer');assert.equal(puts[1].payload.discovery.buyers[0].name,'New buyer');
 const recovery=JSON.parse(values.get(RECOVERY));assert.equal(recovery.local.main.answers.offer,'New local offer');assert.equal(recovery.server.payload.discovery.buyers[0].name,'New buyer');
 assert.equal(root.LeadIntelServerBridge.conflict,false);
});
test('409 with overlapping edits, missing baseline or wrong workspace never overwrites server',async()=>{
 for(const mode of ['overlap','missing','other-workspace']){
  let server,writes=0;const {root,values}=load(async()=>{writes++;return new Response(JSON.stringify({current:server}),{status:409});},{withBridge:true});
  const base=establishBase(root,values);server={version:4,payload:{...base,main:{...base.main,answers:{offer:'Remote edit'}}}};
  values.set(MAIN,JSON.stringify({...base.main,answers:{offer:'Local edit'}}));
  if(mode==='missing')values.delete('leadintel_customer_v2_workspace_saved_snapshot_v1');
  if(mode==='other-workspace'){const key='leadintel_customer_v2_workspace_saved_snapshot_v1',snapshot=JSON.parse(values.get(key));snapshot.workspace_id='w2';values.set(key,JSON.stringify(snapshot));}
  Object.assign(root.LeadIntelServerBridge,{conflict:false,conflictState:null});
  const result=await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});
  assert.equal(result.conflict,true);assert.equal(writes,1);assert.equal(JSON.parse(values.get(MAIN)).answers.offer,'Local edit');
 }
});
test('quota failure blocks automatic merge before replacing local evidence',async()=>{
 let writes=0,server;const {root,values}=load(async()=>{writes++;return new Response(JSON.stringify({current:server}),{status:409});},{withBridge:true,quota:true});
 const base=establishBase(root,values);server={version:4,payload:{...base,discovery:{buyers:[{name:'Remote buyer'}]}}};values.set(MAIN,JSON.stringify({...base.main,answers:{offer:'Local edit'}}));
 Object.assign(root.LeadIntelServerBridge,{conflict:false,conflictState:null});
 assert.equal((await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true})).conflict,true);assert.equal(writes,1);assert.equal(JSON.parse(values.get(MAIN)).answers.offer,'Local edit');
});

test('reload safely reconciles navigation changes with newer researched buyers using the trusted baseline',async()=>{
 let server;const {root,values,events}=load(async()=>new Response(JSON.stringify(server)),{withBridge:true});
 const base=establishBase(root,values);server={version:4,payload:{...base,discovery:{buyers:[{name:'New buyer'}]}}};
 values.set('leadintel_customer_v2_discovery_meta',JSON.stringify({stage:5}));
 Object.assign(root.LeadIntelServerBridge,{conflict:false,conflictState:null});
 assert.equal(await root.__hydrate(),false);
 assert.equal(JSON.parse(values.get('leadintel_customer_v2_discovery')).buyers[0].name,'New buyer');
 assert.equal(JSON.parse(values.get('leadintel_customer_v2_discovery_meta')).stage,5);
 assert.equal(root.LeadIntelServerBridge.conflict,false);assert.ok(events.includes('reload'));
 assert.equal(root.LeadIntelWorkspacePersistence.syncedBase('w1').version,4);
});
test('identical payload with a newer server version clears false conflict without writing',async()=>{
 let writes=0,server;const {root,values}=load(async(input,options)=>{writes++;return new Response(JSON.stringify({current:server}),{status:409});},{withBridge:true});
 server={version:4,payload:establishBase(root,values)};
 Object.assign(root.LeadIntelServerBridge,{conflict:false,conflictState:null});
 const result=await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});
 assert.equal(result.saved,true);assert.equal(writes,1);assert.equal(root.LeadIntelServerBridge.conflict,false);
});
test('unsaved recovery response restores review state and retains the local draft',async()=>{
 const {root,values}=load(async(input,options)=>new Response(JSON.stringify(options.method==='PUT'?{saved:false,version:4}:{version:4,payload:{main:{website:'Remote'}}})),{withBridge:true});
 const result=await root.LeadIntelServerBridge.resolveConflictKeepLocal();
 assert.equal(result.resolved,false);assert.equal(root.LeadIntelServerBridge.conflict,true);assert.equal(JSON.parse(values.get(MAIN)).answers.offer,'Local offer');assert.match(result.error,/not completed/);
});

test('a save in a second tab uses the shared acknowledged version instead of creating a false 409',async()=>{
 const puts=[];const {root,values}=load(async(input,options)=>{const body=JSON.parse(options.body);puts.push(body);return new Response(JSON.stringify({version:5,payload:body.payload}));},{withBridge:true});
 const base=establishBase(root,values,4);values.set('leadintel_customer_v2_server_versions',JSON.stringify({w1:4}));
 values.set(MAIN,JSON.stringify({...base.main,answers:{offer:'Next tab edit'}}));Object.assign(root.LeadIntelServerBridge,{stateVersion:3,conflict:false});
 assert.equal((await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true})).saved,true);assert.equal(puts[0].version,4);
});
test('safe reload merge tolerates legacy compacted research without erasing newer cloud buyers',async()=>{
 const budget=require('../state-budget.js');let server;const {root,values}=load(async()=>new Response(JSON.stringify(server)),{withBridge:true});root.LeadIntelStateBudget=budget;
 const base=establishBase(root,values);base.discovery={rawResults:[{url:'https://buyer.example/news',text:'Evidence '.repeat(90000)}],people:[{id:'a',name:'Anna Buyer'}]};
 values.set('leadintel_customer_v2_discovery',JSON.stringify(base.discovery));root.LeadIntelWorkspacePersistence.snapshotFromServerPayload(budget.prepareForSync(base).payload,{workspaceId:'w1',version:3,localData:root.LeadIntelWorkspacePersistence.currentWorkspaceData(),dirty:false});
 // Simulate an already-saved pre-fix snapshot: it contained only full local data.
 const key='leadintel_customer_v2_workspace_saved_snapshot_v1',old=JSON.parse(values.get(key));delete old.server_payload;values.set(key,JSON.stringify(old));
 server={version:4,payload:budget.prepareForSync(base).payload};server.payload.discovery.people.push({id:'b',name:'New Buyer'});
 values.set('leadintel_customer_v2_discovery_meta',JSON.stringify({stage:5}));Object.assign(root.LeadIntelServerBridge,{conflict:false});
 assert.equal(await root.__hydrate(),false);assert.equal(root.LeadIntelServerBridge.conflict,false);
 assert.equal(JSON.parse(values.get('leadintel_customer_v2_discovery')).people.length,2);assert.equal(JSON.parse(values.get('leadintel_customer_v2_discovery_meta')).stage,5);
});

test('autosave during authenticated startup retains the existing cloud baseline until hydration is ready',async()=>{
 const {root,values}=load(async()=>new Response('{}'));const base=establishBase(root,values),key='leadintel_customer_v2_workspace_saved_snapshot_v1',snapshot=values.get(key);
 let timeout;root.setTimeout=(fn,ms)=>{if(ms===1800)timeout=fn;return 1;};root.LeadIntelServerBridge={session:{authenticated:true},workspace:null,ready:false};
 values.set(MAIN,JSON.stringify({...base.main,answers:{offer:'New draft during slow startup'}}));
 const saving=root.LeadIntelWorkspacePersistence.saveWorkspace({automatic:true});await new Promise(resolve=>setImmediate(resolve));timeout?.();
 assert.equal(await saving,false);assert.equal(values.get(key),snapshot,'startup must not replace a cloud baseline with a browser-only snapshot');
 assert.equal(root.LeadIntelWorkspacePersistence.syncedBase('w1').version,3);
});

test('a late hydration read cannot replace data already acknowledged at a newer shared revision',async()=>{
 const {root,values}=load(async()=>new Response(JSON.stringify({version:8,payload:{main:{website:'old.example'}}})),{withBridge:true});
 establishBase(root,values,9);values.set('leadintel_customer_v2_server_versions',JSON.stringify({w1:9}));values.delete('leadintel_customer_v2_server_dirty');Object.assign(root.LeadIntelServerBridge,{stateVersion:9,conflict:false});
 assert.equal(await root.__hydrate(),true);assert.equal(JSON.parse(values.get(MAIN)).website,'https://seller.example');assert.equal(root.LeadIntelServerBridge.stateVersion,9);
});
test('an older save acknowledgement cannot roll back a newer shared revision or its dirty baseline',async()=>{
 let finish;const {root,values}=load(()=>new Promise(resolve=>finish=()=>resolve(new Response(JSON.stringify({version:4,saved:true})))),{withBridge:true});
 const base=establishBase(root,values);Object.assign(root.LeadIntelServerBridge,{stateVersion:3,conflict:false});
 const saving=root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});await new Promise(resolve=>setImmediate(resolve));
 values.set(MAIN,JSON.stringify({...base.main,answers:{offer:'Latest acknowledged edit'}}));
 root.LeadIntelWorkspacePersistence.snapshotFromServerPayload({...base,main:JSON.parse(values.get(MAIN))},{workspaceId:'w1',version:9,localData:root.LeadIntelWorkspacePersistence.currentWorkspaceData(),dirty:false});
 values.set('leadintel_customer_v2_server_versions',JSON.stringify({w1:9}));finish();await saving;
 assert.equal(root.LeadIntelServerBridge.stateVersion,9);assert.equal(root.LeadIntelWorkspacePersistence.syncedBase('w1').version,9);
 assert.equal(JSON.parse(values.get('leadintel_customer_v2_server_dirty')).base_version,9);
});
test('an actual conflict records the exact competing field and preserves both versions immediately',async()=>{
 let server;const {root,values}=load(async()=>new Response(JSON.stringify({current:server}),{status:409}),{withBridge:true});
 const base=establishBase(root,values);server={version:4,payload:{...base,main:{...base.main,answers:{offer:'Remote offer'}}}};
 values.set(MAIN,JSON.stringify({...base.main,answers:{offer:'New local offer'}}));
 Object.assign(root.LeadIntelServerBridge,{conflict:false,conflictState:null});
 assert.equal((await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true})).conflict,true);
 assert.deepEqual(Array.from(root.LeadIntelServerBridge.conflictDetails.paths),['main.answers.offer']);
 const recovery=JSON.parse(values.get(RECOVERY));assert.equal(recovery.local.main.answers.offer,'New local offer');assert.equal(recovery.server.payload.main.answers.offer,'Remote offer');
 assert.equal(recovery.conflict.reason,'overlapping_changes');
});
test('409 from concurrent stage navigation retries safely and reloads with remote buyer research intact',async()=>{
 const puts=[];let server;const {root,values,events}=load(async(input,options)=>{
  puts.push(JSON.parse(options.body));return puts.length===1?new Response(JSON.stringify({current:server}),{status:409}):new Response(JSON.stringify({saved:true,version:5}));
 },{withBridge:true});
 const base=establishBase(root,values);base.main.step=4;
 base.meta.discovery={activeJourneyStage:3,visibleStep:4};
 values.set(MAIN,JSON.stringify(base.main));values.set('leadintel_customer_v2_discovery_meta',JSON.stringify(base.meta.discovery));
 root.LeadIntelWorkspacePersistence.snapshotFromServerPayload(base,{workspaceId:'w1',version:3,localData:root.LeadIntelWorkspacePersistence.currentWorkspaceData(),dirty:false});
 values.set(MAIN,JSON.stringify({...base.main,step:6}));values.set('leadintel_customer_v2_discovery_meta',JSON.stringify({activeJourneyStage:6,visibleStep:6}));
 server={version:4,payload:{...base,main:{...base.main,step:5},meta:{discovery:{activeJourneyStage:5,visibleStep:5}},discovery:{people:[{id:'a',name:'Remote researched buyer'}]}}};
 Object.assign(root.LeadIntelServerBridge,{conflict:false,conflictState:null});
 assert.equal((await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true})).saved,true);
 assert.equal(puts.length,2);assert.equal(puts[1].payload.main.step,6);assert.equal(puts[1].payload.meta.discovery.visibleStep,6);
 assert.equal(puts[1].payload.discovery.people[0].name,'Remote researched buyer');assert.ok(events.includes('reload'));
 assert.equal(root.LeadIntelWorkspacePersistence.hasUnsavedChanges(),false);assert.equal(root.LeadIntelServerBridge.conflict,false);
});

test('keep-local resolves only conflicting fields and retains newer server Profile answers and Calendly',async()=>{
 let put;const {root,values,events}=load(async(input,options)=>{if(options.method==='PUT'){put=JSON.parse(options.body);return new Response(JSON.stringify({saved:true,version:10}));}return new Response(JSON.stringify(server));},{withBridge:true});
 const base=establishBase(root,values),server=structuredClone(base);server.main.answers.offer='Remote competing offer';server.main.answers.delivery_approach='Single partner';server.main.answers.meeting_value='Real data';server.outreach.messageStudio={essentials:{calendly:'https://calendly.com/remote/meeting'}};
 const local=JSON.parse(values.get(MAIN));local.answers.offer='Chosen local offer';values.set(MAIN,JSON.stringify(local));
 server.version=9;server.payload=structuredClone(server);delete server.payload.version;delete server.payload.payload;
 assert.equal((await root.LeadIntelServerBridge.resolveConflictKeepLocal()).resolved,true);
 assert.equal(put.payload.main.answers.offer,'Chosen local offer');assert.equal(put.payload.main.answers.meeting_value,'Real data');
 assert.equal(put.payload.outreach.messageStudio.essentials.calendly,'https://calendly.com/remote/meeting');
 assert.ok(events.includes('reload'),'merged storage must replace stale in-memory modules');
});

test('conflict recovery retains edits made while the server refresh is pending',async()=>{
 let finish,put;const {root,values}=load(async(input,options)=>{if(options.method==='PUT'){put=JSON.parse(options.body);return new Response(JSON.stringify({saved:true,version:10}));}return new Promise(resolve=>finish=resolve);},{withBridge:true});
 const base=establishBase(root,values),server={version:9,payload:structuredClone(base)};server.payload.main.answers.offer='Remote offer';
 const resolving=root.LeadIntelServerBridge.resolveConflictKeepLocal();await new Promise(resolve=>setImmediate(resolve));
 values.set(MAIN,JSON.stringify({...base.main,answers:{...base.main.answers,offer:'Latest local edit'}}));
 finish(new Response(JSON.stringify(server)));assert.equal((await resolving).resolved,true);assert.equal(put.payload.main.answers.offer,'Latest local edit');
});

test('conflict resolution locks editing during the merged save and reloads canonical module state',async()=>{
 let finish,put;const {root,values,events}=load(async(input,options)=>{if(options.method==='PUT'){put=JSON.parse(options.body);return new Promise(resolve=>finish=resolve);}return new Response(JSON.stringify(server));},{withBridge:true});
 const editable={inert:false,dataset:{}};root.document.querySelectorAll=()=>[editable];
 const base=establishBase(root,values),server={version:9,payload:structuredClone(base)};server.payload.outreach.messageStudio={essentials:{calendly:'https://calendly.com/legal/consultation'}};
 const resolving=root.LeadIntelServerBridge.resolveConflictKeepLocal();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(editable.inert,true);assert.equal(root.LeadIntelServerBridge.resolvingSync,true);assert.equal(put.payload.outreach.messageStudio.essentials.calendly,'https://calendly.com/legal/consultation');
 finish(new Response(JSON.stringify({saved:true,version:10})));assert.equal((await resolving).resolved,true);assert.ok(events.includes('reload'));assert.equal(editable.inert,false);
});


test('large overlapping research recovery stays below browser quota and preserves every original and latest source',async()=>{
 const Budget=require('../state-budget.js'),text='Exact original research evidence. '.repeat(4000);
 const local={main:{website:'local.example',answers:{offer:'Protected local offer'}},discovery:{rawResults:Array.from({length:30},(_,i)=>({url:`https://buyer${i}.se/news`,text})),selectedProspects:[{domain:'buyer0.se',people:[{name:'Saved Buyer'}]}]},outreach:{messageStudio:{originalScripts:{professional:{body:'Protected original message'}}}},delivery:{},meta:{discovery:{}}};
 const server={version:9,payload:{...local,main:{website:'server.example',answers:{offer:'Protected server offer'}}}};
 const {root,values}=load(async(_,options)=>options?.method==='PUT'?new Response(JSON.stringify({saved:true,version:10})):new Response(JSON.stringify(server)),{withBridge:true,withBudget:true,recoveryLimit:900000});
 for(const [key,value] of Object.entries(local))values.set(`leadintel_customer_v2_${key==='main'?'state':key}`,JSON.stringify(value));
 assert.ok(Buffer.byteLength(JSON.stringify({local,server}))>900000);
 const result=await root.LeadIntelServerBridge.resolveConflictUseServer();assert.equal(result.resolved,true);
 const stored=JSON.parse(values.get(RECOVERY));assert.equal(stored.format,'leadintel-sync-recovery-refs-v1');assert.ok(Buffer.byteLength(values.get(RECOVERY))<900000);
 const recovery=Budget.restoreRecoveryRecord(stored);assert.deepEqual(recovery.local,local);assert.deepEqual(recovery.server,server);assert.deepEqual(recovery.original.local,local);
 assert.equal(recovery.local.outreach.messageStudio.originalScripts.professional.body,'Protected original message');assert.equal(recovery.local.discovery.selectedProspects[0].people[0].name,'Saved Buyer');
});
test('lossless recovery migrates legacy records and rejects mismatched workspace envelopes',()=>{
 const B=require('../state-budget.js'),legacy={workspace_id:'w1',original:{notes:'Legacy evidence '.repeat(10000)}};const record={...legacy,local:legacy.original,server:{notes:legacy.original.notes}};
 const packed=B.packRecoveryRecord(record);assert.deepEqual(B.restoreRecoveryRecord(packed),record);assert.equal(B.restoreRecoveryRecord(legacy),legacy);
 assert.throws(()=>B.restoreRecoveryRecord({...packed,workspace_id:'other'}),/workspace does not match/);
});

test('multiple harmless save collisions reconcile every revision and preserve all local and server evidence',async()=>{
 const puts=[];let server;
 const {root,values}=load(async(input,options)=>{
  const put=JSON.parse(options.body);puts.push(put);
  if(puts.length<=2){server={version:3+puts.length,payload:{...server.payload,discovery:{people:[...(server.payload.discovery.people||[]),{id:'buyer-'+puts.length,name:'Remote buyer '+puts.length}]}}};return new Response(JSON.stringify({current:server}),{status:409});}
  return new Response(JSON.stringify({saved:true,version:6}));
 },{withBridge:true});
 const base=establishBase(root,values);server={version:3,payload:base};values.set(MAIN,JSON.stringify({...base.main,answers:{offer:'Keep local edit'}}));Object.assign(root.LeadIntelServerBridge,{conflict:false});
 const result=await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});
 assert.equal(result.saved,true);assert.deepEqual(puts.map(p=>p.version),[3,4,5]);assert.equal(puts[2].payload.main.answers.offer,'Keep local edit');assert.equal(puts[2].payload.discovery.people.length,2);assert.equal(root.LeadIntelServerBridge.conflict,false);assert.equal(root.LeadIntelWorkspacePersistence.hasUnsavedChanges(),false);
});
test('continuous safe save collisions stay pending rather than inventing a conflicting edit',async()=>{
 let version=3,server,writes=0;const {root,values}=load(async()=>{writes++;server={version:++version,payload:{...server.payload,discovery:{people:[{id:'buyer',name:'Remote buyer '+version}]}}};return new Response(JSON.stringify({current:server}),{status:409});},{withBridge:true});
 const base=establishBase(root,values);server={version:3,payload:base};values.set(MAIN,JSON.stringify({...base.main,answers:{offer:'Keep local edit'}}));Object.assign(root.LeadIntelServerBridge,{conflict:false});
 const result=await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});
 assert.equal(result.saved,false);assert.equal(result.retryable,true);assert.equal(root.LeadIntelServerBridge.conflict,false);assert.ok(writes<=4);assert.equal(JSON.parse(values.get(MAIN)).answers.offer,'Keep local edit');assert.equal(JSON.parse(values.get('leadintel_customer_v2_discovery')).people[0].name,'Remote buyer '+version);assert.ok(values.get(RECOVERY));
});
test('overlapping changes on a later collision still preserve both versions and never auto-choose',async()=>{
 let server,writes=0;const {root,values}=load(async()=>{writes++;server={version:3+writes,payload:{...server.payload,...(writes===1?{discovery:{people:[{id:'remote',name:'Remote buyer'}]}}:{main:{...server.payload.main,answers:{offer:'Real remote competing edit'}}})}};return new Response(JSON.stringify({current:server}),{status:409});},{withBridge:true});
 const base=establishBase(root,values);server={version:3,payload:base};values.set(MAIN,JSON.stringify({...base.main,answers:{offer:'Local competing edit'}}));Object.assign(root.LeadIntelServerBridge,{conflict:false});
 assert.equal((await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true})).conflict,true);assert.equal(writes,2);assert.equal(root.LeadIntelServerBridge.conflictDetails.reason,'overlapping_changes');assert.equal(JSON.parse(values.get(MAIN)).answers.offer,'Local competing edit');assert.equal(JSON.parse(values.get(RECOVERY)).server.payload.main.answers.offer,'Real remote competing edit');
});
test('a stale style-selection conflict clears safely on reload with local draft and new remote buyers preserved',async()=>{
 let server;const {root,values}=load(async()=>new Response(JSON.stringify(server)),{withBridge:true});
 const base=establishBase(root,values);base.outreach={messageStudio:{mode:'professional'},items:[]};values.set('leadintel_customer_v2_outreach',JSON.stringify(base.outreach));root.LeadIntelWorkspacePersistence.snapshotFromServerPayload(base,{workspaceId:'w1',version:3,localData:root.LeadIntelWorkspacePersistence.currentWorkspaceData(),dirty:false});
 values.set('leadintel_customer_v2_outreach',JSON.stringify({...base.outreach,messageStudio:{mode:'friendly'}}));server={version:4,payload:{...base,outreach:{...base.outreach,messageStudio:{mode:'curiosity'}},discovery:{people:[{id:'new',name:'New remote buyer'}]}}};Object.assign(root.LeadIntelServerBridge,{conflict:false});
 assert.equal(await root.__hydrate(),false);assert.equal(root.LeadIntelServerBridge.conflict,false);assert.equal(JSON.parse(values.get('leadintel_customer_v2_outreach')).messageStudio.mode,'friendly');assert.equal(JSON.parse(values.get('leadintel_customer_v2_discovery')).people[0].name,'New remote buyer');
});

test('same-origin tabs serialize saves and the waiting tab uses the acknowledged version',async()=>{
 const puts=[],names=[];let releaseFirst,started;
 const firstStarted=new Promise(resolve=>started=resolve),firstResponse=new Promise(resolve=>releaseFirst=resolve);
 const fetch=async(input,options)=>{puts.push(JSON.parse(options.body));if(puts.length===1){started();await firstResponse;}return new Response(JSON.stringify({saved:true,version:puts.length+3}));};
 const first=load(fetch,{withBridge:true}),second=load(fetch,{withBridge:true,sharedValues:first.values});
 establishBase(first.root,first.values);let tail=Promise.resolve();
 const locks={request(name,options,callback){names.push(name);const run=tail.then(callback);tail=run.catch(()=>{});return run;}};
 first.root.AbortController=second.root.AbortController=AbortController;
 for(const runtime of [first,second]){runtime.root.navigator={locks};Object.assign(runtime.root.LeadIntelServerBridge,{conflict:false,conflictState:null});}
 first.values.set(MAIN,JSON.stringify({website:'https://seller.example',answers:{offer:'Edited offer'}}));
 const a=first.root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});await firstStarted;
 const b=second.root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});await new Promise(resolve=>setImmediate(resolve));
 const beforeRelease=puts.length;releaseFirst();assert.equal((await a).saved,true);assert.equal((await b).saved,true);
 assert.equal(beforeRelease,1,'second tab waits for the first cloud write');assert.deepEqual(puts.map(p=>p.version),[3,4]);assert.deepEqual(names,['leadintel:workspace-save:w1','leadintel:workspace-save:w1']);
});

test('a stalled save lock yields a retryable result and does not block the next save',async()=>{
 let writes=0,expire;const {root,values}=load(async()=>{writes++;return Response.json({saved:true,version:4});},{withBridge:true});
 establishBase(root,values);Object.assign(root.LeadIntelServerBridge,{conflict:false,conflictState:null});root.AbortController=AbortController;
 root.navigator={locks:{request(name,options){return new Promise((resolve,reject)=>options.signal?.addEventListener('abort',()=>reject(options.signal.reason),{once:true}));}}};
 const schedule=root.setTimeout;root.setTimeout=(fn,ms)=>{if(ms===15000)expire=fn;return schedule(fn,ms);};
 const saving=root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});await new Promise(resolve=>setImmediate(resolve));
 assert.equal(typeof expire,'function','waiting for another tab must have a deadline');expire();
 const result=await saving;assert.equal(result.saved,false);assert.equal(result.retryable,true);assert.equal(result.reason,'workspace_busy');assert.equal(writes,0);
 root.navigator.locks.request=(name,options,callback)=>callback();
 assert.equal((await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true})).saved,true);assert.equal(writes,1);
});
test('safe contention remains pending and persistence schedules its next automatic save',async()=>{
 const {root,values,timers}=load(async()=>new Response('{}'));establishBase(root,values);let calls=0;
 values.set(MAIN,JSON.stringify({website:'https://seller.example',answers:{offer:'Edited offer'}}));
 const status={textContent:''};root.document.getElementById=id=>id==='workspace-save-state'?status:null;
 root.LeadIntelServerBridge={ready:true,session:{authenticated:true},workspace:{id:'w1'},conflict:false,saveNow:async()=>{calls++;return {saved:false,retryable:true,reason:'concurrent_save'};}};
 assert.equal(await root.LeadIntelWorkspacePersistence.saveWorkspace({automatic:true}),false);
 assert.match(status.textContent,/saving shortly/);assert.doesNotMatch(status.textContent,/failed|conflict/);assert.equal(root.LeadIntelWorkspacePersistence.hasUnsavedChanges(),true);
 assert.equal(timers.size,1,'next automatic attempt remains scheduled');[...timers.values()][0]();await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,2);
});

test('a safe sync merge never reloads an active company research task',async()=>{
 const puts=[];let server;const {root,values,events,timers}=load(async(input,options)=>{
  puts.push(JSON.parse(options.body));return puts.at(-1).version<server.version?new Response(JSON.stringify({current:server}),{status:409}):new Response(JSON.stringify({saved:true,version:5}));
 },{withBridge:true});
 const base=establishBase(root,values);values.set(MAIN,JSON.stringify({...base.main,step:6}));
 server={version:4,payload:{...base,discovery:{people:[{id:'a',name:'Remote researched buyer'}]}}};
 let active=true;root.LeadIntelTaskCentre={list:()=>active?[{status:'running'}]:[]};
 Object.assign(root.LeadIntelServerBridge,{conflict:false,conflictState:null});
 const pending=await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});
 assert.equal(pending.retryable,true);assert.equal(pending.saved,false);
 assert.equal(events.includes('reload'),false,'saving must not interrupt in-flight research');
 active=false;assert.equal((await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true})).saved,true);
 assert.ok(events.includes('reload'),'the merged workspace can load safely after research completes');
});

test('an active research task saves through an unchanged server revision without replacing its live state',async()=>{
 const puts=[];let server;const {root,values,events}=load(async(input,options)=>{
  puts.push(JSON.parse(options.body));
  return puts.length===1?new Response(JSON.stringify({current:server}),{status:409}):new Response(JSON.stringify({saved:true,version:5}));
 },{withBridge:true});
 const base=establishBase(root,values);server={version:4,payload:structuredClone(base)};
 const research={selectedProspects:[{domain:'buyer.example',people:[{id:'saved',name:'Selected buyer',identitySource:'https://buyer.example/team'}]}],rawResults:[{url:'https://buyer.example/news',text:'Exact source evidence retained during the active run.'}]};
 values.set('leadintel_customer_v2_discovery',JSON.stringify(research));
 root.LeadIntelTaskCentre={list:()=>[{id:'buyer-search',status:'running'}]};
 Object.assign(root.LeadIntelServerBridge,{conflict:false,conflictState:null});
 let applied=0;const setItem=root.localStorage.setItem;root.localStorage.setItem=function(key,value){if(['leadintel_customer_v2_state','leadintel_customer_v2_discovery'].includes(key))applied++;return setItem.call(this,key,value);};
 const result=await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});
 assert.equal(result.saved,true);assert.deepEqual(puts.map(put=>put.version),[3,4]);
 assert.deepEqual(puts[1].payload.discovery,research);assert.equal(applied,0,'revision acknowledgement must not replace in-memory research from storage');
 assert.equal(events.includes('reload'),false);assert.equal(root.LeadIntelServerBridge.conflict,false);
 assert.equal(root.LeadIntelWorkspacePersistence.hasUnsavedChanges(),false);assert.equal(root.LeadIntelWorkspacePersistence.syncedBase('w1').version,5);
});

test('an active research revision retry defers real remote changes and retains the eventual conflict gate',async()=>{
 let writes=0,server;const {root,values,events}=load(async()=>{
  writes++;return new Response(JSON.stringify({current:server}),{status:409});
 },{withBridge:true});
 const base=establishBase(root,values);server={version:4,payload:structuredClone(base)};
 values.set(MAIN,JSON.stringify({...base.main,answers:{offer:'New local offer'}}));
 let active=true;root.LeadIntelTaskCentre={list:()=>active?[{status:'running'}]:[]};
 Object.assign(root.LeadIntelServerBridge,{conflict:false,conflictState:null});
 const fetch=root.fetch;let calls=0;root.fetch=async(...args)=>{if(++calls===2)server={version:5,payload:{...base,main:{...base.main,answers:{offer:'Competing remote offer'}}}};return fetch(...args);};
 const pending=await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});
 assert.equal(writes,2);assert.equal(pending.reason,'research_in_progress');assert.equal(events.includes('reload'),false);
 assert.equal(JSON.parse(values.get(MAIN)).answers.offer,'New local offer');assert.equal(root.LeadIntelWorkspacePersistence.syncedBase('w1').version,3);
 active=false;const result=await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});
 assert.equal(result.conflict,true);assert.equal(root.LeadIntelServerBridge.conflict,true);
 assert.equal(JSON.parse(values.get(RECOVERY)).server.payload.main.answers.offer,'Competing remote offer');
 assert.equal(JSON.parse(values.get(RECOVERY)).local.main.answers.offer,'New local offer');
});

test('continuous revision-only contention during research retries at most three writes per save cycle',async()=>{
 let writes=0,base;const {root,values,events}=load(async()=>new Response(JSON.stringify({current:{version:4+writes++,payload:base}}),{status:409}),{withBridge:true});
 base=establishBase(root,values);values.set(MAIN,JSON.stringify({...base.main,answers:{offer:'Unsynced local offer'}}));
 root.LeadIntelTaskCentre={list:()=>[{status:'running'}]};Object.assign(root.LeadIntelServerBridge,{conflict:false,conflictState:null});
 const result=await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});
 assert.equal(writes,3);assert.equal(result.saved,false);assert.equal(result.retryable,true);assert.equal(result.reason,'concurrent_save');
 assert.equal(events.includes('reload'),false);assert.equal(root.LeadIntelServerBridge.conflict,false);
 assert.equal(JSON.parse(values.get(MAIN)).answers.offer,'Unsynced local offer');assert.equal(root.LeadIntelWorkspacePersistence.syncedBase('w1').version,3);
 assert.equal(JSON.parse(values.get('leadintel_customer_v2_server_dirty')).base_version,3);
});

test('a failed revision retry keeps the original baseline for a later competing edit',async()=>{
 let writes=0,server;const {root,values}=load(async()=>{
  if(++writes===2)throw new TypeError('Failed to fetch');
  return new Response(JSON.stringify({current:server}),{status:409});
 },{withBridge:true});
 const base=establishBase(root,values);server={version:4,payload:structuredClone(base)};
 values.set(MAIN,JSON.stringify({...base.main,answers:{offer:'Local offer after research'}}));
 let active=true;root.LeadIntelTaskCentre={list:()=>active?[{status:'running'}]:[]};Object.assign(root.LeadIntelServerBridge,{conflict:false,conflictState:null});
 await assert.rejects(()=>root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true}),/Failed to fetch/);
 assert.equal(root.LeadIntelServerBridge.stateVersion,4);assert.equal(root.LeadIntelWorkspacePersistence.syncedBase('w1').version,3);
 assert.equal(JSON.parse(values.get('leadintel_customer_v2_server_dirty')).base_version,3);
 active=false;server={version:5,payload:{...base,main:{...base.main,answers:{offer:'Competing remote offer'}}}};
 assert.equal((await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true})).conflict,true);
 assert.equal(JSON.parse(values.get(RECOVERY)).local.main.answers.offer,'Local offer after research');
 assert.equal(JSON.parse(values.get(RECOVERY)).server.payload.main.answers.offer,'Competing remote offer');
});

test('sync conflict recovery overflows to durable storage before replacing local state and can read its backup again',async()=>{
 const {root,values,events}=load(async()=>Response.json({version:12,payload:{main:{website:'server.example'}}}),{withBridge:true});
 values.set(RECOVERY,JSON.stringify({workspace_id:'w1',original:{local:{main:{website:'original.example'}}}}));
 const durable=new Map();let release,started=false;const commit=new Promise(resolve=>release=resolve);
 root.LeadIntelAccountCache={saveRecoverySnapshot:async record=>{started=true;await commit;durable.set('backup-1',JSON.parse(JSON.stringify(record)));return 'backup-1';},readRecoverySnapshot:async key=>durable.get(key)};
 const nativeSet=root.localStorage.setItem;root.localStorage.setItem=(key,value)=>{if(key===RECOVERY&&String(value).length>200)throw Object.assign(Error('Quota exceeded'),{name:'QuotaExceededError'});nativeSet(key,value);};
 const resolving=root.LeadIntelServerBridge.resolveConflictUseServer();try{await new Promise(resolve=>setImmediate(resolve));assert.equal(started,true,'quota overflow must start a durable backup');assert.equal(JSON.parse(values.get(MAIN)).answers.offer,'Local offer');assert.equal(events.includes('reload'),false);}finally{release();}
 assert.equal((await resolving).resolved,true);const pointer=JSON.parse(values.get(RECOVERY));assert.equal(pointer.format,'leadintel-indexed-sync-recovery-v1');assert.equal(durable.get(pointer.key).original.local.main.website,'original.example');assert.equal(durable.get(pointer.key).local.main.answers.offer,'Local offer');
 root.LeadIntelAccountCache.saveRecoverySnapshot=async record=>{durable.set('backup-2',JSON.parse(JSON.stringify(record)));return 'backup-2';};
 root.LeadIntelServerBridge.conflict=true;assert.equal((await root.LeadIntelServerBridge.resolveConflictUseServer()).resolved,true);assert.equal(durable.get('backup-2').original.local.main.website,'original.example');
});
test('a failed durable conflict backup cannot discard the prior backup or working draft',async()=>{
 const {root,values}=load(async()=>Response.json({version:12,payload:{main:{website:'server.example'}}}),{withBridge:true});
 const prior=JSON.stringify({workspace_id:'w1',local:{main:{website:'prior.example'}}});values.set(RECOVERY,prior);
 root.localStorage.setItem=(key,value)=>{if(key===RECOVERY)throw Object.assign(Error('Quota exceeded'),{name:'QuotaExceededError'});values.set(key,String(value));};
 root.LeadIntelAccountCache={saveRecoverySnapshot:async()=>{throw Error('Durable backup unavailable');}};
 const result=await root.LeadIntelServerBridge.resolveConflictUseServer();assert.equal(result.resolved,false);assert.equal(values.get(RECOVERY),prior);assert.equal(JSON.parse(values.get(MAIN)).answers.offer,'Local offer');assert.equal(root.LeadIntelServerBridge.conflict,true);
});
test('durable sync recovery downloads the original data and rejects another workspace envelope',async()=>{
 const {root,values}=load(async()=>Response.json({version:12,payload:{main:{website:'server.example'}}}),{withBridge:true});
 values.set(RECOVERY,JSON.stringify({format:'leadintel-indexed-sync-recovery-v1',workspace_id:'w1',key:'backup'}));
 let record={workspace_id:'w1',local:{main:{website:'protected.example'}}},file,clicked=false;root.LeadIntelAccountCache={readRecoverySnapshot:async()=>record};
 root.URL={createObjectURL:blob=>{file=blob;return 'blob:backup';},revokeObjectURL(){}};root.document.createElement=()=>({click(){clicked=true;}});
 assert.equal(await root.LeadIntelServerBridge.downloadSyncRecovery(),true);assert.equal(clicked,true);assert.equal(JSON.parse(await file.text()).local.main.website,'protected.example');
 record={workspace_id:'w2',local:{main:{website:'other.example'}}};clicked=false;assert.equal(await root.LeadIntelServerBridge.downloadSyncRecovery(),false);assert.equal(clicked,false);
 const result=await root.LeadIntelServerBridge.resolveConflictUseServer();assert.equal(result.resolved,false);assert.equal(JSON.parse(values.get(MAIN)).answers.offer,'Local offer');
});
test('a workspace switch while committing durable sync recovery cannot publish its pointer or replace state',async()=>{
 const {root,values}=load(async()=>Response.json({version:12,payload:{main:{website:'server.example'}}}),{withBridge:true});const prior=JSON.stringify({workspace_id:'w1',local:{main:{website:'prior.example'}}});values.set(RECOVERY,prior);
 root.localStorage.setItem=(key,value)=>{if(key===RECOVERY)throw Object.assign(Error('Quota exceeded'),{name:'QuotaExceededError'});values.set(key,String(value));};
 root.LeadIntelAccountCache={saveRecoverySnapshot:async()=>{root.LeadIntelServerBridge.workspace={id:'w2'};root.LeadIntelServerBridge.conflict=false;root.LeadIntelServerBridge.conflictState=null;return 'saved-for-w1';}};
 const result=await root.LeadIntelServerBridge.resolveConflictUseServer();assert.equal(result.resolved,false);assert.equal(values.get(RECOVERY),prior);assert.equal(JSON.parse(values.get(MAIN)).answers.offer,'Local offer');assert.equal(root.LeadIntelServerBridge.conflict,false,'old resolution must not mark the new workspace conflicting');
});

test('recovery callers recheck workspace ownership after a completed backup before flags or state change',async()=>{
 for(const operation of ['resolver','reconcile','enter']){
  const {root,values,events}=load(async()=>Response.json({version:12,payload:{main:{website:'server.example'}}}),{withBridge:true});
  const base=establishBase(root,values),initial=values.get(MAIN),nativeSet=root.localStorage.setItem;
  root.localStorage.setItem=(key,value)=>{nativeSet(key,value);if(key===RECOVERY)Promise.resolve().then(()=>{Object.assign(root.LeadIntelServerBridge,{workspace:{id:'w2'},stateVersion:77,conflict:false,conflictState:null,conflictDetails:null});});};
  if(operation==='resolver')await root.LeadIntelServerBridge.resolveConflictUseServer();
  if(operation==='reconcile')await root.__reconcileServerState({version:12,payload:base},root.LeadIntelWorkspacePersistence.syncedBase('w1'));
  if(operation==='enter')await root.__enterConflict({version:12,payload:base});
  assert.equal(root.LeadIntelServerBridge.workspace.id,'w2',operation);assert.equal(root.LeadIntelServerBridge.stateVersion,77,operation);assert.equal(root.LeadIntelServerBridge.conflict,false,operation);assert.equal(root.LeadIntelServerBridge.conflictState,null,operation);assert.equal(root.LeadIntelServerBridge.conflictDetails,null,operation);assert.equal(values.get(MAIN),initial,operation);assert.equal(events.includes('reload'),false,operation);
 }
});

test('workspace state response-body stalls retain the network deadline before acknowledgement',async()=>{
 let expire,releaseBody;const pendingBody=new Promise(resolve=>{releaseBody=resolve;});
 const {root}=load(async()=>({ok:true,status:200,clone:()=>({json:()=>pendingBody}),json:()=>pendingBody}),{withBridge:true});
 root.AbortController=AbortController;root.DOMException=DOMException;
 const bridge=root.LeadIntelServerBridge;bridge.conflict=false;bridge.conflictState=null;
 const schedule=root.setTimeout;root.setTimeout=(fn,ms)=>{if(ms===40000)expire=fn;return schedule(fn,ms);};
 let outcome;const saving=bridge.saveNow({saveIntent:true,explicitSave:true}).then(result=>{outcome={result};},error=>{outcome={error};});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(typeof expire,'function');expire();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(outcome?.error?.code,'request_timeout');assert.equal(bridge.stateVersion,3);
 releaseBody({saved:true,version:4});await saving;await new Promise(resolve=>setImmediate(resolve));assert.equal(bridge.stateVersion,3,'late acknowledgement cannot become an accepted success');assert.notEqual(root.LeadIntelWorkspacePersistence.syncedBase('w1')?.version,4,'a canceled late read cannot publish a synced browser snapshot');
});

test('first concurrent buyer lists survive 409 reconciliation, acknowledged save and reload',async()=>{
 const DISC='leadintel_customer_v2_discovery',puts=[];let server;
 const h=load(async(_url,options={})=>{
  if(options.method==='PUT'){puts.push(JSON.parse(options.body));return Response.json(puts.length===1?{current:server}:{saved:true,version:5},{status:puts.length===1?409:200});}
  return Response.json(server);
 },{withBridge:true});
 const base=establishBase(h.root,h.values);
 h.values.set(DISC,JSON.stringify({people:[{id:'anna',name:'Anna Buyer',publicEmail:'anna@buyer.example',publicEmailUrl:'https://buyer.example/team'}]}));
 server={version:4,payload:{...base,discovery:{people:[{id:'bob',name:'Bob Buyer',publicPhone:'+37120000001'}]}}};
 Object.assign(h.root.LeadIntelServerBridge,{conflict:false,conflictState:null});
 const saved=await h.root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});assert.equal(saved.saved,true);assert.equal(puts.length,2);
 assert.deepEqual(puts[1].payload.discovery.people.map(p=>p.id),['anna','bob']);
 const reloaded=load(async()=>Response.json({version:5,payload:puts[1].payload}),{withBridge:true,sharedValues:h.values});
 assert.equal(JSON.parse(reloaded.values.get(DISC)).people.length,2);
 const ack=reloaded.root.LeadIntelWorkspacePersistence.syncedBase('w1');assert.equal(ack.version,5);assert.equal(ack.payload.discovery.people[0].publicEmail,'anna@buyer.example');
 assert.ok(h.values.get(RECOVERY));
});

test('a 409 while reviewing different pending companies preserves both assessments and retries once',async()=>{
 const puts=[];let server;
 const {root,values}=load(async(input,options)=>{
  puts.push(JSON.parse(options.body));
  return puts.length===1?Response.json({current:server},{status:409}):Response.json({saved:true,version:5});
 },{withBridge:true});
 const base=establishBase(root,values),key='leadintel_customer_v2_discovery';
 base.discovery.potentialMatches=[{domain:'first.example',score:50},{domain:'second.example',score:60}];
 values.set(key,JSON.stringify(base.discovery));
 await root.LeadIntelWorkspacePersistence.snapshotFromServerPayload(base,{workspaceId:'w1',version:3,localData:root.LeadIntelWorkspacePersistence.currentWorkspaceData(),dirty:false});
 const local=structuredClone(base.discovery);local.potentialMatches[0].score=73;values.set(key,JSON.stringify(local));
 server={version:4,payload:structuredClone(base)};server.payload.discovery.potentialMatches[1].score=82;
 Object.assign(root.LeadIntelServerBridge,{conflict:false,conflictState:null});
 const result=await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true});
 assert.equal(result.saved,true);assert.equal(puts.length,2);assert.equal(puts[1].version,4);
 assert.deepEqual(puts[1].payload.discovery.potentialMatches.map(r=>r.score),[73,82]);
 assert.equal(root.LeadIntelServerBridge.conflict,false);
});

test('a queued save must not pack or upload the next signed-in user’s data under an old intent',async()=>{
 const puts=[],{root,values}=load(async(_,opts)=>{puts.push(opts.body);return Response.json({saved:true,version:4});},{withBridge:true});
 const bridge=root.LeadIntelServerBridge;
 Object.assign(bridge,{conflict:false,session:{authenticated:true,user:{id:'first'}}});
 const save=bridge.saveNow({saveIntent:true,explicitSave:true});
 bridge.session.user.id='next';
 values.set(MAIN,JSON.stringify({website:'next.example'}));
 assert.equal((await save).saved,false);assert.equal(puts.length,0);assert.equal(bridge.stateVersion,3);
});

test('a late PUT response cannot publish a previous account’s revision or browser snapshot',async()=>{
 let respond,begin;const started=new Promise(resolve=>begin=resolve);
 const {root,values}=load(()=>new Promise(resolve=>{respond=resolve;begin();}),{withBridge:true});
 const bridge=root.LeadIntelServerBridge;
 Object.assign(bridge,{conflict:false,session:{authenticated:true,user:{id:'first'}}});
 const saving=bridge.saveNow({saveIntent:true,explicitSave:true});await started;
 bridge.session.user.id='next';values.set('leadintel_account_context_v1','new-account');
 values.set(MAIN,JSON.stringify({website:'next.example'}));
 respond(Response.json({saved:true,version:4}));
 await assert.rejects(saving,{code:'account_context_changed'});
 assert.equal(bridge.stateVersion,3);
 assert.equal(JSON.parse(values.get(MAIN)).website,'next.example');
 assert.equal(values.has(root.LeadIntelWorkspacePersistence.SNAPSHOT_KEY),false);
});

test('a changing workspace cannot spin through automatic reloads or overwrite the last hydrated version',async()=>{
 const session=new Map(),values=new Map([['leadintel_customer_v2_workspace','w1']]);
 async function open(version){
  const payload={main:{website:'https://v'+version+'.example'},discovery:{},outreach:{},delivery:{},meta:{discovery:{}}};
  const {root,events}=load(async()=>Response.json({version,payload}),{withBridge:true,sharedValues:values});
  root.sessionStorage={getItem:k=>session.get(k)??null,setItem:(k,v)=>session.set(k,v),removeItem:k=>session.delete(k)};
  Object.assign(root.LeadIntelServerBridge,{conflict:false,session:{authenticated:true,user:{id:'u1'}}});
  await root.LeadIntelWorkspacePersistence.ready;
  return {stay:await root.__hydrate(),events};
 }
 assert.equal((await open(4)).stay,false);
 await assert.rejects(open(5),{code:'workspace_changing'});
 assert.equal(JSON.parse(values.get(MAIN)).website,'https://v4.example');
 assert.equal((await open(5)).stay,false,'manual retry may hydrate once');
 const stable=await open(5);assert.equal(stable.stay,true);assert.ok(!stable.events.includes('reload'));
 assert.equal(JSON.parse(values.get(MAIN)).website,'https://v5.example');
});

test('slow workspace verification offers recovery while keeping workspace access locked',()=>{
 const {root,timers}=load(async()=>Response.json({}));
 const attrs=new Map(),nodes={};
 root.document.documentElement={setAttribute:(k,v)=>attrs.set(k,v),getAttribute:k=>attrs.get(k),removeAttribute:k=>attrs.delete(k)};
 root.document.getElementById=k=>nodes[k]??={};
 vm.runInNewContext(fs.readFileSync(require.resolve('../account-cache.js'),'utf8'),root);
 assert.equal(attrs.get('data-account-check'),'pending');
 const timer=[...timers.values()].find(t=>t.ms===15000);assert.ok(timer);timer();
 assert.equal(attrs.get('data-account-check'),'error');assert.match(nodes['account-recovery-message'].textContent,/still checking/i);
 root.LeadIntelAccountCache.complete();assert.equal(attrs.has('data-account-check'),false);
});
