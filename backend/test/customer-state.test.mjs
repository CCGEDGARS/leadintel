import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_CUSTOMER_STATE_BYTES,normalizeCustomerPayload,customerStateSize,emptyCustomerState,validateCustomerStateWrite} from '../src/customer-state.js';
import budget from '../../customer/state-budget.js';
import capacityFixture from '../../customer/test/helpers/workspace-capacity.js';

test('shared bundle persists through CAS and restores protected originals and recipients',async()=>{
 const {getCustomerState,putCustomerState}=await import('../src/customer-state.js');const original=capacityFixture(),wire=budget.prepareForSync(original,{allowBundlePacking:true,allowCompressionPacking:true}).payload;let stored=null;
 const env={ADMIN_EMAIL:'platform@example.test',DB:{prepare(sql){return {bind(...args){return {async first(){if(sql==='SELECT email FROM users WHERE id=?')return {email:args[0]==='owner'?'platform@example.test':'member@example.test'};return stored;},async run(){stored={workspace_id:'w1',schema_version:1,version:1,payload_json:args[3]};return {meta:{changes:1}};}};}};}}};
 const saved=await putCustomerState(env,{workspaceId:'w1',userId:'owner',role:'owner',expectedVersion:0,payload:wire});assert.equal(saved.conflict,false);assert.ok(budget.bytes(JSON.parse(stored.payload_json))<=MAX_CUSTOMER_STATE_BYTES);
 const read=await getCustomerState(env,'w1');assert.deepEqual(read.payload,original);assert.equal(read.bundle_codec,'workspace-bundle-v1');
 const changed=structuredClone(original);changed.outreach.messageStudio.originalScripts['email:professional:sv'].body='Unauthorized change';
 await assert.rejects(putCustomerState(env,{workspaceId:'w1',userId:'member',role:'member',expectedVersion:1,payload:budget.prepareForSync(changed,{allowBundlePacking:true,allowCompressionPacking:true}).payload}),/owner|original/i);
 assert.deepEqual((await getCustomerState(env,'w1')).payload,original);
});

test('normalizeCustomerPayload keeps only approved namespaces',()=>{
  assert.deepEqual(normalizeCustomerPayload({main:{a:1},discovery:{b:2},outreach:{},delivery:{},meta:{x:1},secret:{token:'no'}}),{main:{a:1},discovery:{b:2},outreach:{},delivery:{},meta:{x:1}});
  assert.throws(()=>normalizeCustomerPayload([]),/must be an object/);
});

test('empty state is version zero and writable at expected version zero',()=>{
  const current=emptyCustomerState('ws-1');
  const result=validateCustomerStateWrite(current,{expectedVersion:0,schemaVersion:1,payload:{main:{ok:true}}});
  assert.equal(result.conflict,false);assert.equal(result.next.version,1);assert.deepEqual(result.next.payload.main,{ok:true});
});

test('version mismatch returns conflict without inventing a merge',()=>{
  const current={workspace_id:'ws',version:4,schema_version:1,payload:{main:{server:true}}};
  const result=validateCustomerStateWrite(current,{expectedVersion:3,schemaVersion:1,payload:{main:{client:true}}});
  assert.equal(result.conflict,true);assert.equal(result.current,current);
});

test('customer state enforces the 500 KB cap',()=>{
  assert.equal(MAX_CUSTOMER_STATE_BYTES,500*1024);
  const payload={main:{text:'x'.repeat(MAX_CUSTOMER_STATE_BYTES+100)}};
  assert.ok(customerStateSize(payload)>MAX_CUSTOMER_STATE_BYTES);
  assert.throws(()=>validateCustomerStateWrite(emptyCustomerState('ws'),{expectedVersion:0,schemaVersion:1,payload}),/500 KB/);
});
test('record-backed state accepts bounded large Discovery losslessly while keeping the wire ceiling',()=>{
 const text='Verified manufacturing operations and installation evidence. '.repeat(30000);
 const payload={main:{website:'https://seller.example'},discovery:{rawResults:Array.from({length:6},(_,i)=>({url:`https://source${i}.example/operations`,text,sourceRead:true}))},outreach:{draft:'Preserve this exact draft'},delivery:{},meta:{}};
 assert.ok(customerStateSize(payload)>8*1024*1024);
 const wire=budget.prepareForSync(payload,{allowCompressionPacking:true,allowBundlePacking:true,maxSyncBytes:8*1024*1024}).payload;
 const saved=validateCustomerStateWrite(emptyCustomerState('w1'),{expectedVersion:0,payload:wire,maxBytes:8*1024*1024});
 assert.equal(saved.conflict,false);assert.ok(customerStateSize(saved.next.payload)<=500*1024);assert.equal(JSON.stringify(budget.restoreFromSync(saved.next.payload))===JSON.stringify(payload),true);
});
test('a save acknowledges its own committed revision even if another session writes before the response',async()=>{
 const {putCustomerState}=await import('../src/customer-state.js');let reads=0;
 const env={DB:{prepare(sql){return {bind(...args){return {async first(){reads++;return reads===1?{workspace_id:'w1',schema_version:1,version:3,payload_json:'{"main":{"offer":"Base"}}'}:{workspace_id:'w1',schema_version:1,version:5,payload_json:'{"main":{"offer":"Later other session"}}'};},async run(){assert.match(sql,/WHERE workspace_id=\? AND version=\?/);assert.equal(args.at(-1),3);return {meta:{changes:1}};}};}};}}};
 const result=await putCustomerState(env,{workspaceId:'w1',userId:'u1',expectedVersion:3,schemaVersion:1,payload:{main:{offer:'My committed edit'}}});
 assert.equal(result.conflict,false);assert.equal(result.state.version,4);assert.equal(result.state.payload.main.offer,'My committed edit');
});

test('server reads packed research as business records and applies original-script authorization to packed drafts',async()=>{
 const {default:budget}=await import('../../customer/state-budget.js');const {getCustomerState,putCustomerState}=await import('../src/customer-state.js');
 const report={summary:'Evidence-backed commercial context '.repeat(1800)};
 const original={main:{market:{researchReports:Array.from({length:15},(_,i)=>({...report,id:'report-'+i}))}},outreach:{messageStudio:{originalScripts:{professional:{body:'Protected original'}}}}};
 const wire=budget.prepareForSync(original).payload;
 assert.ok(budget.bytes(wire)<=MAX_CUSTOMER_STATE_BYTES);
 let writes=0;const env={DB:{prepare(sql){return {bind(){return {async first(){return {workspace_id:'w1',version:3,schema_version:1,payload_json:JSON.stringify(wire)};},async run(){writes++;return {meta:{changes:1}};}};}};}}};
 const read=await getCustomerState(env,'w1');assert.deepEqual(read.payload,original);
 const changed=structuredClone(original);changed.outreach.messageStudio.originalScripts.professional.body='Changed';
 await assert.rejects(putCustomerState(env,{workspaceId:'w1',userId:'member',role:'member',expectedVersion:3,payload:budget.prepareForSync(changed).payload}),/owner|original/i);assert.equal(writes,0);
});

test('save timing reports phases and section sizes without workspace content',async()=>{
 const {putCustomerState,saveTimingSummary,serverTimingHeader}=await import('../src/customer-state.js');
 const original=capacityFixture(),wire=budget.prepareForSync(original,{allowBundlePacking:true,allowCompressionPacking:true}).payload;let stored=null;
 const env={ADMIN_EMAIL:'platform@example.test',DB:{prepare(sql){return {bind(...args){return {async first(){if(sql==='SELECT email FROM users WHERE id=?')return {email:'platform@example.test'};return stored;},async run(){stored={workspace_id:'w1',schema_version:1,version:1,payload_json:args[3],updated_at:null};return {meta:{changes:1}};},async all(){return {results:[]};}};}};},async batch(writes){return Promise.all(writes.map(w=>w.run()));}}};
 const timing={};const saved=await putCustomerState(env,{workspaceId:'w1',userId:'owner',role:'owner',expectedVersion:0,payload:wire,timing});
 assert.equal(saved.conflict,false);
 for(const phase of ['read_current','decode','materials','scripts','encode','write'])assert.equal(typeof timing.phases[phase],'number',phase);
 assert.ok(timing.totalMs>=0);assert.ok(timing.wireBytes>0);assert.ok(timing.restoredBytes>=timing.wireBytes/10);assert.ok(timing.sections.main>0);
 const summary=saveTimingSummary(timing);assert.match(summary,/^save \d+ms, wire \d+KB, raw \d+KB/);assert.ok(!summary.includes('Unauthorized'));
 assert.match(serverTimingHeader(timing),/read_current;dur=\d+.*total;dur=\d+/);
});

test('slow or near-limit saves are logged to the owner error log, size warning once a day',async()=>{
 const {recordSaveTiming}=await import('../src/saas-routes.js');
 const inserts=[];let seen=null;
 const env={DB:{prepare(sql){return {bind(...args){return {sql,args,async first(){return /category='save_size'/.test(sql)?seen:null;},async run(){return {meta:{changes:1}};}};}};},async batch(writes){for(const w of writes)if(/INSERT INTO platform_errors/.test(w.sql))inserts.push(w.args);return [];}}};
 await recordSaveTiming(env,{workspaceId:'w1',route:'/api/customer/state',timing:{totalMs:1200,wireBytes:1000,phases:{}}});
 assert.equal(inserts.length,0);
 await recordSaveTiming(env,{workspaceId:'w1',route:'/api/customer/state',timing:{totalMs:21000,wireBytes:3.4*1024*1024,restoredBytes:9e6,parts:27,phases:{read_current:4000,write:9000},sections:{main:9e6}}});
 assert.deepEqual(inserts.map(row=>row[3]),['slow_save','save_size']);assert.match(inserts[0][5],/save 21000ms, wire 3482KB/);
 seen={seen:1};await recordSaveTiming(env,{workspaceId:'w1',route:'/api/customer/state',timing:{totalMs:100,wireBytes:3.4*1024*1024,phases:{}}});
 assert.equal(inserts.length,2);
});
