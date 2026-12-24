import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {runPageReaderChecks} from '../src/page-reader-check.js';

const NOW=Date.UTC(2026,11,24,15);
const SENTENCE='<p>LeadIntel is available by invitation. Sign in.</p>';
function database(){
  const db=new DatabaseSync(':memory:');
  for(const name of ['0102_browser_reader_usage','0103_page_reader_checks'])db.exec(readFileSync(new URL(`../migrations/${name}.sql`,import.meta.url),'utf8'));
  db.exec('CREATE TABLE platform_errors(id TEXT,workspace_id TEXT,source TEXT,category TEXT,error_code TEXT,message TEXT,route TEXT,method TEXT,http_status INTEGER,created_at TEXT)');
  return {raw:db,async batch(list){return Promise.all(list.map(statement=>statement.run()));},
   prepare(sql){let args=[];return {bind(...v){args=v;return this;},async first(){return db.prepare(sql).get(...args);},async run(){return {meta:{changes:Number(db.prepare(sql).run(...args).changes)}};}};}};
}
const browser=(url,html,calls)=>({quickAction:async(action,options)=>{calls.push(options.url);
  const mark='<meta name="leadintel-read" content="'+encodeURIComponent(JSON.stringify({url,status:200}))+'">';
  return new Response(JSON.stringify({success:true,result:'<html>'+mark+html+'</html>'}),{headers:{'X-Browser-Ms-Used':'900'}});}});
const rows=DB=>DB.raw.prepare('SELECT reader,ok,tries,code FROM page_reader_checks ORDER BY reader').all().map(row=>({...row}));
const backup=answer=>async()=>answer();
const page=text=>new Response(JSON.stringify({success:true,data:{markdown:text,metadata:{source:'scrapling-fallback'}}}));
async function run(env,fetcher,now=NOW){const original=globalThis.fetch;globalThis.fetch=fetcher;try{return await runPageReaderChecks(env,{now});}finally{globalThis.fetch=original;}}
const environment=(BROWSER,DB=database())=>({DB,BROWSER,BROWSER_READER_PURPOSES:'company_list',SCRAPLING_SERVICE_URL:'https://scrapling.example/api/scrapling'});

test('each reader is checked once a day, on our own site only',async()=>{
  const calls=[],env=environment(browser('https://leadintel.ccgroup.lv/',SENTENCE,calls)),asked=[];
  const fetcher=async(url,init)=>{asked.push(JSON.parse(init.body).url);return page('LeadIntel is available by invitation. Sign in.');};
  assert.deepEqual(await run(env,fetcher),{status:'completed',browser:'passed',scrapling:'passed'});
  assert.deepEqual(await run(env,fetcher),{status:'completed',browser:'done',scrapling:'done'});
  assert.deepEqual(calls,['https://leadintel.ccgroup.lv/customer/']);assert.deepEqual(asked,['https://leadintel.ccgroup.lv/']);
  assert.deepEqual(rows(env.DB),[{reader:'browser',ok:1,tries:1,code:''},{reader:'scrapling',ok:1,tries:1,code:''}]);
  assert.equal((await run(env,fetcher,NOW+86400000)).browser,'passed','the next day is checked again');
});

test('a browser that did not run the page script does not pass',async()=>{
  const env=environment(browser('https://leadintel.ccgroup.lv/customer/',SENTENCE,[]));
  assert.equal((await run(env,backup(()=>page(SENTENCE)))).browser,'failed');
  assert.equal(rows(env.DB)[0].code,'UNEXPECTED_PAGE');
});

test('three failures in a day are tried and then reported once to the owner',async()=>{
  const env=environment(browser('https://leadintel.ccgroup.lv/',SENTENCE,[])),down=backup(()=>new Response('{}',{status:503}));
  const errors=()=>env.DB.raw.prepare('SELECT category,error_code,route FROM platform_errors').all().map(row=>({...row}));
  await run(env,down);await run(env,down);assert.deepEqual(errors(),[]);
  await run(env,down);assert.deepEqual(errors(),[{category:'page_reader',error_code:'reader_check_failed',route:'scrapling'}]);
  assert.equal((await run(env,down)).scrapling,'done');assert.equal(errors().length,1);
});

test('a reader that is switched off is not checked',async()=>{
  const env={DB:database(),BROWSER:browser('https://leadintel.ccgroup.lv/',SENTENCE,[]),BROWSER_READER_PURPOSES:''};
  assert.deepEqual(await run(env,()=>{throw Error('nothing may be asked');}),{status:'completed',browser:'off',scrapling:'off'});
  assert.deepEqual(rows(env.DB),[]);
});
