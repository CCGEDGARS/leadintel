import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {step7Fixture} from './step7-journey-fixture.mjs';
import {loadPlaywright,sessionToken} from './step5-journey-fixture.mjs';
// View-only controls (tabs, expanders, disclosure summaries, sidebar) change
// what is on screen, never business data. Each one must leave the workspace
// clean: a click that marks it dirty uploads the whole workspace.
const VIEW_ONLY=['[role="tab"]','details > summary','button[aria-expanded]','[data-sidebar-expand]'].join(',');
test('view-only clicks on every page never mark the workspace dirty',{timeout:240000},async t=>{
 let chromium;try{({chromium}=await loadPlaywright());await fs.access(process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium');}catch(e){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw e;t.skip('Chromium unavailable');return;}
 const f=await step7Fixture({activated:true}),browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});t.after(async()=>{await browser.close();await f.close();});
 const c=await browser.newContext({viewport:{width:1400,height:1000}});await c.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);await c.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort());
 await c.addInitScript(()=>{window.__writeTrail=[];const previous=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(String(key).startsWith('leadintel_customer_v2_')&&this.getItem(key)!==value&&window.__writeTrail.length<80)window.__writeTrail.push({key,stack:String(new Error().stack).split('\n').slice(2,6).map(s=>s.trim().replace(/\?[^:]*/,'')).join(' < ')});return previous.call(this,key,value);};});
 const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(15000);
 await p.goto(f.origin+'/customer/');await p.waitForFunction(()=>window.LeadIntelServerBridge?.ready&&window.LeadIntelCustomerNavigation&&window.LeadIntelJourney);await p.waitForLoadState('networkidle');
 for(let i=0;i<20&&await p.evaluate(()=>LeadIntelWorkspacePersistence.hasUnsavedChanges());i++){await p.evaluate(()=>LeadIntelWorkspacePersistence.saveWorkspace());await p.waitForTimeout(150);}
 const puts=()=>f.calls.filter(x=>x.path==='/api/customer/state'&&x.method==='PUT').length,startPuts=puts();
 const offenders=[];let clicked=0;
 for(const stage of [1,2,3,4,5,6,7]){
  await p.locator('[data-workflow-stage="'+stage+'"] strong').click();await p.waitForTimeout(250);
  const count=await p.locator(VIEW_ONLY).count();
  for(let i=0;i<count&&i<60;i++){
   const el=p.locator(VIEW_ONLY).nth(i);
   if(!await el.isVisible().catch(()=>false)||await el.isDisabled().catch(()=>true))continue;
   const label=await el.evaluate(n=>(n.id?'#'+n.id+' ':'')+(n.getAttribute('aria-label')||n.textContent||'').trim().replace(/\s+/g,' ').slice(0,60));
   await p.evaluate(()=>{window.__writeTrail.length=0;});const putsBefore=puts();
   await el.click({timeout:3000}).catch(()=>null);clicked++;await p.waitForTimeout(120);
   // A view click that opened a dialog is closed again so the walk can continue.
   await p.keyboard.press('Escape').catch(()=>null);
   // A save that already finished clears the dirty flag, so count uploads too.
   if(puts()!==putsBefore||await p.evaluate(()=>LeadIntelWorkspacePersistence.hasUnsavedChanges())){
    offenders.push({stage,label,writers:await p.evaluate(()=>window.__writeTrail.slice(0,4))});
    await p.evaluate(()=>LeadIntelWorkspacePersistence.saveWorkspace());await p.waitForTimeout(150);
   }
  }
 }
 await p.waitForTimeout(2600);
 console.log('view-click-save-audit: clicked',clicked,'controls; dirty after',offenders.length,'; uploads',puts()-startPuts);
 if(offenders.length)console.log('view-click-save-audit offenders:',JSON.stringify(offenders,null,1));
 assert.equal(await p.evaluate(()=>LeadIntelWorkspacePersistence.hasUnsavedChanges()),false,'workspace still clean after the settling wait');
 assert.ok(clicked>=10,'the audit reached view controls on the pages ('+clicked+')');
 assert.deepEqual(offenders,[],'view-only clicks must not mark the workspace dirty');
 assert.equal(puts()-startPuts,0,'view-only clicks uploaded the workspace, including after the settling wait');
 assert.deepEqual(errors,[]);
});
