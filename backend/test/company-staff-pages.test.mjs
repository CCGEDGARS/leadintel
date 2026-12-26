import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {marketMapPage,recordMarketMap} from '../src/company-market-map.js';
import {peopleCheck,printedManagers,readStaffPages,runStaffPages,savedStaffPages,firecrawlAllowance} from '../src/company-staff-pages.js';

// Page shapes are those of Danish staff pages; the company and its people are invented.
const NOW=Date.parse('2026-12-25T12:00:00Z'),DAY=864e5,D='hal.example',at=path=>'https://'+D+path;
const filler='Vi bygger haller i hele landet og har egne montører og smede. ';
const site={
 [at('/')]:`# Hal A/S\n${filler}\n[Medarbejdere](${at('/medarbejdere')})\n[Kontakt](${at('/kontakt')})\n[Projekter](${at('/projekter')})`,
 [at('/medarbejdere')]:`# Medarbejdere\n\n### Mette Hallager\n\nIndkøbschef\n\n+45 11 22 33 44\n\nmeha@hal.example\n\n### Jens Hallager\n\nDirektør\n\njeha@hal.example\n\n${filler}`,
 [at('/kontakt')]:`# Kontakt\n${filler}\nTlf. 11 22 33 00`
};
const page=url=>({url,markdown:site[url],links:[...site[url].matchAll(/\]\((https[^)]+)\)/g)].map(m=>m[1]),metadata:{sourceURL:url,source:'direct-fallback'}});
const reader=(asked=[],closed={})=>async url=>{asked.push(url);const status=closed[url];if(status)throw Object.assign(new Error('HTTP '+status),{status});const key=url.replace(/\/$/,'')===at('')?at('/'):url.replace(/\/$/,'');if(!site[key])throw Object.assign(new Error('HTTP 404'),{status:404});return {data:page(key)};};
const none=async()=>'';

test('a company is read by its staff and contact pages, and what they name is counted',async()=>{
 const asked=[],row=await readStaffPages({domain:D,company:'Hal A/S',market:'denmark'},{now:NOW,read:reader(asked)});
 assert.equal(row.status,'read');assert.ok(asked.length<=6);
 assert.ok(row.pages.some(p=>p.url===at('/medarbejdere'))&&row.pages.some(p=>p.url===at('/kontakt')));
 assert.ok(!asked.includes(at('/projekter')),'project pages name no buyer');
 assert.deepEqual(row.people.map(p=>[p.name,p.title,p.url]),[['Mette Hallager','Indkøbschef',at('/medarbejdere')],['Jens Hallager','Direktør',at('/medarbejdere')]]);assert.equal(row.purchasing,1);
 assert.equal((await readStaffPages({domain:D},{now:NOW,read:reader([],Object.fromEntries([at('/'),at(''),at('/kontakt'),at('/kontakt/'),at('/contact/'),at('/om-os/'),at('/about-us/')].map(u=>[u,403])))})).status,'refused');
});

test('of a long staff page the thirty kept start with who buys and who leads',async()=>{
 const first=['Anders','Bent','Carl','Dorte','Erik','Frede'],last=['Holmegaard','Lindeskov','Nørreris','Overballe','Ravnskov','Sandholt'];
 const crew=first.flatMap(a=>last.map(b=>`### ${a} ${b}\n\nSmed\n\n${a.toLowerCase()}.${b.toLowerCase()}@hal.example`));
 const long=`# Medarbejdere\n\n${crew.join('\n\n')}\n\n### Karin Hallager\n\nHR-chef\n\nkaha@hal.example\n\n### Jens Hallager\n\nCEO\n\njeha@hal.example\n\n### Mette Hallager\n\nIndkøbschef\n\nmeha@hal.example`;
 const read=async url=>{const result=await reader()(url);if(/medarbejdere/.test(url))result.data={...result.data,markdown:long};return result;};
 const row=await readStaffPages({domain:D,company:'Hal A/S',market:'denmark'},{now:NOW,read});
 assert.equal(row.people.length,30);assert.deepEqual(row.people.slice(0,3).map(p=>p.name),['Mette Hallager','Jens Hallager','Karin Hallager']);
});

test('the hourly run saves the pages, a buyer search takes them for 30 days, and Firecrawl stops at the owner\'s number',async t=>{
 const f=await buyerJobsFixture(t);
 await recordMarketMap(f.env,workspaceId,'l1',{name:'L',markets:['Denmark'],profiles:[{id:'icp-core'}]},{seen:[],reviews:[],results:[
  {domain:D,company:'Hal A/S',score:85,checkedAt:'2026-12-20T10:00:00Z'},{domain:'shut.example',company:'Lukket',score:82,checkedAt:'2026-12-20T10:00:00Z'},{domain:'low.example',company:'Lav',score:62,checkedAt:'2026-12-20T10:00:00Z'}]});
 f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json,updated_at) VALUES('l1',?,?,'x','complete','{}','{}','2027-02-20 10:00:00')").run(workspaceId,f.users.owner.id);
 const free=[],paid=[],closed={'https://shut.example/':403};
 const readPaid=async(id,url)=>{paid.push(url);const result=await reader([],closed)(url);return {...result,researchTrace:[{provider:'firecrawl',sent:true,reportedCredits:1}]};};
 const run=(env,now)=>runStaffPages(env,{now,robots:none,readFree:reader(free,closed),readPaid});
 const first=await run(f.env,NOW);
 assert.deepEqual([first.status,first.due,first.read,first.refused,first.credits],['completed',2,1,1,0]);
 assert.equal(paid.length,0,'no number allowed, no credit');assert.ok(!free.some(u=>u.includes('low.example')));
 const saved=await savedStaffPages(f.env,workspaceId,D,NOW+29*DAY);
 assert.match(saved.get(at('/medarbejdere')).markdown,/Mette Hallager/);assert.equal(saved.get(at('/medarbejdere')).extractedAt,'2026-12-25T12:00:00.000Z');
 assert.equal((await savedStaffPages(f.env,workspaceId,D,NOW+31*DAY)).size,0,'too old');
 // The company list shows who buys and who leads there, with the page, before anyone searches.
 const people=[{name:'Mette Hallager',title:'Indkøbschef',url:at('/medarbejdere'),purchasing:true},{name:'Jens Hallager',title:'Direktør',url:at('/medarbejdere')}];
 assert.deepEqual((await printedManagers(f.env,workspaceId,[D,'shut.example'],NOW+DAY)).get(D),{readAt:'2026-12-25T12:00:00.000Z',people,more:0});
 assert.equal((await printedManagers(f.env,workspaceId,[D],NOW+31*DAY)).size,0);assert.equal((await printedManagers(f.env,'another-workspace',[D],NOW)).size,0);
 f.DB.raw.prepare("UPDATE company_staff_pages SET row_json=json_set(row_json,'$.at',?) WHERE domain=?").run(new Date().toISOString(),D);
 const listed=(await marketMapPage(f.env,workspaceId,'Denmark')).companies,by=Object.fromEntries(listed.map(c=>[c.domain,c.managers]));
 assert.deepEqual(by[D].people,people);assert.equal(by['shut.example'],undefined,'a site that refused us names nobody');
 f.DB.raw.prepare("UPDATE company_staff_pages SET row_json=json_set(row_json,'$.at','2026-12-25T12:00:00.000Z') WHERE domain=?").run(D);
 assert.equal((await savedStaffPages(f.env,'another-workspace',D,NOW)).size,0);
 assert.equal((await run(f.env,NOW+DAY)).due,0);
 // Before the pages grow too old they are read again; now the owner allows two credits.
 const env={...f.env,DB:f.env.DB,SAVED_PAGES_FIRECRAWL:'other:9,'+workspaceId+':3'};assert.equal(firecrawlAllowance(env,workspaceId),3);assert.equal(firecrawlAllowance(f.env,workspaceId),0);
 const again=await run(env,NOW+26*DAY);
 assert.equal(again.read,1);assert.equal(paid.length,2,'stops before a reading could pass the number: '+paid.length);
 const spent=paid.length;await run(env,NOW+52*DAY);assert.equal(paid.length,spent,'what was spent earlier still counts');
 // A silent site keeps the pages of last time, with their own date.
 closed[at('/')]=500;for(const p of ['/kontakt/','/om-os/','/contact/','/about-us/','/kontakt','/medarbejdere'])closed[at(p)]=500;
 const silent=await run(f.env,NOW+78*DAY);assert.equal(silent.unanswered,1,JSON.stringify(silent));
 assert.equal((await savedStaffPages(f.env,workspaceId,D,NOW+79*DAY)).get(at('/medarbejdere')).extractedAt,new Date(NOW+52*DAY).toISOString());
});

test('a workspace without Firecrawl credits still has a script-built staff page opened by our own browser',async t=>{
 const f=await buyerJobsFixture(t),html=body=>'<!doctype html><html><head><title>Hal A/S</title></head><body>'+body+'</body></html>',opened=[],asked=[];
 await recordMarketMap(f.env,workspaceId,'l1',{name:'L',markets:['Denmark'],profiles:[{id:'icp-core'}]},{seen:[],reviews:[],results:[{domain:D,company:'Hal A/S',score:85,checkedAt:'2026-12-20T10:00:00Z'}]});
 f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json,updated_at) VALUES('l1',?,?,'x','complete','{}','{}','2027-02-20 10:00:00')").run(workspaceId,f.users.owner.id);
 const env={...f.env,DB:f.env.DB,BROWSER_READER_PURPOSES:'saved_staff_pages',BROWSER:{quickAction:async(action,{url})=>{opened.push(url);
  return new Response(JSON.stringify({success:true,result:html('<meta name="leadintel-read" content="'+encodeURIComponent(JSON.stringify({url,status:200}))+'"><h1>Medarbejdere</h1><h3>Mette Hallager</h3><p>Indkøbschef</p><p>meha@hal.example</p>')}),{headers:{'X-Browser-Ms-Used':'900'}});}}};
 const original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});
 globalThis.fetch=async target=>{const url=String(target);asked.push(new URL(url).hostname);
  const body={[at('/')]:'<h1>Hal A/S</h1><p>'+filler+'</p><a href="/medarbejdere">Medarbejdere</a>',[at('/medarbejdere')]:'<h1>Medarbejdere</h1><p>'+filler+'</p>'}[url];
  return body?new Response(html(body),{headers:{'content-type':'text/html'}}):new Response('not found',{status:404});};
 assert.equal((await runStaffPages(env,{now:NOW,robots:none})).read,1);
 assert.deepEqual(opened,[at('/medarbejdere')]);assert.deepEqual([...new Set(asked)],[D]);
 assert.deepEqual(JSON.parse(f.DB.raw.prepare('SELECT row_json FROM company_staff_pages').get().row_json).people.map(p=>p.name),['Mette Hallager']);
});

test('two sites read at once cannot both spend the last Firecrawl credits',async t=>{
 const f=await buyerJobsFixture(t),sites=['one.example','two.example','three.example','four.example'];
 await recordMarketMap(f.env,workspaceId,'l1',{name:'L',markets:['Denmark'],profiles:[{id:'icp-core'}]},{seen:[],reviews:[],results:sites.map(domain=>({domain,company:domain,score:85,checkedAt:'2026-12-20T10:00:00Z'}))});
 f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json,updated_at) VALUES('l1',?,?,'x','complete','{}','{}','2026-12-24 10:00:00')").run(workspaceId,f.users.owner.id);
 for(const allowed of [1,2,5]){
  f.DB.raw.prepare('DELETE FROM company_staff_pages').run();
  let flying=0,most=0,credits=0;
  // Every paid reading takes a moment and costs the two credits one reading can cost.
  const readPaid=async(id,url)=>{flying++;most=Math.max(most,flying);await new Promise(done=>setTimeout(done,5));flying--;credits+=2;
   return {data:{url,markdown:'# '+url+'\n'+filler,links:[],metadata:{sourceURL:url,source:'firecrawl'}},researchTrace:[{provider:'firecrawl',sent:true,reportedCredits:1},{provider:'firecrawl',sent:true,reportedCredits:1}]};};
  const run=await runStaffPages({...f.env,DB:f.env.DB,SAVED_PAGES_FIRECRAWL:workspaceId+':'+allowed},{now:NOW,robots:none,readFree:async url=>({data:{url,markdown:'# '+url+'\n'+filler,links:[],metadata:{sourceURL:url,source:'direct-fallback'}}}),readPaid});
  assert.ok(credits<=allowed,`allowed ${allowed}, spent ${credits}`);assert.equal(run.credits||0,credits);
  assert.equal(f.DB.raw.prepare('SELECT COALESCE(SUM(credits),0) n FROM company_staff_pages').get().n,credits,'what was spent is what is saved');
  if(allowed===5)assert.equal(credits,4);
 }
});

test('a buyer search starts from the saved staff page; a refresh and a search without Firecrawl open the site itself',async t=>{
 const {startBuyerJob}=await import('../src/buyer-research-store.js'),{runBuyerResearchJobs}=await import('../src/buyer-research-runner.js');
 const team='https://forge.example/team',text='### Robert Lund\nHead of Procurement\nPhone: +46 70 123 45 67\n[robert.lund@forge.example](mailto:robert.lund@forge.example)\nForge Industries';
 for(const mode of ['saved','refresh','withoutFirecrawl']){
  const refresh=mode==='refresh';
  const f=await buyerJobsFixture(t),now=Date.now();
  await recordMarketMap(f.env,workspaceId,'l1',{name:'L',markets:['Sweden'],profiles:[{id:'icp-core'}]},{seen:[],reviews:[],results:[{domain:'forge.example',company:'Forge Industries',score:85,checkedAt:new Date(now).toISOString()}]});
  f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json) VALUES('l1',?,?,'x','complete','{}','{}')").run(workspaceId,f.users.owner.id);
  const pages={'https://forge.example/':`# Forge Industries\n[Team](${team})\nWe build halls in the whole country with our own people.`,[team]:text};
  await runStaffPages(f.env,{now,robots:none,readFree:async url=>{if(!pages[url])throw Object.assign(new Error('HTTP 404'),{status:404});return {data:{url,markdown:pages[url],links:[team],metadata:{sourceURL:url,source:'direct-fallback'}}};}});
  const reads=[],job=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,...(refresh?{refresh:true}:{})});
  if(mode!=='saved')f.DB.raw.prepare("UPDATE buyer_research_jobs SET input_json=json_set(input_json,?,json('true')) WHERE id=?").run('$.'+mode,job.id);
  await runBuyerResearchJobs(f.env,{maxJobs:1,windowMs:2000,jobId:job.id,services:{search:async()=>Object.assign([],{searchProviders:['grounded'],researchTrace:[]}),read:async url=>{reads.push(url);return {url,markdown:pages[url]||'Forge Industries',metadata:{sourceURL:url,source:'direct-fallback'}};},dossier:async()=>({status:'complete',people:[],facts:[],channels:[],sources:[],passes:[]}),independent:async()=>({status:'not_configured'})}});
  assert.equal(reads.includes(team),mode!=='saved',mode+JSON.stringify(reads));
  const saved=JSON.parse(f.DB.raw.prepare('SELECT result_json FROM buyer_research_jobs WHERE id=?').get(job.id).result_json);
  assert.equal(saved.people.find(p=>p.id==='robert').publicEmail,'robert.lund@forge.example');
 }
});

test('only a full buyer search can be asked to run without Firecrawl',async t=>{
 const {startBuyerJob}=await import('../src/buyer-research-store.js');
 for(const [asked,kept] of [[{peopleFirst:true,fullResearch:true},true],[{},undefined]]){
  const f=await buyerJobsFixture(t),job=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,...asked,withoutFirecrawl:true});
  assert.equal(JSON.parse(f.DB.raw.prepare('SELECT input_json FROM buyer_research_jobs WHERE id=?').get(job.id).input_json).withoutFirecrawl,kept);
 }
});

// Review of 26 Dec 2026: a full search with Firecrawl and one without had the same scope and key, so the second
// click reopened the first run and a comparison could report the other route's result.
test('a full buyer search without Firecrawl is its own run, not the reopened run with Firecrawl',async t=>{
 const {startBuyerJob,buyerInputKey}=await import('../src/buyer-research-store.js');
 for(const order of [[false,true],[true,false]]){
  const f=await buyerJobsFixture(t),full={...f.body,peopleFirst:true,fullResearch:true},start=off=>startBuyerJob(f.env,workspaceId,f.users.owner,{...full,...(off?{withoutFirecrawl:true}:{})});
  const first=await start(order[0]);
  f.DB.raw.prepare("UPDATE buyer_research_jobs SET status='complete' WHERE id=?").run(first.id);
  const same=await start(order[0]),other=await start(order[1]);
  assert.equal(same.id,first.id,'the same route reopens its run');assert.notEqual(other.id,first.id);
  const input=id=>JSON.parse(f.DB.raw.prepare('SELECT input_json FROM buyer_research_jobs WHERE id=?').get(id).input_json);
  assert.equal(Boolean(input(other.id).withoutFirecrawl),order[1]);
  assert.notEqual(await buyerInputKey(input(first.id)),await buyerInputKey(input(other.id)));
 }
});

test('rows saved before a reader fix are shown without lines that are no person and with clean titles',async t=>{
 const f=await buyerJobsFixture(t),url='https://hallager.example/kontakt',at='2026-12-25T12:00:00.000Z';
 f.DB.raw.prepare('INSERT INTO company_staff_pages(workspace_id,domain,next_at,row_json) VALUES(?,?,?,?)').run(workspaceId,'hallager.example',at,JSON.stringify({status:'read',at,pages:'',people:[{name:'Vi Støtter',title:'Samarbejdspartnere',url},{name:'Mette Hallager',title:'– Indkøber',url},{name:'Ole Hallager',title:'Position Direktør',url}]}));
 assert.deepEqual((await printedManagers(f.env,workspaceId,['hallager.example'],Date.parse(at)+DAY)).get('hallager.example'),{readAt:at,people:[{name:'Mette Hallager',title:'Indkøber',url,purchasing:true},{name:'Ole Hallager',title:'Direktør',url}],more:0});
});

test('people read by an earlier reader are read again from the saved pages, without opening the site',async t=>{
 const f=await buyerJobsFixture(t);await recordMarketMap(f.env,workspaceId,'l1',{name:'L',markets:['Denmark'],profiles:[{id:'icp-core'}]},{seen:[],reviews:[],results:[{domain:D,company:'Hal A/S',score:90,checkedAt:new Date(NOW).toISOString()}]});
 let opened=0;const run=now=>runStaffPages(f.env,{now,robots:none,readFree:async url=>{opened++;return reader()(url);}}),row=()=>f.DB.raw.prepare('SELECT * FROM company_staff_pages WHERE domain=?').get(D);
 f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json) VALUES('l1',?,?,'x','complete','{}','{}')").run(workspaceId,f.users.owner.id);
 await run(NOW);const first=JSON.parse(row().row_json),before=opened;assert.equal(first.people.length,2);
 f.DB.raw.prepare('UPDATE company_staff_pages SET row_json=? WHERE domain=?').run(JSON.stringify({...first,v:undefined,people:[{name:'Mario Lund',title:'Sales Director I Nordlys',url:at('/kontakt')}],purchasing:0}),D);
 assert.equal((await run(NOW+DAY)).readAgain,1);
 assert.deepEqual(JSON.parse(row().row_json),first);assert.equal(opened,before);assert.equal((await run(NOW+2*DAY)).readAgain,undefined);
});

test('a company where an improved reader still finds nobody gets its site opened once more',async t=>{
 const f=await buyerJobsFixture(t);await recordMarketMap(f.env,workspaceId,'l1',{name:'L',markets:['Denmark'],profiles:[{id:'icp-core'}]},{seen:[],reviews:[],results:[{domain:D,company:'Hal A/S',score:90,checkedAt:new Date(NOW).toISOString()}]});
 f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json) VALUES('l1',?,?,'x','complete','{}','{}')").run(workspaceId,f.users.owner.id);
 let opened=0;const run=now=>runStaffPages(f.env,{now,robots:none,readFree:async url=>{opened++;return {url,markdown:'Hal A/S bygger stålhaller til erhverv og landbrug i hele landet.',links:[],metadata:{sourceURL:url,statusCode:200}};}}),row=()=>f.DB.raw.prepare('SELECT * FROM company_staff_pages WHERE domain=?').get(D);
 await run(NOW);const first=opened;assert.equal(JSON.parse(row().row_json).people.length,0);assert.ok(first>0);
 await run(NOW+DAY);assert.equal(opened,first);
 f.DB.raw.prepare("UPDATE company_staff_pages SET row_json=json_set(row_json,'$.v',1) WHERE domain=?").run(D);
 assert.equal((await run(NOW+2*DAY)).readAgain,1);const second=opened;assert.ok(second>first);
 await run(NOW+3*DAY);assert.equal(opened,second);
});

test('only a staff or contact page without a name asks for a second reading, three of a company at most',()=>{
 const empty={markdown:'# Kontakt\n'+filler},staff={markdown:site[at('/medarbejdere')]},check=()=>peopleCheck({domain:D,company:'Hal A/S',people:[],buyerDiscovery:{}});
 const enough=check();
 assert.equal(enough(at('/projekter'))(empty),true,'a project page');
 assert.equal(enough('https://other.example/kontakt')(empty),true,'another site');
 const contact=enough(at('/kontakt'));
 assert.equal(contact(empty),false);assert.equal(contact(empty),false,'the second reading finds nobody either');
 assert.equal(contact(staff),true);
 assert.equal(enough(at('/medarbejdere'))(empty),true,'the company has named somebody by now');
 const silent=check();
 assert.deepEqual(['/kontakt','/medarbejdere','/kontakt-os','/ansatte'].map(path=>silent(at(path))(empty)),[false,false,false,true]);
});
