// "Check my workspace" for Ask LeadIntel (11 Dec 2026, Edgars).
// Read-only report of leftovers that make a workspace feel broken or full, with
// a one-click fix per item that the user confirms. Rules:
// - nothing is removed silently; every removal is copied to
//   workspace_cleanup_archive first and can be restored for 30 days;
// - people, sources and paid emails/phones are never touched;
// - only leftovers with no results of their own are offered for removal
//   (a list that found nothing, a canceled scan replaced by a newer scan).
import {ARCHIVE_DAYS} from './buyer-task-retention.js';
import {getStorageStatus} from './workspace-storage.js';

const STALE_DAYS=2;
const TABLES={
 company_list:{table:'company_lists',columns:['id','workspace_id','requested_by','session_hash','input_json','state_json','status','last_error','saved','revision','lease_token','lease_until','created_at','updated_at']},
 website_scan:{table:'website_contact_jobs',columns:['id','workspace_id','company_id','requested_by','requested_role','session_hash','input_json','state_json','status','revision','lease_token','lease_until','deadline_at','created_at','updated_at']}
};
// Each removable kind is defined once by its SQL condition, so the report and
// the fix can never disagree about what is safe to remove.
const REMOVABLE={
 company_list:`t.status NOT IN ('queued','running') AND t.saved=0 AND datetime(t.updated_at)<datetime('now','-${STALE_DAYS} days')
  AND COALESCE(json_array_length(t.state_json,'$.results'),0)=0 AND json_extract(t.input_json,'$.taskId') IS NULL`,
 // A canceled scan is removable only when a later scan of the same company exists
 // (by created_at, which Restore keeps; rowid changes on restore) and the old
 // scan holds nothing that later scan lacks: no person with an email, phone or
 // paid contact data, and every named person also appears in the later scan.
 website_scan:`t.status='canceled' AND datetime(t.updated_at)<datetime('now','-${STALE_DAYS} days')
  AND EXISTS(SELECT 1 FROM website_contact_jobs n WHERE n.workspace_id=t.workspace_id AND n.company_id=t.company_id AND n.id<>t.id AND (n.created_at>t.created_at OR (n.created_at=t.created_at AND n.id>t.id)))
  AND NOT EXISTS(SELECT 1 FROM json_each(t.state_json,'$.people') p WHERE json_extract(p.value,'$.contactData') IS NOT NULL OR COALESCE(json_extract(p.value,'$.email'),'')<>'' OR COALESCE(json_extract(p.value,'$.phone'),'')<>''
   OR NOT EXISTS(SELECT 1 FROM website_contact_jobs n2,json_each(n2.state_json,'$.people') q WHERE n2.workspace_id=t.workspace_id AND n2.company_id=t.company_id AND n2.id<>t.id AND n2.created_at>=t.created_at AND lower(trim(json_extract(q.value,'$.name')))=lower(trim(json_extract(p.value,'$.name')))))`
};
const n=value=>Number(value)||0;
const text=(value,max=160)=>String(value??'').replace(/\s+/g,' ').trim().slice(0,max);
function parse(value){try{return JSON.parse(value||'{}')||{};}catch{return {};}}
function mb(bytes){return `${(n(bytes)/1e6).toFixed(n(bytes)<1e6?2:1)} MB`;}

async function removable(env,workspaceId,kind,id=null){
 const {table}=TABLES[kind];
 return (await env.DB.prepare(`SELECT t.* FROM ${table} t WHERE t.workspace_id=? AND ${REMOVABLE[kind]} ${id?'AND t.id=?':''} ORDER BY t.updated_at LIMIT 50`).bind(...(id?[workspaceId,id]:[workspaceId])).all()).results||[];
}
function listLabel(row){const input=parse(row.input_json),state=parse(row.state_json);return text(`${input.name||'Company list'} · ${String(row.created_at||'').slice(0,10)} · ${text(state.reason||'found no companies',90)}`);}
function scanLabel(row){const input=parse(row.input_json);return text(`Website scan ${input.company||input.domain||''} · ${String(row.created_at||'').slice(0,10)} · canceled, a newer scan exists`);}

export async function workspaceHealthReport(env,workspaceId){
 const db=env.DB,items=[];
 // Same calculation the quota enforcement uses (Storage Plus only while paid_until is in the future).
 const status=await getStorageStatus(env,workspaceId).catch(()=>null);
 const used=n(status?.records?.used_bytes??status?.records?.used),limit=n(status?.records?.limit_bytes??status?.records?.limit),percent=limit?Math.round(used*100/limit):0;
 items.push({key:'storage',severity:percent>=80?'fix':'ok',title:`Storage ${mb(used)} of ${mb(limit)} (${percent}%)`,detail:percent>=80?'Close to full. Remove the leftovers below; Find buyers raw pages are archived automatically.':'Plenty of room.',actions:[]});
 const lists=await removable(env,workspaceId,'company_list');
 for(const row of lists)items.push({key:`company_list:${row.id}`,severity:'fix',title:'Company list that found no companies',detail:listLabel(row),bytes:n(row.state_json?.length)+n(row.input_json?.length),actions:[{action:'archive',kind:'company_list',id:row.id,label:'Remove (restorable 30 days)'}]});
 const paused=await db.prepare(`SELECT id,input_json,state_json,updated_at FROM company_lists WHERE workspace_id=? AND status='incomplete' AND COALESCE(json_array_length(state_json,'$.results'),0)>0 ORDER BY updated_at DESC LIMIT 20`).bind(workspaceId).all();
 for(const row of paused.results||[]){const s=parse(row.state_json),i=parse(row.input_json);items.push({key:`paused_list:${row.id}`,severity:'info',title:`Paused company list: ${(s.results||[]).length} of ${n(i.count)||'?'} companies`,detail:text(`${s.reason||'Paused'} Open Companies and press Resume to continue; found companies are kept.`,220),actions:[]});}
 const scans=await removable(env,workspaceId,'website_scan');
 for(const row of scans)items.push({key:`website_scan:${row.id}`,severity:'fix',title:'Old canceled website scan',detail:scanLabel(row),bytes:n(row.state_json?.length)+n(row.input_json?.length),actions:[{action:'archive',kind:'website_scan',id:row.id,label:'Remove (restorable 30 days)'}]});
 const runs=await db.prepare(`SELECT SUM(status='canceled') canceled,SUM(status NOT IN ('queued','running','canceled') AND phase<>'done') stopped FROM buyer_research_jobs WHERE workspace_id=?`).bind(workspaceId).first();
 if(n(runs?.canceled)+n(runs?.stopped))items.push({key:'find_buyers',severity:'info',title:`Find buyers: ${n(runs.canceled)} canceled and ${n(runs.stopped)} unfinished runs`,detail:'Their raw page text is archived automatically (canceled after 1 day, unfinished after 7). People, sources and paid contact data stay.',actions:[]});
 const errors=await db.prepare(`SELECT category,COUNT(*) n,MAX(created_at) last FROM platform_errors WHERE workspace_id=? AND datetime(created_at)>=datetime('now','-7 days') GROUP BY category ORDER BY n DESC LIMIT 5`).bind(workspaceId).all();
 for(const row of errors.results||[])items.push({key:`errors:${row.category}`,severity:'info',title:`${n(row.n)} ${String(row.category).replace(/_/g,' ')} error${n(row.n)===1?'':'s'} in the last 7 days`,detail:row.category==='sync_conflict'?'Two copies of this workspace were saved at the same time. Keep one browser tab open while you work.':'Logged for the LeadIntel team, who are notified.',actions:[]});
 const checks=await db.prepare(`SELECT COUNT(*) n FROM copilot_diagnostics WHERE workspace_id=? AND status='open'`).bind(workspaceId).first();
 if(n(checks?.n))items.push({key:'checks',severity:'info',title:`${n(checks.n)} open suggestion${n(checks.n)===1?'':'s'} for your profile`,detail:'Ask "what should I improve in my profile?" to go through them.',actions:[]});
 const archived=await listCleanupArchive(env,workspaceId);
 const fixes=items.filter(item=>item.severity==='fix'&&item.actions.length).length;
 return {checked_at:new Date().toISOString(),summary:fixes?`${fixes} item${fixes===1?'':'s'} can be cleaned up.`:'Nothing to clean up.',items,archived};
}

export async function listCleanupArchive(env,workspaceId){
 const {results=[]}=await env.DB.prepare(`SELECT id,kind,label,bytes,archived_at FROM workspace_cleanup_archive WHERE workspace_id=? AND restored_at IS NULL AND datetime(archived_at)>=datetime('now','-${ARCHIVE_DAYS} days') ORDER BY archived_at DESC LIMIT 50`).bind(workspaceId).all();
 return results.map(row=>({...row,bytes:n(row.bytes)}));
}

export async function applyWorkspaceHealthFix(env,workspaceId,userId,body={}){
 const action=String(body.action||''),kind=String(body.kind||''),id=String(body.id||'');
 if(action==='restore')return restoreCleanup(env,workspaceId,id);
 if(action!=='archive'||!TABLES[kind]||!/^[A-Za-z0-9._:-]{1,180}$/.test(id))throw Object.assign(new Error('This clean-up action is not allowed.'),{status:400});
 const [row]=await removable(env,workspaceId,kind,id);
 if(!row)throw Object.assign(new Error('This item changed or is no longer safe to remove. Run the check again.'),{status:409});
 const {table}=TABLES[kind],archiveId=crypto.randomUUID(),rowJson=JSON.stringify(row),label=kind==='company_list'?listLabel(row):scanLabel(row);
 // Copy, then delete only if the copy exists and the row still matches the safe rule.
 const [,deleted]=await env.DB.batch([
  env.DB.prepare('INSERT INTO workspace_cleanup_archive(id,workspace_id,kind,entity_id,label,row_json,bytes,archived_by) VALUES(?,?,?,?,?,?,?,?)').bind(archiveId,workspaceId,kind,id,label,rowJson,rowJson.length,String(userId||'')),
  env.DB.prepare(`DELETE FROM ${table} WHERE id IN (SELECT t.id FROM ${table} t WHERE t.workspace_id=? AND t.id=? AND ${REMOVABLE[kind]}) AND EXISTS(SELECT 1 FROM workspace_cleanup_archive a WHERE a.id=? AND a.workspace_id=?)`).bind(workspaceId,id,archiveId,workspaceId)
 ]);
 if(!n(deleted?.meta?.changes)){await env.DB.prepare('DELETE FROM workspace_cleanup_archive WHERE id=? AND workspace_id=?').bind(archiveId,workspaceId).run();throw Object.assign(new Error('This item changed while removing it. Run the check again.'),{status:409});}
 return {archived:{id:archiveId,kind,label}};
}

async function restoreCleanup(env,workspaceId,archiveId){
 const row=await env.DB.prepare(`SELECT * FROM workspace_cleanup_archive WHERE id=? AND workspace_id=? AND restored_at IS NULL`).bind(archiveId,workspaceId).first();
 if(!row||!TABLES[row.kind])throw Object.assign(new Error('Nothing to restore. It may already be restored or older than 30 days.'),{status:404});
 const {table,columns}=TABLES[row.kind],data=parse(row.row_json);
 if(data.workspace_id!==workspaceId)throw Object.assign(new Error('Nothing to restore.'),{status:404});
 const cols=columns.filter(col=>Object.prototype.hasOwnProperty.call(data,col));
 let inserted;
 try{[inserted]=await env.DB.batch([
  env.DB.prepare(`INSERT OR IGNORE INTO ${table}(${cols.join(',')}) VALUES(${cols.map(()=>'?').join(',')})`).bind(...cols.map(col=>data[col])),
  env.DB.prepare('UPDATE workspace_cleanup_archive SET restored_at=CURRENT_TIMESTAMP WHERE id=? AND workspace_id=?').bind(archiveId,workspaceId)
 ]);}
 catch{throw Object.assign(new Error('This item cannot be restored because the company it belonged to was removed from the CRM.'),{status:409});}
 return {restored:{id:archiveId,kind:row.kind,entity_id:row.entity_id,inserted:n(inserted?.meta?.changes)>0}};
}

export async function purgeCleanupArchive(env){
 const result=await env.DB.prepare(`DELETE FROM workspace_cleanup_archive WHERE datetime(archived_at)<datetime('now','-${ARCHIVE_DAYS} days') OR (restored_at IS NOT NULL AND datetime(restored_at)<datetime('now','-1 day'))`).run();
 return {purged:n(result?.meta?.changes)};
}
