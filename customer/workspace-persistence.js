(function(root){
  "use strict";

  const EXPLICIT_SAVE_KEY="leadintel_customer_v2_workspace_explicit_save_v1";
  const SNAPSHOT_KEY="leadintel_customer_v2_workspace_saved_snapshot_v1";
  const FORCE_RESET_KEY="leadintel_customer_v2_force_reset_save_v1";
  const SERVER_RESET_PENDING_KEY="leadintel_customer_v2_reset_pending_v1";
  const RESET_PENDING_KEY=SERVER_RESET_PENDING_KEY;
  const WORKSPACE_KEY="leadintel_customer_v2_workspace";
  const HYDRATION_KEY="leadintel_customer_v2_server_hydration";
  const DIRTY_KEY="leadintel_customer_v2_server_dirty";
  const VERSION_KEY="leadintel_customer_v2_server_versions";
  const CONFLICT_KEY="leadintel_customer_v2_server_conflict";
  const WRITE_ACK_KEY="leadintel_customer_v2_workspace_write_ack_v1";
  const API_BASE="https://leadintel-api.edgars-7e7.workers.dev";
  const SAVE_REQUEST_TIMEOUT_MS=45000;
  const AUTOSAVE_DEBOUNCE_MS=2200;

  const WORKSPACE_DATA_KEYS=Object.freeze([
    "leadintel_customer_v2_state",
    "leadintel_customer_v2_discovery",
    "leadintel_customer_v2_outreach",
    "leadintel_customer_v2_delivery",
    "leadintel_customer_v2_discovery_meta",
    "leadintel_customer_v2_website_activation_v1",
    "leadintel_customer_v2_research_meta_v1"
  ]);

  let snapshotEncoded=null,snapshotDecoded=null;
  let acknowledgedWrite=null,attemptedWrites=[];
  let nativeFetch=null;
  let dirtySinceSave=false;
  let saveBusy=false;
  let saveOperation=null;
  let autoSaveTimer=null;
  let saveError="";
  // A section the browser refused for lack of space lives only in this page.
  let browserStorageFull=false;
  let saveDiagnostic="";
  let lastSyncBudget=null;
  let codecWorker=null,codecJobId=0;
  const codecJobs=new Map();
  let decodedAcknowledgedBase=null;

  function runCodec(operation,value,options){
    if(typeof root.Worker!=='function')return root.LeadIntelStateBudget?.[operation]?.(value,options)||value;
    if(!codecWorker){
      codecWorker=new root.Worker(new URL('workspace-codec-worker.js?v=20261020-v1&research-storage=20261101-v1&workspace-transfer=20261110-v1&byte-decode=20261117-v1&save-body=20261215-v1',root.location.href));
      codecWorker.onmessage=event=>{const job=codecJobs.get(event.data?.id);if(!job)return;codecJobs.delete(event.data.id);root.clearTimeout(job.timer);if(event.data.error)job.reject(new Error(event.data.error));else job.resolve(event.data.result);};
      codecWorker.onerror=()=>failCodec(new Error('Workspace encoding failed; your local data was preserved'));
      codecWorker.onmessageerror=()=>failCodec(new Error('Workspace encoding response could not be read'));
    }
    return new Promise((resolve,reject)=>{
      const id=++codecJobId,timer=root.setTimeout(()=>failCodec(new Error('Workspace encoding timed out')),30000);
      codecJobs.set(id,{resolve,reject,timer});
      try{codecWorker.postMessage({id,operation,value,options});}catch(cause){failCodec(cause);}
    });
  }
  function failCodec(cause){codecWorker?.terminate();codecWorker=null;for(const job of codecJobs.values()){root.clearTimeout(job.timer);job.reject(cause);}codecJobs.clear();}
  function encodeRecoveryRecord(record){return runCodec('packRecoveryRecord',record);}

  function safeJson(value,fallback=null){try{return JSON.parse(value);}catch{return fallback;}}
  function isObject(value){return Boolean(value&&typeof value==="object"&&!Array.isArray(value));}
  function acknowledgementScope(workspaceId){
    if(!workspaceId||root.LeadIntelAccountCache?.current?.()===false)return null;
    const active=root.LeadIntelServerBridge?.workspace?.id||root.localStorage?.getItem(WORKSPACE_KEY);
    if(active&&active!==workspaceId)return null;
    return root.localStorage?.getItem('leadintel_account_context_v1')||'';
  }
  function acknowledgementText(payload){
    // The codec worker computes the same text through this shared helper, so a
    // digest it prepares matches one computed on the page for the same payload.
    const shared=root.LeadIntelStateBudget?.orderedWorkspaceText;if(shared)return shared(payload);
    const restored=root.LeadIntelStateBudget?.restoreFromSync?.(payload)||payload;
    const ordered=value=>Array.isArray(value)?value.map(ordered):isObject(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,ordered(value[key])])):value;
    return JSON.stringify(ordered(restored));
  }
  async function acknowledgementHash(text){
    if(!root.crypto?.subtle||!root.TextEncoder)return null;
    const digest=await root.crypto.subtle.digest('SHA-256',new root.TextEncoder().encode(text));
    return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  }
  async function rememberAcknowledgedWrite(workspaceId,version,payload,account,precomputedHash=null){
    if(account===null||acknowledgementScope(workspaceId)!==account||!Number.isSafeInteger(version)||version<0)return;
    if(typeof precomputedHash==='string'&&/^[a-f0-9]{64}$/.test(precomputedHash)){
      // The codec worker already digested this exact payload; reusing its hash
      // avoids decompressing and re-serializing the workspace on the page.
      const entry={schema_version:1,workspace_id:workspaceId,account_context:account,version,payload_hash:precomputedHash};
      if(acknowledgedWrite?.workspace_id===workspaceId&&acknowledgedWrite.account_context===account&&acknowledgedWrite.version>version)return;
      acknowledgedWrite=entry;
      const encoded=JSON.stringify(entry);
      for(const store of [root.localStorage,root.sessionStorage]){try{const prior=safeJson(store?.getItem(WRITE_ACK_KEY));if(prior?.workspace_id===workspaceId&&prior.account_context===account&&prior.version>version)continue;store?.setItem(WRITE_ACK_KEY,encoded);}catch{}}
      return;
    }
    const text=acknowledgementText(payload),entry={schema_version:1,workspace_id:workspaceId,account_context:account,version,payload_hash:null,payloadText:text};
    if(acknowledgedWrite?.workspace_id===workspaceId&&acknowledgedWrite.account_context===account&&acknowledgedWrite.version>version)return;
    acknowledgedWrite=entry;
    // A small receipt records only a server-acknowledged revision and digest.
    // Its full recovery snapshot remains separately awaited and can still fail.
    try{entry.payload_hash=await acknowledgementHash(text);}catch{}
    if(acknowledgementScope(workspaceId)!==account||acknowledgedWrite!==entry)return;
    if(entry.payload_hash){delete entry.payloadText;const encoded=JSON.stringify(entry);
      for(const store of [root.localStorage,root.sessionStorage]){try{const prior=safeJson(store?.getItem(WRITE_ACK_KEY));if(prior?.workspace_id===workspaceId&&prior.account_context===account&&prior.version>version)continue;store?.setItem(WRITE_ACK_KEY,encoded);}catch{}}
    }
  }
  async function matchesAcknowledgedWrite(state,workspaceId){
    const account=acknowledgementScope(workspaceId),version=Number(state?.version);if(account===null||state?.workspace_id!==undefined&&state.workspace_id!==workspaceId||!Number.isSafeInteger(version)||version<0||!isObject(state?.payload))return false;
    const receipts=[acknowledgedWrite];for(const store of [root.localStorage,root.sessionStorage]){try{receipts.push(safeJson(store?.getItem(WRITE_ACK_KEY)));}catch{}}
    const candidates=receipts.filter(value=>value?.schema_version===1&&value.workspace_id===workspaceId&&value.account_context===account&&value.version===version&&(typeof value.payload_hash==='string'&&/^[a-f0-9]{64}$/.test(value.payload_hash)||value===acknowledgedWrite&&typeof value.payloadText==='string'));
    if(!candidates.length)return false;
    try{const text=acknowledgementText(state.payload),hash=await acknowledgementHash(text);return acknowledgementScope(workspaceId)===account&&candidates.some(value=>value.payload_hash?value.payload_hash===hash:value.payloadText===text);}catch{return false;}
  }
  // A save can be committed by the server while its answer never reaches this browser (request limit, dropped
  // connection). Keep the digest of what each save sent so the server's copy of such a save is recognised as our own
  // instead of being treated as a competing edit. In memory only: it serves the tab that sent the save.
  function rememberAttemptedWrite(workspaceId,baseVersion,payload,account,precomputedHash=null){
    if(account===null||!workspaceId||!Number.isSafeInteger(baseVersion)||baseVersion<0)return;
    let entry;
    if(typeof precomputedHash==='string'&&/^[a-f0-9]{64}$/.test(precomputedHash)){
      entry={workspace_id:workspaceId,account_context:account,base_version:baseVersion,payload_hash:precomputedHash};
    }else{
      let text;try{text=acknowledgementText(payload);}catch{return;}
      entry={workspace_id:workspaceId,account_context:account,base_version:baseVersion,payload_hash:null,payloadText:text};
      acknowledgementHash(text).then(hash=>{entry.payload_hash=hash;delete entry.payloadText;},()=>{});
    }
    attemptedWrites=[...attemptedWrites.filter(value=>value.workspace_id===workspaceId&&value.account_context===account&&value.base_version>=baseVersion).slice(-3),entry];
  }
  async function matchesAttemptedWrite(state,workspaceId){
    const account=acknowledgementScope(workspaceId),version=Number(state?.version);if(account===null||state?.workspace_id!==undefined&&state.workspace_id!==workspaceId||!Number.isSafeInteger(version)||version<0||!isObject(state?.payload))return false;
    const candidates=attemptedWrites.filter(value=>value.workspace_id===workspaceId&&value.account_context===account&&value.base_version<version);
    if(!candidates.length)return false;
    try{const text=acknowledgementText(state.payload),hash=await acknowledgementHash(text);return acknowledgementScope(workspaceId)===account&&candidates.some(value=>value.payload_hash?value.payload_hash===hash:value.payloadText===text);}catch{return false;}
  }
  function clearAttemptedWrites(workspaceId,version,account){attemptedWrites=attemptedWrites.filter(value=>!(value.workspace_id===workspaceId&&value.account_context===account&&value.base_version<version));}
  function clearAcknowledgedWrite(workspaceId,version,account){
    if(account===null||acknowledgementScope(workspaceId)!==account)return;
    if(acknowledgedWrite?.workspace_id===workspaceId&&acknowledgedWrite.account_context===account&&acknowledgedWrite.version<=version)acknowledgedWrite=null;
    for(const store of [root.localStorage,root.sessionStorage]){try{const raw=store?.getItem(WRITE_ACK_KEY),value=safeJson(raw);if(value?.workspace_id===workspaceId&&value.account_context===account&&value.version<=version&&store.getItem(WRITE_ACK_KEY)===raw)store.removeItem(WRITE_ACK_KEY);}catch{}}
  }
  function knownAcknowledgedSnapshot(value){try{return isObject(value)&&value.schema_version===1&&value.server_synced===true&&typeof value.workspace_id==='string'&&value.workspace_id&&Number.isSafeInteger(value.server_version)&&value.server_version>=0&&typeof value.saved_at==='string'&&Number.isFinite(Date.parse(value.saved_at))&&new Date(value.saved_at).toISOString()===value.saved_at&&isObject(value.server_payload)&&isObject(value.data)&&Object.keys(value).every(key=>['schema_version','server_synced','workspace_id','server_version','saved_at','server_payload','data'].includes(key))&&Object.entries(value.data).every(([key,item])=>{if(!WORKSPACE_DATA_KEYS.includes(key)||typeof item!=='string')return false;const section=JSON.parse(item);return isObject(section)&&!(typeof section.format==='string'&&section.format.startsWith('leadintel-'));});}catch{return false;}}
  // A server-acknowledged save whose browser recovery copy could not be written in time (see the PUT boundary)
  // is the baseline in memory until a durable copy of that version or a newer one exists.
  let deferredSnapshot=null;
  function readSnapshot(){const durable=readDurableSnapshot();if(!deferredSnapshot)return durable;if(durable&&(durable.workspace_id!==deferredSnapshot.workspace_id||Number(durable.server_version)>=deferredSnapshot.server_version)){if(durable.workspace_id===deferredSnapshot.workspace_id)deferredSnapshot=null;return durable;}return deferredSnapshot;}
  function readDurableSnapshot(){const raw=root.localStorage?.getItem(SNAPSHOT_KEY)||"";if(raw===snapshotEncoded)return snapshotDecoded;const stored=safeJson(raw,null),parsed=root.LeadIntelStateBudget?.restoreWorkspaceSnapshot?.(stored)||stored;snapshotDecoded=isObject(parsed)&&isObject(parsed.data)?parsed:null;snapshotEncoded=raw;return snapshotDecoded;}
  const INDEXED_SNAPSHOT_FORMAT='leadintel-indexed-workspace-snapshot-v1';
  async function loadStoredSnapshot(){
    const archive=root.LeadIntelAccountCache;
    const loaded=archive?.readRecoveryPointer?await archive.readRecoveryPointer(SNAPSHOT_KEY,{workspaceId:root.localStorage?.getItem(WORKSPACE_KEY)||''}):null;
    const raw=loaded?loaded.raw:(root.localStorage?.getItem(SNAPSHOT_KEY)||''),pointer=loaded?loaded.pointer:safeJson(raw,null);
    if(pointer?.format!==INDEXED_SNAPSHOT_FORMAT)return;
    const snapshot=loaded?loaded.record:await archive?.readRecoverySnapshot(pointer.key);
    if(!snapshot?.data||(snapshot.workspace_id||'')!==pointer.workspace_id)throw new Error('Recovery snapshot is unavailable for this workspace.');
    if(root.localStorage?.getItem(SNAPSHOT_KEY)===raw){snapshotEncoded=raw;snapshotDecoded=snapshot;}
  }
  function persistSnapshot(snapshot){
    // Large snapshots contain both the local draft and the acknowledged cloud
    // baseline. Encoding them synchronously freezes the page during autosave.
    const large=Object.values(snapshot.data||{}).some(value=>typeof value==='string'&&value.length>=65536);
    const pointer=safeJson(root.localStorage?.getItem(SNAPSHOT_KEY));
    if(large&&pointer?.format===INDEXED_SNAPSHOT_FORMAT&&pointer.workspace_id===snapshot.workspace_id&&typeof root.LeadIntelAccountCache?.publishRecoverySnapshot==='function')return storeSnapshot(snapshot,snapshot,true);
    const packed=large?runCodec('packWorkspaceSnapshot',snapshot):root.LeadIntelStateBudget?.packWorkspaceSnapshot?.(snapshot)||snapshot;
    return packed&&typeof packed.then==='function'?packed.then(value=>storeSnapshot(snapshot,value)):storeSnapshot(snapshot,packed);
  }
  function storeSnapshot(snapshot,packed,useIndexed=false){
    const activeWorkspace=root.LeadIntelServerBridge?.workspace?.id||root.localStorage?.getItem(WORKSPACE_KEY);
    if(activeWorkspace&&snapshot.workspace_id!==activeWorkspace)throw new Error('Workspace changed during snapshot encoding; local data was preserved');
    const previous=readSnapshot();if(previous?.server_synced&&previous.workspace_id===snapshot.workspace_id&&previous.server_version>snapshot.server_version)return previous;
    if(knownAcknowledgedSnapshot(previous)&&knownAcknowledgedSnapshot(snapshot)&&previous.workspace_id===snapshot.workspace_id&&previous.server_version===snapshot.server_version&&Date.parse(previous.saved_at)>Date.parse(snapshot.saved_at))throw Object.assign(new Error('A newer snapshot was saved while this copy was being prepared. Existing drafts were kept.'),{code:'archive_pointer_changed',phase:'archive_write'});
    if(useIndexed)return storeArchivedSnapshot(snapshot);
    try{const encoded=JSON.stringify(packed);root.localStorage?.setItem(SNAPSHOT_KEY,encoded);snapshotEncoded=encoded;snapshotDecoded=snapshot;return snapshot;}
    catch(cause){
      if(cause?.name!=='QuotaExceededError'||!root.LeadIntelAccountCache?.saveRecoverySnapshot)throw cause;
      return storeArchivedSnapshot(snapshot);
    }
  }
  function storeArchivedSnapshot(snapshot){
      const archive=root.LeadIntelAccountCache;
      if(archive.publishRecoverySnapshot){
        const expectedPointer=root.localStorage.getItem(SNAPSHOT_KEY);
        return archive.publishRecoverySnapshot(snapshot,{pointerKey:SNAPSHOT_KEY,expectedPointer,eligibleBaseline:isAcknowledgedBaseline,deferMaintenance:true,encodePointer:key=>JSON.stringify({format:INDEXED_SNAPSHOT_FORMAT,workspace_id:snapshot.workspace_id||'',key})}).then(key=>{
          const pointer=JSON.stringify({format:INDEXED_SNAPSHOT_FORMAT,workspace_id:snapshot.workspace_id||'',key});
          if(root.localStorage.getItem(SNAPSHOT_KEY)!==pointer)throw new Error('Recovery pointer changed while saving; local data was preserved');
          snapshotEncoded=pointer;snapshotDecoded=snapshot;return snapshot;
        });
      }
      return root.LeadIntelAccountCache.saveRecoverySnapshot(snapshot).then(key=>{
        const current=readSnapshot();if(current?.server_synced&&current.workspace_id===snapshot.workspace_id&&current.server_version>snapshot.server_version)return current;
        const pointer=JSON.stringify({format:INDEXED_SNAPSHOT_FORMAT,workspace_id:snapshot.workspace_id||'',key});
        root.localStorage.setItem(SNAPSHOT_KEY,pointer);snapshotEncoded=pointer;snapshotDecoded=snapshot;return snapshot;
      });
  }
  function isBrowserOnlySnapshot(){return readSnapshot()?.server_synced===false;}
  function isExplicitlySaved(){return root.localStorage?.getItem(EXPLICIT_SAVE_KEY)==="1"&&Boolean(readSnapshot());}
  function markExplicitlySaved(){root.localStorage?.setItem(EXPLICIT_SAVE_KEY,"1");return true;}
  function clearExplicitSave(){root.localStorage?.removeItem(EXPLICIT_SAVE_KEY);root.localStorage?.removeItem(SNAPSHOT_KEY);dirtySinceSave=false;root.clearTimeout?.(autoSaveTimer);autoSaveTimer=null;return true;}

  function currentWorkspaceData(){
    const data={};
    for(const key of WORKSPACE_DATA_KEYS){const value=root.localStorage?.getItem(key);if(value!==null&&value!==undefined)data[key]=value;}
    return data;
  }
  function hasText(value){return Boolean(String(value??"").trim());}
  function hasItems(value){return Array.isArray(value)&&value.length>0;}
  function hasAnswers(value){return isObject(value)&&Object.values(value).some(hasText);}
  function hasMarketData(value){
    if(!isObject(value))return false;
    return hasItems(value.icps)||hasItems(value.signals)||hasItems(value.researchQueries)||hasItems(value.researchResults)||hasItems(value.opportunities)||hasText(value.lastResearchAt)||value.strategyApproved===true||hasText(value.strategyApprovedAt);
  }
  function hasMainData(main){
    if(!isObject(main))return false;
    return hasText(main.website)||hasItems(main.targetMarkets)||hasItems(main.additionalLinks)||hasItems(main.documents)||hasItems(main.scrapedSources)||hasAnswers(main.answers)||Boolean(main.profile)||main.approved===true||Number(main.step)>1||hasMarketData(main.market);
  }
  function hasMeaningfulWorkspaceData(){
    const data=currentWorkspaceData();
    const main=safeJson(data["leadintel_customer_v2_state"]||"{}",{});
    if(hasMainData(main))return true;
    for(const key of ["leadintel_customer_v2_discovery","leadintel_customer_v2_outreach","leadintel_customer_v2_delivery"]){
      const value=safeJson(data[key]||"{}",{});if(isObject(value)&&Object.keys(value).length)return true;
    }
    return ["leadintel_customer_v2_discovery_meta","leadintel_customer_v2_website_activation_v1","leadintel_customer_v2_research_meta_v1"].some(key=>hasText(data[key]));
  }
  function captureWorkspaceSnapshot(){const snapshot={schema_version:1,server_synced:false,workspace_id:root.LeadIntelServerBridge?.workspace?.id||root.localStorage?.getItem(WORKSPACE_KEY)||'',saved_at:new Date().toISOString(),data:currentWorkspaceData()};return persistSnapshot(snapshot);}
  function sameWorkspaceData(a,b){const left=isObject(a)?a:{};const right=isObject(b)?b:{};const keys=[...new Set([...Object.keys(left),...Object.keys(right)])].sort();return keys.every(key=>String(left[key]??"")===String(right[key]??""));}
  const contentComparisonCache=new Map();
  function sameWorkspaceContent(a,b){
    const paths={leadintel_customer_v2_state:'main',leadintel_customer_v2_discovery:'discovery',leadintel_customer_v2_outreach:'outreach',leadintel_customer_v2_delivery:'delivery',leadintel_customer_v2_discovery_meta:'meta.discovery'};
    const left=isObject(a)?a:{},right=isObject(b)?b:{},compare=root.LeadIntelWorkspaceSync?.contentEqual;
    return [...new Set([...Object.keys(left),...Object.keys(right)])].every(key=>{
      if(String(left[key]??'')===String(right[key]??''))return true;
      if(!paths[key]||typeof compare!=='function')return false;
      const cached=contentComparisonCache.get(key);if(cached?.left===left[key]&&cached?.right===right[key])return cached.equal;
      try{const equal=compare(JSON.parse(left[key]||'{}'),JSON.parse(right[key]||'{}'),paths[key]);contentComparisonCache.set(key,{left:left[key],right:right[key],equal});return equal;}catch{return false;}
    });
  }
  function hasLocalChangesSinceSnapshot(){const snapshot=readSnapshot();return Boolean(snapshot&&!sameWorkspaceContent(currentWorkspaceData(),snapshot.data));}
  function clearUnchangedDirtyMarker(){
    if(saveError||saveInFlight()||root.localStorage?.getItem(RESET_PENDING_KEY))return;
    const snapshot=readSnapshot(),marker=safeJson(root.localStorage?.getItem(DIRTY_KEY));
    if(snapshot?.server_synced&&marker?.workspace_id===snapshot.workspace_id&&Number(marker.base_version)===snapshot.server_version&&sameWorkspaceContent(currentWorkspaceData(),snapshot.data))root.localStorage?.removeItem(DIRTY_KEY);
  }
  function reuseAcknowledgedSave(workspaceId=root.LeadIntelServerBridge?.workspace?.id,version=root.LeadIntelServerBridge?.stateVersion,allowControllerBusy=false){
    const bridge=root.LeadIntelServerBridge,snapshot=readSnapshot();
    if(saveError||(saveBusy&&!allowControllerBusy)||bridge?.isWorkspaceSaving?.()===true||!bridge?.ready||!bridge.session?.authenticated||bridge.conflict||bridge.resolvingSync||bridge.workspace?.id!==workspaceId||acknowledgementScope(workspaceId)===null||!isExplicitlySaved()||!knownAcknowledgedSnapshot(snapshot)||snapshot.workspace_id!==workspaceId||snapshot.server_version!==Number(version)||root.localStorage?.getItem(RESET_PENDING_KEY)||root.sessionStorage?.getItem(FORCE_RESET_KEY)||acknowledgedWrite||root.localStorage?.getItem(WRITE_ACK_KEY)||root.sessionStorage?.getItem(WRITE_ACK_KEY)||!sameWorkspaceContent(currentWorkspaceData(),snapshot.data))return false;
    const rawMarker=root.localStorage?.getItem(DIRTY_KEY),marker=safeJson(rawMarker);
    if(rawMarker&&(!isObject(marker)||marker.workspace_id!==workspaceId||Number(marker.base_version)!==snapshot.server_version))return false;
    dirtySinceSave=false;clearUnchangedDirtyMarker();return true;
  }
  // Some screens read only one section of the saved workspace from the server (the company list
  // form reads Profile and Strategy, nothing else). They must not wait for a save of an unrelated
  // section: on 24 Dec the list form waited 25-40 s for a 6 MB Companies save that the page itself
  // had caused on load. True only when the server has acknowledged these sections exactly as the
  // browser holds them now; anything uncertain answers false and the caller saves first, as before.
  function sectionsAcknowledged(keys,workspaceId=root.LeadIntelServerBridge?.workspace?.id){
    const bridge=root.LeadIntelServerBridge,snapshot=readSnapshot();
    if(!Array.isArray(keys)||!keys.length||keys.some(key=>!WORKSPACE_DATA_KEYS.includes(key)))return false;
    if(saveError||!bridge?.ready||!bridge.session?.authenticated||bridge.conflict||bridge.resolvingSync||!workspaceId||bridge.workspace?.id!==workspaceId||acknowledgementScope(workspaceId)===null||!isExplicitlySaved()||!knownAcknowledgedSnapshot(snapshot)||snapshot.workspace_id!==workspaceId||root.localStorage?.getItem(RESET_PENDING_KEY)||root.sessionStorage?.getItem(FORCE_RESET_KEY))return false;
    const current=currentWorkspaceData(),pick=data=>Object.fromEntries(keys.map(key=>[key,data?.[key]]));
    // A save on its way may carry an older edit of these sections (edit, save starts, edit undone):
    // the server will hold that copy when it lands, so it has to match as well. A save in flight
    // that never reported what it carries is unknown and counts as not acknowledged.
    if(bridge.isWorkspaceSaving?.()===true&&!savesInFlight.size)return false;
    for(const entry of savesInFlight)if(!sameWorkspaceContent(pick(current),pick(entry.data)))return false;
    return sameWorkspaceContent(pick(current),pick(snapshot.data));
  }
  const savesInFlight=new Set();
  function trackSaveData(data){const entry={data:isObject(data)?data:{}};savesInFlight.add(entry);return ()=>{savesInFlight.delete(entry);};}
  function saveInFlight(){return saveBusy||root.LeadIntelServerBridge?.isWorkspaceSaving?.()===true;}
  function protectLocalChanges(){
    const workspaceId=String(root.localStorage?.getItem(WORKSPACE_KEY)||"");
    if(!workspaceId||root.localStorage?.getItem(DIRTY_KEY))return;
    const versions=safeJson(root.localStorage?.getItem(VERSION_KEY)||"{}",{});
    const baseVersion=Math.max(0,Number(versions?.[workspaceId])||0);
    root.localStorage?.setItem(DIRTY_KEY,JSON.stringify({workspace_id:workspaceId,base_version:baseVersion,updated_at:Date.now()}));
  }
  function restoreSavedSnapshot(){
    const snapshot=readSnapshot();if(!snapshot)return false;const current=currentWorkspaceData();if(sameWorkspaceData(current,snapshot.data))return false;
    for(const key of WORKSPACE_DATA_KEYS)root.localStorage?.removeItem(key);
    for(const [key,value] of Object.entries(snapshot.data)){if(WORKSPACE_DATA_KEYS.includes(key)&&typeof value==="string")root.localStorage?.setItem(key,value);}
    root.localStorage?.removeItem(DIRTY_KEY);dirtySinceSave=false;return true;
  }
  function clearWorkspaceData(){
    let changed=false;
    for(const key of WORKSPACE_DATA_KEYS){if(root.localStorage?.getItem(key)!==null)changed=true;root.localStorage?.removeItem(key);}
    if(root.localStorage?.getItem(DIRTY_KEY)!==null)changed=true;
    root.localStorage?.removeItem(DIRTY_KEY);root.sessionStorage?.removeItem(HYDRATION_KEY);root.sessionStorage?.removeItem(CONFLICT_KEY);return changed;
  }
  function prepareForLoad(){
    if(!isExplicitlySaved())return false;
    if(hasMeaningfulWorkspaceData())return false;
    return restoreSavedSnapshot();
  }

  function payloadFromSnapshot(){
    const snapshot=readSnapshot();if(!snapshot)return {};
    const data=snapshot.data||{};const parseKey=key=>{const parsed=safeJson(data[key]||"{}",{});return isObject(parsed)?parsed:{}};
    return {
      main:parseKey("leadintel_customer_v2_state"),
      discovery:parseKey("leadintel_customer_v2_discovery"),
      outreach:parseKey("leadintel_customer_v2_outreach"),
      delivery:parseKey("leadintel_customer_v2_delivery"),
      meta:{discovery:parseKey("leadintel_customer_v2_discovery_meta"),persistence:{explicit_saved:true}}
    };
  }
  function decodedSyncedBase(workspaceId){
    const snapshot=readSnapshot();
    if(!snapshot?.server_synced||snapshot.workspace_id!==workspaceId||!Number.isSafeInteger(snapshot.server_version))return null;
    const cached=decodedAcknowledgedBase,entries=Object.entries(snapshot.data||{});
    // Older snapshots kept only the browser representation. Reconstruct the
    // same deterministic cloud encoding once. Readiness refreshes must not
    // decompress the full acknowledged workspace again for every Profile field.
    try{
      if(!cached||cached.snapshot!==snapshot||cached.version!==snapshot.server_version||cached.cloud!==snapshot.server_payload||entries.length!==cached.entries.length||entries.some(([key,value],index)=>key!==cached.entries[index][0]||value!==cached.entries[index][1])){
        const localPayload=payloadFromSnapshot(),cloud=snapshot.server_payload||root.LeadIntelStateBudget?.prepareForSync?.(localPayload)?.payload||localPayload;
        decodedAcknowledgedBase={snapshot,version:snapshot.server_version,cloud:snapshot.server_payload,entries,value:{workspaceId,version:snapshot.server_version,payload:root.LeadIntelStateBudget?.restoreFromSync?.(cloud)||cloud,localPayload}};
      }
      return decodedAcknowledgedBase.value;
    }catch{return null;}
  }
  function syncedBase(workspaceId){
    // A comparison or merge must never mutate the cached acknowledgement used
    // by a later conflict check. Read-only field receipts use the narrow view.
    const value=decodedSyncedBase(workspaceId);if(!value)return null;
    return typeof root.structuredClone==='function'?root.structuredClone(value):JSON.parse(JSON.stringify(value));
  }
  function syncedProjectBrief(workspaceId,flowId,website){
    const main=decodedSyncedBase(workspaceId)?.payload?.main;
    if(!main||(main.myFlow?.id||'')!==flowId||(main.website||'')!==website)return null;
    return main.market?.campaignRequirements||'';
  }
  function syncedProfileAnswer(workspaceId,id){
    const main=decodedSyncedBase(workspaceId)?.payload?.main;if(!main)return null;
    const answer=main.answers?.[id],status=main.answerStatus?.[id];
    return {answer:typeof answer==='string'?answer:'',status:typeof status==='string'?status:''};
  }
  function buildActivationRecord(main={}){
    const activation=isObject(main.websiteActivation)?main.websiteActivation:{};const sources=Array.isArray(main.scrapedSources)?main.scrapedSources:[];const source=sources.find(item=>item?.type==="website"&&item.url===activation.url&&String(item?.text||"").trim());
    if(activation.status!=="active"||!activation.url||!source)return null;
    return {status:"active",url:activation.url,title:activation.title||source.title||"",description:activation.description||"",activatedAt:activation.activatedAt||"",contentChars:Number(activation.contentChars)||String(source.text||"").length,source:{type:"website",url:activation.url,title:activation.title||source.title||"",text:String(source.text||""),status:"ready"}};
  }
  function isAcknowledgedBaseline(record){
    // This predicate permits retirement only of an exact acknowledged baseline,
    // never a browser draft or a richer local copy of a compact cloud payload.
    try{
      const snapshot=root.LeadIntelStateBudget?.restoreWorkspaceSnapshot?.(record)||record;
      if(!isObject(snapshot)||snapshot.schema_version!==1||snapshot.server_synced!==true||typeof snapshot.workspace_id!=="string"||!snapshot.workspace_id||!Number.isSafeInteger(snapshot.server_version)||snapshot.server_version<0||!isObject(snapshot.server_payload)||!isObject(snapshot.data))return false;
      const payload=root.LeadIntelStateBudget?.restoreFromSync?.(snapshot.server_payload)||snapshot.server_payload;
      if(!isObject(payload))return false;
      const empty=value=>value===undefined||value===null||value===""||Array.isArray(value)&&value.length===0||isObject(value)&&Object.keys(value).length===0;
      const knownSections=['main','discovery','outreach','delivery','meta'];
      if(Object.entries(payload).some(([key,value])=>!knownSections.includes(key)&&!empty(value)))return false;
      for(const key of knownSections)if(payload[key]!==undefined&&!isObject(payload[key]))return false;
      if(Object.entries(payload.meta||{}).some(([key,value])=>!['discovery','persistence'].includes(key)&&!empty(value)))return false;
      if(payload.meta?.discovery!==undefined&&!isObject(payload.meta.discovery))return false;
      if(payload.meta?.persistence!==undefined&&(!isObject(payload.meta.persistence)||Object.keys(payload.meta.persistence).some(key=>key!=='explicit_saved')||payload.meta.persistence.explicit_saved!==undefined&&typeof payload.meta.persistence.explicit_saved!=='boolean'))return false;
      const canonical=value=>{
        if(value===null||typeof value==='string'||typeof value==='boolean')return value;
        if(typeof value==='number'&&Number.isFinite(value))return value;
        if(Array.isArray(value))return value.map(canonical);
        if(!isObject(value)||Object.prototype.toString.call(value)!=='[object Object]'||typeof value.format==='string'&&value.format.startsWith('leadintel-'))throw new Error('Unrecognized baseline value');
        return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));
      };
      const expected={leadintel_customer_v2_state:payload.main,leadintel_customer_v2_discovery:payload.discovery,leadintel_customer_v2_outreach:payload.outreach,leadintel_customer_v2_delivery:payload.delivery,leadintel_customer_v2_discovery_meta:payload.meta?.discovery,leadintel_customer_v2_website_activation_v1:buildActivationRecord(payload.main||{})};
      for(const key of new Set([...Object.keys(expected),...Object.keys(snapshot.data)])){
        const raw=snapshot.data[key];if(raw!==undefined&&typeof raw!=='string')return false;
        const local=raw===undefined||raw===""?undefined:JSON.parse(raw);
        if(!Object.hasOwn(expected,key)){if(!empty(local))return false;continue;}
        const acknowledged=expected[key];
        if(empty(local)&&empty(acknowledged))continue;
        if(JSON.stringify(canonical(local))!==JSON.stringify(canonical(acknowledged)))return false;
      }
      return true;
    }catch{return false;}
  }
  function snapshotFromServerPayload(payload={},options={}){
    if(!isObject(payload))return null;
    const previous=readSnapshot(),workspaceId=options.workspaceId||root.LeadIntelServerBridge?.workspace?.id||'';
    if(previous?.server_synced&&previous.workspace_id===workspaceId&&Number.isSafeInteger(options.version)&&previous.server_version>options.version)return previous;
    const serverPayload=payload,data={};
    // After a save (and on a same-revision GET) the caller passes the exact local copy the server acknowledged.
    // Decoding the full packed payload (~9 MB) and re-stringifying every section only to discard the result cost
    // seconds of page-thread time per save while "Saving workspace…" was showing (15 Dec, 52 s save).
    if(!isObject(options.localData)){payload=root.LeadIntelStateBudget?.restoreFromSync?.(payload)||payload;
    if(isObject(payload.main))data["leadintel_customer_v2_state"]=JSON.stringify(payload.main);
    if(isObject(payload.discovery))data["leadintel_customer_v2_discovery"]=JSON.stringify(payload.discovery);
    if(isObject(payload.outreach))data["leadintel_customer_v2_outreach"]=JSON.stringify(payload.outreach);
    if(isObject(payload.delivery))data["leadintel_customer_v2_delivery"]=JSON.stringify(payload.delivery);
    if(isObject(payload.meta?.discovery))data["leadintel_customer_v2_discovery_meta"]=JSON.stringify(payload.meta.discovery);
    const activation=buildActivationRecord(payload.main||{});if(activation)data["leadintel_customer_v2_website_activation_v1"]=JSON.stringify(activation);}
    const snapshot={schema_version:1,server_synced:true,workspace_id:options.workspaceId||root.LeadIntelServerBridge?.workspace?.id||"",server_version:Number.isSafeInteger(options.version)?options.version:null,saved_at:new Date().toISOString(),server_payload:serverPayload,data:options.localData||data};const finish=(value=snapshot)=>{markExplicitlySaved();dirtySinceSave=typeof options.dirty==='boolean'?options.dirty||!sameWorkspaceContent(currentWorkspaceData(),snapshot.data):!sameWorkspaceContent(currentWorkspaceData(),data);return value;};
    // A repeated GET acknowledgement is not a new customer revision. Compare
    // the complete local copy too: richer local evidence must never be dropped
    // merely because its acknowledged cloud version is unchanged.
    if(knownAcknowledgedSnapshot(previous)&&knownAcknowledgedSnapshot(snapshot)&&previous.workspace_id===snapshot.workspace_id&&previous.server_version===snapshot.server_version&&JSON.stringify(Object.keys(previous.data).sort())===JSON.stringify(Object.keys(snapshot.data).sort())&&sameWorkspaceData(previous.data,snapshot.data)&&JSON.stringify(previous.server_payload)===JSON.stringify(snapshot.server_payload))return finish(previous);
    const saved=persistSnapshot(snapshot),completed=value=>value===snapshot?finish():value;return saved&&typeof saved.then==='function'?saved.then(completed):completed(saved);
  }

  function jsonResponse(payload,status=200){return new Response(JSON.stringify(payload),{status,headers:{"Content-Type":"application/json"}});}
  function customerStateUrl(input){try{const raw=typeof input==="string"?input:input?.url;const url=new URL(raw,root.location?.href||API_BASE);const siteOrigin=new URL(root.location?.href||API_BASE).origin;return (url.origin===API_BASE||url.origin===siteOrigin)&&url.pathname==="/api/customer/state"?url:null;}catch{return null;}}
  function requestMethod(input,init={}){return String(init?.method||(typeof Request!=="undefined"&&input instanceof Request?input.method:"GET")||"GET").toUpperCase();}
  function withPersistenceMetadata(body,explicitSaved){const next=isObject(body)?{...body}:{};const payload=isObject(next.payload)?{...next.payload}:{};const meta=isObject(payload.meta)?{...payload.meta}:{};meta.persistence={explicit_saved:Boolean(explicitSaved)};payload.meta=meta;next.payload=payload;return next;}
  function prepareSyncPayload(payload,{explicitSaved=isExplicitlySaved()}={}){
    const next=withPersistenceMetadata({payload},explicitSaved).payload;
    if(!root.LeadIntelStateBudget?.prepareForSync)return next;
    const bridge=root.LeadIntelServerBridge,limit=bridge?.workspaceRecordCodec==='workspace-records-v1'?Number(bridge.workspaceMaxSyncBytes)||8*1024*1024:Number(root.LeadIntelStateBudget.MAX_SYNC_BYTES)||500*1024;
    const options={maxSyncBytes:limit,allowSectionPacking:bridge?.workspaceStateCodec==='workspace-sections-v1',allowBundlePacking:bridge?.workspaceBundleCodec==='workspace-bundle-v1',allowCompressionPacking:bridge?.workspaceCompressionCodec==='workspace-lzw-v2',changesOnlyAvailable:Boolean(root.LeadIntelWorkspacePatch&&patchServerFor===String(bridge?.workspace?.id||'')&&patchServerFor)};
    const finish=prepared=>{lastSyncBudget={bytes:Number(prepared.bytes)||0,limit,exceeded:false,checkedAt:Date.now()};return prepared.payload;};
    const failed=error=>{lastSyncBudget={bytes:null,limit,exceeded:/500 KB|sync limit|transfer limit/i.test(String(error?.message||'')),checkedAt:Date.now()};throw error;};
    try{const prepared=runCodec('prepareForSync',next,options);return prepared&&typeof prepared.then==='function'?prepared.then(finish,failed):finish(prepared);}catch(error){return failed(error);}
  }
  function blankServerPayload(originalScripts={}){return {main:{},discovery:{},outreach:Object.keys(originalScripts).length?{messageStudio:{originalScripts}}:{},delivery:{},meta:{discovery:{},persistence:{explicit_saved:false}}};}
  function readResetIntent(){const raw=root.localStorage?.getItem(RESET_PENDING_KEY);if(!raw)return null;if(raw==="1")return {workspace_id:""};const parsed=safeJson(raw,null);return isObject(parsed)?parsed:null;}
  function resetIntentMatchesUrl(url){const intent=readResetIntent();if(!intent)return false;const intended=String(intent.workspace_id||"");const actual=String(url?.searchParams?.get?.("workspace_id")||"");return !intended||!actual||intended===actual;}
  function recordResetIntent(){
    if(root.localStorage?.getItem(RESET_PENDING_KEY))return true;
    const workspaceId=String(root.LeadIntelServerBridge?.workspace?.id||root.localStorage?.getItem(WORKSPACE_KEY)||"");
    root.localStorage?.setItem(RESET_PENDING_KEY,JSON.stringify({workspace_id:workspaceId,requested_at:Date.now()}));return true;
  }

  async function clearPendingServerReset(url,stateResponse){
    const workspaceId=url.searchParams.get("workspace_id")||"";const currentVersion=Math.max(0,Number(stateResponse?.version)||0);
    const response=await nativeFetch(url.toString(),{method:"PUT",credentials:"include",headers:{"Accept":"application/json","Content-Type":"application/json"},body:JSON.stringify({schema_version:1,version:currentVersion,payload:blankServerPayload(stateResponse?.payload?.outreach?.messageStudio?.originalScripts||{})})});
    const result=await response.clone().json().catch(()=>({}));
    if(response.ok){root.localStorage?.removeItem(RESET_PENDING_KEY);root.sessionStorage?.removeItem(FORCE_RESET_KEY);const version=Math.max(0,Number(result.version)||currentVersion);if(workspaceId)root.sessionStorage?.setItem(HYDRATION_KEY,`${workspaceId}:${version}`);return {version,payload:blankServerPayload(stateResponse?.payload?.outreach?.messageStudio?.originalScripts||{})};}
    return {version:currentVersion,payload:stateResponse?.payload||{}};
  }

  // Changed-parts saves: the last workspace the server confirmed (GET or an
  // acknowledged PUT), kept per version. A save at that version uploads only the
  // difference; the server rebuilds and hash-checks it, else we send it all.
  let patchBase=null,patchCodec='';
  // The workspace whose server last announced changes-only saves. It outlives a lost comparison copy, because the
  // save path can read the server's copy again; the size check before a save must not refuse what that path can send.
  let patchServerFor='';
  function rememberPatchBase(workspaceId,version,payload,codec,restored=null){
    if(!workspaceId||!Number.isSafeInteger(version)||codec!=='workspace-patch-v1'||!isObject(payload)){patchBase=null;return;}
    patchServerFor=workspaceId;
    try{patchBase={workspaceId,version,codec,text:restored?null:JSON.stringify(payload),restored};}catch{patchBase=null;}
  }
  // The full save body, the changed-parts diff and the acknowledgement digest
  // all walk the whole multi-megabyte workspace. The codec worker builds them
  // off the page thread; the page falls back to building them itself only when
  // no worker exists or the worker fails.
  async function prepareSaveBodyOffThread(workspaceId,next){
    if(typeof root.Worker!=='function'||!root.LeadIntelWorkspacePatch)return null;
    const baseReady=patchCodec==='workspace-patch-v1'&&patchBase&&patchBase.workspaceId===workspaceId&&patchBase.version===Number(next.version);
    try{
      // A base acknowledged through the page fallback is held as an object
      // (text null); serialize it once here or the worker could not patch and
      // a workspace over the wire limit would fail although a patch exists.
      const baseText=baseReady?(typeof patchBase.text==='string'&&patchBase.text?patchBase.text:patchBase.restored?JSON.stringify(patchBase.restored):null):null;
      const prepared=await runCodec('prepareWorkspaceSaveBody',{workspaceId,next,patchWanted:baseReady,baseText});
      if(typeof prepared?.fullBody!=='string')return null;
      return prepared;
    }catch{return null;}
  }
  async function patchBodyFor(workspaceId,next,fullBody,{always=false}={}){
    const tools=root.LeadIntelWorkspacePatch,restore=root.LeadIntelStateBudget?.restoreFromSync;
    if(!tools||!patchBase||patchBase.workspaceId!==workspaceId||patchBase.version!==Number(next.version))return null;
    try{
      const base=patchBase.restored||(patchBase.restored=tools.normalize(restore?restore(JSON.parse(patchBase.text)):JSON.parse(patchBase.text)));patchBase.text=null;
      const target=tools.normalize(restore?restore(next.payload):next.payload),patch=await tools.createPatch(base,target),body=JSON.stringify({...next,payload:patch});
      return always||body.length*2<fullBody.length?{body,target,bytes:body.length}:{body:null,target,bytes:fullBody.length};
    }catch{return null;}
  }
  root.LeadIntelWorkspacePatchState={last:null};

  function installFetchBoundary(){
    if(!root.fetch||root.__leadintelPersistenceFetchInstalled)return;root.__leadintelPersistenceFetchInstalled=true;nativeFetch=root.fetch.bind(root);
    root.fetch=async function(input,init={}){
      const {leadintelSaveIntent=false,leadintelExplicitSave=false,leadintelPreparedSync=false,leadintelLocalDataAtSaveStart,leadintelNetworkReadComplete,leadintelSaveTiming,...requestInit}=init||{};const url=customerStateUrl(input);if(!url)return nativeFetch(input,requestInit);const method=requestMethod(input,requestInit);
      if(method==="GET"){
        // A version-only read (meta=1) carries no workspace. Until 26 Dec 2026 it went through the workspace read below,
        // which then threw away the last copy the server had confirmed. The next save had nothing to compare with and
        // uploaded the whole workspace, and above the 4 MB wire limit that save failed although one field had changed.
        if(url.searchParams.get("meta")==="1")return nativeFetch(input,requestInit);
        // Reuse the parsed body after snapshot work: its original network stream
        // may expire while a large recovery baseline is being prepared.
        const response=await nativeFetch(input,requestInit);if(!response.ok)return response;const body=await response.clone().json();if(requestInit.signal?.aborted)throw requestInit.signal.reason||new DOMException('Workspace read canceled','AbortError');const workspaceId=url.searchParams.get("workspace_id")||"";
        if(resetIntentMatchesUrl(url)){const cleared=await clearPendingServerReset(url,body);leadintelNetworkReadComplete?.();return jsonResponse(cleared,200);}
        leadintelNetworkReadComplete?.();
        patchCodec=typeof body?.patch_codec==='string'?body.patch_codec:'';rememberPatchBase(workspaceId,Number(body?.version),body?.payload,patchCodec);
        if(isExplicitlySaved()&&hasLocalChangesSinceSnapshot()){
          dirtySinceSave=true;protectLocalChanges();root.setTimeout?.(renderPersistenceStatus,0);
          return jsonResponse(body,response.status);
        }
        root.LeadIntelServerBridge?.checkHydrationRevision?.(workspaceId,body?.version);
        if(body?.payload?.meta?.persistence?.explicit_saved===true||(Number(body.version)>0&&["main","discovery","outreach","delivery"].some(key=>isObject(body.payload?.[key])&&Object.keys(body.payload[key]).length))){
          const versions=safeJson(root.localStorage?.getItem(VERSION_KEY)||'{}',{});
          const sameRevision=isExplicitlySaved()&&readSnapshot()?.server_synced===true&&Number(versions[workspaceId])===Number(body.version);
          await snapshotFromServerPayload(body.payload,{workspaceId,version:Number(body.version),...(sameRevision?{localData:currentWorkspaceData(),dirty:false}:{})});return jsonResponse(body,response.status);
        }
        const version=Math.max(0,Number(body?.version)||0);if(workspaceId)root.sessionStorage?.setItem(HYDRATION_KEY,`${workspaceId}:${version}`);
        if(isExplicitlySaved())return jsonResponse({...body,payload:payloadFromSnapshot()},response.status);
        return jsonResponse({...body,payload:{}},response.status);
      }
      if(method==="PUT"){
        const forceReset=root.sessionStorage?.getItem(FORCE_RESET_KEY)==="1"||resetIntentMatchesUrl(url);const saveIntent=leadintelSaveIntent===true;const explicitSave=leadintelExplicitSave===true;const parsed=safeJson(typeof requestInit?.body==="string"?requestInit.body:"{}",{});const localDataAtPutStart=leadintelLocalDataAtSaveStart||currentWorkspaceData();
        const writeWorkspaceId=url.searchParams.get("workspace_id"),writeAccount=acknowledgementScope(writeWorkspaceId);
        const startedAt=Date.now(),writeBridge=root.LeadIntelServerBridge,writeUser=writeBridge?.session?.user?.id;
        const assertOwner=()=>{
          if(writeAccount===null||acknowledgementScope(writeWorkspaceId)!==writeAccount||root.LeadIntelServerBridge!==writeBridge||writeBridge?.session?.user?.id!==writeUser||writeBridge?.session?.authenticated===false)
            throw Object.assign(new Error('Workspace changed during save'),{code:'save_owner_changed'});
        };
        if(!saveIntent&&!forceReset){root.setTimeout?.(renderPersistenceStatus,0);return jsonResponse({version:Math.max(0,Number(parsed?.version)||0),saved:false},200);}
        const next=withPersistenceMetadata(parsed,!forceReset&&(explicitSave||isExplicitlySaved()));if(forceReset)next.payload.meta.persistence={explicit_saved:false};
        if(!leadintelPreparedSync)next.payload=await prepareSyncPayload(next.payload,{explicitSaved:!forceReset&&(explicitSave||isExplicitlySaved())});
        const offThread=await prepareSaveBodyOffThread(writeWorkspaceId,next);
        assertOwner();
        rememberAttemptedWrite(writeWorkspaceId,Number(next.version),next.payload,writeAccount,offThread?.ackHash||null);
        const fullBody=offThread?offThread.fullBody:JSON.stringify(next);let patched=offThread?offThread.patched||null:await patchBodyFor(writeWorkspaceId,next,fullBody);
        const wireLimit=Number(root.LeadIntelStateBudget?.MAX_RECORD_WIRE_BYTES)||4*1024*1024,overLimit=()=>new Error(`Workspace exceeds the ${Math.floor(wireLimit/1024/1024)} MB transfer limit after lossless packing; research and edits remain preserved locally.`);
        const byteLength=text=>root.TextEncoder?new root.TextEncoder().encode(text).byteLength:text.length;
        const fullBytes=byteLength(fullBody);
        // A whole copy above the wire limit cannot be sent, and it never has to be: the server holds the version this
        // save is based on. Read that copy and send only what differs from it. When the server is already at another
        // version the save is a conflict, and it is answered as one without an upload.
        const changesAgainstServerCopy=async()=>{
          let body;
          try{
            const read=await nativeFetch(url.href,{method:'GET',credentials:requestInit.credentials,headers:{Accept:'application/json'},...(requestInit.signal?{signal:requestInit.signal}:{})});
            if(!read.ok)return null;body=await read.json();
          }catch(error){if(requestInit.signal?.aborted)throw error;return null;}
          assertOwner();
          if(body?.patch_codec!=='workspace-patch-v1'||!isObject(body?.payload)||!Number.isSafeInteger(Number(body.version)))return null;
          patchCodec=body.patch_codec;
          if(Number(body.version)!==Number(next.version))return {conflict:body};
          rememberPatchBase(writeWorkspaceId,Number(body.version),body.payload,patchCodec);
          const forced=await patchBodyFor(writeWorkspaceId,next,fullBody,{always:true});
          return forced?.body&&byteLength(forced.body)<=wireLimit?{patched:forced}:null;
        };
        const conflictAnswer=current=>{const result={error:'Customer state version conflict',current};return {response:jsonResponse(result,409),result};};
        let rescued=null;
        if(!patched?.body&&fullBytes>wireLimit){rescued=await changesAgainstServerCopy();if(rescued?.patched)patched=rescued.patched;else if(!rescued?.conflict)throw overLimit();}
        const firstBytes=patched?.body?byteLength(patched.body):rescued?.conflict?0:fullBytes;
        let usedPatch=Boolean(patched?.body),attempts=1;
        const sentAt=Date.now();
        const send=async body=>{
          assertOwner();
          const response=await nativeFetch(input,{...requestInit,body});
          const result=await response.clone().json().catch(error=>{if(response.ok)throw error;return {};});
          assertOwner();
          return {response,result};
        };
        let {response,result}=rescued?.conflict?conflictAnswer(rescued.conflict):await send(patched?.body||fullBody);
        if(usedPatch&&response.status===422&&result?.code==='patch_rejected'){
          patchBase=null;
          if(fullBytes>wireLimit){
            // The copy this tab compared with is not the server's. Compare once more with the server's own copy.
            const again=rescued?null:await changesAgainstServerCopy();
            if(again?.conflict)({response,result}=conflictAnswer(again.conflict));
            else if(again?.patched){attempts++;({response,result}=await send(again.patched.body));if(response.status===422&&result?.code==='patch_rejected'){patchBase=null;throw overLimit();}}
            else throw overLimit();
          }else{usedPatch=false;attempts++;({response,result}=await send(fullBody));}
        }
        const receivedAt=Date.now(),duration=value=>Number.isFinite(value)?Math.max(0,Math.round(value)):0;
        // Only durations and numeric transfer metrics, in this tab, for the last save.
        const trace={bytes:usedPatch?firstBytes:fullBytes,full:fullBytes,patched:usedPatch,status:response.status,attempts,
          transferBytes:firstBytes+(attempts>1?fullBytes:0),queueMs:duration(leadintelSaveTiming?.queueMs),packMs:duration(leadintelSaveTiming?.packMs),
          prepareMs:duration(sentAt-startedAt),networkMs:duration(receivedAt-sentAt),archiveMs:null};
        root.LeadIntelWorkspacePatchState.last=trace;
        if(requestInit.signal?.aborted)throw requestInit.signal.reason||new DOMException('Workspace save canceled','AbortError');
        if(response.ok&&result?.saved!==false&&Number(result?.version)===Number(next.version)+1){
          // The worker kept the restored copy of this save; promoting it there
          // gives the next changed-parts save its base without re-decoding.
          if(offThread&&patchCodec==='workspace-patch-v1'){patchBase={workspaceId:writeWorkspaceId,version:Number(result.version),codec:patchCodec,text:null,restored:null};runCodec('promoteWorkspaceSaveBase',{workspaceId:writeWorkspaceId,version:Number(result.version)}).catch(()=>{});}
          else rememberPatchBase(writeWorkspaceId,Number(result.version),next.payload,patchCodec,patched?.target||null);
        }else if(response.status===409){patchBase=null;if(isObject(result?.current?.payload))rememberPatchBase(writeWorkspaceId,Number(result.current.version),result.current.payload,patchCodec);}
        // The network response and body are complete. Durable browser storage
        // remains awaited, but must not be rejected by the network deadline.
        leadintelNetworkReadComplete?.();const persisted=response.ok&&result?.saved!==false;
        if(persisted){if(forceReset){root.sessionStorage?.removeItem(FORCE_RESET_KEY);root.localStorage?.removeItem(RESET_PENDING_KEY);root.setTimeout?.(renderPersistenceStatus,0);}else if(explicitSave||(saveIntent&&isExplicitlySaved())){
          const workspaceId=url.searchParams.get("workspace_id"),version=Number(result.version);
          await rememberAcknowledgedWrite(workspaceId,version,next.payload,writeAccount,offThread?.ackHash||null);assertOwner();clearAttemptedWrites(workspaceId,version,writeAccount);
          // The server has committed this version. The browser recovery copy is a second, local copy: when it cannot be
          // read or written in time (IndexedDB answers late while the page is busy after load, archive_read_timeout),
          // reporting the save as failed made the next save reuse the old version, hit a sync conflict and upload the
          // whole workspace again (live, 13 Dec: 409 then a 3.4 MB PUT taking 48 s). Keep the acknowledgement receipt,
          // which lets the next load recognise the server copy as this browser's own, and report the save as done.
          try{
            await snapshotFromServerPayload(next.payload,{workspaceId,version,localData:localDataAtPutStart,dirty:!sameWorkspaceContent(currentWorkspaceData(),localDataAtPutStart)});
            clearAcknowledgedWrite(workspaceId,version,writeAccount);
          }catch(cause){
            if(cause?.code!=='browser_archive_unavailable')throw cause;
            root.LeadIntelWorkspacePatchState.recoveryCopy={status:'deferred',version,phase:String(cause.phase||''),category:String(cause.category||'')};
            // Without a new baseline the page would still look unsaved and autosave the same content again.
            deferredSnapshot={schema_version:1,server_synced:true,workspace_id:workspaceId||'',server_version:version,saved_at:new Date().toISOString(),server_payload:next.payload,data:localDataAtPutStart};
            markExplicitlySaved();dirtySinceSave=!sameWorkspaceContent(currentWorkspaceData(),localDataAtPutStart);
          }
        }}
        trace.archiveMs=duration(Date.now()-receivedAt);
        // The server acknowledgement is already parsed. Snapshot work can
        // outlast the request deadline and invalidate the original stream.
        return jsonResponse(result,response.status);
      }
      return nativeFetch(input,requestInit);
    };
  }

  function disableServerAutosave(){if(typeof Storage!=="undefined"&&Storage.prototype)Storage.prototype.__leadintelServerPatched=true;}
  function hasUnsavedChanges(){return dirtySinceSave||hasLocalChangesSinceSnapshot()||(!isExplicitlySaved()&&hasMeaningfulWorkspaceData());}
  // Only structured error metadata may reach the DOM. Messages, request URLs,
  // response bodies and nested causes can contain private workspace data.
  function persistenceDiagnostic(error){
    const status=typeof error?.status==='number'&&Number.isInteger(error.status)&&error.status>=100&&error.status<=599?`HTTP ${error.status}`:'';
    const code=typeof error?.code==='string'&&/^[a-z][a-z0-9_]{0,63}$/.test(error.code)?error.code:'';
    const name=typeof error?.name==='string'&&/^(?:Error|TypeError|RangeError|SyntaxError|ReferenceError|URIError|EvalError|AggregateError|AbortError|TimeoutError|QuotaExceededError|InvalidStateError|DataError|SecurityError|NetworkError|UnknownError)$/.test(error.name)?error.name:'Error';
    // The server's own reason ("Invalid customer state", a guard message) is
    // the one detail that lets anyone fix a failing save; dropping it left
    // only "Sync failed · retry save" on screen. Raw messages can carry
    // emails, tokens, URLs or markup (workspace-save-diagnostics tests), so
    // only a message made of plain words and basic punctuation is shown; one
    // with @, =, /, quotes or angle brackets is withheld as before.
    const text=String(error?.message||'').replace(/\s+/g,' ').trim().slice(0,160);
    const reason=/^[A-Za-z0-9 .,:;'()…%-]{1,160}$/.test(text)&&!/\d{5,}/.test(text)?text:'';
    return [status,code,name,reason].filter(Boolean).join(' · ');
  }
  // A long save shows how long it has been running, so "Saving workspace…"
  // never looks frozen; the ticker stops as soon as the save settles.
  let savingSince=0,savingTicker=null;
  function savingLabel(){const seconds=savingSince?Math.floor((Date.now()-savingSince)/1000):0;return seconds>=3?`Saving workspace… ${seconds}s`:"Saving workspace…";}
  function trackSavingClock(){
    if(saveInFlight()){if(!savingSince)savingSince=Date.now();if(!savingTicker&&typeof root.setInterval==='function')savingTicker=root.setInterval(()=>{if(!saveInFlight()){root.clearInterval(savingTicker);savingTicker=null;savingSince=0;}renderPersistenceStatus();},1000);savingTicker?.unref?.();return;}
    savingSince=0;if(savingTicker){root.clearInterval?.(savingTicker);savingTicker=null;}
  }
  function persistenceLabel(){if(browserStorageFull)return "Last change not saved · browser storage is full. Keep this page open";if(root.LeadIntelServerBridge?.conflict)return "Sync conflict · local and server versions preserved";if(saveInFlight())return savingLabel();if(saveError)return `${saveError} · changes kept in this browser${saveDiagnostic?` · Details: ${saveDiagnostic}`:""}`;if(!hasMeaningfulWorkspaceData()&&!hasUnsavedChanges())return "New workspace · ready";if(!isExplicitlySaved())return "Unsaved draft · saving shortly";if(hasUnsavedChanges())return "Unsaved changes · saving shortly";return isBrowserOnlySnapshot()?"Saved in this browser · cloud sync pending":"Saved automatically to LeadIntel";}
  function renderPersistenceStatus(){trackSavingClock();if(!saveError)saveDiagnostic="";const label=persistenceLabel();const status=root.document?.querySelector?.(".autosave");if(status)status.innerHTML=`<i></i>${label}`;const visibleStatus=root.document?.getElementById?.("workspace-save-state");if(visibleStatus){visibleStatus.textContent=label;visibleStatus.title=saveError?saveDiagnostic:"";}const bar=root.document?.querySelector?.(".workspace-save-bar");if(bar)bar.dataset.state=saveError||browserStorageFull?"error":saveInFlight()?"saving":hasUnsavedChanges()?"unsaved":isExplicitlySaved()?"saved":"new";const button=root.document?.getElementById?.("save-workspace");if(button){button.textContent=saveInFlight()?"Saving…":root.LeadIntelServerBridge?.conflict?"Keep my local changes":saveError?"Retry save":"Save now";button.disabled=saveInFlight()||(!saveError&&!root.LeadIntelServerBridge?.conflict&&!hasUnsavedChanges()&&!isBrowserOnlySnapshot()&&!root.localStorage?.getItem(DIRTY_KEY)&&!root.localStorage?.getItem(RESET_PENDING_KEY)&&!root.localStorage?.getItem(WRITE_ACK_KEY)&&!root.sessionStorage?.getItem(WRITE_ACK_KEY));}}
  function toast(message){const el=root.document?.getElementById?.("toast");if(!el)return;el.textContent=message;el.classList.add("show");clearTimeout(toast.t);toast.t=setTimeout(()=>el.classList.remove("show"),2400);}
  function waitForBridge(timeout=1800){if(root.LeadIntelServerBridge?.ready===true||(root.LeadIntelServerBridge?.ready===undefined&&root.LeadIntelServerBridge?.session!=null))return Promise.resolve(root.LeadIntelServerBridge);return new Promise(resolve=>{let done=false;const finish=()=>{if(done)return;done=true;root.removeEventListener?.("leadintel:server-ready",finish);resolve(root.LeadIntelServerBridge||null);};root.addEventListener?.("leadintel:server-synced",()=>{saveError="";dirtySinceSave=hasLocalChangesSinceSnapshot();renderPersistenceStatus();});root.addEventListener?.("leadintel:server-conflict",()=>{root.clearTimeout?.(autoSaveTimer);autoSaveTimer=null;renderPersistenceStatus();});root.addEventListener?.("leadintel:server-ready",finish,{once:true});root.setTimeout?.(finish,timeout);});}

  function withTimeout(operation,timeoutMs=SAVE_REQUEST_TIMEOUT_MS,label="Workspace save"){
    const schedule=root.setTimeout||setTimeout;const cancel=root.clearTimeout||clearTimeout;
    return new Promise((resolve,reject)=>{
      let settled=false;
      const finish=(callback,value)=>{if(settled)return;settled=true;cancel(timer);callback(value);};
      const timer=schedule(()=>finish(reject,new Error(label+" timed out")),Math.max(1,Number(timeoutMs)||SAVE_REQUEST_TIMEOUT_MS));
      Promise.resolve().then(operation).then(value=>finish(resolve,value),error=>finish(reject,error));
    });
  }

  function workspaceSaveScope(){try{return JSON.stringify([root.localStorage?.getItem('leadintel_account_context_v1')||'',root.LeadIntelServerBridge?.workspace?.id||root.localStorage?.getItem(WORKSPACE_KEY)||'']);}catch{return null;}}
  async function saveWorkspace(options={}){
    const scope=workspaceSaveScope();if(scope===null)return false;
    if(saveOperation){const saved=await saveOperation;if(!saved||workspaceSaveScope()!==scope)return false;return saveWorkspace(options);}
    const operation=performWorkspaceSave(options,scope),tracked=operation.finally(()=>{if(saveOperation===tracked)saveOperation=null;});saveOperation=tracked;return tracked;
  }
  async function performWorkspaceSave({automatic=false}={},scope){
    if(!saveBusy&&reuseAcknowledgedSave()){renderPersistenceStatus();if(!automatic)toast("Workspace already saved");return true;}
    if(saveBusy)return false;saveBusy=true;renderPersistenceStatus();
    try{const bridge=await waitForBridge();if(workspaceSaveScope()!==scope)throw new Error('Workspace changed while saving; local data was preserved');if(bridge?.ready===false)throw new Error("Workspace is still loading; retry save");if(automatic&&bridge?.conflict)throw new Error("conflict");if(bridge?.session?.authenticated&&bridge?.workspace){
      if(bridge.pendingWorkspaceSave?.()){
        const joined=await withTimeout(async()=>{let result,pending;while((pending=bridge.pendingWorkspaceSave?.())){result=await pending;if(workspaceSaveScope()!==scope)throw new Error('Workspace changed while saving; local data was preserved');if(result?.saved===false)return result;}return result;},SAVE_REQUEST_TIMEOUT_MS);
        if(joined?.saved===false){if(joined.retryable){dirtySinceSave=true;saveError='';return false;}throw new Error(joined.conflict?'conflict':'Workspace could not be saved to LeadIntel');}
        if(workspaceSaveScope()!==scope)throw new Error('Workspace changed while saving; local data was preserved');
        if(reuseAcknowledgedSave(bridge.workspace.id,bridge.stateVersion,true)){if(!automatic)toast('Workspace already saved');return true;}
      }
      const result=await withTimeout(()=>bridge.conflict?bridge.resolveConflictKeepLocal?.():bridge.saveNow?.({saveIntent:true,explicitSave:true}),SAVE_REQUEST_TIMEOUT_MS);if(result?.retryable){dirtySinceSave=true;saveError="";if(!automatic)toast("Changes kept locally · sync is retrying");return false;}if(!result?.saved)throw new Error(result?.conflict?"conflict":"Workspace could not be saved to LeadIntel");if(!automatic)toast("Workspace saved");}else{await captureWorkspaceSnapshot();markExplicitlySaved();dirtySinceSave=false;if(!automatic)toast("Workspace saved in this browser");}saveError="";return true;}
    catch(error){dirtySinceSave=true;const detail=String(error?.message||"");saveError=root.LeadIntelServerBridge?.conflict||detail==="conflict"?"Sync conflict · keep your local changes":/timed out|timeout/i.test(detail)?"Sync timed out · retry save":/500 KB|sync limit|transfer limit/i.test(detail)?"Workspace exceeds sync limit · data preserved":/failed to fetch|network/i.test(detail)?"Could not reach LeadIntel · retry save":"Sync failed · retry save";saveDiagnostic=persistenceDiagnostic(error);if(/exceeds sync limit|^Sync failed/.test(saveError))try{root.LeadIntelAttention?.reportSaveFailure?.(/exceeds sync limit/.test(saveError)||lastSyncBudget?.exceeded?"limit":"failed",{status:error?.status,code:error?.code});}catch{}if(!automatic)toast(saveError);return false;}
    finally{saveBusy=false;renderPersistenceStatus();if(!saveError&&hasUnsavedChanges())scheduleAutoSave();}
  }
  function scheduleAutoSave(){if(root.LeadIntelServerBridge?.conflict){renderPersistenceStatus();return;}if(root.localStorage?.getItem(RESET_PENDING_KEY)||!hasMeaningfulWorkspaceData())return;root.clearTimeout?.(autoSaveTimer);autoSaveTimer=root.setTimeout?.(()=>{autoSaveTimer=null;if(saveInFlight()){scheduleAutoSave();return;}if(hasUnsavedChanges()||(isBrowserOnlySnapshot()&&root.LeadIntelServerBridge?.session?.authenticated&&root.LeadIntelServerBridge?.workspace))void saveWorkspace({automatic:true});},AUTOSAVE_DEBOUNCE_MS);renderPersistenceStatus();}
  function ensureSaveButton(){let button=root.document?.getElementById?.("save-workspace");if(!button){const actions=root.document?.querySelector?.(".top-actions");if(!actions)return false;button=root.document.createElement("button");button.className="ghost-btn";button.type="button";button.id="save-workspace";actions.insertBefore(button,root.document.getElementById("reset-workspace")||null);}if(button.dataset.workspaceSaveBound==="1")return false;button.dataset.workspaceSaveBound="1";button.addEventListener("click",()=>{root.clearTimeout?.(autoSaveTimer);autoSaveTimer=null;void saveWorkspace();});renderPersistenceStatus();return true;}
  function noteStoredWorkspaceEdit(){
    if(isExplicitlySaved()&&!hasLocalChangesSinceSnapshot()){
      if(saveInFlight()){dirtySinceSave=true;protectLocalChanges();scheduleAutoSave();return;}
      if(!saveError){dirtySinceSave=false;clearUnchangedDirtyMarker();}
      renderPersistenceStatus();return;
    }
    dirtySinceSave=true;saveError="";protectLocalChanges();scheduleAutoSave();
  }
  function bridgeSaveSettled(event){
    const currentWorkspace=root.LeadIntelServerBridge?.workspace?.id,detail=event?.detail;
    if(!detail?.workspaceId||detail.workspaceId!==currentWorkspace||root.LeadIntelAccountCache?.current?.()===false)return;
    if(detail.outcome==='failed'){dirtySinceSave=true;if(!saveError)saveError='Sync failed · retry save';renderPersistenceStatus();return;}
    if(detail.outcome==='retry'){dirtySinceSave=true;scheduleAutoSave();return;}
    if(detail.outcome==='saved')saveError='';
    dirtySinceSave=hasLocalChangesSinceSnapshot();
    if(dirtySinceSave)scheduleAutoSave();else{clearUnchangedDirtyMarker();renderPersistenceStatus();}
  }
  function bridgeSaveStarted(event){if(event?.detail?.workspaceId===root.LeadIntelServerBridge?.workspace?.id&&root.LeadIntelAccountCache?.current?.()!==false)renderPersistenceStatus();}
  function noteWorkspaceEdit(event){
    const target=event?.target;if(target?.closest&&!target.closest('.workspace'))return;if(target?.closest?.('#save-workspace,#reset-workspace,#ai-settings-drawer'))return;
    let account,workspace,before;
    try{account=root.localStorage?.getItem('leadintel_account_context_v1')||'';workspace=root.LeadIntelServerBridge?.workspace?.id||root.localStorage?.getItem(WORKSPACE_KEY)||'';before=currentWorkspaceData();}catch{return;}
    // Native event callbacks may run a microtask checkpoint before the target
    // handler. A task observes storage after dispatch, under the same owner.
    root.setTimeout(()=>{
      try{if(root.LeadIntelAccountCache?.current?.()===false||(root.localStorage?.getItem('leadintel_account_context_v1')||'')!==account||(root.LeadIntelServerBridge?.workspace?.id||root.localStorage?.getItem(WORKSPACE_KEY)||'')!==workspace)return;}catch{return;}
      if(!sameWorkspaceContent(currentWorkspaceData(),before))noteStoredWorkspaceEdit();
    },0);
  }
  function handleResetClick(event){
    const button=event?.target?.closest?.("#reset-workspace");if(!button||button.dataset.resetArmed!=="true")return false;
    root.sessionStorage?.setItem(FORCE_RESET_KEY,"1");recordResetIntent();clearExplicitSave();root.setTimeout?.(()=>root.sessionStorage?.removeItem(FORCE_RESET_KEY),5000);root.setTimeout?.(renderPersistenceStatus,0);return true;
  }
  function installUi(){
    root.addEventListener?.('leadintel:workspace-save-settled',bridgeSaveSettled);
    root.addEventListener?.('leadintel:workspace-save-started',bridgeSaveStarted);
    ensureSaveButton();root.document?.addEventListener?.("input",noteWorkspaceEdit,true);root.document?.addEventListener?.("change",noteWorkspaceEdit,true);
    root.document?.addEventListener?.("click",event=>{if(event.target?.closest?.("[data-target-market],[data-remove-target-market],[data-remove-doc],[data-remove-signal],[data-opportunity-active],#add-target-market,#clear-target-markets,#add-custom-signal"))noteWorkspaceEdit(event);},true);
    root.document?.addEventListener?.("click",handleResetClick,true);
    root.addEventListener?.("leadintel:browser-storage",event=>{browserStorageFull=event.detail?.state==="full";renderPersistenceStatus();});
    root.addEventListener?.("leadintel:website-activated",noteStoredWorkspaceEdit);root.addEventListener?.("leadintel:workspace-dirty",noteStoredWorkspaceEdit);root.addEventListener?.("leadintel:sender-identity-changed",noteStoredWorkspaceEdit);root.addEventListener?.("leadintel:server-synced",()=>{saveError="";dirtySinceSave=hasLocalChangesSinceSnapshot();renderPersistenceStatus();});root.addEventListener?.("leadintel:server-conflict",()=>{root.clearTimeout?.(autoSaveTimer);autoSaveTimer=null;renderPersistenceStatus();});root.addEventListener?.("leadintel:server-ready",()=>{if(hasUnsavedChanges()||isBrowserOnlySnapshot())scheduleAutoSave();else renderPersistenceStatus();});renderPersistenceStatus();
  }

  disableServerAutosave();installFetchBoundary();
  const explicitlySaved=isExplicitlySaved();
  const hadMeaningfulUnsavedData=!explicitlySaved&&hasMeaningfulWorkspaceData();
  const changed=prepareForLoad();
  if(changed&&(explicitlySaved||hadMeaningfulUnsavedData)&&root.location?.reload){root.location.reload();return;}
  if(root.document?.readyState==="loading")root.document.addEventListener("DOMContentLoaded",installUi,{once:true});else installUi();

  const ready=loadStoredSnapshot().then(()=>{if(prepareForLoad())root.location?.reload?.();}).catch(cause=>{root.LeadIntelLocalRecoveryWarning={code:'snapshot_read_failed',message:String(cause?.message||cause)};root.console?.warn?.('LeadIntel recovery snapshot is unavailable; continuing authenticated server verification without modifying the stored recovery pointer.',cause);});
  function syncBudget(){return lastSyncBudget;}
  root.LeadIntelWorkspacePersistence={ready,EXPLICIT_SAVE_KEY,SNAPSHOT_KEY,FORCE_RESET_KEY,SERVER_RESET_PENDING_KEY,RESET_PENDING_KEY,WORKSPACE_DATA_KEYS,isExplicitlySaved,hasUnsavedChanges,markExplicitlySaved,clearExplicitSave,currentWorkspaceData,hasMeaningfulWorkspaceData,captureWorkspaceSnapshot,restoreSavedSnapshot,clearWorkspaceData,prepareForLoad,snapshotFromServerPayload,isAcknowledgedBaseline,syncedBase,syncedProjectBrief,syncedProfileAnswer,matchesAcknowledgedWrite,matchesAttemptedWrite,reuseAcknowledgedSave,sectionsAcknowledged,trackSaveData,saveWorkspace,renderPersistenceStatus,handleResetClick,syncBudget,prepareSyncPayload,encodeRecoveryRecord};
})(typeof globalThis!=="undefined"?globalThis:this);
