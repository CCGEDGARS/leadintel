// Find buyers keeps every page read and search result of a run in
// buyer_research_tasks. Once a run is finished, its raw bodies are needed only
// for reuse by a later run and for recovery: the people, sources and paid
// contact data live in buyer_research_jobs.result_json (kept). Those bodies
// filled ~46 MB of a 63 MB workspace quota. This job moves each body to an
// archive (not counted in the quota) and leaves a small marker. Every reader of
// a task body reads through TASK_BODY_SQL, so a moved body is still reused.
// 26 Dec 2026: only runs replaced by a newer run of the same company were moved
// after a day; the newest run of each company kept its bodies for 30 days, about
// 1.6 MB a run, and one workspace reached 73 of 100 MB from 115 runs. Every
// finished run is now moved after a day, and the archive keeps a body until its
// run has been idle ARCHIVE_KEEP_DAYS, so nothing is removed sooner than before.
import {compactBuyerCheckpoint} from './buyer-checkpoint.js';
export const PRUNED_TASK_BODY='{"pruned":"superseded_run"}';
// A run that is neither waiting nor running has its page texts and search results moved after this many idle days.
export const BODY_IDLE_DAYS=1;
export const ARCHIVE_DAYS=30;
export const ARCHIVE_KEEP_DAYS=60;
// Cross-job reuse readers select this instead of t.result_json, so a page trimmed
// into the archive is still reused inside its 30-day window (Codex P2, PR 1258).
export const TASK_BODY_SQL=`(CASE WHEN t.result_json='${PRUNED_TASK_BODY}' THEN (SELECT a.result_json FROM buyer_research_task_archive a WHERE a.job_id=t.job_id AND a.task_key=t.task_key) ELSE t.result_json END)`;
// Moved when the run is not active (never queued or running) and has been idle
// a day, whatever its end: done, canceled, or stopped before phase done (paused,
// partial, stopped on a limit). Until 26 Dec 2026 a stopped run waited 7 days and
// the newest finished run of a company 30 days; measured that day in one
// workspace: 29 stopped runs held 9.3 MB and 17 finished runs 10.6 MB of a
// 100 MB allowance. People, sources and paid data live in
// buyer_research_jobs.result_json and are never touched. A run that is opened
// again reads its bodies through TASK_BODY_SQL, and a task it repeats gets its
// body back from the archive (buyer-research-runner executeTaskBody).
const SUPERSEDED=`t.kind IN ('read','search') AND t.status='complete' AND length(t.result_json)>${PRUNED_TASK_BODY.length}
 AND EXISTS(SELECT 1 FROM buyer_research_jobs j WHERE j.id=t.job_id AND j.status NOT IN ('queued','running') AND datetime(j.updated_at)<datetime('now','-${BODY_IDLE_DAYS} days'))`;
export async function pruneSupersededBuyerTasks(env,{limit=300}={}){
  const batch=Math.max(1,Math.min(1000,Number(limit)||300));
  const {results=[]}=await env.DB.prepare(`SELECT t.job_id,t.task_key FROM buyer_research_tasks t WHERE ${SUPERSEDED} LIMIT ${batch}`).all();
  let pruned=0;
  for(const row of results){
    // Archive and trim in one batch: the trim is guarded by the archive row, so a
    // body is never dropped without its copy.
    await env.DB.batch([
      env.DB.prepare(`INSERT OR REPLACE INTO buyer_research_task_archive(job_id,task_key,workspace_id,result_json) SELECT t.job_id,t.task_key,j.workspace_id,t.result_json FROM buyer_research_tasks t JOIN buyer_research_jobs j ON j.id=t.job_id WHERE t.job_id=? AND t.task_key=? AND ${SUPERSEDED}`).bind(row.job_id,row.task_key),
      env.DB.prepare(`UPDATE buyer_research_tasks SET result_json=? WHERE job_id=? AND task_key=? AND EXISTS(SELECT 1 FROM buyer_research_task_archive a WHERE a.job_id=buyer_research_tasks.job_id AND a.task_key=buyer_research_tasks.task_key AND a.result_json=buyer_research_tasks.result_json)`).bind(PRUNED_TASK_BODY,row.job_id,row.task_key)
    ]);
    pruned++;
  }
  // A body leaves the archive 30 days after it was moved, and not before its run
  // has been idle ARCHIVE_KEEP_DAYS: the same moment as before the 26 Dec change,
  // when the newest run kept its bodies 30 days and the archive 30 more.
  await env.DB.prepare(`DELETE FROM buyer_research_task_archive WHERE datetime(archived_at)<datetime('now','-${ARCHIVE_DAYS} days')
   AND NOT EXISTS(SELECT 1 FROM buyer_research_jobs j WHERE j.id=buyer_research_task_archive.job_id AND datetime(j.updated_at)>=datetime('now','-${ARCHIVE_KEEP_DAYS} days'))`).run();
  let packed={packed:0,freed:0};
  try{packed=await packFinishedBuyerResults(env);}catch(cause){console.error('Buyer result packing failed',cause);}
  return {pruned,...packed};
}
// 23 Dec audit: the saved result of every Find buyers run stayed at full size
// for ever (109 runs = 25.9 MB of one 70.6 MB workspace) because the lossless
// packer ran only after the allowance was already full and the owner pressed
// Resume. Finished runs idle for a day are packed here instead. Nothing is
// removed: compactBuyerCheckpoint verifies the packed form restores to the
// exact saved text, every reader goes through readBuyerCheckpoint, and a
// resumed run keeps the packed form (buyer-research-runner saveCheckpoint).
// Random order so one result that cannot shrink never blocks the rest.
export const PACK_IDLE_DAYS=1;
export async function packFinishedBuyerResults(env,{limit=10}={}){
  const batch=Math.max(1,Math.min(50,Number(limit)||10));
  const {results=[]}=await env.DB.prepare(`SELECT id,workspace_id,revision FROM buyer_research_jobs WHERE status IN ('complete','needs_review','canceled','failed')
   AND datetime(updated_at)<datetime('now','-${PACK_IDLE_DAYS} days') AND length(result_json)>=32768 AND json_extract(result_json,'$.format') IS NULL
   ORDER BY random() LIMIT ${batch}`).all();
  let packed=0,freed=0;
  for(const item of results){
    const row=await env.DB.prepare('SELECT result_json FROM buyer_research_jobs WHERE workspace_id=? AND id=? AND revision=?').bind(item.workspace_id,item.id,item.revision).first();
    if(!row)continue;
    let compact;
    try{compact=compactBuyerCheckpoint(row.result_json);}catch{continue;}
    if(compact===row.result_json)continue;
    // Same revision, same status set and the same saved text: a run resumed or
    // rewritten since the read is left alone.
    const saved=await env.DB.prepare(`UPDATE buyer_research_jobs SET result_json=? WHERE workspace_id=? AND id=? AND revision=? AND status IN ('complete','needs_review','canceled','failed') AND result_json=?`).bind(compact,item.workspace_id,item.id,item.revision,row.result_json).run();
    if(saved?.meta?.changes){packed++;freed+=new TextEncoder().encode(row.result_json).length-new TextEncoder().encode(compact).length;}
  }
  return {packed,freed};
}
// Undo for one workspace (owner request or a bug): restores archived bodies.
export async function restoreArchivedBuyerTasks(env,workspaceId){
  const result=await env.DB.prepare(`UPDATE buyer_research_tasks SET result_json=(SELECT a.result_json FROM buyer_research_task_archive a WHERE a.job_id=buyer_research_tasks.job_id AND a.task_key=buyer_research_tasks.task_key) WHERE result_json=? AND EXISTS(SELECT 1 FROM buyer_research_task_archive a WHERE a.job_id=buyer_research_tasks.job_id AND a.task_key=buyer_research_tasks.task_key AND a.workspace_id=?)`).bind(PRUNED_TASK_BODY,workspaceId).run();
  return {restored:Number(result?.meta?.changes||0)};
}
