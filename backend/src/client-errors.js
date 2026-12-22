// Browser-side errors (uncaught exceptions, rejected promises, failed app
// requests) reach the owner error log, so a fault a customer hits in the app is
// visible without them reporting it. The browser sends only an error message,
// an optional error code and the app request path; recordPlatformError
// sanitises and bounds all three. Reports never fail loudly: a rejected or
// throttled report answers 204 and writes nothing.
import {recordPlatformError,sanitizeErrorText} from './owner-errors.js';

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
  try{
    const recent=await env.DB.prepare("SELECT COUNT(*) AS n, SUM(CASE WHEN error_code=? AND datetime(created_at)>=datetime('now',?) THEN 1 ELSE 0 END) AS same FROM platform_errors WHERE workspace_id=? AND source='client' AND datetime(created_at)>=datetime('now','-1 hour')")
      .bind(code,`-${CLIENT_ERROR_REPEAT_MINUTES} minutes`,workspaceId).first();
    if(Number(recent?.n)>=CLIENT_ERRORS_PER_HOUR)return new Response(null,{status:204,headers});
    if(Number(recent?.same)>0){
      // Same code within the repeat window: keep one row unless the message differs.
      const twin=await env.DB.prepare("SELECT 1 AS hit FROM platform_errors WHERE workspace_id=? AND source='client' AND error_code=? AND datetime(created_at)>=datetime('now',?) AND message=? LIMIT 1")
        .bind(workspaceId,code,`-${CLIENT_ERROR_REPEAT_MINUTES} minutes`,sanitizeErrorText(message)).first();
      if(twin)return new Response(null,{status:204,headers});
    }
  }catch{return new Response(null,{status:204,headers});}
  await recordPlatformError(env,{workspaceId,source:'client',category:'browser_error',errorCode:code,message,route,method:''});
  return new Response(null,{status:204,headers});
}
