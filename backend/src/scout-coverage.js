import {readBuyerCheckpoint} from './buyer-checkpoint.js';
import {scoutEmployerPage} from './scout-buyer-evidence.js';

// Existing job checkpoints own the history. Only return public routes that
// the same employer previously published and a completed task actually read.
export async function rememberedRoutes(db,row,candidate){
 if(!candidate.crmId||row.domain!==candidate.domain)return [];
 const previous=await db.prepare(`SELECT id,result_json FROM buyer_research_jobs
  WHERE workspace_id=? AND domain=? AND id<>? AND status IN ('complete','needs_review')
  AND updated_at BETWEEN datetime('now','-30 days') AND CURRENT_TIMESTAMP
  AND json_extract(input_json,'$.candidate.crmId')=? AND json_extract(input_json,'$.candidate.company')=?
  AND json_extract(input_json,'$.candidate.market')=? AND json_extract(input_json,'$.scoutCompanyListId') IS NOT NULL
  ORDER BY updated_at DESC,id DESC LIMIT 3`).bind(row.workspace_id,row.domain,row.id,candidate.crmId,candidate.company,candidate.market).all();
 const scores=new Map(),failed=new Set();
 for(const previousJob of previous.results){
  const prior=readBuyerCheckpoint(previousJob.result_json);
  if(prior?.domain!==row.domain||prior.crmId!==candidate.crmId||prior.company!==candidate.company||prior.market!==candidate.market)continue;
  const tasks=await db.prepare(`SELECT request_value,status,json_extract(result_json,'$.url') url,
    json_extract(result_json,'$.sourceRead') ok FROM buyer_research_tasks
    WHERE job_id=? AND kind='read' ORDER BY updated_at DESC LIMIT 40`).bind(previousJob.id).all();
  const successful=new Set();
  for(const t of tasks.results){
   if(t.status==='complete'&&t.ok&&t.url===t.request_value)successful.add(t.url);
   else if(!scores.has(t.request_value))failed.add(t.request_value);
  }
  for(const person of prior.people||[]){
   const url=person.publicNameUrl;
   if(!successful.has(url)||failed.has(url)||!scoutEmployerPage(url,row.domain)||/[?#]/.test(url)||url.length>350)continue;
   scores.set(url,(scores.get(url)||0)+1);
  }
 }
 return [...scores].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,2).map(([url])=>url);
}

// Never expand the enclosing reader's limits. Focus later waves on missing
// functions. Leave unvisited routes pending in the normal partial inventory.
export function coverageWindow(pending,count,missing=[]){
 if(count>=3)return 0;
 const priority=entry=>{
  const path=new URL(entry.url).pathname;
  if(missing.includes('procurement')&&/inkop|innkjop|indkob|procurement|purchasing/i.test(path))return -3;
  if(/\/(kontakt(?:a-oss|-oss|-os)?|contact(?:-us)?|employees|team|medarbejdere|medarbetare|ansatte)\/?$/i.test(path))return -2;
  if(/ledning|ledelse|staff|management|people/i.test(path))return -1;
  return entry.priority;
 };
 pending.sort((a,b)=>priority(a)-priority(b)||a.priority-b.priority);
 return 3-count;
}
