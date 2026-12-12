import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {storageDb} from './workspace-storage-fixture.mjs';
import {getCustomerState,putCustomerState} from '../src/customer-state.js';
import {currentPayload} from '../src/saved-flow-store.js';
const workspaceId='storage-w1',userId='storage-owner';
const large=()=>({main:{website:'https://seller.example',profile:{companyName:'Seller'}},discovery:{candidates:[{company:'Buyer',domain:'buyer.example',evidence:[{url:'https://buyer.example/about',text:randomBytes(420000).toString('base64')+' Rīga 😀'}]}]},outreach:{selectedBuyer:{email:'buyer@buyer.example'}},meta:{persistence:{explicit_saved:true}}});

test('research above 500 KB saves outside the workspace row and hydrates every field',async()=>{
 const DB=storageDb(),env={DB},payload=large();
 const result=await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload});
 assert.equal(result.conflict,false);
 assert.deepEqual((await getCustomerState(env,workspaceId)).payload,payload);
 assert.deepEqual(await currentPayload(env,workspaceId),payload);
 const row=DB.raw.prepare('SELECT payload_json FROM customer_workspace_state WHERE workspace_id=?').get(workspaceId);
 assert.ok(Buffer.byteLength(row.payload_json)<500*1024);
 assert.ok(DB.raw.prepare('SELECT count(*) n FROM workspace_payload_records WHERE workspace_id=?').get(workspaceId).n>=1);
 assert.equal(JSON.parse(row.payload_json).format,'leadintel-workspace-pieces-v1');
 const other=await getCustomerState(env,'storage-w2');assert.deepEqual(other.payload,{});
});

test('large research quota failure leaves previous workspace and storage counters untouched',async()=>{
 const DB=storageDb(),env={DB};
 await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload:{main:{website:'https://seller.example'}}});
 const before=await getCustomerState(env,workspaceId),used=DB.raw.prepare('SELECT records_bytes FROM workspace_storage_accounts WHERE workspace_id=?').get(workspaceId).records_bytes;
 DB.raw.prepare('UPDATE workspace_storage_accounts SET included_records_limit=? WHERE workspace_id=?').run(used+10000,workspaceId);
 await assert.rejects(putCustomerState(env,{workspaceId,userId,expectedVersion:1,payload:large()}),/WORKSPACE_STORAGE_FULL/);
 assert.deepEqual(await getCustomerState(env,workspaceId),before);
 assert.equal(DB.raw.prepare('SELECT records_bytes FROM workspace_storage_accounts WHERE workspace_id=?').get(workspaceId).records_bytes,used);
});

test('a CAS loser cannot insert orphan research or replace the winner',async()=>{
 const DB=storageDb(),env={DB},payload=large();
 await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload:{main:{website:'https://seller.example'}}});
 const batch=DB.batch.bind(DB);let raced=false;
 DB.batch=async statements=>{if(!raced){raced=true;DB.raw.prepare('UPDATE customer_workspace_state SET version=2,payload_json=? WHERE workspace_id=?').run(JSON.stringify({main:{winner:true}}),workspaceId);}return batch(statements);};
 const result=await putCustomerState(env,{workspaceId,userId,expectedVersion:1,payload});
 assert.equal(result.conflict,true);assert.equal(result.current.payload.main.winner,true);
 assert.equal(DB.raw.prepare('SELECT count(*) n FROM workspace_payload_records').get().n,0);
});

test('saved-flow projection and inactive snapshots survive record cleanup',async()=>{
 const {decode}=await import('../src/saved-flow-store.js');
 const DB=storageDb(),env={DB},payload=large();payload.main.myFlow={id:'flow-one'};
 DB.raw.prepare("INSERT INTO saved_flows(id,workspace_id,name) VALUES('flow-one',?,'First')").run(workspaceId);
 await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload,allowFlowSwitch:true});
 const flow=DB.raw.prepare("SELECT * FROM saved_flows WHERE id='flow-one'").get();
 assert.deepEqual(await decode(flow,env),payload);
 // An inactive flow must keep its own research even after the active workspace changes.
 const second={main:{website:'https://seller.example'},discovery:{notes:'A different workspace view'}};
 await putCustomerState(env,{workspaceId,userId,expectedVersion:1,payload:second,allowFlowSwitch:true});
 assert.deepEqual(await decode(flow,env),payload);assert.deepEqual((await getCustomerState(env,workspaceId)).payload,second);
});

test('new research snapshots replace unreferenced chunks and release their metered bytes',async()=>{
 const DB=storageDb(),env={DB},first=large(),second=large();
 await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload:first});
 const firstRefs=JSON.parse(DB.raw.prepare('SELECT payload_json FROM customer_workspace_state WHERE workspace_id=?').get(workspaceId).payload_json).refs;
 const secondRefs=new Set((await putCustomerState(env,{workspaceId,userId,expectedVersion:1,payload:second}),JSON.parse(DB.raw.prepare('SELECT payload_json FROM customer_workspace_state WHERE workspace_id=?').get(workspaceId).payload_json).refs));
 for(const ref of firstRefs.filter(ref=>!secondRefs.has(ref)))assert.equal(DB.raw.prepare('SELECT count(*) n FROM workspace_payload_records WHERE snapshot_id=?').get(ref).n,0,'replaced piece is released');
 const chunks=DB.raw.prepare('SELECT sum(length(CAST(content AS BLOB))) n FROM workspace_payload_records').get().n;
 const used=DB.raw.prepare('SELECT records_bytes FROM workspace_storage_accounts WHERE workspace_id=?').get(workspaceId).records_bytes;
 assert.ok(used>=chunks&&used<chunks+1024);assert.deepEqual((await getCustomerState(env,workspaceId)).payload,second);
});

test('missing, foreign and altered payload chunks fail closed rather than hydrating empty data',async()=>{
 const {readStoredPayload}=await import('../src/workspace-record-store.js');
 const DB=storageDb(),env={DB};await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload:large()});
 const encoded=DB.raw.prepare('SELECT payload_json FROM customer_workspace_state WHERE workspace_id=?').get(workspaceId).payload_json;
 await assert.rejects(readStoredPayload(env,'storage-w2',encoded),/incomplete/);
 await assert.rejects(putCustomerState(env,{workspaceId:'storage-w2',userId,expectedVersion:0,payload:JSON.parse(encoded)}),/references cannot/);
 DB.raw.prepare('DELETE FROM workspace_payload_records WHERE workspace_id=? AND part_index=0').run(workspaceId);
 await assert.rejects(getCustomerState(env,workspaceId),/incomplete/);
});

test('replacing a snapshot near quota uses final retained bytes, not old plus new evidence',async()=>{
 const DB=storageDb(),env={DB},first=large(),second=large();
 await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload:first});
 const used=DB.raw.prepare('SELECT records_bytes FROM workspace_storage_accounts WHERE workspace_id=?').get(workspaceId).records_bytes;
 DB.raw.prepare('UPDATE workspace_storage_accounts SET included_records_limit=? WHERE workspace_id=?').run(used+5000,workspaceId);
 assert.equal((await putCustomerState(env,{workspaceId,userId,expectedVersion:1,payload:second})).conflict,false);
 assert.deepEqual((await getCustomerState(env,workspaceId)).payload,second);
});

test('the authenticated HTTP workspace route saves research above the old request-body ceiling',async()=>{
 const {handleSaasRoute}=await import('../src/saas-routes.js'),{sha256}=await import('../src/security.js');
 const DB=storageDb(),env={DB},payload=large();payload.discovery.notes=randomBytes(650000).toString('base64');
 DB.raw.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,datetime('now','+1 day'))").run(await sha256('workspace-record-test-session'),userId);
 const body=JSON.stringify({version:0,schema_version:1,payload});
 const response=await handleSaasRoute(new Request('https://api.test/api/customer/state?workspace_id='+workspaceId,{method:'PUT',headers:{Cookie:'leadintel_session=workspace-record-test-session','Content-Type':'application/json','Content-Length':String(Buffer.byteLength(body))},body}),env,{});
 assert.equal(response.status,200,await response.clone().text());
 assert.deepEqual((await getCustomerState(env,workspaceId)).payload,payload);
});

test('a concurrent replacement and cleanup cannot tear manifest reads from their research chunks',async()=>{
 const DB=storageDb(),env={DB},first=large(),second=large();
 await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload:first});
 const prepare=DB.prepare.bind(DB);let raced=false;
 DB.prepare=sql=>{const statement=prepare(sql);if(sql.startsWith('SELECT workspace_id,schema_version,version,payload_json,updated_at FROM customer_workspace_state')){const read=statement.first;statement.first=async()=>{const old=await read();if(!raced){raced=true;await putCustomerState(env,{workspaceId,userId,expectedVersion:1,payload:second});}return old;};}return statement;};
 const result=await getCustomerState(env,workspaceId);
 assert.equal(result.version,2);assert.deepEqual(result.payload,second);
});

test('shrinking separate research near quota does not require an extra inline copy',async()=>{
 const DB=storageDb(),env={DB};await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload:large()});
 const used=DB.raw.prepare('SELECT records_bytes FROM workspace_storage_accounts WHERE workspace_id=?').get(workspaceId).records_bytes;
 DB.raw.prepare('UPDATE workspace_storage_accounts SET included_records_limit=? WHERE workspace_id=?').run(used+1000,workspaceId);
 const payload={main:{website:'https://seller.example'},discovery:{notes:'Kept research '.repeat(10000)}};
 assert.equal((await putCustomerState(env,{workspaceId,userId,expectedVersion:1,payload})).conflict,false);
 assert.deepEqual((await getCustomerState(env,workspaceId)).payload,payload);
 assert.ok(DB.raw.prepare('SELECT records_bytes FROM workspace_storage_accounts WHERE workspace_id=?').get(workspaceId).records_bytes<used);
});

test('piece saves write only the companies that changed and keep the rest',async()=>{
 const DB=storageDb(),env={DB};
 const company=i=>({company:'Buyer '+i,domain:'buyer'+i+'.example',evidence:[{url:'https://buyer'+i+'.example/',text:randomBytes(3000).toString('base64')}]});
 const payload={main:{website:'https://seller.example',market:{notes:randomBytes(6000).toString('base64')}},discovery:{status:'complete',candidates:Array.from({length:120},(_,i)=>company(i))},meta:{discovery:{targetCount:5}}};
 const timing={};await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload,timing});
 assert.equal(timing.pieces.newPieces,timing.pieces.pieces,'first save writes every piece');
 assert.ok(timing.pieces.pieces>=121,'each company is its own piece');
 const edited=JSON.parse(JSON.stringify(payload));edited.discovery.candidates[7].company='Buyer 7 A/S';
 const second={};await putCustomerState(env,{workspaceId,userId,expectedVersion:1,payload:edited,timing:second});
 assert.equal(second.pieces.newPieces,1,'one edited company writes one piece');
 assert.ok(second.pieces.newBytes<16*1024,'one company edit writes kilobytes ('+second.pieces.newBytes+')');
 assert.deepEqual((await getCustomerState(env,workspaceId)).payload,edited);
 assert.deepEqual(await currentPayload(env,workspaceId),edited);
 const used=DB.raw.prepare('SELECT records_bytes FROM workspace_storage_accounts WHERE workspace_id=?').get(workspaceId).records_bytes;
 const stored=DB.raw.prepare('SELECT sum(length(CAST(content AS BLOB))) n FROM workspace_payload_records WHERE workspace_id=?').get(workspaceId).n;
 assert.ok(used>=stored&&used<stored+64*1024,'meter matches retained pieces');
});

test('the first piece save keeps the previous records copy as a verified backup',async()=>{
 const DB=storageDb(),env={DB,WORKSPACE_PIECES:'off'},payload=large();
 await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload});
 const old=DB.raw.prepare('SELECT payload_json FROM customer_workspace_state WHERE workspace_id=?').get(workspaceId).payload_json;
 assert.equal(JSON.parse(old).format,'leadintel-workspace-records-v1');
 const edited=JSON.parse(JSON.stringify(payload));edited.main.website='https://seller-two.example';
 env.WORKSPACE_PIECES='on';await putCustomerState(env,{workspaceId,userId,expectedVersion:1,payload:edited});
 const now=DB.raw.prepare('SELECT version,payload_json FROM customer_workspace_state WHERE workspace_id=?').get(workspaceId);
 assert.equal(JSON.parse(now.payload_json).format,'leadintel-workspace-pieces-v1');assert.equal(now.version,2,'verified conversion keeps the saved version');
 const backup=DB.raw.prepare('SELECT payload_json FROM workspace_record_backups WHERE workspace_id=?').get(workspaceId);
 assert.equal(backup.payload_json,old,'previous stored copy kept');
 const {readStoredPayload}=await import('../src/workspace-record-store.js');
 assert.deepEqual(await readStoredPayload(env,workspaceId,backup.payload_json),payload,'backup chunks stay readable');
 assert.deepEqual((await getCustomerState(env,workspaceId)).payload,edited);
 await putCustomerState(env,{workspaceId,userId,expectedVersion:2,payload:edited});
 assert.equal(DB.raw.prepare('SELECT count(*) n FROM workspace_record_backups WHERE workspace_id=?').get(workspaceId).n,1,'only the conversion is backed up');
});

test('a tampered or missing piece fails closed',async()=>{
 const DB=storageDb(),env={DB};await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload:large()});
 const ref=JSON.parse(DB.raw.prepare('SELECT payload_json FROM customer_workspace_state WHERE workspace_id=?').get(workspaceId).payload_json).refs[0];
 DB.raw.exec('DROP TRIGGER IF EXISTS workspace_payload_records_immutable');
 DB.raw.prepare("UPDATE workspace_payload_records SET content='g:'||substr(content,3,10) WHERE snapshot_id=?").run(ref);
 await assert.rejects(getCustomerState(env,workspaceId));
 DB.raw.prepare('DELETE FROM workspace_payload_records WHERE snapshot_id=?').run(ref);
 await assert.rejects(getCustomerState(env,workspaceId),/incomplete/);
});

test('a saved-flow row fetched before a save still decodes after cleanup replaced its pieces (Codex P2)',async()=>{
 const {decode}=await import('../src/saved-flow-store.js');
 const DB=storageDb(),env={DB},payload=large();payload.main.myFlow={id:'flow-one'};
 DB.raw.prepare("INSERT INTO saved_flows(id,workspace_id,name) VALUES('flow-one',?,'First')").run(workspaceId);
 await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload,allowFlowSwitch:true});
 const stale=DB.raw.prepare("SELECT * FROM saved_flows WHERE id='flow-one'").get();
 assert.equal(JSON.parse(stale.payload_json).format,'leadintel-workspace-pieces-v1');
 const edited=JSON.parse(JSON.stringify(payload));edited.discovery.candidates[0].evidence[0].text='changed research';
 await putCustomerState(env,{workspaceId,userId,expectedVersion:1,payload:edited});
 assert.deepEqual(await decode(stale,env),edited,'reads the flow owner and its pieces in one snapshot');
});

test('a piece read returns the owner manifest once, not once per piece (Codex P1)',async()=>{
 const DB=storageDb(),env={DB};
 const payload={main:{website:'https://seller.example'},discovery:{candidates:Array.from({length:160},(_,i)=>({company:'Buyer '+i,domain:'b'+i+'.example',evidence:[{text:randomBytes(2500).toString('base64')}]}))}};
 await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload});
 const prepare=DB.prepare.bind(DB);let rows=null;
 DB.prepare=sql=>{const statement=prepare(sql);if(!/UNION ALL/.test(sql))return statement;const all=statement.all.bind(statement);statement.all=async()=>{const result=await all();rows=result.results;return result;};return statement;};
 assert.deepEqual((await getCustomerState(env,workspaceId)).payload,payload);
 assert.ok(rows.length>160,'one row per piece');
 assert.equal(rows.filter(row=>row.payload_json!==null).length,1,'manifest returned once');
});

test('a conversion that fails its read-back is rolled back and the save is kept in the old format (Codex P2)',async()=>{
 const DB=storageDb(),env={DB,WORKSPACE_PIECES:'off'},payload=large();
 await putCustomerState(env,{workspaceId,userId,expectedVersion:0,payload});
 const edited=JSON.parse(JSON.stringify(payload));edited.main.website='https://seller-two.example';
 env.WORKSPACE_PIECES='on';
 // Lose one new piece between the write and the verification read.
 const batch=DB.batch.bind(DB);DB.batch=async statements=>{const result=await batch(statements);const row=DB.raw.prepare('SELECT payload_json FROM customer_workspace_state WHERE workspace_id=?').get(workspaceId);const manifest=JSON.parse(row.payload_json);if(manifest.format==='leadintel-workspace-pieces-v1'){DB.raw.exec('DROP TRIGGER IF EXISTS workspace_payload_records_immutable');DB.raw.prepare('DELETE FROM workspace_payload_records WHERE snapshot_id=?').run(manifest.refs[0]);}DB.batch=batch;return result;};
 const result=await putCustomerState(env,{workspaceId,userId,expectedVersion:1,payload:edited});
 assert.equal(result.conflict,false);
 const stored=await getCustomerState(env,workspaceId);
 assert.equal(result.state.version,stored.version,'the reported version is the stored one');
 assert.deepEqual(stored.payload,edited,'the edit is not lost');
 assert.equal(JSON.parse(DB.raw.prepare('SELECT payload_json FROM customer_workspace_state WHERE workspace_id=?').get(workspaceId).payload_json).format,'leadintel-workspace-records-v1');
 assert.equal(DB.raw.prepare("SELECT count(*) n FROM platform_errors WHERE category='piece_conversion_failed'").get().n,1);
});
