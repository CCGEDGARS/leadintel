const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {JSDOM}=require('jsdom');
const OLD='1'.repeat(40),NEW='2'.repeat(40);
function harness(){
 const dom=new JSDOM(`<meta name="leadintel-release" content="${OLD}"><input id="draft" value="My unfinished message">`,{url:'https://leadintel.ccgroup.lv/customer/?tab=settings#profile'});
 const listeners={},calls=[],navigation=[],context={document:dom.window.document,location:{href:dom.window.location.href,assign:url=>navigation.push(url)},URL,AbortSignal,fetch:async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>({service:'leadintel-customer',commit:NEW})};},addEventListener:(event,fn)=>{listeners[event]=fn;},setInterval:()=>1,setTimeout,clearTimeout};
 vm.createContext(context);vm.runInContext(fs.readFileSync(require.resolve('../release-freshness.js'),'utf8'),context);
 return {dom,context,listeners,calls,navigation,api:context.LeadIntelReleaseFreshness};
}
test('an older loaded page detects a release change without discarding drafts or reloading automatically',async t=>{
 const h=harness();t.after(()=>h.dom.window.close());await h.api.check();assert.equal(h.calls[0].options.cache,'no-store');assert.ok(new URL(h.calls[0].url).searchParams.has('check'));
 assert.match(h.dom.window.document.querySelector('#leadintel-release-notice').textContent,/Update available/);assert.equal(h.navigation.length,0);assert.equal(h.dom.window.document.querySelector('#draft').value,'My unfinished message');assert.equal(typeof h.listeners.focus,'function');assert.equal(typeof h.listeners.pageshow,'function');
});
test('update saves dirty workspace before cache-busted navigation and preserves page URL context',async t=>{
 const h=harness();t.after(()=>h.dom.window.close());await h.api.check();let dirty=true,saves=0;
 h.context.LeadIntelWorkspacePersistence={hasUnsavedChanges:()=>dirty,saveWorkspace:async options=>{assert.equal(options.automatic,true);saves++;dirty=false;return true;}};
 assert.equal(await h.api.update(),true);assert.equal(saves,1);const url=new URL(h.navigation[0]);assert.equal(url.searchParams.get('release'),NEW);assert.equal(url.searchParams.get('tab'),'settings');assert.equal(url.hash,'#profile');
});
test('failed save or fresh edits during save hold refresh and preserve local input',async t=>{
 const h=harness();t.after(()=>h.dom.window.close());await h.api.check();
 for(const saved of [false,true]){h.context.LeadIntelWorkspacePersistence={hasUnsavedChanges:()=>true,saveWorkspace:async()=>saved};assert.equal(await h.api.update(),false);assert.equal(h.navigation.length,0);}
 assert.match(h.dom.window.document.querySelector('#leadintel-release-notice').textContent,/Save your changes/);assert.equal(h.dom.window.document.querySelector('#draft').value,'My unfinished message');
});
test('unchanged, invalid, unavailable and out-of-order release replies do not trigger a false update',async t=>{
 const h=harness();t.after(()=>h.dom.window.close());
 for(const data of [{service:'leadintel-customer',commit:OLD},{service:'other-app',commit:NEW},{service:'leadintel-customer',commit:'bad'}]){h.context.fetch=async()=>({ok:true,json:async()=>data});await h.api.check();assert.equal(h.dom.window.document.querySelector('#leadintel-release-notice'),null);}
 h.context.fetch=async()=>{throw Error('offline');};await h.api.check();assert.equal(h.navigation.length,0);
 let resolve;h.context.fetch=()=>new Promise(done=>resolve=done);const pending=h.api.check();await h.api.check();resolve({ok:true,json:async()=>({service:'leadintel-customer',commit:NEW})});await pending;assert.equal(h.dom.window.document.querySelectorAll('#leadintel-release-notice').length,1);
});
test('a clean hydrated workspace still waits for explicit Update now',async t=>{
 const h=harness();t.after(()=>h.dom.window.close());
 h.context.LeadIntelWorkspacePersistence={hasUnsavedChanges:()=>false};
 await h.api.check();assert.equal(h.navigation.length,0);await h.api.update();assert.equal(h.navigation.length,1);assert.equal(new URL(h.navigation[0]).searchParams.get('release'),NEW);
});
test('automatic freshness defers during edits, dirty state and dialogs, still waits for explicit update after synchronization',async t=>{
 const h=harness();t.after(()=>h.dom.window.close());let dirty=true;
 h.context.LeadIntelWorkspacePersistence={hasUnsavedChanges:()=>dirty};
 await h.api.check();assert.equal(h.navigation.length,0);dirty=false;
 const input=h.dom.window.document.querySelector('#draft');input.focus();await h.api.check();assert.equal(h.navigation.length,0);input.blur();
 const dialog=h.dom.window.document.createElement('dialog');dialog.open=true;h.dom.window.document.body.append(dialog);await h.api.check();assert.equal(h.navigation.length,0);dialog.remove();
 assert.equal(typeof h.listeners['leadintel:server-synced'],'function');await h.listeners['leadintel:server-synced']();assert.equal(h.navigation.length,0);
});
test('freshness waits for message generation and ignores hidden busy placeholders',async t=>{
 const h=harness();t.after(()=>h.dom.window.close());h.context.LeadIntelWorkspacePersistence={hasUnsavedChanges:()=>false};
 const busy=h.dom.window.document.createElement('section');busy.setAttribute('aria-busy','true');h.dom.window.document.body.append(busy);
 await h.api.check();assert.equal(h.navigation.length,0);busy.hidden=true;await h.api.check();assert.equal(h.navigation.length,0);
});
test('an open settings drawer defers refresh even with no focused input; hidden dialogs do not',async t=>{
 const h=harness();t.after(()=>h.dom.window.close());h.context.LeadIntelWorkspacePersistence={hasUnsavedChanges:()=>false};
 const drawer=h.dom.window.document.createElement('aside');drawer.setAttribute('role','dialog');h.dom.window.document.body.append(drawer);
 await h.api.check();assert.equal(h.navigation.length,0);drawer.hidden=true;await h.api.check();assert.equal(h.navigation.length,0);
});

test('explicit updates checkpoint live editor text before saving workspace and block on recovery failure',async t=>{
 const h=harness();t.after(()=>h.dom.window.close());await h.api.check();const events=[];
 h.context.LeadIntelWorkspacePersistence={hasUnsavedChanges:()=>false};
 h.context.LeadIntelMessageDraftRecovery={beforeUpdate:()=>{events.push('checkpoint');return false}};
 assert.equal(await h.api.update(),false);assert.equal(h.navigation.length,0);
 h.context.LeadIntelMessageDraftRecovery.beforeUpdate=()=>{events.push('checkpoint');return true};assert.equal(await h.api.update(),true);assert.equal(events.length,2);assert.equal(h.navigation.length,1);
});

test('a release that names its backend commit is offered only once the Worker reports that exact release (audit 7 Dec 2026, finding 7)',async t=>{
 const h=harness();t.after(()=>h.dom.window.close());const BACKEND='3'.repeat(40);let worker='4'.repeat(40),healthCalls=0;
 h.context.fetch=async url=>{if(String(url).includes('/api/health')){healthCalls++;return {ok:true,json:async()=>({status:'ok',release_sha:worker})};}return {ok:true,json:async()=>({service:'leadintel-customer',commit:NEW,backend_commit:BACKEND})};};
 assert.equal(await h.api.check(),false);assert.equal(h.dom.window.document.querySelector('#leadintel-release-notice'),null,'old Worker: no update offered yet');
 h.context.fetch=(fetch=>async url=>String(url).includes('/api/health')?{ok:false,json:async()=>({})}:fetch(url))(h.context.fetch);assert.equal(await h.api.check(),false,'unreachable health: no offer');
 h.context.fetch=async url=>{if(String(url).includes('/api/health')){healthCalls++;return {ok:true,json:async()=>({status:'ok',release_sha:worker})};}return {ok:true,json:async()=>({service:'leadintel-customer',commit:NEW,backend_commit:BACKEND})};};
 worker=BACKEND;assert.equal(await h.api.check(),true);assert.match(h.dom.window.document.querySelector('#leadintel-release-notice').textContent,/Update available/);assert.ok(healthCalls>=2);
});

test('a sync conflict no longer deadlocks the update: navigation proceeds with local changes kept in the browser',async t=>{
 const h=harness();t.after(()=>h.dom.window.close());await h.api.check();
 // Conflict: automatic save is refused, yet the update must not be blocked,
 // because the conflict fix may be in the update itself and local work
 // survives the navigation in browser storage.
 h.context.LeadIntelServerBridge={conflict:true};
 h.context.LeadIntelWorkspacePersistence={hasUnsavedChanges:()=>true,saveWorkspace:async()=>false};
 assert.equal(await h.api.update(),true);
 assert.equal(new URL(h.navigation[0]).searchParams.get('release'),NEW);
 // Without a conflict, a failed save still blocks the update as before.
 const h2=harness();t.after(()=>h2.dom.window.close());await h2.api.check();
 h2.context.LeadIntelServerBridge={conflict:false};
 h2.context.LeadIntelWorkspacePersistence={hasUnsavedChanges:()=>true,saveWorkspace:async()=>false};
 assert.equal(await h2.api.update(),false);assert.equal(h2.navigation.length,0);
});

test('the exact incoming frontend commit also satisfies the Worker gate when redeployed after its last backend-changing commit',async t=>{
 const h=harness();t.after(()=>h.dom.window.close());
 const BACKEND='3'.repeat(40),UNRELATED='4'.repeat(40);
 let worker=UNRELATED, status='ok';
 h.context.fetch=async url=>({ok:true,json:async()=>String(url).includes('/api/health')?{service:'leadintel-api',status,release_sha:worker}:{service:'leadintel-customer',commit:NEW,backend_commit:BACKEND}});
 assert.equal(await h.api.check(),false,'unrelated releases are not accepted');
 worker=NEW;status='unavailable';assert.equal(await h.api.check(),false,'health status must still be ok');
 status='ok';assert.equal(await h.api.check(),true,'the same application SHA is proven on both surfaces');
 assert.equal(h.navigation.length,0,'the user still confirms reload');
});

test('the update accepts an intermediate frontend-only SHA explicitly verified by the release build',async t=>{
 const h=harness();t.after(()=>h.dom.window.close());
 const required='3'.repeat(40),compatible='4'.repeat(40),unknown='5'.repeat(40);
 let worker=unknown,safeCommits=[compatible];
 h.context.fetch=async url=>({ok:true,json:async()=>String(url).includes('/api/health')?{status:'ok',release_sha:worker}:{service:'leadintel-customer',commit:NEW,backend_commit:required,compatible_backend_commits:safeCommits}});
 assert.equal(await h.api.check(),false,'did not accept another Worker merely because health is ok');
 worker=compatible;
 safeCommits=Array(65).fill(compatible);assert.equal(await h.api.check(),false,'malformed manifest provenance cannot authorize an intermediate SHA');
 safeCommits=[compatible];assert.equal(await h.api.check(),true);
 assert.equal(h.navigation.length,0);
});
