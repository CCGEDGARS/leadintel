import test from 'node:test';
import assert from 'node:assert/strict';
import {handleClientErrorReport,CLIENT_ERRORS_PER_HOUR} from '../src/client-errors.js';
import {ownerErrorsSnapshot} from '../src/owner-errors.js';
import {storageDb} from './workspace-storage-fixture.mjs';

const member=async()=>({user:{id:'storage-owner'},member:{role:'owner'}});
const report=(env,body,{method='POST',requireMember=member,workspace='storage-w1'}={})=>handleClientErrorReport(new Request('https://app.test/api/client-errors?workspace_id='+workspace,{method,headers:{'Content-Type':'application/json'},...(method==='POST'?{body:typeof body==='string'?body:JSON.stringify(body)}:{})}),env,{},{requireMember});
const rows=DB=>DB.raw.prepare("SELECT * FROM platform_errors WHERE source='client' ORDER BY rowid").all();

test('a browser error is stored sanitised under the member workspace and shown with a fix hint',async()=>{
 const DB=storageDb(),env={DB};
 try{
  const response=await report(env,{message:'TypeError: x is undefined for owner@example.dk key sk-abc12345678901234',code:'TypeError',path:'/api/customer/state?workspace_id=storage-w1'});
  assert.equal(response.status,204);
  const [row]=rows(DB);
  assert.equal(row.workspace_id,'storage-w1');assert.equal(row.category,'browser_error');assert.equal(row.error_code,'TypeError');
  assert.equal(row.route,'/api/customer/state');
  assert.doesNotMatch(row.message,/owner@example\.dk|sk-abc12345678901234/);
  const snapshot=await ownerErrorsSnapshot(DB,{days:1});
  const group=snapshot.groups.find(g=>g.category==='browser_error');
  assert.ok(group);assert.match(group.fixSteps,/reproduce/);
 }finally{DB.raw.close();}
});

test('reports need a workspace member and a POST, and bad bodies write nothing',async()=>{
 const DB=storageDb(),env={DB};
 try{
  assert.equal((await report(env,{message:'x'},{requireMember:async()=>({error:'Authentication required',status:401})})).status,401);
  assert.equal((await report(env,{message:'x'},{requireMember:async()=>({error:'Workspace access denied',status:403})})).status,403);
  assert.equal((await report(env,null,{method:'GET'})).status,405);
  for(const body of ['not json','{}',JSON.stringify({message:'   '}),JSON.stringify({message:'y'.repeat(5000)})])assert.equal((await report(env,body)).status,204);
  assert.equal(rows(DB).length,0);
 }finally{DB.raw.close();}
});

test('repeats are collapsed and a noisy browser is capped per hour',async()=>{
 const DB=storageDb(),env={DB};
 try{
  await report(env,{message:'Same failure',code:'E1'});await report(env,{message:'Same failure',code:'E1'});
  assert.equal(rows(DB).length,1);
  await report(env,{message:'Different failure',code:'E1'});
  assert.equal(rows(DB).length,2);
  for(let i=0;i<CLIENT_ERRORS_PER_HOUR+10;i++)await report(env,{message:'Failure '+i,code:'E'+i});
  assert.equal(rows(DB).length,CLIENT_ERRORS_PER_HOUR);
 }finally{DB.raw.close();}
});

test('concurrent reports from several tabs cannot overrun the repeat rule or the hourly cap',async()=>{
 const DB=storageDb(),env={DB};
 try{
  await Promise.all(Array.from({length:40},()=>report(env,{message:'Startup failure',code:'Boot'})));
  assert.equal(rows(DB).length,1);
  await Promise.all(Array.from({length:60},(_,i)=>report(env,{message:'Failure '+i,code:'E'+i})));
  assert.equal(rows(DB).length,CLIENT_ERRORS_PER_HOUR);
 }finally{DB.raw.close();}
});
