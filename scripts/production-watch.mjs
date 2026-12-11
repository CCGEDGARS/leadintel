#!/usr/bin/env node
// Production watch: reads aggregate scheduler receipts and stuck-send counts from
// production D1 (via `wrangler d1 execute --json`) and says whether anything needs
// a person. Counts and task names only: no workspace, customer or provider data.
import fs from 'node:fs';
import {pathToFileURL} from 'node:url';

export {WATCHED_TASKS,STUCK_SEND_MINUTES,SCHEDULER_SQL,STUCK_SQL,evaluateProductionWatch,renderSummary} from '../backend/src/production-watch.js';
import {evaluateProductionWatch,renderSummary} from '../backend/src/production-watch.js';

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
