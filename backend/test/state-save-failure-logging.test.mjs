import test from 'node:test';
import assert from 'node:assert/strict';
import {storageDb} from './workspace-storage-fixture.mjs';
import {sha256} from '../src/security.js';
import {handleSaasRoute} from '../src/saas-routes.js';

// 12 Dec: a D1 error made every workspace save return 400 for two hours and
// nothing reached platform_errors. A failed save must be visible to the owner
// dashboard, and a database error must not look like a bad request.
const request=(path,body)=>new Request('https://api.example.test'+path,{method:'PUT',headers:{Cookie:'leadintel_session=save-owner','Content-Type':'application/json'},body:JSON.stringify(body)});
test('a failed workspace save is logged to platform_errors with its status',async()=>{
 const DB=storageDb();
 DB.raw.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,datetime('now','+1 day'))").run(await sha256('save-owner'),'storage-owner');
 const env={DB};const path='/api/customer/state?workspace_id=storage-w1';
 const rows=()=>DB.raw.prepare("SELECT category,error_code,http_status,message FROM platform_errors WHERE workspace_id='storage-w1' AND category='save_failed' ORDER BY created_at").all();
 const bad=await handleSaasRoute(request(path,{version:0,payload:{format:'leadintel-workspace-records-v1'}}),env,{});
 assert.equal(bad.status,400);
 assert.deepEqual(rows().map(r=>[r.error_code,r.http_status]),[['save_rejected',400]]);
 const prepare=DB.prepare.bind(DB);DB.prepare=sql=>{const statement=prepare(sql);if(/customer_workspace_state\(|UPDATE customer_workspace_state/.test(sql))statement.run=async()=>{throw Error('D1_ERROR: too many terms in compound SELECT: SQLITE_ERROR');};return statement;};const batch=DB.batch.bind(DB);DB.batch=async statements=>{for(const s of statements)if(s.run.toString().includes('too many terms'))return s.run();return batch(statements);};
 const broken=await handleSaasRoute(request(path,{version:0,payload:{main:{profile:{companyName:'Seller'}}}}),env,{});
 assert.equal(broken.status,500);
 const logged=rows();assert.equal(logged.length,2);assert.equal(logged[1].error_code,'save_database_error');assert.equal(logged[1].http_status,500);assert.match(logged[1].message,/compound SELECT/);
});
