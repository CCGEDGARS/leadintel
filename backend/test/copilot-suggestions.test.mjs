import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {sha256} from '../src/security.js';
import {handleCopilotRoute} from '../src/copilot-routes.js';
import {collectPilotSuggestions, publishSuggestionSignals} from '../src/copilot-suggestions.js';

class DB {
  raw=new DatabaseSync(':memory:');
  prepare(sql){
    const stmt=this.raw.prepare(sql);
    let args=[];
    const p={bind(...values){args=values;return p;},async first(){return stmt.get(...args)??null;},async all(){return {results:stmt.all(...args)};},async run(){return {meta:{changes:Number(stmt.run(...args).changes)}};}};
    return p;
  }
}
const sha='a'.repeat(40);
async function fixture(){
  const DBI=new DB();
  DBI.raw.exec(`CREATE TABLE workspaces(id TEXT PRIMARY KEY);
  CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT,display_name TEXT,role TEXT);
  CREATE TABLE sessions(token_hash TEXT PRIMARY KEY,user_id TEXT,expires_at TEXT);
  CREATE TABLE workspace_members(workspace_id TEXT,user_id TEXT,role TEXT,PRIMARY KEY(workspace_id,user_id));
  CREATE TABLE copilot_diagnostics(workspace_id TEXT,status TEXT,severity TEXT);
  CREATE TABLE copilot_conversations(id TEXT,workspace_id TEXT,title TEXT,created_at TEXT,updated_at TEXT);
  CREATE TABLE customer_workspace_state(workspace_id TEXT,updated_at TEXT);
  CREATE TABLE copilot_memories(id TEXT,workspace_id TEXT,kind TEXT,due_at TEXT,status TEXT,value TEXT,created_at TEXT,archived_at TEXT);
  CREATE TABLE audit_events(workspace_id TEXT,event_type TEXT,entity_type TEXT,entity_id TEXT,metadata_json TEXT,created_at TEXT);
  CREATE TABLE research_runs(workspace_id TEXT,status TEXT,deadline_at TEXT,test INTEGER NOT NULL DEFAULT 0);
  INSERT INTO workspaces VALUES('pilot'),('other');
  INSERT INTO users VALUES('owner','owner@example.com','Owner','owner'),('other','other@example.com','Other','owner');
  INSERT INTO workspace_members VALUES('pilot','owner','owner'),('pilot','other','owner'),('other','owner','owner');
  INSERT INTO copilot_diagnostics VALUES('pilot','open','important');`);
  DBI.raw.exec(readFileSync(new URL('../migrations/0093_copilot_suggestions.sql',import.meta.url),'utf8'));
  for(const id of ['owner','other'])DBI.raw.prepare("INSERT INTO sessions VALUES(?,?, '2099-01-01')").run(await sha256(id),id);
  const env={DB:DBI,PLATFORM_ADMIN_EMAILS:'owner@example.com,other@example.com',SUGGESTIONS_PILOT_WORKSPACE_ID:'pilot',SUGGESTIONS_PILOT_EMAIL:'owner@example.com',BACKEND_RELEASE_SHA:sha};
  const get=(part='suggestions',who='owner',workspace='pilot',body=null)=>handleCopilotRoute(new Request('https://app.test/api/copilot/'+part+'?workspace_id='+workspace,{method:body?'POST':'GET',headers:{...(who?{Cookie:'leadintel_session='+who}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),env);
  return {env,get};
}
const detect=(env,active)=>publishSuggestionSignals(env,'pilot',{research_deadline_missed:active});

test('pilot requires configured owner, platform admin, membership and exact workspace; no leakage in badge',async()=>{
  const {env,get}=await fixture();await detect(env,true);
  assert.equal((await get('suggestions','')).status,401);
  assert.equal((await get('suggestions','other')).status,404);
  assert.equal((await get('suggestions','owner','other')).status,404);
  assert.equal((await get('suggestions','other','pilot',{action:'read'})).status,404);
  assert.equal('suggestions_unread' in await (await get('attention','other')).json(),false);
  assert.equal((await get()).status,200);
  const a=await (await get('attention')).json();
  assert.equal(a.important,1);assert.equal(a.suggestions_unread,1);assert.equal(a.total,2);
  env.DB.raw.exec("UPDATE workspace_members SET role='researcher' WHERE user_id='owner'");
  assert.equal((await get()).status,404);
  delete env.SUGGESTIONS_PILOT_EMAIL;
  assert.equal((await get()).status,404);
});

test('persistent lifecycle counts unread revisions, closes once, rejects stale commands and reopens only on a fresh signal',async()=>{
  const {env,get}=await fixture();for(let i=0;i<2;i++)await detect(env,true);
  const list=async()=>await (await get()).json();
  const cmd=async(body)=>await get('suggestions','owner','pilot',{code:'research_deadline_missed',...body});
  let result=await list();assert.equal(result.unread,1);assert.equal(result.cards.length,1);
  assert.equal((await cmd({action:'read',revision:1})).status,200);
  result=await list();assert.equal(result.unread,0);assert.equal(result.cards[0].status,'investigating');
  assert.equal((await cmd({action:'progress',revision:1,status:'awaiting_verification'})).status,200);
  assert.equal((await cmd({action:'read',revision:1})).status,409);
  const close={action:'progress',revision:2,status:'fixed',sha,proofRun:'12345',note:'Verified first-party research completion after reload.'};
  assert.equal((await cmd({...close,proofRun:''})).status,400);
  assert.equal((await cmd(close)).status,409);
  await detect(env,false);
  assert.equal((await cmd({...close,sha:'b'.repeat(40)})).status,400);
  assert.equal((await cmd(close)).status,200);
  assert.equal((await cmd(close)).status,409);
  result=await list();assert.equal(result.unread,1);assert.equal(result.cards.length,1);
  assert.equal(result.cards[0].status,'fixed');assert.equal(result.cards[0].proofRun,'12345');
  assert.equal((await cmd({action:'read',revision:3})).status,200);
  await detect(env,false);assert.equal((await list()).unread,0);
  await detect(env,true);assert.equal((await list()).cards[0].status,'investigating');assert.equal((await list()).unread,1);
});

test('scheduled collector only uses configured workspace and observed signals; a newer success supersedes failure',async()=>{
  const {env,get}=await fixture(); const now=new Date('2026-12-02T18:00:00Z');
  env.DB.raw.exec(`INSERT INTO research_runs(workspace_id,status,deadline_at) VALUES('other','running','2026-12-02T16:00:00Z'),('pilot','completed','2026-12-02T16:00:00Z');
  INSERT INTO audit_events VALUES(NULL,'operations.scheduler','copilot_tasks','1','{"outcome":"failed"}','2026-12-02T17:58:00Z'),
  (NULL,'operations.scheduler','copilot_tasks','2','{"outcome":"completed"}','2026-12-02T17:59:00Z');`);
  await collectPilotSuggestions(env,now);
  assert.deepEqual((await (await get()).json()).cards,[]);
  env.DB.raw.exec("INSERT INTO research_runs(workspace_id,status,deadline_at) VALUES('pilot','running','2026-12-02T17:00:00Z')");
  env.DB.raw.exec(`INSERT INTO audit_events VALUES(NULL,'operations.scheduler','copilot_tasks','3','{"outcome":"failed"}','2026-12-02T17:59:15Z')`);
  await collectPilotSuggestions(env,now);
  const list=await (await get()).json();
  assert.deepEqual(list.cards.map(x=>x.code).sort(),['research_deadline_missed','scheduled_handler_failed']);
  assert.doesNotMatch(JSON.stringify(list),/other@example|operationId|metadata_json/);
});

test('a block that needs the owner has a specific note and notifies once',async()=>{
  const {env,get}=await fixture();await detect(env,true);
  const post=body=>get('suggestions','owner','pilot',{code:'research_deadline_missed',...body});
  await post({action:'read',revision:1});
  const block={action:'progress',status:'needs_your_input',revision:1};
  assert.equal((await post(block)).status,400);
  const note='Confirm which saved run should be retried before starting a replacement.';
  const marked=await post({...block,note});
  assert.equal(marked.status,200);
  let data=await marked.json();
  assert.equal(data.unread,1);assert.equal(data.cards[0].note,note);
  await post({action:'read',revision:2});
  assert.equal((await post({...block,revision:2,note})).status,409);
  data=await (await get()).json();assert.equal(data.unread,0);
});
