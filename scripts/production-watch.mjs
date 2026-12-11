#!/usr/bin/env node
// Production watch: reads aggregate scheduler receipts and stuck-send counts from
// production D1 (via `wrangler d1 execute --json`) and says whether anything needs
// a person. Counts and task names only: no workspace, customer or provider data.
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';

// Expected cadence (seconds) per scheduled task; mirrors SCHEDULED_TASKS in
// backend/src/operational-observability.js (a test keeps the two in step).
export const WATCHED_TASKS=Object.freeze({
  storage_reconciliation:60,copilot_tasks:60,company_lists:60,copilot_research:60,buyer_research:60,website_contacts:60,writing_references:60,workspace_skills:60,company_materials:60,language_packs:60,
  market_monitoring:3600,monitoring_replies:3600,monitoring_delivery:3600,source_health:3600,saved_flows:3600,approved_workflows:3600,
  conversation_poll:3600,conversation_enrollment:3600,conversation_plans:3600,outreach_replies:3600,outreach_delivery:3600,
  test_followups:60,buyer_task_retention:3600
});
export const STUCK_SEND_MINUTES=15;

// One read-only statement each. Receipts are retained 30 days / 512 per task.
export const SCHEDULER_SQL=`SELECT entity_type AS task,
 MAX(created_at) AS last_seen,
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
export function evaluateProductionWatch({scheduler=[],stuck={}}={},{now=Date.now()}={}){
  const findings=[],tasks={};
  const byTask=new Map(scheduler.filter(row=>Object.hasOwn(WATCHED_TASKS,row?.task)).map(row=>[row.task,row]));
  if(!scheduler.length)findings.push({code:'scheduler_silent',severity:'critical',message:'No scheduled task has written a receipt in 26 hours. The cron triggers may have stopped.'});
  else{
    const newest=Math.max(...scheduler.map(row=>ms(row.last_seen)??0));
    if(now-newest>10*60000)findings.push({code:'scheduler_silent',severity:'critical',message:`No scheduled task has run for ${Math.round((now-newest)/60000)} minutes. The minute trigger runs every minute.`});
  }
  for(const [task,cadence] of Object.entries(WATCHED_TASKS)){
    const row=byTask.get(task);
    // Every watched task runs on each production cron tick, so a task with no receipt in 26 hours has stopped.
    if(!row){tasks[task]={state:'missing'};if(scheduler.length)findings.push({code:'task_missing',severity:'warning',task,message:`${task} has not run in the last 26 hours while other scheduled tasks did.`});continue;}
    const lastSeen=ms(row.last_seen),lastOk=ms(row.last_ok),lastFinished=ms(row.last_finished);
    const failedWindow=cadence===60?n(row.failed_1h):n(row.failed_3h),finishedWindow=cadence===60?n(row.finished_1h):n(row.finished_3h);
    const staleAfter=(cadence===60?10*60:3*3600)*1000;
    let state='ok';
    if(lastSeen!==null&&now-lastSeen>staleAfter){state='stale';findings.push({code:'task_stale',severity:'warning',task,message:`${task} last ran ${Math.round((now-lastSeen)/60000)} minutes ago (expected every ${cadence===60?'minute':'hour'}).`});}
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

// wrangler d1 execute --json prints [{results:[...],success:true,...}]
export function wranglerRows(text){
  const parsed=JSON.parse(text);const first=Array.isArray(parsed)?parsed[0]:parsed;
  if(!first||first.success===false||!Array.isArray(first.results))throw Error('Unreadable D1 answer');
  return first.results;
}

if(import.meta.url===pathToFileURL(process.argv[1]||'').href){
  const [schedulerFile,stuckFile,summaryFile]=process.argv.slice(2);
  const result=evaluateProductionWatch({scheduler:wranglerRows(fs.readFileSync(schedulerFile,'utf8')),stuck:wranglerRows(fs.readFileSync(stuckFile,'utf8'))[0]||{}});
  const summary=renderSummary(result);
  process.stdout.write(summary);
  if(summaryFile)fs.writeFileSync(summaryFile,summary);
  if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
  process.exitCode=result.status==='ok'?0:1;
}
