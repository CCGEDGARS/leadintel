import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
let DatabaseSync=null;
try{({DatabaseSync}=await import('node:sqlite'));}catch{}
import {sha256} from '../src/security.js';
import {handleSaasRoute} from '../src/saas-routes.js';

const require=createRequire(import.meta.url);
const freshness=require('../../customer/workspace-freshness.js');
const sqliteTest=(name,fn)=>test(name,{skip:DatabaseSync?false:'requires Node 22+ node:sqlite'},fn);

class D1Statement{constructor(db,sql){this.db=db;this.sql=sql;this.args=[];}bind(...args){this.args=args;return this;}async first(){return this.db.prepare(this.sql).get(...this.args)??null;}async all(){return {results:this.db.prepare(this.sql).all(...this.args)};}async run(){const r=this.db.prepare(this.sql).run(...this.args);return {success:true,meta:{changes:Number(r.changes||0)}};}}
class D1Db{constructor(){this.raw=new DatabaseSync(':memory:');this.raw.exec(`
  CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT,display_name TEXT,role TEXT);
  CREATE TABLE sessions(token_hash TEXT PRIMARY KEY,user_id TEXT,expires_at TEXT);
  CREATE TABLE workspace_members(workspace_id TEXT,user_id TEXT,role TEXT,PRIMARY KEY(workspace_id,user_id));
  CREATE TABLE customer_workspace_state(workspace_id TEXT PRIMARY KEY,schema_version INTEGER NOT NULL DEFAULT 1,version INTEGER NOT NULL DEFAULT 1,payload_json TEXT NOT NULL,updated_by TEXT,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE audit_events(id TEXT,workspace_id TEXT,user_id TEXT,event_type TEXT,entity_type TEXT,entity_id TEXT,metadata_json TEXT);
 `);}prepare(sql){return new D1Statement(this.raw,sql);}async batch(statements){const out=[];for(const s of statements)out.push(await s.run());return out;}}

async function fixture(){
 const DB=new D1Db();const token='freshness-session-token';const hash=await sha256(token);
 DB.raw.prepare('INSERT INTO users VALUES(?,?,?,?)').run('u1','owner@example.test','Owner','owner');
 DB.raw.prepare(`INSERT INTO sessions VALUES(?,?,datetime('now','+1 day'))`).run(hash,'u1');
 DB.raw.prepare('INSERT INTO workspace_members VALUES(?,?,?)').run('w1','u1','owner');
 return {env:{DB},token};
}
function req(path,{token}={}){return new Request(`https://api.example.test${path}`,{headers:token?{Cookie:`leadintel_session=${token}`}:{}});}

sqliteTest('state meta probe returns the saved version without the payload and requires membership',async()=>{
 const {env,token}=await fixture();
 env.DB.raw.prepare('INSERT INTO customer_workspace_state(workspace_id,schema_version,version,payload_json,updated_at) VALUES(?,?,?,?,?)').run('w1',1,7,JSON.stringify({main:{secret:'not for the probe'}}),'2026-12-03T20:00:00Z');
 const response=await handleSaasRoute(req('/api/customer/state?workspace_id=w1&meta=1',{token}),env,{});
 assert.equal(response.status,200);
 const meta=await response.json();
 assert.equal(meta.version,7);
 assert.equal(meta.workspace_id,'w1');
 assert.equal(meta.updated_at,'2026-12-03T20:00:00Z');
 assert.equal('payload' in meta,false,'the probe must not carry the workspace payload');

 // Another session saves a newer version: the probe reports it immediately.
 env.DB.raw.prepare('UPDATE customer_workspace_state SET version=9 WHERE workspace_id=?').run('w1');
 const bumped=await (await handleSaasRoute(req('/api/customer/state?workspace_id=w1&meta=1',{token}),env,{})).json();
 assert.equal(bumped.version,9);

 // A workspace with no saved state reads as version 0, not an error.
 env.DB.raw.prepare('INSERT INTO workspace_members VALUES(?,?,?)').run('w2','u1','owner');
 const empty=await (await handleSaasRoute(req('/api/customer/state?workspace_id=w2&meta=1',{token}),env,{})).json();
 assert.equal(empty.version,0);

 const unauthenticated=await handleSaasRoute(req('/api/customer/state?workspace_id=w1&meta=1'),env,{});
 assert.equal(unauthenticated.status,401);
 const outsider=await handleSaasRoute(req('/api/customer/state?workspace_id=other&meta=1',{token}),env,{});
 assert.equal(outsider.status,403);
});

test('freshness assessment flags only a confirmed newer server version',()=>{
 assert.deepEqual(freshness.assess({serverVersion:9,localVersion:7,dirty:false,conflict:false}),{checked:true,stale:true,serverVersion:9,localVersion:7,reason:'newer-server'});
 assert.equal(freshness.assess({serverVersion:7,localVersion:7,dirty:false,conflict:false}).stale,false);
 assert.equal(freshness.assess({serverVersion:6,localVersion:7,dirty:false,conflict:false}).stale,false,'a lower server version is never reported as stale');
 // Dirty local changes and conflicts belong to the sync-conflict flow, not this banner.
 assert.deepEqual(freshness.assess({serverVersion:9,localVersion:7,dirty:true,conflict:false}),{checked:false,stale:false,reason:'dirty'});
 assert.deepEqual(freshness.assess({serverVersion:9,localVersion:7,dirty:false,conflict:true}),{checked:false,stale:false,reason:'conflict'});
 // Unknown or invalid versions never produce a false warning.
 assert.equal(freshness.assess({serverVersion:undefined,localVersion:7}).checked,false);
 assert.equal(freshness.assess({serverVersion:'9',localVersion:NaN}).checked,false);
 assert.equal(freshness.assess({}).checked,false);
});

test('the review dialog wires the freshness probe and the approve guard',()=>{
 const app=fs.readFileSync(path.join(process.cwd(),'..','customer','app.js'),'utf8');
 assert.match(app,/delete dialog\.dataset\.staleWorkspace/,'opening the review resets the stale flag');
 assert.match(app,/void refreshStrategyHandoffFreshness\(\)/,'opening the review starts the freshness probe');
 assert.match(app,/workspaceFreshness/,'the probe asks the server bridge');
 assert.match(app,/staleWorkspace==='true'\)throw Error\('This workspace was updated in another session/,'a stale review cannot be approved');
 assert.match(app,/strategy-handoff-load-latest/,'the stale banner offers loading the latest version');
 const bridge=fs.readFileSync(path.join(process.cwd(),'..','customer','server-bridge.js'),'utf8');
 assert.match(bridge,/meta=1/,'the bridge uses the cheap meta probe, not the full payload');
 assert.match(bridge,/workspaceFreshness\};/,'the bridge exposes workspaceFreshness');
 const html=fs.readFileSync(path.join(process.cwd(),'..','customer','index.html'),'utf8');
 assert.match(html,/id="strategy-handoff-stale"/);
 assert.match(html,/workspace-freshness\.js/);
});
