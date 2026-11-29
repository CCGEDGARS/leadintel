import {sha256} from './security.js';

// Keep resumable work, provider approvals, and source evidence for saved buyers.
// The job and its ranked result survive removal of its temporary search and page cache.
const eligible=`FROM buyer_research_tasks t JOIN buyer_research_jobs j ON j.id=t.job_id
 WHERE j.workspace_id=?1 AND (?2='' OR j.id=?2)
 AND (j.status IN ('complete','canceled') OR (j.status='needs_review' AND j.phase='done'))
 AND t.kind IN ('search','read') AND t.status IN ('failed','complete')
 AND json_extract(j.input_json,'$.taskId') IS NULL
 AND NOT EXISTS(SELECT 1 FROM buyer_research_jobs active WHERE active.workspace_id=j.workspace_id AND active.domain=j.domain AND active.status IN ('running','queued'))
 AND NOT EXISTS(SELECT 1 FROM saved_buyer_shortlists s WHERE s.workspace_id=j.workspace_id AND s.id=j.id)
 AND NOT EXISTS(SELECT 1 FROM buyer_email_evidence e WHERE e.workspace_id=j.workspace_id AND e.domain=j.domain)
 AND NOT EXISTS(SELECT 1 FROM companies c JOIN contacts p ON p.company_id=c.id AND p.workspace_id=c.workspace_id
 WHERE c.workspace_id=j.workspace_id AND c.domain=j.domain)
 AND NOT EXISTS(SELECT 1 FROM crm_companies c JOIN crm_contacts p ON p.workspace_id=c.workspace_id AND p.company_id=c.id
 WHERE c.workspace_id=j.workspace_id AND (c.normalized_domain=j.domain OR c.id=json_extract(j.input_json,'$.candidate.crmId')))`;
const taskBytes='length(CAST(t.result_json AS BLOB))+length(CAST(t.error AS BLOB))+length(CAST(t.request_value AS BLOB))';
export async function cleanupPreview(env,workspace,job=''){
 const {results}=await env.DB.prepare(`SELECT j.id,j.revision,j.domain,j.updated_at,COUNT(*) AS count,SUM(${taskBytes}) AS bytes
 ${eligible} GROUP BY j.id ORDER BY j.id`).bind(workspace,job).all();
 const manifest=JSON.stringify(results.map(row=>[row.id,row.revision,row.count,row.bytes]));
 return {runs:results,count:results.reduce((n,r)=>n+r.count,0),bytes:results.reduce((n,r)=>n+r.bytes,0),token:await sha256(workspace+manifest)};
}
export async function clearTemporaryResearch(env,workspace,userId,{job='',token}){
 if(typeof job!=='string'||job.length>100||typeof token!=='string')throw Object.assign(Error('Invalid cleanup selection.'),{status:400});
 const preview=await cleanupPreview(env,workspace,job);
 if(preview.token!==token)throw Object.assign(Error('Temporary activity changed. Refresh and review the cleanup again.'),{status:409});
 if(!preview.count)return {removed:0};
 const versions=JSON.stringify(preview.runs.map(row=>[row.id,row.revision]));
 const cleared=await env.DB.prepare(`DELETE FROM buyer_research_tasks WHERE rowid IN (SELECT t.rowid ${eligible}
 AND EXISTS(SELECT 1 FROM json_each(?3) v WHERE json_extract(v.value,'$[0]')=j.id AND json_extract(v.value,'$[1]')=j.revision)
 AND EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=?1 AND user_id=?4 AND role='owner')) RETURNING 1 AS removed`).bind(workspace,job,versions,userId).all();
 // D1 includes the storage-accounting trigger in meta.changes. RETURNING counts only the selected tasks.
 return {removed:cleared.results.length};
}
