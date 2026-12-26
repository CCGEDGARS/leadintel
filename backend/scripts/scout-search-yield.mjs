// Offline only: node scripts/scout-search-yield.mjs SNAPSHOT.sqlite WORKSPACE FULL_JOB_ID
// Link retained outcomes to source URLs, not names in unrelated search snippets.
// First observed source is a lead for replay, not proof of causation or correctness.
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {TASK_BODY_SQL} from '../src/buyer-task-retention.js';
import {readBuyerCheckpoint} from '../src/buyer-checkpoint.js';

export function searchYield(db,workspace,job){
 const saved=db.prepare('SELECT result_json FROM buyer_research_jobs WHERE workspace_id=? AND id=?').get(workspace,job);
 if(!saved)throw Error('No matching workspace job');
 const people=readBuyerCheckpoint(saved.result_json)?.people;
 if(!Array.isArray(people))throw Error('No retained people checkpoint');
 const sources=new Map();
 for(const [i,p] of people.entries()){
  for(const [field,value,url] of [['identity',p.publicName||p.name,p.publicNameUrl],
   ['email',p.publicEmail,p.publicEmailUrl||p.publicEmailEvidence?.url],
   ['phone',p.publicPhone,p.publicPhoneUrl||p.publicPhoneEvidence?.url],
   ['linkedin_candidate',p.publicLinkedinUrl||p.linkedin_url,p.publicLinkedinUrl||p.linkedin_url]]){
   if(value&&url)sources.set((i+1)+'.'+field,url);
  }
 }
 const first=new Map(),output=[];
 const tasks=db.prepare(`SELECT t.task_key,t.kind,t.phase,t.status,t.updated_at,${TASK_BODY_SQL} body
  FROM buyer_research_tasks t WHERE t.job_id=? AND t.kind IN ('search','read') ORDER BY t.updated_at,t.task_key`);
 for(const task of tasks.iterate(job)){
  const {body,...receipt}=task,data=body&&JSON.parse(body);
  const rows=task.kind==='search'?data?.rows:data?.sourceRead?[data]:null;
  const urls=new Set(Array.isArray(rows)?rows.map(r=>r?.url):[]);
  const earliest=[],repeated=[];
  if(task.status==='complete')for(const [field,url] of sources){
   if(!urls.has(url))continue;
   if(!first.has(field))first.set(field,task.updated_at);
   // SQLite completion stamps tie at second resolution. Don't guess an order.
   (first.get(field)===task.updated_at?earliest:repeated).push(field);
  }
  output.push({...receipt,available:Array.isArray(rows)&&task.status==='complete',earliest,repeated});
 }
 return {tasks:output,unattributed:[...sources.keys()].filter(k=>!first.has(k))};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [file,workspace,job]=process.argv.slice(2);
 if(!file||!workspace||!job)throw Error('Expected snapshot, workspace and job');
 const db=new DatabaseSync(file,{readOnly:true});
 try{console.log(JSON.stringify(searchYield(db,workspace,job),null,2));}finally{db.close();}
}
