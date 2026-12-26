// Production watch: decides from aggregate scheduler receipts and stuck-send counts whether anything needs a
// person. Counts and task names only: no workspace, customer or provider data. Used two ways:
// 1. inside the Worker, every hour (runProductionWatch): GitHub's scheduled workflow was measured on 11 Dec 2026
//    to run only 1-2 times a day instead of every 30 minutes, so failures went unseen for most of a day;
// 2. by the GitHub workflow (scripts/production-watch.mjs), kept as the outside check that notices when the
//    Worker's own cron triggers stop, which an in-Worker check cannot see.
import {SCHEDULED_TASKS} from './operational-observability.js';
import {recordPlatformError} from './owner-errors.js';

// Expected cadence (seconds) per scheduled task: exactly the tasks the Worker records receipts for.
export const WATCHED_TASKS=SCHEDULED_TASKS;
export const STUCK_SEND_MINUTES=15;

// One read-only statement each. Receipts are retained 30 days / 512 per task.
export const SCHEDULER_SQL=`SELECT entity_type AS task,
 MAX(created_at) AS last_seen,
 MIN(created_at) AS first_seen,
 MAX(CASE WHEN json_extract(metadata_json,'$.outcome') IN ('completed','partial') THEN created_at END) AS last_ok,
 MAX(CASE WHEN json_extract(metadata_json,'$.outcome')<>'started' THEN created_at END) AS last_finished,
 SUM(CASE WHEN json_extract(metadata_json,'$.outcome')='failed' AND datetime(created_at)>=datetime('now','-1 hour') THEN 1 ELSE 0 END) AS failed_1h,
 SUM(CASE WHEN json_extract(metadata_json,'$.outcome')<>'started' AND datetime(created_at)>=datetime('now','-1 hour') THEN 1 ELSE 0 END) AS finished_1h,
 SUM(CASE WHEN json_extract(metadata_json,'$.outcome')='failed' AND datetime(created_at)>=datetime('now','-3 hours') THEN 1 ELSE 0 END) AS failed_3h,
 SUM(CASE WHEN json_extract(metadata_json,'$.outcome')<>'started' AND datetime(created_at)>=datetime('now','-3 hours') THEN 1 ELSE 0 END) AS finished_3h
FROM audit_events WHERE workspace_id IS NULL AND event_type='operations.scheduler' AND datetime(created_at)>=datetime('now','-26 hours')
GROUP BY entity_type`;
export const STUCK_SQL=`SELECT
 (SELECT COUNT(*) FROM gmail_messages WHERE status='sending' AND datetime(created_at)<datetime('now','-${STUCK_SEND_MINUTES} minutes')) AS gmail_stuck,
 (SELECT COUNT(*) FROM microsoft_mail_messages WHERE status='sending' AND datetime(created_at)<datetime('now','-${STUCK_SEND_MINUTES} minutes')) AS microsoft_stuck,
 (SELECT COUNT(*) FROM outreach_automation_queue WHERE status='sending' AND datetime(updated_at)<datetime('now','-${STUCK_SEND_MINUTES} minutes')) AS queue_stuck`;

const ms=value=>{
  if(typeof value!=='string'||!/^\d{4}-\d\d-\d\d[ T]/.test(value))return null;
  const iso=value.replace(' ','T')+(/Z$|[+-]\d\d:\d\d$/.test(value)?'':'Z');
  const parsed=Date.parse(iso);return Number.isFinite(parsed)?parsed:null;
};
const n=value=>Number.isSafeInteger(Number(value))&&Number(value)>=0?Number(value):0;

// Pure: decides findings from the two query results.
export function evaluateProductionWatch({scheduler=[],stuck={}}={},{now=Date.now(),skip=[]}={}){
  const findings=[],tasks={};
  const byTask=new Map(scheduler.filter(row=>Object.hasOwn(WATCHED_TASKS,row?.task)).map(row=>[row.task,row]));
  if(!scheduler.length)findings.push({code:'scheduler_silent',severity:'critical',message:'No scheduled task has written a receipt in 26 hours. The cron triggers may have stopped.'});
  else{
    const newest=Math.max(...scheduler.map(row=>ms(row.last_seen)??0));
    if(now-newest>10*60000)findings.push({code:'scheduler_silent',severity:'critical',message:`No scheduled task has run for ${Math.round((now-newest)/60000)} minutes. The minute trigger runs every minute.`});
  }
  for(const [task,cadence] of Object.entries(WATCHED_TASKS)){
    if(skip.includes(task))continue;
    const row=byTask.get(task);
    // Every watched task runs on each production cron tick, so a task with no receipt in 26 hours has stopped.
    if(!row){tasks[task]={state:'missing'};if(scheduler.length)findings.push({code:'task_missing',severity:'warning',task,message:`${task} has not run in the last 26 hours while other scheduled tasks did.`});continue;}
    const lastSeen=ms(row.last_seen),lastOk=ms(row.last_ok),lastFinished=ms(row.last_finished);
    const failedWindow=cadence===60?n(row.failed_1h):n(row.failed_3h),finishedWindow=cadence===60?n(row.finished_1h):n(row.finished_3h);
    const staleAfter=(cadence===60?10*60:3*3600)*1000;
    let state='ok';
    if(lastSeen!==null&&now-lastSeen>staleAfter){state='stale';findings.push({code:'task_stale',severity:'warning',task,message:`${task} last ran ${Math.round((now-lastSeen)/60000)} minutes ago (expected every ${cadence===60?'minute':'hour'}).`});}
    // The watch runs in the same hourly tick as the tasks: one started for the first time seconds ago is not hanging.
    else if(lastFinished===null&&ms(row.first_seen)!==null&&now-ms(row.first_seen)<=staleAfter)state='first_run';
    else if(lastFinished===null||now-lastFinished>staleAfter){state='not_finishing';findings.push({code:'task_not_finishing',severity:'critical',task,message:`${task} keeps starting but ${lastFinished===null?'has not finished a run in 26 hours':'last finished '+Math.round((now-lastFinished)/60000)+' minutes ago'}. It may hang or be cut off before it completes.`});}
    else if(finishedWindow>0&&failedWindow===finishedWindow&&(cadence!==60||failedWindow>=3)){state='failing';findings.push({code:'task_failing',severity:'critical',task,message:`${task}: every run in the last ${cadence===60?'hour':'3 hours'} failed (${failedWindow} of ${finishedWindow}).`});}
    else if(cadence===60&&finishedWindow>=6&&failedWindow/finishedWindow>=0.5){state='degraded';findings.push({code:'task_degraded',severity:'warning',task,message:`${task}: ${failedWindow} of ${finishedWindow} runs failed in the last hour.`});}
    tasks[task]={state,lastSeen:lastSeen?new Date(lastSeen).toISOString():null,lastFinished:lastFinished?new Date(lastFinished).toISOString():null,lastOk:lastOk?new Date(lastOk).toISOString():null,failed:failedWindow,finished:finishedWindow};
  }
  const stuckTotal={gmail:n(stuck.gmail_stuck),microsoft:n(stuck.microsoft_stuck),queue:n(stuck.queue_stuck)};
  for(const [channel,count] of Object.entries(stuckTotal))if(count>0)findings.push({code:'send_stuck',severity:'critical',channel,message:`${count} ${channel==='queue'?'automatic queue':channel} send(s) have been "sending" for over ${STUCK_SEND_MINUTES} minutes. Check Delivery before anyone retries: the email may already have gone out.`});
  const status=findings.some(f=>f.severity==='critical')?'critical':findings.length?'warning':'ok';
  return {status,findings,tasks,stuck:stuckTotal};
}

export function renderSummary(result){
  const lines=[`## Production watch: ${result.status.toUpperCase()}`,''];
  if(!result.findings.length)lines.push('All scheduled tasks are running and no send is stuck.');
  for(const f of result.findings)lines.push(`- **${f.severity}** · ${f.message}`);
  lines.push('','| Task | State | Last run | Failed / finished |','|---|---|---|---|');
  for(const [task,t] of Object.entries(result.tasks))lines.push(`| ${task} | ${t.state} | ${t.lastSeen||'none in 26 h'} | ${t.finished!=null?`${t.failed} / ${t.finished}`:'–'} |`);
  return lines.join('\n')+'\n';
}

// One owner error-log entry per finding, at most once every 6 hours per finding, so the owner error view and the
// daily supervisor summary show an ongoing problem without an hourly flood.
export const PRODUCTION_WATCH_REPEAT_HOURS=6;
export async function runProductionWatch(env,{now=Date.now()}={}){
  const {results:scheduler=[]}=await env.DB.prepare(SCHEDULER_SQL).all();
  const stuck=(await env.DB.prepare(STUCK_SQL).first())||{};
  // The watch itself is still running while it evaluates, so its own 'started' receipt is not judged here.
  const result=evaluateProductionWatch({scheduler,stuck},{now,skip:['production_watch']});
  let recorded=0;
  for(const finding of result.findings){
    const subject=finding.task||finding.channel||'';
    const recent=await env.DB.prepare(`SELECT 1 FROM platform_errors WHERE category='production_watch' AND error_code=? AND route=? AND datetime(created_at)>=datetime('now','-${PRODUCTION_WATCH_REPEAT_HOURS} hours') LIMIT 1`).bind(finding.code,subject).first();
    if(recent)continue;
    if(await recordPlatformError(env,{source:'scheduler',category:'production_watch',errorCode:finding.code,message:finding.message,route:subject}))recorded++;
  }
  let storage=0;
  try{storage=await recordStorageWarnings(env);}catch(cause){console.error('Storage watch failed',cause);}
  return {status:'completed',watch:result.status,findings:result.findings.length,recorded,...(storage?{storage}:{})};
}

// 26 Dec 2026: one workspace reached 73 of 100 MB and nobody was told; at 100 MB
// every save is refused. A workspace at STORAGE_WARN_RATIO of its record
// allowance (the plan it has paid for) gets one owner error-log entry a day,
// with the numbers, until it is below the mark again. Reads two meter columns.
export const STORAGE_WARN_RATIO=0.8;
export const STORAGE_WARN_REPEAT_HOURS=24;
export const STORAGE_WATCH_SQL=`SELECT workspace_id,records_bytes AS used,
 (CASE WHEN plan_key='plus' AND paid_until>unixepoch() THEN plus_records_limit ELSE included_records_limit END) AS allowed
 FROM workspace_storage_accounts
 WHERE records_bytes>=${STORAGE_WARN_RATIO}*(CASE WHEN plan_key='plus' AND paid_until>unixepoch() THEN plus_records_limit ELSE included_records_limit END)
 ORDER BY records_bytes DESC LIMIT 50`;
export async function recordStorageWarnings(env){
  const {results=[]}=await env.DB.prepare(STORAGE_WATCH_SQL).all();
  let recorded=0;
  for(const row of results){
    const recent=await env.DB.prepare(`SELECT 1 FROM platform_errors WHERE category='storage_near_limit' AND workspace_id=? AND datetime(created_at)>=datetime('now','-${STORAGE_WARN_REPEAT_HOURS} hours') LIMIT 1`).bind(row.workspace_id).first();
    if(recent)continue;
    const used=Number(row.used),allowed=Number(row.allowed),mb=bytes=>(bytes/1e6).toFixed(1);
    const message=`Workspace storage is at ${Math.floor(used/allowed*100)}% of its allowance: ${mb(used)} of ${mb(allowed)} MB. At 100% every save is refused.`;
    if(await recordPlatformError(env,{workspaceId:row.workspace_id,source:'scheduler',category:'storage_near_limit',errorCode:used>=allowed?'full':'over_80_percent',message,route:'storage'}))recorded++;
  }
  return recorded;
}
