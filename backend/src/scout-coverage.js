import {learnOutcome} from './scout-recovery.js';
import {norwegianStaffUrl} from './scout-directory.js';
import {readBuyerCheckpoint} from './buyer-checkpoint.js';
import {TASK_BODY_SQL} from './buyer-task-retention.js';
import {scoutEmployerPage,retainScoutBuyers} from './scout-buyer-evidence.js';

// Existing job checkpoints own the history. Only return public routes that
// the same employer previously published and a completed task actually read.
// anyJob: an ordinary Find buyers search also learns from, and teaches, every earlier search of the same company in
// the same workspace (Scout-list searches keep their own stricter history).
export async function rememberedRoutes(db,row,candidate,memory=new Map(),{anyJob=false}={}){
 if(!candidate.crmId||row.domain!==candidate.domain)return [];
 const previous=await db.prepare(`SELECT id,result_json,diagnostic_json FROM buyer_research_jobs
  WHERE workspace_id=? AND domain=? AND id<>? AND status IN ('complete','needs_review')
  AND updated_at BETWEEN datetime('now','-30 days') AND CURRENT_TIMESTAMP
  AND json_extract(input_json,'$.candidate.crmId')=? AND json_extract(input_json,'$.candidate.company')=?
  AND json_extract(input_json,'$.candidate.market')=? AND (?=1 OR json_extract(input_json,'$.scoutCompanyListId') IS NOT NULL)
  ORDER BY updated_at DESC,id DESC LIMIT 3`).bind(row.workspace_id,row.domain,row.id,candidate.crmId,candidate.company,candidate.market,anyJob?1:0).all();
 const scores=new Map(),failed=new Set();
 for(const previousJob of previous.results){
  const prior=readBuyerCheckpoint(previousJob.result_json);
  if(prior?.domain!==row.domain||prior.crmId!==candidate.crmId||prior.company!==candidate.company||prior.market!==candidate.market)continue;
  const tasks=await db.prepare(`SELECT t.request_value,t.status,json_extract(${TASK_BODY_SQL},'$.url') url,
    json_extract(${TASK_BODY_SQL},'$.sourceRead') ok FROM buyer_research_tasks t
    WHERE t.job_id=? AND t.kind='read' ORDER BY t.updated_at DESC LIMIT 40`).bind(previousJob.id).all();
  const successful=new Set();
  for(const t of tasks.results){
   if(t.status==='complete'&&t.ok&&t.url===t.request_value)successful.add(t.url);
   else if(!scores.has(t.request_value))failed.add(t.request_value);
  }
  let past=[];
  try{past=JSON.parse(previousJob.diagnostic_json||'[]');}catch{}
  learnOutcome(memory,candidate,prior,past,successful);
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
  if(missing.includes('procurement')&&/inkop|innkjop|indkob|procurement|purchasing/i.test(path))return -4;
  if(norwegianStaffUrl(entry.url))return -3;
  if(/\/(kontakt(?:a-oss|-oss|-os)?|contact(?:-us)?|employees|team|medarbejdere|medarbetare|ansatte)\/?$/i.test(path))return -2;
  if(/ledning|ledelse|staff|management|people/i.test(path))return -1;
  return entry.priority;
 };
 pending.sort((a,b)=>priority(a)-priority(b)||a.priority-b.priority);
 // Concurrent task dispatch can reorder a sorted batch at the read limit.
 if(pending.length&&norwegianStaffUrl(pending[0].url))return 1;
 return 3-count;
}

// A name-only homepage is not contact coverage. Use one already queued,
// explicitly published contact route. Never probe guessed paths here.
export function contactWindow(candidate,reads,pending){
 if(!/^(norway|norge|no)$/i.test(candidate.market)||reads.length!==1)return 0;
 const [home]=reads;
 if(!home.scoutFirstParty||!home.sourceRead||new URL(home.url).pathname!=='/'||!Array.isArray(home.links))return 0;
 const verified={...candidate,buyerDiscovery:null};
 retainScoutBuyers(verified,reads);
 if(!verified.people.length||verified.people.some(p=>p.publicEmail||p.publicPhone))return 0;
 const links=new Set(home.links.map(l=>typeof l==='string'?l:l?.url));
 const index=pending.findIndex(({url})=>links.has(url)&&scoutEmployerPage(url,candidate.domain)&&
  !/[?#]/.test(url)&&/^\/kontakt(?:-oss)?\/?$/i.test(new URL(url).pathname));
 if(index<0)return 0;
 pending.unshift(...pending.splice(index,1));
 return 1;
}

export function directTimeoutOnly(error){
 if(!error||error.status||error.httpStatus)return false;
 const trace=error.researchTrace;
 if(!trace?.length)return error.name==='TimeoutError'&&!error.code?.toString().startsWith('SCOUT_');
 return error.code==='SCOUT_NO_PAGE'&&trace.length===1&&trace[0].provider==='direct'&&
  trace[0].failureKind==='timeout'&&!trace[0].httpStatus;
}
