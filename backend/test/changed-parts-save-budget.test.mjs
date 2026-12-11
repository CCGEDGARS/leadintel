import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {step7Fixture} from './step7-journey-fixture.mjs';
import {loadPlaywright,sessionToken} from './step5-journey-fixture.mjs';
// Edgars, 11 Dec: a save must cost what changed, never the whole workspace.
// Through the real browser save path and the real server: one company edit in
// a multi-megabyte workspace must upload under 100 KB and be stored exactly.
const EDIT_BUDGET=100*1024;
test('one company edit in a big workspace uploads under 100 KB',{timeout:180000},async t=>{
 let chromium;try{({chromium}=await loadPlaywright());await fs.access(process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium');}catch(e){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw e;t.skip('Chromium unavailable');return;}
 const f=await step7Fixture({activated:true}),browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});t.after(async()=>{await browser.close();await f.close();});
 const c=await browser.newContext({viewport:{width:1400,height:1000}});await c.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);await c.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort());
 const p=await c.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(30000);
 await p.goto(f.origin+'/customer/');await p.waitForFunction(()=>window.LeadIntelServerBridge?.ready&&window.LeadIntelWorkspacePatch);await p.waitForLoadState('networkidle');
 const puts=()=>f.calls.filter(x=>x.path==='/api/customer/state'&&x.method==='PUT');
 const settle=async()=>{for(let i=0;i<20&&await p.evaluate(()=>LeadIntelWorkspacePersistence.hasUnsavedChanges());i++){await p.evaluate(()=>LeadIntelWorkspacePersistence.saveWorkspace());await p.waitForTimeout(150);}};
 await settle();
 // Grow the workspace to ~3 MB of researched companies (Ercon's is 8.7 MB).
 await p.evaluate(()=>{const key='leadintel_customer_v2_discovery',d=JSON.parse(localStorage.getItem(key));d.companyMentions=Array.from({length:600},(_,i)=>({id:'m'+i,company:'Company '+i,domain:`co${i}.example`,score:50,evidence:Array.from({length:5},(_,k)=>({url:`https://co${i}.example/p${k}`,quote:`Fact ${i}-${k} `.repeat(70)}))}));localStorage.setItem(key,JSON.stringify(d));});
 await settle();
 const grown=puts().at(-1);
 assert.ok(grown?.bytes>200*1024,'the grown workspace reached the server');
 const sizeBefore=f.calls.length;
 // One edit: a single company's score and one new fact.
 await p.evaluate(()=>{const key='leadintel_customer_v2_discovery',d=JSON.parse(localStorage.getItem(key));d.companyMentions[321].score=93;d.companyMentions[321].evidence.push({url:'https://co321.example/news',quote:'New order'});localStorage.setItem(key,JSON.stringify(d));});
 await settle();
 const edit=puts().filter((x,i,list)=>f.calls.indexOf(x)>=sizeBefore);
 console.log('changed-parts budget: grown save',Math.round(grown.bytes/1024),'KB; edit saves',edit.map(x=>Math.round(x.bytes/1024)+' KB'+(x.patch?' (changes only)':' (full)')).join(', '));
 assert.equal(edit.length,1,'one edit is one upload');
 assert.equal(edit[0].patch,true,'the edit was sent as changed parts');
 assert.ok(edit[0].bytes<EDIT_BUDGET,`one edit uploaded ${edit[0].bytes} bytes (budget ${EDIT_BUDGET})`);
 assert.equal(edit[0].status,200);
 // The server rebuilt exactly the browser's workspace.
 const stored=await p.evaluate(async()=>{const id=LeadIntelServerBridge.workspace.id,r=await fetch('/api/customer/state?workspace_id='+encodeURIComponent(id),{credentials:'include'});const body=await r.json();const d=LeadIntelStateBudget.restoreFromSync(body.payload).discovery;return {score:d.companyMentions?.[321]?.score,facts:d.companyMentions?.[321]?.evidence?.length,count:d.companyMentions?.length};});
 assert.deepEqual(stored,{score:93,facts:6,count:600});
 assert.deepEqual(errors,[]);
});
