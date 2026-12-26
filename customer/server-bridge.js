(function(root){
  'use strict';
  if(root.LeadIntelServerBridge)return;
  const trace=phase=>root.LeadIntelStartupTrace?.(phase);trace('bridge loaded');
  const API_BASE='https://leadintel-api.edgars-7e7.workers.dev';
  const ASSET_VERSION='20260925-apollo-buyer-search-v1';
  const API_REQUEST_TIMEOUT_MS=15000;
  // Large workspaces (record-backed states up to several MB) can need more than
  // the 15s default: the save PUT and full-state GET get deadlines aligned with
  // workspace-persistence's 45s pipeline budget, so one slow-but-successful
  // round trip is not cut off and reported as a failure.
  const SAVE_PUT_TIMEOUT_MS=40000;
  const STATE_READ_TIMEOUT_MS=30000;
  const asset=path=>`${path}?v=${ASSET_VERSION}`;
  const KEYS={main:'leadintel_customer_v2_state',discovery:'leadintel_customer_v2_discovery',outreach:'leadintel_customer_v2_outreach',delivery:'leadintel_customer_v2_delivery',meta:'leadintel_customer_v2_discovery_meta'};
  const WORKSPACE_KEY='leadintel_customer_v2_workspace';
  const AUTH_PROVIDER_KEY='leadintel_auth_provider';
  const HYDRATION_KEY='leadintel_customer_v2_server_hydration';
  const CONFLICT_KEY='leadintel_customer_v2_server_conflict';
  const RECOVERY_KEY='leadintel_customer_v2_sync_recovery_v1';
  const INDEXED_RECOVERY_FORMAT='leadintel-indexed-sync-recovery-v1';
  let conflictResolution=null,conflictResolutionEpoch=0;
  const DIRTY_KEY='leadintel_customer_v2_server_dirty';
  const VERSION_KEY='leadintel_customer_v2_server_versions';
  const CRM_MIGRATION_KEY='leadintel_customer_v2_crm_migrations';
  const BRAND_ASSET_CLEANUP_KEY='leadintel_customer_v2_brand_asset_cleanup_v1';
  const SERVER_RESET_PENDING_KEY='leadintel_customer_v2_reset_pending_v1';
  const ASSET_RESET_CLEANUP_KEY='leadintel_customer_v2_brand_asset_reset_cleanup_v1';
  const BRAND_ASSET_KINDS=new Set(['logo','headshot','banner']);
  const BRAND_ASSET_ID=/^[A-Za-z0-9_-]{43}$/;
  const BRAND_ASSET_URL_PREFIX=`${API_BASE}/api/customer/brand-assets/`;
  const BRAND_IDENTITY_STRING_FIELDS=['companyDisplayName','senderName','senderTitle','website','phone','email','linkedinUrl','primaryColor','signatureText','legalFooter','postalAddress','updatedAt'];
  const BRAND_MEETING_PLATFORMS=['zoom','teams','google_meet'];
  let saveTimer=null;let suppress=false;let initialized=false;const brandAssetTransactions=new Map(),workspaceSaveTransactions=new Map(),brandAssetResetGenerations=new Map();
  const bridge={ready:false,session:null,get authProvider(){
    const provider=bridge.session?.authenticated?bridge.session.auth_provider:null;
    return provider==='google'||provider==='microsoft'?provider:'';
  },workspaces:[],workspace:null,stateVersion:0,gmail:{configured:false,connected:false,email:'',role:'',loading:true,loaded:false,error:''},microsoftMail:{configured:false,connected:false,email:'',role:'',loading:true,loaded:false,error:''},status:'local',openSavedFlow,conflict:false,conflictState:null,conflictDetails:null,saveNow,checkDeliveryStatus,refreshGmailStatus,refreshMicrosoftMailStatus,syncReplies,sendGmail,sendMicrosoftMail,connectGmail,connectMicrosoftMail,disconnectGmail,disconnectMicrosoftMail,uploadBrandAsset,importBrandAsset,deleteBrandAsset,deleteAllBrandAssets,flushBrandAssetCleanup,invalidateBrandAssetTransactions,signIn,signOut,selectWorkspace,resolveConflictKeepLocal,resolveConflictUseServer,downloadSyncRecovery,getResearchCosts,listConversations,listCrmCompanies,getCrmCompany,getCrmRecipient,getCrmActivities,saveCrmCompany,addCrmToPipeline,removeCrmFromPipeline,archiveCrmCompany,restoreCrmCompany,suppressCrmCompany,markCrmCustomer,saveCrmContacts,archiveCrmContact,enrichCrmContact,searchApolloPeople,recordCrmActivity,deleteCrmCompany,migrateLocalPipeline,switchProvider,workspaceFreshness};
  root.LeadIntelServerBridge=bridge;
  bridge.isWorkspaceSaving=workspaceId=>workspaceSaveTransactions.has(String(workspaceId||bridge.workspace?.id||''));
  bridge.pendingWorkspaceSave=workspaceId=>workspaceSaveTransactions.get(String(workspaceId||bridge.workspace?.id||''))||null;
  if(!root.LeadIntelServer)root.LeadIntelServer=bridge;

  function parse(key){try{return JSON.parse(localStorage.getItem(key)||'{}');}catch{return {};}}
  function isDataImagePayload(value){return typeof value==='string'&&/^data[\u0000-\u0020]*:[\u0000-\u0020]*image(?:[\u0000-\u0020]*\/|[\u0000-\u0020]*[;,]|$)/i.test(value.trim());}
  function isIsoTimestamp(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value))return false;const parsed=new Date(value);if(Number.isNaN(parsed.getTime()))return false;const canonical=value.includes('.')?value:value.replace('Z','.000Z');return parsed.toISOString()===canonical;}
  function safeBrandAsset(value){
    const normalized=root.LeadIntelBrandIdentity?.safeAssetReference?.(value);
    const source=normalized||value;
    if(!source||typeof source!=='object'||Array.isArray(source)||!BRAND_ASSET_ID.test(String(source.id||'')))return null;
    const id=String(source.id),url=String(source.url||''),mimeType=String(source.mimeType||'').toLowerCase();
    if(url!==`${BRAND_ASSET_URL_PREFIX}${id}`||!['image/png','image/jpeg','image/webp'].includes(mimeType))return null;
    if(!Number.isSafeInteger(source.width)||source.width<1||source.width>6000||!Number.isSafeInteger(source.height)||source.height<1||source.height>6000)return null;
    if(typeof source.updatedAt!=='string'||!Number.isFinite(Date.parse(source.updatedAt)))return null;
    const rawAlt=typeof value?.altText==='string'?value.altText:'';const altText=typeof source.altText==='string'&&!isDataImagePayload(rawAlt)&&!isDataImagePayload(source.altText)?source.altText.trim().slice(0,300):'';
    return {id,url,mimeType,width:source.width,height:source.height,altText,updatedAt:source.updatedAt};
  }
  function safeBrandIdentity(value){
    if(!value||typeof value!=='object'||Array.isArray(value))return null;
    const normalized=root.LeadIntelBrandIdentity?.normalize?.(value);
    const source=normalized&&typeof normalized==='object'?normalized:value;
    const validUpdatedAt=isIsoTimestamp(typeof source.updatedAt==='string'?source.updatedAt.trim():'');
    const output={schemaVersion:1,status:source.status==='ready'&&validUpdatedAt?'ready':'draft',revision:Number.isSafeInteger(source.revision)&&source.revision>0?source.revision:1};
    for(const key of BRAND_IDENTITY_STRING_FIELDS){const raw=value[key],candidate=typeof source[key]==='string'?source[key].trim():'';output[key]=isDataImagePayload(raw)||isDataImagePayload(candidate)?'':candidate;}
    if(!validUpdatedAt)output.updatedAt='';
    const options=value.options&&typeof value.options==='object'&&!Array.isArray(value.options)?value.options:{};
    output.options={includeLogo:options.includeLogo!==false,includeHeadshot:options.includeHeadshot===true,includeBanner:options.includeBanner===true};
    const assets=value.assets&&typeof value.assets==='object'&&!Array.isArray(value.assets)?value.assets:{};
    output.assets={logo:safeBrandAsset(assets.logo),headshot:safeBrandAsset(assets.headshot),banner:safeBrandAsset(assets.banner)};
    output.meetingPlatform=BRAND_MEETING_PLATFORMS.includes(source.meetingPlatform)?source.meetingPlatform:'zoom';
    // app.js rewrites main.brandIdentity through LeadIntelBrandIdentity.normalize on every load, so the
    // synced form must serialize identically; any difference re-marks a hydrated workspace dirty and saves
    // it again on every open device (live 2026-10-22: v101 → v102 → v103 with no edits).
    if(!normalized||typeof normalized!=='object')return output;
    const ordered={};for(const key of Object.keys(normalized))if(key in output)ordered[key]=output[key];
    for(const key of Object.keys(output))if(!(key in ordered))ordered[key]=output[key];
    return ordered;
  }
  function safeMainState(value){
    if(!value||typeof value!=='object'||Array.isArray(value)||!Object.prototype.hasOwnProperty.call(value,'brandIdentity'))return value;
    return {...value,brandIdentity:safeBrandIdentity(value.brandIdentity)};
  }
  function bundle(){return {main:safeMainState(parse(KEYS.main)),discovery:parse(KEYS.discovery),outreach:parse(KEYS.outreach),delivery:parse(KEYS.delivery),meta:{discovery:parse(KEYS.meta)}};}
  function sameWorkspacePayload(left,right){try{return root.LeadIntelWorkspaceSync?.equal?.(left,right)??JSON.stringify(left)===JSON.stringify(right);}catch{return false;}}
  function isEmptyObject(value){return !value||typeof value!=='object'||Object.keys(value).length===0;}
  function hasLocalData(value=bundle()){return ['main','discovery','outreach','delivery'].some(key=>!isEmptyObject(value[key]));}
  function readVersionMap(){try{const value=JSON.parse(localStorage.getItem(VERSION_KEY)||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return {};}}
  function readRememberedVersion(workspaceId){const value=Number(readVersionMap()[String(workspaceId||'')]);return Number.isFinite(value)&&value>=0?value:0;}
  function rememberServerVersion(workspaceId,version){if(!workspaceId)return;const map=readVersionMap();map[String(workspaceId)]=Math.max(readRememberedVersion(workspaceId),Number(version)||0);localStorage.setItem(VERSION_KEY,JSON.stringify(map));}
  function readDirtyLocalState(){try{const value=JSON.parse(localStorage.getItem(DIRTY_KEY)||'null');return value&&typeof value==='object'?value:null;}catch{return null;}}
  function localWorkspaceId(){return bridge.workspace?.id||localStorage.getItem(WORKSPACE_KEY)||'';}
  function hasDirtyLocalState(){const value=readDirtyLocalState();return Boolean(value&&bridge.workspace&&(value.workspace_id===bridge.workspace.id||!value.workspace_id));}
  function markDirtyLocalState(){const workspaceId=localWorkspaceId();const current=readDirtyLocalState();if(current&&current.workspace_id===workspaceId)return;const baseVersion=bridge.workspace?bridge.stateVersion:readRememberedVersion(workspaceId);localStorage.setItem(DIRTY_KEY,JSON.stringify({workspace_id:workspaceId,base_version:baseVersion,updated_at:Date.now()}));}
  function rebaseDirtyLocalState(){if(!bridge.workspace)return;localStorage.setItem(DIRTY_KEY,JSON.stringify({workspace_id:bridge.workspace.id,base_version:bridge.stateVersion,updated_at:Date.now()}));}
  function clearDirtyLocalState(){const current=readDirtyLocalState();if(!current||!bridge.workspace||current.workspace_id===bridge.workspace.id||!current.workspace_id)localStorage.removeItem(DIRTY_KEY);}
  function clearCustomerCache(){suppress=true;try{for(const key of Object.values(KEYS))localStorage.removeItem(key);}finally{suppress=false;}}
  function endpoint(path){const legacy=`${API_BASE}${path}`;return root.LeadIntelApiTransport?.firstPartyUrl(legacy)||legacy;}
  async function api(path,options={}){
    const {headers={},body,signal:externalSignal,timeoutMs,...rest}=options;
    if(externalSignal?.aborted)throw externalSignal.reason||new DOMException('LeadIntel request canceled','AbortError');
    const multipart=typeof FormData!=='undefined'&&body instanceof FormData;
    const Controller=typeof AbortController==='function'?AbortController:null;
    const controller=Controller?new Controller():null;
    let rejectInterrupted,timedOut=false,networkReadComplete=false;
    const interrupted=new Promise((resolve,reject)=>{rejectInterrupted=reject;});
    const forwardAbort=()=>{controller?.abort(externalSignal?.reason);rejectInterrupted(externalSignal?.reason||new DOMException('LeadIntel request canceled','AbortError'));};
    externalSignal?.addEventListener?.('abort',forwardAbort,{once:true});
    const requestTimeoutMs=Math.max(1000,Math.min(60000,Number(timeoutMs)||API_REQUEST_TIMEOUT_MS));
    // Abort remains advisory for some transports/body readers. Race the whole
    // read against the deadline so a late response cannot become a success.
    // Workspace persistence ends this deadline once it parses the network
    // response; its separately awaited durable browser snapshot is local work.
    const timeout=setTimeout(()=>{if(networkReadComplete)return;timedOut=true;if(controller)controller.abort(new DOMException('LeadIntel request timed out','TimeoutError'));rejectInterrupted(new DOMException('LeadIntel request timed out','TimeoutError'));},requestTimeoutMs);
    try{
      return await Promise.race([(async()=>{
        const request={credentials:'include',...rest,body,leadintelNetworkReadComplete:()=>{networkReadComplete=true;clearTimeout(timeout);},headers:{'Accept':'application/json',...(body&&!multipart?{'Content-Type':'application/json'}:{}),...headers},...(controller?{signal:controller.signal}:{})};
        const response=await fetch(endpoint(path),request);
        let payload={};
        if(response.status!==204){try{payload=await response.json();}catch(cause){
          if(response.ok){
            const name=String(cause?.name||'Error'),requestPath=String(path).split('?')[0];
            throw Object.assign(new Error(`LeadIntel response body failed (${name}) for ${requestPath} (HTTP ${response.status}, ${String(response.headers?.get('Content-Type')||'unknown type').split(';')[0].slice(0,80)}).`),{code:'response_body_failed',requestPath,phase:'response-body',status:response.status,transient:['AbortError','TimeoutError','TypeError'].includes(name),cause});
          }
          // Preserve HTTP status handling for empty/non-JSON error responses.
        }}
        return {response,payload};
      })(),interrupted]);
    }catch(cause){
      if(externalSignal?.aborted)throw externalSignal.reason||cause;
      if(timedOut)throw Object.assign(new Error('LeadIntel server request timed out for '+String(path).split('?')[0]+'.'),{code:'request_timeout',requestPath:String(path).split('?')[0],phase:'request',transient:true});
      throw cause;
    }finally{
      clearTimeout(timeout);
      externalSignal?.removeEventListener?.('abort',forwardAbort);
    }
  }
  function returnTo(){const url=new URL(location.href);url.searchParams.delete('auth');url.searchParams.delete('gmail');url.searchParams.delete('microsoft_mail');url.searchParams.delete('reason');url.searchParams.delete('workspace_id');return url.toString();}
  function setStatus(text,kind=''){bridge.status=kind||text;const existing=document.querySelector('.autosave');if(existing){existing.innerHTML=`<i></i>${text}`;existing.dataset.serverStatus=kind||'';}const status=document.getElementById('server-sync-status');if(status){status.textContent=text;status.dataset.state=kind||'';}root.dispatchEvent(new CustomEvent('leadintel:sync-status-changed'));}
  function showToast(message){const el=document.getElementById('toast');if(!el)return;el.textContent=message;el.classList.add('show');clearTimeout(showToast.t);showToast.t=setTimeout(()=>el.classList.remove('show'),3000);}
  function injectCss(){if(document.querySelector('link[data-leadintel-asset="server-css"]'))return;const link=document.createElement('link');link.rel='stylesheet';link.href=asset('server.css')+'&sync-toolbar=20261005-v1';link.dataset.leadintelAsset='server-css';document.head.appendChild(link);}
  function injectAccountUi(){
    const actions=document.querySelector('.top-actions');if(!actions||document.getElementById('server-account'))return;
    actions.insertAdjacentHTML('afterbegin','<div class="server-account" id="server-account"><div class="server-signin-options" id="server-signin-options"><button class="ghost-btn server-signin" id="server-google-signin" type="button">Sign in with Google</button><button class="ghost-btn server-signin server-microsoft-signin" id="server-microsoft-signin" type="button">Sign in with Microsoft</button></div><select id="server-workspace-select" aria-label="LeadIntel workspace" hidden></select><span id="server-account-label" hidden></span><span class="server-auth-provider" id="server-auth-provider" hidden></span><span class="server-sync" id="server-sync-status">Local workspace</span><div class="server-conflict-actions" id="server-conflict-actions" hidden><button class="ghost-btn" id="server-use-server" type="button">Use server version</button><button class="ghost-btn" id="server-keep-local" type="button">Keep my local changes</button></div><button class="ghost-btn" id="server-sync-recovery" type="button" hidden>Download recovery copy</button><button class="server-signout" id="server-signout" type="button" hidden>Sign out</button></div>');
    document.getElementById('server-google-signin')?.addEventListener('click',()=>signIn('google'));document.getElementById('server-microsoft-signin')?.addEventListener('click',event=>{if(root.LeadIntelMicrosoftConnection?.openSignIn){root.LeadIntelMicrosoftConnection.openSignIn(event.currentTarget);return;}const notice=document.getElementById('toast');if(notice){notice.textContent='Microsoft sign-in instructions are loading. Try again in a moment.';notice.classList.add('show');setTimeout(()=>notice.classList.remove('show'),2400);}});document.getElementById('server-signout')?.addEventListener('click',signOut);document.getElementById('server-workspace-select')?.addEventListener('change',e=>selectWorkspace(e.target.value));document.getElementById('server-sync-recovery')?.addEventListener('click',downloadSyncRecovery);document.getElementById('server-use-server')?.addEventListener('click',resolveConflictUseServer);document.getElementById('server-keep-local')?.addEventListener('click',resolveConflictKeepLocal);
  }
  function renderConflictActions(){const actions=document.getElementById('server-conflict-actions');if(actions)actions.hidden=!bridge.conflict;const recovery=document.getElementById('server-sync-recovery');if(recovery){let record=null;try{record=JSON.parse(localStorage.getItem(RECOVERY_KEY)||'null');}catch{}recovery.hidden=!bridge.conflict||!bridge.workspace?.id||record?.workspace_id!==bridge.workspace.id;}}
  function renderAccount(){injectAccountUi();const signin=document.getElementById('server-signin-options');const select=document.getElementById('server-workspace-select');const label=document.getElementById('server-account-label');const provider=document.getElementById('server-auth-provider');const signout=document.getElementById('server-signout');if(!signin)return;
    const authenticated=Boolean(bridge.session?.authenticated);signin.hidden=authenticated;select.hidden=!authenticated||bridge.workspaces.length<2;label.hidden=!authenticated;signout.hidden=!authenticated;
    const providerName=bridge.authProvider==='google'?'Google':bridge.authProvider==='microsoft'?'Microsoft':'';
    const identity=bridge.session?.user?.email||bridge.session?.user?.name||'workspace user';
    if(provider){provider.hidden=!authenticated||!providerName;provider.textContent=authenticated&&providerName?`${providerName} · ${identity}`:'';provider.title=authenticated&&providerName?`Signed in with ${providerName} as ${identity}`:'';provider.dataset.provider=providerName.toLowerCase();provider.setAttribute('aria-label',provider.title);}
    if(authenticated){label.textContent=bridge.session.user?.name||bridge.session.user?.email||'Signed in';select.innerHTML=bridge.workspaces.map(item=>`<option value="${escapeHtml(item.id)}" ${item.id===bridge.workspace?.id?'selected':''}>${escapeHtml(item.name)} · ${escapeHtml(item.role)}</option>`).join('');}renderConflictActions();
  }
  function escapeHtml(value){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  function sameStoredContent(key,before,after){
    const path=Object.entries(KEYS).find(([,value])=>value===key)?.[0];
    if(!path||!root.LeadIntelWorkspaceSync?.contentEqual)return false;
    try{return root.LeadIntelWorkspaceSync.contentEqual(JSON.parse(before||'{}'),JSON.parse(after||'{}'),path==='meta'?'meta.discovery':path);}catch{return false;}
  }
  function patchStorage(){if(Storage.prototype.__leadintelServerPatched)return;const set=Storage.prototype.setItem;const remove=Storage.prototype.removeItem;Storage.prototype.setItem=function(key,value){const previous=this.getItem(key),changed=previous!==String(value);set.call(this,key,value);if(changed&&this===localStorage&&Object.values(KEYS).includes(key)&&!suppress&&!sameStoredContent(key,previous,String(value))){markDirtyLocalState();scheduleSave();}};Storage.prototype.removeItem=function(key){const changed=this.getItem(key)!==null;remove.call(this,key);if(changed&&this===localStorage&&Object.values(KEYS).includes(key)&&!suppress){markDirtyLocalState();scheduleSave();}};Storage.prototype.__leadintelServerPatched=true;}
  function scheduleSave(){if(!bridge.session?.authenticated||!bridge.workspace||bridge.conflict)return;markDirtyLocalState();clearTimeout(saveTimer);saveTimer=null;/* WorkspacePersistence owns the single debounced autosave timer and recovery snapshot. Avoid racing two cloud PUTs for the same edit. */if(typeof root.LeadIntelWorkspacePersistence?.saveWorkspace==='function'){root.dispatchEvent(new CustomEvent('leadintel:workspace-dirty'));return;}saveTimer=setTimeout(()=>saveNow(),1200);}
  function applyPayload(payload){suppress=true;try{const p=root.LeadIntelStateBudget?.restoreFromSync?.(payload)||payload||{};for(const key of ['main','discovery','outreach','delivery']){if(p[key]&&typeof p[key]==='object')localStorage.setItem(KEYS[key],JSON.stringify(p[key]));else localStorage.removeItem(KEYS[key]);}if(p.meta?.discovery)localStorage.setItem(KEYS.meta,JSON.stringify(p.meta.discovery));else localStorage.removeItem(KEYS.meta);if(Object.hasOwn(p.main||{},'researchMeta'))localStorage.setItem('leadintel_customer_v2_research_meta_v1',JSON.stringify(p.main.researchMeta||{}));}finally{suppress=false;}}
  function hydrationPayload(payload,base){
    const sync=root.LeadIntelWorkspaceSync;
    if(!base||base.workspaceId!==bridge.workspace?.id||!sync?.contentEqual)return payload;
    const local=bundle(),localBase=base.localPayload||base.payload;
    if(!sync.contentEqual(sync.project(local),sync.project(localBase)))return payload;
    const server=root.LeadIntelStateBudget?.restoreFromSync?.(payload)||payload,merged=sync.merge(base.payload,local,server,{localBase});
    return merged.safe?merged.payload:payload;
  }
  async function openSavedFlow(id,revision,step){
    if(bridge.conflict)throw new Error('Resolve the sync conflict before switching flows.');
    const workspaceId=bridge.workspace?.id;if(!bridge.session?.authenticated||!workspaceId)throw new Error('Sign in to open saved flows.');
    const saved=await saveNow({saveIntent:true});if(!saved.saved)throw new Error('Current work could not be saved. It is still safe in this browser.');
    return runWorkspaceSave({workspaceId},async()=>{
      if(bridge.workspace?.id!==workspaceId)throw new Error('Workspace changed. Refresh My Flows.');
      clearTimeout(saveTimer);const before=bundle();
      if(before.main?.myFlow?.id===id){
        const latest=await api(`/api/flows/${encodeURIComponent(id)}?workspace_id=${encodeURIComponent(workspaceId)}`);
        if(bridge.workspace?.id!==workspaceId)throw new Error('Workspace changed. Refresh My Flows.');
        if(!latest.response.ok||!Number.isInteger(latest.payload.revision))throw new Error(latest.payload.error||'Workflow could not refresh after saving.');
        revision=latest.payload.revision;
      }
      const {response,payload}=await api(`/api/flows/${encodeURIComponent(id)}?workspace_id=${encodeURIComponent(workspaceId)}`,{method:'POST',body:JSON.stringify({action:'open',revision,workspaceVersion:bridge.stateVersion,step})});
      if(bridge.workspace?.id!==workspaceId)throw new Error('Workspace changed. Refresh My Flows.');
      if(!response.ok||!payload.state)throw new Error(payload.error||'Could not open flow');
      if(!sameWorkspacePayload(before,bundle())){await enterConflict(payload.state,'Work changed while switching flows. Local work was preserved; review the sync conflict.');throw new Error('Work changed during the switch. Local work preserved.');}
      applyPayload(payload.state.payload);bridge.stateVersion=Number(payload.state.version);rememberServerVersion(workspaceId,bridge.stateVersion);clearDirtyLocalState();
      await root.LeadIntelWorkspacePersistence?.snapshotFromServerPayload?.(payload.state.payload,{workspaceId,version:bridge.stateVersion,dirty:false});
      sessionStorage.setItem(HYDRATION_KEY,`${workspaceId}:${bridge.stateVersion}`);clearTimeout(saveTimer);location.reload();return {ok:true};
    });
  }
  // Only idempotent startup reads retry. Writes and account changes never do.
  async function bootstrapRead(path,valid,{allowUnauthorized=false,timeoutMs}={}){
    const requestPath=String(path).split('?')[0];
    for(let attempt=0;attempt<3;attempt++){
      let result;
      try{result=await api(path,timeoutMs?{timeoutMs}:{});}
      catch(cause){
        const transient=cause?.transient===true||['TypeError','AbortError','TimeoutError'].includes(cause?.name)||/timed out|network|failed to fetch/i.test(String(cause?.message||''));
        if(!transient||attempt===2||root.LeadIntelAccountCache?.current?.()===false)throw startupFailure(cause,requestPath);
      }
      if(result){
        const {response,payload}=result;
        if(allowUnauthorized&&response.status===401)return result;
        if(response.ok){if(!valid(payload))throw Object.assign(new Error('Invalid workspace verification response for '+requestPath+'.'),{code:'invalid_startup_response',requestPath,phase:'validation',status:response.status});return result;}
        if(![408,500,502,503,504].includes(response.status)||attempt===2)throw Object.assign(new Error('Workspace verification request failed (HTTP '+response.status+' on '+requestPath+').'),{code:'startup_http_'+response.status,requestPath,phase:'request',status:response.status});
      }
      await new Promise(resolve=>setTimeout(resolve,350*(attempt+1)));
      if(root.LeadIntelAccountCache?.current?.()===false)throw Object.assign(new Error('LeadIntel account changed. Refresh to continue.'),{code:'account_changed',requestPath,phase:'request'});
    }
  }
  // A startup read that failed without a server answer keeps the error's own name as its code (startup_typeerror = the
  // request never got a response: network, VPN, blocked origin) and the path it was for, so the recovery screen says
  // what failed (2026-10-26: 'startup_failed / startup' told nobody anything).
  function startupFailure(cause,requestPath){const error=cause&&typeof cause==='object'?cause:new Error(String(cause));if(!error.code)error.code='startup_'+String(error.name||'error').toLowerCase().replace(/[^a-z0-9]+/g,'_');if(!error.requestPath)error.requestPath=requestPath;if(!error.phase)error.phase='request';return error;}
  async function workspaceFreshness(){
    // Asks the server whether another session saved a newer workspace version.
    // Dirty local changes and open conflicts stay with the existing conflict flow.
    const assess=root.LeadIntelWorkspaceFreshness?.assess;
    if(!assess||!bridge.session?.authenticated||!bridge.workspace)return null;
    if(bridge.conflict||hasDirtyLocalState())return assess({serverVersion:0,localVersion:0,dirty:hasDirtyLocalState(),conflict:Boolean(bridge.conflict)});
    try{
      const {response,payload}=await api(`/api/customer/state?workspace_id=${encodeURIComponent(bridge.workspace.id)}&meta=1`,{timeoutMs:8000});
      if(!response.ok)return null;
      return assess({serverVersion:payload?.version,localVersion:bridge.stateVersion,dirty:false,conflict:false});
    }catch{return null;}
  }
  async function fetchSession(){const {response,payload}=await bootstrapRead('/api/session',value=>typeof value?.authenticated==='boolean'&&(!value.authenticated||(typeof value.user?.id==='string'&&value.user.id.length>0)),{allowUnauthorized:true});bridge.session=response.ok?payload:{authenticated:false};return bridge.session;}
  const validWorkspaces=value=>Array.isArray(value?.workspaces)&&value.workspaces.every(item=>typeof item?.id==='string'&&item.id.length>0);
  async function fetchWorkspaces(){const {payload}=await bootstrapRead('/api/workspaces',validWorkspaces);bridge.workspaces=payload.workspaces;return bridge.workspaces;}
  // /api/workspaces needs only the first-party cookie and is allowed before account verification (account-cache.js),
  // so init() starts it beside /api/session instead of after it: the workspace state fetch begins one round trip
  // earlier. The answer is applied only once the session is known to be authenticated; a failure is kept for that
  // moment and simply dropped when the visitor turns out to be signed out.
  function prefetchWorkspaces(){return bootstrapRead('/api/workspaces',validWorkspaces).then(({payload})=>({workspaces:payload.workspaces}),error=>({error}));}
  async function fetchWorkspaceState(){if(!bridge.workspace)return null;const {payload}=await bootstrapRead(`/api/customer/state?workspace_id=${encodeURIComponent(bridge.workspace.id)}`,value=>Number.isSafeInteger(value?.version)&&value.version>=0&&value.payload&&typeof value.payload==='object'&&!Array.isArray(value.payload),{timeoutMs:STATE_READ_TIMEOUT_MS});bridge.stateVersion=payload.version;bridge.workspaceStateCodec=payload.state_codec||'';bridge.workspaceBundleCodec=payload.bundle_codec||'';bridge.workspaceCompressionCodec=payload.compression_codec||'';bridge.workspaceRecordCodec=payload.record_codec||'';bridge.workspaceMaxSyncBytes=bridge.workspaceRecordCodec==='workspace-records-v1'?Math.min(8*1024*1024,Number(payload.max_sync_bytes)||500*1024):500*1024;return payload;}
  function pickWorkspace(){const preferred=localStorage.getItem(WORKSPACE_KEY);const dirty=readDirtyLocalState();const dirtyWorkspace=dirty?.workspace_id?bridge.workspaces.find(item=>item.id===dirty.workspace_id):null;bridge.workspace=dirtyWorkspace||bridge.workspaces.find(item=>item.id===preferred)||bridge.workspaces[0]||null;if(bridge.workspace&&!root.LeadIntelAccountCache)localStorage.setItem(WORKSPACE_KEY,bridge.workspace.id);}
  // A tab or device returning to the foreground may hold a stale in-memory
  // version; editing and saving from it later is the main way sync conflicts
  // are manufactured. On return: a clean stale tab rehydrates now, and a tab
  // with unsaved changes reconciles its save now, while the user is looking,
  // instead of at the next edit.
  let lastReturnFreshnessCheck=0,workspaceHiddenAt=0;
  async function refreshWorkspaceOnReturn(){
    if(document.visibilityState!=='visible')return;
    const hiddenFor=workspaceHiddenAt?Date.now()-workspaceHiddenAt:0;workspaceHiddenAt=0;
    if(!bridge.ready||!bridge.session?.authenticated||!bridge.workspace||bridge.conflict||bridge.resolvingSync)return;
    const now=Date.now();if(now-lastReturnFreshnessCheck<30000)return;lastReturnFreshnessCheck=now;
    if(hasDirtyLocalState()){scheduleSave();return;}
    // Only a long absence reloads. A quick tab switch can hold typed drafts or
    // an in-flight scan that live only in the page, and a reload would lose them;
    // the conflicts this guard prevents come from tabs left behind for a while.
    if(hiddenFor<600000)return;
    if(root.LeadIntelTaskCentre?.list?.().some(task=>['running','queued'].includes(task.status)))return;
    const result=await workspaceFreshness();
    if(result?.checked===true&&result.stale===true&&document.visibilityState==='visible'&&bridge.ready&&!bridge.conflict&&!bridge.resolvingSync&&!hasDirtyLocalState())location.reload();
  }
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'){workspaceHiddenAt=Date.now();return;}void refreshWorkspaceOnReturn().catch(()=>{});});
  // A single-member workspace has no other person whose server work a
  // keep-local choice could discard: the "other session" is the owner's own
  // other tab or an agent run. Resolve automatically, once per server
  // version, with the recovery copy still saved first; failures fall back to
  // the manual card with the real reason.
  const autoResolveAttempts=new Set();
  function autoResolveEligible(state){
    const workspace=bridge.workspaces.find(item=>item.id===bridge.workspace?.id);
    if(Number(workspace?.member_count)!==1)return false;
    const key=`${bridge.workspace.id}:${Number(state?.version)||0}`;
    if(autoResolveAttempts.has(key))return false;
    autoResolveAttempts.add(key);return true;
  }
  async function enterConflict(state,message){const workspaceId=bridge.workspace?.id;if(!workspaceId)return false;bridge.conflict=true;try{await preserveSyncRecovery(state,'conflict');}catch{if(bridge.workspace?.id!==workspaceId)return false;bridge.conflictDetails={...(bridge.conflictDetails||{}),recoveryAvailable:false};}if(bridge.workspace?.id!==workspaceId)return false;bridge.conflict=true;bridge.conflictState=state&&typeof state==='object'?state:null;renderConflictActions();const detail=bridge.conflictDetails?.paths?.length?' · '+bridge.conflictDetails.paths.slice(0,3).join(', '):bridge.conflictDetails?.reason==='baseline_unavailable'?' · saved baseline unavailable':'';setStatus('Sync conflict · local changes preserved','error');const status=document.getElementById('server-sync-status');if(status)status.title='Sync conflict'+detail+' · local changes preserved';root.dispatchEvent(new CustomEvent('leadintel:server-conflict'));
    if(!conflictResolution&&!bridge.resolvingSync&&autoResolveEligible(bridge.conflictState)){
      setStatus('Resolving sync automatically · keeping your changes…','saving');
      showToast('Another of your sessions changed this workspace. Combining automatically — your local work is kept, with a recovery copy of both versions.');
      root.setTimeout(()=>{if(bridge.conflict&&!bridge.resolvingSync&&bridge.workspace?.id===workspaceId)void resolveConflictKeepLocal();},0);
      return true;
    }
    showToast(message||'Server state changed in another session. Your local changes are still safe in this browser.');}
  async function hydrateAuthenticated(){const workspaceId=bridge.workspace?.id;if(!workspaceId)return false;const persistence=root.LeadIntelWorkspacePersistence;if(hasDirtyLocalState()&&persistence?.isExplicitlySaved?.()&&persistence.hasUnsavedChanges?.()===false)clearDirtyLocalState();const reloadKey=HYDRATION_KEY+'_reload';
    const previousReload=sessionStorage.getItem(reloadKey);
    sessionStorage.removeItem(reloadKey);
    const reloadFor=marker=>JSON.stringify([bridge.session?.user?.id,workspaceId,marker]);
    const base=persistence?.syncedBase?.(bridge.workspace.id);
    // The persistence GET wrapper records a baseline before fetch resolves.
    // Stop there, before a refused replacement could become the new baseline.
    const checkReload=version=>{
      const applied=sessionStorage.getItem(HYDRATION_KEY);
      if(version>0&&applied!==workspaceId+':'+version&&previousReload===reloadFor(applied)&&!hasDirtyLocalState()&&bridge.workspace?.id===workspaceId)
        throw Object.assign(new Error('Workspace changed during startup'),{code:'workspace_changing',phase:'hydration'});
    };
    let state;
    bridge.checkHydrationRevision=(id,version)=>{if(id===workspaceId)checkReload(version);};
    try{state=await fetchWorkspaceState();}finally{delete bridge.checkHydrationRevision;}
    if(bridge.workspace?.id!==workspaceId)return false;const latest=persistence?.syncedBase?.(bridge.workspace.id);if(latest?.version===readRememberedVersion(bridge.workspace.id)&&latest.version>Number(state.version)){bridge.stateVersion=latest.version;setStatus(hasDirtyLocalState()?'Unsynced changes · retrying':'Synced to LeadIntel',hasDirtyLocalState()?'saving':'synced');if(hasDirtyLocalState())scheduleSave();return true;}const marker=`${bridge.workspace.id}:${state.version}`;const dirty=readDirtyLocalState();if(hasDirtyLocalState()){if(!dirty.workspace_id&&Number(state.version)===0)rebaseDirtyLocalState();else if(Number(dirty.base_version)!==Number(state.version)){if(await recoverAcknowledgedCheckpoint(state,workspaceId)){setStatus('Acknowledged checkpoint recovered · saving local progress','saving');scheduleSave();return true;}if(await reconcileServerState(state,base)){if(bridge.workspace?.id!==workspaceId)return false;location.reload();return false;}if(bridge.workspace?.id!==workspaceId)return false;await enterConflict(state,'LeadIntel preserved your local changes because the server workspace changed in another session.');return true;}setStatus('Unsynced changes · retrying','saving');scheduleSave();return true;}
    if(state.version>0&&sessionStorage.getItem(HYDRATION_KEY)!==marker){
      // A refresh is needed for modules initialized from local storage. If
      // another writer changed the state again, avoid a second blind replace.
      checkReload(state.version);
      applyPayload(hydrationPayload(state.payload,base));clearDirtyLocalState();rememberServerVersion(bridge.workspace.id,state.version);/* Record the applied state as the local baseline, as reconcileServerState does; otherwise the next GET sees local-only keys differ from the payload-derived snapshot and saves the unchanged workspace back. */try{await root.LeadIntelWorkspacePersistence?.snapshotFromServerPayload?.(state.payload,{workspaceId:bridge.workspace.id,version:Number(state.version),localData:root.LeadIntelWorkspacePersistence.currentWorkspaceData(),dirty:false});}catch{}sessionStorage.setItem(HYDRATION_KEY,marker);sessionStorage.setItem(reloadKey,reloadFor(marker));setStatus('Synced to LeadIntel','synced');location.reload();return false;}if(state.version===0&&hasLocalData()){markDirtyLocalState();setStatus('Unsynced changes · saving','saving');scheduleSave();return true;}rememberServerVersion(bridge.workspace.id,state.version);setStatus('Synced to LeadIntel','synced');return true;}
  async function init(){if(initialized)return;initialized=true;trace('verification:start');injectCss();injectAccountUi();patchStorage();
    try{await root.LeadIntelAccountCache?.pending;trace('snapshot baseline:start');await root.LeadIntelWorkspacePersistence?.ready;trace('snapshot baseline:complete');const conflictNote=sessionStorage.getItem(CONFLICT_KEY);if(conflictNote){sessionStorage.removeItem(CONFLICT_KEY);showToast(conflictNote);}trace('session:start');const workspacesEarly=prefetchWorkspaces();await fetchSession();trace('session:complete');if(!bridge.session?.authenticated){if(root.LeadIntelAccountCache?.hasWorkspace()){await root.LeadIntelAccountCache.detach();location.reload();return;}root.LeadIntelAccountCache?.complete();const returnedFromSignIn=/[?&]auth=success(?:&|$)/.test(root.location?.search||'');setStatus(returnedFromSignIn?'Sign-in session unavailable · Workspace not loaded':'Local workspace · Sign in to sync',returnedFromSignIn?'error':'local');renderAccount();bridge.ready=true;root.dispatchEvent(new CustomEvent('leadintel:server-ready',{detail:bridge}));return;}trace('workspaces:start');const early=await workspacesEarly;if(early.error)throw early.error;bridge.workspaces=early.workspaces;trace('workspaces:complete');pickWorkspace();renderAccount();if(!bridge.workspace){root.LeadIntelAccountCache?.failed();setStatus('Signed in · No workspace','error');return;}trace('account activation:start');const cache=await root.LeadIntelAccountCache?.activate({workspaceId:bridge.workspace.id,userId:bridge.session.user.id});trace('account activation:complete');if(cache?.changed){location.reload();return;}trace('workspace hydration:start');const stay=await hydrateAuthenticated();trace('workspace hydration:complete');if(!stay)return;root.LeadIntelAccountCache?.complete();bridge.ready=true;trace('verified UI:start');root.dispatchEvent(new CustomEvent('leadintel:server-ready',{detail:bridge}));trace('verified UI:complete');}catch(cause){bridge.startupFailure={code:cause?.code||'startup_failed',requestPath:cause?.requestPath||'',phase:cause?.phase||'startup',status:Number(cause?.status)||0};console.warn('LeadIntel server bridge:',cause);root.LeadIntelAccountCache?.failed(cause);setStatus('Local cache · Server unavailable','error');renderAccount();bridge.ready=!root.LeadIntelAccountCache;root.dispatchEvent(new CustomEvent('leadintel:server-ready',{detail:bridge}));return;}
    // Auxiliary service availability must not undo verified account access.
    const services=await Promise.allSettled([migrateLocalPipeline(),flushBrandAssetCleanup(),refreshGmailStatus(),refreshMicrosoftMailStatus()]);
    for(let index=0;index<services.length;index++){const result=services[index];if(result.status==='rejected'||(index===0&&!result.value?.ok))console.warn('LeadIntel optional startup service unavailable:',['CRM migration','asset cleanup','Gmail status','Microsoft mail status'][index]);}
  }
  function runWorkspaceSave(context,operation){
    const key=String(context.workspaceId),previous=workspaceSaveTransactions.get(key)||Promise.resolve(),account=localStorage.getItem('leadintel_account_context_v1')||'';
    const run=previous.catch(()=>{}).then(async()=>{
      if(!root.navigator?.locks?.request||typeof root.AbortController!=='function')return operation();
      const controller=new root.AbortController();let acquired=false;
      const timeout=setTimeout(()=>controller.abort(),15000);
      try{return await root.navigator.locks.request('leadintel:workspace-save:'+key,{signal:controller.signal},()=>{acquired=true;clearTimeout(timeout);return operation();});}
      catch(cause){if(!acquired&&controller.signal.aborted){setStatus('Another tab is saving · sync retrying','saving');return {saved:false,retryable:true,reason:'workspace_busy'};}throw cause;}
      finally{clearTimeout(timeout);}
    });
    const notify=(type,outcome)=>{try{if(bridge.workspace?.id!==key||(localStorage.getItem('leadintel_account_context_v1')||'')!==account)return;}catch{return;}root.dispatchEvent(new CustomEvent(type,{detail:{workspaceId:key,outcome}}));};
    const finish=outcome=>{if(workspaceSaveTransactions.get(key)!==tracked)return;workspaceSaveTransactions.delete(key);notify('leadintel:workspace-save-settled',outcome);};
    const tracked=run.then(value=>{finish(value?.saved===false?(value.retryable?'retry':'failed'):value?.saved===true?'saved':'finished');return value;},cause=>{finish('failed');throw cause;});workspaceSaveTransactions.set(key,tracked);notify('leadintel:workspace-save-started','pending');return tracked;
  }
  async function recoverAcknowledgedCheckpoint(state,workspaceId){
    if(bridge.workspace?.id!==workspaceId||!bridge.session?.authenticated||resetRecordMatchesWorkspace(SERVER_RESET_PENDING_KEY,workspaceId)||!Number.isSafeInteger(Number(state?.version))||Number(state.version)<bridge.stateVersion)return false;
    // Our own save counts whether its answer arrived (acknowledged) or the server committed it without the answer reaching us (attempted).
    if(await root.LeadIntelWorkspacePersistence?.matchesAcknowledgedWrite?.(state,workspaceId)!==true&&await root.LeadIntelWorkspacePersistence?.matchesAttemptedWrite?.(state,workspaceId)!==true||bridge.workspace?.id!==workspaceId||!bridge.session?.authenticated||resetRecordMatchesWorkspace(SERVER_RESET_PENDING_KEY,workspaceId)||Number(state.version)<bridge.stateVersion)return false;
    // The exact payload and revision came from our acknowledged PUT. Advance
    // only the CAS revision; keep the old full baseline and all newer local
    // evidence until the next complete save establishes a durable replacement.
    bridge.stateVersion=Number(state.version);rememberServerVersion(workspaceId,bridge.stateVersion);
    return true;
  }
  function workspaceSaveFailure(response,result={}){
    const detail=result?.error,message=typeof detail==='string'?detail:typeof detail?.message==='string'?detail.message:'';
    const text=response.status===413?'Workspace save exceeded the server transfer limit. Your local changes are preserved.':message||`Workspace save failed (HTTP ${response.status}). Your local changes are preserved.`;
    return Object.assign(new Error(text),{status:response.status,code:String(result?.code||detail?.code||'workspace_http_'+response.status),requestPath:'/api/customer/state',phase:'persistence'});
  }
  async function saveNow(options={}){if(bridge.conflict)return {saved:false,conflict:true,reason:'sync_conflict'};if(!bridge.session?.authenticated||!bridge.workspace)return {saved:false};
    const persistence=root.LeadIntelWorkspacePersistence;
    if(options?.saveIntent!==true&&!resetRecordMatchesWorkspace(SERVER_RESET_PENDING_KEY,bridge.workspace.id)&&typeof persistence?.saveWorkspace==='function'){
      if(persistence.hasMeaningfulWorkspaceData?.()===false)return {saved:false,skipped:true,reason:'empty_workspace'};
      clearTimeout(saveTimer);const saved=await persistence.saveWorkspace({automatic:true});return {saved:Boolean(saved),version:bridge.stateVersion};
    }
    clearTimeout(saveTimer);
    const workspaceId=bridge.workspace.id,userId=bridge.session.user?.id,account=localStorage.getItem('leadintel_account_context_v1'),queuedAt=Date.now();
    const current=()=>root.LeadIntelServerBridge===bridge&&bridge.session?.authenticated&&bridge.session.user?.id===userId&&bridge.workspace?.id===workspaceId&&localStorage.getItem('leadintel_account_context_v1')===account&&root.LeadIntelAccountCache?.current?.()!==false;
    const context={workspaceId,current,queuedAt,saveIntent:options?.saveIntent===true,explicitSave:options?.explicitSave===true};
    return runWorkspaceSave(context,()=>saveWorkspaceState(context));
  }
  // While a save is on its way, persistence knows which copy it carries, so a screen that needs only
  // one section saved (the company list form) can tell whether this save still matters to it.
  async function saveWorkspaceState(context){
    const release=root.LeadIntelWorkspacePersistence?.trackSaveData?.(root.LeadIntelWorkspacePersistence.currentWorkspaceData?.());
    try{return await sendWorkspaceState(context);}finally{release?.();}
  }
  async function sendWorkspaceState(context){
    if(!context.current()||bridge.conflict)return {saved:false};
    const startedAt=Date.now();
    const acknowledged=root.LeadIntelWorkspacePersistence?.syncedBase?.(context.workspaceId),remembered=readRememberedVersion(context.workspaceId);
    if(acknowledged?.version===remembered&&remembered>bridge.stateVersion)bridge.stateVersion=remembered;
    markDirtyLocalState();setStatus('Saving to LeadIntel…','saving');const localDataAtSaveStart=root.LeadIntelWorkspacePersistence?.currentWorkspaceData?.();const localPayload=bundle();const base=root.LeadIntelWorkspacePersistence?.syncedBase?.(context.workspaceId);let response,result;
    try{
      const prepare=root.LeadIntelWorkspacePersistence?.prepareSyncPayload;
      const syncPayload=prepare?await prepare(localPayload,{explicitSaved:context.explicitSave||root.LeadIntelWorkspacePersistence.isExplicitlySaved()}):root.LeadIntelStateBudget?.prepareForSync?.(localPayload,{maxSyncBytes:bridge.workspaceMaxSyncBytes,allowSectionPacking:bridge.workspaceStateCodec==='workspace-sections-v1',allowBundlePacking:bridge.workspaceBundleCodec==='workspace-bundle-v1',allowCompressionPacking:bridge.workspaceCompressionCodec==='workspace-lzw-v2'})?.payload||localPayload;
      if(!context.current()||bridge.conflict)return {saved:false};
      const payload={schema_version:1,version:bridge.stateVersion,payload:syncPayload};
      const request=await api(`/api/customer/state?workspace_id=${encodeURIComponent(context.workspaceId)}`,{method:'PUT',timeoutMs:SAVE_PUT_TIMEOUT_MS,body:JSON.stringify(payload),leadintelSaveIntent:context.saveIntent,leadintelExplicitSave:context.explicitSave,leadintelPreparedSync:Boolean(prepare),leadintelLocalDataAtSaveStart:localDataAtSaveStart,leadintelSaveTiming:{queueMs:Math.max(0,startedAt-context.queuedAt),packMs:Math.max(0,Date.now()-startedAt)}});
      if(!context.current())throw Object.assign(new Error('Account changed while saving'),{code:'account_context_changed'});
      response=request.response;result=request.payload;
    }
    catch(error){
      // An already dispatched request may have committed. Preserve the existing
      // account-change rejection without updating the new session's status.
      if(!context.current()||error?.code==='save_owner_changed'||error?.code==='account_context_changed')
        throw Object.assign(new Error('Account changed while saving'),{code:'account_context_changed'});
      setStatus(/500 KB|sync limit|transfer limit/i.test(String(error?.message))?'Workspace exceeds sync limit · local changes preserved':'Sync failed · local changes preserved','error');throw error;}
    if(response.status===409){
      if(Number(context.syncRetries||0)<2&&await recoverAcknowledgedCheckpoint(result.current,context.workspaceId))return saveWorkspaceState({...context,syncRetries:Number(context.syncRetries||0)+1});
      if(root.LeadIntelTaskCentre?.list?.().some(task=>['running','queued'].includes(task.status))){
        const sync=root.LeadIntelWorkspaceSync,current=result.current,version=Number(current?.version);
        const unchanged=!resetRecordMatchesWorkspace(SERVER_RESET_PENDING_KEY,context.workspaceId)&&sync&&base?.workspaceId===context.workspaceId&&base.version===Number(readDirtyLocalState()?.base_version??bridge.stateVersion)&&Number.isSafeInteger(version)&&version>bridge.stateVersion&&current?.payload&&sync.equal(sync.project(base.payload),sync.project(root.LeadIntelStateBudget?.restoreFromSync?.(current.payload)||current.payload));
        if(unchanged){
          // Another save advanced only the revision. Retry the live local data
          // without applying storage or reloading an active research module.
          // Keep its original baseline until the PUT is acknowledged, so a
          // subsequent real remote edit still reaches the conflict gate.
          bridge.stateVersion=version;
          if(Number(context.syncRetries||0)<2)return saveWorkspaceState({...context,syncRetries:Number(context.syncRetries||0)+1});
          setStatus('Changes preserved · sync retrying','saving');scheduleSave();return {saved:false,retryable:true,reason:'concurrent_save',version:bridge.stateVersion};
        }
        setStatus('Research running · changes preserved for sync retry','saving');scheduleSave();return {saved:false,retryable:true,reason:'research_in_progress',version:bridge.stateVersion};
      }
      const reconciled=!resetRecordMatchesWorkspace(SERVER_RESET_PENDING_KEY,context.workspaceId)&&await reconcileServerState(result.current,base);if(bridge.workspace?.id!==context.workspaceId)return {saved:false,reason:'workspace_changed'};if(reconciled){if(!hasDirtyLocalState()){location.reload();return {saved:true,version:bridge.stateVersion};}if(Number(context.syncRetries||0)>=2){setStatus('Changes preserved · sync retrying','saving');scheduleSave();return {saved:false,retryable:true,reason:'concurrent_save',version:bridge.stateVersion};}const retried=await saveWorkspaceState({...context,reconciled:true,syncRetries:Number(context.syncRetries||0)+1});if(retried.saved&&!retried.dirty&&Number(context.syncRetries||0)===0)location.reload();return retried;}bridge.stateVersion=Number(result.current?.version)||bridge.stateVersion;sessionStorage.setItem(CONFLICT_KEY,'Server state changed in another session. Your local changes were preserved and were not overwritten.');await enterConflict(result.current);return {saved:false,conflict:true};
    }
    if(!response.ok){setStatus('Sync failed · Local cache safe','error');throw workspaceSaveFailure(response,result);}if(result?.saved===false){setStatus('Sync skipped · Local cache safe','error');return {saved:false,version:bridge.stateVersion};}const savedWorkspaceId=context.workspaceId;bridge.stateVersion=Math.max(Number(result.version)||bridge.stateVersion+1,readRememberedVersion(savedWorkspaceId));rememberServerVersion(savedWorkspaceId,bridge.stateVersion);sessionStorage.setItem(HYDRATION_KEY,`${savedWorkspaceId}:${bridge.stateVersion}`);const latestLocalPayload=bundle(),hasNewerLocalState=!(root.LeadIntelWorkspaceSync?.contentEqual?.(latestLocalPayload,localPayload)??sameWorkspacePayload(latestLocalPayload,localPayload));if(hasNewerLocalState)rebaseDirtyLocalState();else clearDirtyLocalState();bridge.conflict=false;bridge.conflictState=null;bridge.conflictDetails=null;renderConflictActions();setStatus(hasNewerLocalState?'Unsaved changes · click Save workspace':'Synced to LeadIntel',hasNewerLocalState?'saving':'synced');const afterSave=root.LeadIntelWorkspaceResetHygiene?.afterWorkspaceSaved;if(typeof afterSave==='function')void Promise.resolve(afterSave(savedWorkspaceId)).catch(cause=>console.warn('LeadIntel brand asset reset cleanup:',cause));root.dispatchEvent(new CustomEvent('leadintel:server-synced'));return {saved:true,version:bridge.stateVersion,dirty:hasNewerLocalState};
  }
  async function reconcileServerState(state,base){
    const sync=root.LeadIntelWorkspaceSync,workspaceId=bridge.workspace?.id;
    if(!sync||!workspaceId||!state?.payload||!Number.isSafeInteger(Number(state.version)))return false;
    const local=bundle(),server=root.LeadIntelStateBudget?.restoreFromSync?.(state.payload)||state.payload;
    const identical=sync.equal(sync.project(local),sync.project(server));
    const result=identical?{safe:true,payload:local}:base?.workspaceId===workspaceId&&base.version===Number(readDirtyLocalState()?.base_version??bridge.stateVersion)?sync.merge(base.payload,local,server,{localBase:base.localPayload||base.payload}):null;
    if(!result?.safe){bridge.conflictDetails={reason:result?'overlapping_changes':'baseline_unavailable',paths:result?.conflicts||[],localVersion:Number(readDirtyLocalState()?.base_version??bridge.stateVersion),serverVersion:Number(state.version)};return false;}
    // Keep both sides before applying even a conflict-free merge. Quota/network failures
    // must retain the local draft and leave the review gate closed.
    try{await preserveSyncRecovery(state,'safe_merge');if(bridge.workspace?.id!==workspaceId||!sameWorkspacePayload(local,bundle()))return false;}catch{if(bridge.workspace?.id!==workspaceId)return false;bridge.conflictDetails={reason:'recovery_storage_failed',paths:[],serverVersion:Number(state.version)};return false;}
    try{applyPayload(result.payload);}catch{
      try{applyPayload(local);}catch{}return false;
    }
    bridge.stateVersion=Number(state.version);
    rememberServerVersion(workspaceId,bridge.stateVersion);bridge.conflict=false;bridge.conflictState=null;bridge.conflictDetails=null;
    sessionStorage.removeItem(CONFLICT_KEY);
    if(sync.equal(sync.project(result.payload),sync.project(server))){
      clearDirtyLocalState();sessionStorage.setItem(HYDRATION_KEY,`${workspaceId}:${bridge.stateVersion}`);
      await root.LeadIntelWorkspacePersistence?.snapshotFromServerPayload?.(state.payload,{workspaceId,version:bridge.stateVersion,localData:root.LeadIntelWorkspacePersistence.currentWorkspaceData(),dirty:false});
      renderConflictActions();setStatus('Synced to LeadIntel','synced');root.dispatchEvent(new CustomEvent('leadintel:server-synced'));
    }else{
      await root.LeadIntelWorkspacePersistence?.snapshotFromServerPayload?.(server,{workspaceId,version:bridge.stateVersion});
      rebaseDirtyLocalState();setStatus('Combining non-overlapping changes…','saving');scheduleSave();
    }
    return true;
  }
  async function readSyncRecovery(workspaceId){
    const loaded=root.LeadIntelAccountCache?.readRecoveryPointer?await root.LeadIntelAccountCache.readRecoveryPointer(RECOVERY_KEY,{workspaceId}):null;
    let stored=loaded?.pointer||null;if(!loaded)try{stored=JSON.parse(localStorage.getItem(RECOVERY_KEY)||'null');}catch{}
    if(!stored||stored.workspace_id!==workspaceId)return null;
    if(stored.format===INDEXED_RECOVERY_FORMAT){
      if(!root.LeadIntelAccountCache?.readRecoverySnapshot)throw new Error('Durable recovery storage is unavailable');
      stored=loaded?loaded.record:await root.LeadIntelAccountCache.readRecoverySnapshot(stored.key);
      if(stored?.workspace_id!==workspaceId)throw new Error('Recovery backup belongs to another workspace');
    }
    const record=root.LeadIntelStateBudget?.restoreRecoveryRecord?.(stored)||stored;
    if(record?.workspace_id!==workspaceId)throw new Error('Recovery backup belongs to another workspace');
    return record;
  }
  async function preserveSyncRecovery(state,source){
    // Commit both versions before replacing any working state. Large backups
    // use the existing durable archive when localStorage cannot hold them.
    const workspaceId=bridge.workspace.id,previous=await readSyncRecovery(workspaceId);
    if(bridge.workspace?.id!==workspaceId)throw new Error('Workspace changed during recovery');
    const original=previous?.original,local=bundle(),record={schema_version:1,workspace_id:workspaceId,created_at:new Date().toISOString(),source,conflict:bridge.conflictDetails||null,original:original||{local,server:state},local,server:state};
    const packed=root.LeadIntelWorkspacePersistence?.encodeRecoveryRecord?await root.LeadIntelWorkspacePersistence.encodeRecoveryRecord(record):root.LeadIntelStateBudget?.packRecoveryRecord?.(record)||record;
    if(bridge.workspace?.id!==workspaceId)throw new Error('Workspace changed during recovery');
    const expectedPointer=localStorage.getItem(RECOVERY_KEY),encoded=JSON.stringify(packed);
    // A large inline backup can fit now yet consume the headroom needed for
    // the next evidence checkpoint. Publish it durably before filling storage.
    if(root.indexedDB&&root.LeadIntelAccountCache?.publishRecoverySnapshot&&(root.TextEncoder?new root.TextEncoder().encode(encoded).byteLength:encoded.length*2)>64*1024){
      await root.LeadIntelAccountCache.publishRecoverySnapshot(packed,{pointerKey:RECOVERY_KEY,expectedPointer,eligibleBaseline:root.LeadIntelWorkspacePersistence?.isAcknowledgedBaseline,deferMaintenance:true,encodePointer:key=>JSON.stringify({format:INDEXED_RECOVERY_FORMAT,workspace_id:workspaceId,key})});
      if(bridge.workspace?.id!==workspaceId)throw new Error('Workspace changed during recovery');
      renderConflictActions();return;
    }
    try{localStorage.setItem(RECOVERY_KEY,encoded);}
    catch(cause){
      if(cause?.name!=='QuotaExceededError'||!root.LeadIntelAccountCache?.saveRecoverySnapshot)throw cause;
      if(root.LeadIntelAccountCache.publishRecoverySnapshot){
        await root.LeadIntelAccountCache.publishRecoverySnapshot(packed,{pointerKey:RECOVERY_KEY,expectedPointer,eligibleBaseline:root.LeadIntelWorkspacePersistence?.isAcknowledgedBaseline,deferMaintenance:true,encodePointer:key=>JSON.stringify({format:INDEXED_RECOVERY_FORMAT,workspace_id:workspaceId,key})});
        if(bridge.workspace?.id!==workspaceId)throw new Error('Workspace changed during recovery');
        renderConflictActions();return;
      }
      const key=await root.LeadIntelAccountCache.saveRecoverySnapshot(packed);
      if(bridge.workspace?.id!==workspaceId)throw new Error('Workspace changed during recovery');
      localStorage.setItem(RECOVERY_KEY,JSON.stringify({format:INDEXED_RECOVERY_FORMAT,workspace_id:workspaceId,key}));
    }
    renderConflictActions();
  }
  async function downloadSyncRecovery(){
    try{
      const workspaceId=bridge.workspace?.id;if(!workspaceId)return false;
      const recovery=await readSyncRecovery(workspaceId);if(!recovery||bridge.workspace?.id!==workspaceId)return false;
      const url=URL.createObjectURL(new Blob([JSON.stringify(recovery,null,2)],{type:'application/json'}));
      const link=document.createElement('a');link.href=url;link.download='leadintel-sync-recovery.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return true;
    }catch{showToast('Recovery copy could not be read. Your stored versions are preserved.');return false;}
  }
  async function resolveSyncConflict(source,epoch=conflictResolutionEpoch){
    // A rehydrated conflict may have no in-memory snapshot. Explicit recovery
    // must fetch the current server version below, never silently become a no-op.
    if(!bridge.workspace)return {resolved:false};
    // The deadline in startConflictResolution cannot cancel this attempt; it
    // bumps the epoch instead. After every await, an expired attempt must stop
    // without applying state, saving, or touching the newer attempt's locks.
    const expired=()=>epoch!==conflictResolutionEpoch;
    const workspaceId=bridge.workspace.id;let latestState=bridge.conflictState;
    clearTimeout(saveTimer);setConflictBusy(true);setStatus('Resolving sync conflict…','saving');
    try{
      for(let attempt=0;attempt<3;attempt++){
        const base=root.LeadIntelWorkspacePersistence?.syncedBase?.(workspaceId);
        const baseVersion=Number(readDirtyLocalState()?.base_version??bridge.stateVersion);
        const state=await fetchWorkspaceState();
        if(expired()||bridge.workspace?.id!==workspaceId)return {resolved:false};
        const local=bundle();
        latestState=state;await preserveSyncRecovery(state,source);if(expired()||bridge.workspace?.id!==workspaceId)return {resolved:false,source,saved:false,reason:'workspace_changed'};if(!sameWorkspacePayload(local,bundle()))continue;
        // A conflict choice applies only to overlapping edits. Keep unrelated
        // Profile answers, settings, drafts and templates from both sessions.
        if(base?.workspaceId===workspaceId&&base.version===baseVersion&&root.LeadIntelWorkspaceSync&&state.payload){
          const server=root.LeadIntelStateBudget?.restoreFromSync?.(state.payload)||state.payload;
          const combined=root.LeadIntelWorkspaceSync.merge(base.payload,local,server,{localBase:base.localPayload||base.payload,conflictPreference:source});
          try{applyPayload(combined.payload);}catch(cause){try{applyPayload(local);}catch{}throw cause;}
          await root.LeadIntelWorkspacePersistence?.snapshotFromServerPayload?.(state.payload,{workspaceId,version:Number(state.version),dirty:true});
          if(expired())return {resolved:false,source,saved:false,reason:'superseded'};
          bridge.conflict=false;bridge.conflictState=null;bridge.conflictDetails=null;sessionStorage.removeItem(CONFLICT_KEY);
          rebaseDirtyLocalState();renderConflictActions();setStatus('Saving combined changes…','saving');
          const result=await saveNow({saveIntent:true,explicitSave:true});
          if(expired())return {resolved:false,source,saved:false,reason:'superseded'};
          if(result.saved){location.reload();return {resolved:true,source,combined:true,...result};}
          if(!result.conflict)throw new Error('Combined changes could not be saved; retry recovery');
          continue;
        }
        if(source==='server'){
          applyPayload(state.payload);bridge.stateVersion=Number(state.version)||0;
          rememberServerVersion(workspaceId,bridge.stateVersion);clearDirtyLocalState();
          bridge.conflict=false;bridge.conflictState=null;bridge.conflictDetails=null;sessionStorage.removeItem(CONFLICT_KEY);
          sessionStorage.setItem(HYDRATION_KEY,`${workspaceId}:${bridge.stateVersion}`);
          await root.LeadIntelWorkspacePersistence?.snapshotFromServerPayload?.(state.payload,{workspaceId,version:bridge.stateVersion,localData:root.LeadIntelWorkspacePersistence.currentWorkspaceData(),dirty:false});
          if(expired())return {resolved:false,source,saved:false,reason:'superseded'};
          renderConflictActions();setStatus('Synced to LeadIntel','synced');root.dispatchEvent(new CustomEvent('leadintel:server-synced'));location.reload();return {resolved:true,source};
        }
        bridge.conflict=false;bridge.conflictState=null;bridge.conflictDetails=null;sessionStorage.removeItem(CONFLICT_KEY);
        rebaseDirtyLocalState();renderConflictActions();setStatus('Saving local changes…','saving');
        const result=await saveNow({saveIntent:true,explicitSave:true});
        if(expired())return {resolved:false,source,saved:false,reason:'superseded'};
        if(result.saved){showToast('Your local changes are now saved. A recovery copy of both versions is available.');return {resolved:true,source,...result};}
        if(!result.conflict)throw new Error('Workspace save was not completed; retry recovery');
      }
      // Three attempts failed without an exception. Without a message this
      // reads as a dead button; say what happened and what to do next.
      if(expired())return {resolved:false,source,saved:false,reason:'superseded'};
      renderConflictActions();setStatus('Sync conflict · retry needed','error');showToast('The workspace changed again while saving your choice. Close other LeadIntel tabs and devices, then click your choice once more. Both versions remain preserved.');
      return {resolved:false,source,saved:false,conflict:true};
    }catch(cause){
      if(expired())return {resolved:false,source,saved:false,reason:'superseded'};
      if(bridge.workspace?.id!==workspaceId)return {resolved:false,source,saved:false,reason:'workspace_changed'};
      bridge.conflict=true;bridge.conflictState=bridge.conflictState||latestState;renderConflictActions();setStatus('Recovery failed · local changes preserved','error');showToast(`Could not resolve sync: ${String(cause?.message||'Request failed').slice(0,180)}. Both versions are preserved.`);return {resolved:false,source,saved:false,error:String(cause?.message||cause)};
    }finally{if(!expired())setConflictBusy(false);}
  }
  function setConflictBusy(busy){bridge.resolvingSync=busy;for(const element of document.querySelectorAll?.('.step-view, .sidebar, [role=dialog]')||[]){if(busy){element.dataset.syncWasInert=String(element.inert);element.inert=true;}else if(element.dataset.syncWasInert!==undefined){element.inert=element.dataset.syncWasInert==='true';delete element.dataset.syncWasInert;}}if(busy)root.dispatchEvent(new CustomEvent('leadintel:sync-resolving'));for(const id of ['server-use-server','server-keep-local']){const button=document.getElementById(id);if(button)button.disabled=busy;}document.getElementById('server-conflict-actions')?.setAttribute('aria-busy',String(busy));if(!busy)root.dispatchEvent(new CustomEvent('leadintel:sync-settled'));}
  // One resolution at a time, but never a permanent latch: if an attempt
  // outlives the deadline, release the latch and the busy lock so the buttons
  // work again without a page reload. The late attempt, if it ever finishes,
  // only re-renders an already settled state.
  const CONFLICT_RESOLUTION_DEADLINE_MS=90000;
  function startConflictResolution(source){
    if(conflictResolution)return conflictResolution;
    let settled=false;
    const epoch=++conflictResolutionEpoch;
    const attempt=resolveSyncConflict(source,epoch).finally(()=>{settled=true;if(conflictResolution===wrapped)conflictResolution=null;});
    const wrapped=Promise.race([attempt,new Promise(resolve=>{setTimeout(()=>{
      if(settled)return;
      // Expire the overdue attempt before unlocking: Promise.race cannot
      // cancel it, so the epoch check inside resolveSyncConflict keeps it from
      // applying state or touching the locks of a later choice.
      conflictResolutionEpoch++;
      if(conflictResolution===wrapped)conflictResolution=null;
      setConflictBusy(false);renderConflictActions();
      setStatus('Sync resolution timed out · local changes preserved','error');
      showToast('Resolving sync is taking too long. Your work is preserved. Reload the page, then click your choice again.');
      resolve({resolved:false,source,saved:false,timedOut:true});
    },CONFLICT_RESOLUTION_DEADLINE_MS);})]);
    conflictResolution=wrapped;return wrapped;
  }
  function resolveConflictUseServer(){return startConflictResolution('server');}
  function resolveConflictKeepLocal(){return startConflictResolution('local');}

  function signIn(provider='google'){const routes={google:'/api/auth/google/start',microsoft:'/api/auth/microsoft/start'},selected=provider==='microsoft'?'microsoft':'google';location.href=endpoint(`${routes[selected]}?return_to=${encodeURIComponent(returnTo())}`);}
  async function signOut(){
    try{await root.LeadIntelAccountCache?.checkpoint();const {response}=await api('/api/logout',{method:'POST'});if(!response.ok)throw new Error('Sign-out failed. Your workspace is still open.');await root.LeadIntelAccountCache?.detach();bridge.ready=false;bridge.session=null;localStorage.removeItem?.(AUTH_PROVIDER_KEY);sessionStorage.removeItem(HYDRATION_KEY);const signedOut='/?access=signed-out';if(typeof location.replace==='function')location.replace(signedOut);else location.href=signedOut;return {ok:true};}
    catch(cause){showToast(String(cause?.message||'Unable to preserve your workspace before signing out.'));return {ok:false};}
  }
  async function switchProvider(provider='google'){const routes={google:'/api/auth/google/start',microsoft:'/api/auth/microsoft/start'},selected=provider==='microsoft'?'microsoft':'google';try{await root.LeadIntelAccountCache?.checkpoint();const {response}=await api('/api/logout',{method:'POST'});if(!response.ok)throw new Error('Unable to switch workspace account.');await root.LeadIntelAccountCache?.detach();}catch(cause){showToast(String(cause?.message||'Unable to switch workspace account.'));return {ok:false};}bridge.ready=false;bridge.session=null;location.href=endpoint(`${routes[selected]}?return_to=${encodeURIComponent(returnTo())}`);return {ok:true};}
  async function selectWorkspace(id){if(!bridge.workspaces.some(item=>item.id===id)||id===bridge.workspace?.id)return;if(hasDirtyLocalState()||bridge.conflict){const message=bridge.conflict?'Resolve the current sync conflict before switching workspaces.':'Finish syncing before switching workspaces.';setStatus(message,bridge.conflict?'error':'saving');showToast(message);const select=document.getElementById('server-workspace-select');if(select&&bridge.workspace)select.value=bridge.workspace.id;return;}if(root.LeadIntelAccountCache){try{await root.LeadIntelAccountCache.activate({workspaceId:id,userId:bridge.session.user.id});}catch(cause){showToast(String(cause?.message));return;}}else clearCustomerCache();localStorage.setItem(WORKSPACE_KEY,id);sessionStorage.removeItem(HYDRATION_KEY);location.reload();}
  function brandAssetContext(kind){
    if(!bridge.session?.authenticated)throw new Error('Sign in to manage brand assets');
    if(!bridge.workspace?.id)throw new Error('No workspace selected');
    const normalized=String(kind||'').trim().toLowerCase();
    if(!BRAND_ASSET_KINDS.has(normalized))throw new TypeError('Brand asset kind must be logo, headshot, or banner');
    return {kind:normalized,workspaceId:bridge.workspace.id};
  }
  function assetError(response,payload,fallback){const error=new Error(payload?.error||fallback);error.status=response.status;return error;}
  function emitBrandAssetEvent(type,detail){try{root.dispatchEvent?.(new CustomEvent(type,{detail}));}catch{}}
  function brandAssetResetGeneration(workspaceId){return Number(brandAssetResetGenerations.get(String(workspaceId||'')))||0;}
  function invalidateBrandAssetTransactions(workspaceId=localWorkspaceId()){
    const key=String(workspaceId||'');if(!key)return 0;const generation=brandAssetResetGeneration(key)+1;brandAssetResetGenerations.set(key,generation);emitBrandAssetEvent('leadintel:brand-asset-reset-generation',{workspaceId:key,generation});return generation;
  }
  function resetRecordMatchesWorkspace(key,workspaceId){try{const raw=localStorage.getItem(key);if(!raw)return false;if(raw==='1')return true;const value=JSON.parse(raw),intended=String(value?.workspace_id||'');return intended?intended===String(workspaceId):bridge.workspaces.length===1;}catch{return false;}}
  function brandAssetResetPending(workspaceId){return resetRecordMatchesWorkspace(SERVER_RESET_PENDING_KEY,workspaceId)||resetRecordMatchesWorkspace(ASSET_RESET_CLEANUP_KEY,workspaceId);}
  function captureBrandAssetOperation(context){const main=parse(KEYS.main);return {generation:brandAssetResetGeneration(context.workspaceId),identityPresent:Object.prototype.hasOwnProperty.call(main,'brandIdentity')&&main.brandIdentity!==null};}
  function brandAssetOperationCancelled(context,operation){const main=parse(KEYS.main),identityPresent=Object.prototype.hasOwnProperty.call(main,'brandIdentity')&&main.brandIdentity!==null;return brandAssetResetGeneration(context.workspaceId)!==operation.generation||brandAssetResetPending(context.workspaceId)||(operation.identityPresent&&!identityPresent);}
  function readBrandAssetCleanup(){try{const value=JSON.parse(localStorage.getItem(BRAND_ASSET_CLEANUP_KEY)||'[]');return Array.isArray(value)?value:[];}catch{return [];}}
  function writeBrandAssetCleanup(value){if(value.length)localStorage.setItem(BRAND_ASSET_CLEANUP_KEY,JSON.stringify(value));else localStorage.removeItem(BRAND_ASSET_CLEANUP_KEY);}
  function queueBrandAssetCleanup({workspaceId,kind,id,reason}){try{const queue=readBrandAssetCleanup();if(!queue.some(item=>item.workspace_id===workspaceId&&item.id===id))queue.push({workspace_id:workspaceId,kind,id,reason,queued_at:Date.now(),attempts:0});writeBrandAssetCleanup(queue);return {queued:true,warning:false};}catch(error){const detail={workspaceId,kind,id,reason,queued:false,message:String(error?.message||error)};emitBrandAssetEvent('leadintel:brand-asset-cleanup-warning',detail);try{console.warn('LeadIntel brand asset cleanup could not be queued',detail);}catch{}return {queued:false,warning:true,error};}}
  function runBrandAssetTransaction(context,operation){
    const key=String(context.workspaceId),previous=brandAssetTransactions.get(key)||Promise.resolve();
    const run=previous.catch(()=>{}).then(()=>operation());
    const tracked=run.then(value=>{if(brandAssetTransactions.get(key)===tracked)brandAssetTransactions.delete(key);return value;},cause=>{if(brandAssetTransactions.get(key)===tracked)brandAssetTransactions.delete(key);throw cause;});
    brandAssetTransactions.set(key,tracked);return tracked;
  }
  async function deleteBrandAssetRequest(context,id){
    const {response,payload}=await api(`/api/customer/brand-assets/${encodeURIComponent(id)}?workspace_id=${encodeURIComponent(context.workspaceId)}`,{method:'DELETE'});
    if(response.status===409&&payload?.retained===true)return {ok:true,status:409,...payload};
    if(!response.ok&&response.status!==404)throw assetError(response,payload,'Brand asset removal failed');
    return {ok:true,status:response.status,...payload};
  }
  async function cleanupManagedAsset(context,asset,reason){
    if(!asset?.id||!BRAND_ASSET_ID.test(String(asset.id)))return {deleted:true,queued:false};
    try{const result=await deleteBrandAssetRequest(context,String(asset.id));return {deleted:result.status!==409,retained:result.status===409,queued:false,result};}
    catch(error){const queue=queueBrandAssetCleanup({workspaceId:context.workspaceId,kind:context.kind,id:String(asset.id),reason});return {deleted:false,queued:queue.queued,warning:queue.warning,error,queueError:queue.error};}
  }
  async function flushBrandAssetCleanup(){
    if(!bridge.session?.authenticated||!bridge.workspace?.id){const detail={attempted:0,deleted:0,failed:0};emitBrandAssetEvent('leadintel:brand-asset-cleanup',detail);return detail;}
    const queue=readBrandAssetCleanup(),remaining=[];let attempted=0,deleted=0,failed=0;
    for(const item of queue){
      if(item?.workspace_id!==bridge.workspace.id){remaining.push(item);continue;}
      if(!BRAND_ASSET_KINDS.has(item.kind)||!BRAND_ASSET_ID.test(String(item.id||'')))continue;
      attempted++;
      try{await deleteBrandAssetRequest({workspaceId:item.workspace_id,kind:item.kind},item.id);deleted++;}
      catch{failed++;remaining.push({...item,attempts:(Number(item.attempts)||0)+1,last_attempt_at:Date.now()});}
    }
    writeBrandAssetCleanup(remaining);const detail={attempted,deleted,failed};emitBrandAssetEvent('leadintel:brand-asset-cleanup',detail);return detail;
  }
  function writeMainRaw(value){suppress=true;try{if(value===null)localStorage.removeItem(KEYS.main);else localStorage.setItem(KEYS.main,value);}finally{suppress=false;}}
  function requestedBrandIdentity(current,kind,asset){return {...current,status:'draft',assets:{...current.assets,[kind]:asset}};}
  function assetTransactionResult(options,asset,identity,cleanup){return options?.returnTransaction?{asset,identity,cleanupQueued:Boolean(cleanup?.queued),cleanupWarning:Boolean(cleanup?.warning)}:asset;}
  async function cancelBrandAssetReplacement(context,asset){const cleanup=await cleanupManagedAsset(context,asset,'reset-cancelled');const result={cancelled:true,reset:true,asset:null,identity:null,cleanupQueued:Boolean(cleanup.queued),cleanupWarning:Boolean(cleanup.warning)};emitBrandAssetEvent('leadintel:brand-asset-transaction',{workspaceId:context.workspaceId,kind:context.kind,committed:false,cancelled:true,reset:true,rollbackDeleted:cleanup.deleted,cleanupQueued:cleanup.queued,cleanupWarning:Boolean(cleanup.warning)});return result;}
  function sameBrandAsset(left,right){const a=safeBrandAsset(left),b=safeBrandAsset(right);return a&&b?a.id===b.id:!a&&!b;}
  function rollbackBrandAssetMutation(context,failedAsset,previousAsset){try{const currentMain=parse(KEYS.main),currentIdentity=safeBrandIdentity(currentMain.brandIdentity)||safeBrandIdentity({});if(!sameBrandAsset(currentIdentity.assets?.[context.kind],failedAsset))return false;const restored={...currentIdentity,assets:{...currentIdentity.assets,[context.kind]:previousAsset||null}};writeMainRaw(JSON.stringify({...currentMain,brandIdentity:restored}));return true;}catch(cause){emitBrandAssetEvent('leadintel:brand-asset-restore-failed',{message:String(cause?.message||cause)});return false;}}
  async function commitBrandAssetReplacement(context,nextAsset,options={},operation){
    if(brandAssetOperationCancelled(context,operation))return cancelBrandAssetReplacement(context,nextAsset);
    let previousAsset=null,safeNext=null,nextIdentity=null;
    try{
      const previousMain=parse(KEYS.main),previousIdentity=safeBrandIdentity(previousMain.brandIdentity)||safeBrandIdentity({});
      previousAsset=safeBrandAsset(previousIdentity.assets?.[context.kind]);
      safeNext=safeBrandAsset(nextAsset);
      if(!safeNext)throw new Error('Brand asset upload returned an invalid managed asset');
      nextIdentity=requestedBrandIdentity(previousIdentity,context.kind,safeNext);
      writeMainRaw(JSON.stringify({...previousMain,brandIdentity:nextIdentity}));
      const saved=await saveNow({saveIntent:true});
      if(!saved?.saved)throw new Error(saved?.conflict?'Workspace save conflict':'Workspace save failed');
    }catch(cause){
      rollbackBrandAssetMutation(context,safeNext,previousAsset);
      const rollback=await cleanupManagedAsset(context,safeNext||nextAsset,safeNext?'rollback':'invalid-response');
      emitBrandAssetEvent('leadintel:brand-asset-transaction',{workspaceId:context.workspaceId,kind:context.kind,committed:false,rollbackDeleted:rollback.deleted,cleanupQueued:rollback.queued,cleanupWarning:Boolean(rollback.warning)});
      throw cause;
    }
    const retired=previousAsset?.id&&previousAsset.id!==safeNext.id
      ?await cleanupManagedAsset(context,previousAsset,'replaced')
      :{deleted:false,queued:false,retained:false};
    emitBrandAssetEvent('leadintel:brand-asset-transaction',{workspaceId:context.workspaceId,kind:context.kind,committed:true,rollbackDeleted:false,cleanupQueued:retired.queued,cleanupWarning:Boolean(retired.warning)});
    return assetTransactionResult(options,safeNext,nextIdentity,retired);
  }
  async function uploadBrandAsset(kind,file,options={}){
    const context=brandAssetContext(kind);
    const operation=captureBrandAssetOperation(context);
    if(!file||typeof file!=='object')throw new TypeError('A brand image file is required');
    return runBrandAssetTransaction(context,async()=>{
      const form=new FormData();form.append('kind',context.kind);form.append('file',file);
      if(typeof options.altText==='string'&&options.altText.trim())form.append('alt_text',options.altText.trim());
      const {response,payload}=await api(`/api/customer/brand-assets?workspace_id=${encodeURIComponent(context.workspaceId)}`,{method:'POST',body:form});
      if(!response.ok)throw assetError(response,payload,'Brand asset upload failed');
      if(!payload?.asset)throw new Error('Brand asset upload returned no managed asset');
      return commitBrandAssetReplacement(context,payload.asset,options,operation);
    });
  }
  async function importBrandAsset(kind,url,options={}){
    const context=brandAssetContext(kind);
    const fallback='Automatic logo copy was blocked by the website or browser. Download the image and upload it using the Logo field.';
    let source,website;
    try{source=new URL(String(url||''));website=new URL(String(options.expectedWebsite||''));}catch{throw new Error(fallback);}
    if(source.protocol!=='https:'||website.protocol!=='https:'||source.origin!==website.origin)throw new Error(fallback);
    let response;
    try{response=await fetch(source.href,{method:'GET',mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',headers:{Accept:'image/png,image/jpeg,image/webp'}});}
    catch{throw new Error(fallback);}
    if(!response.ok||!response.url||new URL(response.url).origin!==source.origin)throw new Error(fallback);
    const mimeType=String(response.headers.get('Content-Type')||'').split(';',1)[0].trim().toLowerCase();
    const limit=context.kind==='logo'?2*1024*1024:5*1024*1024;
    const declaredSize=Number(response.headers.get('Content-Length'));
    if(!['image/png','image/jpeg','image/webp'].includes(mimeType)||(Number.isFinite(declaredSize)&&declaredSize>limit))throw new Error(fallback);
    const blob=await response.blob();
    if(blob.size<1||blob.size>limit||String(blob.type||'').split(';',1)[0].toLowerCase()!==mimeType)throw new Error(fallback);
    const extension={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'}[mimeType];
    const file=typeof File==='function'?new File([blob],`website-${context.kind}.${extension}`,{type:mimeType}):blob;
    return uploadBrandAsset(context.kind,file,{...options,altText:options.altText||'Company logo'});
  }
  function removalResult(options,deleted,identity,cleanup){return options?.returnTransaction?{asset:null,identity,cleanupQueued:Boolean(cleanup?.queued),cleanupWarning:Boolean(cleanup?.warning)}:deleted;}
  function cancelBrandAssetRemoval(context){const result={cancelled:true,reset:true,asset:null,identity:null,cleanupQueued:false,cleanupWarning:false};emitBrandAssetEvent('leadintel:brand-asset-transaction',{workspaceId:context.workspaceId,kind:context.kind,committed:false,cancelled:true,reset:true,removed:false,cleanupQueued:false,cleanupWarning:false});return result;}
  async function commitBrandAssetRemoval(context,asset,options={},operation){
    if(brandAssetOperationCancelled(context,operation))return cancelBrandAssetRemoval(context);
    const previousMain=parse(KEYS.main),previousIdentity=safeBrandIdentity(previousMain.brandIdentity)||safeBrandIdentity({});
    const previousAsset=safeBrandAsset(previousIdentity.assets?.[context.kind])||safeBrandAsset(asset)||(BRAND_ASSET_ID.test(String(asset||''))?{id:String(asset)}:null);
    if(!previousAsset)throw new TypeError('A valid managed brand asset is required');
    const nextIdentity=requestedBrandIdentity(previousIdentity,context.kind,null);
    try{
      writeMainRaw(JSON.stringify({...previousMain,brandIdentity:nextIdentity}));
      const saved=await saveNow({saveIntent:true});
      if(!saved?.saved)throw new Error(saved?.conflict?'Workspace save conflict':'Workspace save failed');
    }catch(cause){rollbackBrandAssetMutation(context,null,previousAsset);throw cause;}
    const cleanup=await cleanupManagedAsset(context,previousAsset,'removed');
    emitBrandAssetEvent('leadintel:brand-asset-transaction',{workspaceId:context.workspaceId,kind:context.kind,committed:true,removed:true,cleanupQueued:cleanup.queued,cleanupWarning:Boolean(cleanup.warning)});
    return removalResult(options,cleanup.result||{ok:cleanup.deleted,status:cleanup.deleted?200:0,asset_id:previousAsset.id,queued:cleanup.queued,cleanup_warning:Boolean(cleanup.warning)},nextIdentity,cleanup);
  }
  async function deleteBrandAsset(kind,asset,options={}){
    const context=brandAssetContext(kind);const id=typeof asset==='string'?asset:String(asset?.id||'');
    if(!BRAND_ASSET_ID.test(id))throw new TypeError('A valid managed brand asset is required');
    if(options?.cleanupOnly===true)return runBrandAssetTransaction(context,async()=>{const cleanup=await cleanupManagedAsset(context,{id},'reset');return cleanup.result||{ok:cleanup.deleted,status:cleanup.deleted?200:0,asset_id:id,queued:cleanup.queued,cleanup_warning:Boolean(cleanup.warning)};});
    const operation=captureBrandAssetOperation(context);
    return runBrandAssetTransaction(context,()=>commitBrandAssetRemoval(context,asset,options,operation));
  }
  async function deleteAllBrandAssets(){
    if(!bridge.session?.authenticated||!bridge.workspace?.id)return {ok:false,status:401,error:'Sign in to reset brand assets'};
    const workspaceId=bridge.workspace.id;
    const {response,payload}=await api(`/api/customer/brand-assets?workspace_id=${encodeURIComponent(workspaceId)}`,{method:'DELETE'});
    if(!response.ok)throw assetError(response,payload,'Workspace brand asset reset failed');
    return {ok:true,status:response.status,deleted:Number(payload?.deleted)||0};
  }
  function crmPath(path=''){if(!bridge.workspace)throw new Error('No workspace selected');const join=path.includes('?')?'&':'?';return `/api/crm${path}${join}workspace_id=${encodeURIComponent(bridge.workspace.id)}`;}
  async function readWorkspaceResource(path,options={}){
    const selected=bridge.workspace,id=selected?.id,userId=String(bridge.session?.user?.id||'');
    if(!bridge.session?.authenticated||!id)return {ok:false,status:401,error:'Sign in and choose a workspace.'};
    if(options.workspaceId&&options.workspaceId!==id)return {ok:false,status:409,error:'Workspace changed. Refresh the view.'};
    const query=new URLSearchParams({workspace_id:id});
    if(path==='/api/research/costs'&&options.before)query.set('before',String(options.before));
    for(const name of ['start','end'])if(options[name])query.set(name,String(options[name]));
    const {response,payload}=await api(path+'?'+query,{method:'GET',signal:options.signal,timeoutMs:25000});
    if(root.LeadIntelServerBridge!==bridge||!bridge.session?.authenticated||bridge.workspace!==selected||bridge.workspace?.id!==id||String(bridge.session?.user?.id||'')!==userId)return {ok:false,status:409,error:'Workspace or account changed. Refresh the view.'};
    return {...payload,ok:response.ok,status:response.status};
  }
  async function getResearchCosts(options={}){return readWorkspaceResource('/api/research/costs',options);}
  async function listConversations(options={}){return readWorkspaceResource('/api/conversations',options);}
  async function crmRequest(path,options={}){
    const workspace=bridge.workspace,workspaceId=workspace?.id,userId=bridge.session?.user?.id,role=workspace?.role;
    if(!bridge.session?.authenticated||!workspaceId)return {ok:false,status:401,error:'Sign in to use Master CRM'};
    const {response,payload}=await api(crmPath(path),options);
    if(root.LeadIntelServerBridge!==bridge||!bridge.session?.authenticated||bridge.workspace!==workspace||bridge.workspace?.id!==workspaceId||bridge.session?.user?.id!==userId||bridge.workspace?.role!==role)return {ok:false,status:409,error:'Workspace or account changed. Refresh the CRM view.'};
    if(!response.ok)return {...payload,ok:false,status:response.status};
    return {...payload,ok:true,status:response.status};
  }
  async function listCrmCompanies(filters={}){const params=new URLSearchParams();if(filters.q)params.set('q',filters.q);if(filters.lifecycle)params.set('lifecycle',filters.lifecycle);if(filters.pipeline_stage||filters.pipelineStage)params.set('pipeline_stage',filters.pipeline_stage||filters.pipelineStage);if(filters.limit)params.set('limit',filters.limit);if(filters.cursor)params.set('cursor',filters.cursor);const suffix=params.toString()?`?${params.toString()}`:'';return crmRequest(`/companies${suffix}`);}
  async function getCrmCompany(id){return crmRequest(`/companies/${encodeURIComponent(id)}`);}
  async function getCrmRecipient(id,{contactId='',personId='',channel='email'}={}){const params=new URLSearchParams({view:'recipient',contact_id:contactId,person_id:personId,channel});return crmRequest(`/companies/${encodeURIComponent(id)}?${params}`);}
  async function getCrmActivities(id,filters={}){const params=new URLSearchParams();if(filters.limit)params.set('limit',filters.limit);if(filters.cursor)params.set('cursor',filters.cursor);if(filters.personId){params.set('person_id',filters.personId);params.set('channel',filters.channel||'email');}const suffix=params.toString()?`?${params.toString()}`:'';return crmRequest(`/companies/${encodeURIComponent(id)}/activities${suffix}`);}
  async function saveCrmCompany(payload){return crmRequest(payload?.intelligence_scope==='company'?'/companies/company-research':'/companies',{method:'POST',body:JSON.stringify(payload||{})});}
  async function addCrmToPipeline(id,stage='Discovered'){return crmRequest(`/companies/${encodeURIComponent(id)}/pipeline`,{method:'POST',body:JSON.stringify({stage})});}
  async function removeCrmFromPipeline(id){return crmRequest(`/companies/${encodeURIComponent(id)}/pipeline`,{method:'DELETE'});}
  async function archiveCrmCompany(id){return crmRequest(`/companies/${encodeURIComponent(id)}/archive`,{method:'POST'});}
  async function restoreCrmCompany(id){return crmRequest(`/companies/${encodeURIComponent(id)}/restore`,{method:'POST'});}
  async function suppressCrmCompany(id){return crmRequest(`/companies/${encodeURIComponent(id)}/suppress`,{method:'POST'});}
  async function markCrmCustomer(id){return crmRequest(`/companies/${encodeURIComponent(id)}/mark-customer`,{method:'POST'});}
  async function saveCrmContacts(companyId,contacts){return crmRequest(`/companies/${encodeURIComponent(companyId)}/contacts`,{method:'POST',body:JSON.stringify({contacts:Array.isArray(contacts)?contacts:[]})});}
  async function archiveCrmContact(id){return crmRequest(`/contacts/${encodeURIComponent(id)}`,{method:'DELETE'});}
  async function enrichCrmContact(companyId,person,options={}){const selected=person&&typeof person==='object'?person:{};return crmRequest(`/companies/${encodeURIComponent(companyId)}/enrich-contact`,{method:'POST',body:JSON.stringify({person_id:String(selected.id||''),name:String(selected.name||''),title:String(selected.title||''),phone_lookup:Boolean(options.phoneLookup),allow_personal_email:Boolean(options.allowPersonalEmail)})});}
  async function searchApolloPeople(payload,options={}){if(!bridge.session?.authenticated||!bridge.workspace)return {ok:false,status:401,error:'Sign in to search for buyers with Apollo'};const {response,payload:result}=await api(`/api/integrations/services/apollo/people-search?workspace_id=${encodeURIComponent(bridge.workspace.id)}`,{method:'POST',body:JSON.stringify(payload||{}),signal:options.signal,timeoutMs:options.timeoutMs||25000});return {ok:response.ok,status:response.status,...result};}
  async function recordCrmActivity(companyId,activity){return crmRequest(`/companies/${encodeURIComponent(companyId)}/activities`,{method:'POST',body:JSON.stringify(activity||{})});}
  async function deleteCrmCompany(id){return crmRequest(`/companies/${encodeURIComponent(id)}`,{method:'DELETE'});}
  function crmMigrationMap(){try{const value=JSON.parse(localStorage.getItem(CRM_MIGRATION_KEY)||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}catch{return {};}}
  function markCrmMigrated(workspaceId){const map=crmMigrationMap();map[String(workspaceId)]=new Date().toISOString();localStorage.setItem(CRM_MIGRATION_KEY,JSON.stringify(map));}
  async function migrateLocalPipeline(){if(!bridge.session?.authenticated||!bridge.workspace)return {ok:false,migrated:0};const workspaceId=bridge.workspace.id;if(crmMigrationMap()[workspaceId])return {ok:true,migrated:0,already:true};const local=parse(KEYS.discovery);const pipeline=Array.isArray(local.pipeline)?local.pipeline:[];if(!pipeline.length){markCrmMigrated(workspaceId);return {ok:true,migrated:0};}const mapper=root.LeadIntelCrm?.mapLocalPipelineItemToCrm;if(typeof mapper!=='function')return {ok:false,migrated:0,error:'CRM migration mapper unavailable'};let migrated=0;for(const item of pipeline){const result=await saveCrmCompany(mapper(item));if(!result.ok)return {ok:false,migrated,error:result.error||'CRM migration failed'};migrated++;}markCrmMigrated(workspaceId);root.dispatchEvent(new CustomEvent('leadintel:crm-migrated',{detail:{workspace_id:workspaceId,migrated}}));return {ok:true,migrated};}
  const mailboxStatusOperations=new Map();
  async function refreshMailboxStatus(provider){
    const microsoft=provider==='microsoft',field=microsoft?'microsoftMail':'gmail',event=microsoft?'leadintel:microsoft-mail-status':'leadintel:gmail-status',path=microsoft?'/api/integrations/microsoft-mail/status':'/api/integrations/gmail/status';
    const empty={configured:false,connected:false,email:'',role:'',loading:false,loaded:false,error:''},operation={};mailboxStatusOperations.set(field,operation);
    const emit=()=>root.dispatchEvent(new CustomEvent(event,{detail:bridge[field]}));
    if(!bridge.session?.authenticated||!bridge.workspace?.id){bridge[field]={...empty};emit();return bridge[field];}
    const workspace=bridge.workspace.id,user=bridge.session.user?.id,role=bridge.workspace.role,account=localStorage.getItem('leadintel_account_context_v1'),cache=root.LeadIntelAccountCache;
    const current=()=>mailboxStatusOperations.get(field)===operation&&root.LeadIntelServerBridge===bridge&&bridge.session?.authenticated&&bridge.workspace?.id===workspace&&bridge.session.user?.id===user&&bridge.workspace.role===role&&root.LeadIntelAccountCache===cache&&(!cache?.current||cache.current())&&localStorage.getItem('leadintel_account_context_v1')===account;
    bridge[field]={...empty,loading:true};emit();
    try{
      const {response,payload}=await api(`${path}?workspace_id=${encodeURIComponent(workspace)}`);
      if(!current())return bridge[field];
      if(!response.ok||!payload||typeof payload.configured!=='boolean'||typeof payload.connected!=='boolean')throw new Error('Mailbox status unavailable');
      bridge[field]={...payload,loading:false,loaded:true,error:''};
    }catch(error){if(!current())return bridge[field];bridge[field]={...empty,error:`${microsoft?'Microsoft mail':'Gmail'} connection check failed. Retry.`};}
    if(current())emit();return bridge[field];
  }
  function refreshGmailStatus(){return refreshMailboxStatus('gmail');}
  function refreshMicrosoftMailStatus(){return refreshMailboxStatus('microsoft');}
  // By default Google pre-selects the signed-in account so connecting the mailbox is one consent, not a new sign-in; choose=true opens the account chooser.
  function connectGmail(options={}){if(!bridge.workspace)return;const choose=options&&options.choose===true?'&choose=1':'';location.href=endpoint(`/api/integrations/gmail/start?workspace_id=${encodeURIComponent(bridge.workspace.id)}&return_to=${encodeURIComponent(returnTo())}${choose}`);}
  function connectMicrosoftMail(){if(!bridge.workspace)return;location.href=endpoint(`/api/integrations/microsoft-mail/start?workspace_id=${encodeURIComponent(bridge.workspace.id)}&return_to=${encodeURIComponent(returnTo())}`);}
  async function disconnectGmail(){if(!bridge.workspace)return {ok:false};const {response,payload}=await api(`/api/integrations/gmail/disconnect?workspace_id=${encodeURIComponent(bridge.workspace.id)}`,{method:'POST'});await refreshGmailStatus();return {ok:response.ok,...payload};}
  async function disconnectMicrosoftMail(){if(!bridge.workspace)return {ok:false};const {response,payload}=await api(`/api/integrations/microsoft-mail/disconnect?workspace_id=${encodeURIComponent(bridge.workspace.id)}`,{method:'POST'});await refreshMicrosoftMailStatus();return {ok:response.ok,...payload};}
  async function checkDeliveryStatus({domain,recipient}={}){if(!bridge.session?.authenticated||!bridge.workspace)return {ok:false,error:'Sign in to check the original delivery status.'};const params=new URLSearchParams({workspace_id:bridge.workspace.id,domain:String(domain||''),recipient:String(recipient||'')});const {response,payload}=await api(`/api/integrations/mail/delivery-status?${params}`);return {ok:response.ok,status:response.status,...payload};}
  function mailPayload({domain,recipient,subject,body,idempotencyKey,textBody,htmlBody,recipientSnapshot,source_authority,reviewedApprovedAt}){const payload={idempotency_key:idempotencyKey,domain,recipient,subject,body};if(recipientSnapshot&&typeof recipientSnapshot==='object')payload.recipient_snapshot=recipientSnapshot;if(source_authority&&typeof source_authority==='object'&&!Array.isArray(source_authority))payload.source_authority=source_authority;if(typeof reviewedApprovedAt==='string')payload.reviewed_approved_at=reviewedApprovedAt;if(typeof textBody==='string')payload.text_body=textBody;if(typeof htmlBody==='string')payload.html_body=htmlBody;return payload;}
  async function sendGmail(input){if(!bridge.workspace)return {ok:false,error:'No workspace selected'};const {idempotencyKey}=input;const {response,payload}=await api(`/api/integrations/gmail/send?workspace_id=${encodeURIComponent(bridge.workspace.id)}`,{method:'POST',headers:{'Idempotency-Key':idempotencyKey},body:JSON.stringify(mailPayload(input))});return {ok:response.ok,status:response.status,...payload};}
  async function sendMicrosoftMail(input){if(!bridge.workspace)return {ok:false,error:'No workspace selected'};const {idempotencyKey}=input;const {response,payload}=await api(`/api/integrations/microsoft-mail/send?workspace_id=${encodeURIComponent(bridge.workspace.id)}`,{method:'POST',headers:{'Idempotency-Key':idempotencyKey},body:JSON.stringify(mailPayload(input))});return {ok:response.ok,status:response.status,...payload};}
  async function syncReplies(){if(!bridge.workspace)return {ok:false,replies:[]};const {response,payload}=await api(`/api/integrations/gmail/sync?workspace_id=${encodeURIComponent(bridge.workspace.id)}`,{method:'POST'});return {ok:response.ok,status:response.status,replies:Array.isArray(payload.replies)?payload.replies:[],...payload};}

  // A parser-deferred script runs at interactive, before later module dependencies.
  // Dynamically loaded bridges can still start after DOMContentLoaded.
  if(document.readyState==='loading'||(document.readyState==='interactive'&&document.currentScript?.defer===true))document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})(window);
