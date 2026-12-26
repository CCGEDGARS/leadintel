// Reserve before calling the provider, even for timeouts. Never bill on rereads.
export async function reserveWriting(env,ctx,request){
 const {runId,workspaceId,monitorId,workflow,creator}=ctx,r=workflow.radar;
 // Reserve the entire estimate even on failure. UTF-8 bytes plus wrapper allowance
 // and the full response limit, all at the owner's highest rate per million.
 const units=new TextEncoder().encode(request.system+request.prompt).length+256+520;
 const micros=r.dailyEuro==null?0:Math.ceil(units*r.euroRate);
 const budget=r.dailyEuro==null?null:Math.round(r.dailyEuro*1e6);
 if(budget!==null&&(!(budget>0)||!(micros>0)))return false;
 const predicate=`EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id=? AND user_id=? AND role='owner')
  AND (SELECT COUNT(*) FROM (
   SELECT COALESCE(SUM(json_extract(snapshot_json,'$.writingCalls')),0) calls,
          COALESCE(SUM(json_extract(snapshot_json,'$.writingMicros')),0) reserved
   FROM market_monitoring_runs WHERE workspace_id=? AND monitor_id=? AND started_at>=date('now')
  ) WHERE calls<? AND (? IS NULL OR reserved+?<=?))=1`;
 const args=[workspaceId,creator,workspaceId,monitorId,r.aiLimit,budget,micros,budget];
 if(ctx.reserveRetry)return ctx.reserveRetry(predicate,args,micros);
 const sql=`UPDATE market_monitoring_runs SET snapshot_json=json_set(snapshot_json,
  '$.writingCalls',COALESCE(json_extract(snapshot_json,'$.writingCalls'),0)+1,
  '$.writingMicros',COALESCE(json_extract(snapshot_json,'$.writingMicros'),0)+?)
  WHERE id=? AND workspace_id=? AND monitor_id=? AND started_at>=date('now')
  AND ${predicate}`;
 const result=await env.DB.prepare(sql).bind(micros,runId,workspaceId,monitorId,...args).run();
 // D1 counts the storage trigger's own write too (2 for one updated run), so "exactly 1" refused every reservation live.
 return Number(result?.meta?.changes||0)>0;
}
