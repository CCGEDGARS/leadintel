// Errors across all workspaces (platform administrators only). The server decides who may read
// this (/api/access/errors re-checks PLATFORM_ADMIN_EMAILS on every request); this page only renders.
// Data shown is sanitised server-side: no API keys, no provider bodies, no customer content.
(async function(){
 'use strict';
 async function open(host){
  host.innerHTML=`          <div class="admin-errors-controls">
            <label>Window<select id="errors-days"><option value="1">Last 24 hours</option><option value="7" selected>Last 7 days</option><option value="30">Last 30 days</option></select></label>
            <label>Workspace<select id="errors-workspace"><option value="">All workspaces</option></select></label>
            <button id="errors-reload" type="button" class="admin-btn">Reload</button>
          </div>
          <p id="errors-totals" class="admin-status" role="status" aria-live="polite"></p>
          <div class="admin-scroll"><table id="errors-table">
            <thead><tr><th>Last seen (UTC)</th><th>Type</th><th>Workspace</th><th>Step</th><th>Count</th><th>Latest detail</th><th>Next step</th></tr></thead>
            <tbody></tbody>
          </table></div>
          <p class="admin-empty" id="errors-empty" hidden>No errors recorded in this window.</p>
          <p id="errors-coverage" class="admin-status"></p>`;
  const element=id=>host.querySelector('#errors-'+id);
  const status=element('totals');
  let requestNumber=0;
  function cell(content,className){const td=document.createElement('td');if(className)td.className=className;td.textContent=content==null?'':String(content);return td;}
  function render(data,scopedWorkspace){
    const body=host.querySelector('#errors-table tbody');body.replaceChildren();
    const groups=Array.isArray(data.groups)?data.groups:[];
    const notices=Array.isArray(data.notices)?data.notices:[];
    const unavailable=Array.isArray(data.unavailableSources)?data.unavailableSources:[];
    for(const group of [...groups,...notices]){
      const tr=document.createElement('tr');
      tr.append(
        cell(String(group.lastAt||'').slice(0,16).replace('T',' ')),
        cell((notices.includes(group)?'Notice · ':'')+group.category+(group.code&&group.code!==group.category?' · '+group.code:'')),
        cell(group.workspaceId||'platform','muted'),
        cell(group.step||''),
        cell(group.count),
        cell(group.latestMessage||'','muted'),
        cell(group.fixSteps||'','muted'));
      body.append(tr);
    }
    element('empty').hidden=Boolean(groups.length||notices.length||unavailable.length);
    const totals=data.totals||{};
    const byCategory=Object.entries(totals.byCategory||{}).map(([key,count])=>key+' '+count).join(' · ');
    const count=(n,label)=>n+' '+label+(n===1?'':'s');
    const parts=[];
    if(totals.errors)parts.push(count(totals.errors,'error')+' in '+count(totals.groups,'group'));
    if(totals.notices)parts.push(count(totals.notices,'notice'));
    if(byCategory)parts.push(byCategory);
    if(unavailable.length)parts.push('Partial results');
    status.textContent=parts.join(' · ');
    element('coverage').textContent=(data.window?`Bounded sample since ${String(data.window.since||'').slice(0,10)}; counts are minimums within the window.`:'')+(unavailable.length?` Unavailable sources (not proven error-free): ${unavailable.join(', ')}.`:'');
    // Rebuild the workspace choices only from an unfiltered snapshot; a scoped response names
    // one workspace and must not erase the other choices or the active selection.
    if(!scopedWorkspace){
      const select=element('workspace');const chosen=select.value;
      const names=[...new Set([...Object.keys(totals.byWorkspace||{}),...notices.map(g=>g.workspaceId)])].filter(name=>name&&name!=='(platform)').sort();
      const option=(label,value)=>{const out=document.createElement('option');out.textContent=label;out.value=value;return out;};
      select.replaceChildren(option('All workspaces',''),...names.map(name=>option(name,name)));
      if([...select.options].some(item=>item.value===chosen))select.value=chosen;
    }
  }
  async function load(){
    const serial=++requestNumber;
    // Never leave an old workspace's rows under a new filter on failure.
    host.querySelector('#errors-table tbody').replaceChildren();
    element('empty').hidden=true;
    element('coverage').textContent='';
    status.textContent='Loading errors…';
    try{
      const params=new URLSearchParams({days:element('days').value});
      const workspace=element('workspace').value;if(workspace)params.set('workspace',workspace);
      const response=await fetch('/api/access/errors?'+params,{credentials:'include',cache:'no-store'});
      const data=await response.json();
      if(serial!==requestNumber)return;
      if(!response.ok)throw Error(data.error||'Could not load the error log.');
      if(!Array.isArray(data.groups)||!data.totals||!Array.isArray(data.unavailableSources))throw Error('Incomplete error report. Reload to try again.');
      render(data,workspace);
    }catch(error){if(serial===requestNumber)status.textContent=error.message;}
  }
  element('days').addEventListener('change',load);
  element('workspace').addEventListener('change',load);
  element('reload').addEventListener('click',load);
  await load();
 }
 window.LeadIntelOwnerErrors={open};
 // Internal view (owner request, 26 Dec 2026): the card stays hidden and nothing is asked of the server on the
 // normal admin page. It opens only on the address /admin/?errors, which no page links to.
 const asked=()=>new URLSearchParams(window.location?.search||'').has('errors');
 if(window.LeadIntelAdmin&&asked()){
  await window.LeadIntelAdmin.ready;
  if(!document.getElementById('admin-app').hidden){document.getElementById('errors').hidden=false;await open(document.getElementById('owner-errors'));}
 }
})();
