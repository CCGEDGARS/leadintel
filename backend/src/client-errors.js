// Browser-side errors (uncaught exceptions, rejected promises, failed app
// requests) reach the owner error log, so a fault a customer hits in the app is
// visible without them reporting it. The browser sends only an error message,
// an optional error code and the app request path; the owner-error sanitisers and bounds all three. Reports never fail loudly: a rejected or
// throttled report answers 204 and writes nothing.
import {sanitizeErrorText,sanitizeRoutePath} from './owner-errors.js';

export const CLIENT_ERROR_MAX_BYTES=4096;
export const CLIENT_ERRORS_PER_HOUR=30;
export const CLIENT_ERROR_REPEAT_MINUTES=10;

const text=(value,limit)=>typeof value==='string'?value.trim().slice(0,limit):'';

export async function handleClientErrorReport(request,env,cors,{requireMember}){
  const headers={...cors,'Cache-Control':'no-store'};
  const json=(body,status)=>new Response(JSON.stringify(body),{status,headers:{...headers,'Content-Type':'application/json'}});
  if(request.method!=='POST')return json({error:'Method not allowed'},405);
  const workspaceId=new URL(request.url).searchParams.get('workspace_id')||'';
  const access=await requireMember(request,env,workspaceId);
  if(access.error)return json({error:access.error},access.status);
  const raw=await request.text().catch(()=>'');
  if(!raw||new TextEncoder().encode(raw).length>CLIENT_ERROR_MAX_BYTES)return new Response(null,{status:204,headers});
  let body;try{body=JSON.parse(raw);}catch{return new Response(null,{status:204,headers});}
  const message=text(body?.message,600);
  if(!message)return new Response(null,{status:204,headers});
  const code=text(body?.code,64).replace(/[^A-Za-z0-9_.:-]/g,'')||'runtime';
  const path=text(body?.path,200);
  const route=path.startsWith('/api/')?path.split('?')[0]:'';
  // One INSERT ... SELECT so the duplicate check, the hourly cap and the write
  // are a single atomic statement: concurrent tabs cannot overrun either.
  const stored=sanitizeErrorText(message),window=`-${CLIENT_ERROR_REPEAT_MINUTES} minutes`;
  try{
    await env.DB.prepare(`INSERT INTO platform_errors(id,workspace_id,source,category,error_code,message,route,method,http_status,created_at)
      SELECT ?,?,'client','browser_error',?,?,?,'',NULL,?
      WHERE (SELECT COUNT(*) FROM platform_errors WHERE workspace_id=? AND source='client' AND datetime(created_at)>=datetime('now','-1 hour'))<?
        AND NOT EXISTS(SELECT 1 FROM platform_errors WHERE workspace_id=? AND source='client' AND error_code=? AND message=? AND datetime(created_at)>=datetime('now',?))`)
      .bind(crypto.randomUUID(),workspaceId,code,stored,sanitizeRoutePath(route),new Date().toISOString(),workspaceId,CLIENT_ERRORS_PER_HOUR,workspaceId,code,stored,window).run();
    await env.DB.prepare("DELETE FROM platform_errors WHERE workspace_id=? AND source='client' AND datetime(created_at)<datetime('now','-30 days')").bind(workspaceId).run();
  }catch{}
  return new Response(null,{status:204,headers});
}
