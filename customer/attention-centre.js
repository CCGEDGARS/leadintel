(function(root){
  'use strict';
  if(!root?.document)return;
  const document=root.document;
  let runtimeErrors=[],lastProviderStatus=null;
  let runtimeErrorSequence=0;
  let refreshTimer=0;
  let drawerOpener=null;
  let lastItems=[];
  let providerIssues=[];
  let connectionIssues=[];
  let providerStatusError='';
  let checkedWorkspace='';
  let lastProviderCheck=0;
  let providerCheckBusy=false;
  const API_BASE='https://leadintel-api.edgars-7e7.workers.dev';
  const OPENAI_BILLING_URL='https://platform.openai.com/settings/organization/billing/overview';
  const clean=value=>String(value??'').replace(/(?:api[_ -]?key|token|authorization|secret)\s*[=:]\s*\S+/gi,'[protected]').replace(/\s+/g,' ').trim().slice(0,240);
  function createDrawer(){
    let drawer=document.getElementById('workspace-attention-drawer');if(drawer)return drawer;
    drawer=document.createElement('aside');drawer.id='workspace-attention-drawer';drawer.className='attention-drawer';drawer.hidden=true;drawer.setAttribute('role','dialog');drawer.setAttribute('aria-modal','true');drawer.setAttribute('aria-labelledby','attention-title');
    drawer.innerHTML='<header><div><span class="eyebrow">Workspace status</span><h2 id="attention-title">Workspace status</h2></div><button class="attention-close" type="button" aria-label="Close Attention">×</button></header><div class="attention-tools"><button type="button" class="attention-clear" data-clear-finished hidden>Clear finished tasks</button></div><div class="attention-list" aria-live="polite"></div><section class="workspace-sync-section" aria-labelledby="workspace-sync-title"><h3 id="workspace-sync-title" tabindex="-1">Sync status</h3><p data-workspace-sync aria-live="polite">Checking workspace…</p></section><button type="button" class="attention-action" data-recheck-providers>Recheck tools</button><p data-provider-check-message role="status"></p><div id="workspace-task-activity"></div>';
    document.documentElement.appendChild(drawer);if(root.CustomEvent)document.dispatchEvent(new root.CustomEvent('leadintel:workspace-status-ready'));drawer.querySelector('.attention-close').addEventListener('click',close);drawer.querySelector('[data-clear-finished]')?.addEventListener('click',()=>{root.LeadIntelTaskCentre?.clearFinished?.();render();});drawer.querySelector('[data-recheck-providers]')?.addEventListener('click',()=>void refreshProviderCredits({force:true}));return drawer;
  }
  function renderSyncReview(drawer){
    let review=drawer.querySelector('[data-sync-review]');
    if(!review&&!root.LeadIntelServerBridge?.conflict)return;
    if(!review){
      review=document.createElement('div');review.dataset.syncReview='';review.hidden=true;
      const note=document.createElement('p');note.dataset.syncReviewNote='';review.append(note);
      const actions=document.createElement('div');actions.className='workspace-sync-actions';
      for(const [id,label] of [['server-keep-local','Keep my local changes'],['server-use-server','Use server version'],['server-sync-recovery','Download recovery copy']]){
        const button=document.createElement('button');button.type='button';button.className='attention-action';button.dataset.syncChoice=id;button.textContent=label;
        button.addEventListener('click',()=>{const bridge=root.LeadIntelServerBridge,original=document.getElementById(id),note=review.querySelector('[data-sync-review-note]');
          // A refused click must say why. A silent return here reads as a dead button.
          if(bridge?.resolvingSync||original?.disabled){if(note)note.textContent='Still saving your previous choice. This can take up to a minute. If nothing changes after that, reload the page — your work is preserved — and choose again.';return;}
          if(!bridge?.conflict){if(note)note.textContent='No sync conflict is registered in this tab right now. Reload the page to refresh the sync status.';return;}
          if(!original||original.hidden){if(note)note.textContent='Sync controls are still loading. Reload the page if this message stays.';return;}
          original.click();});actions.append(button);
      }
      review.append(actions);drawer.querySelector('.workspace-sync-section').append(review);
    }
    const bridge=root.LeadIntelServerBridge;review.hidden=!bridge?.conflict;
    const note=review.querySelector('[data-sync-review-note]');
    const details=bridge?.conflictDetails;
    if(bridge?.resolvingSync)note.textContent='Saving your choice…';
    else if(details?.recoveryAvailable===false||details?.reason==='recovery_storage_failed')note.textContent='The browser could not save a recovery copy. Free browser storage and retry before choosing a version.';
    else if(details?.reason==='baseline_unavailable')note.textContent='A shared saved version is unavailable. Download a recovery copy to compare both versions. Your choice applies to the whole workspace.';
    else if(details?.paths?.some(path=>path.startsWith('discovery.potentialMatches[')))note.textContent='Both versions changed the same pending company research. Choose which assessment to keep. Independent company changes are combined when a shared saved version is available.';
    else note.textContent='Your browser and LeadIntel have different changes. Both versions are preserved. Keep local to retain your edits, or use the server version to prefer its changes. Unrelated changes are combined when a saved baseline is available. Download a recovery copy before choosing if needed.';
    review.setAttribute('aria-busy',String(Boolean(bridge?.resolvingSync)));
    for(const button of review.querySelectorAll('[data-sync-choice]')){
      const original=document.getElementById(button.dataset.syncChoice);
      button.hidden=!original||original.hidden;button.disabled=Boolean(bridge?.resolvingSync||original?.disabled);
    }
    // Hide legacy header choices only after their replacement is mounted.
    const top=document.querySelector('.top-actions');if(top)top.dataset.syncReviewReady='1';
  }
  function syncState(){
    const bridge=root.LeadIntelServerBridge,persistence=root.LeadIntelWorkspacePersistence;
    const local=document.getElementById('workspace-save-state')?.textContent||'';
    const server=document.getElementById('server-sync-status')?.textContent||'';
    if(bridge?.conflict||bridge?.status==='error'||/failed|conflict|exceeds sync limit|unavailable/i.test(local))return {issue:true,label:'Sync issue',detail:clean(bridge?.conflict||bridge?.status==='error'?server||'Sync failed · local changes preserved':local||'Sync failed · local changes preserved')};
    if(bridge?.status==='saving'||/^Saving|Unsaved/i.test(local)||persistence?.hasUnsavedChanges?.())return {issue:false,label:'Saving…',detail:clean(local||server||'Changes are being saved; cloud sync is not yet confirmed.')};
    if(bridge?.session?.authenticated&&bridge?.workspace&&bridge?.status==='synced'&&!/cloud sync pending/i.test(local))return {issue:false,label:'All saved',detail:'Cloud sync confirmed. Workspace saved to LeadIntel.'};
    if(persistence?.isExplicitlySaved?.())return {issue:false,label:'Saved locally',detail:clean(local||'Saved in this browser · cloud sync not confirmed')};
    return {issue:false,label:'Local workspace',detail:clean(local||server||'Sign in to sync this workspace across devices.')};
  }
  function collect(){const persistence=root.LeadIntelWorkspacePersistence;let state={},researchMeta={},discovery={};try{state=JSON.parse(root.localStorage?.getItem('leadintel_customer_v2_state')||'null')||{};researchMeta=Object.hasOwn(state,'researchMeta')?(state.researchMeta||{}):JSON.parse(root.localStorage?.getItem('leadintel_customer_v2_research_meta_v1')||'null')||{};discovery=JSON.parse(root.localStorage?.getItem('leadintel_customer_v2_discovery')||'null')||{};}catch{}const model=root.LeadIntelAttentionModel;const providerStatusCurrent=checkedWorkspace===root.LeadIntelServerBridge?.workspace?.id&&lastProviderCheck>0;const aiProviderIssue=providerStatusCurrent?null:model?.aiProviderIssueFromResearch?.({state,researchMeta})||null;const scopedProviderIssues=checkedWorkspace===root.LeadIntelServerBridge?.workspace?.id?providerIssues:[];const firecrawlBlocked=[...(discovery.searchFailures||[]),...(discovery.providerFallbacks||[])].some(item=>Number(item.status)===402);const issues=firecrawlBlocked&&!providerStatusCurrent&&!scopedProviderIssues.some(item=>item.provider==='firecrawl')?[...scopedProviderIssues,{provider:'firecrawl',name:'Firecrawl',source:'unknown'}]:scopedProviderIssues;const built=model?.buildAttentionItems?.({model:root.LeadIntelJourney?.getModel?.()||[],tasks:root.LeadIntelTaskCentre?.list?.()||[],workspaceId:root.LeadIntelServerBridge?.ready===true&&root.LeadIntelServerBridge?.session?.authenticated&&root.LeadIntelAccountCache?.current?.()===true&&root.LeadIntelAccountCache?.hasWorkspace?.()===true?root.LeadIntelServerBridge.workspace?.id||'':'',workspaceStarted:Boolean(persistence?.hasMeaningfulWorkspaceData?.()),unsaved:Boolean(persistence?.hasUnsavedChanges?.()),runtimeErrors,syncBudget:persistence?.syncBudget?.()||null,aiProviderIssue,providerIssues:issues,connectionIssues:checkedWorkspace!==root.LeadIntelServerBridge?.workspace?.id?[]:providerStatusError?[...connectionIssues,{id:'provider-status-unavailable',severity:'recommendation',title:'Tool status needs a recheck',detail:providerStatusError,target:{type:'settings'}}]:connectionIssues})||[];return built.concat(root.LeadIntelStorage?.attentionItems?.()||[]);}
  async function refreshProviderCredits({force=false}={}){
    const workspaceId=root.LeadIntelServerBridge?.workspace?.id;
    if(!workspaceId||!root.LeadIntelServerBridge?.session?.authenticated||!root.fetch){providerIssues=[];connectionIssues=[];providerStatusError='';checkedWorkspace='';lastProviderStatus=null;lastProviderCheck=0;render();return;}
    if(providerCheckBusy||!force&&checkedWorkspace===workspaceId&&Date.now()-lastProviderCheck<30000)return;
    if(checkedWorkspace!==workspaceId){lastProviderStatus=null;providerIssues=[];connectionIssues=[];lastProviderCheck=0;}
    providerCheckBusy=true;checkedWorkspace=workspaceId;providerStatusError='';
    try{
      const url=path=>`${API_BASE}${path}?workspace_id=${encodeURIComponent(workspaceId)}`;
      const [aiResponse,serviceResponse]=await Promise.all([root.fetch(url('/api/integrations/ai/status'),{credentials:'include'}),root.fetch(url('/api/integrations/services/status')+(force?'&verify=1':''),{credentials:'include'})]);
      if(!aiResponse.ok||!serviceResponse.ok)throw new Error('Provider status unavailable');
      const [ai,services]=await Promise.all([aiResponse.json(),serviceResponse.json()]);if(root.LeadIntelServerBridge?.workspace?.id!==workspaceId)return;lastProviderStatus={ai,services,workspaceId,checkedAt:Date.now()};try{root.dispatchEvent(new root.CustomEvent('leadintel:provider-status',{detail:lastProviderStatus}));}catch{}
      if(root.LeadIntelServerBridge?.workspace?.id!==workspaceId)return;
      providerIssues=root.LeadIntelAttentionModel?.providerCreditIssues?.({ai,services})||[];connectionIssues=root.LeadIntelAttentionModel?.providerConnectionIssues?.({ai,services,requiredProviders:services?.providers?.find(row=>row.provider==='hunter')?.metadata?.additional_verification_enabled===true?['hunter']:[]})||[];lastProviderCheck=Date.now();render();
    }catch{if(root.LeadIntelServerBridge?.workspace?.id===workspaceId){providerStatusError='Tool status could not be checked. The last confirmed billing alerts are retained.';render();}}
    finally{providerCheckBusy=false;const message=document.querySelector('[data-provider-check-message]');if(message)message.textContent=providerStatusError||'Tool status checked. Research tasks may still need retrying.';}
  }
  function actionLabel(item){if(item.target.type==='stage')return 'Open stage';if(item.target.type==='tasks')return 'Review task';if(item.target.type==='sync-review')return 'Review sync';if(item.target.type==='save')return root.LeadIntelServerBridge?.conflict?'Review sync':'Save workspace';if(item.target.type==='settings')return 'Open AI & Tools';if(item.target.type==='ai-billing')return 'Open OpenAI billing';return 'Reload workspace';}
  function render(){
    const trigger=document.getElementById('workspace-attention');if(!trigger)return;
    const sync=syncState(),tasks=root.LeadIntelTaskCentre?.list?.()||[],active=tasks.filter(task=>['running','queued'].includes(task.status));
    lastItems=collect();if(sync.issue){lastItems=lastItems.filter(item=>item.id!=='unsaved-workspace'&&(!root.LeadIntelServerBridge?.conflict||!item.id.startsWith('stage-')));const overLimit=/exceeds sync limit/i.test(sync.detail);const conflictNow=Boolean(root.LeadIntelServerBridge?.conflict);const syncSteps=overLimit?['Open Companies and clear older company search results.','Save the workspace again.']:conflictNow?['Open Sync status below (the Review sync button brings you here).','Choose "Keep my local changes" to keep the work done in this browser — the usual choice.','Choose "Use server version" only to prefer the other session; work that exists only here is then replaced, with a recovery copy downloadable.','Retry the blocked action, for example Find buyers.']:['Click Save workspace (top bar).','If saving keeps failing, download a recovery copy under Sync status, then reload the page.'];lastItems.unshift({id:'workspace-sync',severity:'recommendation',title:'Workspace sync needs attention',detail:overLimit?sync.detail+' Clear older company search results in Companies to bring the workspace under the 500 KB sync limit, then save again.':sync.detail,steps:syncSteps,target:overLimit?{type:'stage',id:4}:conflictNow?{type:'sync-review'}:{type:'save'}});}lastItems.sort((a,b)=>(a.severity==='error'?0:1)-(b.severity==='error'?0:1));const actionableItems=lastItems.filter(item=>item.severity==='error'||item.severity==='recommendation');const count=trigger.querySelector('[data-attention-count]'),summary=trigger.querySelector('[data-attention-summary]');
    const health=root.LeadIntelAttentionModel.healthSummary(actionableItems);trigger.dataset.healthStatus=health.status;
    if(count){const total=actionableItems.length+active.filter(task=>!actionableItems.some(item=>item.id==='task-'+task.id)).length;count.textContent=String(total);count.hidden=!total;}
    trigger.dataset.activityStatus=active.length?'running':'idle';
    if(summary)summary.textContent=health.status==='error'?`${health.text}${active.length?' · '+active.length+' running':''}`:sync.issue?`${sync.label}${active.length?' · '+active.length+' running':''}`:actionableItems.length?`${health.text}${active.length?' · '+active.length+' running':''}`:`${sync.label} · ${active.length?(active.length===1?clean(active[0].stage,80):active.length+' tasks running'):'Ready'}`;
    renderSyncReview(createDrawer());
    const syncCopy=createDrawer().querySelector('[data-workspace-sync]');if(syncCopy)syncCopy.textContent=sync.detail;
    const clearFinished=createDrawer().querySelector('[data-clear-finished]');if(clearFinished)clearFinished.hidden=!tasks.some(task=>!['running','queued'].includes(task.status));
    const list=createDrawer().querySelector('.attention-list');list.replaceChildren();
    if(!actionableItems.length){const empty=document.createElement('div');empty.className='attention-empty is-healthy';empty.innerHTML='<strong>Workspace healthy</strong><span>No current billing issues or attention items were detected.</span>';list.appendChild(empty);return;}
    actionableItems.forEach(item=>{const card=document.createElement('article');card.className=`attention-item is-${item.severity}`;if(item.severity==='error')card.setAttribute('role','alert');const copy=document.createElement('div');const title=document.createElement('strong');title.textContent=item.title;const detail=document.createElement('p');detail.textContent=item.detail;copy.append(title,detail);if(Array.isArray(item.steps)&&item.steps.length){const steps=document.createElement('ol');steps.className='attention-steps';for(const step of item.steps){const entry=document.createElement('li');entry.textContent=step;steps.appendChild(entry);}copy.appendChild(steps);}const button=document.createElement('button');button.type='button';button.className='attention-action';button.textContent=actionLabel(item);button.addEventListener('click',()=>activate(item));card.append(copy,button);if(item.target.type==='tasks'&&item.taskIds?.length){const dismiss=document.createElement('button');dismiss.type='button';dismiss.className='attention-dismiss';dismiss.textContent='Dismiss';dismiss.addEventListener('click',()=>{item.taskIds.forEach(id=>root.LeadIntelTaskCentre?.remove?.(id));render();});card.appendChild(dismiss);}list.appendChild(card);});
  }
  function schedule(){clearTimeout(refreshTimer);refreshTimer=setTimeout(render,50);}
  function open(){const drawer=createDrawer(),trigger=document.getElementById('workspace-attention');if(drawer.hidden)drawerOpener=document.activeElement;render();drawer.hidden=false;trigger?.setAttribute('aria-expanded','true');const syncTitle=root.LeadIntelServerBridge?.conflict?drawer.querySelector('#workspace-sync-title'):null;(syncTitle||drawer.querySelector('.attention-close'))?.focus();syncTitle?.scrollIntoView?.({block:'nearest'});}
  function close(){const drawer=document.getElementById('workspace-attention-drawer'),trigger=document.getElementById('workspace-attention');if(drawer)drawer.hidden=true;trigger?.setAttribute('aria-expanded','false');const focus=drawerOpener?.isConnected&&!drawerOpener.hidden?drawerOpener:document.getElementById('topbar-workspace-status')||trigger;focus?.focus();drawerOpener=null;}
  function activate(item){if(item.target.type==='sync-review'||item.target.type==='save'&&root.LeadIntelServerBridge?.conflict){open();return;}if(item.target.type==='tasks'){open();const cards=Array.from(document.querySelectorAll('[data-task-card]'));const card=cards.find(node=>node.dataset.taskCard===item.id.replace(/^task-/,''));card?.scrollIntoView?.({block:'nearest'});card?.focus();return;}close();if(item.target.type==='stage')root.LeadIntelJourney?.open?.(item.target.id);else if(item.target.type==='save')document.getElementById('save-workspace')?.click();else if(item.target.type==='settings')document.getElementById('open-settings')?.click();else if(item.target.type==='ai-billing')root.open?.(OPENAI_BILLING_URL,'_blank','noopener,noreferrer');else root.location.reload();}
  function rememberError(error,fallback=''){
    const text=clean(error?.message||fallback||error);if(!text)return;
    runtimeErrors=[...runtimeErrors,{id:`${Date.now()}-${++runtimeErrorSequence}`,message:text,workspaceId:error?.workspaceId||root.LeadIntelServerBridge?.workspace?.id||'',bridge:root.LeadIntelServerBridge,code:error?.code||'',requestPath:error?.requestPath||'',transient:error?.transient===true}].slice(-3);schedule();
  }
  function prepareCrmRecovery(workspaceId){
    const bridge=root.LeadIntelServerBridge;
    // A successful CRM read proves recovery only for the already observed,
    // typed list-read failures in this exact workspace and bridge instance.
    // Unknown exceptions and incidents raised during this read stay active.
    const ids=new Set(runtimeErrors.filter(error=>error.workspaceId===workspaceId&&error.bridge===bridge&&error.transient&&['request_timeout','response_body_failed'].includes(error.code)&&error.requestPath==='/api/crm/companies').map(error=>error.id));
    return ()=>{if(!workspaceId||root.LeadIntelServerBridge!==bridge||bridge?.workspace?.id!==workspaceId)return false;runtimeErrors=runtimeErrors.filter(error=>!ids.has(error.id));schedule();return true;};
  }
  function mount(){
    const trigger=document.getElementById('workspace-attention');if(!trigger||trigger.dataset.attentionBound==='1')return;trigger.dataset.attentionBound='1';trigger.addEventListener('click',()=>{const drawer=createDrawer();if(drawer.hidden)open();else close();});
    ['leadintel:storage-status-changed','leadintel:tasks-changed','leadintel:workspace-changed','leadintel:workspace-dirty','leadintel:server-synced','leadintel:server-conflict','leadintel:sync-status-changed','leadintel:sync-resolving','leadintel:sync-settled','leadintel:journey-changed','leadintel:website-activated','leadintel:server-ready','leadintel:company-research-updated'].forEach(name=>root.addEventListener(name,()=>{schedule();if(name==='leadintel:server-ready'||name==='leadintel:tasks-changed'||name==='leadintel:company-research-updated')void refreshProviderCredits();}));
    root.addEventListener('leadintel:research-policy-saved',event=>{
      if(!lastProviderStatus||event.detail?.workspaceId!==lastProviderStatus.workspaceId)return;
      lastProviderStatus.ai={...lastProviderStatus.ai,research_settings:event.detail.settings};
      root.dispatchEvent(new root.CustomEvent('leadintel:provider-status',{detail:lastProviderStatus}));
    });
    root.addEventListener('leadintel:workspace-reset',()=>{runtimeErrors=[];providerIssues=[];connectionIssues=[];providerStatusError='';checkedWorkspace='';lastProviderStatus=null;lastProviderCheck=0;root.LeadIntelJourney?.refresh?.();render();});
    root.addEventListener('storage',schedule);root.addEventListener('error',event=>rememberError(event.error,event.message));root.addEventListener('unhandledrejection',event=>rememberError(event.reason));
    document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!createDrawer().hidden)close();});document.addEventListener('input',schedule);document.addEventListener('change',schedule);
    render();void refreshProviderCredits();root.setInterval(()=>{render();void refreshProviderCredits();},30000);root.LeadIntelAttention={refresh:render,recheck:()=>refreshProviderCredits({force:true}),list:()=>lastItems.slice(),open,prepareCrmRecovery,providerStatus:()=>lastProviderStatus?.workspaceId===root.LeadIntelServerBridge?.workspace?.id?lastProviderStatus:null};
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})(typeof window!=='undefined'?window:null);
