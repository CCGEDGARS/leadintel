import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// 11 Dec 2026: "Check my workspace" lists leftovers, removes one only after the user confirms, and restores it.
const read=name=>fs.readFileSync(new URL(`../${name}`,import.meta.url),'utf8');
const source=read('copilot-ui.js'),api=read('copilot-api.js');

test('the API module reads and fixes workspace health, workspace scoped',()=>{
  assert.match(api,/export function getWorkspaceHealth\(\)\{return requestCopilot\('\/api\/copilot\/workspace-health'/);
  assert.match(api,/export function fixWorkspaceHealth\(body\)\{return requestCopilot\('\/api\/copilot\/workspace-health',\{method:'POST'/);
});

const ITEM={key:'company_list:l1',severity:'fix',title:'Company list that found no companies',detail:'DK list · 2026-11-24',actions:[{action:'archive',kind:'company_list',id:'l1',label:'Remove (restorable 30 days)'}]};
async function mount({confirm=true,canFix=true}={}){
  const {JSDOM}=await import('jsdom');const dom=new JSDOM('<button id="leadintel-copilot-entry"></button>');
  const prior={window:globalThis.window,document:globalThis.document};globalThis.window=dom.window;globalThis.document=dom.window.document;
  dom.window.LeadIntelServerBridge={workspace:{id:'w1'}};dom.window.LeadIntelWorkspacePersistence={isExplicitlySaved:()=>true,hasUnsavedChanges:()=>false};
  const asked=[];dom.window.LeadIntelDialogs={confirm:async(message)=>{asked.push(message);return confirm;}};
  const mod=await import(`data:text/javascript;base64,${Buffer.from(source+'\n//health-test-'+Math.random()).toString('base64')}`);
  const state={items:[{key:'storage',severity:'ok',title:'Storage 4.5 MB of 100 MB (4%)',detail:'Plenty of room.',actions:[]},ITEM],archived:[]};const calls=[];
  const report=()=>({health:{summary:state.items.some(i=>i.actions.length)?'1 item can be cleaned up.':'Nothing to clean up.',items:state.items,archived:state.archived},canFix});
  const apiStub={
    bootstrapCopilot:async()=>({ai:{configured:true},latestConversation:null,memories:[],reminders_due:[]}),
    listCopilotMemories:async()=>({memories:[]}),listCopilotConversations:async()=>({conversations:[]}),getCopilotConversation:async()=>({messages:[]}),
    getWorkspaceHealth:async()=>report(),
    fixWorkspaceHealth:async body=>{calls.push(body);if(body.action==='archive'){state.items=state.items.filter(i=>i.key!==ITEM.key);state.archived=[{id:'a1',kind:'company_list',label:ITEM.detail,archived_at:'2026-12-11 20:30:00'}];}else{state.items.push(ITEM);state.archived=[];}return report();}
  };
  const panel=await mod.openCopilot({context:{currentCopilotScreenContext:()=>({step:4})},api:apiStub});
  await new Promise(resolve=>setImmediate(resolve));
  return {panel,calls,asked,restore:()=>{globalThis.window=prior.window;globalThis.document=prior.document;dom.window.close();}};
}
const tick=()=>new Promise(resolve=>setTimeout(resolve,5));

test('Check workspace opens the report; Remove asks first, then Restore brings it back',async()=>{
  const {panel,calls,asked,restore}=await mount();
  try{
    const health=panel.querySelector('[data-copilot-health]');assert.equal(health.hidden,true);
    panel.querySelector('[data-copilot-action="health"]').click();await tick();
    assert.equal(health.hidden,false);assert.match(health.textContent,/Storage 4\.5 MB/);assert.match(health.textContent,/1 item can be cleaned up/);
    health.querySelector('[data-copilot-health-fix="l1"]').click();await tick();
    assert.equal(asked.length,1);assert.match(asked[0],/restored here for 30 days/);
    assert.deepEqual(calls[0],{action:'archive',kind:'company_list',id:'l1'});
    assert.match(health.textContent,/Removed in the last 30 days/);
    health.querySelector('[data-copilot-health-restore="a1"]').click();await tick();
    assert.equal(calls[1].action,'restore');assert.equal(calls[1].id,'a1');assert.ok(health.querySelector('[data-copilot-health-fix="l1"]'));
    assert.equal(panel.querySelector('[data-copilot-memories]').hidden,true,'memories panel untouched');
  }finally{restore();}
});

test('declining the confirmation removes nothing, and members who cannot fix see no buttons',async()=>{
  let m=await mount({confirm:false});
  try{m.panel.querySelector('[data-copilot-action="health"]').click();await tick();m.panel.querySelector('[data-copilot-health-fix="l1"]').click();await tick();assert.equal(m.calls.length,0);}finally{m.restore();}
  m=await mount({canFix:false});
  try{m.panel.querySelector('[data-copilot-action="health"]').click();await tick();assert.equal(m.panel.querySelector('[data-copilot-health-fix]'),null);}finally{m.restore();}
});
