import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {reserveWriting} from '../src/radar-budget.js';
import Model from '../../customer/monitoring-model.js';
import {d1Counted} from './d1-change-count.mjs';

function normalize(fields){
 return Model.normalizeWorkflow({radar:{version:1,writing:'personalized',...fields}}).radar;
}
test('optional writing budget persists and malformed or incomplete limits fail closed',()=>{
 assert.equal(normalize({}).dailyEuro,undefined);
 for(const values of [{dailyEuro:1},{euroRate:1},{dailyEuro:-1,euroRate:2},{dailyEuro:'bad',euroRate:1},{dailyEuro:1,euroRate:0}]){
  assert.equal(normalize(values).dailyEuro,0);
 }
 const cfg=normalize({dailyEuro:'0.25',euroRate:'1.2375',pricedWriter:'openai/example'});
 assert.equal(cfg.dailyEuro,0.25);
 assert.equal(cfg.euroRate,1.2375);
 assert.deepEqual(normalize(cfg),cfg);
});
test('atomic UTC reservations count failed calls across runs, isolate monitors and honor request caps',async t=>{
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 db.exec(`CREATE TABLE workspace_members(workspace_id,user_id,role);
 INSERT INTO workspace_members VALUES('w','u','owner');
 CREATE TABLE market_monitoring_runs(id,workspace_id,monitor_id,started_at,snapshot_json);
 INSERT INTO market_monitoring_runs VALUES
 ('old','w','m',date('now','-1 day'),'{"writingCalls":20,"writingMicros":900000}'),
 ('one','w','m',datetime('now'),'{}'),('two','w','m',datetime('now'),'{}'),
 ('other','w','n',datetime('now'),'{}');`);
 const env={DB:{prepare:sql=>({bind:(...args)=>({run:()=>({meta:db.prepare(sql).run(...args)})})})}};
 const charge=(runId,monitorId='m',opts={},creator='u')=>reserveWriting(env,{
  runId,workspaceId:'w',monitorId,creator,workflow:{radar:normalize({aiLimit:3,dailyEuro:0.0039,euroRate:2.5,...opts})}
 },{system:'ā',prompt:'ab'});
 assert.equal(await charge('one','m',{},'other'),false);
 assert.equal(await charge('one','m',{dailyEuro:0.0019}),false);
 assert.equal(await charge('one'),true);
 assert.equal(await charge('two'),true);
 assert.equal(await charge('two'),false);
 assert.equal(await charge('other','n'),true);
 assert.equal(await charge('other','m'),false);
 assert.equal(await charge('two','m',{dailyEuro:'',euroRate:'',aiLimit:2}),false);
 assert.deepEqual(JSON.parse(db.prepare("SELECT snapshot_json FROM market_monitoring_runs WHERE id='two'").get().snapshot_json),{writingCalls:1,writingMicros:1950});
});
test('a reservation is accepted when the database also counts the storage trigger\'s write, as live D1 does',async t=>{
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 db.exec(`CREATE TABLE workspace_members(workspace_id,user_id,role);
 INSERT INTO workspace_members VALUES('w','u','owner');
 CREATE TABLE storage(workspace_id,bytes);INSERT INTO storage VALUES('w',0);
 CREATE TABLE market_monitoring_runs(id,workspace_id,monitor_id,started_at,snapshot_json);
 CREATE TRIGGER storage_runs_update AFTER UPDATE ON market_monitoring_runs BEGIN
  UPDATE storage SET bytes=bytes+length(NEW.snapshot_json)-length(OLD.snapshot_json) WHERE workspace_id=NEW.workspace_id;
 END;
 INSERT INTO market_monitoring_runs VALUES('one','w','m',datetime('now'),'{}');`);
 const plain={prepare:sql=>{const make=args=>({bind:(...next)=>make(next),run:async()=>({meta:db.prepare(sql).run(...args)})});return make([]);}};
 const env={DB:d1Counted(db,plain)};
 const charge=()=>reserveWriting(env,{runId:'one',workspaceId:'w',monitorId:'m',creator:'u',workflow:{radar:normalize({aiLimit:2,dailyEuro:0.0039,euroRate:2.5})}},{system:'a',prompt:'ab'});
 assert.equal(await charge(),true,'the first reservation is written and accepted');
 assert.equal(await charge(),true);
 assert.equal(await charge(),false,'the limit of two requests still holds');
 assert.equal(JSON.parse(db.prepare("SELECT snapshot_json FROM market_monitoring_runs WHERE id='one'").get().snapshot_json).writingCalls,2);
});
