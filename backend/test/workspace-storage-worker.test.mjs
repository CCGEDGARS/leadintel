import {fileURLToPath} from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {build} from 'esbuild';
import {sha256} from '../src/security.js';

function statements(sql){
 const out=[];let current='';
 for(const line of sql.split('\n')){if(line.trim().startsWith('--')||!line.trim())continue;current+=line+'\n';
  if(current.trim().startsWith('CREATE TRIGGER')){if(line.trim()==='END;'||(line.trim().startsWith('BEGIN ')||line.trim().startsWith('CREATE TRIGGER'))&&line.trim().endsWith(' END;')){out.push(current.trim());current='';}}
  else if(line.trim().endsWith(';')){out.push(current.trim());current='';}
 }
 assert.equal(current.trim(),'');return out;
}
test('storage migration, inventory, preferences and authenticated status execute in the actual Workers D1 runtime',async()=>{
 const code="import {handleStorageRoute} from './src/workspace-storage-billing.js'; export default {fetch(request,env){return handleStorageRoute(request,env);}};";
 const built=await build({stdin:{contents:code,resolveDir:fileURLToPath(new URL('..',import.meta.url)),sourcefile:'storage-worker.js'},bundle:true,write:false,format:'esm',platform:'browser',conditions:['workerd','worker','browser'],logLevel:'silent'});
 const mf=new Miniflare(convertV4MiniflareOptions({cf:false,bindings:{APP_ORIGIN:'https://app.test'},modules:true,script:built.outputFiles[0].text,compatibilityDate:'2026-07-20',d1Databases:{DB:'storage-test'}}));
 try{
  const DB=await mf.getD1Database('DB'),dir=new URL('../migrations/',import.meta.url);
  for(const name of fs.readdirSync(dir).filter(n=>n.endsWith('.sql')).sort())for(const statement of statements(fs.readFileSync(new URL(name,dir),'utf8')))await DB.prepare(statement).run();
  await DB.exec("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES('"+await sha256('storage-test-session')+"','owner-edgars',datetime('now','+1 day'));");
  const response=await mf.dispatchFetch('https://worker.test/api/storage/status?workspace_id=edgars-latvia',{headers:{Cookie:'leadintel_session=storage-test-session'}});
  assert.equal(response.status,200,await response.clone().text());const data=await response.json();assert.equal(data.records.limit_bytes,100000000);assert.equal(data.billing.setup_required,true);
  assert.equal((await mf.dispatchFetch('https://worker.test/api/storage/status?workspace_id=edgars-latvia')).status,401);
  const route=action=>mf.dispatchFetch('https://worker.test/api/storage/'+action+'?workspace_id=edgars-latvia',{headers:{Cookie:'leadintel_session=storage-test-session'}});
  await DB.exec("INSERT INTO content_materials(id,workspace_id,title,category,body,created_by) VALUES('inventory','edgars-latvia','Inventory example','draft','saved text','owner-edgars');");
  const inventory=await route('files');
  assert.equal(inventory.status,200,await inventory.clone().text());
  const list=await inventory.json();
  assert.ok(list.groups.find(group=>group.key==='content_materials'&&group.bytes>0));
  assert.deepEqual(list.files,[]);
  assert.equal(list.documents[0].name,'Inventory example');
  const cleanup=await route('temporary');assert.equal(cleanup.status,200,await cleanup.clone().text());
  assert.equal((await cleanup.json()).count,0);
  await DB.exec("INSERT INTO buyer_research_jobs(id,workspace_id,requested_by,session_hash,domain,context_key,input_json,status) VALUES('controlled','edgars-latvia','owner-edgars','session','controlled.example','sample','{}','complete');");
  await DB.exec("INSERT INTO buyer_research_tasks(job_id,task_key,kind,status,request_value) VALUES('controlled','read','read','complete','source');");
  const preview=await (await route('temporary')).json();
  assert.equal(preview.count,1);
  const result=await mf.dispatchFetch('https://worker.test/api/storage/temporary?workspace_id=edgars-latvia',{method:'POST',headers:{Cookie:'leadintel_session=storage-test-session',Origin:'https://app.test','Content-Type':'application/json'},body:JSON.stringify({token:preview.token})});
  assert.equal(result.status,200,await result.clone().text());assert.equal((await result.json()).removed,1);
  assert.equal((await (await route('temporary')).json()).count,0);
  const group=await mf.dispatchFetch('https://worker.test/api/storage/files?workspace_id=edgars-latvia&group=content_materials&offset=0',{headers:{Cookie:'leadintel_session=storage-test-session'}});
  assert.equal(group.status,200,await group.clone().text());
  assert.equal((await group.json()).items[0].name,'Inventory example');
  assert.equal((await route('preferences')).status,200);
  await DB.exec("UPDATE workspace_storage_accounts SET included_records_limit=2 WHERE workspace_id='edgars-latvia';");
  await assert.rejects(DB.exec("INSERT INTO content_materials(id,workspace_id,title,category,body,created_by) VALUES('m','edgars-latvia','Too big','draft','saved text','owner-edgars');"),/WORKSPACE_STORAGE_FULL/);
 }finally{await mf.dispose();}
});
