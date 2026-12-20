// One owner-set upstream. Keep cookies HttpOnly and out of JavaScript/JSON/logs.
// Production may use its default Worker. Preview/development require two matching,
// explicitly scoped staging origins and must never use known production origins.
export const DEFAULT_UPSTREAM='https://leadintel-api.edgars-7e7.workers.dev';
const PRODUCTION_HOSTS=new Set([new URL(DEFAULT_UPSTREAM).hostname,'leadintel.ccgroup.lv']);
function httpsOrigin(value){
  try{const url=new URL(String(value||''));if(url.protocol==='https:'&&!url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash)return url.origin;}catch{}
  return null;
}
export function upstreamOrigin(value=globalThis.process?.env?.LEADINTEL_API_UPSTREAM){
  return httpsOrigin(value)||DEFAULT_UPSTREAM;
}
function deploymentUpstream(env){
  if(env?.VERCEL_ENV==='production'&&(!env.VERCEL_TARGET_ENV||env.VERCEL_TARGET_ENV==='production')){
    return upstreamOrigin(env.LEADINTEL_API_UPSTREAM);
  }
  const upstream=httpsOrigin(env?.LEADINTEL_API_UPSTREAM);
  const expected=httpsOrigin(env?.LEADINTEL_STAGING_API_ORIGIN);
  if(!upstream||upstream!==expected||PRODUCTION_HOSTS.has(new URL(upstream).hostname.replace(/\.$/,'')))return null;
  return upstream;
}
const REQUEST_HEADERS=['accept','content-type','cookie','origin','x-csrf-token','idempotency-key','x-leadintel-operation-id'];
export async function proxyRequest(request,fetchImpl=fetch,env=globalThis.process?.env){
  const incoming=new URL(request.url);const route=incoming.searchParams.get('route');
  if(!route||! /^[a-zA-Z0-9][a-zA-Z0-9/_.-]*$/.test(route)||route.split('/').includes('..'))return new Response('Invalid API route',{status:400});
  const upstream=deploymentUpstream(env);
  if(!upstream)return Response.json({error:'LeadIntel staging API is not configured'},{status:503,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
  incoming.searchParams.delete('route');const target=new URL('/api/'+route,upstream);target.search=incoming.search;
  const headers=new Headers();for(const name of REQUEST_HEADERS){const value=request.headers.get(name);if(value)headers.set(name,value);}
  headers.set('x-leadintel-first-party','1');
  const response=await fetchImpl(target,{method:request.method,headers,redirect:'manual',...(!['GET','HEAD'].includes(request.method)?{body:await request.arrayBuffer()}:{}),signal:request.signal});
  const out=new Headers({'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
  for(const name of ['content-type','location','retry-after','content-disposition','x-leadintel-operation-id']){const value=response.headers.get(name);if(value)out.set(name,value);}
  // No Domain attribute: the browser installs this cookie on the app host.
  for(const cookie of response.headers.getSetCookie())out.append('Set-Cookie',cookie);
  return new Response(response.body,{status:response.status,headers:out});
}
// Speed burst step 3 (2026-10-26): the Worker streams assistant answers; the proxy forwards every chunk as it arrives (it used to buffer the whole body).
export const config={supportsResponseStreaming:true};
export function createHandler(fetchImpl=fetch,env=globalThis.process?.env){return async function handler(req,res){
  try{
    const headers=new Headers();for(const [name,value] of Object.entries(req.headers))if(value!==undefined)headers.set(name,Array.isArray(value)?value.join(','):value);
    let body;
    if(!['GET','HEAD'].includes(req.method)){
      if(req.body!==undefined)body=Buffer.isBuffer(req.body)?req.body:typeof req.body==='string'?req.body:JSON.stringify(req.body);
      else{const chunks=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));body=Buffer.concat(chunks);}
    }
    const incoming=new URL(req.url,'https://leadintel.ccgroup.lv');
    if(req.query?.route)incoming.searchParams.set('route',String(req.query.route));
    const response=await proxyRequest(new Request(incoming,{method:req.method,headers,...(body!==undefined?{body}:{})}),fetchImpl,env);
    res.statusCode=response.status;for(const [name,value] of response.headers)if(name!=='set-cookie')res.setHeader(name,value);
    const cookies=response.headers.getSetCookie();if(cookies.length)res.setHeader('Set-Cookie',cookies);
    if(!response.body){res.end();return;}
    const reader=response.body.getReader();
    try{while(true){const {value,done}=await reader.read();if(done)break;if(value&&value.length)res.write(Buffer.from(value));}}finally{reader.releaseLock();}
    res.end();
  }catch{if(res.headersSent){res.end();return;}res.statusCode=502;res.setHeader('Cache-Control','no-store');res.end('LeadIntel backend unavailable');}
};}
export default createHandler();
