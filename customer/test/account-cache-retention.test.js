const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {IDBFactory}=require('fake-indexeddb');
const source=fs.readFileSync(require.resolve('../account-cache.js'),'utf8'),DBNAME='leadintel_account_archives_v1',PREFIX='leadintel_workspace_snapshot_v1:',PINS='leadintel_archive_pending_v2:',PTR='leadintel_customer_v2_workspace_saved_snapshot_v1';
function locks(){let tail=Promise.resolve();return {request(_key,_options,operation){const result=tail.then(operation);tail=result.catch(()=>{});return result;}};}
function setup({indexedDB=new IDBFactory(),values=new Map([['leadintel_customer_v2_workspace','w1']]),sharedLocks=locks(),compression=true,onSet,onCompress}={}){
 class Storage{constructor(map){this.map=map;}get length(){return this.map.size;}key(i){return [...this.map.keys()][i]??null;}getItem(k){return this.map.get(k)??null;}setItem(k,v){onSet?.(k,v);this.map.set(k,String(v));}removeItem(k){this.map.delete(k);}}
 const attributes=new Map(),events=[],root={indexedDB,Storage,localStorage:new Storage(values),sessionStorage:new Storage(new Map()),navigator:{locks:sharedLocks,storage:{estimate:async()=>({usage:12345,quota:99999})}},TextEncoder,TextDecoder,ArrayBuffer,Uint8Array,Blob,Response:class extends Response{async arrayBuffer(){const data=await super.arrayBuffer();await onCompress?.(data);return data;}},CompressionStream:compression?CompressionStream:undefined,DecompressionStream:compression?DecompressionStream:undefined,crypto:require('node:crypto').webcrypto,setTimeout,clearTimeout,URL,console,location:{href:'https://example.test/customer/',search:'',reload(){}},document:{documentElement:{setAttribute:(k,v)=>attributes.set(k,v),removeAttribute:k=>attributes.delete(k)},getElementById:()=>null},CustomEvent:class{constructor(type,{detail}){this.type=type;this.detail=detail;}},dispatchEvent:event=>events.push(event)};
 vm.runInNewContext(source,root);return {root,api:root.LeadIntelAccountCache,indexedDB,values,attributes,events};
}
async function openDB(indexedDB,version=4){return new Promise((resolve,reject)=>{const request=indexedDB.open(DBNAME,version);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});}
async function write(indexedDB,key,value){const db=await openDB(indexedDB);await new Promise((resolve,reject)=>{const tx=db.transaction('archives','readwrite');tx.objectStore('archives').put(value,key);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();}
async function raw(indexedDB,key){const db=await openDB(indexedDB);const value=await new Promise((resolve,reject)=>{const tx=db.transaction('archives'),r=tx.objectStore('archives').get(key);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});db.close();return value;}
const baseline=(version,value='business')=>({schema_version:1,workspace_id:'w1',server_version:version,server_synced:true,server_payload:{value},data:{value}});
const eligible=record=>record?.schema_version===1&&record.server_synced===true&&JSON.stringify(record.data)===JSON.stringify(record.server_payload);
const pointer=key=>JSON.stringify({format:'leadintel-indexed-workspace-snapshot-v1',workspace_id:'w1',key});
const publish=(r,record,expected=r.values.get(PTR)??null)=>r.api.publishRecoverySnapshot(record,{pointerKey:PTR,encodePointer:pointer,expectedPointer:expected,eligibleBaseline:eligible});

test('foreground publication durably commits without waiting for unrelated archive maintenance',async()=>{
 let releaseHistory,historyStarted;
 const started=new Promise(resolve=>historyStarted=resolve),gate=new Promise(resolve=>releaseHistory=resolve);
 const r=setup({onCompress:async function(data){if(data&&require('node:zlib').gunzipSync(Buffer.from(data)).toString().includes('slow-legacy-history')){historyStarted();await gate;}}});
 await r.api.pending;
 const timers=[];r.root.setTimeout=(fn,ms)=>ms===10000?(timers.push(fn),timers.length):setTimeout(fn,ms);
 const old=PREFIX+'legacy-slow';await write(r.indexedDB,old,JSON.stringify({workspace_id:'w1',manual:'slow-legacy-history '+('preserve exact old manual data '.repeat(3000))}));
 const record=baseline(2,'Newest acknowledged work');
 const saving=r.api.publishRecoverySnapshot(record,{pointerKey:PTR,encodePointer:pointer,expectedPointer:null,eligibleBaseline:eligible,deferMaintenance:true});
 try{
  const first=await Promise.race([saving.then(key=>({key})),started.then(()=>({blocked:true}))]);
  assert.equal(first.blocked,undefined,'housekeeping must not delay a committed foreground save');
  const reopened=await r.api.readRecoveryPointer(PTR,{workspaceId:'w1'});
  assert.equal(JSON.stringify(reopened.record),JSON.stringify(record));
  assert.equal(await raw(r.indexedDB,PINS+first.key),undefined,'Saved still waits for durable publication and pin release');
  assert.equal(typeof await raw(r.indexedDB,old),'string','older data is retained until maintenance');
  assert.equal(timers.length,1,'safe maintenance is deferred, not discarded');
  timers.shift()();await started;releaseHistory();await r.api.compactRecoveryStorage({eligibleBaseline:eligible});
  assert.equal((await raw(r.indexedDB,old)).format,'leadintel-archive-gzip-v2');
 }finally{releaseHistory();await saving.catch(()=>{});}
});
test('unchanged encoded roots reuse their reference proof and changed roots retain the newly referenced snapshot',async()=>{
 const r=setup();await r.api.pending;Object.assign(r.root,{btoa,atob});vm.runInNewContext(fs.readFileSync(require.resolve('../state-budget.js'),'utf8'),r.root);
 const key='leadintel_customer_v2_discovery',a=PREFIX+'proof-a',b=PREFIX+'proof-b',current=PREFIX+'proof-current';
 await write(r.indexedDB,a,JSON.stringify(baseline(1)));await write(r.indexedDB,current,JSON.stringify(baseline(3)));r.values.set(PTR,pointer(current));
 const setRoot=target=>r.root.localStorage.setItem(key,JSON.stringify({saved:JSON.parse(pointer(target)),evidence:'Retained evidence ā😀. '.repeat(4000)}));setRoot(a);
 const codec=r.root.LeadIntelStateBudget,decode=codec.restoreLocalStorageValue;let reads=0;codec.restoreLocalStorageValue=(...args)=>{reads++;return decode(...args);};
 await r.api.getRecoveryStorageDiagnostics({eligibleBaseline:eligible});const first=reads;assert.ok(first>0);await r.api.getRecoveryStorageDiagnostics({eligibleBaseline:eligible});assert.equal(reads,first,'unchanged roots must not be repeatedly decompressed');
 await write(r.indexedDB,b,JSON.stringify(baseline(1)));setRoot(b);await r.api.compactRecoveryStorage({eligibleBaseline:eligible});
 assert.ok(reads>first,'changed encoded bytes invalidate the proof');assert.equal(await raw(r.indexedDB,a),undefined);assert.ok(await raw(r.indexedDB,b),'the new reference remains protected from collection');assert.ok(await raw(r.indexedDB,current));
});

test('foreground publication reclaims space and retries once after a real archive quota failure',async()=>{
 const r=setup();await r.api.pending;const timers=[];
 r.root.setTimeout=(fn,ms)=>ms===10000?(timers.push(fn),timers.length):setTimeout(fn,ms);
 const legacy=PREFIX+'quota-legacy';await write(r.indexedDB,legacy,JSON.stringify({workspace_id:'w1',manual:'Keep this unique draft '.repeat(4000)}));
 const prototype=require('fake-indexeddb').IDBObjectStore.prototype,put=prototype.put;let failures=0;
 try{
  prototype.put=function(value,key){if(String(key).startsWith(PREFIX)&&failures===0){failures++;throw new DOMException('Controlled archive capacity','QuotaExceededError');}return put.call(this,value,key);};
  const record=baseline(3,'New acknowledged revision'),key=await r.api.publishRecoverySnapshot(record,{pointerKey:PTR,encodePointer:pointer,expectedPointer:null,eligibleBaseline:eligible,deferMaintenance:true});
  assert.equal(failures,1);assert.equal((await raw(r.indexedDB,legacy)).format,'leadintel-archive-gzip-v2','quota retry performs safe maintenance first');
  assert.equal(JSON.stringify((await r.api.readRecoveryPointer(PTR,{workspaceId:'w1'})).record),JSON.stringify(record));
  assert.equal(await raw(r.indexedDB,PINS+key),undefined);assert.equal(timers.length,1);
 }finally{prototype.put=put;}
});

test('deferred foreground maintenance cannot cross an account or publication-pointer change',async()=>{
 for(const change of ['account','pointer']){
  const r=setup();await r.api.pending;const timers=[];
  r.root.setTimeout=(fn,ms)=>ms===10000?(timers.push(fn),timers.length):setTimeout(fn,ms);
  const legacy=PREFIX+'protected-'+change,original=JSON.stringify({workspace_id:'w1',manual:'Retain uncommitted manual evidence '.repeat(3000)});await write(r.indexedDB,legacy,original);
  await r.api.publishRecoverySnapshot(baseline(2),{pointerKey:PTR,encodePointer:pointer,expectedPointer:null,eligibleBaseline:eligible,deferMaintenance:true});
  if(change==='account')r.values.set('leadintel_account_context_v1','different-account');else r.values.set(PTR,pointer(PREFIX+'different-owner'));
  const pointerBefore=r.values.get(PTR);timers.shift()();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(await raw(r.indexedDB,legacy),original);assert.equal(r.values.get(PTR),pointerBefore);
 }
});

test('foreground owner retirement preserves bounded history without waiting for storage diagnostics',async()=>{
 const r=setup({compression:false});await r.api.pending;const previous=await publish(r,ownedSnapshot(1)),timers=[];
 r.root.setTimeout=(fn,ms)=>ms===10000?(timers.push(fn),timers.length):setTimeout(fn,ms);
 let startEstimate,finishEstimate;const started=new Promise(resolve=>startEstimate=resolve),gate=new Promise(resolve=>finishEstimate=resolve);
 r.root.navigator.storage.estimate=()=>{startEstimate();return gate;};
 const saving=r.api.publishRecoverySnapshot(ownedSnapshot(2),{pointerKey:PTR,encodePointer:pointer,expectedPointer:r.values.get(PTR),eligibleBaseline:eligible,deferMaintenance:true});
 try{
  const first=await Promise.race([saving.then(key=>({key})),started.then(()=>({blocked:true}))]);
  assert.equal(first.blocked,undefined,'diagnostic quota estimates must not delay Saved');
  assert.equal(await raw(r.indexedDB,previous),undefined,'the exact superseded owner is still retired before returning');
  assert.ok(await raw(r.indexedDB,first.key));assert.equal(timers.length,1);
 }finally{finishEstimate({usage:12345,quota:99999});await saving.catch(()=>{});}
});

test('foreground publication does not wait for a large unread history; background slices then compress it and retire the superseded owner',async()=>{
 const r=setup();await r.api.pending;const previous=await publish(r,ownedSnapshot(1)),timers=[];
 r.root.setTimeout=(fn,ms)=>ms===10000?(timers.push(fn),timers.length):setTimeout(fn,ms);
 const history=JSON.stringify({text:'x'.repeat(8*1024*1024)});for(let i=0;i<9;i++)await write(r.indexedDB,'history:'+i,history);
 assert.equal((await r.api.getRecoveryStorageDiagnostics({eligibleBaseline:eligible})).measurementComplete,false);
 const record=ownedSnapshot(2);await r.api.publishRecoverySnapshot(record,{pointerKey:PTR,encodePointer:pointer,expectedPointer:r.values.get(PTR),eligibleBaseline:eligible,deferMaintenance:true});
 assert.ok(await raw(r.indexedDB,previous),'the save returned before the history was read');assert.equal(typeof await raw(r.indexedDB,'history:0'),'string');
 r.root.setTimeout=(fn,ms)=>ms===10000||ms===1000?(timers.push(fn),timers.length):setTimeout(fn,ms);
 for(let slice=0;slice<40&&timers.length;slice++){timers.shift()();await r.api.getRecoveryStorageDiagnostics({eligibleBaseline:eligible});await new Promise(resolve=>setTimeout(resolve,0));}
 assert.equal(timers.length,0,'maintenance ends by itself');
 assert.equal(await raw(r.indexedDB,previous),undefined);for(let i=0;i<9;i++)assert.ok(await raw(r.indexedDB,'history:'+i));
 assert.equal(JSON.stringify((await r.api.readRecoveryPointer(PTR,{workspaceId:'w1'})).record),JSON.stringify(record));
});

test('foreground quota retry retires an exact predecessor rewritten losslessly by compaction',async()=>{
 const r=setup({compression:false});await r.api.pending;const previous=await publish(r,ownedSnapshot(1,{data:{leadintel_customer_v2_state:JSON.stringify({manual:'Retained richer local evidence '.repeat(4000)})}})),timers=[];
 r.root.setTimeout=(fn,ms)=>ms===10000?(timers.push(fn),timers.length):setTimeout(fn,ms);r.root.CompressionStream=CompressionStream;r.root.DecompressionStream=DecompressionStream;
 const prototype=require('fake-indexeddb').IDBObjectStore.prototype,put=prototype.put;let failures=0;
 try{prototype.put=function(value,key){if(String(key).startsWith(PREFIX+'w1:2:')&&failures===0){failures++;throw new DOMException('Controlled archive capacity','QuotaExceededError');}return put.call(this,value,key);};
  const record=ownedSnapshot(2);await r.api.publishRecoverySnapshot(record,{pointerKey:PTR,encodePointer:pointer,expectedPointer:r.values.get(PTR),eligibleBaseline:eligible,deferMaintenance:true});
  assert.equal(failures,1);assert.equal(await raw(r.indexedDB,previous),undefined,'lossless compaction must not orphan the exact prior owner');
  assert.equal(JSON.stringify((await r.api.readRecoveryPointer(PTR,{workspaceId:'w1'})).record),JSON.stringify(record));
 }finally{prototype.put=put;}
});

test('a 9 MB acknowledged baseline publishes losslessly, reopens, and reports only aggregate storage metadata',async()=>{
 const r=setup();await r.api.pending;const record=baseline(2,'Evidence ā😀 '.repeat(350000));assert.ok(Buffer.byteLength(JSON.stringify(record))>9000000);
 const key=await publish(r,record),stored=await raw(r.indexedDB,key);assert.equal(stored.format,'leadintel-archive-gzip-v2');assert.ok(stored.data.byteLength<100000);
 const reopened=setup({indexedDB:r.indexedDB,values:r.values,sharedLocks:r.root.navigator.locks});await reopened.api.pending;
 const read=await reopened.api.readRecoveryPointer(PTR,{workspaceId:'w1'});assert.equal(JSON.stringify(read.record),JSON.stringify(record));assert.equal(read.raw,pointer(key));assert.equal(await raw(r.indexedDB,PINS+key),undefined);
 const diagnostic=await reopened.api.getRecoveryStorageDiagnostics();assert.equal(diagnostic.originUsageBytes,12345);assert.equal(diagnostic.originQuotaBytes,99999);assert.ok(reopened.attributes.has('data-archive-storage-diagnostics'));assert.doesNotMatch(JSON.stringify(diagnostic),/Evidence|business|snapshot_v1:|w1/);
});

test('GC reclaims only unreferenced superseded acknowledged baselines and protects all archive/conflict/pending roots',async()=>{
 const r=setup({compression:false});await r.api.pending;
 for(const [suffix,record]of [['old',baseline(1)],['current',baseline(3)],['archived',baseline(1)],['original',baseline(1)],['unknown',{workspace_id:'w1',data:{unique:'unknown'}}],['draft',{...baseline(1),server_synced:false}],['delta',{...baseline(1),data:{value:'unsaved'}}],['pinned',baseline(1)]])await write(r.indexedDB,PREFIX+suffix,JSON.stringify(record));
 r.values.set(PTR,pointer(PREFIX+'current'));
 await write(r.indexedDB,'leadintel_account_cache_v1:other',JSON.stringify({data:{saved:pointer(PREFIX+'archived')},sessionData:{}}));
 await write(r.indexedDB,PREFIX+'conflict',JSON.stringify({workspace_id:'w1',original:{local:{saved:pointer(PREFIX+'original')}}}));
 await write(r.indexedDB,PINS+'pin',JSON.stringify({format:'leadintel-archive-pending-v2',key:PREFIX+'pinned'}));
 const result=await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.equal(result.reclaimedRecordsThisPass,1);assert.equal(await raw(r.indexedDB,PREFIX+'old'),undefined);
 for(const suffix of ['current','archived','original','unknown','draft','delta','pinned','conflict'])assert.ok(await raw(r.indexedDB,PREFIX+suffix),suffix+' must survive');
});

test('unavailable cross-tab locks disable GC while retaining same-key lossless compression',async()=>{
 const r=setup({sharedLocks:undefined});delete r.root.navigator.locks;await r.api.pending;await write(r.indexedDB,PREFIX+'old',JSON.stringify(baseline(1,'x'.repeat(100000))));await write(r.indexedDB,PREFIX+'new',JSON.stringify(baseline(2)));r.values.set(PTR,pointer(PREFIX+'new'));
 const result=await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.equal(result.reclaimedRecordsThisPass,0);assert.equal((await raw(r.indexedDB,PREFIX+'old')).format,'leadintel-archive-gzip-v2');
});

test('failed pointer publication preserves the prior pointer and durable pending snapshot',async()=>{
 let fail=false;const r=setup({onSet(key){if(fail&&key===PTR)throw Object.assign(Error('quota'),{name:'QuotaExceededError'});}});await r.api.pending;
 const first=await publish(r,baseline(1));fail=true;await assert.rejects(publish(r,baseline(2)),{name:'QuotaExceededError'});assert.equal(r.values.get(PTR),pointer(first));
 const diagnostic=await r.api.getRecoveryStorageDiagnostics();assert.equal(diagnostic.pendingPins,1);assert.equal(diagnostic.totalRecords,3);
 await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.equal((await r.api.getRecoveryStorageDiagnostics()).pendingPins,1);
});

test('two tabs cannot overwrite a changed publication pointer or regress an acknowledged revision',async()=>{
 const r=setup(),other=setup({indexedDB:r.indexedDB,values:r.values,sharedLocks:r.root.navigator.locks});await r.api.pending;await other.api.pending.catch(()=>{});
 // The first schema upgrade fences the concurrently initialized tab; reopen it.
 const fresh=setup({indexedDB:r.indexedDB,values:r.values,sharedLocks:r.root.navigator.locks});await fresh.api.pending;
 const before=r.values.get(PTR)??null;const key=await publish(r,baseline(3),before);
 await assert.rejects(publish(fresh,baseline(4),before),error=>error.code==='archive_pointer_changed');assert.equal(r.values.get(PTR),pointer(key));
 await assert.rejects(publish(fresh,baseline(2)),error=>error.code==='archive_pointer_changed');
});

test('compression CAS cannot overwrite a record changed while gzip was being prepared',async()=>{
 let release,started;const gate=new Promise(resolve=>release=resolve),ready=new Promise(resolve=>started=resolve);let pause=true;
 const r=setup({onCompress:async()=>{if(pause){started();await gate;pause=false;}}});await r.api.pending;const key=PREFIX+'shared';await write(r.indexedDB,key,JSON.stringify({workspace_id:'w1',data:'old '.repeat(30000)}));
 const pending=r.api.compactRecoveryStorage();await ready;const replacement=JSON.stringify({workspace_id:'w1',data:'new unique value'});await write(r.indexedDB,key,replacement);release();await pending;assert.equal(await raw(r.indexedDB,key),replacement);
});

test('v4 migration preserves drafts but fences a paused v1 writer after its commit',async()=>{
 const indexedDB=new IDBFactory(),values=new Map([['leadintel_customer_v2_workspace','w1'],['leadintel_customer_v2_state','retained draft'],['leadintel_account_context_v1',JSON.stringify({workspaceId:'w1',userId:'u1',epoch:'li2:old'})]]);
 const request=indexedDB.open(DBNAME,1);await new Promise((resolve,reject)=>{request.onupgradeneeded=()=>request.result.createObjectStore('archives');request.onsuccess=resolve;request.onerror=reject;});request.result.onversionchange=()=>request.result.close();const oldTicket=values.get('leadintel_account_context_v1');
 const r=setup({indexedDB,values});await r.api.pending;assert.notEqual(values.get('leadintel_account_context_v1'),oldTicket);assert.equal(values.get('leadintel_customer_v2_state'),'retained draft');assert.ok(JSON.parse(values.get('leadintel_account_context_v1')).epoch.startsWith('li2:'));
 await assert.rejects(openDB(indexedDB,1),{name:'VersionError'});await assert.rejects(openDB(indexedDB,2),{name:'VersionError'});await assert.rejects(openDB(indexedDB,3),{name:'VersionError'});
});

test('incomplete deep or malformed reference walks disable collection; serialized array references survive',async()=>{
 for(const kind of ['deep','array','malformed']){
  const r=setup({compression:false});await r.api.pending;await write(r.indexedDB,PREFIX+'old',JSON.stringify(baseline(1)));await write(r.indexedDB,PREFIX+'current',JSON.stringify(baseline(2)));r.values.set(PTR,pointer(PREFIX+'current'));
  let ref=JSON.parse(pointer(PREFIX+'old'));if(kind==='deep')for(let i=0;i<40;i++)ref={nested:ref};if(kind==='array')ref=JSON.stringify([ref]);if(kind==='malformed')ref='[{"key":"'+PREFIX+'old"';
  await write(r.indexedDB,PREFIX+'unknown',JSON.stringify({data:ref}));const diagnostic=await r.api.compactRecoveryStorage({eligibleBaseline:eligible});
  assert.ok(await raw(r.indexedDB,PREFIX+'old'),kind);assert.equal(diagnostic.reclaimedRecordsThisPass,0);if(kind!=='array')assert.equal(diagnostic.measurementComplete,false);
 }
});

test('corrupt unrelated compressed records are retained without blocking a new protected publication',async()=>{
 const r=setup();await r.api.pending;const corrupt={format:'leadintel-archive-gzip-v2',decodedBytes:10,data:new Uint8Array([1,2,3]).buffer};await write(r.indexedDB,PREFIX+'corrupt',corrupt);
 const key=await publish(r,baseline(2));assert.ok(await raw(r.indexedDB,key));assert.ok(await raw(r.indexedDB,PREFIX+'corrupt'));const diagnostic=await r.api.getRecoveryStorageDiagnostics();assert.equal(diagnostic.measurementComplete,false);assert.ok(diagnostic.unknownRecords>0);
});

test('oversized logical archive scans stay partial and never collect against incomplete references',async()=>{
 const r=setup({compression:false});await r.api.pending;await write(r.indexedDB,PREFIX+'old',JSON.stringify(baseline(1)));await write(r.indexedDB,PREFIX+'new',JSON.stringify(baseline(2)));r.values.set(PTR,pointer(PREFIX+'new'));
 await write(r.indexedDB,PREFIX+'zz-large',{format:'leadintel-archive-gzip-v2',decodedBytes:64*1024*1024+1,data:new Uint8Array([1]).buffer});
 const diagnostic=await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.equal(diagnostic.measurementComplete,false);assert.ok(diagnostic.scannedLogicalBytes<=64*1024*1024);assert.ok(await raw(r.indexedDB,PREFIX+'old'));
});

test('an unresolved storage estimate cannot hold publication or the archive lock indefinitely',async()=>{
 const r=setup();r.root.navigator.storage.estimate=()=>new Promise(()=>{});await r.api.pending;const started=Date.now();await publish(r,baseline(1));assert.ok(Date.now()-started<2000);assert.equal(JSON.parse(r.attributes.get('data-archive-storage-diagnostics')).originQuotaBytes,null);
});

test('inline-only startup remains usable without IndexedDB while required indexed reads stay closed',async()=>{
 const indexedDB={open(){throw Object.assign(Error('Blocked'),{name:'SecurityError'});}},r=setup({indexedDB});await r.api.pending;
 const inline=JSON.stringify({schema_version:1,workspace_id:'w1',data:{draft:'kept'}});r.values.set(PTR,inline);await r.api.activate({workspaceId:'w1',userId:'u1'});
 const result=await r.api.readRecoveryPointer(PTR,{workspaceId:'w1'});assert.equal(result.raw,inline);assert.equal(result.record,null);assert.equal(r.api.current(),true);
 r.values.set(PTR,pointer(PREFIX+'missing'));await assert.rejects(r.api.readRecoveryPointer(PTR,{workspaceId:'w1'}),error=>error.code==='browser_archive_unavailable');assert.equal(r.values.get(PTR),pointer(PREFIX+'missing'));
});

function quotaDatabase(){
 const indexedDB=new IDBFactory(),open=indexedDB.open.bind(indexedDB),account={limit:Infinity,used:0,rejectCompressed:0};let committed=new Map();
 const size=value=>typeof value==='string'?Buffer.byteLength(value):value?.format==='leadintel-archive-gzip-v2'?value.data.byteLength+128:Buffer.byteLength(JSON.stringify(value));
 indexedDB.open=(...args)=>{const request=open(...args);request.addEventListener('success',()=>{const db=request.result,transaction=db.transaction.bind(db);db.transaction=(...args)=>{const tx=transaction(...args);if(args[1]!=='readwrite')return tx;const pending=new Map(committed),objectStore=tx.objectStore.bind(tx);tx.addEventListener('complete',()=>{committed=pending;account.used=[...committed.values()].reduce((a,b)=>a+b,0);});tx.objectStore=name=>{const store=objectStore(name),put=store.put.bind(store),remove=store.delete.bind(store);store.put=(value,key)=>{const next=new Map(pending);next.set(key,size(value));if(account.rejectCompressed>0&&value?.format==='leadintel-archive-gzip-v2'){account.rejectCompressed--;throw new DOMException('Origin capacity exhausted','QuotaExceededError');}if([...next.values()].reduce((a,b)=>a+b,0)>account.limit)throw new DOMException('Origin capacity exhausted','QuotaExceededError');pending.set(key,size(value));return put(value,key);};store.delete=key=>{pending.delete(key);return remove(key);};return store;};return tx;};});return request;};return {indexedDB,account};
}

test('native quota on an in-place compression preserves old data and still permits strictly eligible GC',async()=>{
 const {indexedDB,account}=quotaDatabase(),r=setup({indexedDB});await r.api.pending;
 await write(indexedDB,PREFIX+'old',JSON.stringify(baseline(1,'known acknowledged evidence '.repeat(5000))));await write(indexedDB,PREFIX+'new',JSON.stringify(baseline(2)));await write(indexedDB,PREFIX+'unknown',JSON.stringify({data:'unique unsynced draft'}));r.values.set(PTR,pointer(PREFIX+'new'));account.rejectCompressed=1;
 const diagnostic=await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.equal(diagnostic.compressionQuotaFailures,1);assert.equal(diagnostic.reclaimedRecordsThisPass,1);assert.equal(await raw(indexedDB,PREFIX+'old'),undefined);assert.ok(await raw(indexedDB,PREFIX+'unknown'));
});

test('near-capacity publication first frees bytes by lossless same-key compression without deleting unique versions',async()=>{
 const {indexedDB,account}=quotaDatabase(),r=setup({indexedDB});await r.api.pending;const first=baseline(1,'Evidence ā😀 '.repeat(350000)),oldKey=PREFIX+'legacy';await write(indexedDB,oldKey,JSON.stringify(first));r.values.set(PTR,pointer(oldKey));account.limit=account.used+1000;
 const second=baseline(2,'Changed evidence ā😀 '.repeat(250000)),key=await publish(r,second);assert.ok(account.used<account.limit);
 assert.equal(JSON.stringify(await r.api.readRecoverySnapshot(oldKey)),JSON.stringify(first));assert.equal(JSON.stringify((await r.api.readRecoveryPointer(PTR,{workspaceId:'w1'})).record),JSON.stringify(second));assert.ok(await raw(indexedDB,key));
});

test('successive bounded passes progress beyond 64 MB, resume after reopen, and collect only superseded acknowledged versions',async()=>{
 const r=setup();await r.api.pending;const value='Evidence '.repeat(500000);
 for(let version=1;version<=10;version++)await write(r.indexedDB,PREFIX+String(version).padStart(2,'0'),JSON.stringify(baseline(version,value)));
 const draftKey=PREFIX+'unique-draft',draft={schema_version:1,workspace_id:'w1',server_synced:false,data:{draft:'Unique unsaved evidence '.repeat(100000)}};await write(r.indexedDB,draftKey,JSON.stringify(draft));r.values.set(PTR,pointer(PREFIX+'10'));
 const first=await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.ok(first.compressedRecordsThisPass>0);assert.equal(first.reclaimedRecordsThisPass,0);assert.equal(first.cursorPersisted,true);
 const reopened=setup({indexedDB:r.indexedDB,values:r.values,sharedLocks:r.root.navigator.locks});await reopened.api.pending;let reclaimed=0;
 for(let pass=0;pass<4;pass++){const result=await reopened.api.compactRecoveryStorage({eligibleBaseline:eligible});reclaimed+=result.reclaimedRecordsThisPass;assert.ok(result.compressionAttemptedRecordsThisPass<=20);}
 assert.equal(reclaimed,9);for(let version=1;version<10;version++)assert.equal(await raw(r.indexedDB,PREFIX+String(version).padStart(2,'0')),undefined);
 assert.equal((await raw(r.indexedDB,PREFIX+'10')).format,'leadintel-archive-gzip-v2');assert.equal(JSON.stringify(await reopened.api.readRecoverySnapshot(draftKey)),JSON.stringify(draft));assert.equal((await reopened.api.readRecoveryPointer(PTR,{workspaceId:'w1'})).record.server_version,10);
 const final=await reopened.api.getRecoveryStorageDiagnostics();assert.equal(final.measurementComplete,true);assert.equal(final.collectionSkippedReason,'none');
});

test('a corrupt or oversized gzip reference index is not trusted as a complete reference inventory',async()=>{
 const r=setup();await r.api.pending;await write(r.indexedDB,PREFIX+'old',JSON.stringify(baseline(1)));await write(r.indexedDB,PREFIX+'new',JSON.stringify(baseline(2)));r.values.set(PTR,pointer(PREFIX+'new'));
 // No digest proof: declared index cannot suppress real deep references.
 let reference=JSON.parse(pointer(PREFIX+'old'));for(let i=0;i<40;i++)reference={nested:reference};const unknown={schema_version:1,workspace_id:'w1',data:{reference,text:'evidence '.repeat(10000)}};const key=await r.api.saveRecoverySnapshot(unknown),frame=await raw(r.indexedDB,key);frame.index.referencesComplete=true;frame.index.references=[];await write(r.indexedDB,key,frame);
 const result=await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.ok(await raw(r.indexedDB,PREFIX+'old'));assert.equal(result.measurementComplete,false);
});

test('an indexed acknowledged-shaped record outside the owned snapshot namespace is compressed but never collected',async()=>{
 const r=setup();await r.api.pending;
 const unknownKey='foreign-owner:retained-acknowledged-shape',record=baseline(1,'Retained unknown-namespace business evidence. '.repeat(3000)),currentKey=PREFIX+'newer-owned-baseline';
 await write(r.indexedDB,unknownKey,JSON.stringify(record));await write(r.indexedDB,currentKey,JSON.stringify(baseline(2)));r.values.set(PTR,pointer(currentKey));
 await r.api.compactRecoveryStorage({eligibleBaseline:eligible});
 const indexed=await raw(r.indexedDB,unknownKey);assert.equal(indexed.format,'leadintel-archive-gzip-v2');assert.equal(indexed.index.baseline.version,1,'the frame has a vetted acknowledgement index but no snapshot-key ownership');assert.ok(indexed.indexHash);
 const second=await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.equal(second.reclaimedRecordsThisPass,0,'a newer referenced baseline grants no ownership of foreign keys');
 const retained=await raw(r.indexedDB,unknownKey);assert.ok(retained,'unknown-namespace data must survive indexed collection');
 const text=await new Response(new Blob([retained.data]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
 const digest=value=>require('node:crypto').createHash('sha256').update(value).digest('hex');assert.equal(digest(text),digest(JSON.stringify(record)),'retained foreign data stays byte-exact');assert.ok(await raw(r.indexedDB,currentKey));
});

function legacyReferenceFrame(record){
 const text=JSON.stringify(record),compressed=require('node:zlib').gzipSync(text),frame={format:'leadintel-archive-gzip-v2',decodedBytes:Buffer.byteLength(text),data:Uint8Array.from(compressed).buffer,index:{version:1,consumer:'leadintel-account-archive-v2',referencesComplete:false,references:[],baseline:eligible(record)?{workspaceId:record.workspace_id,version:record.server_version}:null}};
 frame.indexHash=require('node:crypto').createHash('sha256').update(String(frame.decodedBytes)+'\0'+JSON.stringify(frame.index)).update(compressed).digest('hex');return frame;
}

test('freeform Markdown and JSON-like source text cannot hold acknowledged-history collection without a literal snapshot namespace',async()=>{
 const r=setup({compression:false});await r.api.pending;
 const sources={markdown:'[Official source](https://source.example/report)',fragment:'{Published announcement: planned expansion',arrayTitle:'[Research report] opening this year'};
 await write(r.indexedDB,PREFIX+'old',JSON.stringify(baseline(1,sources)));await write(r.indexedDB,PREFIX+'new',JSON.stringify(baseline(2,sources)));r.values.set(PTR,pointer(PREFIX+'new'));
 const result=await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.equal(result.measurementComplete,true);assert.equal(result.reclaimedRecordsThisPass,1);assert.equal(await raw(r.indexedDB,PREFIX+'old'),undefined);
});

test('legacy gzip reference proofs are retrofitted in place with identical gzip bytes and exact decoded content',async()=>{
 const r=setup();await r.api.pending;const record=baseline(1,{source:'[Official report](https://source.example/report)',text:'Source-backed evidence ā😀 '.repeat(5000)}),key=PREFIX+'legacy-proof',frame=legacyReferenceFrame(record);
 await write(r.indexedDB,key,frame);r.values.set(PTR,pointer(key));
 const result=await r.api.compactRecoveryStorage({eligibleBaseline:eligible}),updated=await raw(r.indexedDB,key);assert.equal(result.reindexedRecordsThisPass,1);assert.equal(updated.index.version,3);assert.equal(updated.index.consumer,'leadintel-account-archive-v3-decoded-references-v3');assert.equal(updated.index.referencesComplete,true);
 assert.deepEqual(Buffer.from(updated.data),Buffer.from(frame.data));assert.equal(updated.decodedBytes,frame.decodedBytes);assert.equal(JSON.stringify(await r.api.readRecoverySnapshot(key)),JSON.stringify(record));
 await publish(r,baseline(2,record.data.value));await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.equal(await raw(r.indexedDB,key),undefined);
});

test('retrofit preserves incomplete malformed operational-pointer and deep-reference holds',async()=>{
 const r=setup();await r.api.pending;await write(r.indexedDB,PREFIX+'old',JSON.stringify(baseline(1)));await write(r.indexedDB,PREFIX+'new',JSON.stringify(baseline(2)));r.values.set(PTR,pointer(PREFIX+'new'));
 const record={schema_version:1,workspace_id:'w1',server_synced:false,data:{brokenPointer:'[{"key":"'+PREFIX+'old"',bulk:'Preserved data '.repeat(10000)}};const key=PREFIX+'legacy-broken';await write(r.indexedDB,key,legacyReferenceFrame(record));
 const result=await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.equal(result.reindexedRecordsThisPass,1);assert.equal((await raw(r.indexedDB,key)).index.referencesComplete,false);assert.equal(result.measurementComplete,false);assert.ok(await raw(r.indexedDB,PREFIX+'old'));assert.equal(JSON.stringify(await r.api.readRecoverySnapshot(key)),JSON.stringify(record));
});

test('retrofit CAS cannot replace a different record published while the old gzip was decoding',async()=>{
 const r=setup();await r.api.pending;const key=PREFIX+'legacy-race',record={workspace_id:'w1',data:{text:'[Official](https://source.example) '+ 'safe '.repeat(20000)}};await write(r.indexedDB,key,legacyReferenceFrame(record));let calls=0,release,started;const gate=new Promise(resolve=>release=resolve),ready=new Promise(resolve=>started=resolve),NativeBlob=r.root.Blob;
 r.root.Blob=class extends NativeBlob{async text(){const value=await super.text();if(++calls===2){started();await gate;}return value;}};
 const pending=r.api.compactRecoveryStorage();await ready;const replacement=JSON.stringify({workspace_id:'w1',data:{draft:'A newer unique manual edit'}});await write(r.indexedDB,key,replacement);release();await pending;assert.equal(await raw(r.indexedDB,key),replacement);
});

test('bounded retrofit resumes beyond a 64 MB legacy-gzip prefix and eventually restores normal collection',async()=>{
 const r=setup();await r.api.pending;const value={source:'[Official report](https://source.example)',bulk:'Evidence '.repeat(500000)};
 for(let version=1;version<=10;version++)await write(r.indexedDB,PREFIX+'legacy-'+String(version).padStart(2,'0'),legacyReferenceFrame(baseline(version,value)));
 r.values.set(PTR,pointer(PREFIX+'legacy-10'));const first=await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.ok(first.reindexedRecordsThisPass>0);assert.ok(first.reindexedRecordsThisPass<10);assert.equal(first.cursorPersisted,true);
 const reopened=setup({indexedDB:r.indexedDB,values:r.values,sharedLocks:r.root.navigator.locks});await reopened.api.pending;let reclaimed=first.reclaimedRecordsThisPass;
 for(let pass=0;pass<4;pass++){const result=await reopened.api.compactRecoveryStorage({eligibleBaseline:eligible});reclaimed+=result.reclaimedRecordsThisPass;assert.ok(result.compressionAttemptedRecordsThisPass<=20);}
 assert.equal(reclaimed,9);const current=await raw(r.indexedDB,PREFIX+'legacy-10');assert.equal(current.index.version,3);assert.equal(current.index.referencesComplete,true);assert.equal((await reopened.api.readRecoveryPointer(PTR,{workspaceId:'w1'})).record.server_version,10);assert.equal((await reopened.api.getRecoveryStorageDiagnostics()).measurementComplete,true);
});

const RECOVERY_PTR='leadintel_customer_v2_sync_recovery_v1';
const recoveryBundle=value=>({main:{value},discovery:{},outreach:{},delivery:{},meta:{}});
function recoveryEnvelope(revision,{workspace='w1',original,createdAt,source='safe_merge'}={}){
 const first=original||{local:recoveryBundle('Original manual work'),server:{workspace_id:workspace,schema_version:1,version:1,payload:recoveryBundle('Original server work')}};
 return {schema_version:1,workspace_id:workspace,created_at:createdAt||new Date(Date.UTC(2026,10,14,12,0,revision)).toISOString(),source,conflict:null,original:first,local:recoveryBundle('Latest manual revision '+revision),server:{workspace_id:workspace,schema_version:1,version:revision+1,payload:recoveryBundle('Latest server revision '+revision)}};
}
const recoveryPointer=(key,workspace='w1')=>JSON.stringify({format:'leadintel-indexed-sync-recovery-v1',workspace_id:workspace,key});
const publishRecovery=(r,record)=>r.api.publishRecoverySnapshot(record,{pointerKey:RECOVERY_PTR,expectedPointer:r.values.get(RECOVERY_PTR)??null,encodePointer:key=>recoveryPointer(key,record.workspace_id)});

test('twenty large conflict-recovery publications retain one immutable original and the latest pair without UUID history growth',async()=>{
 const r=setup();r.root.LeadIntelStateBudget=require('../state-budget.js');await r.api.pending;const original={local:recoveryBundle('Original evidence '.repeat(100000)),server:{workspace_id:'w1',schema_version:1,version:1,payload:recoveryBundle('Original server evidence '.repeat(100000))}};let latest;
 for(let revision=1;revision<=20;revision++){
  latest=recoveryEnvelope(revision,{original});latest.local.discovery.evidence='Local evidence '.repeat(100000);latest.server.payload.discovery.evidence='Server evidence '.repeat(100000);
  await publishRecovery(r,r.root.LeadIntelStateBudget.packRecoveryRecord(latest));
  const count=(await r.api.getRecoveryStorageDiagnostics()).totalRecords;assert.ok(count<=3,'only current, one publication predecessor and maintenance may remain');
 }
 const stored=r.root.LeadIntelStateBudget.restoreRecoveryRecord((await r.api.readRecoveryPointer(RECOVERY_PTR,{workspaceId:'w1'})).record);assert.equal(JSON.stringify(stored.original),JSON.stringify(original));assert.equal(JSON.stringify(stored.local),JSON.stringify(latest.local));assert.equal(JSON.stringify(stored.server),JSON.stringify(latest.server));
});

test('known superseded recovery retirement protects every referenced, pinned, newer, unknown and other-lineage container',async()=>{
 const r=setup({compression:false});await r.api.pending;const current=recoveryEnvelope(10),cases={old:recoveryEnvelope(2),otherLineage:recoveryEnvelope(2,{original:{local:recoveryBundle('Different original'),server:{workspace_id:'w1',schema_version:1,version:1,payload:recoveryBundle('Different server original')}}}),otherWorkspace:recoveryEnvelope(2,{workspace:'w2'}),future:recoveryEnvelope(12),newerServer:{...recoveryEnvelope(2),server:{workspace_id:'w1',schema_version:1,version:50,payload:recoveryBundle('Newer contacts')}},pinned:recoveryEnvelope(2),archived:recoveryEnvelope(2),originalReference:recoveryEnvelope(2),unknown:{...recoveryEnvelope(2),unknownManualField:'Keep unique work'},browserDraft:{server_synced:false,data:{manual:'Unique unsynced draft'}}};
 for(const [label,record]of Object.entries(cases))await write(r.indexedDB,PREFIX+label,JSON.stringify(record));await write(r.indexedDB,PREFIX+'current-recovery',JSON.stringify(current));r.values.set(RECOVERY_PTR,recoveryPointer(PREFIX+'current-recovery'));
 await write(r.indexedDB,PINS+'recovery',JSON.stringify({format:'leadintel-archive-pending-v2',key:PREFIX+'pinned'}));await write(r.indexedDB,'leadintel_account_cache_v1:other',JSON.stringify({data:{recovery:recoveryPointer(PREFIX+'archived')}}));await write(r.indexedDB,PREFIX+'unknown-root',JSON.stringify({original:{pointer:recoveryPointer(PREFIX+'originalReference')}}));
 const result=await r.api.compactRecoveryStorage();assert.equal(result.retiredRecoveryEnvelopesThisPass,1);assert.equal(await raw(r.indexedDB,PREFIX+'old'),undefined);for(const label of Object.keys(cases).filter(label=>label!=='old'))assert.ok(await raw(r.indexedDB,PREFIX+label),label);
 assert.equal(JSON.stringify((await r.api.readRecoveryPointer(RECOVERY_PTR,{workspaceId:'w1'})).record),JSON.stringify(current));
});

test('an unpublished newer envelope is not an authority for retiring the committed recovery pair',async()=>{
 let fail=false;const r=setup({onSet(key){if(fail&&key===RECOVERY_PTR)throw new DOMException('Quota','QuotaExceededError');}});await r.api.pending;const first=recoveryEnvelope(1);const key=await publishRecovery(r,first);fail=true;
 await assert.rejects(publishRecovery(r,recoveryEnvelope(2)),{name:'QuotaExceededError'});await r.api.compactRecoveryStorage();assert.ok(await raw(r.indexedDB,key));assert.equal(r.values.get(RECOVERY_PTR),recoveryPointer(key));assert.equal((await r.api.getRecoveryStorageDiagnostics()).pendingPins,1);
});

test('retirement cannot delete a candidate whose exact frame changed after lineage validation',async()=>{
 const r=setup({compression:false});await r.api.pending;const key=PREFIX+'changing';await write(r.indexedDB,key,JSON.stringify(recoveryEnvelope(1)));await write(r.indexedDB,PREFIX+'authority',JSON.stringify(recoveryEnvelope(3)));r.values.set(RECOVERY_PTR,recoveryPointer(PREFIX+'authority'));
 const prototype=require('fake-indexeddb').IDBDatabase.prototype,transaction=prototype.transaction;let replaced=false;
 try{prototype.transaction=function(...args){const tx=transaction.apply(this,args);if(args[1]==='readwrite'&&!replaced){replaced=true;tx.objectStore('archives').put(JSON.stringify({manual:'A newer unrelated unsynced record'}),key);}return tx;};const result=await r.api.compactRecoveryStorage();assert.equal(replaced,true,'the concurrent replacement must actually execute');assert.equal(result.retiredRecoveryEnvelopesThisPass,0);assert.equal((await raw(r.indexedDB,key)).includes('newer unrelated'),true);}finally{prototype.transaction=transaction;}
});

test('rotating recovery retirement resumes after twenty protected nonmatching records and a fresh tab',async()=>{
 const r=setup({compression:false});await r.api.pending;for(let i=0;i<20;i++)await write(r.indexedDB,PREFIX+String(i).padStart(2,'0')+'-unknown',JSON.stringify({manual:'Unique protected work '+i}));
 await write(r.indexedDB,PREFIX+'zz-eligible',JSON.stringify(recoveryEnvelope(1)));await write(r.indexedDB,PREFIX+'authority',JSON.stringify(recoveryEnvelope(3)));r.values.set(RECOVERY_PTR,recoveryPointer(PREFIX+'authority'));
 const first=await r.api.compactRecoveryStorage();assert.equal(first.retiredRecoveryEnvelopesThisPass,0);assert.equal(first.recoveryCandidatesVisited,20);assert.equal(first.cursorPersisted,true);
 const next=setup({indexedDB:r.indexedDB,values:r.values,sharedLocks:r.root.navigator.locks,compression:false});await next.api.pending;const result=await next.api.compactRecoveryStorage();assert.equal(result.retiredRecoveryEnvelopesThisPass,1);assert.equal(await raw(r.indexedDB,PREFIX+'zz-eligible'),undefined);for(let i=0;i<20;i++)assert.ok(await raw(r.indexedDB,PREFIX+String(i).padStart(2,'0')+'-unknown'));
});

test('a foreign workspace recovery pointer cannot authorize retiring any recovery envelope',async()=>{
 const r=setup({compression:false});await r.api.pending;await write(r.indexedDB,PREFIX+'old',JSON.stringify(recoveryEnvelope(1,{workspace:'w2'})));await write(r.indexedDB,PREFIX+'current',JSON.stringify(recoveryEnvelope(3,{workspace:'w2'})));r.values.set(RECOVERY_PTR,recoveryPointer(PREFIX+'current','w2'));
 const result=await r.api.compactRecoveryStorage();assert.equal(result.retiredRecoveryEnvelopesThisPass,0);assert.ok(await raw(r.indexedDB,PREFIX+'old'));
});

test('a corrupt live recovery authority disables recovery retirement without breaking unrelated maintenance',async()=>{
 const r=setup({compression:false});await r.api.pending;await write(r.indexedDB,PREFIX+'old',JSON.stringify(recoveryEnvelope(1)));await write(r.indexedDB,PREFIX+'current',JSON.stringify({unknown:'Corrupt or incomplete recovery authority'}));r.values.set(RECOVERY_PTR,recoveryPointer(PREFIX+'current'));
 const result=await r.api.compactRecoveryStorage();assert.equal(result.retiredRecoveryEnvelopesThisPass,0);assert.ok(await raw(r.indexedDB,PREFIX+'old'));
});

test('packed recovery retirement stays closed until the actual recovery codec is available',async()=>{
 const B=require('../state-budget.js'),r=setup({compression:false});await r.api.pending;const original={local:recoveryBundle('Original evidence '.repeat(10000)),server:{workspace_id:'w1',schema_version:1,version:1,payload:recoveryBundle('Original server evidence '.repeat(10000))}};
 await write(r.indexedDB,PREFIX+'old-packed',JSON.stringify(B.packRecoveryRecord(recoveryEnvelope(1,{original}))));await write(r.indexedDB,PREFIX+'current-packed',JSON.stringify(B.packRecoveryRecord(recoveryEnvelope(3,{original}))));r.values.set(RECOVERY_PTR,recoveryPointer(PREFIX+'current-packed'));
 const before=await r.api.compactRecoveryStorage();assert.equal(before.retiredRecoveryEnvelopesThisPass,0);assert.ok(await raw(r.indexedDB,PREFIX+'old-packed'));
 r.root.LeadIntelStateBudget=B;const after=await r.api.compactRecoveryStorage();assert.equal(after.retiredRecoveryEnvelopesThisPass,1);assert.equal(await raw(r.indexedDB,PREFIX+'old-packed'),undefined);
});

test('more than 64 MB of legacy gzip can be verified and retired without requiring a successful large proof rewrite',async()=>{
 const {indexedDB,account}=quotaDatabase(),r=setup({indexedDB});await r.api.pending;const crypto=require('node:crypto'),parts=Array.from({length:4},()=>crypto.randomBytes(750000).toString('base64')),original={local:recoveryBundle(parts[0]),server:{workspace_id:'w1',schema_version:1,version:1,payload:recoveryBundle(parts[1])}};
 let current;for(let revision=1;revision<=23;revision++){current=recoveryEnvelope(revision,{original});current.local=recoveryBundle(parts[2]);current.local.main.revision=revision;current.server.payload=recoveryBundle(parts[3]);current.server.payload.main.revision=revision;await write(indexedDB,PREFIX+'legacy-recovery-'+String(revision).padStart(2,'0'),legacyReferenceFrame(current));}
 assert.ok(account.used>64*1024*1024);r.values.set(RECOVERY_PTR,recoveryPointer(PREFIX+'legacy-recovery-23'));account.limit=account.used+1000;account.rejectCompressed=1000;
 const result=await r.api.compactRecoveryStorage();assert.ok(result.compressionQuotaFailures>0);assert.ok(result.retiredRecoveryEnvelopesThisPass>0);assert.equal(result.measurementComplete,true);assert.ok(account.used<account.limit-1000000);
 const stored=(await r.api.readRecoveryPointer(RECOVERY_PTR,{workspaceId:'w1'})).record;assert.equal(JSON.stringify(stored.original),JSON.stringify(original));assert.equal(JSON.stringify(stored.local),JSON.stringify(current.local));assert.equal(JSON.stringify(stored.server),JSON.stringify(current.server));
 account.rejectCompressed=0;const next=recoveryEnvelope(24,{original});next.local=recoveryBundle(parts[2]);next.server.payload=recoveryBundle(parts[3]);await publishRecovery(r,next);assert.equal((await r.api.readRecoveryPointer(RECOVERY_PTR,{workspaceId:'w1'})).record.server.version,25);
});

async function referenceFixture(){const r=setup({compression:false});r.root.LeadIntelStateBudget=require('../state-budget.js');await r.api.pending;await write(r.indexedDB,PREFIX+'protected-baseline',JSON.stringify(baseline(1)));await write(r.indexedDB,PREFIX+'current-baseline',JSON.stringify(baseline(2)));r.values.set(PTR,pointer(PREFIX+'current-baseline'));return r;}

test('decoded packed recovery originals preserve embedded object references to older acknowledged baselines',async()=>{
 const r=await referenceFixture(),B=r.root.LeadIntelStateBudget,record=recoveryEnvelope(3);record.original.local.main.pointer=JSON.parse(pointer(PREFIX+'protected-baseline'));record.local.discovery.evidence='Source evidence '.repeat(10000);record.original.local.discovery.evidence=record.local.discovery.evidence;record.server.payload.discovery.evidence=record.local.discovery.evidence;
 const packed=B.packRecoveryRecord(record);assert.equal(packed.format,'leadintel-sync-recovery-refs-v1');await write(r.indexedDB,PREFIX+'packed-recovery-holder',JSON.stringify(packed));
 const result=await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.equal(result.measurementComplete,true);assert.ok(result.referencedSnapshots>=2);assert.equal(result.reclaimedRecordsThisPass,0);assert.ok(await raw(r.indexedDB,PREFIX+'protected-baseline'));
});

test('decoded packed originals also protect older recovery envelopes against owner retirement',async()=>{
 const r=setup({compression:false});r.root.LeadIntelStateBudget=require('../state-budget.js');await r.api.pending;await write(r.indexedDB,PREFIX+'protected-recovery',JSON.stringify(recoveryEnvelope(1)));await write(r.indexedDB,PREFIX+'current-recovery',JSON.stringify(recoveryEnvelope(3)));r.values.set(RECOVERY_PTR,recoveryPointer(PREFIX+'current-recovery'));
 const holder=recoveryEnvelope(4);holder.original.local.main.pointer=JSON.parse(recoveryPointer(PREFIX+'protected-recovery'));holder.original.local.discovery.evidence='Repeated protected evidence '.repeat(10000);await write(r.indexedDB,PREFIX+'packed-original-holder',JSON.stringify(r.root.LeadIntelStateBudget.packRecoveryRecord(holder)));
 const result=await r.api.compactRecoveryStorage();assert.equal(result.measurementComplete,true);assert.equal(result.retiredRecoveryEnvelopesThisPass,0);assert.ok(await raw(r.indexedDB,PREFIX+'protected-recovery'));
});

test('packed LZW workspace snapshots protect pointers hidden in their decoded data strings',async()=>{
 const r=await referenceFixture(),B=r.root.LeadIntelStateBudget,record={schema_version:1,server_synced:false,workspace_id:'w1',data:{pointer:pointer(PREFIX+'protected-baseline'),evidence:'Repeated evidence ā😀 '.repeat(10000)}};
 const packed=B.packWorkspaceSnapshot(record);assert.equal(packed.format,'leadintel-workspace-snapshot-lzw-v1');await write(r.indexedDB,PREFIX+'packed-workspace-holder',JSON.stringify(packed));
 const result=await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.equal(result.measurementComplete,true);assert.equal(result.reclaimedRecordsThisPass,0);assert.ok(await raw(r.indexedDB,PREFIX+'protected-baseline'));
});

test('missing or invalid packed-record decoders keep collection closed instead of trusting opaque tagged arrays',async()=>{
 for(const kind of ['recovery','workspace','unknown']){const r=await referenceFixture(),B=r.root.LeadIntelStateBudget;let packed;
  if(kind==='recovery'){const record=recoveryEnvelope(3);record.original.local.main.pointer=JSON.parse(pointer(PREFIX+'protected-baseline'));record.original.local.discovery.evidence='Repeated evidence '.repeat(10000);packed=B.packRecoveryRecord(record);}
  if(kind==='workspace')packed=B.packWorkspaceSnapshot({schema_version:1,workspace_id:'w1',data:{pointer:pointer(PREFIX+'protected-baseline'),evidence:'Repeated evidence '.repeat(10000)}});
  if(kind==='unknown')packed={format:'leadintel-workspace-snapshot-lzw-v999',data:{opaque:'Unknown future encoding'}};
  await write(r.indexedDB,PREFIX+'packed-holder',JSON.stringify(packed));delete r.root.LeadIntelStateBudget;const before=await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.equal(before.measurementComplete,false);assert.ok(await raw(r.indexedDB,PREFIX+'protected-baseline'));
  r.root.LeadIntelStateBudget=B;const after=await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.equal(after.measurementComplete,kind!=='unknown');assert.ok(await raw(r.indexedDB,PREFIX+'protected-baseline'));
 }
});

function encodedLocalSection(value){const values=new Map([['leadintel_customer_v2_state',JSON.stringify(value)]]);class Storage{getItem(k){return values.get(k)??null;}setItem(k,v){values.set(k,String(v));}}const root={Storage,localStorage:new Storage(),TextEncoder,TextDecoder,Buffer,console,LeadIntelAccountCache:{localCodecVersion:2,prepareLocalStorageCodec(){}}};vm.runInNewContext(fs.readFileSync(require.resolve('../state-budget.js'),'utf8'),root);return values.get('leadintel_customer_v2_state');}

test('account archives retain object references hidden in raw local-storage section compression',async()=>{
 const r=await referenceFixture(),encoded=encodedLocalSection({pointer:JSON.parse(pointer(PREFIX+'protected-baseline')),evidence:'Repeated evidence '.repeat(10000)});assert.ok(encoded.startsWith('leadintel-local-section-lzw-v1:'));
 await write(r.indexedDB,'leadintel_account_cache_v1:compressed-owner',JSON.stringify({schemaVersion:1,workspaceId:'w1',data:{leadintel_customer_v2_state:encoded},sessionData:{}}));const result=await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.equal(result.measurementComplete,true);assert.ok(await raw(r.indexedDB,PREFIX+'protected-baseline'));
});

test('a deeply nested known local codec remains incomplete at the traversal boundary',async()=>{
 const r=await referenceFixture();let nested=encodedLocalSection({pointer:JSON.parse(pointer(PREFIX+'protected-baseline')),evidence:'Repeated evidence '.repeat(10000)});for(let i=0;i<40;i++)nested={nested};await write(r.indexedDB,PREFIX+'deep-local',JSON.stringify({data:nested}));const result=await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.equal(result.measurementComplete,false);assert.ok(await raw(r.indexedDB,PREFIX+'protected-baseline'));
});

function ownedSnapshot(version,{savedAt,data,workspace='w1',extra}={}){return {schema_version:1,server_synced:true,workspace_id:workspace,server_version:version,saved_at:savedAt||new Date(Date.UTC(2026,10,14,13,0,version)).toISOString(),server_payload:{main:{revision:version},discovery:{},outreach:{},delivery:{},meta:{discovery:{}}},data:data||{leadintel_customer_v2_state:JSON.stringify({revision:version,manual:'Retained local note'}),leadintel_customer_v2_research_meta_v1:JSON.stringify({manualReview:'Local evidence richer than cloud'})},...extra};}

test('twenty advancing acknowledged owner publications replace only the exact previous richer-local snapshot',async()=>{
 const r=setup();await r.api.pending;let previous;
 for(let version=1;version<=20;version++){const record=ownedSnapshot(version),key=await publish(r,record);if(previous)assert.equal(await raw(r.indexedDB,previous),undefined);assert.equal((await r.api.getRecoveryStorageDiagnostics()).totalRecords,1);assert.equal(JSON.stringify((await r.api.readRecoveryPointer(PTR,{workspaceId:'w1'})).record),JSON.stringify(record));previous=key;}
});

test('same-version stale async snapshot cannot publish over the newer known owner',async()=>{
 const r=setup();await r.api.pending;const current=ownedSnapshot(5,{savedAt:'2026-11-14T13:00:20.000Z'}),key=await publish(r,current),before=r.values.get(PTR);await assert.rejects(publish(r,ownedSnapshot(5,{savedAt:'2026-11-14T13:00:10.000Z'})),error=>error.code==='archive_pointer_changed');assert.equal(r.values.get(PTR),before);assert.equal((await r.api.getRecoveryStorageDiagnostics()).totalRecords,1);assert.equal(JSON.stringify(await r.api.readRecoverySnapshot(key)),JSON.stringify(current));
});

test('higher acknowledged versions may publish after clock regression but never retire that previous owner',async()=>{
 const r=setup();await r.api.pending;const old=await publish(r,ownedSnapshot(1,{savedAt:'2026-11-14T13:00:20.000Z'}));const next=await publish(r,ownedSnapshot(2,{savedAt:'2026-11-14T13:00:10.000Z'}));assert.ok(await raw(r.indexedDB,old));assert.ok(await raw(r.indexedDB,next));assert.equal((await r.api.readRecoveryPointer(PTR,{workspaceId:'w1'})).record.server_version,2);
});

test('archived references and pending pins keep exact previous owned snapshots available',async()=>{
 for(const hold of ['archive','pin']){const r=setup();await r.api.pending;const previous=await publish(r,ownedSnapshot(1));if(hold==='archive')await write(r.indexedDB,'leadintel_account_cache_v1:held',JSON.stringify({data:{snapshot:pointer(previous)}}));else await write(r.indexedDB,PINS+'held-owner',JSON.stringify({format:'leadintel-archive-pending-v2',key:previous}));const next=await publish(r,ownedSnapshot(2));assert.ok(await raw(r.indexedDB,previous));assert.ok(await raw(r.indexedDB,next));}
});

test('unknown and noncanonical legacy snapshots are not destructively classified as publication predecessors',async()=>{
 for(const kind of ['unknown','date']){const r=setup();await r.api.pending;const previous=ownedSnapshot(1);if(kind==='unknown')previous.unknownManualRecovery='Unique legacy work';else previous.saved_at='2026-11-14';const key=PREFIX+'legacy-owner';await write(r.indexedDB,key,JSON.stringify(previous));r.values.set(PTR,pointer(key));const next=await publish(r,ownedSnapshot(2));assert.ok(await raw(r.indexedDB,key));assert.ok(await raw(r.indexedDB,next));}
});

test('failed owned-snapshot pointer publication keeps its exact prior owner and unpublished newer work pinned',async()=>{
 let fail=false;const r=setup({onSet(key){if(fail&&key===PTR)throw new DOMException('Quota','QuotaExceededError');}});await r.api.pending;const previous=await publish(r,ownedSnapshot(1));fail=true;await assert.rejects(publish(r,ownedSnapshot(2)),{name:'QuotaExceededError'});assert.equal(r.values.get(PTR),pointer(previous));assert.ok(await raw(r.indexedDB,previous));assert.equal((await r.api.getRecoveryStorageDiagnostics()).pendingPins,1);
});

test('cleanup failure retains the previous owner without converting a committed new snapshot into a failed save',async()=>{
 const r=setup();await r.api.pending;const previous=await publish(r,ownedSnapshot(1)),prototype=require('fake-indexeddb').IDBObjectStore.prototype,remove=prototype.delete;let rejected=false;try{prototype.delete=function(key){if(key===previous){rejected=true;throw new DOMException('Controlled cleanup failure','AbortError');}return remove.call(this,key);};const next=await publish(r,ownedSnapshot(2));assert.equal(rejected,true);assert.equal(r.values.get(PTR),pointer(next));assert.ok(await raw(r.indexedDB,previous));assert.ok(await raw(r.indexedDB,next));assert.equal((await r.api.readRecoveryPointer(PTR,{workspaceId:'w1'})).record.server_version,2);assert.equal(r.attributes.get('data-snapshot-retirement'),'deferred');const diagnostic=JSON.parse(r.attributes.get('data-archive-storage-diagnostics'));assert.equal(diagnostic.ownedSnapshotRetirement,'deferred');assert.equal(diagnostic.retiredOwnedSnapshotsThisPublication,0);assert.ok(diagnostic.measurementComplete===false||diagnostic.totalRecords===2);}finally{prototype.delete=remove;}
});

test('post-publication full-frame CAS preserves a predecessor replaced by unique work after its capture',async()=>{
 let published=false;const r=setup({onSet(key){if(key===PTR&&r.values.has(PTR))published=true;}});await r.api.pending;const previous=await publish(r,ownedSnapshot(1)),prototype=require('fake-indexeddb').IDBDatabase.prototype,transaction=prototype.transaction;let injected=false;
 try{prototype.transaction=function(...args){const tx=transaction.apply(this,args);if(args[1]==='readwrite'&&published&&!injected){injected=true;tx.objectStore('archives').put(JSON.stringify({manual:'A newer unrelated recovery value'}),previous);}return tx;};const next=await publish(r,ownedSnapshot(2));assert.equal(injected,true);assert.ok(await raw(r.indexedDB,next));assert.equal(JSON.parse(await raw(r.indexedDB,previous)).manual,'A newer unrelated recovery value');}finally{prototype.transaction=transaction;}
});

test('foreign incoming workspace snapshots cannot overwrite the current owned pointer',async()=>{
 const r=setup();await r.api.pending;const previous=await publish(r,ownedSnapshot(1));await assert.rejects(publish(r,ownedSnapshot(2,{workspace:'w2'})),error=>error.code==='archive_pointer_changed');assert.equal(r.values.get(PTR),pointer(previous));assert.equal((await r.api.getRecoveryStorageDiagnostics()).totalRecords,1);
});

test('malformed, opaque, null and array section strings remain protected unknown predecessor snapshots',async()=>{
 for(const value of ['{invalid retained text','null','[]','leadintel-local-section-lzw-v1:opaque',JSON.stringify({format:'leadintel-discovery-refs-v999',data:'unknown'})]){const r=setup();await r.api.pending;const old=ownedSnapshot(1);old.data.leadintel_customer_v2_state=value;const previous=await publish(r,old);await publish(r,ownedSnapshot(2));assert.ok(await raw(r.indexedDB,previous));assert.equal((await r.api.readRecoverySnapshot(previous)).data.leadintel_customer_v2_state,value);}
});

test('the workspace snapshot owner rejects a recovery-family pointer before commit and preserves its previous owner',async()=>{
 const r=setup();await r.api.pending;const previous=await publish(r,ownedSnapshot(1)),before=r.values.get(PTR);await assert.rejects(r.api.publishRecoverySnapshot(ownedSnapshot(2),{pointerKey:PTR,expectedPointer:before,encodePointer:key=>recoveryPointer(key)}),error=>error.code==='archive_pointer_changed');assert.equal(r.values.get(PTR),before);assert.ok(await raw(r.indexedDB,previous));assert.equal((await r.api.getRecoveryStorageDiagnostics()).pendingPins,1);
});

test('storage diagnostics measure raw localStorage UTF16 quota footprint by bounded public categories without decoding or leaking keys',async()=>{
 const section='leadintel_customer_v2_discovery',recovery='leadintel_customer_v2_sync_recovery_v1',otherApp='leadintel_customer_v2_private_fixture',other='private-non-app-fixture';
 const values=new Map([[section,'leadintel-local-section-lzw-v1:'+JSON.stringify({encoding:'private-malformed-codec',data:'opaque-private-value'})],[recovery,JSON.stringify({manual:'exact private recovery ā😀'})],[PTR,'private snapshot pointer'],[otherApp,'private app contents'],[other,'private external contents']]),r=setup({values});await r.api.pending;
 const before=new Map(values),expected=[...values].reduce((sum,[key,value])=>sum+2*(key.length+value.length),0);
 r.root.LeadIntelStateBudget={restoreLocalStorageValue(){throw Error('Diagnostics must never decode raw sections');}};
 const diagnostic=await r.api.getRecoveryStorageDiagnostics(),local=diagnostic.localStorage;
 assert.equal(local.measurementComplete,true);assert.equal(local.totalRecords,values.size);assert.equal(local.totalUtf16Bytes,expected);
 for(const [category,key]of [['sections',section],['recovery',recovery],['snapshot',PTR],['other',other]]){assert.equal(local[category].records,1);assert.equal(local[category].utf16Bytes,2*(key.length+values.get(key).length));}
 assert.ok(local.otherApp.records>=1);assert.equal(Object.values(local).filter(value=>value&&typeof value==='object').reduce((sum,row)=>sum+row.utf16Bytes,0),expected);
 assert.deepEqual(values,before);assert.doesNotMatch(JSON.stringify(diagnostic),/private|opaque|fixture|exact|leadintel_customer/);
 assert.deepEqual(JSON.parse(r.attributes.get('data-archive-storage-diagnostics')).localStorage,JSON.parse(JSON.stringify(local)));
});

test('copies left behind by a workspace too large for the old reference walk are collected in slices, and only those',async()=>{
 const r=setup();await r.api.pending;Object.assign(r.root,{btoa,atob});vm.runInNewContext(fs.readFileSync(require.resolve('../state-budget.js'),'utf8'),r.root);
 const rows=Array.from({length:90000},(_,id)=>({id,name:'n'+id,ok:true})),large=version=>ownedSnapshot(version,{data:{leadintel_customer_v2_discovery:JSON.stringify({rows})}});
 const frame=async(key,record)=>{await write(r.indexedDB,key,await legacyWalkFrame(record));};
 for(let version=1;version<=6;version++)await frame(PREFIX+'w1:'+version+':left',large(version));
 // Everything below must survive: held as pending, referenced, newer than the owner, another workspace, a browser-only draft.
 await frame(PREFIX+'pinned',large(1));await write(r.indexedDB,PINS+PREFIX+'pinned',JSON.stringify({format:'leadintel-archive-pending-v2',key:PREFIX+'pinned',ownerTicket:1}));
 await frame(PREFIX+'referenced',large(2));r.values.set('leadintel_customer_v2_sync_recovery_v1',JSON.stringify({kept:JSON.parse(pointer(PREFIX+'referenced'))}));
 await frame(PREFIX+'newer',large(9));await frame(PREFIX+'foreign',{...large(1),workspace_id:'w2'});await frame(PREFIX+'draft',{...large(1),server_synced:false});
 await frame(PREFIX+'w1:7:owner',large(7));r.values.set(PTR,pointer(PREFIX+'w1:7:owner'));
 const timers=[];r.root.setTimeout=(fn,ms)=>ms===10000||ms===1000?(timers.push(fn),timers.length):setTimeout(fn,ms);
 const key=await r.api.publishRecoverySnapshot(large(8),{pointerKey:PTR,encodePointer:pointer,expectedPointer:r.values.get(PTR),eligibleBaseline:eligible,deferMaintenance:true});
 for(let slice=0;slice<60&&timers.length;slice++){timers.shift()();await r.api.getRecoveryStorageDiagnostics({eligibleBaseline:eligible});await new Promise(resolve=>setTimeout(resolve,0));}
 assert.equal(timers.length,0);for(let version=1;version<=7;version++)assert.equal(await raw(r.indexedDB,PREFIX+'w1:'+version+(version===7?':owner':':left')),undefined,'superseded copy '+version);
 for(const kept of ['pinned','referenced','newer','foreign','draft'])assert.ok(await raw(r.indexedDB,PREFIX+kept),kept+' stays');
 assert.equal((await r.api.readRecoveryPointer(PTR,{workspaceId:'w1'})).pointer.key,key);
 // A fresh tab uses the saved proofs and does not read the stored copies again.
 const reopened=setup({indexedDB:r.indexedDB,values:r.values,sharedLocks:r.root.navigator.locks});await reopened.api.pending;Object.assign(reopened.root,{btoa,atob});vm.runInNewContext(fs.readFileSync(require.resolve('../state-budget.js'),'utf8'),reopened.root);
 const prototype=require('fake-indexeddb').IDBObjectStore.prototype,get=prototype.get;let reads=0;prototype.get=function(name){if(String(name).startsWith(PREFIX))reads++;return get.call(this,name);};
 try{assert.equal((await reopened.api.getRecoveryStorageDiagnostics({eligibleBaseline:eligible})).measurementComplete,true);assert.equal(reads,0);}finally{prototype.get=get;}
});
// A frame as the previous version stored it when its reference walk ran out: a valid index that says "incomplete".
async function legacyWalkFrame(record){
 const text=JSON.stringify(record),compressed=require('node:zlib').gzipSync(text),frame={format:'leadintel-archive-gzip-v2',decodedBytes:Buffer.byteLength(text),data:Uint8Array.from(compressed).buffer,index:{version:3,consumer:'leadintel-account-archive-v3-decoded-references-v3',codecContract:'1111',referencesComplete:false,references:[],baseline:null}};
 frame.indexHash=require('node:crypto').createHash('sha256').update(String(frame.decodedBytes)+'\0'+JSON.stringify(frame.index)).update(compressed).digest('hex');return frame;
}
test('the quick text check never clears a text that names a snapshot or hides one in a packed form',async()=>{
 const r=setup();await r.api.pending;const target=PREFIX+'w1:1:held';await write(r.indexedDB,target,JSON.stringify(ownedSnapshot(1)));await write(r.indexedDB,PREFIX+'w1:3:owner',JSON.stringify(ownedSnapshot(3)));r.values.set(PTR,pointer(PREFIX+'w1:3:owner'));
 const escaped=JSON.stringify(JSON.parse(pointer(target))).replace(/leadintel_workspace/,'\\u006ceadintel_workspace');
 for(const holder of [JSON.stringify({deep:JSON.stringify({again:JSON.parse(pointer(target))})}),'{"note":'+escaped+'}',JSON.stringify({main:{format:'leadintel-workspace-bundle-refs-v1',encoding:'lzw16-refs-base64-v2',data:'AAAA'}})]){
  r.values.set('leadintel_customer_v2_holder',holder);await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.ok(await raw(r.indexedDB,target),holder.slice(0,60));
 }
 r.values.delete('leadintel_customer_v2_holder');await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.equal(await raw(r.indexedDB,target),undefined);
});
// Four copies of a workspace, about 11 MB each when opened, stored once.
function largeRecovery(extra={}){
 const rows=Array.from({length:21000},(_,id)=>({id,source:'https://example.com/company/'+id,evidence:('Evidence row '+id+' ').repeat(30)})),bundle=note=>({...recoveryBundle(note),discovery:{rows,note}});
 const server=(version,note)=>({workspace_id:'w1',schema_version:1,version,payload:bundle(note)});
 return {...recoveryEnvelope(3,{original:{local:{...bundle('first local'),...extra},server:server(1,'first server')}}),local:bundle('latest local'),server:server(3,'latest server')};
}
test('a safety copy of a large workspace can be opened again after it is packed',()=>{
 const Budget=require('../state-budget.js'),record=largeRecovery(),packed=Budget.packRecoveryRecord(record);
 assert.ok(JSON.stringify(record).length>32*1024*1024);assert.ok(JSON.stringify(packed).length<JSON.stringify(record).length/3);
 assert.equal(JSON.stringify(Budget.restoreRecoveryRecord(packed)),JSON.stringify(record));
});
test('a large safety copy stays, protects what it points at and no longer blocks the clean-up',async()=>{
 const r=setup();r.root.LeadIntelStateBudget=require('../state-budget.js');await r.api.pending;
 const held=PREFIX+'w1:2:held',recovery=PREFIX+'w1:local:recovery';
 for(const version of [1,3,4])await write(r.indexedDB,PREFIX+'w1:'+version+':left',await legacyWalkFrame(ownedSnapshot(version)));
 await write(r.indexedDB,held,await legacyWalkFrame(ownedSnapshot(2)));await write(r.indexedDB,PREFIX+'w1:5:owner',await legacyWalkFrame(ownedSnapshot(5)));r.values.set(PTR,pointer(PREFIX+'w1:5:owner'));
 await write(r.indexedDB,recovery,await legacyWalkFrame(r.root.LeadIntelStateBudget.packRecoveryRecord(largeRecovery({meta:{kept:JSON.parse(pointer(held))}}))));r.values.set(RECOVERY_PTR,recoveryPointer(recovery));
 const before=await raw(r.indexedDB,recovery);
 // What the previous version wrote about it: checked, and not complete.
 await write(r.indexedDB,'leadintel_archive_proofs_v1',JSON.stringify({format:'leadintel-archive-proofs-v1',rows:[[recovery,{walker:2,contract:'1111',complete:false,references:[],baseline:null,baselineChecked:true,indexed:true,size:1}]]}));
 const result=await r.api.compactRecoveryStorage({eligibleBaseline:eligible});assert.equal(result.collectionSkippedReason,'none');
 for(const version of [1,3,4])assert.equal(await raw(r.indexedDB,PREFIX+'w1:'+version+':left'),undefined,'superseded copy '+version);
 assert.ok(await raw(r.indexedDB,held),'the snapshot it points at stays');assert.deepEqual(new Uint8Array((await raw(r.indexedDB,recovery)).data),new Uint8Array(before.data));
});
