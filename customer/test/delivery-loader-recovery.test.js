const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../outreach-ui.js'),'utf8');
const discovery=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');

function fixture(step=5){
 const tags=[],toasts=[],timers=new Map();
 let serial=0;
 const noop=()=>{};
 const document={
  documentElement:{lang:'en'},
  getElementById:id=>id==='step-7'&&window.LeadIntelDeliveryUI?.ready?{}:null,
  querySelector:selector=>tags.find(tag=>tag.dataset[selector.includes('engine')?'deliveryEngine':'deliveryUi']),
  createElement:()=>Object.assign(new EventTarget(),{dataset:{},remove(){if(this.isConnected)tags.splice(tags.indexOf(this),1);this.isConnected=false;}}),
  body:{appendChild(tag){tag.isConnected=true;tags.push(tag);}}
 };
 const window={document,LeadIntelOutreachUI:{}};
 const ctx={document,window,LANGUAGE_ASSET_VERSION:'fixture',setTimeout(fn,ms){timers.set(++serial,{fn,ms});return serial;},clearTimeout:id=>timers.delete(id),
  withMessageReadSnapshot:start=>start(),mainState:()=>({step}),injectOutreachUI:noop,installMessageStudio:noop,bindOutreach:noop,renderAll:noop,showOutreachStep:noop,toast:msg=>toasts.push(msg),
  ensureDiscoveryMounted:noop,loadOutreachModules:async()=>{},console:{warn:noop}};
 vm.createContext(ctx);
 vm.runInContext(source.slice(source.indexOf('let deliveryModulesReady='),source.indexOf('function studioState(')),ctx);
 vm.runInContext(source.slice(source.indexOf('function initOutreach('),source.indexOf('import ',source.indexOf('function initOutreach('))),ctx);
 vm.runInContext(discovery.slice(discovery.indexOf('window.LeadIntelCampaignModuleLoader='),discovery.indexOf('window.LeadIntelAdditionalContacts?.register(')),ctx);
 const start=source.indexOf('window.LeadIntelOutreachUI.ensureDeliveryReady=');
 if(start!==-1)vm.runInContext(source.slice(start,source.indexOf(';',start)+1),ctx);
 return {window,ctx,tags,timers,toasts,go:s=>{step=s;},tick:()=>new Promise(r=>setImmediate(r)),
  finish(){window.LeadIntelDelivery={};tags.find(t=>t.dataset.deliveryEngine)?.dispatchEvent(new Event('load'));window.LeadIntelDeliveryUI={ready:true};tags.find(t=>t.dataset.deliveryUi)?.dispatchEvent(new Event('load'));},
  timeout(){const deadline=[...timers.values()].find(t=>t.ms===20000);assert.ok(deadline);deadline.fn();}};
}

test('Companies and Buyers never get a retry Add to flow instruction from a passive timeout',async()=>{
 const h=fixture();h.timeout();await h.tick();
 assert.deepEqual(h.toasts,[]);
 assert.equal(h.timers.size,0);
 await h.window.LeadIntelCampaignModuleLoader(6);
 assert.equal(h.timers.size,0);
});

test('direct Delivery navigation retries a failed background load, shares the pending attempt and checks readiness',async()=>{
 const h=fixture();h.tags[0].dispatchEvent(new Event('error'));await h.tick();
 const route=h.window.LeadIntelCampaignModuleLoader(7);
 await h.tick();
 assert.equal(h.tags.length,1);
 const manual=h.ctx.loadDeliveryModules();
 assert.equal(h.tags.length,1);
 h.finish();await Promise.all([route,manual]);
 assert.deepEqual(h.toasts,[]);
 assert.equal(h.timers.size,0);
});

test('a failed direct route gives route guidance and an actual message action keeps its specific retry',async()=>{
 const h=fixture();const route=h.window.LeadIntelCampaignModuleLoader(7);await h.tick();
 h.timeout();await assert.rejects(route,e=>/Delivery/.test(e.message)&&!/Add to flow/.test(e.message));
 assert.deepEqual(h.toasts,[]);
 const manual=h.ctx.loadDeliveryModules();h.timeout();await assert.rejects(manual,/retry Add to flow/);
 assert.equal(h.timers.size,0);
});

test('restoring Delivery shows the correct retry only while that page is still active',async()=>{
 for(const next of [7,5]){
  const h=fixture(7);h.go(next);h.timeout();await h.tick();
  assert.equal(h.toasts.length,next===7?1:0);
  assert.doesNotMatch(h.toasts.join(' '),/Add to flow/);
 }
});

test('a script that finishes without initializing can be retried with a fresh module URL',async()=>{
 const h=fixture();h.window.LeadIntelDelivery={};h.tags[0].dispatchEvent(new Event('load'));
 const broken=h.tags[1];broken.dispatchEvent(new Event('load'));await h.tick();
 const retry=h.ctx.loadDeliveryModules();
 assert.equal(broken.isConnected,false);
 assert.notEqual(h.tags.at(-1).src,broken.src);
 h.finish();await retry;
 assert.equal(h.timers.size,0);
});

test('late engine events cannot start a second UI load or finish a replacement attempt',async()=>{
 const h=fixture(),old=h.tags[0];
 h.timeout();await h.tick();
 const retry=h.ctx.loadDeliveryModules();
 const engine=h.tags[0];
 assert.notEqual(engine,old);
 old.dispatchEvent(new Event('load'));
 assert.deepEqual(h.tags,[engine]);
 h.finish();await retry;
 assert.equal(h.tags.length,2);
 assert.equal(h.timers.size,0);
 assert.equal(typeof h.window.LeadIntelOutreachUI.ensureDeliveryReady,'function');
});
