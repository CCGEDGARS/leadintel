const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
// Audit 7 Dec 2026, finding 11: the backend host is one owner-set value on the same-origin proxy.
test('the API proxy uses LEADINTEL_API_UPSTREAM when it is a bare https origin, otherwise the default Worker',async()=>{
  const {upstreamOrigin,DEFAULT_UPSTREAM,proxyRequest}=await import(pathToFileURL(path.join(__dirname,'..','api','backend.mjs')).href);
  assert.equal(upstreamOrigin('https://api.leadintel.example'),'https://api.leadintel.example');
  assert.equal(upstreamOrigin('https://staging-api.leadintel.example/'),'https://staging-api.leadintel.example');
  for(const bad of ['','http://api.leadintel.example','https://api.leadintel.example/api','https://user:pw@api.leadintel.example','not a url','https://api.leadintel.example/?x=1'])assert.equal(upstreamOrigin(bad),DEFAULT_UPSTREAM,bad);
  const seen=[];await proxyRequest(new Request('https://app.example/api/backend?route=health'),async url=>{seen.push(String(url));return new Response('{}');},{VERCEL_ENV:'production'});
  assert.equal(seen[0],DEFAULT_UPSTREAM+'/api/health');
});

test('nonproduction proxy refuses missing, wrong and production upstreams without forwarding the request',async()=>{
  const {DEFAULT_UPSTREAM,proxyRequest}=await import('../api/backend.mjs');
  const stage='https://leadintel-scout-staging.edgars-7e7.workers.dev';
  for(const [target,upstream] of [['preview',undefined],['preview','bogus'],['preview',DEFAULT_UPSTREAM],['preview','https://leadintel.ccgroup.lv'],['preview','https://other.example'],['development',DEFAULT_UPSTREAM],[undefined,DEFAULT_UPSTREAM]]){
    const env={VERCEL_ENV:target,LEADINTEL_API_UPSTREAM:upstream,LEADINTEL_STAGING_API_ORIGIN:stage};
    const request=new Request('https://preview.example/api/backend?route=companies',{method:'PUT',body:'{}',headers:{cookie:'session=fixture'}});
    const response=await proxyRequest(request,()=>{assert.fail('unconfigured preview forwarded a write');},env);
    assert.equal(response.status,503);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.equal(request.bodyUsed,false);
  }
  for(const prod of [DEFAULT_UPSTREAM,'https://leadintel.ccgroup.lv']){
    const env={VERCEL_ENV:'preview',LEADINTEL_API_UPSTREAM:prod,LEADINTEL_STAGING_API_ORIGIN:prod};
    const response=await proxyRequest(new Request('https://preview.example/api/backend?route=health'),()=>{assert.fail('production alias accepted');},env);
    assert.equal(response.status,503);
  }
});

test('preview forwards only to the same explicitly configured staging origin',async()=>{
  const {proxyRequest}=await import('../api/backend.mjs');
  const stage='https://leadintel-scout-staging.edgars-7e7.workers.dev';
  const env={VERCEL_ENV:'preview',LEADINTEL_API_UPSTREAM:stage,LEADINTEL_STAGING_API_ORIGIN:stage};
  const response=await proxyRequest(new Request('https://preview.example/api/backend?route=health'),async url=>{
    assert.equal(url.origin,stage);
    return new Response('staging');
  },env);
  assert.equal(await response.text(),'staging');
});
