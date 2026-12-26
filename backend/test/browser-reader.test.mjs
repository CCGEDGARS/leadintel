import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {beforeEach} from 'node:test';
import {readPublicBuyerPage,renderedHtmlPage} from '../src/service-integrations.js';
import {readCompanyPage} from '../src/service-integrations.js';
import {fetchWithBrowser,browserReaderConfigured,browserDayLimit,BROWSER_DAY_LIMIT_MS} from '../src/browser-reader.js';
import {resetScraplingWake} from '../src/scrapling.js';
beforeEach(()=>resetScraplingWake(Date.now()));

// LeadIntel's own browser reader. Measured 24 Dec 2026: pages built by script came back empty from both of Scout's
// own readers, only Firecrawl opened them, and Firecrawl's plan ends on 3 Jan 2027. Sites and names here are invented.
function database(){
  const db=new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0102_browser_reader_usage.sql',import.meta.url),'utf8'));
  db.exec('CREATE TABLE workspace_service_integrations(workspace_id TEXT,provider TEXT,encrypted_api_key TEXT,key_hint TEXT,metadata_json TEXT,verified_at TEXT,last_used_at TEXT)');
  const DB={raw:db,prepare(sql){let args=[];return {bind(...v){args=v;return this;},async first(){return db.prepare(sql).get(...args);},async run(){const r=db.prepare(sql).run(...args);return {meta:{changes:Number(r.changes)}};}};}};
  return DB;
}
const usage=DB=>({ms:0,reads:0,...DB.raw.prepare('SELECT ms,reads FROM browser_reader_usage').get()});
const SHELL='<!doctype html><html><head><title>Nordhal Byg</title></head><body><div id="app"></div><script src="/app.js"></script></body></html>';
const RENDERED='<!doctype html><html><head><title>Nordhal Byg A/S</title></head><body><main><h1>Nordhal Byg A/S</h1><p>Vi opfører stålhaller og lagerhaller for industrien i hele Danmark.</p><p>Indkøbschef Mette Østergård, telefon 70 00 00 00.</p><a href="/kontakt">Kontakt</a></main></body></html>';
const browser=(answer,calls=[])=>({quickAction:async(action,options)=>{calls.push({action,options});return answer(options);}});
const marked=(html,url='https://nordhal-byg.example/',status=200)=>html.replace(/<html[^>]*>/,tag=>tag+'<meta name="leadintel-read" content="'+encodeURIComponent(JSON.stringify({url,status}))+'">');
const answer=(result,ms=4200)=>new Response(JSON.stringify({success:true,result}),{headers:{'X-Browser-Ms-Used':String(ms)}});
const rendered=(html=RENDERED,ms=4200)=>options=>answer(marked(html,options.url),ms);
const withFetch=async(handler,run)=>{const original=globalThis.fetch;globalThis.fetch=handler;try{return await run();}finally{globalThis.fetch=original;}};
const shellSite=async()=>new Response(SHELL,{headers:{'content-type':'text/html'}});
const envWith=(BROWSER,extra={})=>({DB:database(),BROWSER,BROWSER_READER_PURPOSES:'company_list',...extra});

test('a page built by script is read by the browser reader, in the same text form as a direct read',async()=>{
  const calls=[],env=envWith(browser(rendered(),calls));
  const page=await withFetch(shellSite,()=>readPublicBuyerPage(env,'w1','https://nordhal-byg.example/',{purpose:'company_list',totalTimeoutMs:15000}));
  assert.equal(page.data.metadata.source,'browser-reader');
  assert.match(page.data.markdown,/Indkøbschef Mette Østergård, telefon 70 00 00 00\./,'the words stand exactly as on the page');
  assert.ok(page.data.links.includes('https://nordhal-byg.example/kontakt'));
  assert.deepEqual(page.researchTrace.filter(t=>t.provider==='browser').map(t=>[t.status,t.browserMs]),[['succeeded',4200]]);
  assert.equal(calls.length,1);assert.equal(calls[0].action,'content');assert.equal(calls[0].options.url,'https://nordhal-byg.example/');
  assert.deepEqual(usage(env.DB),{ms:4200,reads:1},'only the browser time actually used stays on the day');
});

test('a site that refuses the reader is never sent to the browser',async()=>{
  for(const status of [401,403,404,429,451]){
    const calls=[],env=envWith(browser(rendered(),calls));
    await assert.rejects(withFetch(async()=>new Response('no',{status}),()=>readPublicBuyerPage(env,'w1','https://refuses.example/',{purpose:'company_list',totalTimeoutMs:8000})));
    assert.equal(calls.length,0,'HTTP '+status);
    assert.deepEqual(usage(env.DB),{ms:0,reads:0});
  }
});

test('a challenge page that the browser gets is not accepted as the page',async()=>{
  const wall='<html><head><title>Just a moment...</title></head><body><p>Verify you are human by completing the action below. Cloudflare Ray ID: 8abc.</p></body></html>';
  const env=envWith(browser(rendered(wall)));
  await assert.rejects(withFetch(shellSite,()=>readPublicBuyerPage(env,'w1','https://walled.example/',{purpose:'company_list',totalTimeoutMs:8000})),
   error=>error.researchTrace.some(t=>t.provider==='browser'&&t.status==='failed'&&t.failureKind==='blocked_content'));
});

test('it is off without the binding, and for any kind of research not named in the setting',async()=>{
  const DB=database();
  assert.equal(browserReaderConfigured({DB,BROWSER_READER_PURPOSES:'company_list'},'company_list'),false,'no binding');
  assert.equal(browserReaderConfigured({DB,BROWSER:browser(rendered())},'company_list'),false,'no setting');
  assert.equal(browserReaderConfigured({DB,BROWSER:browser(rendered()),BROWSER_READER_PURPOSES:'company_list'},'buyer_research'),false);
  assert.equal(browserReaderConfigured({DB,BROWSER:browser(rendered()),BROWSER_READER_PURPOSES:'company_list, buyer_research'},'buyer_research'),true);
  const calls=[],env=envWith(browser(rendered(),calls));
  await assert.rejects(withFetch(shellSite,()=>readPublicBuyerPage(env,'w1','https://nordhal-byg.example/',{purpose:'buyer_research',totalTimeoutMs:8000})));
  assert.equal(calls.length,0);
});

test('the day\'s allowance cannot be raised, and a month of full days stays inside the included ten hours',()=>{
  assert.equal(BROWSER_DAY_LIMIT_MS,9*60*1000);
  assert.equal(browserDayLimit({BROWSER_READER_DAY_MS:'99999999'}),BROWSER_DAY_LIMIT_MS);
  assert.equal(browserDayLimit({BROWSER_READER_DAY_MS:'60000'}),60000);
  assert.equal(browserDayLimit({BROWSER_READER_DAY_MS:'0'}),0);
  assert.equal(browserDayLimit({}),BROWSER_DAY_LIMIT_MS);
  assert.ok(BROWSER_DAY_LIMIT_MS<10*60*1000,'inside Workers Free: 10 minutes a day');
  assert.ok(31*BROWSER_DAY_LIMIT_MS<10*60*60*1000,'inside Workers Paid: 10 hours a month');
});

test('when the day\'s browser time is used the reader is skipped and no browser is opened',async()=>{
  const calls=[],env=envWith(browser(rendered(),calls)),now=Date.UTC(2027,0,5,10);
  env.DB.raw.prepare('INSERT INTO browser_reader_usage(day,ms,reads) VALUES(?,?,?)').run('2027-01-05',BROWSER_DAY_LIMIT_MS-5000,80);
  await assert.rejects(fetchWithBrowser(env,'https://nordhal-byg.example/',{timeoutMs:10000,now}),error=>error.failureKind==='allowance');
  assert.equal(calls.length,0);
  assert.deepEqual(usage(env.DB),{ms:BROWSER_DAY_LIMIT_MS-5000,reads:80});
  // A new UTC day starts a new allowance.
  const next=await fetchWithBrowser(env,'https://nordhal-byg.example/',{timeoutMs:10000,now:now+24*3600*1000});
  assert.equal(next.browserMs,4200);
});

test('parallel reads cannot overrun the day together',async()=>{
  let open=0;const env=envWith(browser(async()=>{open++;await new Promise(r=>setTimeout(r,5));return new Response(JSON.stringify({success:true,result:marked(RENDERED)}));}),{BROWSER_READER_DAY_MS:'60000'});
  const now=Date.UTC(2027,0,6,9);
  // No time is reported by these answers, so each keeps what the wall clock says; the reservations decide who may start.
  const results=await Promise.allSettled(Array.from({length:12},()=>fetchWithBrowser(env,'https://nordhal-byg.example/',{timeoutMs:20000,now})));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,3,'three reservations of 20 s fit into 60 s');
  assert.equal(open,3);
  assert.ok(results.filter(r=>r.status==='rejected').every(r=>r.reason.failureKind==='allowance'));
  assert.ok(usage(env.DB).ms<=60000);
});

test('a refusal by the browser service is not recorded as the website\'s answer',async()=>{
  const env=envWith(browser(()=>new Response('{"success":false}',{status:429})));
  await assert.rejects(withFetch(shellSite,()=>readPublicBuyerPage(env,'w1','https://nordhal-byg.example/',{purpose:'company_list',totalTimeoutMs:8000})),error=>{
    const row=error.researchTrace.find(t=>t.provider==='browser');
    return row.status==='failed'&&row.httpStatus===undefined;
  });
});

test('a read the caller cuts off keeps its whole reservation',async()=>{
  const env=envWith(browser(()=>new Promise(()=>{}))),now=Date.UTC(2027,0,7,9);
  const stop=new AbortController();setTimeout(()=>stop.abort(new Error('caller gave up')),30);
  await assert.rejects(fetchWithBrowser(env,'https://slow.example/',{timeoutMs:8000,now,signal:stop.signal}));
  assert.deepEqual(usage(env.DB),{ms:8000,reads:1});
});

test('a rendered sign-in page counts as a refusal',()=>{
  assert.throws(()=>renderedHtmlPage('<html><head><title>Log in</title></head><body><form><input type="password"></form></body></html>','https://portal.example/'),error=>error.status===403&&error.publisher===true);
});

test('a page that a script sent to another site carries the address it ended on',async()=>{
  const env=envWith(browser(()=>answer(marked(RENDERED,'https://other-company.example/om-os'))));
  const page=await withFetch(shellSite,()=>readPublicBuyerPage(env,'w1','https://nordhal-byg.example/',{purpose:'company_list',totalTimeoutMs:15000}));
  assert.equal(page.data.metadata.sourceURL,'https://other-company.example/om-os');
  assert.equal(page.data.metadata.url,'https://other-company.example/om-os');
});

test('a refusal that only the browser met is recorded as the site\'s refusal, not as a page',async()=>{
  const env=envWith(browser(()=>answer(marked(RENDERED,'https://nordhal-byg.example/',403))));
  await assert.rejects(withFetch(shellSite,()=>readPublicBuyerPage(env,'w1','https://nordhal-byg.example/',{purpose:'company_list',totalTimeoutMs:8000})),
   error=>error.researchTrace.some(t=>t.provider==='browser'&&t.status==='failed'&&t.httpStatus===403));
});

test('a page whose address cannot be confirmed is not used',async()=>{
  const env=envWith(browser(()=>answer(RENDERED)));
  await assert.rejects(fetchWithBrowser(env,'https://nordhal-byg.example/',{timeoutMs:8000}),error=>error.code==='BROWSER_READER_UNCONFIRMED');
});

test('a failed browser read says which error it was, without the page address',async()=>{
  for(const [body,status,reason] of [
    ['{"success":false,"errors":[{"code":6003,"message":"net::ERR_CERT_COMMON_NAME_INVALID at https://broken.example/secret"}]}',422,'Browser service answered 422 ERR_CERT_COMMON_NAME_INVALID'],
    ['{"success":false,"errors":[{"code":2001,"message":"Rate limit exceeded for https://broken.example/secret"}]}',429,'Browser service answered 429 error 2001'],
    ['not json',500,'Browser service answered 500']]){
    const env=envWith(browser(()=>new Response(body,{status})));
    await assert.rejects(withFetch(shellSite,()=>readPublicBuyerPage(env,'w1','https://broken.example/secret',{purpose:'company_list',totalTimeoutMs:8000})),error=>{
      const step=error.researchTrace.find(entry=>entry.provider==='browser');
      assert.equal(step.reason,reason);assert.equal(step.httpStatus,undefined,'the status of the service is never taken for the website');return true;});
  }
});

test('the browser\'s own error page is never taken for the website',async()=>{
  const page='<html><body><p>Your connection is not private. Attackers might be trying to steal your information from this site.</p></body></html>';
  const env=envWith(browser(()=>answer(marked(page,'chrome-error://chromewebdata/',0))));
  await assert.rejects(fetchWithBrowser(env,'https://broken.example/'),{code:'BROWSER_READER_UNCONFIRMED'});
});

test('a staff page that our direct reader opens without its people is opened by the browser before any paid reader',async()=>{
  const page='<html><head><title>Team</title></head><body><h1>Medarbejdere</h1><p>Her finder du alle vores medarbejdere på kontoret.</p></body></html>';
  const calls=[],asked=[],env=envWith(browser(rendered(),calls),{BROWSER_READER_PURPOSES:'buyer_research'});
  const result=await withFetch(async url=>{asked.push(new URL(String(url)).hostname);return new Response(page,{headers:{'content-type':'text/html'}});},
   ()=>readCompanyPage(env,'w1','https://nordhal-byg.example/medarbejdere',{enough:read=>/Østergård/.test(read.markdown)}));
  assert.equal(result.data.metadata.source,'browser-reader');assert.equal(calls.length,1);
  assert.ok(!asked.includes('api.firecrawl.dev'));
});

test('Step 2 management scan: a contact page built by script is opened once more by our own browser, never by a paid reader',async()=>{
  const calls=[],asked=[],env=envWith(browser(rendered(),calls),{BROWSER_READER_PURPOSES:'website_contacts',FIRECRAWL_API_KEY:'fc-test'});
  const read=(options={})=>withFetch(async url=>{asked.push(new URL(String(url)).hostname);return shellSite();},
   ()=>readCompanyPage(env,'w1','https://nordhal-byg.example/kontakt',{free:true,purpose:'website_contacts',enough:page=>/Østergård/.test(page.markdown),...options}));
  const result=await read();
  assert.match(result.data.markdown,/Mette Østergård/);assert.equal(calls.length,1);
  assert.deepEqual([...new Set(asked)],['nordhal-byg.example']);
  await read({purpose:'other'}).catch(()=>{});assert.equal(calls.length,1,'only where the setting allows it');
});

test('Step 2 management scan: a readable page is not opened twice, and a site that refuses us is not asked by the browser',async()=>{
  const calls=[],env=envWith(browser(rendered(),calls),{BROWSER_READER_PURPOSES:'website_contacts'}),options={free:true,purpose:'website_contacts'};
  const page='<html><head><title>Kontakt</title></head><body><h1>Kontakt</h1><p>Ring til Mette Østergård på kontoret i dag.</p></body></html>';
  const result=await withFetch(async()=>new Response(page,{headers:{'content-type':'text/html'}}),()=>readCompanyPage(env,'w1','https://nordhal-byg.example/kontakt',options));
  assert.match(result.data.markdown,/Mette Østergård/);
  await assert.rejects(withFetch(async()=>new Response('no',{status:403}),()=>readCompanyPage(env,'w1','https://nordhal-byg.example/kontakt',options)));
  assert.equal(calls.length,0);
});

test('Scout\'s own-site buyer search: a readable staff page without its people is opened by our browser, no paid reader, and never kept from another site',async()=>{
  const page='<html><head><title>Team</title></head><body><h1>Medarbejdere</h1><p>Her finder du alle vores medarbejdere på kontoret.</p></body></html>';
  const read=async answerWith=>{
    const calls=[],asked=[],env=envWith(browser(answerWith,calls),{BROWSER_READER_PURPOSES:'buyer_research'});
    const result=await withFetch(async url=>{asked.push(new URL(String(url)).hostname);return new Response(page,{headers:{'content-type':'text/html'}});},
     ()=>readCompanyPage(env,'w1','https://nordhal-byg.example/medarbejdere',{respectPublisherRefusal:true,directPublisher:next=>new URL(next).hostname==='nordhal-byg.example',enough:body=>/Østergård/.test(body.markdown)}));
    assert.deepEqual([...new Set(asked)],['nordhal-byg.example']);assert.equal(calls.length,1);
    return result.data;
  };
  assert.equal((await read(rendered())).metadata.source,'browser-reader');
  assert.match((await read(()=>answer(marked(RENDERED,'https://another.example/')))).markdown,/alle vores medarbejdere/,'the first reading stands');
});

test('every kind of research that opens company pages may use our own browser, Step 2 included',()=>{
  const setting=readFileSync(new URL('../wrangler.toml',import.meta.url),'utf8').match(/BROWSER_READER_PURPOSES = "([^"]+)"/)[1].split(',');
  for(const purpose of ['company_list','buyer_research','saved_staff_pages','website_scan','website_contacts'])assert.ok(setting.includes(purpose),purpose);
});
