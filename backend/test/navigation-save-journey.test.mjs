import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {step7Fixture} from './step7-journey-fixture.mjs';
import {loadPlaywright,sessionToken} from './step5-journey-fixture.mjs';
test('sidebar viewing stays clean without workspace writes; real edits save and survive reload',{timeout:120000},async t=>{
 let chromium;try{({chromium}=await loadPlaywright());await fs.access(process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium');}catch(e){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw e;t.skip('Chromium unavailable');return;}
 const f=await step7Fixture({activated:true}),browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});t.after(async()=>{await browser.close();await f.close();});
 const c=await browser.newContext();await c.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);await c.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort());
 // "stage N must stay clean" flaked on CI runners only (latest: run 48668527750,
 // 10 Dec). Record every local write so a dirty flag names its writer.
 await c.addInitScript(()=>{window.__writeTrail=[];const previous=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(String(key).startsWith('leadintel_')&&this.getItem(key)!==value&&window.__writeTrail.length<40)window.__writeTrail.push({key,at:Date.now(),stack:String(new Error().stack).split('\n').slice(2,6).join(' | ')});return previous.call(this,key,value);};});
 const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(15000);
 await p.goto(f.origin+'/customer/');await p.waitForFunction(()=>window.LeadIntelServerBridge?.ready&&window.LeadIntelCustomerNavigation&&window.LeadIntelJourney);await p.waitForLoadState('networkidle');assert.equal(await p.evaluate(()=>LeadIntelWorkspacePersistence.saveWorkspace()),true);
 // Boot work can still be writing on a loaded runner. Settle it before the
 // navigation claim; the writes()/version/deepEqual checks below still prove
 // navigation itself uploads nothing.
 for(let i=0;i<20&&await p.evaluate(()=>LeadIntelWorkspacePersistence.hasUnsavedChanges());i++){const trail=await p.evaluate(()=>window.__writeTrail.splice(0));console.log('navigation-save-journey: boot left unsaved changes before the loop; writers:',JSON.stringify(trail));await p.evaluate(()=>LeadIntelWorkspacePersistence.saveWorkspace());await p.waitForTimeout(150);}
 await p.evaluate(()=>{window.__writeTrail.length=0;});
 const before=await f.getState(),writes=()=>f.calls.filter(x=>x.path==='/api/customer/state'&&x.method==='PUT').length,initialWrites=writes();
 for(const stage of [1,2,3,4,5,6,7,1,2,3]){
  await p.locator('[data-workflow-stage="'+stage+'"] strong').click();
  await p.waitForFunction(n=>document.querySelector('[data-workflow-stage="'+n+'"]')?.classList.contains('active'),stage);
  await p.waitForTimeout(120);
  if(await p.evaluate(()=>LeadIntelWorkspacePersistence.hasUnsavedChanges()))assert.fail('stage '+stage+' must stay clean; local writers since the loop began: '+JSON.stringify(await p.evaluate(()=>window.__writeTrail)));assert.equal(await p.locator('#save-workspace').isDisabled(),true,'Save is disabled after stage '+stage);assert.equal(await p.locator('#topbar-save').isVisible(),false,'toolbar stays saved after stage '+stage);
 }
 await p.locator('[data-workflow-stage="3"] [data-sidebar-expand]').click();await p.locator('[data-workflow-stage="3"] [data-sidebar-expand]').click();
 await p.locator('[data-workflow-stage="4"] strong').click();await p.locator('[data-cl="new"]').click();await p.waitForSelector('#company-list-form');await p.locator('#company-list-form [name="markets"]').fill('Sweden');await p.locator('#company-list-form [name="preset"]').selectOption('50');assert.equal(await p.evaluate(()=>LeadIntelWorkspacePersistence.hasUnsavedChanges()),false,'list setup controls do not change workspace data');
 await p.waitForTimeout(2600);assert.equal(writes(),initialWrites,'navigation must not upload a workspace');const after=await f.getState();assert.equal(after.version,before.version);assert.deepEqual(after.payload.main.market,before.payload.main.market,'navigation preserves approved Strategy');assert.deepEqual(after.payload.outreach,before.payload.outreach,'navigation preserves message drafts');
 await p.locator('[data-workflow-stage="1"] strong').click();await p.locator('#company-website').fill('https://proposed.example/');await p.waitForFunction(()=>window.LeadIntelWorkspacePersistence.hasUnsavedChanges());assert.equal(await p.locator('#save-workspace').isDisabled(),false);await p.locator('#topbar-save').click();await p.waitForFunction(()=>!LeadIntelWorkspacePersistence.hasUnsavedChanges()&&!LeadIntelServerBridge.isWorkspaceSaving());assert.ok(writes()>initialWrites);assert.equal((await f.getState()).payload.main.setupWebsiteDraft,'https://proposed.example/');
 await p.reload();await p.waitForFunction(()=>window.LeadIntelServerBridge?.ready&&window.LeadIntelCustomerNavigation);await p.waitForLoadState('networkidle');assert.match(await p.locator('#company-website').inputValue(),/^(https:\/\/)?proposed\.example\/?$/);assert.deepEqual(errors,[]);
});
test('Companies opened by a step link before the sidebar mounted it restores saved results without a page error',{timeout:120000},async t=>{
 let chromium;try{({chromium}=await loadPlaywright());await fs.access(process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium');}catch(e){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw e;t.skip('Chromium unavailable');return;}
 const f=await step7Fixture({activated:true}),browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});t.after(async()=>{await browser.close();await f.close();});
 const s=await f.getState();s.payload.main.step=2;s.payload.meta.discovery.activeJourneyStage=2;s.payload.meta.discovery.visibleStep=2;await f.replace(s.payload,s.version);
 const c=await browser.newContext();await c.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);await c.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort());const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(15000);
 await p.goto(f.origin+'/customer/');await p.waitForFunction(()=>window.LeadIntelServerBridge?.ready&&LeadIntelServerBridge.session?.authenticated&&window.LeadIntelCustomerNavigation);await p.waitForLoadState('networkidle');
 // The process map and step links dispatch leadintel:open-module; this used to read discovery.pipeline before Companies was mounted.
 await p.evaluate(()=>window.dispatchEvent(new CustomEvent('leadintel:open-module',{detail:{step:5,journeyStage:4}})));
 await p.waitForFunction(()=>document.querySelector('#step-5.active'));await p.waitForTimeout(600);
 assert.deepEqual(errors,[]);assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('leadintel_customer_v2_discovery_meta')||'{}').visibleStep),5,'the open handler ran to the end');
});
test('Escape closes the Customers and Preferred sources dialogs and returns focus to the opener',{timeout:120000},async t=>{
 let chromium;try{({chromium}=await loadPlaywright());await fs.access(process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium');}catch(e){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw e;t.skip('Chromium unavailable');return;}
 const f=await step7Fixture({activated:true}),browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});t.after(async()=>{await browser.close();await f.close();});
 const s=await f.getState();s.payload.main.step=2;s.payload.meta.discovery.activeJourneyStage=2;s.payload.meta.discovery.visibleStep=2;await f.replace(s.payload,s.version);
 const c=await browser.newContext();await c.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);await c.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort());const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(15000);
 await p.goto(f.origin+'/customer/');await p.waitForFunction(()=>window.LeadIntelServerBridge?.ready&&LeadIntelServerBridge.session?.authenticated);await p.waitForLoadState('networkidle');
 const opener=p.locator('#step-2 .step-guidance-customers');await opener.waitFor();await opener.focus();await opener.click();
 await p.waitForFunction(()=>document.getElementById('reference-customer-modal')?.hidden===false);
 await p.keyboard.press('Escape');await p.waitForFunction(()=>document.getElementById('reference-customer-modal')?.hidden===true);
 assert.equal(await p.evaluate(()=>document.activeElement?.classList.contains('step-guidance-customers')),true,'focus returns to Add Customers');
 await p.evaluate(()=>{const b=document.createElement('button');b.id='sources-opener';b.setAttribute('data-open-intelligence-sources','');document.querySelector('#step-2').append(b);b.focus();b.click();});
 await p.waitForFunction(()=>document.getElementById('intelligence-sources-modal')?.hidden===false);
 await p.keyboard.press('Escape');await p.waitForFunction(()=>document.getElementById('intelligence-sources-modal')?.hidden===true);
 assert.equal(await p.evaluate(()=>document.activeElement?.id),'sources-opener');assert.deepEqual(errors,[]);
});
// 24 Dec, edgars-latvia: "Build company list" showed "Loading the list criteria…" for 25-40 s because it
// waited for an upload of the Companies section. The form reads only Profile and Strategy from the server.
test('Build company list opens while a Companies change is still being saved, and waits when Profile is unsaved',{timeout:120000},async t=>{
 let chromium;try{({chromium}=await loadPlaywright());await fs.access(process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium');}catch(e){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw e;t.skip('Chromium unavailable');return;}
 const f=await step7Fixture({activated:true}),browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});t.after(async()=>{await browser.close();await f.close();});
 const c=await browser.newContext();await c.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);
 // Every workspace upload is held until the test lets it go, as a slow save would be.
 // Held only after boot has settled: boot itself can upload on a loaded runner, and a held upload never lets the network go idle.
 let held=[],hold=false,optionReads=0;const release=()=>{hold=false;for(const go of held.splice(0))go();};
 await c.route('**/*',async r=>{const q=r.request();if(new URL(q.url()).origin!==f.origin)return r.abort();if(q.method()==='GET'&&/\/api\/company-lists\?.*options=1/.test(q.url()))optionReads++;if(hold&&q.method()==='PUT'&&new URL(q.url()).pathname==='/api/customer/state')await new Promise(go=>held.push(go));return r.continue();});
 const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(15000);
 await p.goto(f.origin+'/customer/');await p.waitForFunction(()=>window.LeadIntelServerBridge?.ready&&window.LeadIntelCustomerNavigation&&window.LeadIntelJourney);await p.waitForLoadState('networkidle');
 for(let i=0;i<20;i++){await p.evaluate(()=>LeadIntelWorkspacePersistence.saveWorkspace());await p.waitForTimeout(150);if(!await p.evaluate(()=>LeadIntelWorkspacePersistence.hasUnsavedChanges()))break;}hold=true;
 await p.locator('[data-workflow-stage="4"] strong').click();await p.waitForSelector('[data-cl="new"]');
 const puts=()=>f.calls.filter(x=>x.path==='/api/customer/state'&&x.method==='PUT').length,before=puts();
 // A change in the Companies section only, then its automatic save, which stays on its way.
 await p.evaluate(()=>{const key='leadintel_customer_v2_discovery',value=JSON.parse(localStorage.getItem(key));value.selectedProspects[0].people[0].keptAt='2026-12-24T10:00:00.000Z';value.selectedProspects[0].people[0].kept=true;localStorage.setItem(key,JSON.stringify(value));window.dispatchEvent(new CustomEvent('leadintel:workspace-dirty'));});
 await p.waitForFunction(()=>LeadIntelServerBridge.isWorkspaceSaving(),null,{timeout:10000});
 assert.equal(await p.evaluate(()=>LeadIntelWorkspacePersistence.hasUnsavedChanges()),true);
 const started=Date.now();await p.locator('[data-cl="new"]').click();await p.waitForSelector('#company-list-form',{timeout:5000});
 assert.ok(Date.now()-started<5000,'the form does not wait for the Companies upload');assert.equal(await p.evaluate(()=>LeadIntelServerBridge.isWorkspaceSaving()),true,'that upload is still on its way');assert.equal(puts(),before,'and has not reached the server');
 release();await p.waitForFunction(()=>!LeadIntelWorkspacePersistence.hasUnsavedChanges()&&!LeadIntelServerBridge.isWorkspaceSaving());assert.equal((await f.getState()).payload.discovery.selectedProspects[0].people[0].keptAt,'2026-12-24T10:00:00.000Z','the Companies change is saved all the same');
 // A Profile change the server does not hold yet: the criteria would be stale, so the form waits for the save.
 hold=true;await p.locator('[data-cl="lists"]').click().catch(()=>{});
 await p.evaluate(()=>{const key='leadintel_customer_v2_state',value=JSON.parse(localStorage.getItem(key));value.answers.delivery_approach='Changed delivery approach, not yet saved.';localStorage.setItem(key,JSON.stringify(value));window.dispatchEvent(new CustomEvent('leadintel:workspace-dirty'));});
 assert.equal(await p.evaluate(()=>LeadIntelWorkspacePersistence.sectionsAcknowledged(['leadintel_customer_v2_state'])),false);
 const readsBefore=optionReads;
 await p.evaluate(()=>document.querySelector('[data-cl="new"]').click());await p.waitForTimeout(1500);
 assert.equal(await p.evaluate(()=>LeadIntelServerBridge.isWorkspaceSaving()),true,'the Profile save is on its way and the form waits for it');
 const formDuringSave=optionReads!==readsBefore;
 release();await p.waitForFunction(()=>!LeadIntelServerBridge.isWorkspaceSaving()&&document.querySelector('#company-list-form'));
 assert.equal((await f.getState()).payload.main.answers.delivery_approach,'Changed delivery approach, not yet saved.');assert.equal(formDuringSave,false,'the criteria were not read while the server did not hold the Profile change');for(let i=0;i<100&&optionReads===readsBefore;i++)await p.waitForTimeout(100);assert.equal(optionReads,readsBefore+1,'and read once the save landed');assert.deepEqual(errors,[]);
});

test('the saved Companies section is read and normalised once while the page starts, not once per page check',{timeout:120000},async t=>{
 let chromium;try{({chromium}=await loadPlaywright());await fs.access(process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium');}catch(e){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw e;t.skip('Chromium unavailable');return;}
 const f=await step7Fixture({activated:true}),browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});t.after(async()=>{await browser.close();await f.close();});
 const c=await browser.newContext();await c.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);
 await c.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort());
 // Count full normalisations of the saved section that a load asked for, by the caller on the stack.
 await c.addInitScript(()=>{window.__sectionLoads=[];let real;const counter=run=>function counted(...args){const stack=String(new Error().stack);if(/\bloadDiscovery\b/.test(stack))window.__sectionLoads.push(/discoveryQualityContext/.test(stack)?'page check':/ensureDiscoveryMounted/.test(stack)?'mount':'other');return run.apply(this,args);};
  // Recovering an interrupted search normalises the section itself, so either entry point is one reading.
  Object.defineProperty(window,'LeadIntelDiscovery',{configurable:true,get(){return real;},set(api){const counted={normalizeDiscoveryState:counter(api.normalizeDiscoveryState),recoverInterruptedDiscoveryState:counter(api.recoverInterruptedDiscoveryState)};real=Object.isFrozen(api)?Object.freeze({...api,...counted}):Object.assign(api,counted);}});});
 const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(30000);
 const ready=async()=>{await p.waitForFunction(()=>window.LeadIntelServerBridge?.ready&&window.LeadIntelCustomerNavigation&&window.LeadIntelJourney&&window.LeadIntelDiscoveryUI);await p.waitForLoadState('networkidle');};
 await p.goto(f.origin+'/customer/');await ready();
 await p.locator('[data-workflow-stage="4"] strong').click();await p.waitForSelector('[data-cl="new"]');
 for(let i=0;i<20;i++){await p.evaluate(()=>LeadIntelWorkspacePersistence.saveWorkspace());await p.waitForTimeout(150);if(!await p.evaluate(()=>LeadIntelWorkspacePersistence.hasUnsavedChanges()))break;}
 // The returning visit: the page restores itself on Companies, as it does for a user who left it there.
 await p.reload();await ready();await p.waitForSelector('[data-cl="new"]');
 const loads=await p.evaluate(()=>window.__sectionLoads);
 assert.equal(loads.length,1,'one read of the saved section, got: '+loads.join(', '));
 assert.equal(await p.evaluate(()=>LeadIntelWorkspacePersistence.hasUnsavedChanges()),false,'and the page start leaves nothing to save');
 assert.deepEqual(errors,[]);
});
