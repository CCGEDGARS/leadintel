import {storageBreakdown} from './workspace-storage-management.js';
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
export const RETENTION_NOTE='Find buyers keeps the latest run per company in full. Raw page text and search results are archived after 1 day for a replaced or canceled run, after 7 days for a run that stopped before finishing, and after 30 days for any run; archived copies can be restored for 30 days. People, sources and paid emails/phones are always kept.';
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
