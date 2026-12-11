import test from 'node:test';
import assert from 'node:assert/strict';
import {storageDb} from './workspace-storage-fixture.mjs';
import {workspaceHealthReport,applyWorkspaceHealthFix,purgeCleanupArchive} from '../src/workspace-health.js';

function seed(DB){
 const list=(id,status,results,age,extra={})=>{DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,input_json,state_json,status,saved) VALUES(?,?,?,?,?,?,?,?)").run(id,extra.ws||'storage-w1','storage-owner','h',JSON.stringify({name:'DK list',count:5,...(extra.taskId?{taskId:'t1'}:{})}),JSON.stringify({results:Array.from({length:results},(_,i)=>({name:'Co '+i})),reason:'A research service is temporarily unavailable.'}),status,extra.saved?1:0);DB.raw.prepare(`UPDATE company_lists SET updated_at=datetime('now','-${age}') WHERE id=?`).run(id);};
 list('empty-old','incomplete',0,'3 days');
 list('empty-fresh','incomplete',0,'2 hours');
 list('paused-with-results','incomplete',1,'10 days');
 list('empty-saved','incomplete',0,'5 days',{saved:true});
 list('empty-task','incomplete',0,'5 days',{taskId:true});
 list('running-empty','running',0,'5 days');
 list('other-ws','incomplete',0,'5 days',{ws:'storage-w2'});
 const scan=(id,company,status,age,people=[{name:'Kept'}])=>{DB.raw.prepare("INSERT INTO website_contact_jobs(id,workspace_id,company_id,requested_by,requested_role,session_hash,input_json,state_json,status,deadline_at) VALUES(?,?,?,?,?,?,?,?,?,0)").run(id,'storage-w1',company,'storage-owner','owner','h',JSON.stringify({company:'Nordisk Staal',domain:'nordisk-staal.dk'}),JSON.stringify({people}),status);DB.raw.prepare(`UPDATE website_contact_jobs SET updated_at=datetime('now','-${age}') WHERE id=?`).run(id);};
 for(const c of ['c1','c2','c3','c4'])DB.raw.prepare("INSERT INTO crm_companies(id,workspace_id,normalized_domain,company_name,first_seen_at,last_seen_at,created_at,updated_at) VALUES(?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)").run(c,'storage-w1',c+'.dk','Co '+c);
 scan('scan-canceled-old','c1','canceled','10 days');scan('scan-newer','c1','incomplete','9 days');
 scan('scan-canceled-only','c2','canceled','10 days');
 scan('scan-paid','c3','canceled','10 days',[{name:'Kept',contactData:{email:{address:'x@c3.dk'}}}]);scan('scan-paid-newer','c3','incomplete','9 days');
 scan('scan-unique-person','c4','canceled','10 days',[{name:'Only Here'}]);scan('scan-unique-newer','c4','incomplete','9 days');
 DB.raw.prepare("UPDATE website_contact_jobs SET created_at=updated_at").run();
}
const exists=(DB,table,id)=>Boolean(DB.raw.prepare(`SELECT 1 FROM ${table} WHERE id=?`).get(id));
const used=DB=>DB.raw.prepare("SELECT records_bytes FROM workspace_storage_accounts WHERE workspace_id='storage-w1'").get().records_bytes;

test('report offers removal only for result-less, unsaved, idle lists and replaced canceled scans',async()=>{
 const DB=storageDb();seed(DB);
 const health=await workspaceHealthReport({DB},'storage-w1');
 const keys=health.items.filter(i=>i.actions.length).map(i=>i.key).sort();
 assert.deepEqual(keys,['company_list:empty-old','website_scan:scan-canceled-old']);
 assert.ok(health.items.some(i=>i.key==='paused_list:paused-with-results'&&/Resume/.test(i.detail)),'paused list explained, not removable');
 assert.ok(health.items.some(i=>i.key==='storage'));
 assert.match(health.summary,/2 items/);
});

test('archive copies first, frees storage, refuses unsafe ids, and restore brings the row back',async()=>{
 const DB=storageDb();seed(DB);const before=used(DB);
 for(const id of ['empty-fresh','paused-with-results','empty-saved','empty-task','running-empty','other-ws'])
  await assert.rejects(applyWorkspaceHealthFix({DB},'storage-w1','storage-owner',{action:'archive',kind:'company_list',id}),/no longer safe/,id);
 await assert.rejects(applyWorkspaceHealthFix({DB},'storage-w1','storage-owner',{action:'archive',kind:'website_scan',id:'scan-canceled-only'}),/no longer safe/);
 await assert.rejects(applyWorkspaceHealthFix({DB},'storage-w1','storage-owner',{action:'drop',kind:'company_list',id:'empty-old'}),/not allowed/);
 const result=await applyWorkspaceHealthFix({DB},'storage-w1','storage-owner',{action:'archive',kind:'company_list',id:'empty-old'});
 assert.equal(exists(DB,'company_lists','empty-old'),false);assert.ok(used(DB)<before,'storage meter drops');
 const copy=DB.raw.prepare('SELECT row_json FROM workspace_cleanup_archive WHERE id=?').get(result.archived.id);assert.match(copy.row_json,/temporarily unavailable/);
 await applyWorkspaceHealthFix({DB},'storage-w1','storage-owner',{action:'archive',kind:'website_scan',id:'scan-canceled-old'});
 assert.equal(exists(DB,'website_contact_jobs','scan-canceled-old'),false);assert.equal(exists(DB,'website_contact_jobs','scan-newer'),true);
 const health=await workspaceHealthReport({DB},'storage-w1');assert.equal(health.archived.length,2);
 await assert.rejects(applyWorkspaceHealthFix({DB},'storage-w2','storage-owner',{action:'restore',id:result.archived.id}),/Nothing to restore/,'other workspace cannot restore');
 const restored=await applyWorkspaceHealthFix({DB},'storage-w1','storage-owner',{action:'restore',id:result.archived.id});
 assert.equal(restored.restored.inserted,true);assert.equal(exists(DB,'company_lists','empty-old'),true);
 assert.match(DB.raw.prepare("SELECT state_json FROM company_lists WHERE id='empty-old'").get().state_json,/temporarily unavailable/);
 assert.equal((await workspaceHealthReport({DB},'storage-w1')).archived.length,1);
});

test('archive older than 30 days is purged',async()=>{
 const DB=storageDb();seed(DB);
 await applyWorkspaceHealthFix({DB},'storage-w1','storage-owner',{action:'archive',kind:'company_list',id:'empty-old'});
 assert.equal((await purgeCleanupArchive({DB})).purged,0);
 DB.raw.prepare("UPDATE workspace_cleanup_archive SET archived_at=datetime('now','-31 days')").run();
 assert.equal((await purgeCleanupArchive({DB})).purged,1);
});

test('scans holding paid data or people missing from the newer scan are never offered; restore keeps chronology',async()=>{
 const DB=storageDb();seed(DB);
 for(const id of ['scan-paid','scan-unique-person'])await assert.rejects(applyWorkspaceHealthFix({DB},'storage-w1','storage-owner',{action:'archive',kind:'website_scan',id}),/no longer safe/,id);
 const done=await applyWorkspaceHealthFix({DB},'storage-w1','storage-owner',{action:'archive',kind:'website_scan',id:'scan-canceled-old'});
 await applyWorkspaceHealthFix({DB},'storage-w1','storage-owner',{action:'restore',id:done.archived.id});
 // The restored older scan gets a new rowid; the newer scan must still not become removable.
 DB.raw.prepare("UPDATE website_contact_jobs SET status='canceled' WHERE id='scan-newer'").run();
 await assert.rejects(applyWorkspaceHealthFix({DB},'storage-w1','storage-owner',{action:'archive',kind:'website_scan',id:'scan-newer'}),/no longer safe/);
 const health=await workspaceHealthReport({DB},'storage-w1');assert.ok(health.items.some(i=>i.key==='website_scan:scan-canceled-old'));
});

test('expired Storage Plus is reported against the included limit, like quota enforcement',async()=>{
 const DB=storageDb();seed(DB);
 DB.raw.prepare("UPDATE workspace_storage_accounts SET plan_key='plus',paid_until=1,included_records_limit=1000,plus_records_limit=100000000 WHERE workspace_id='storage-w1'").run();
 const storage=(await workspaceHealthReport({DB},'storage-w1')).items.find(i=>i.key==='storage');
 assert.equal(storage.severity,'fix');assert.match(storage.title,/0\.00 MB \(\d{3,}%\)/);
});
