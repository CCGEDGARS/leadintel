import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {D1Fixture} from './writing-reference-fixture.mjs';
import app from '../src/app.js';
import {sha256} from '../src/security.js';

// /api/session tells the client whether the signed-in account is a platform administrator, so the account menu
// can show the Admin entry to exactly the configured accounts (CTO decision 2026-10-25). The server keeps enforcing it.
function envFor({user,tokenHash}){
  const stmt=(sql)=>({bind:(...args)=>({
    async first(){if(sql.startsWith('SELECT users.id,users.email,users.display_name,users.role,sessions.expires_at'))return tokenHash===args[0]?user:null;return null;},
    async all(){if(sql.startsWith('SELECT provider FROM user_identities'))return {results:[{provider:'google'},{provider:'microsoft'}]};return {results:[]};},
    async run(){return {meta:{changes:0}};}
  })});
  return {APP_ORIGIN:'https://example.test',PLATFORM_ADMIN_EMAILS:'cto@example.lv,Owner@Example.com',DB:{prepare:stmt,async batch(){}}};
}
async function session(email,provider = null){
  const token='session-token',tokenHash=await sha256(token);
  const env=envFor({tokenHash,user:{id:'u-'+email,email,display_name:'Person',role:'owner',auth_provider:provider,expires_at:'2099-01-01'}});
  const response=await app.fetch(new Request('https://example.test/api/session',{headers:{Cookie:`leadintel_session=${token}`}}),env,{});
  assert.equal(response.status,200);return response.json();
}
test('the session answer carries platform_admin: true only for a configured administrator, false for everyone else',async()=>{
  const admin=await session('CTO@example.lv');
  assert.equal(admin.authenticated,true);assert.equal(admin.user.platform_admin,true);assert.deepEqual(admin.user.providers,['google','microsoft']);
  const member=await session('member@example.com');
  assert.equal(member.authenticated,true);assert.equal(member.user.platform_admin,false);
});
test('an anonymous session check stays 401 and names no administrators',async()=>{
  const response=await app.fetch(new Request('https://example.test/api/session'),envFor({tokenHash:'none',user:null}),{});
  assert.equal(response.status,401);assert.deepEqual(await response.json(),{authenticated:false});
});

test('each session reports its own provider even when the account has both linked identities',async()=>{
  const DB=new D1Fixture();
  DB.raw.exec('DROP TABLE workspaces');
  DB.raw.exec(readFileSync(new URL('../migrations/0001_initial.sql',import.meta.url),'utf8'));
  DB.raw.exec(readFileSync(new URL('../migrations/0009_customer_saas.sql',import.meta.url),'utf8'));
  DB.raw.exec(readFileSync(new URL('../migrations/0018_identity_projects_activity.sql',import.meta.url),'utf8'));
  DB.raw.exec("INSERT INTO users(id,email,display_name) VALUES('u1','member@example.com','Person')");
  DB.raw.exec(`INSERT INTO user_identities(id,provider,provider_subject,user_id,email) VALUES
    ('google-id','google','google-subject','u1','member@example.com'),
    ('microsoft-id','microsoft','microsoft-subject','u1','member@example.com')`);
  const insertLegacy=DB.raw.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,'u1','2099-01-01')");
  insertLegacy.run(await sha256('legacy-token'));
  DB.raw.exec(readFileSync(new URL('../migrations/0092_session_auth_provider.sql',import.meta.url),'utf8'));
  const insert=DB.raw.prepare("INSERT INTO sessions(token_hash,user_id,expires_at,auth_provider) VALUES(?,'u1','2099-01-01',?)");
  for(const provider of ['microsoft','google'])insert.run(await sha256(provider+'-token'),provider);
  for(const [token,provider] of [['microsoft-token','microsoft'],['google-token','google'],['legacy-token',null]]){
    const request=new Request('https://example.test/api/session',{headers:{Cookie:`leadintel_session=${token}`}});
    const response=await app.fetch(request,{APP_ORIGIN:'https://example.test',DB},{});
    assert.equal(response.status,200);
    const payload=await response.json();
    assert.equal(payload.user.id,'u1');
    assert.deepEqual(payload.user.providers.sort(),['google','microsoft']);
    assert.equal(payload.auth_provider,provider);
  }
});
