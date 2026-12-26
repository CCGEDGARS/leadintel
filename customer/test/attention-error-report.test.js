const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
function runtime(){
 const w=new JSDOM('<button id="workspace-attention"><em data-attention-summary></em><b data-attention-count></b></button>',{url:'https://workspace.example',runScripts:'outside-only'}).window;
 const sent=[];w.fetch=(url,init)=>{sent.push({url,init,body:JSON.parse(init.body)});return Promise.resolve({ok:true});};
 w.setInterval=()=>0;w.LeadIntelServerBridge={workspace:{id:'w1'}};w.LeadIntelWorkspacePersistence={hasMeaningfulWorkspaceData:()=>false,hasUnsavedChanges:()=>false};
 for(const file of ['attention-centre-model.js','attention-centre.js'])w.eval(fs.readFileSync(require.resolve('../'+file),'utf8'));
 w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
 const incident=error=>{const event=new w.Event('unhandledrejection');event.reason=error;w.dispatchEvent(event);};
 return {w,incident,sent};
}
test('a browser error is reported once to the owner error log with message, code and request path only',()=>{
 const r=runtime();try{
  r.incident(Object.assign(new TypeError('Buyer card renderer failed'),{code:'render',requestPath:'/api/crm/companies'}));
  r.incident(Object.assign(new TypeError('Buyer card renderer failed'),{code:'render',requestPath:'/api/crm/companies'}));
  assert.equal(r.sent.length,1);
  assert.equal(r.sent[0].url,'/api/client-errors?workspace_id=w1');
  assert.equal(r.sent[0].init.method,'POST');assert.equal(r.sent[0].init.credentials,'include');
  assert.deepEqual(Object.keys(r.sent[0].body).sort(),['code','message','path']);
  assert.match(r.sent[0].body.message,/Buyer card renderer failed/);
 }finally{r.w.close();}
});
test('transient network errors are not reported and a page load sends at most five reports',()=>{
 const r=runtime();try{
  r.incident(Object.assign(new Error('CRM request timed out'),{code:'request_timeout',transient:true}));
  assert.equal(r.sent.length,0);
  for(let i=0;i<8;i++)r.incident(new Error('Failure '+i));
  assert.equal(r.sent.length,5);
 }finally{r.w.close();}
});
test('a failing report never raises another incident',async()=>{
 const r=runtime();try{
  r.w.fetch=()=>Promise.reject(new Error('offline'));
  r.incident(new Error('Unknown page failure'));
  await new Promise(resolve=>setTimeout(resolve,10));
  r.w.LeadIntelAttention.refresh();
  assert.equal(r.w.LeadIntelAttention.list().filter(item=>item.target.type==='runtime').length,1);
 }finally{r.w.close();}
});
test('a save that fails for good reaches the owner error log as a fixed sentence, never the error text',()=>{
 const r=runtime();try{
  r.w.LeadIntelAttention.reportSaveFailure('limit',{});
  r.w.LeadIntelAttention.reportSaveFailure('limit',{});
  r.w.LeadIntelAttention.reportSaveFailure('failed',{status:422,code:'invalid_state',message:'anna@example.com token=abc'});
  assert.equal(r.sent.length,2);
  assert.deepEqual(r.sent[0].body,{message:'Workspace save failed: over the browser transfer limit',code:'save_over_limit',path:'/api/customer/state'});
  assert.deepEqual(r.sent[1].body,{message:'Workspace save failed (HTTP 422) invalid_state',code:'save_failed',path:'/api/customer/state'});
  assert.equal(r.w.LeadIntelAttention.list().filter(item=>item.target.type==='runtime').length,0);
 }finally{r.w.close();}
});
test('the save path reports an over-limit or refused save, and neither a conflict nor a network fault',()=>{
 const source=fs.readFileSync(require.resolve('../workspace-persistence.js'),'utf8');
 const line=source.split('\n').find(text=>text.includes('reportSaveFailure'));
 assert.ok(line);
 const labels=['Sync conflict · keep your local changes','Sync timed out · retry save','Workspace exceeds sync limit · data preserved','Could not reach LeadIntel · retry save','Sync failed · retry save'];
 for(const label of labels)assert.ok(line.includes(label),label);
 const gate=/exceeds sync limit|^Sync failed/;
 assert.deepEqual(labels.filter(label=>gate.test(label)),['Workspace exceeds sync limit · data preserved','Sync failed · retry save']);
 assert.ok(line.includes('if(/exceeds sync limit|^Sync failed/.test(saveError))'));
});
test('a full browser reaches the owner error log once per state',()=>{
 const r=runtime();try{
  for(const state of ['near','full','full','ok'])r.w.dispatchEvent(new r.w.CustomEvent('leadintel:browser-storage',{detail:{state}}));
  assert.deepEqual(r.sent.map(item=>item.body.code),['browser_storage_near_limit','save_browser_full']);
 }finally{r.w.close();}
});
