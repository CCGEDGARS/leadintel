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
  const seen=[];await proxyRequest(new Request('https://app.example/api/backend?route=health'),async url=>{seen.push(String(url));return new Response('{}');});
  assert.equal(seen[0],DEFAULT_UPSTREAM+'/api/health');
});
