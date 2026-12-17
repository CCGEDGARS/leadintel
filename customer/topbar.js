// Top bar (CTO, 2026-10-25): CRM · save status · Workspace status · account menu.
// The server bridge keeps rendering its own account/sync elements; this module reads them (and the workspace
// attention trigger) and presents three controls instead of seven texts. The original buttons stay in the DOM
// and are what the menu items click, so every existing behaviour and test contract is untouched.
(function(root){
  'use strict';
  const doc=root.document;if(!doc)return;
  const text=el=>String(el?.textContent||'').replace(/\s+/g,' ').trim();
  function statusFor(syncText,persistenceText){
    // The persistence layer knows about local edits before the bridge does; its label wins whenever it reports work pending.
    const p=String(persistenceText||'').toUpperCase();
    if(/CONFLICT|FAILED|TIMED OUT|KEPT IN THIS BROWSER/.test(p))return {label:'Needs attention',tone:'attention'};
    if(/UNSAVED|SYNC PENDING/.test(p))return {label:'Unsynced changes',tone:'busy'};
    if(/SAVING/.test(p))return {label:'Saving…',tone:'busy'};
    const t=String(syncText||'').toUpperCase();
    if(/SAVING/.test(t))return {label:'Saving…',tone:'busy'};
    if(/CONFLICT|ERROR|FAILED|OFFLINE|UNAVAILABLE/.test(t))return {label:'Needs attention',tone:'attention'};
    if(/UNSYNCED|NOT SAVED/.test(t))return {label:'Unsynced changes',tone:'busy'};
    if(/SYNCED|SAVED/.test(t))return {label:'Saved',tone:'ok'};
    return {label:'Local only',tone:'busy'};
  }
  // The Admin entry exists only for a platform administrator (CTO decision 2026-10-25): /api/session says so
  // (platform_admin) and every admin route re-checks the list server-side. Everyone else has no such element at all.
  function isPlatformAdmin(){return root.LeadIntelServerBridge?.session?.user?.platform_admin===true;}
  function syncAdminEntry(account){
    const panel=account.querySelector('.account-menu-panel');if(!panel)return;
    const existing=panel.querySelector('[data-topbar-action="admin"]');
    if(!isPlatformAdmin()){existing?.remove();return;}
    if(existing)return;
    const link=doc.createElement('a');link.setAttribute('role','menuitem');link.setAttribute('data-topbar-action','admin');link.href='/admin/';link.textContent='Admin';
    panel.querySelector('[data-topbar-action="settings"]')?.before(link);
  }
  function signedIn(){if(root.LeadIntelServerBridge?.session)return Boolean(root.LeadIntelServerBridge.session.authenticated);return Boolean(text(doc.getElementById('server-account-label')));}
  function update(){
    const crm=doc.getElementById('open-crm'),workflow=doc.getElementById('topbar-workflow');if(crm&&workflow&&crm.parentElement===workflow.parentElement&&crm.nextElementSibling!==workflow)crm.after(workflow);
    const status=doc.getElementById('topbar-status');
    if(status){
      const persistence=text(doc.querySelector('.top-actions>.autosave'))||text(doc.getElementById('workspace-save-state'));
      const state=root.LeadIntelServerBridge?.resolvingSync?{label:'Saving…',tone:'busy'}:statusFor(text(doc.getElementById('server-sync-status')),persistence);status.textContent=state.label;status.dataset.tone=state.tone;
      const save=doc.getElementById('topbar-save');
      if(save){save.hidden=!(state.label==='Unsynced changes'||state.label==='Needs attention');save.textContent=root.LeadIntelServerBridge?.conflict?'Review sync':text(doc.getElementById('save-workspace'))||'Save now';save.disabled=root.LeadIntelServerBridge?.conflict?false:Boolean(root.LeadIntelServerBridge?.resolvingSync||doc.getElementById('save-workspace')?.disabled);/* In a conflict this button only opens the review drawer, which must stay reachable while a resolution runs. */save.setAttribute('aria-controls',root.LeadIntelServerBridge?.conflict?'workspace-attention-drawer':'save-workspace');}
    }
    const attention=doc.getElementById('workspace-attention');const ws=doc.getElementById('topbar-workspace-status');
    if(ws){const count=Number(text(attention?.querySelector('[data-attention-count]')))||0;const badge=ws.querySelector('[data-topbar-badge]');badge.textContent=String(count);badge.hidden=count===0;ws.hidden=!attention;ws.title=text(attention?.querySelector('[data-attention-summary]'))||'Workspace status';ws.dataset.healthStatus=attention?.dataset.healthStatus||'healthy';const priority=ws.querySelector('[data-topbar-credit-alert]');if(priority)priority.hidden=ws.dataset.healthStatus!=='error';ws.setAttribute('aria-label','Workspace status: '+ws.title);
      ws.setAttribute('aria-controls','workspace-attention-drawer');
      ws.setAttribute('aria-expanded',String(attention?.getAttribute('aria-expanded')==='true'));}
    updateWorkflow();
    const account=doc.getElementById('topbar-account');
    if(account){const name=text(doc.getElementById('server-account-label'))||'Account';const provider=text(doc.getElementById('server-auth-provider'));account.querySelector('[data-topbar-name]').textContent=name;account.querySelector('[data-topbar-initial]').textContent=name.slice(0,1).toUpperCase();account.querySelector('[data-topbar-provider]').textContent=provider;account.hidden=!signedIn();syncAdminEntry(account);}
  }
  function updateWorkflow(){
    const button=doc.getElementById('topbar-workflow-btn'),menu=doc.getElementById('topbar-workflow-menu');if(!button||!menu)return;
    const api=root.LeadIntelMyFlows,current=signedIn()?api?.current?.():null,summary=signedIn()?api?.listSummary?.():null;
    doc.getElementById('topbar-workflow').hidden=!signedIn();
    button.hidden=!signedIn();
    button.title=current?`Workflow: ${current.name}`:'Choose or create a saved workflow';
    button.setAttribute('aria-label',current?`Workflow: ${current.name}. Choose workflow`:'Workflow: choose or create a saved workflow');
    if(!signedIn()){menu.hidden=true;button.setAttribute('aria-expanded','false');menu.replaceChildren();delete menu.dataset.signature;return;}
    const signature=JSON.stringify([summary?.role,current?.id,current?.name,current?.savedVersion,current?.status,(summary?.flows||[]).map(f=>[f.id,f.name])]);if(menu.dataset.signature===signature)return;menu.dataset.signature=signature;
    const focused=menu.contains(doc.activeElement),focusId=doc.activeElement?.dataset.workflowId;
    menu.replaceChildren();
    const heading=doc.createElement('div');heading.className='account-menu-head';
    const name=doc.createElement('strong');name.dataset.workflowName='';name.textContent=current?.name||'Choose workflow';heading.append(name);
    const state=doc.createElement('small');state.setAttribute('data-workflow-state','');state.textContent=current?`${current.savedVersion?'v'+current.savedVersion+' protected · ':''}${{automatic:'Running',paused:'Paused',manual:'Manual',stopped:'Stopped',needs_review:'Needs attention'}[current.status]||'Saved'}`:(summary?.flows?.length?'Select a saved workflow':'No saved workflows yet');heading.append(state);menu.append(heading);
    for(const flow of summary?.flows||[]){const item=doc.createElement('button');item.type='button';item.setAttribute('role','menuitemradio');item.setAttribute('aria-checked',String(flow.id===current?.id));item.textContent=(flow.id===current?.id?'✓ ':'')+flow.name;item.dataset.workflowId=flow.id;item.disabled=summary.role!=='owner';menu.append(item);}
    const manage=doc.createElement('button');manage.type='button';manage.setAttribute('role','menuitem');manage.dataset.workflowManage='1';manage.textContent='Save, duplicate & manage workflows';menu.append(manage);
    if(focused)([...menu.querySelectorAll('button')].find(b=>b.dataset.workflowId===focusId)||manage).focus();
  }
  function workflowControl(){
    const group=doc.createElement('div');group.id='topbar-workflow';group.className='account-menu workflow-menu';
    group.innerHTML='<button type="button" id="topbar-workflow-btn" class="account-menu-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="topbar-workflow-menu"><span>Workflow</span><span class="workflow-chev" aria-hidden="true">▾</span></button><div id="topbar-workflow-menu" class="account-menu-panel" role="menu" aria-label="Choose workflow" hidden></div>';
    const button=group.querySelector('button'),menu=group.querySelector('[role=menu]');
    const close=()=>{menu.hidden=true;button.setAttribute('aria-expanded','false');};
    button.addEventListener('click',()=>{const opening=menu.hidden;updateWorkflow();menu.hidden=!opening;button.setAttribute('aria-expanded',String(opening));if(opening){menu.querySelector('button:not(:disabled)')?.focus();void root.LeadIntelMyFlows?.refreshSummary?.();}});
    menu.addEventListener('click',event=>{const item=event.target.closest('button');if(!item||item.disabled)return;close();button.focus();if(item.dataset.workflowId)void root.LeadIntelMyFlows?.selectFlow?.(item.dataset.workflowId).catch(()=>root.LeadIntelMyFlows?.open());else root.LeadIntelMyFlows?.open();});
    doc.addEventListener('click',event=>{if(!group.contains(event.target))close();});
    group.addEventListener('keydown',event=>{if(event.key==='Escape'){close();button.focus();}if(['ArrowDown','ArrowUp'].includes(event.key)&&!menu.hidden){event.preventDefault();const items=[...menu.querySelectorAll('button:not(:disabled)')],index=items.indexOf(doc.activeElement);items[(index+(event.key==='ArrowDown'?1:items.length-1))%items.length]?.focus();}});
    root.addEventListener('leadintel:flows-changed',updateWorkflow);root.addEventListener('leadintel:workspace-changed',()=>{close();updateWorkflow();});return group;
  }
  function build(){
    const actions=doc.querySelector('.top-actions');if(!actions)return null;
    if(!actions.dataset.topbarBuilt){
      actions.dataset.topbarBuilt='1';
      const anchor=doc.getElementById('open-crm')||actions.firstElementChild;
      const status=doc.createElement('span');status.id='topbar-status';status.className='topbar-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
      const save=doc.createElement('button');save.type='button';save.id='topbar-save';save.className='topbar-save';save.hidden=true;save.textContent='Save now';
      save.addEventListener('click',()=>{if(root.LeadIntelServerBridge?.conflict){root.LeadIntelAttention?.open?.();return;}doc.getElementById('save-workspace')?.click();});
      const ws=doc.createElement('button');ws.type='button';ws.id='topbar-workspace-status';ws.className='topbar-ws';ws.setAttribute('aria-haspopup','dialog');ws.innerHTML='<span>Workspace status</span><span data-topbar-credit-alert hidden>Credits</span><span class="topbar-badge" data-topbar-badge hidden>0</span>';
      ws.addEventListener('click',()=>doc.getElementById('workspace-attention')?.click());
      const account=doc.createElement('div');account.id='topbar-account';account.className='account-menu';
      account.innerHTML='<button type="button" class="account-menu-btn" id="topbar-account-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="topbar-account-panel"><span class="account-avatar" data-topbar-initial aria-hidden="true"></span><span data-topbar-name></span><span class="account-chev" aria-hidden="true">▾</span></button><div class="account-menu-panel" id="topbar-account-panel" role="menu" hidden><div class="account-menu-head"><strong data-topbar-name></strong><small data-topbar-provider></small></div><button type="button" role="menuitem" data-topbar-action="settings">Settings</button><button type="button" role="menuitem" data-topbar-action="signout">Sign out</button><button type="button" role="menuitem" class="danger" data-topbar-action="reset">Reset workspace…</button></div>';
      const btn=account.querySelector('.account-menu-btn'),panel=account.querySelector('.account-menu-panel');
      const close=()=>{panel.hidden=true;btn.setAttribute('aria-expanded','false');};
      btn.addEventListener('click',()=>{const open=panel.hidden;panel.hidden=!open;btn.setAttribute('aria-expanded',String(open));});
      doc.addEventListener('click',event=>{if(!account.contains(event.target))close();});
      doc.addEventListener('keydown',event=>{if(event.key==='Escape')close();});
      panel.addEventListener('click',event=>{const item=event.target.closest('[data-topbar-action]');if(!item)return;close();const target={settings:'open-settings',signout:'server-signout',reset:'reset-workspace'}[item.dataset.topbarAction];doc.getElementById(target)?.click();});
      if(anchor&&anchor.parentElement===actions)anchor.after(workflowControl(),status,save,ws,account);else actions.append(workflowControl(),status,save,ws,account);
      for(const name of ['leadintel:server-ready','leadintel:server-conflict','leadintel:server-synced','leadintel:sync-status-changed','leadintel:sync-resolving','leadintel:sync-settled'])root.addEventListener(name,update);
      if(typeof root.MutationObserver==='function'){
        new root.MutationObserver(update).observe(actions,{childList:true});
        const observe=el=>{if(el)new root.MutationObserver(update).observe(el,{childList:true,characterData:true,subtree:true,attributes:true});};
        observe(doc.getElementById('server-account'));observe(doc.getElementById('workspace-attention'));observe(doc.querySelector('.top-actions>.autosave'));observe(doc.getElementById('save-workspace'));
      }
    }
    update();return actions;
  }
  root.LeadIntelTopbar={build,update,statusFor};
  if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',build,{once:true});else build();
})(typeof window==='object'?window:globalThis);
