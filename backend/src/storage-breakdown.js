import {storageBreakdown} from './workspace-storage-management.js';
import {BODY_IDLE_DAYS,ARCHIVE_DAYS,ARCHIVE_KEEP_DAYS} from './buyer-task-retention.js';
// Compact summary for the Settings → Storage card: the existing per-table
// inventory grouped into product areas, Find buyers growth per run, and what
// automatic clean-up removed. Read only; requested with detail=1.
const len=column=>`COALESCE(length(CAST(${column} AS BLOB)),0)`;
const AREAS=[
 ['find_buyers','Find buyers runs',/^buyer_research_/],
 ['company_lists','Company lists',/^company_(?:list|market_map)/],
 ['website_scans','Website scans',/^website_/],
 ['workspace','Saved workspace',/^(customer_workspace_state|workspace_payload_records|snapshots|saved_flow)/],
 ['crm','CRM and research',/^(crm_|companies|contacts|evidence_items|signals|opportunit|intelligence_|research_runs|run_events)/]
];
// Written from the numbers the clean-up itself uses (buyer-task-retention.js), so the text cannot say another rule than
// the one that runs. On 26 Dec 2026 the rule changed and this text still named the old 1, 7 and 30 days.
const days=n=>n===1?'1 day':n+' days';
export const RETENTION_NOTE=`Find buyers keeps the people, sources and paid emails/phones of every run. The raw page text and search results of a run that has finished or stopped are moved to an archive when the run has not been used for ${days(BODY_IDLE_DAYS)}; archived text does not count toward this allowance and is still read when the run is opened again. An archived copy is deleted ${days(ARCHIVE_DAYS)} after it was moved, or ${days(ARCHIVE_KEEP_DAYS)} after the run was last used if that is later.`;
export async function storageSummary(env,workspaceId,usedBytes){
 const groups=(await storageBreakdown(env,workspaceId)).filter(group=>group.meter!=='files_bytes');
 const totals=new Map(AREAS.map(([key,label])=>[key,{key,label,bytes:0}]));
 let grouped=0;
 for(const group of groups){const area=AREAS.find(([, ,pattern])=>pattern.test(group.key));if(!area)continue;totals.get(area[0]).bytes+=Number(group.bytes)||0;grouped+=Number(group.bytes)||0;}
 const areas=[...totals.values(),{key:'other',label:'Messages and other records',bytes:Math.max(0,Number(usedBytes||0)-grouped)}].filter(row=>row.bytes>0).sort((a,b)=>b.bytes-a.bytes);
 const runs=await env.DB.prepare(`SELECT COUNT(*) AS runs,COALESCE(SUM(${len('j.input_json')}+${len('j.result_json')}+${len('j.diagnostic_json')}+COALESCE((SELECT SUM(${len('t.result_json')}+${len('t.error')}+${len('t.request_value')}) FROM buyer_research_tasks t WHERE t.job_id=j.id),0)),0) AS bytes FROM (SELECT id,input_json,result_json,diagnostic_json FROM buyer_research_jobs WHERE workspace_id=? AND status NOT IN ('queued','running') ORDER BY rowid DESC LIMIT 10) j`).bind(workspaceId).first();
 const cleaned=await env.DB.prepare(`SELECT COALESCE(SUM(${len('result_json')}),0) AS bytes FROM buyer_research_task_archive WHERE workspace_id=?`).bind(workspaceId).first();
 return {areas,find_buyers_per_run_bytes:Number(runs?.runs)?Math.round(Number(runs.bytes)/Number(runs.runs)):0,find_buyers_runs_sampled:Number(runs?.runs)||0,cleaned_last_30_days_bytes:Number(cleaned?.bytes)||0,retention:RETENTION_NOTE};
}
