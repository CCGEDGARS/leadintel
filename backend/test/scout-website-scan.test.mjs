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
 for(const path of ['login','?token=redacted'])assert.ok(!(await f.scan(workspaceId,home+path)).ok);
 assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM crm_companies WHERE normalized_domain='northmetal.example'").get().n,0);
 // The restricted front page itself, or one that leads to another restricted site: the company of the entered address
 // stands (any website gets a result), and nothing of either page is used.
 for(const path of ['','jump']){
  const front=await (await f.scan(workspaceId,home+path,'scan-'+path)).json();
  assert.equal(front.rows[0].siteReading,'refused');assert.equal(front.rows[0].website,home);
  assert.doesNotMatch(JSON.stringify(front),/Sign in|steel components|other\.example/);
 }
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

// Live, 26 Dec 2026: a workshop whose title reads "trade words · name", with an address made of the name's first letters,
// ended as "No companies found". On 700 saved front pages the old rule named two of three.
test('the company of a front page is read from the title, its legal name or the words that spell the address',async()=>{
 const {homepageName}=await import('../src/website-scan.js');
 const name=(url,title,text)=>homepageName({url,title,text,links:[]});
 for(const [url,title,text,expected] of [
  ['https://qv-staal.example/','Smedearbejde & smed i Prøveby · QV Stålindustri','QV Stålindustri laver trapper.\nQ.V. Stålindustri ApS\nCVR: 00000000','QV Stålindustri'],
  ['https://zq-i.example/','Maskinfabrik i Prøveby – CNC | ZQ Industries','ZQ Industries bygger maskiner.','ZQ Industries'],
  ['https://hvelmann.example/','Hjem','Vi bygger haller.\nHvelmann Byg A/S\nPrøvevej 1','Hvelmann Byg A/S'],
  ['https://staalogtag.example/','Smedefirma | kontakt os her','Søren Q Stål & Montage ApS\nPrøvevej 1, 0000 Prøveby, Tlf. 00 00 00 00','Søren Q Stål & Montage ApS'],
  ['https://xn--grnvang-r1a.example/','Forside','Grønvang ApS bygger tage.','Grønvang ApS'],
  ['https://velmont-wind.example/','Velmont is your reliable partner in steel constructions','Velmont is your reliable partner in steel constructions','Velmont'],
  // A firm that a news line of an authority mentions is not the owner of the site.
  ['https://tilsynet.example/','Myndighed | Myndighed','Bøde til Hvelmann Byg A/S efter ulykke. Læs nyheden.',''],
 ])assert.equal(name(url,title,text),expected,url);
});
test('a readable front page always gives its company, a page inside the site leads to it, and a moved address is followed',async t=>{
 const words='<p>Vi laver trapper og altaner til huse i hele landet.</p>',doc=(title,body)=>new Response('<html><title>'+title+'</title><body>'+body+'</body></html>',{headers:{'content-type':'text/html'}});
 const f=await setup(t,u=>u.hostname==='nameless-yard.example'?doc('Trapper og altaner',words):
  u.hostname==='qvelmo.example'?u.pathname==='/kontakt/'?doc('Kontakt os',words):u.pathname==='/'?doc('Qvelmo | Forside','<p>Qvelmo bygger haller til landbrug og industri.</p>'):null:
  u.hostname==='dralund.example'?new Response(null,{status:301,headers:{location:'https://dralund.test-site.example/'}}):
  u.hostname==='dralund.test-site.example'?doc('Test site',words):
  u.hostname==='tromvik.example'?new Response(null,{status:301,headers:{location:'https://www.tromvik.com/da/'}}):
  u.hostname==='www.tromvik.com'?doc('Tromvik | Forside','<p>Tromvik bygger haller til landbrug og industri.</p>'):null);
 const one=async(url,id)=>{const r=await f.scan(workspaceId,url,id);return {status:r.status,...await r.json()};};
 const nameless=await one('https://nameless-yard.example/','n1');
 assert.deepEqual([nameless.status,nameless.fastResearch,nameless.rows?.[0].name,nameless.rows?.[0].identityStatus],[200,true,'nameless-yard.example','verified'],JSON.stringify(nameless));
 const inner=await one('https://qvelmo.example/kontakt/','n2');
 assert.deepEqual([inner.rows?.[0].name,inner.rows?.[0].website,inner.url],['Qvelmo','https://qvelmo.example/','https://qvelmo.example/kontakt/'],JSON.stringify(inner));
 const moved=await one('https://dralund.example/','n3');
 assert.equal(moved.status,422);assert.match(JSON.stringify(moved),/sends visitors to dralund\.test-site\.example/);
 const main=await one('https://tromvik.example/','n5');
 assert.deepEqual([main.status,main.rows?.[0].name,main.rows?.[0].website],[200,'Tromvik','https://www.tromvik.com/da/'],JSON.stringify(main));
 // A record someone saved for this address under another spelling no longer stops the scan.
 f.DB.raw.prepare("UPDATE crm_companies SET company_name='Qv. Hallen',source='manual' WHERE normalized_domain='qvelmo.example'").run();
 const saved=await one('https://qvelmo.example/','n4');
 assert.deepEqual([saved.status,saved.rows?.[0].name],[200,'Qv. Hallen'],JSON.stringify(saved));
});

// Any website the user picks gets a result (Edgars, 26 Dec 2026).
async function withSearch(t,front,results,extra){
 const queries=[];
 const f=await setup(t,async(u,init)=>{
  if(u.hostname==='northmetal.example')return front(u);
  if(u.hostname==='api.perplexity.ai'){queries.push(JSON.parse(init.body).query);return Response.json({results});}
  return extra?.(u,init);
 });
 f.env.OAUTH_TOKEN_ENCRYPTION_KEY=Buffer.alloc(32,23).toString('base64');
 const key=await importAesKey(f.env.OAUTH_TOKEN_ENCRYPTION_KEY);
 for(const provider of ['firecrawl','perplexity'])f.DB.raw.prepare("INSERT INTO workspace_service_integrations(workspace_id,provider,key_hint,encrypted_api_key) VALUES(?,?,'test',?)").run(workspaceId,provider,await encryptSecret('offline-site',key));
 return {...f,queries};
}
const known=[
 {url:'https://www.northmetal.example/',title:'North Metal | Home',snippet:'North Metal is a maker of steel frames for bicycles, sold in twelve countries.'},
 {url:'https://trade.example/north-metal',title:'North Metal',snippet:'North Metal (www.northmetal.example) employs 240 people and sells frames to bicycle brands.'},
 {url:'https://namesake.example/',title:'North Metal Records',snippet:'North Metal is a record label for heavy music with its own festival in July.'},
 {url:'https://other.example/x',title:'Shop',snippet:'The bignorthmetal.example shop sells posters and shirts to fans all over the world.'}];
for(const status of [403,429])test('a website that refuses automatic reading ('+status+') gets its result from public sources, and no other reader is sent to it',async t=>{
 const f=await withSearch(t,()=>new Response('no',{status}),known);
 const response=await f.scan(),result=await response.json();
 assert.equal(response.status,200,JSON.stringify(result));
 const [row]=result.rows;
 assert.equal(row.name,'North Metal');assert.equal(row.identityStatus,'verified');assert.equal(row.website,home);assert.ok(row.crmId);
 assert.equal(row.siteReading,'refused');assert.match(row.description,/maker of steel frames/);
 assert.deepEqual(row.publicEvidence.map(e=>e.url),['https://www.northmetal.example/','https://trade.example/north-metal'],'a namesake and a longer address are not this company');
 assert.match(result.notice,/does not allow automatic reading/);
 assert.equal(f.queries.length,1);
 assert.ok(!f.calls.some(u=>u.endsWith('/scrape')),'a refusal is not worked around');
});
test('a refused website nobody writes about is still a company to find buyers at, and says why there is no score',async t=>{
 const f=await withSearch(t,()=>new Response('no',{status:403}),known.slice(2));
 const response=await f.scan(),result=await response.json();assert.equal(response.status,200,JSON.stringify(result));
 assert.equal(result.rows[0].identityStatus,'verified');assert.ok(result.rows[0].crmId);assert.deepEqual(result.rows[0].publicEvidence,[]);
 assert.match(result.notice,/no other public source describes/);assert.match(result.notice,/Find buyers can still search/);
 assert.equal(f.queries.length,1,'one paid search at most');
});
test('an address with no website that nobody writes about gets a clear message and no company record',async t=>{
 const f=await withSearch(t,()=>new Response('gone',{status:500}),known.slice(2));
 const response=await f.scan();assert.equal(response.ok,false);
 assert.match((await response.json()).error,/no public source describes it\. Check the address/);
 assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM crm_companies WHERE normalized_domain='northmetal.example'").get().n,0);
});
test('a public search that failed is not reported as a company nobody writes about',async t=>{
 const f=await setup(t,u=>u.hostname==='northmetal.example'?new Response('no',{status:403}):null);
 const result=await (await f.scan()).json();
 assert.match(result.notice,/public search did not answer/);
});
test('a second look that says more than the first is kept, however short',async t=>{
 const rendered='North Metal designs and builds steel frames for bicycles in its own factory and sells them to brands in twelve countries.';
 const f=await withSearch(t,()=>html('North Metal. Choose your country: Denmark, Sweden, Norway, Finland.'),[],u=>u.hostname==='api.firecrawl.dev'&&u.pathname.endsWith('/scrape')?Response.json({success:true,creditsUsed:1,data:{markdown:rendered,links:[],metadata:{url:home,statusCode:200,title:'North Metal | Home'}}}):null);
 const result=await (await f.scan()).json();
 assert.match(result.rows[0].officialText,/builds steel frames for bicycles/);
});
test('a shop title and a menu in a search result become neither the company name nor its description',async t=>{
 const f=await withSearch(t,()=>new Response('no',{status:403}),[{url:'https://www.northmetal.example/',title:'Official NorthMetal® Shop US',snippet:'NorthMetal - About Us - Shop - Frames - Wheels - Bags - Help ## Privacy preferences: The control is yours. NorthMetal is a maker of bicycle frames with its own factory in the north.'}]);
 // An earlier scan had saved the shop title as the company's name.
 await f.scan();f.DB.raw.prepare("UPDATE crm_companies SET company_name='Official NorthMetal® Shop US' WHERE normalized_domain='northmetal.example'").run();
 const [row]=(await (await f.scan(workspaceId,home,'scan-2')).json()).rows;
 assert.equal(row.name,'NorthMetal');assert.equal(row.description,'NorthMetal is a maker of bicycle frames with its own factory in the north.');
});
test('a front page with next to no text is completed from public sources for its score',async t=>{
 const f=await withSearch(t,()=>html('North Metal. Choose your country: Denmark, Sweden, Norway, Finland.'),known);
 const result=await (await f.scan()).json();
 assert.equal(result.rows[0].siteReading||'','');
 assert.equal(result.rows[0].publicEvidence.length,2);
});
test('a rescue read of the website scan stops where the site refuses',async t=>{
 const f=await withSearch(t,()=>new Response('no',{status:403}),known);
 const response=await fetch(f.origin+'/api/integrations/services/firecrawl/scrape',{method:'POST',headers:{Cookie:'leadintel_session='+sessionToken,Origin:f.origin,'Content-Type':'application/json'},
  body:JSON.stringify({workspace_id:workspaceId,url:home,publicFirst:true,websiteScan:true})});
 assert.equal(response.ok,false);
 assert.ok(!f.calls.some(u=>u.endsWith('/scrape')&&u.includes('firecrawl.dev')));
});
