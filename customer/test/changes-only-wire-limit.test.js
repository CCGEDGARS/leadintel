const test=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const budget=require('../state-budget.js');
// The 4 MB wire limit belongs to what is actually sent. When the server takes
// changes only, packing a big workspace must not fail the save in advance.
const options={maxSyncBytes:8*1024*1024,allowSectionPacking:true,allowBundlePacking:true,allowCompressionPacking:true};
const big=()=>({main:{},discovery:{candidates:Array.from({length:50},(_,i)=>({id:'c'+i,blob:randomBytes(70000).toString('base64')}))},outreach:{},delivery:{},meta:{}});
test('a workspace above the 4 MB wire limit still packs when changes-only saves are available',()=>{
 const payload=big();
 assert.throws(()=>budget.prepareForSync(payload,options),/4 MB transfer limit/);
 const packed=budget.prepareForSync(payload,{...options,changesOnlyAvailable:true});
 assert.ok(packed.bytes>budget.MAX_RECORD_WIRE_BYTES);
 assert.deepEqual(budget.restoreFromSync(packed.payload).discovery,payload.discovery);
});
test('the browser save path enforces the wire limit on the body it sends',()=>{
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'../workspace-persistence.js'),'utf8');
 assert.match(source,/if\(!patched\?\.body&&fullBytes>wireLimit\)throw overLimit\(\);/);
 assert.match(source,/patchBase=null;if\(fullBytes>wireLimit\)throw overLimit\(\);/);
});
