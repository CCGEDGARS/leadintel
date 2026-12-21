// One approved comparison, isolated from list history, task queues and CRM.
// The unique research_runs key is permanent even when a client disconnects.
import {createScoutDiscovery,scoutScope} from './scout-discovery.js';
import {allowFullResearch} from './research-strategy.js';

const query='stålentreprenör egen verkstad stålkonstruktioner montage industribyggnader referenser Sverige';
const cutoff=Date.parse('2026-12-24T00:00:00Z');
const deny=(message,status=403)=>{throw Object.assign(Error(message),{status});};

export async function indexCheck(env,workspaceId,user,arm,execute,guard){
 if(workspaceId!=='edgars-latvia'||user.role!=='owner'||!['openai','firecrawl'].includes(arm))
  deny('Workspace owner access required.');
 const key='scout-index-20261221-'+arm;
 const db=env.DB;
 const read=async()=>{
  const row=await db.prepare('SELECT response_json,status FROM research_runs WHERE workspace_id=? AND idempotency_key=?')
   .bind(workspaceId,key).first();
  return {query,arm,status:row?.status||'unused',report:row?JSON.parse(row.response_json):null};
 };
 if(!execute)return read();
 if(Date.now()>=cutoff||!scoutScope(env,workspaceId)||env.SCOUT_DISCOVERY_INDEX!=='openai')
  deny('Comparison window closed or Scout unavailable.');
 await allowFullResearch(env,workspaceId);
 await guard();
 const id=crypto.randomUUID();
 const write=await db.prepare(`INSERT INTO research_runs(id,workspace_id,idempotency_key,status,test,candidate_budget,request_json,requested_by,deadline_at)
  VALUES (?,?,?,'running',1,10,?,?,datetime('now','+2 minutes'))
  ON CONFLICT(workspace_id,idempotency_key) DO NOTHING`)
  .bind(id,workspaceId,key,JSON.stringify({query,arm}),user.id).run();
 if(write.meta.changes!==1)return read();
 const scout=arm==='openai';
 const state={results:[],reasoningSpend:{used:0,limit:scout?1400000:0},
  scoutAudit:{version:1,index:'openai',receipts:[],skips:[],webCalls:0,webRequests:0,firecrawl:0,
   recoveryConsidered:scout}};
 const report={release:env.BACKEND_RELEASE_SHA,receipts:state.scoutAudit.receipts,rows:[]};
 const save=async(status)=>{
  const result=await db.prepare(`UPDATE research_runs SET response_json=?,status=?,updated_at=CURRENT_TIMESTAMP,
   completed_at=CASE WHEN ?='running' THEN NULL ELSE CURRENT_TIMESTAMP END
   WHERE workspace_id=? AND id=? AND status='running'`)
   .bind(JSON.stringify(report),status,status,workspaceId,id).run();
  if(result.meta.changes!==1)deny('Comparison was interrupted.',409);
 };
 const checkpoint=async()=>{
  if(report.receipts.length!==1||report.receipts[0].provider!==arm)deny('Unexpected comparison route.');
  await save('running');
 };
 try{
  const discovery=createScoutDiscovery({env,workspaceId,state,guard,checkpoint,indexCheckOnly:true});
  report.rows=await discovery.search(query,{primary:scout,remaining:10,receipt:{id:1},observe(){}});
  const r=report.receipts[0];
  if(!r||r.billing!=='recorded'||!['succeeded','empty'].includes(r.status))throw Error();
  await save('completed');
 }catch(e){
  report.failure=state.scoutAudit.lastLocalRefusal?'unsent':e.code==='research_spend'?'budget':'incomplete';
  await save('failed');
 }
 return read();
}
