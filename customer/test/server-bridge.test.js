const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const bridge=fs.readFileSync(path.join(__dirname,'..','server-bridge.js'),'utf8');
test('workspace save failures preserve structured HTTP diagnostics without object coercion',()=>{
 const start=bridge.indexOf('function workspaceSaveFailure(');assert.ok(start>=0);
 const rest=bridge.slice(start),end=rest.indexOf('\n  async function saveNow(');assert.ok(end>0);
 const failure=new Function(rest.slice(0,end)+'\nreturn workspaceSaveFailure;')();
 const tooLarge=failure({status:413},{error:{code:'413',message:'Request Entity Too Large'}});
 assert.match(tooLarge.message,/transfer limit.*local changes.*preserved/i);assert.equal(tooLarge.status,413);assert.equal(tooLarge.code,'413');assert.equal(tooLarge.requestPath,'/api/customer/state');assert.doesNotMatch(tooLarge.message,/\[object Object\]/);
 assert.equal(failure({status:507},{error:'Storage is full',code:'WORKSPACE_STORAGE_FULL'}).message,'Storage is full');
 assert.equal(failure({status:502},{error:{message:'Service temporarily unavailable',code:'backend_unavailable'}}).message,'Service temporarily unavailable');
 assert.match(failure({status:500},{error:{unexpected:true}}).message,/Workspace save failed.*500/);
 assert.match(bridge,/throw workspaceSaveFailure\(response,result\)/);
});

test('server bridge knows all Customer V2 storage namespaces and API base',()=>{
  for(const key of ['leadintel_customer_v2_state','leadintel_customer_v2_discovery','leadintel_customer_v2_outreach','leadintel_customer_v2_delivery','leadintel_customer_v2_discovery_meta'])assert.match(bridge,new RegExp(key));
  assert.match(bridge,/https:\/\/leadintel-api\.edgars-7e7\.workers\.dev/);
});

test('startup requests /api/workspaces beside /api/session and applies it only once the session is authenticated',()=>{
  const init=bridge.slice(bridge.indexOf('async function init()'),bridge.indexOf('function runWorkspaceSave'));
  const prefetchAt=init.indexOf('const workspacesEarly=prefetchWorkspaces();'),sessionAt=init.indexOf('await fetchSession();');
  assert.ok(prefetchAt>=0&&sessionAt>prefetchAt,'the workspaces request starts before the session answer arrives');
  assert.ok(init.indexOf('bridge.workspaces=early.workspaces')>init.indexOf("if(!bridge.session?.authenticated){"),'workspaces are applied only on the authenticated path');
  assert.doesNotMatch(init,/await fetchWorkspaces\(\)/);
  assert.match(bridge,/function prefetchWorkspaces\(\)\{return bootstrapRead\('\/api\/workspaces',validWorkspaces\)\.then\(\(\{payload\}\)=>\(\{workspaces:payload\.workspaces\}\),error=>\(\{error\}\)\);\}/);
});

test('server bridge supports Google sign in and versioned workspace state',()=>{
  assert.match(bridge,/\/api\/auth\/google\/start/);assert.match(bridge,/\/api\/session/);assert.match(bridge,/\/api\/workspaces/);assert.match(bridge,/\/api\/customer\/state/);assert.match(bridge,/version:bridge\.stateVersion/);assert.match(bridge,/response\.status===409/);
});

test('server bridge makes authenticated server state authoritative and preserves local fallback',()=>{
  assert.match(bridge,/applyPayload\(state\.payload\)/);assert.match(bridge,/Local workspace · Sign in to sync/);assert.match(bridge,/Synced to LeadIntel/);assert.match(bridge,/hasLocalData\(\)/);
});

test('server bridge exposes Gmail server actions without browser token storage',()=>{
  for(const pathPart of ['gmail/status','gmail/start','gmail/disconnect','gmail/send','gmail/sync'])assert.match(bridge,new RegExp(pathPart.replace('/','\\/')));
  assert.doesNotMatch(bridge,/access_token\s*=|refresh_token\s*=|localStorage\.setItem\([^\n]*token/i);
});

test('server bridge exposes CRM-native Apollo enrichment without exposing Apollo credentials',()=>{
  assert.match(bridge,/enrichCrmContact/);
  assert.match(bridge,/\/enrich-contact/);
  assert.match(bridge,/person_id/);
  assert.match(bridge,/phone_lookup/);
  assert.match(bridge,/allow_personal_email/);
  assert.doesNotMatch(bridge,/APOLLO_API_KEY|X-Api-Key/);
});

test('server bridge routes buyer search through workspace-authenticated Apollo integration',()=>{
  assert.match(bridge,/searchApolloPeople/);
  assert.match(bridge,/\/api\/integrations\/services\/apollo\/people-search/);
  assert.match(bridge,/searchApolloPeople\(payload,options=\{\}\)/);
});

test('customer entry point cache-busts the changed buyer-search scripts',()=>{
  const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
  assert.match(html,/server-bridge\.js\?v=20260925-apollo-buyer-search-v1/);
  assert.match(html,/discovery-ui\.js\?v=20260930-contact-suppression-v1/);
});

test('dirty local state survives reload and is retried before reporting synced',()=>{
  assert.match(bridge,/DIRTY_KEY/);
  assert.match(bridge,/localStorage\.setItem\(DIRTY_KEY/);
  assert.match(bridge,/localStorage\.removeItem\(DIRTY_KEY/);
  assert.match(bridge,/hasDirtyLocalState\(\)/);
  assert.match(bridge,/if\(hasDirtyLocalState\(\)\).*scheduleSave\(\)/s);
});

test('workspace switching is blocked while the active workspace has unsynced local state',()=>{
  assert.match(bridge,/async function selectWorkspace\(id\).*hasDirtyLocalState\(\)/s);
  assert.match(bridge,/Finish syncing before switching workspaces/);
});

test('version conflicts expose explicit keep-local and use-server recovery actions',()=>{
  assert.match(bridge,/resolveConflictKeepLocal/);
  assert.match(bridge,/resolveConflictUseServer/);
  assert.match(bridge,/Use server version/);
  assert.match(bridge,/Keep my local changes/);
  assert.match(bridge,/conflictState/);
});

test('signed-out edits retain workspace and server-version provenance for safe reconciliation after sign-in',()=>{
  assert.match(bridge,/VERSION_KEY/);
  assert.match(bridge,/rememberServerVersion/);
  assert.match(bridge,/readRememberedVersion/);
  assert.doesNotMatch(bridge,/function markDirtyLocalState\(\)\{if\(!bridge\.workspace\)return/);
  assert.match(bridge,/localStorage\.getItem\(WORKSPACE_KEY\)/);
});

test('server account escaping uses a complete HTML quote entity',()=>{
  assert.match(bridge,/&quot;/);
});

test('workspace switching clears the shared customer cache before loading another workspace',()=>{
  assert.match(bridge,/clearCustomerCache/);
  assert.match(bridge,/async function selectWorkspace\(id\).*clearCustomerCache\(\).*localStorage\.setItem\(WORKSPACE_KEY,id\)/s);
});
test('server bridge applies a hard deadline to every backend request',()=>{
  assert.match(bridge,/const API_REQUEST_TIMEOUT_MS=15000/);
  assert.match(bridge,/controller\.abort\(new DOMException\('LeadIntel request timed out','TimeoutError'\)\)/);
  assert.match(bridge,/signal:controller\.signal/);
  assert.match(bridge,/LeadIntel server request timed out/);
  assert.match(bridge,/clearTimeout\(timeout\)/);
});

test('a failed startup read names what failed: HTTP status and path, or the error name and path when no answer came (2026-10-26)',async()=>{
  // Source contract (release smoke keeps the retry loop) …
  assert.match(bridge,/async function bootstrapRead\(path,valid,\{allowUnauthorized=false,timeoutMs\}=\{\}\)\{\n\s*const requestPath=String\(path\)\.split\('\?'\)\[0\];/);
  assert.match(bridge,/code:'startup_http_'\+response\.status,requestPath,phase:'request',status:response\.status/);
  assert.match(bridge,/throw startupFailure\(cause,requestPath\)/);
  assert.match(bridge,/function startupFailure\(cause,requestPath\)/);
  // … and the behaviour, with the function lifted out of the bridge and a stubbed api().
  const src=bridge.slice(bridge.indexOf('async function bootstrapRead('),bridge.indexOf('async function fetchSession()'));
  const make=api=>new Function('api','root',src+'\nreturn bootstrapRead;')(api,{});
  await assert.rejects(make(async()=>({response:{ok:false,status:429},payload:{}}))('/api/workspaces?x=1',()=>true),error=>error.code==='startup_http_429'&&error.requestPath==='/api/workspaces'&&error.phase==='request'&&error.status===429&&/HTTP 429 on \/api\/workspaces/.test(error.message));
  await assert.rejects(make(async()=>({response:{ok:false,status:409},payload:{}}))('/api/customer/state?workspace_id=w1',()=>true),error=>error.code==='startup_http_409'&&error.requestPath==='/api/customer/state');
  let calls=0;const offline=make(async()=>{calls++;throw new TypeError('Failed to fetch');});
  await assert.rejects(offline('/api/session',()=>true),error=>error.code==='startup_typeerror'&&error.requestPath==='/api/session'&&error.phase==='request');
  assert.equal(calls,3,'a network failure is retried three times before it is reported');
  await assert.rejects(make(async()=>{throw Object.assign(new Error('timed out'),{code:'request_timeout',requestPath:'/api/session',phase:'request'});})('/api/session',()=>true),error=>error.code==='request_timeout','an error that already carries a code keeps it');
  const ok=await make(async()=>({response:{ok:true,status:200},payload:{workspaces:[]}}))('/api/workspaces',()=>true);
  assert.equal(ok.response.status,200);
});

test('returning to a tab refreshes a stale clean workspace and reconciles dirty changes at once (2026-12-10)',async()=>{
  assert.match(bridge,/document\.addEventListener\('visibilitychange',\(\)=>\{if\(document\.visibilityState==='hidden'\)\{workspaceHiddenAt=Date\.now\(\);return;\}void refreshWorkspaceOnReturn\(\)\.catch\(\(\)=>\{\}\);\}\);/);
  const start=bridge.indexOf('let lastReturnFreshnessCheck=0');
  const end=bridge.indexOf("document.addEventListener('visibilitychange'");
  assert.ok(start>=0&&end>start);
  const src=bridge.slice(start,end);
  const make=({ready=true,conflict=false,resolving=false,dirty=false,hiddenMinutes=30,tasks=[],fresh}={})=>{
    const calls={saves:0,reloads:0,checks:0};
    let clock=hiddenMinutes*60000;
    const doc={visibilityState:'visible'};
    const run=new Function('document','bridge','hasDirtyLocalState','scheduleSave','workspaceFreshness','location','root','Date',src+'\nworkspaceHiddenAt='+(hiddenMinutes?0:'Date.now()')+';if('+hiddenMinutes+')workspaceHiddenAt=0.000001;return refreshWorkspaceOnReturn;')(
      doc,
      {ready,session:{authenticated:true},workspace:{id:'w'},conflict,resolvingSync:resolving},
      ()=>dirty,
      ()=>{calls.saves++;},
      async()=>{calls.checks++;return fresh;},
      {reload(){calls.reloads++;}},
      {LeadIntelTaskCentre:{list:()=>tasks}},
      {now:()=>clock}
    );
    return {run,calls,doc,advance:ms=>{clock+=ms;}};
  };
  // A clean tab stale after a long absence rehydrates.
  const stale=make({fresh:{checked:true,stale:true}});
  await stale.run();assert.deepEqual(stale.calls,{saves:0,reloads:1,checks:1});
  // The check is throttled: an immediate second return does nothing.
  await stale.run();assert.deepEqual(stale.calls,{saves:0,reloads:1,checks:1});
  // A current workspace is left alone.
  const current=make({fresh:{checked:true,stale:false}});
  await current.run();assert.deepEqual(current.calls,{saves:0,reloads:0,checks:1});
  // Unsaved local changes reconcile through the normal save path instead of reloading.
  const dirty=make({dirty:true});
  await dirty.run();assert.deepEqual(dirty.calls,{saves:1,reloads:0,checks:0});
  // A short tab switch never reloads: typed drafts and in-flight scans live only in the page.
  const quick=make({hiddenMinutes:0,fresh:{checked:true,stale:true}});
  await quick.run();assert.deepEqual(quick.calls,{saves:0,reloads:0,checks:0});
  // Running or queued background tasks defer the refresh.
  const busy=make({tasks:[{status:'running'}],fresh:{checked:true,stale:true}});
  await busy.run();assert.deepEqual(busy.calls,{saves:0,reloads:0,checks:0});
  // Open conflicts and unready sessions never act.
  for(const quiet of [make({conflict:true}),make({resolving:true}),make({ready:false})]){
    await quiet.run();assert.deepEqual(quiet.calls,{saves:0,reloads:0,checks:0});
  }
});

test('a single-member workspace auto-resolves a conflict once per server version; shared workspaces never do',()=>{
 const start=bridge.indexOf('const autoResolveAttempts');assert.ok(start>=0);
 const rest=bridge.slice(start),end=rest.indexOf('\n  async function enterConflict(');assert.ok(end>0);
 const scope={workspaces:[{id:'w',member_count:1},{id:'shared',member_count:3}],workspace:{id:'w'}};
 const eligible=new Function('bridge',rest.slice(0,end)+'\nreturn autoResolveEligible;')(scope);
 assert.equal(eligible({version:7}),true,'first conflict on a single-member workspace auto-resolves');
 assert.equal(eligible({version:7}),false,'the same server version is attempted only once');
 assert.equal(eligible({version:8}),true,'a new server version gets one fresh attempt');
 scope.workspace={id:'shared'};
 assert.equal(eligible({version:7}),false,'a workspace with other members never auto-resolves');
 scope.workspace={id:'unknown'};
 assert.equal(eligible({version:7}),false,'an unknown member count never auto-resolves');
 // The conflict path starts the automatic keep-local resolution and keeps the manual card as fallback.
 const conflictBlock=bridge.slice(bridge.indexOf('async function enterConflict('),bridge.indexOf('async function init('));
 assert.match(conflictBlock,/autoResolveEligible\(bridge\.conflictState\)/);
 assert.match(conflictBlock,/resolveConflictKeepLocal\(\)/);
});

test('the save diagnostic carries the server reason with secrets redacted',()=>{
 const persistence=fs.readFileSync(path.join(__dirname,'..','workspace-persistence.js'),'utf8');
 const start=persistence.indexOf('function persistenceDiagnostic(');assert.ok(start>=0);
 const rest=persistence.slice(start),end=rest.indexOf('\n  function persistenceLabel(');assert.ok(end>0);
 const diagnostic=new Function(rest.slice(0,end)+'\nreturn persistenceDiagnostic;')();
 const detail=diagnostic(Object.assign(new Error('Invalid customer state: approved template originals changed'),{status:400,code:'workspace_http_400'}));
 assert.match(detail,/HTTP 400/);
 assert.match(detail,/Invalid customer state: approved template originals changed/);
 assert.doesNotMatch(diagnostic(new Error('failed api_key=sk-12345 token: abc')),/sk-12345|abc/);
});

test('large-workspace deadlines: the state save PUT and full-state GET get budgets under the 45s save pipeline',()=>{
 assert.match(bridge,/const SAVE_PUT_TIMEOUT_MS=40000;/,'save PUT deadline is 40s');
 assert.match(bridge,/const STATE_READ_TIMEOUT_MS=30000;/,'state read deadline is 30s');
 // Both stay under workspace-persistence's SAVE_REQUEST_TIMEOUT_MS (45s), so the
 // request's own timeout fires first with the path-specific message.
 const persistence=fs.readFileSync(path.join(__dirname,'..','workspace-persistence.js'),'utf8');
 assert.match(persistence,/const SAVE_REQUEST_TIMEOUT_MS=45000;/);
 // The PUT that uploads the workspace carries the longer deadline.
 assert.match(bridge,/method:'PUT',timeoutMs:SAVE_PUT_TIMEOUT_MS,body:JSON\.stringify\(payload\),leadintelSaveIntent/);
 // The hydrate/full-state read passes its deadline through bootstrapRead to api().
 assert.match(bridge,/\{timeoutMs:STATE_READ_TIMEOUT_MS\}/);
 assert.match(bridge,/async function bootstrapRead\(path,valid,\{allowUnauthorized=false,timeoutMs\}=\{\}\)/);
 assert.match(bridge,/await api\(path,timeoutMs\?\{timeoutMs\}:\{\}\);/);
 // api() itself honors deadlines up to 60s, so 40s is not clamped away.
 assert.match(bridge,/Math\.max\(1000,Math\.min\(60000,Number\(timeoutMs\)\|\|API_REQUEST_TIMEOUT_MS\)\)/);
});
