import test from 'node:test';
import assert from 'node:assert/strict';
import {journeyFixture,sessionToken,workspaceId} from './step5-journey-fixture.mjs';
import {encryptSecret,importAesKey} from '../src/oauth.js';
// These tests count the requests one page read makes. The wake-up call to the fallback service has its own test
// (scrapling-wake.test.mjs) and is marked as just made here, so it adds no request to the counts.
import {beforeEach as beforeEachPageRead} from 'node:test';
import {resetScraplingWake as markScraplingAwake} from '../src/scrapling.js';
beforeEachPageRead(()=>markScraplingAwake(Date.now()));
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
// Live, 22 Dec 2026: lg-industriebau.de was saved as "Industriebau & Stahlbau vom Profi" and
// holtkamp-stahlkonstruktionen.de as "Holtkamp Stahlkonstruktionen: Stahlbau, …" (page titles), and every later
// Apollo/LinkedIn name search used them. The legal name the page publishes wins over a title, and a CRM record an
// earlier scan named after that title is renamed; a name someone saved by hand is kept.
test('a scan names the company by the legal name its page publishes, not by a title slogan',async t=>{
 const site='https://www.lg-industriebau.de/';
 const page=()=>new Response('<html><title>Industriebau & Stahlbau vom Profi</title><body><p>Industriebau & Stahlbau vom Profi: Hallen, Stahlbau und Montage.</p><p><b>LG Industrie- bauservice GmbH</b><br>Mendelstr. 4</p></body></html>',{headers:{'content-type':'text/html'}});
 const f=await setup(t,u=>u.hostname==='www.lg-industriebau.de'?page():null);
 const name=()=>f.DB.raw.prepare("SELECT company_name FROM crm_companies WHERE normalized_domain='lg-industriebau.de'").get()?.company_name;
 const first=await (await f.scan(workspaceId,site,'scan-a')).json();
 assert.equal(first.rows[0].name,'LG Industriebauservice GmbH',JSON.stringify(first).slice(0,400));
 assert.equal(name(),'LG Industriebauservice GmbH');
 f.DB.raw.prepare("UPDATE crm_companies SET company_name='Industriebau & Stahlbau vom Profi' WHERE normalized_domain='lg-industriebau.de'").run();
 assert.equal((await (await f.scan(workspaceId,site,'scan-b')).json()).rows[0].name,'LG Industriebauservice GmbH');
 assert.equal(name(),'LG Industriebauservice GmbH','a title name from an earlier scan is replaced');
 f.DB.raw.prepare("UPDATE crm_companies SET company_name='Industriebau & Stahlbau vom Profi',source='manual' WHERE normalized_domain='lg-industriebau.de'").run();
 await f.scan(workspaceId,site,'scan-c');
 assert.equal(name(),'Industriebau & Stahlbau vom Profi','a name saved by hand is never renamed');
});
// Codex review of PR 1384: a partner sharing a trade word, and navigation lines above the name, never become the name.
test('the legal name needs the domain’s own name and stays on one line',async()=>{
 const {legalCompanyName}=await import('../src/website-scan.js');
 assert.equal(legalCompanyName('Müller Stahlbau GmbH\nunser Partner: Schmidt Stahlbau GmbH\nmehr über Schmidt Stahlbau GmbH','mueller-stahlbau.de'),'Müller Stahlbau GmbH');
 assert.equal(legalCompanyName('Home\nKontakt\nHoltkamp Stahlkonstruktionen GmbH','holtkamp-stahlkonstruktionen.de'),'Holtkamp Stahlkonstruktionen GmbH');
 assert.equal(legalCompanyName('Impressum\nEd. Züblin AG\nAlbstadtweg 3','zueblin.de'),'Ed. Züblin AG');
});

// Live scan of 26 Dec 2026: the first page line with the company's name was a menu link, and its markup was shown as the
// company's description; a slogan title became the company's name where no legal name stood on the page.
test('the description is a sentence of the page and never a menu link’s markup',async t=>{
 const site='https://northyard.example/';
 const page=()=>new Response('<html><title>Frontpage | Northyard</title><body><p><a href="/docking/">DOCKING Northyard standard docking information</a></p><p>Northyard is a repair yard with two docks and a workshop.</p></body></html>',{headers:{'content-type':'text/html'}});
 const f=await setup(t,u=>u.hostname==='northyard.example'?page():null);
 const row=(await (await f.scan(workspaceId,site,'scan-link')).json()).rows[0];
 assert.equal(row.name,'Northyard');
 assert.equal(row.description,'Northyard is a repair yard with two docks and a workshop.');
 assert.doesNotMatch(row.quote,/\]\(/);
});
test('a slogan around the brand gives way to the brand, a plain name stays whole',async()=>{
 const {brandFromSlogan}=await import('../src/website-scan.js');
 for(const [title,domain,name] of [
  ['Velmont: Custom Print On Demand & Dropshipping','velmont.example','Velmont'],
  ['Hej! Welcome to VELMONT Global','www.velmont.example','VELMONT'],
  ['Law firm Velmont','velmont.example','Velmont'],
  ['Velmont · Routers and Wireless','velmont.example','Velmont'],
  ['Velmont Steel','velmont.example','Velmont Steel'],
  ['Velmont & Sons A/S','velmont.example','Velmont & Sons A/S'],
  ['North Metal','northmetal.example','North Metal'],
  ['Steel buildings for farms','velmont.example','Steel buildings for farms'],
 ])assert.equal(brandFromSlogan(title,domain),name,title);
});
