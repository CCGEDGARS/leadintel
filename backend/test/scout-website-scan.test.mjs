import test from 'node:test';
import assert from 'node:assert/strict';
import {journeyFixture,sessionToken,workspaceId} from './step5-journey-fixture.mjs';
import {encryptSecret,importAesKey} from '../src/oauth.js';
const home='https://northmetal.example/';
const html=body=>new Response('<html><title>North Metal | Home</title><body>'+body+'</body></html>',{headers:{'content-type':'text/html'}});
const content='North Metal makes steel components for Nordic equipment manufacturers.';
async function setup(t,read){
 const calls=[];
 const f=await journeyFixture({durableWebsite:true,externalFetch:async(input,init)=>{
  const u=new URL(String(input));calls.push(u.href);
  return await read(u,init)||new Response('',{status:404});
 }});
 t.after(()=>f.close());
 Object.assign(f.env,{SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_AUDIENCE:'all_workspaces',SCOUT_WEBSITE_SCAN:'on'});
 const scan=(id=workspaceId,url=home,scanId='scan-1')=>fetch(f.origin+'/api/websites/contacts?workspace_id='+id,{method:'POST',
  headers:{Cookie:'leadintel_session='+sessionToken,Origin:f.origin,'Content-Type':'application/json'},
  body:JSON.stringify({action:'scan-website',url,scanId})});
 return {...f,scan,calls};
}
test('Scout scans for owner and sales stay separate, reuse only the same request and fill official-page gaps under free-only',async t=>{
 const f=await setup(t,u=>u.href===home?html('<p>'+content+'</p><a href="/about">About</a><a href="/production">Factory</a><a href="/production#floor">Production</a><a href="https://other.example/contact">Partner</a><a href="/login/team">Staff</a>'):
  u.hostname==='northmetal.example'?html(content):null);
 for(const id of [workspaceId,'storage-w2']){
  f.DB.raw.prepare("INSERT INTO workspace_research_settings(workspace_id,full_research_policy) VALUES(?,'free_only')").run(id);
  const response=await f.scan(id);assert.equal(response.status,200);
  const result=await response.json();
  assert.equal(result.fitAllowed,false);
  assert.equal(result.rows[0].identityStatus,'verified');
  assert.equal(result.rows[0].brief.receipts.filter(r=>r.provider==='scout'&&r.status==='succeeded').length,1);
  assert.deepEqual(result.rows[0].brief.sources.map(s=>s.url),[home,home+'about',home+'production']);
  assert.deepEqual(await (await f.scan(id)).json(),result);
 }
 assert.equal((await f.scan('unknown')).status,401);
 const rows=f.DB.raw.prepare('SELECT workspace_id,id FROM crm_companies WHERE normalized_domain=?').all('northmetal.example');
 assert.equal(new Set(rows.map(r=>r.id)).size,2);
 assert.equal(f.calls.filter(u=>u===home).length,2);
 assert.equal(f.calls.filter(u=>u===home+'production').length,2);
 assert.ok(!f.calls.some(u=>/other.example|login|api.firecrawl|api.openai|apollo.io/.test(u)));
});
test('Scout rejects restricted or redirected evidence before CRM or enrichment',async t=>{
 const f=await setup(t,u=>u.pathname==='/jump'?new Response(null,{status:302,headers:{location:'https://other.example/'}}):html('<p>'+content+' Sign in to view the staff directory.</p>'));
 for(const path of ['','jump','login','?token=redacted'])assert.ok(!(await f.scan(workspaceId,home+path)).ok);
 assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM crm_companies WHERE normalized_domain='northmetal.example'").get().n,0);
 assert.ok(!f.calls.some(u=>/login|token|api.firecrawl|api.openai/.test(u)));
});
test('Scout recovers an empty public homepage through the workspace Firecrawl connection once',async t=>{
 const f=await setup(t,(u,init)=>{
  if(u.href===home)return html('Empty');
  if(u.hostname==='api.firecrawl.dev'&&u.pathname.endsWith('/scrape')){
   assert.equal(new Headers(init.headers).get('authorization'),'Bearer offline-site');
   return Response.json({success:true,creditsUsed:1,data:{markdown:content,links:[home+'production'],metadata:{url:home,statusCode:200,title:'North Metal | Home'}}});
  }
 });
 f.env.OAUTH_TOKEN_ENCRYPTION_KEY=Buffer.alloc(32,23).toString('base64');
 const key=await importAesKey(f.env.OAUTH_TOKEN_ENCRYPTION_KEY);
 f.DB.raw.prepare("INSERT INTO workspace_service_integrations(workspace_id,provider,key_hint,encrypted_api_key) VALUES(?,'firecrawl','test',?)").run(workspaceId,await encryptSecret('offline-site',key));
 const response=await f.scan();const result=await response.json();
 assert.equal(response.status,200,JSON.stringify(result));
 assert.match(result.notice,/Scout · Firecrawl/);
 assert.ok(f.calls.includes(home+'production'));
 assert.equal(result.scout.reader,'firecrawl');
 assert.equal(result.scout.fallback.reportedCredits,1);
 assert.equal(f.calls.filter(u=>u.endsWith('/scrape')).length,1);
});
test('the independent website switch restores the existing scan without Scout evidence',async t=>{
 const f=await setup(t,()=>html(content));
 f.env.SCOUT_WEBSITE_SCAN='off';
 const result=await (await f.scan()).json();
 assert.equal(result.rows[0].identityStatus,'verified');
 assert.equal(result.scout,undefined);
 assert.ok(!result.rows[0].brief.receipts.some(r=>r.provider==='scout'));
});
test('revoking membership during a Scout read prevents CRM and result publication',async t=>{
 const f=await setup(t,()=>{
  f.DB.raw.prepare("DELETE FROM workspace_members WHERE workspace_id=?").run(workspaceId);
  return html(content);
 });
 const response=await f.scan();
 assert.equal(response.status,403);
 assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM crm_companies WHERE normalized_domain='northmetal.example'").get().n,0);
 assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM website_scan_requests').get().n,0);
});

test('v2 reads a local contact link and uses configured Scrapling before metered extraction',async t=>{
 const f=await setup(t,u=>u.href===home?html('Empty'):u.hostname==='reader.example'?
  Response.json({success:true,data:{markdown:content,links:[home+'kontakta-northmetal/'],metadata:{title:'North Metal',source:'scrapling-fallback',sourceURL:home,statusCode:200}}}):
  u.pathname==='/kontakta-northmetal/'?html(content):null);
 Object.assign(f.env,{SCOUT_DISCOVERY_V2:'on',SCRAPLING_SERVICE_URL:'https://reader.example/read'});
 const r=await f.scan(),data=await r.json();
 assert.equal(r.status,200,JSON.stringify(data));
 assert.equal(data.scout.reader,'scrapling');
 assert.deepEqual(data.rows[0].brief.sources.map(s=>s.url),[home,home+'kontakta-northmetal/']);
 assert.ok(!f.calls.some(u=>u.includes('api.firecrawl')));
 assert.deepEqual(await (await f.scan()).json(),data);
 assert.equal(f.calls.filter(u=>u.includes('reader.example')).length,1);
});
