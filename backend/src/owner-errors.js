// Owner-only cross-workspace error view (platform administrators, PLATFORM_ADMIN_EMAILS).
// Two jobs: (1) record failures that previously vanished (uncaught route/webhook exceptions,
// customer-state sync conflicts) into platform_errors; (2) aggregate every stored failure —
// platform_errors plus the existing run tables and provider audit events — across ALL
// workspaces, grouped by error type with a suggested fix per type.
// Privacy rules (hard): never store or return API keys, provider response bodies or customer
// content. Messages are sanitised and bounded on write AND on read, because legacy error
// columns were written before this module existed.
import {sha256} from './security.js';

const MESSAGE_LIMIT=300;
const RETENTION_DAYS=30,RETENTION_ROWS=5000;
const SOURCES=new Set(['http','webhook','scheduler','sync','client','other']);

// Strip anything that could be a credential or personal mailbox before a message is stored or shown.
export function sanitizeErrorText(value){
  let text=String(value==null?'':value).replace(/\s+/g,' ').trim();
  text=text
    .replace(/\b(?:sk|rk|pk|key|token|secret)[-_][A-Za-z0-9_-]{8,}\b/gi,'[redacted]')
    .replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9+/=_.-]{8,}/gi,'[redacted]')
    .replace(/\b(api[-_]?key|authorization|token|secret|password)\b\s*[:=]\s*\S+/gi,'$1=[redacted]')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,'[email]')
    .replace(/\b[A-Fa-f0-9]{32,}\b/g,'[redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}/g,'[redacted]');
  return text.slice(0,MESSAGE_LIMIT);
}

const bounded=(value,limit)=>String(value==null?'':value).trim().slice(0,limit);

// Routes can carry credentials in the path itself: Calendly callbacks are
// /api/webhooks/calendly/<workspaceId>/<secret>. Keep only the webhook family, and mask any
// other path segment that looks like a token, before a route is stored or shown.
export function sanitizeRoutePath(value){
  const path=bounded(value,160).split('?')[0];
  const segments=path.split('/');
  if(segments[1]==='api'&&segments[2]==='webhooks')return segments.slice(0,4).join('/')+(segments.length>4?'/…':'');
  return segments.map(segment=>/^[A-Za-z0-9_-]{24,}$/.test(segment)?'…':segment).join('/');
}

// A telemetry write must never break or slow the request it describes. Never throws.
export async function recordPlatformError(env,{workspaceId=null,source='other',category,errorCode='',message='',route='',method='',httpStatus=null}={}){
  try{
    if(!env?.DB||!category)return false;
    const write=async workspace=>env.DB.batch([
      env.DB.prepare('INSERT INTO platform_errors(id,workspace_id,source,category,error_code,message,route,method,http_status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
        .bind(crypto.randomUUID(),workspace,SOURCES.has(source)?source:'other',bounded(category,64),bounded(errorCode,64),sanitizeErrorText(message),sanitizeRoutePath(route),bounded(method,10).toUpperCase(),Number.isSafeInteger(httpStatus)?httpStatus:null,new Date().toISOString()),
      env.DB.prepare(`DELETE FROM platform_errors WHERE datetime(created_at)<datetime('now','-${RETENTION_DAYS} days') OR id IN (SELECT id FROM platform_errors ORDER BY created_at DESC,rowid DESC LIMIT -1 OFFSET ${RETENTION_ROWS})`)
    ]);
    const workspace=workspaceId?bounded(workspaceId,160):null;
    // A caller-supplied workspace id may not exist (the FK would reject it); the error still gets logged.
    try{await write(workspace);}catch(cause){if(workspace===null)throw cause;await write(null);}
    return true;
  }catch{return false;}
}

// Suggested first fix steps per error category. Shown to the platform owner only.
export const FIX_HINTS=Object.freeze({
  browser_error:'A customer hit this error in the browser. Note the workspace, time and request path, reproduce that step in the app, add a regression test, deploy the fix.',
  uncaught_exception:'Open Cloudflare Workers Logs for the stack trace at this time, reproduce the route locally, add a regression test, deploy the fix.',
  sync_conflict:'A save used an older workspace revision. Check Workspace status and preserve a recovery copy before resolving competing edits. Check for repeated idle writes.',
  provider_auth:'The customer\u2019s provider key is invalid or revoked. Ask them to re-save the key in Settings \u2192 AI providers / Services, then Test & save.',
  page_reader:'One of LeadIntel\u2019s own page readers cannot open our own sign-in page. Browser reader: check the BROWSER binding and browser_reader_usage. Backup reader: check the Render service leadintel-scrapling. Codes are in page_reader_checks.',
  provider_quota:'Check which account supplies the provider and confirm its quota or spending limit before considering a top-up.',
  provider_error:'Provider check or save failed (timeout, 5xx or rejected request). Retry once; if it repeats, check the provider\u2019s status page and the stored key.',
  delivery_unconfirmed:'A send left in an unknown state. Follow the reconciliation steps in the reliability runbook before any retry, so nothing is sent twice.',
  save_size:'Check the failed transfer and the request size. Preserve local changes before recovery.',
  storage_near_limit:'The workspace is close to its storage allowance; at 100% saves are refused. Open Settings \u2192 Storage for what fills it. Finished Find buyers runs are packed after a day; if it keeps rising, reduce stored research or move the workspace to Storage Plus.',
  slow_save:'Check the save response and phase timings before retrying.',
  buyer_run_failed:'Inspect the saved buyer job and its last error. Keep completed evidence and retry only unfinished checks.',
  buyer_review:'Open the saved buyer evidence and review gaps before any further lookup. A paid search requires separate approval.',
  monitoring_failed:'Inspect the failed monitoring run and source status before retrying.',
  run_failed:'A research run failed. Open the run\u2019s error below, check whether the cause is a provider problem (key, quota) or a site that blocks scraping, and re-run after fixing it.',
  run_incomplete:'A company list stopped before its target (often storage full or budget checkpoint). Check the last_error and the workspace\u2019s storage plan.',
  production_watch:'The hourly production watch found a background task that stopped, keeps failing or never finishes, or an email stuck in sending. The message names the task; check Workers Logs for that task, and for a stuck send follow the delivery reconciliation steps before any retry.',
  scheduler_failed:'A background task crashed. Check Workers Logs around this time; the production watch issue may already name it.',
  outreach_failed:'A queued outreach message failed. Check the mailbox connection for this workspace and the error code before releasing the queue.'
});

const CATEGORY_STEP=Object.freeze({
  buyer_review:'Buyers',run_failed:'Research',run_incomplete:'Companies',buyer_run_failed:'Buyers',provider_auth:'Providers',provider_quota:'Providers',provider_error:'Providers',
  delivery_unconfirmed:'Delivery',outreach_failed:'Delivery',sync_conflict:'Workspace sync',slow_save:'Workspace sync',save_size:'Workspace sync',storage_near_limit:'Workspace storage',uncaught_exception:'Platform',scheduler_failed:'Platform',production_watch:'Platform',monitoring_failed:'Monitoring'
});

const PROVIDER_EVENT_CATEGORY=Object.freeze({
  'ai.provider_check_failed':'provider_error','service.provider_check_failed':'provider_error','service.provider_save_failed':'provider_error',
  'ai.provider_authorization_revoked':'provider_auth','service.provider_authorization_revoked':'provider_auth',
  'provider.credit_exhausted':'provider_quota',
  'gmail.delivery_unconfirmed':'delivery_unconfirmed','microsoft_mail.delivery_unconfirmed':'delivery_unconfirmed',
  'gmail.post_send_sync_failed':'delivery_unconfirmed','microsoft_mail.post_send_sync_failed':'delivery_unconfirmed',
  'outreach_automation.confirmation_persist_failed':'delivery_unconfirmed','outreach_automation.delivery_unconfirmed':'delivery_unconfirmed'
});

// The job may stop for review with no error. Never return free-form diagnostic
// text to the dashboard or the supervisor. Unknown codes stay explicitly unknown.
const REVIEW_NOTES=new Map([
  ['free_discovery_finished','Public checks ended within the free allowance. Review their coverage.'],
  ['credit_limit','Research paused at the approved allowance. Check the remaining work and cost.'],
  ['run_window','The research window ended. Check saved progress before resuming.'],
  ['provider_unavailable','A provider was unavailable. Check the connection and retained results.'],
  ['workspace_records_full','The workspace reached its storage limit. Check storage before resuming.'],
  ['shortlist_staff_gap','Some published staff still need review.'],
  ['task_required_check','A required evidence check is incomplete.']
]);
const SAVE_NOTES=new Map([
  ['save_size:near_wire_limit','The save succeeded. Check transfer size and the largest changed sections before the next large edit.'],
  ['slow_save:save_over_5s','The save succeeded. Compare phase timings to locate the slow step.']
]);

const timestamp=value=>{const ms=Date.parse(typeof value==='string'&&/^\d{4}-\d\d-\d\d[ T]/.test(value)?value.replace(' ','T')+(/Z$|[+-]\d\d:\d\d$/.test(value)?'':'Z'):'');return Number.isFinite(ms)?new Date(ms).toISOString():null;};

async function sample(db,sql,args,project){
  try{const {results=[]}=await db.prepare(sql).bind(...args).all();return {status:'recorded',rows:results.map(project).filter(Boolean)};}
  catch{return {status:'unavailable',rows:[]};}
}

// Cross-workspace aggregation. Every query is bounded by time and row count; an unavailable
// source is reported as unavailable, never as "no errors".
export async function ownerErrorsSnapshot(db,{days=7,workspaceId=null,now=new Date()}={}){
  const window=Math.min(Math.max(Number(days)||7,1),30);
  const since=new Date(now.getTime()-window*86400000).toISOString();
  const LIMIT=500;
  const scope=workspaceId?' AND workspace_id=?':'';
  const scopeArgs=workspaceId?[workspaceId]:[];
  const entry=(category,row)=>({category,workspaceId:row.workspace_id||null,step:CATEGORY_STEP[category]||'Platform',code:bounded(row.code,64),message:sanitizeErrorText(row.message),at:timestamp(row.at)});
  const [platform,research,buyers,lists,queue,monitoring,enrichment,crmEnrichment,copilot,providerEvents,scheduler]=await Promise.all([
    sample(db,`SELECT workspace_id,source,category,error_code AS code,message,route,http_status,created_at AS at FROM platform_errors WHERE datetime(created_at)>=datetime(?)${scope} ORDER BY created_at DESC LIMIT ${LIMIT}`,[since,...scopeArgs],row=>({...entry(bounded(row.category,64),row),source:row.source,route:sanitizeRoutePath(row.route),httpStatus:Number.isSafeInteger(row.http_status)?row.http_status:null})),
    sample(db,`SELECT workspace_id,error_code AS code,error_message AS message,created_at AS at FROM research_runs WHERE status IN ('failed','timed_out') AND datetime(created_at)>=datetime(?)${scope} ORDER BY created_at DESC LIMIT ${LIMIT}`,[since,...scopeArgs],row=>entry('run_failed',row)),
    sample(db,`SELECT workspace_id,status AS code,last_error AS message,json_extract(diagnostic_json,'$[#-1].code') AS reason,updated_at AS at FROM buyer_research_jobs WHERE status IN ('failed','needs_review') AND datetime(updated_at)>=datetime(?)${scope} ORDER BY updated_at DESC LIMIT ${LIMIT}`,[since,...scopeArgs],row=>{
      if(row.code==='failed'||String(row.message||'').trim())return entry('buyer_run_failed',row);
      const known=REVIEW_NOTES.has(row.reason);
      return entry('buyer_review',{...row,code:known?row.reason:'needs_review',message:known?REVIEW_NOTES.get(row.reason):'Review requested. No specific cause was recorded.'});
    }),
    sample(db,`SELECT workspace_id,status AS code,last_error AS message,updated_at AS at FROM company_lists WHERE status='incomplete' AND COALESCE(last_error,'')!='' AND datetime(updated_at)>=datetime(?)${scope} ORDER BY updated_at DESC LIMIT ${LIMIT}`,[since,...scopeArgs],row=>entry('run_incomplete',row)),
    // Intentional stops (status 'skipped' with codes like meeting_booked or followup_limit_reduced)
    // are not failures; count failed rows and the unresolved-delivery codes only.
    sample(db,`SELECT workspace_id,last_error_code AS code,status AS message,updated_at AS at FROM outreach_automation_queue WHERE (status='failed' OR last_error_code IN ('ambiguous_send_state','delivery_unconfirmed','confirmation_persist_failed')) AND datetime(updated_at)>=datetime(?)${scope} ORDER BY updated_at DESC LIMIT ${LIMIT}`,[since,...scopeArgs],row=>entry('outreach_failed',row)),
    sample(db,`SELECT workspace_id,'failed' AS code,error_message AS message,started_at AS at FROM market_monitoring_runs WHERE status='failed' AND datetime(started_at)>=datetime(?)${scope} ORDER BY started_at DESC LIMIT ${LIMIT}`,[since,...scopeArgs],row=>({...entry('monitoring_failed',row),step:'Monitoring'})),
    sample(db,`SELECT workspace_id,error_code AS code,error_message AS message,created_at AS at FROM enrichment_requests WHERE status='failed' AND datetime(created_at)>=datetime(?)${scope} ORDER BY created_at DESC LIMIT ${LIMIT}`,[since,...scopeArgs],row=>({...entry('run_failed',row),step:'Buyers'})),
    sample(db,`SELECT workspace_id,error_code AS code,error_message AS message,created_at AS at FROM crm_enrichment_requests WHERE status='failed' AND datetime(created_at)>=datetime(?)${scope} ORDER BY created_at DESC LIMIT ${LIMIT}`,[since,...scopeArgs],row=>({...entry('run_failed',row),step:'Buyers'})),
    sample(db,`SELECT workspace_id,'blocked' AS code,last_error AS message,updated_at AS at FROM copilot_research_tasks WHERE status='blocked' AND datetime(updated_at)>=datetime(?)${scope} ORDER BY updated_at DESC LIMIT ${LIMIT}`,[since,...scopeArgs],row=>entry('run_failed',row)),
    sample(db,`SELECT workspace_id,event_type,entity_id,created_at AS at FROM audit_events WHERE event_type IN (${Object.keys(PROVIDER_EVENT_CATEGORY).map(()=>'?').join(',')}) AND datetime(created_at)>=datetime(?)${scope} ORDER BY created_at DESC LIMIT ${LIMIT}`,[...Object.keys(PROVIDER_EVENT_CATEGORY),since,...scopeArgs],row=>{const category=PROVIDER_EVENT_CATEGORY[row.event_type];return category?entry(category,{workspace_id:row.workspace_id,code:row.event_type,message:row.entity_id,at:row.at}):null;}),
    workspaceId?Promise.resolve({status:'recorded',rows:[]}):sample(db,`SELECT entity_type,metadata_json,created_at AS at FROM audit_events WHERE workspace_id IS NULL AND event_type='operations.scheduler' AND datetime(created_at)>=datetime(?) AND json_extract(metadata_json,'$.outcome')='failed' ORDER BY created_at DESC LIMIT ${LIMIT}`,[since],row=>entry('scheduler_failed',{workspace_id:null,code:row.entity_type,message:'Scheduled task failed; error text is in Workers Logs',at:row.at}))
  ]);
  const sources={platform,research,buyers,lists,queue,monitoring,enrichment,crmEnrichment,copilot,providerEvents,scheduler};
  const entries=Object.values(sources).flatMap(source=>source.rows).sort((a,b)=>String(b.at||'').localeCompare(String(a.at||'')));
  // Keep the existing errors-only contract for Ask LeadIntel. Successful
  // timing receipts and review items stay visible in a separate grouped list.
  const groups=new Map(),notices=new Map(),errors=[];
  for(const row of entries){
    const saveHint=row.source==='sync'&&row.httpStatus===200&&SAVE_NOTES.get(row.category+':'+row.code);
    const bucket=saveHint||row.category==='buyer_review'?notices:groups;
    if(bucket===groups)errors.push(row);
    const key=`${row.category}|${row.code}|${row.workspaceId||''}`;
    const group=bucket.get(key)||{category:row.category,code:row.code,workspaceId:row.workspaceId,step:row.step,count:0,lastAt:row.at,latestMessage:row.message,fixSteps:saveHint||(Object.hasOwn(FIX_HINTS,row.category)?FIX_HINTS[row.category]:'Review the recorded step and status before taking action.')};
    group.count+=1;if(!group.lastAt||(row.at&&row.at>group.lastAt)){group.lastAt=row.at;group.latestMessage=row.message;}
    bucket.set(key,group);
  }
  const byCategory={},byWorkspace={};
  for(const row of errors){byCategory[row.category]=(byCategory[row.category]||0)+1;const ws=row.workspaceId||'(platform)';byWorkspace[ws]=(byWorkspace[ws]||0)+1;}
  const unavailable=Object.entries(sources).filter(([,source])=>source.status==='unavailable').map(([name])=>name);
  return {
    version:'20261210-owner-errors-v1',
    generatedAt:now.toISOString(),
    window:{since,days:window,maxRowsPerSource:LIMIT,coverage:'Bounded sample per source; counts are within-window minimums, not lifetime totals.'},
    totals:{errors:errors.length,groups:groups.size,byCategory,byWorkspace,notices:entries.length-errors.length},
    notices:[...notices.values()],
    groups:[...groups.values()].sort((a,b)=>String(b.lastAt||'').localeCompare(String(a.lastAt||''))),
    errors:errors.slice(0,LIMIT),
    unavailableSources:unavailable
  };
}

const json=(value,status=200,cors={})=>new Response(JSON.stringify(value),{status,headers:{...cors,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});

// Read-only report token for the daily AI supervisor (owner decision, 10 Dec 2026).
// The secret lives in the Worker secret SUPERVISOR_REPORT_TOKEN and is never stored or
// echoed. A valid token grants ONLY the aggregated summary (no error list), GET only.
// Comparison is over SHA-256 digests so string timing reveals nothing about the secret.
export async function reportTokenValid(env,presented){
  const secret=typeof env?.SUPERVISOR_REPORT_TOKEN==='string'?env.SUPERVISOR_REPORT_TOKEN.trim():'';
  const token=typeof presented==='string'?presented.trim():'';
  if(secret.length<32||!token)return false;
  return (await sha256(token))===(await sha256(secret));
}

// GET /api/access/errors?days=7&workspace=<id>&format=summary — platform administrators only.
// The caller (handleAccessRoute) authenticates the session AND enforces the platform-admin gate
// before delegating here, exactly as it does for /api/access/storage-plans.
export async function ownerErrorsAdmin(request,env,cors,{summaryOnly=false}={}){
  if(request.method!=='GET')return json({error:'Method not allowed'},405,{...cors,Allow:'GET'});
  const url=new URL(request.url);
  const workspace=bounded(url.searchParams.get('workspace'),160)||null;
  try{
    const snapshot=await ownerErrorsSnapshot(env.DB,{days:url.searchParams.get('days'),workspaceId:workspace});
    if(summaryOnly||url.searchParams.get('format')==='summary'){
      const {errors,...summary}=snapshot;
      return json({...summary,groups:summary.groups.slice(0,25),notices:summary.notices.slice(0,25)},200,cors);
    }
    return json(snapshot,200,cors);
  }catch{return json({error:'Error records are unavailable'},503,cors);}
}
