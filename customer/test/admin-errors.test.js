import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// Owner error dashboard (owner request, 2026-12-10): the platform administrator sees every
// recorded failure from every customer workspace on /admin/, grouped by error type with a
// suggested fix. The server enforces the admin gate (/api/access/errors); this page only renders.
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','..');
const read=(...parts)=>fs.readFileSync(path.join(root,...parts),'utf8');
const escaped=value=>String(value).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

test('the errors card ships on the admin page, loads its module with a version token and is proven by release integrity',()=>{
  const html=read('admin','index.html');
  assert.match(html,/Errors across all workspaces/);
  assert.match(html,/id="owner-errors"/);
  assert.match(html,/<script defer src="errors\.js\?v=\d{8}-v\d+"><\/script>/);
  const config=JSON.parse(read('release-integrity.config.json'));
  const smoke=id=>config.smokeChecks.find(item=>item.id===id);
  const gate=smoke('owner-errors-private');assert.ok(gate);assert.equal(gate.url,'/api/access/errors');assert.equal(gate.status,401);
  const script=smoke('owner-errors-script');assert.ok(script);assert.equal(script.url,'/admin/errors.js');
  const source=read('admin','errors.js');
  for(const marker of script.contains)assert.match(source,new RegExp(escaped(marker)),marker);
  for(const forbidden of [/\bconfirm\(/,/\balert\(/,/\bprompt\(/])assert.doesNotMatch(source,forbidden);
});

const SNAPSHOT={
  version:'20261210-owner-errors-v1',
  generatedAt:'2026-12-10T09:00:00.000Z',
  window:{since:'2026-12-03T09:00:00.000Z',days:7,maxRowsPerSource:500},
  totals:{errors:3,groups:2,byCategory:{provider_quota:2,run_failed:1},byWorkspace:{'ercon-dk':2,'other-ws':1}},
  groups:[
    {category:'provider_quota',code:'provider.credit_exhausted',workspaceId:'ercon-dk',step:'Providers',count:2,lastAt:'2026-12-10T08:00:00.000Z',latestMessage:'firecrawl',fixSteps:'The customer’s provider credits are exhausted.'},
    {category:'run_failed',code:'PROVIDER_TIMEOUT',workspaceId:'other-ws',step:'Research',count:1,lastAt:'2026-12-09T18:00:00.000Z',latestMessage:'Run timed out',fixSteps:'A research run failed.'}
  ],
  errors:[],
  unavailableSources:['monitoring']
};

async function mount(respond){
  const {JSDOM}=await import('jsdom');
  const dom=new JSDOM(read('admin','index.html'),{url:'https://example.test/admin/'});
  const win=dom.window;const calls=[];
  win.fetch=async(url,options={})=>{
    calls.push({url:String(url),credentials:options.credentials});
    if(String(url).startsWith('/api/access/errors')){
      if(respond)return respond(String(url));
      // A scoped request answers with only that workspace, as the server does.
      const scoped=String(url).includes('workspace=');
      const payload=scoped?{...SNAPSHOT,totals:{...SNAPSHOT.totals,byWorkspace:{'ercon-dk':2}},groups:[SNAPSHOT.groups[0]]}:SNAPSHOT;
      return {status:200,ok:true,async json(){return payload;}};
    }
    return {status:404,ok:false,async json(){return {error:'unknown '+url};}};
  };
  // Load the module without LeadIntelAdmin so its auto-init stays off, then open the card
  // directly — the same call the admin gate makes once it reveals the page.
  new Function('window','document','fetch',read('admin','errors.js'))(win,win.document,win.fetch);
  assert.ok(win.LeadIntelOwnerErrors,'errors.js must export LeadIntelOwnerErrors');
  await win.LeadIntelOwnerErrors.open(win.document.getElementById('owner-errors'));
  return {win,doc:win.document,calls};
}

test('an administrator sees grouped errors with workspace, count and the suggested fix, and can filter by workspace',async()=>{
  const {doc,calls}=await mount();
  const rows=[...doc.querySelectorAll('#errors-table tbody tr')];
  assert.equal(rows.length,2);
  const first=rows[0].textContent;
  assert.match(first,/provider_quota/);
  assert.match(first,/ercon-dk/);
  assert.match(first,/Providers/);
  assert.match(first,/credits are exhausted/);
  assert.match(doc.getElementById('errors-totals').textContent,/3 errors in 2 groups/);
  // Unavailable sources are named, never hidden as "no errors".
  assert.match(doc.getElementById('errors-coverage').textContent,/monitoring/);
  // The workspace filter is fed from the snapshot and re-queries scoped.
  const select=doc.getElementById('errors-workspace');
  assert.deepEqual([...select.options].map(option=>option.value),['','ercon-dk','other-ws']);
  select.value='ercon-dk';
  select.dispatchEvent(new (doc.defaultView.Event)('change'));
  await new Promise(resolve=>setTimeout(resolve,0));
  const scoped=calls.filter(call=>call.url.includes('workspace=ercon-dk'));
  assert.ok(scoped.length>0,'filter change must request the scoped snapshot');
  assert.ok(calls.filter(call=>call.url.startsWith('/api/access/errors')).every(call=>call.credentials==='include'));
  // The scoped response names one workspace; the selector must keep every choice and the selection.
  assert.deepEqual([...select.options].map(option=>option.value),['','ercon-dk','other-ws']);
  assert.equal(select.value,'ercon-dk');
});

test('notices do not imply failure, incomplete data never implies success and filters cannot leak stale rows',async t=>{
  const partial={...SNAPSHOT,totals:{errors:0,notices:0,byWorkspace:{}},groups:[]};
  const notice={...partial,unavailableSources:[],totals:{...partial.totals,notices:1},notices:[{category:'save_size',workspaceId:'only-notice',count:1,step:'Workspace sync'}]};
  const response=data=>({ok:true,json:async()=>data});
  const {win,doc}=await mount(url=>{
    if(url.includes('workspace='))throw Error('Offline');
    return response(url.includes('days=30')?partial:notice);
  });
  t.after(()=>win.close());
  const get=id=>doc.getElementById('errors-'+id);
  const change=async(id,value)=>{
    get(id).value=value;
    get(id).dispatchEvent(new win.Event('change'));
    assert.equal(get('table').querySelectorAll('tbody tr').length,0);
    await new Promise(resolve=>setTimeout(resolve,0));
  };
  assert.equal(get('totals').textContent,'1 notice');
  assert.match(get('table').textContent,/Notice · save_size/);
  assert.equal(get('empty').hidden,true);
  assert.equal(get('workspace').options[1].value,'only-notice');
  await change('workspace','only-notice');
  assert.match(get('totals').textContent,/Offline/);
  assert.equal(get('empty').hidden,true);
  assert.doesNotMatch(get('table').textContent,/save_size/);
  await change('workspace','');
  await change('days','30');
  assert.match(get('totals').textContent,/Partial results/);
  assert.match(get('coverage').textContent,/monitoring/);
  assert.equal(get('empty').hidden,true);
});

// Owner request, 26 Dec 2026: the table confused anyone who saw the admin page, so it is internal now.
// The normal admin page shows no error card and asks the server for nothing; only /admin/?errors opens it.
async function adminPage(address){
  const {JSDOM}=await import('jsdom');
  const dom=new JSDOM(read('admin','index.html'),{url:address});
  const win=dom.window;const calls=[];
  win.fetch=async url=>{calls.push(String(url));return {status:200,ok:true,async json(){return SNAPSHOT;}};};
  win.document.getElementById('admin-app').hidden=false;
  win.LeadIntelAdmin={ready:Promise.resolve()};
  await new Function('window','document','fetch',read('admin','errors.js').replace('(async function(){','return (async function(){'))(win,win.document,win.fetch);
  return {win,doc:win.document,calls};
}

test('the normal admin page keeps the error table hidden and does not ask for it',async t=>{
  assert.match(read('admin','index.html'),/<section class="admin-card" id="errors" hidden>/);
  assert.doesNotMatch(read('admin','index.html'),/href="[^"]*\?errors/);
  const {win,doc,calls}=await adminPage('https://example.test/admin/');
  t.after(()=>win.close());
  assert.equal(doc.getElementById('errors').hidden,true);
  assert.equal(doc.querySelectorAll('#errors-table').length,0);
  assert.deepEqual(calls,[]);
});

test('the internal address /admin/?errors opens the same table for an administrator',async t=>{
  const {win,doc,calls}=await adminPage('https://example.test/admin/?errors');
  t.after(()=>win.close());
  assert.equal(doc.getElementById('errors').hidden,false);
  assert.equal(doc.querySelectorAll('#errors-table tbody tr').length,2);
  assert.ok(calls.some(url=>url.startsWith('/api/access/errors')));
});
