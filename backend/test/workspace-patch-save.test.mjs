import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {storageDb} from './workspace-storage-fixture.mjs';
import {getCustomerState,putCustomerState} from '../src/customer-state.js';
const require=createRequire(import.meta.url);
const P=require('../../customer/workspace-patch.js');
const workspaceId='storage-w1',userId='storage-owner';
// A realistic big workspace: ~1,000 researched companies, ~5 MB uncompressed.
const company=i=>({id:'c'+i,company:'Company '+i,domain:`co${i}.example`,score:40+i%60,evidence:Array.from({length:6},(_,k)=>({url:`https://co${i}.example/p${k}`,quote:`Quote ${i}-${k} `.repeat(60)}))});
const workspace=()=>({main:{website:'https://seller.example',profile:{companyName:'Seller'},market:{notes:'n'.repeat(200000)}},discovery:{candidates:Array.from({length:1000},(_,i)=>company(i))},outreach:{},delivery:{},meta:{persistence:{explicit_saved:true}}});
const clone=value=>JSON.parse(JSON.stringify(value));

// CI budget (Edgars, 11 Dec): one edit must never upload more than 100 KB.
const EDIT_BUDGET=100*1024;

test('one company edit uploads only the change and stores the exact workspace',async()=>{
 const DB=storageDb(),env={DB},base=workspace();
 assert.equal((await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload:base})).conflict,false);
 const current=await getCustomerState(env,workspaceId);
 assert.equal(current.patch_codec,'workspace-patch-v1');
 const next=clone(base);next.discovery.candidates[412].score=97;next.discovery.candidates[412].evidence.push({url:'https://co412.example/new',quote:'New fact'});
 const patch=await P.createPatch(current.payload,next),body=JSON.stringify({schema_version:1,version:current.version,payload:patch});
 assert.ok(body.length<EDIT_BUDGET,`one edit uploaded ${body.length} bytes`);
 assert.ok(JSON.stringify(base).length>4*1024*1024);
 const timing={};const saved=await putCustomerState(env,{workspaceId,userId,expectedVersion:current.version,payload:JSON.parse(body).payload,timing});
 assert.equal(saved.conflict,false);assert.equal(timing.patch,true);
 const after=await getCustomerState(env,workspaceId);
 assert.equal(after.version,current.version+1);assert.deepEqual(after.payload,next);
});

test('adding, removing and reordering companies rebuilds exactly',async()=>{
 const DB=storageDb(),env={DB},base=workspace();
 await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload:base});
 const current=await getCustomerState(env,workspaceId),next=clone(base);
 next.discovery.candidates.splice(3,0,company(5000));next.discovery.candidates.splice(600,2);next.discovery.candidates.reverse();delete next.main.market;next.outreach.selected='co7.example';
 const patch=await P.createPatch(current.payload,next);
 assert.ok(JSON.stringify(patch).length<EDIT_BUDGET);
 await putCustomerState(env,{workspaceId,userId,expectedVersion:current.version,payload:clone(patch)});
 assert.deepEqual((await getCustomerState(env,workspaceId)).payload,next);
});

test('a patch that does not rebuild the hashed workspace is refused and nothing changes',async()=>{
 const DB=storageDb(),env={DB},base=workspace();
 await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload:base});
 const current=await getCustomerState(env,workspaceId),next=clone(base);next.discovery.candidates[1].score=1;
 // Browser built the patch on a copy that differs from the stored one in a
 // place it did not edit: the rebuilt copy would silently lose that value.
 const stale=clone(base);stale.discovery.candidates[2].score=2;next.discovery.candidates[2].score=2;
 const patch=await P.createPatch(stale,next);
 await assert.rejects(putCustomerState(env,{workspaceId,userId,expectedVersion:current.version,payload:patch}),error=>error.code==='patch_rejected');
 const tampered={...(await P.createPatch(current.payload,next)),target:'0'.repeat(64)};
 await assert.rejects(putCustomerState(env,{workspaceId,userId,expectedVersion:current.version,payload:tampered}),error=>error.code==='patch_rejected');
 await assert.rejects(putCustomerState(env,{workspaceId,userId,expectedVersion:current.version,payload:{format:P.FORMAT,target:'x',op:{o:{}}}}),error=>error.code==='patch_rejected');
 assert.deepEqual(await getCustomerState(env,workspaceId),current);
});

test('a patch on an old version is a normal conflict, and the switch turns patches off',async()=>{
 const DB=storageDb(),env={DB},base=workspace();
 await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload:base});
 const current=await getCustomerState(env,workspaceId),next=clone(base);next.main.website='https://other.example';
 const patch=await P.createPatch(current.payload,next);
 const stale=await putCustomerState(env,{workspaceId,userId,expectedVersion:current.version-1,payload:patch});
 assert.equal(stale.conflict,true);
 const off={DB,WORKSPACE_PATCH:'off'};
 assert.equal((await getCustomerState(off,workspaceId)).patch_codec,'');
 await assert.rejects(putCustomerState(off,{workspaceId,userId,expectedVersion:current.version,payload:patch}),error=>error.code==='patch_rejected');
});

test('patch hash ignores key order and diff of identical workspaces is empty',async()=>{
 const a=workspace(),b=JSON.parse(JSON.stringify(a,(key,value)=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).reverse()):value));
 assert.equal(await P.hash(a),await P.hash(b));
 const patch=await P.createPatch(a,b);assert.deepEqual(patch.op,{o:{}});
 assert.deepEqual(P.applyPatch(b,patch),P.normalize(b));
});

test('a rebuilt workspace above the changes-only size cap falls back to the full save (Codex P2)',async()=>{
 const DB=storageDb(),env={DB},base={main:{website:'https://seller.example'},discovery:{},meta:{}};
 await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload:base});
 const current=await getCustomerState(env,workspaceId),next=clone(base);next.main.notes='x'.repeat(25*1024*1024);
 const patch=await P.createPatch(current.payload,next);
 await assert.rejects(putCustomerState(env,{workspaceId,userId,expectedVersion:current.version,payload:patch}),error=>error.code==='patch_rejected','the browser then sends the compressed full copy');
 assert.equal((await getCustomerState(env,workspaceId)).version,current.version);
});
