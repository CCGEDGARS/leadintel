import evidence from '../../customer/company-material-evidence.js';
import budget from '../../customer/state-budget.js';
import {readStoredPayload,preparePayloadRecord,payloadRecordWrites,payloadRecordCleanup,MAX_WORKSPACE_TRANSFER_BYTES} from './workspace-record-store.js';

export function materialWriteGuard(env,main){
 const ids=env.WRITING_REFERENCES_BUCKET?[...evidence.sourceIds(main)].map(id=>id.slice('material:'.length)):[];
 return ids.length?{sql:` AND (SELECT count(*) FROM company_materials WHERE workspace_id=? AND status='Ready' AND id IN (${ids.map(()=>'?').join(',')}))=?`,ids}:null;
}

export function packMaterialPayload(payload){
 return budget.prepareForSync(payload,{allowSectionPacking:true,allowBundlePacking:true,allowCompressionPacking:true,maxSyncBytes:MAX_WORKSPACE_TRANSFER_BYTES}).payload;
}

// Old tabs and saved flows can still submit an extracted copy after the original was deleted.
export async function removeUnavailableMaterials(env,workspace,payload){
 const ids=evidence.sourceIds(payload.main);
 if(!ids.size||!env.WRITING_REFERENCES_BUCKET)return false;
 const {results}=await env.DB.prepare("SELECT id FROM company_materials WHERE workspace_id=? AND status='Ready'").bind(workspace).all();
 for(const row of results)ids.delete('material:'+row.id);
 return evidence.removeSources(payload.main,ids);
}

export async function purgeCompanyMaterial(env,workspace,id){
 const removed=new Set(['material:'+id]);
 const {results}=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('customer_workspace_state','saved_flows','saved_flow_versions','workspace_payload_records')").all();
 const tables=new Set(results.map(row=>row.name));
 for(const table of ['customer_workspace_state','saved_flows','saved_flow_versions']){
  if(!tables.has(table))continue;
  const owners=await env.DB.prepare('SELECT rowid AS owner FROM '+table+' WHERE workspace_id=?').bind(workspace).all();
  for(const {owner} of owners.results){
   const where='workspace_id=? AND rowid=?';
   for(let attempt=0;;attempt++){
    const row=await env.DB.prepare('SELECT payload_json FROM '+table+' WHERE '+where).bind(workspace,owner).first();
    if(!row)break;
    const payload=await readStoredPayload(env,workspace,row.payload_json);
    if(!evidence.removeSources(payload.main,removed))break;
    delete payload.main.materialSelectionReviewed;
    const record=await preparePayloadRecord(packMaterialPayload(payload));
    const invalidate=table==='saved_flows'?",revision=revision+1,status=CASE WHEN status='automatic' THEN 'needs_review' ELSE status END":"";
    // Redaction is orthogonal to the customer's edits. Keep the working-copy save version
    // and compare the entire previous record so an overlapping edit is never overwritten.
    const update=table==='saved_flow_versions'
     ?env.DB.prepare('INSERT OR REPLACE INTO saved_flow_versions(rowid,workspace_id,flow_id,version,name,payload_json,config_json,created_by,created_at) SELECT rowid,workspace_id,flow_id,version,name,?,config_json,created_by,created_at FROM saved_flow_versions WHERE '+where+' AND payload_json=? AND EXISTS(SELECT 1 FROM company_materials WHERE workspace_id=? AND id=? AND status=?)').bind(record.encoded,workspace,owner,row.payload_json,workspace,id,'Deleting')
     :env.DB.prepare('UPDATE '+table+' SET payload_json=?'+invalidate+' WHERE '+where+' AND payload_json=?').bind(record.encoded,workspace,owner,row.payload_json);
    const chunks=payloadRecordWrites(env,workspace,record,'EXISTS(SELECT 1 FROM '+table+' WHERE '+where+' AND payload_json=?)',[workspace,owner,record.encoded]);
    const result=chunks.length?(await env.DB.batch([update,...chunks]))[0]:await update.run();
    if(result.meta.changes)break;
    if(attempt===2)throw Error('Company materials changed during cleanup. Cleanup will retry.');
   }
  }
 }
 if(tables.size===4)await payloadRecordCleanup(env,workspace).run();
}
