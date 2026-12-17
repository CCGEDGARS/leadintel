import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAccessRoute} from '../src/access-invitations.js';
import {recordPlatformError,sanitizeErrorText,sanitizeRoutePath,ownerErrorsSnapshot} from '../src/owner-errors.js';
import {sha256} from '../src/security.js';
import {storageDb} from './workspace-storage-fixture.mjs';

function seededDb(){
 const DB=storageDb();
 DB.raw.exec(`
  INSERT INTO research_runs(id,workspace_id,idempotency_key,status,error_code,error_message,deadline_at)
   VALUES('run-1','storage-w1','key-1','failed','PROVIDER_TIMEOUT','Make scenario timed out',datetime('now'));
  INSERT INTO buyer_research_jobs(id,workspace_id,requested_by,session_hash,domain,context_key,input_json,status,last_error)
   VALUES('job-1','storage-w2','storage-owner','hash','example.dk','ctx','{}','failed','Apollo rejected the key sk-abc12345678901234 for owner@example.dk');
  INSERT INTO audit_events(id,workspace_id,event_type,entity_type,entity_id)
   VALUES('evt-1','storage-w1','ai.provider_check_failed','ai_integration','openai'),
         ('evt-2','storage-w2','provider.credit_exhausted','provider_credit','firecrawl');
 `);
 return DB;
}

async function adminRequest(env,query='',token='errors-admin'){
 return handleAccessRoute(new Request('https://app.test/api/access/errors'+query,{headers:{Cookie:'leadintel_session='+token,Origin:'https://app.test'}}),env,{});
}

test('owner errors route is platform-admin only and aggregates every workspace',async()=>{
 const DB=seededDb(),env={DB,APP_ORIGIN:'https://app.test',PLATFORM_ADMIN_EMAILS:'owner@example.test'};
 DB.raw.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,'storage-owner',datetime('now','+1 day'))").run(await sha256('errors-admin'));

 // No session and non-admin sessions are rejected before any data is read.
 const anonymous=await handleAccessRoute(new Request('https://app.test/api/access/errors'),env,{});
 assert.equal(anonymous.status,401);
 assert.equal((await adminRequest({...env,PLATFORM_ADMIN_EMAILS:'another@example.test'})).status,403);

 // A recorded platform error (sync conflict) joins the run and provider errors.
 assert.equal(await recordPlatformError(env,{workspaceId:'storage-w1',source:'sync',category:'sync_conflict',errorCode:'version_conflict',route:'/api/customer/state?workspace_id=storage-w1',method:'put',httpStatus:409,message:'Customer workspace state version conflict'}),true);

 const response=await adminRequest(env);
 assert.equal(response.status,200);
 assert.equal(response.headers.get('Cache-Control'),'no-store');
 const data=await response.json();
 const categories=data.groups.map(group=>group.category);
 for(const expected of ['sync_conflict','run_failed','buyer_run_failed','provider_error','provider_quota'])assert.ok(categories.includes(expected),expected+' missing');
 assert.deepEqual(new Set(data.errors.map(row=>row.workspaceId)),new Set(['storage-w1','storage-w2']));
 for(const group of data.groups)assert.ok(group.fixSteps.length>0,'fix steps missing for '+group.category);

 // Legacy error text is sanitised on read: no key material, no mailbox addresses.
 const buyer=data.errors.find(row=>row.category==='buyer_run_failed');
 assert.ok(!buyer.message.includes('sk-abc'));
 assert.ok(!buyer.message.includes('owner@example.dk'));
 const serialized=JSON.stringify(data);
 assert.ok(!serialized.includes('sk-abc'));

 // Workspace filter narrows to that workspace only.
 const filtered=await (await adminRequest(env,'?workspace=storage-w2')).json();
 assert.ok(filtered.errors.length>0);
 assert.ok(filtered.errors.every(row=>row.workspaceId==='storage-w2'));

 // Summary mode keeps the grouped view and totals for the daily supervisor report.
 const summary=await (await adminRequest(env,'?format=summary')).json();
 assert.ok(summary.totals.errors>0);
 assert.ok(Array.isArray(summary.groups)&&summary.groups.length>0);
 assert.equal(summary.errors,undefined);

 // GET only.
 const post=await handleAccessRoute(new Request('https://app.test/api/access/errors',{method:'POST',headers:{Cookie:'leadintel_session=errors-admin',Origin:'https://app.test'}}),env,{});
 assert.equal(post.status,405);
});

test('the supervisor report token reads the summary only; anything else still needs the admin session',async()=>{
 const DB=seededDb();
 const secret='sUp3rv1sor-'+'r'.repeat(32);
 const env={DB,APP_ORIGIN:'https://app.test',PLATFORM_ADMIN_EMAILS:'owner@example.test',SUPERVISOR_REPORT_TOKEN:secret};
 const call=(headers={},method='GET')=>handleAccessRoute(new Request('https://app.test/api/access/errors?format=full&days=7',{method,headers:{Origin:'https://app.test',...headers}}),env,{});
 // The right token answers with the aggregated summary and never the error list.
 const ok=await call({'X-Report-Token':secret});
 assert.equal(ok.status,200);
 const summary=await ok.json();
 assert.ok(summary.totals.errors>0);
 assert.equal(summary.errors,undefined,'token access must not expose the raw error list');
 // Wrong, missing or short-secret tokens fall through to the session gate.
 assert.equal((await call({'X-Report-Token':'wrong-'+secret})).status,401);
 assert.equal((await call()).status,401);
 assert.equal((await handleAccessRoute(new Request('https://app.test/api/access/errors',{headers:{Origin:'https://app.test','X-Report-Token':'short'}}),{...env,SUPERVISOR_REPORT_TOKEN:'short'},{})).status,401,'a secret under 32 chars disables token access');
 assert.equal((await handleAccessRoute(new Request('https://app.test/api/access/errors',{headers:{Origin:'https://app.test','X-Report-Token':secret}}),{...env,SUPERVISOR_REPORT_TOKEN:undefined},{})).status,401,'no configured secret means no token access');
 // The token is read-only: non-GET is refused even with a valid token.
 assert.equal((await call({'X-Report-Token':secret},'POST')).status,405);
 // Other /api/access routes ignore the token entirely.
 assert.equal((await handleAccessRoute(new Request('https://app.test/api/access/users',{headers:{Origin:'https://app.test','X-Report-Token':secret}}),env,{})).status,401);
});

test('recordPlatformError never throws and survives an unknown workspace id',async()=>{
 const DB=storageDb(),env={DB};
 // A workspace id the FK does not know still produces a platform-level row.
 assert.equal(await recordPlatformError(env,{workspaceId:'no-such-workspace',source:'http',category:'uncaught_exception',route:'/api/boom',method:'GET',httpStatus:500,message:'TypeError: x is not a function'}),true);
 const row=DB.raw.prepare('SELECT workspace_id,category,route FROM platform_errors').get();
 assert.equal(row.workspace_id,null);
 assert.equal(row.category,'uncaught_exception');
 assert.equal(row.route,'/api/boom');
 // A broken environment reports false instead of throwing into the request path.
 assert.equal(await recordPlatformError({},{category:'uncaught_exception'}),false);
 assert.equal(await recordPlatformError({DB:{batch(){throw Error('down');},prepare(){throw Error('down');}}},{category:'uncaught_exception',message:'x'}),false);
});

test('sanitizer strips keys, tokens, hashes and e-mail addresses and bounds length',()=>{
 const dirty='Bearer abcdefghijklmnop api_key=sk-live-123456789012 wrote to edgars@ccgroup.lv with '+'a'.repeat(400)+' and hash '+'f'.repeat(40);
 const clean=sanitizeErrorText(dirty);
 assert.ok(!clean.includes('abcdefghijklmnop'));
 assert.ok(!clean.includes('sk-live'));
 assert.ok(!clean.includes('@ccgroup.lv'));
 assert.ok(!clean.includes('f'.repeat(40)));
 assert.ok(clean.length<=300);
 assert.equal(sanitizeErrorText(null),'');
});

test('webhook routes never keep their path credentials, stored or shown',async()=>{
 // Calendly callbacks are /api/webhooks/calendly/<workspaceId>/<secret>; the secret authenticates
 // incoming events and must never reach the error log.
 const secret='wBmQ3cT9zX1kP5nR7vJ2hL4dF6gS8aY0';
 assert.equal(sanitizeRoutePath(`/api/webhooks/calendly/storage-w1/${secret}`),'/api/webhooks/calendly/…');
 assert.equal(sanitizeRoutePath('/api/customer/state'),'/api/customer/state');
 assert.equal(sanitizeRoutePath(`/api/things/${secret}/detail`),'/api/things/…/detail');
 const DB=storageDb(),env={DB};
 await recordPlatformError(env,{source:'webhook',category:'uncaught_exception',route:`/api/webhooks/calendly/storage-w1/${secret}`,method:'POST',httpStatus:500,message:'boom'});
 assert.equal(DB.raw.prepare('SELECT route FROM platform_errors').get().route,'/api/webhooks/calendly/…');
 // Defence in depth: a legacy row written before this rule is still masked on read.
 DB.raw.prepare('UPDATE platform_errors SET route=?').run(`/api/webhooks/calendly/storage-w1/${secret}`);
 const snapshot=await ownerErrorsSnapshot(DB,{days:7});
 assert.ok(!JSON.stringify(snapshot).includes(secret));
});

test('intentional outreach stops are not counted as failures',async()=>{
 const DB=seededDb();
 DB.raw.exec('PRAGMA foreign_keys=OFF');
 DB.raw.exec(`
  INSERT INTO outreach_automation_queue(id,workspace_id,sequence_id,gmail_connection_workspace_id,step_index,recipient,subject,body,status,earliest_send_at,scheduled_send_at,idempotency_key,last_error_code)
   VALUES('q-skip','storage-w1','seq-1','storage-w1',0,'r@x.test','s','b','skipped',datetime('now'),datetime('now'),'k1','meeting_booked'),
         ('q-skip2','storage-w1','seq-1','storage-w1',1,'r@x.test','s','b','skipped',datetime('now'),datetime('now'),'k2','followup_limit_reduced'),
         ('q-fail','storage-w1','seq-1','storage-w1',2,'r@x.test','s','b','failed',datetime('now'),datetime('now'),'k3','pre_delivery_transient'),
         ('q-unconfirmed','storage-w1','seq-1','storage-w1',3,'r@x.test','s','b','sent',datetime('now'),datetime('now'),'k4','delivery_unconfirmed');
 `);
 const snapshot=await ownerErrorsSnapshot(DB,{days:7});
 const outreach=snapshot.errors.filter(row=>row.category==='outreach_failed');
 assert.equal(outreach.length,2,'only the failed and unconfirmed rows count');
 assert.ok(!outreach.some(row=>['meeting_booked','followup_limit_reduced'].includes(row.code)));
});

test('snapshot bounds the window and reports unavailable sources honestly',async()=>{
 const DB=seededDb();
 DB.raw.exec("UPDATE research_runs SET created_at=datetime('now','-40 days') WHERE id='run-1'");
 const snapshot=await ownerErrorsSnapshot(DB,{days:7});
 assert.ok(!snapshot.errors.some(row=>row.category==='run_failed'&&row.code==='PROVIDER_TIMEOUT'),'out-of-window run leaked in');
 assert.equal(snapshot.window.days,7);
 assert.equal((await ownerErrorsSnapshot(DB,{days:999})).window.days,30);
 // A source that cannot be read is named, never silently treated as error-free.
 DB.raw.exec('DROP TABLE research_runs');
 const degraded=await ownerErrorsSnapshot(DB,{days:7});
 assert.ok(degraded.unavailableSources.includes('research'));
});

test('successful sync telemetry and buyer reviews remain visible without inventing failed research',async t=>{
 const DB=seededDb();t.after(()=>DB.raw.close());
 for(const [category,errorCode,httpStatus] of [['save_size','near_wire_limit',200],['slow_save','save_over_5s',200],['save_size','near_wire_limit',413]]){
  await recordPlatformError({DB},{workspaceId:'storage-w1',source:'sync',category,errorCode,httpStatus,message:'save timing'});
 }
 const insert=DB.raw.prepare("INSERT INTO buyer_research_jobs(id,workspace_id,requested_by,session_hash,domain,context_key,input_json,status,last_error,diagnostic_json) VALUES(?,'storage-w1','storage-owner','hash','example.dk','ctx','{}','needs_review',?,?)");
 for(const code of ['free_discovery_finished','provider_unavailable','credit_limit','unexpected-private-value']){
  insert.run(code,'',JSON.stringify([{code,reason:'private diagnostic'}]));
 }
 insert.run('error','workspace_records_full','[]');
 const snapshot=await ownerErrorsSnapshot(DB,{workspaceId:'storage-w1'});
 assert.deepEqual(snapshot.unavailableSources,[]);
 const notices=snapshot.notices;
 assert.equal(notices.reduce((n,g)=>n+g.count,0),6);
 assert.equal(snapshot.totals.notices,6);
 assert.equal(snapshot.totals.errors,4); // seeded research + key check, 413, review with explicit error
 assert.equal(snapshot.totals.byCategory.save_size,1);
 assert.equal(snapshot.totals.byCategory.buyer_run_failed,1);
 assert.ok(snapshot.groups.some(g=>g.category==='buyer_run_failed'&&g.latestMessage==='workspace_records_full'));
 assert.ok(snapshot.groups.some(g=>g.category==='save_size'&&/failed|rejected/i.test(g.fixSteps)));
 assert.ok(notices.some(g=>g.category==='save_size'&&/transfer/i.test(g.fixSteps)));
 assert.ok(notices.some(g=>g.category==='slow_save'&&/timing/i.test(g.fixSteps)));
 assert.ok(notices.some(g=>g.category==='buyer_review'&&g.code==='needs_review'&&g.latestMessage));
 assert.ok(notices.some(g=>g.code==='provider_unavailable'&&/provider/i.test(g.latestMessage)));
 assert.ok(notices.some(g=>g.code==='credit_limit'&&/allowance/i.test(g.latestMessage)));
 assert.ok(notices.every(g=>!g.fixSteps.includes('A research run failed')));
 assert.doesNotMatch(JSON.stringify(snapshot),/unexpected-private-value|private diagnostic/);
 assert.equal((await ownerErrorsSnapshot(DB,{workspaceId:'storage-w2'})).notices.length,0);
 const env={DB,SUPERVISOR_REPORT_TOKEN:'t'.repeat(40)};
 const summary=await (await handleAccessRoute(new Request('https://app.test/api/access/errors?days=7',{headers:{'X-Report-Token':env.SUPERVISOR_REPORT_TOKEN}}),env,{})).json();
 assert.equal(summary.errors,undefined);
 assert.equal(summary.totals.notices,6);
 assert.ok(summary.notices.every(g=>g.count>0&&!('diagnostic_json' in g)));
});
