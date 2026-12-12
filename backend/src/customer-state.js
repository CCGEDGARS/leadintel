import {removeUnavailableMaterials,packMaterialPayload,materialWriteGuard} from './company-material-cleanup.js';
import {messageBatch} from './message-operation-authority.js';
import {WORKSPACE_RECORD_CODEC,MAX_WORKSPACE_TRANSFER_BYTES,PIECES_FORMAT,preparePayloadRecord,preparePieceRecord,pieceRowWrites,payloadRecordWrites,payloadRecordCleanup,readStoredPayload,readOwnedPayload} from './workspace-record-store.js';
import {flowProjectionStatements} from './saved-flow-store.js';
import {validatePlatformOriginalScriptsWrite} from './original-scripts-policy.js';
import stateBudget from '../../customer/state-budget.js';
import workspacePatch from '../../customer/workspace-patch.js';
// A patch rebuilds the full (uncompressed) workspace on the server, so its size
// check is on the rebuilt copy; the storage quota stays the real ceiling.
export const MAX_PATCHED_WORKSPACE_BYTES=24*1024*1024;
export const MAX_CUSTOMER_STATE_BYTES=500*1024;
const ALLOWED_KEYS=new Set(['main','discovery','outreach','delivery','meta']);
const encoder=new TextEncoder();

function object(value){return value&&typeof value==='object'&&!Array.isArray(value)?value:{};}
export function normalizeCustomerPayload(payload){
  if(!payload||typeof payload!=='object'||Array.isArray(payload))throw new Error('Customer state payload must be an object');
  const out={};for(const [key,value] of Object.entries(payload)){if(ALLOWED_KEYS.has(key))out[key]=object(value);}
  return out;
}
export function customerStateSize(payload){return encoder.encode(JSON.stringify(payload)).byteLength;}
export function emptyCustomerState(workspaceId){return {workspace_id:String(workspaceId||''),schema_version:1,version:0,payload:{},updated_at:null};}
export function validateCustomerStateWrite(current,{expectedVersion,schemaVersion,payload,maxBytes=MAX_CUSTOMER_STATE_BYTES}){
  if(payload?.format==='leadintel-workspace-records-v1'||payload?.format===PIECES_FORMAT)throw Error('Stored workspace references cannot be submitted as customer state');
  const normalized=normalizeCustomerPayload(payload);const size=customerStateSize(normalized);if(size>maxBytes)throw new Error(maxBytes===MAX_CUSTOMER_STATE_BYTES?'Customer state exceeds 500 KB limit':maxBytes===MAX_PATCHED_WORKSPACE_BYTES?'Workspace exceeds the 24 MB size limit':'Workspace exceeds the 8 MB transfer limit');
  stateBudget.restoreFromSync(normalized); // Reject malformed references before persisting them.
  const actual=Number(current?.version)||0;const expected=Number(expectedVersion)||0;if(actual!==expected)return {conflict:true,current};
  return {conflict:false,next:{schema_version:Math.max(1,Number(schemaVersion)||1),version:actual+1,payload:normalized}};
}
export async function getCustomerState(env,workspaceId){
  let row=await env.DB.prepare('SELECT workspace_id,schema_version,version,payload_json,updated_at FROM customer_workspace_state WHERE workspace_id=?').bind(workspaceId).first();
  if(!row)return {...emptyCustomerState(workspaceId),state_codec:'workspace-sections-v1',bundle_codec:'workspace-bundle-v1',compression_codec:'workspace-lzw-v2',record_codec:WORKSPACE_RECORD_CODEC,patch_codec:env.WORKSPACE_PATCH==='off'?'':'workspace-patch-v1',max_sync_bytes:MAX_WORKSPACE_TRANSFER_BYTES};
  const owned=await readOwnedPayload(env,workspaceId,row);row=owned.row;const payload=normalizeCustomerPayload(owned.payload);
  await removeUnavailableMaterials(env,workspaceId,payload);
  return {workspace_id:row.workspace_id,schema_version:Number(row.schema_version)||1,version:Number(row.version)||1,payload,record_backed:['leadintel-workspace-records-v1',PIECES_FORMAT].includes(JSON.parse(row.payload_json||'{}')?.format),updated_at:row.updated_at||null,state_codec:'workspace-sections-v1',bundle_codec:'workspace-bundle-v1',compression_codec:'workspace-lzw-v2',record_codec:WORKSPACE_RECORD_CODEC,patch_codec:env.WORKSPACE_PATCH==='off'?'':'workspace-patch-v1',max_sync_bytes:MAX_WORKSPACE_TRANSFER_BYTES};
}
// Save telemetry: wall-clock milliseconds per phase plus payload sizes. Holds
// only numbers and code-defined section names, never workspace content, so it
// can travel in a Server-Timing header and the owner error log.
export function sectionSizes(payload,top=6){
  const sizes={};for(const [key,value] of Object.entries(object(payload)))sizes[key]=customerStateSize(value);
  const main=Object.entries(object(payload?.main)).map(([key,value])=>[`main.${key}`,customerStateSize(value)]).sort((a,b)=>b[1]-a[1]).slice(0,top);
  return {...sizes,...Object.fromEntries(main)};
}
// Kept under the owner log's 300-character message cap: biggest sections first,
// so truncation only ever drops the smallest ones.
export function saveTimingSummary(timing){
  if(!timing)return '';
  const kb=value=>Math.round((Number(value)||0)/1024);
  const phases=Object.entries(timing.phases||{}).map(([key,ms])=>`${key} ${ms}`).join(', ');
  const sections=Object.entries(timing.sections||{}).filter(([,size])=>size>=1024).sort((a,b)=>b[1]-a[1]).map(([key,size])=>`${key} ${kb(size)}`).join(', ');
  const pieces=timing.pieces?` pieces ${timing.pieces.newPieces}/${timing.pieces.pieces} new (${kb(timing.pieces.newBytes)}KB).`:'';
  return `save ${Number(timing.totalMs)||0}ms${timing.patch?' (changes only)':''}, wire ${kb(timing.wireBytes)}KB, raw ${kb(timing.restoredBytes)}KB, ${timing.parts||0} parts.${pieces} ms: ${phases}. KB: ${sections}`;
}
export function serverTimingHeader(timing){
  if(!timing)return '';
  return Object.entries(timing.phases||{}).map(([key,ms])=>`${key.replace(/[^a-z_]/gi,'')};dur=${Number(ms)||0}`).concat(`total;dur=${Number(timing.totalMs)||0}`).join(', ');
}
// First piece save of a workspace: read the new copy back and compare it with
// what was saved. On any mismatch restore the previous stored copy (kept in
// workspace_record_backups) as a new version and record the failure.
async function verifyPieceConversion(env,{workspaceId,version,encoded,expected}){
  let reason='';
  try{const {payload}=await readOwnedPayload(env,workspaceId,{payload_json:encoded});if(JSON.stringify(payload)!==JSON.stringify(expected))reason='read-back differs from the saved workspace';}
  catch(error){reason=String(error?.message||error).slice(0,160);}
  if(!reason)return {ok:true};
  const rollback=await env.DB.prepare(`UPDATE customer_workspace_state SET payload_json=(SELECT payload_json FROM workspace_record_backups WHERE workspace_id=? ORDER BY id DESC LIMIT 1),version=version+1,updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND version=? AND EXISTS(SELECT 1 FROM workspace_record_backups WHERE workspace_id=?)`).bind(workspaceId,workspaceId,version,workspaceId).run();
  try{const {recordPlatformError}=await import('./owner-errors.js');await recordPlatformError(env,{workspaceId,source:'sync',category:'piece_conversion_failed',errorCode:'piece_conversion_failed',route:'/api/customer/state',method:'PUT',httpStatus:500,message:'Workspace piece conversion rolled back: '+reason});}catch{}
  return {ok:false,rolledBack:Number(rollback?.meta?.changes||0)>0,version:version+1};
}
export async function putCustomerState(env,{workspaceId,userId,expectedVersion,schemaVersion,payload,role,allowFlowSwitch=false,trustedSnapshotOriginals=false,operationContext=null,operationAssertions=[],timing=null,pieces=true},retryMaterialRace=true){
  const started=Date.now();let mark=started;const phase=name=>{if(!timing)return;const now=Date.now();timing.phases=timing.phases||{};timing.phases[name]=(timing.phases[name]||0)+(now-mark);mark=now;};
  if(timing)timing.wireBytes=customerStateSize(object(payload));
  const current=await getCustomerState(env,workspaceId);phase('read_current');
  let maxBytes=MAX_WORKSPACE_TRANSFER_BYTES;
  if(workspacePatch.isPatch(payload)){
   if(env.WORKSPACE_PATCH==='off'){const error=new Error('Changed-parts saves are switched off');error.code='patch_rejected';throw error;}
   // Changed-parts upload: rebuild from the stored copy at the CAS version and
   // accept only the exact workspace the browser hashed. Otherwise 422, and the
   // browser sends its full copy.
   if((Number(expectedVersion)||0)!==(Number(current.version)||0))return {conflict:true,current};
   let rebuilt=null;
   try{rebuilt=workspacePatch.applyPatch(stateBudget.restoreFromSync(current.payload),payload);if(await workspacePatch.hash(rebuilt)!==payload.target)rebuilt=null;}catch{rebuilt=null;}
   phase('patch');
   if(!rebuilt){const error=new Error('Workspace patch does not match the saved workspace');error.code='patch_rejected';throw error;}
   // Very large (but well-compressing) workspaces keep the full compressed path.
   if(customerStateSize(rebuilt)>MAX_PATCHED_WORKSPACE_BYTES){const error=new Error('Workspace is too large to save as changes only');error.code='patch_rejected';throw error;}
   if(timing)timing.patch=true;
   payload=rebuilt;maxBytes=MAX_PATCHED_WORKSPACE_BYTES;
  }
  const decision=validateCustomerStateWrite(current,{expectedVersion,schemaVersion,payload,maxBytes});if(decision.conflict){phase('validate');if(timing)timing.totalMs=Date.now()-started;return decision;}
  const restored=stateBudget.restoreFromSync(decision.next.payload);phase('decode');
  if(timing){timing.restoredBytes=customerStateSize(restored);timing.sections=sectionSizes(restored);}
  if(await removeUnavailableMaterials(env,workspaceId,restored))decision.next.payload=packMaterialPayload(restored);phase('materials');
  if(!allowFlowSwitch&&current.payload?.main?.myFlow?.id!==restored.main?.myFlow?.id&&(current.payload?.main?.myFlow?.id||restored.main?.myFlow?.id))throw new Error('Open a flow through My Flows before changing the active flow');
  // Only the authenticated saved-flow route can restore a trusted, CAS-guarded
  // database snapshot. Browser payloads never receive this internal authority.
  if(!(allowFlowSwitch&&trustedSnapshotOriginals&&operationContext&&operationAssertions.length))await validatePlatformOriginalScriptsWrite(env,current.payload,restored,userId);
  phase('scripts');
  const next=decision.next;
  // Pieces: big workspaces are stored as content-addressed pieces so a save only
  // writes what changed. WORKSPACE_PIECES=off keeps the records-v1 path.
  const usePieces=pieces&&env.WORKSPACE_PIECES!=='off'&&(current.record_backed===true||customerStateSize(next.payload)>384*1024);
  const record=usePieces?await preparePieceRecord(env,workspaceId,restored,{restored:true,currentVersion:current.version}):await preparePayloadRecord(next.payload,{forceRecords:current.record_backed===true}),encoded=record.encoded;
  if(timing){timing.parts=usePieces?record.rows.length:record.chunks.length;if(usePieces)timing.pieces=record.stats;}phase('encode');
  const projection=await flowProjectionStatements(env,workspaceId,current.payload,restored,encoded,next.version);
  let guardSql=projection.guard?' AND EXISTS(SELECT 1 FROM saved_flows WHERE workspace_id=? AND id=? AND revision=?)':'';
  const guardArgs=projection.guard?[workspaceId,projection.guard.id,projection.guard.revision]:[];
  const libraryGuard=materialWriteGuard(env,restored.main);
  if(libraryGuard){guardSql+=libraryGuard.sql;guardArgs.push(workspaceId,...libraryGuard.ids,libraryGuard.ids.length);}
  let statement;
  if(current.version===0){
    statement=env.DB.prepare(`INSERT OR IGNORE INTO customer_workspace_state(workspace_id,schema_version,version,payload_json,updated_by,updated_at) SELECT ?,?,?,?,?,CURRENT_TIMESTAMP WHERE 1=1${guardSql}`).bind(workspaceId,next.schema_version,next.version,encoded,userId,...guardArgs);
  }else{
    statement=env.DB.prepare(`UPDATE customer_workspace_state SET schema_version=?,version=version+1,payload_json=?,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND version=?${guardSql}`).bind(next.schema_version,encoded,userId,workspaceId,current.version,...guardArgs);
  }
  let writes,backupIndex=-1;
  if(usePieces){
   // Manifest (version CAS) first, then cleanup frees replaced pieces, then the
   // new pieces land only while that manifest is the committed one.
   // The first piece save keeps the previous stored copy as a 7-day backup.
   const backup=env.DB.prepare(`INSERT INTO workspace_record_backups(workspace_id,payload_json,reason) SELECT workspace_id,payload_json,'pieces-conversion' FROM customer_workspace_state WHERE workspace_id=? AND version=? AND COALESCE(json_extract(payload_json,'$.format'),'')<>'${PIECES_FORMAT}'`).bind(workspaceId,current.version);
   writes=[backup,statement,...projection.writes,env.DB.prepare("DELETE FROM workspace_record_backups WHERE workspace_id=? AND created_at<datetime('now','-7 days')").bind(workspaceId),payloadRecordCleanup(env,workspaceId),...pieceRowWrites(env,workspaceId,record,'EXISTS(SELECT 1 FROM customer_workspace_state WHERE workspace_id=? AND version=? AND payload_json=?)',[workspaceId,next.version,encoded])];
   backupIndex=0;
  }else{
   const chunks=payloadRecordWrites(env,workspaceId,record,'EXISTS(SELECT 1 FROM customer_workspace_state WHERE workspace_id=? AND version=? AND payload_json=?)',[workspaceId,next.version,encoded]);
   writes=[statement,...projection.writes];
   if(record.chunks.length||current.record_codec&&customerStateSize(current.payload)>384*1024)writes.push(payloadRecordCleanup(env,workspaceId));
   writes.push(...chunks);
  }
  const statementIndex=writes.indexOf(statement);
  phase('prepare_writes');
  let results;
  try{results=operationContext?(await messageBatch(env,operationContext,writes,operationAssertions)).slice(-writes.length):writes.length>1?await env.DB.batch(writes):[await statement.run()];}
  catch(error){
   // Converting keeps the old copy as a backup, so it briefly needs room for
   // both. A workspace near its quota keeps saving the old way instead.
   if(usePieces&&/WORKSPACE_STORAGE_FULL/.test(String(error?.message||error))&&JSON.parse((await env.DB.prepare('SELECT payload_json FROM customer_workspace_state WHERE workspace_id=?').bind(workspaceId).first())?.payload_json||'{}')?.format!==PIECES_FORMAT)
    return putCustomerState(env,{workspaceId,userId,expectedVersion,schemaVersion,payload,role,allowFlowSwitch,trustedSnapshotOriginals,operationContext,operationAssertions,timing,pieces:false},retryMaterialRace);
   throw error;
  }
  const result=results[statementIndex];
  phase('write');if(timing)timing.totalMs=Date.now()-started;
  if(Number(result?.meta?.changes||0)<1){
    const latest=await getCustomerState(env,workspaceId);
    if(libraryGuard&&retryMaterialRace&&latest.version===current.version){const retried=await putCustomerState(env,{workspaceId,userId,expectedVersion,schemaVersion,payload,role,allowFlowSwitch,trustedSnapshotOriginals,operationContext,operationAssertions,timing,pieces},false);if(timing)timing.totalMs=Date.now()-started;return retried;}
    return {conflict:true,current:latest};
  }
  if(usePieces&&Number(results[backupIndex]?.meta?.changes||0)>0){
   const verified=await verifyPieceConversion(env,{workspaceId,version:next.version,encoded,expected:record.restored});
   // A rolled-back conversion never reports this save as stored: save the same
   // workspace again in the previous (records-v1) format on top of the restore.
   if(!verified.ok){
    if(verified.rolledBack)return putCustomerState(env,{workspaceId,userId,expectedVersion:verified.version,schemaVersion,payload,role,allowFlowSwitch,trustedSnapshotOriginals,operationContext,operationAssertions,timing,pieces:false},false);
    return {conflict:true,current:await getCustomerState(env,workspaceId)};
   }
  }
  // Return the revision this CAS committed, never a later writer's payload.
  return {conflict:false,state:{workspace_id:workspaceId,...next,updated_at:null}};
}
