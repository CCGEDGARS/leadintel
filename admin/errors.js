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
            <thead><tr><th>Last seen</th><th>Type</th><th>Workspace</th><th>Step</th><th>Count</th><th>Latest error</th><th>Suggested fix</th></tr></thead>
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
    for(const group of groups){
      const tr=document.createElement('tr');
      tr.append(
        cell(String(group.lastAt||'').slice(0,16).replace('T',' ')),
        cell(group.category+(group.code&&group.code!==group.category?' · '+group.code:'')),
        cell(group.workspaceId||'platform','muted'),
        cell(group.step||''),
        cell(group.count),
        cell(group.latestMessage||'','muted'),
        cell(group.fixSteps||'','muted'));
      body.append(tr);
    }
    element('empty').hidden=groups.length>0;
    const totals=data.totals||{};
    const byCategory=Object.entries(totals.byCategory||{}).map(([key,count])=>key+' '+count).join(' · ');
    status.textContent=totals.errors?`${totals.errors} errors in ${totals.groups} groups — ${byCategory}`:'';
    const unavailable=Array.isArray(data.unavailableSources)?data.unavailableSources:[];
    element('coverage').textContent=(data.window?`Bounded sample since ${String(data.window.since||'').slice(0,10)}; counts are minimums within the window.`:'')+(unavailable.length?` Unavailable sources (not proven error-free): ${unavailable.join(', ')}.`:'');
    // Rebuild the workspace choices only from an unfiltered snapshot; a scoped response names
    // one workspace and must not erase the other choices or the active selection.
    if(!scopedWorkspace){
      const select=element('workspace');const chosen=select.value;
      const names=Object.keys(totals.byWorkspace||{}).filter(name=>name!=='(platform)').sort();
      const option=(label,value)=>{const out=document.createElement('option');out.textContent=label;out.value=value;return out;};
      select.replaceChildren(option('All workspaces',''),...names.map(name=>option(name,name)));
      if([...select.options].some(item=>item.value===chosen))select.value=chosen;
    }
  }
  async function load(){
    const serial=++requestNumber;
    status.textContent='Loading errors…';
    try{
      const params=new URLSearchParams({days:element('days').value});
      const workspace=element('workspace').value;if(workspace)params.set('workspace',workspace);
      const response=await fetch('/api/access/errors?'+params,{credentials:'include',cache:'no-store'});
      const data=await response.json();
      if(serial!==requestNumber)return;
      if(!response.ok)throw Error(data.error||'Could not load the error log.');
      render(data,workspace);
    }catch(error){if(serial===requestNumber)status.textContent=error.message;}
  }
  element('days').addEventListener('change',load);
  element('workspace').addEventListener('change',load);
  element('reload').addEventListener('click',load);
  await load();
 }
 window.LeadIntelOwnerErrors={open};
 if(window.LeadIntelAdmin){
  await window.LeadIntelAdmin.ready;
  if(!document.getElementById('admin-app').hidden)await open(document.getElementById('owner-errors'));
 }
})();
