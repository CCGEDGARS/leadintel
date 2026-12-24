import test from 'node:test';
import assert from 'node:assert/strict';
import {storageDb} from './workspace-storage-fixture.mjs';
import {importAesKey,encryptSecret} from '../src/oauth.js';
import {createScoutDiscovery,scoutWebCost,scoutScope,unresolvedScoutCharge} from '../src/scout-discovery.js';
import {scoutPublisher} from '../src/scout-primary.js';

const workspaceId='storage-w1',model='gpt-6.1-sol';
const allowed={SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId};
const query='tillverkare produktionsutrustning Sverige';
const direct='https://maker.example/produktion',social='https://www.linkedin.com/company/example';
const count=items=>items.map(x=>x.provider);
async function fixture(t,{keys=['openai','firecrawl'],index='auto',mainResearcher,cap=5000000,writeError=false,api={},v2=false}={}){
 const env={DB:storageDb(),...allowed,SCOUT_DISCOVERY_INDEX:index,OAUTH_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,14).toString('base64')};
 const state={results:[],reasoningSpend:{used:0,limit:cap}},calls=[],events=[],writes=[],before=globalThis.fetch;
 t.after(()=>{globalThis.fetch=before;env.DB.raw.close();});
 const k=await importAesKey(env.OAUTH_TOKEN_ENCRYPTION_KEY);
 for(const provider of keys){
  const encrypted=await encryptSecret('fixture-only-'+provider,k);
  if(provider==='openai')env.DB.raw.prepare("INSERT INTO workspace_ai_integrations(workspace_id,provider,model,active,key_hint,encrypted_api_key) VALUES(?,'openai',?,1,'offline',?)").run(workspaceId,model,encrypted);
  else env.DB.raw.prepare("INSERT INTO workspace_service_integrations(workspace_id,provider,key_hint,encrypted_api_key) VALUES(?,?,'offline',?)").run(workspaceId,provider,encrypted);
 }
 globalThis.fetch=async (input,init)=>{
  const u=new URL(input),body=JSON.parse(init.body);
  const provider={'api.openai.com':'openai','api.firecrawl.dev':'firecrawl','api.perplexity.ai':'perplexity'}[u.hostname];
  calls.push({provider,body});
  assert.equal(new Headers(init.headers).get('authorization'),'Bearer fixture-only-'+provider);
  assert.equal(writes.at(-1).scoutAudit.receipts.at(-1).billing,'reserved');
  const flag=api[provider];
  if(flag==='timeout')throw new DOMException('Simulated network timeout','TimeoutError');
  if(typeof flag==='number')return Response.json({error:{code:flag===402?'insufficient_quota':'rejected'},creditsUsed:0},{status:flag});
  const urls=Array.isArray(flag)?flag:[direct],results=urls.map(url=>({url,title:'Business',description:'Discovery only',date:''}));
  if(provider==='firecrawl'){
   assert.equal(u.pathname,'/v2/search');assert.equal(body.scrapeOptions,undefined);
   return Response.json({success:true,data:{web:results},...(flag==='no-credits'?{}:{creditsUsed:2})});
  }
  if(provider==='perplexity'){
   assert.equal(u.pathname,'/search');return Response.json({results});
  }
  assert.equal(u.pathname,'/v1/responses');assert.equal(body.max_tool_calls,1);
  assert.equal(body.tools[0].type,'web_search');assert.equal(body.store,false);
  const output=Array.from({length:flag==='extra-tool'?2:1},(_,i)=>({id:'search-'+calls.length+'-'+i,type:'web_search_call',
   status:flag==='tool-timeout'?'failed':'completed',action:{type:'search',sources:results}}));
  return Response.json({id:'response-'+calls.length,status:flag==='tool-timeout'?'incomplete':'completed',model,output,
   usage:flag==='no-usage'?undefined:{input_tokens:100,output_tokens:30,...(flag==='cache-unknown'?{}:{input_tokens_details:{cache_write_tokens:0}})},output_text:JSON.stringify({results})});
 };
 const checkpoint=async()=>{
  if(writeError&&state.scoutAudit.receipts.some(x=>x.billing==='recorded'))throw Error('Simulated ledger write failure');
  writes.push(structuredClone(state));
 };
 if(v2)env.SCOUT_DISCOVERY_V2='on';
 const route=createScoutDiscovery({env,workspaceId,state,guard:async()=>{},checkpoint,mainResearcher});
 const search=(primary=true,remaining=2,q=query)=>route.search(q,{primary,remaining,receipt:{id:state.scoutAudit?.receipts.length+1||1},signal:AbortSignal.timeout(6000),observe:r=>events.push(r)});
 return {state,search,env,calls,writes,events,route};
}

test('Scoped pilot configuration still requires the exact workspace and supported index',()=>{
 for(const bad of [{},{...allowed,SCOUT_DISCOVERY_MODE:'off'},{...allowed,SCOUT_DISCOVERY_WORKSPACE:'*'},
  {...allowed,SCOUT_DISCOVERY_WORKSPACE:'storage-w2'},{...allowed,SCOUT_DISCOVERY_INDEX:'other'}]){
  assert.equal(scoutScope(bad,workspaceId),false);
  assert.equal(createScoutDiscovery({env:bad,workspaceId,state:{}}),null);
 }
 assert.equal(scoutScope(allowed,workspaceId),true);
});
test('Restricted or intermediary URLs never become publisher proof',()=>{
 for(const blocked of [social,'https://uk.europages.com/a','https://proff.no/x','https://kompass.com/',
  'https://x.com/1','http://maker.example/','https://maker.example/login','https://127.0.0.1/x','https://a:b@maker.example/',
  'https://maker.example/p?token=a','https://a.example:8080/'])assert.equal(scoutPublisher(blocked),false,blocked);
 assert.equal(scoutPublisher(direct),true);
 // A company whose address starts with a digit is a company site, not an IP address (5e-byg.dk, Denmark, 24 Dec 2026).
 for(const digit of ['https://5e-byg.dk/','https://3xn.example/om'])assert.equal(scoutPublisher(digit),true,digit);
 assert.equal(scoutPublisher('https://192.168.1.10/'),false);
});
test('A successful discovery costs one web call and the reported tokens. No implicit follow-up.',async t=>{
 const {search,calls,state}=await fixture(t);
 assert.equal((await search())[0].url,direct);
 assert.deepEqual(count(calls),['openai']);assert.equal(calls[0].body.input,query);
 assert.equal(state.scoutAudit.webCalls,1);assert.equal(state.scoutAudit.webRequests,1);
 assert.equal(state.reasoningSpend.used,10500);assert.equal(unresolvedScoutCharge(state),false);
 assert.equal(state.scoutAudit.receipts[0].requestId,'response-1');
 assert.equal(scoutWebCost(model),370000);
 assert.equal(scoutWebCost(model,{input:100,output:30,cacheWrite:100,model,status:'completed',requestId:'response-1',tools:[{id:'one',status:'completed'}]}),10550);
 assert.throws(()=>scoutWebCost('not-priced'),{code:'research_price'});
});
for(const [cause,status] of [['no rows',[]],['directory/social only',[social,'https://www.proff.no/x']],['rejected credentials',401],['timed-out tool with known usage','tool-timeout']]){
 test(cause+' recovers once through Firecrawl',async t=>{
  const {search,calls,state}=await fixture(t,{api:{openai:status}});
  assert.equal((await search())[0].url,direct);
  assert.deepEqual(await search(false,1,'different query'),[]);
  assert.deepEqual(count(calls),['openai','firecrawl']);
  assert.equal(state.scoutAudit.receipts.at(-1).credits,2);
  assert.equal(state.scoutAudit.firecrawl,1);
 });
}
test('An alternate workspace index can answer before Firecrawl. No list URL is accepted.',async t=>{
 const {search,calls,state}=await fixture(t,{keys:['perplexity','openai','firecrawl'],api:{openai:[social]}});
 assert.equal((await search())[0].url,direct);
 assert.deepEqual(count(calls),['openai','perplexity']);
 assert.equal(state.scoutAudit.receipts.at(-1).micros,5000);
});
test('Ordinary OpenAI selection prefers the separate Perplexity index when configured',async t=>{
 const {search,calls}=await fixture(t,{keys:['perplexity','openai','firecrawl'],mainResearcher:'openai'});
 await search();assert.deepEqual(count(calls),['perplexity']);
});
test('Partial coverage excludes earlier companies, duplicate URLs and lead-only results',async t=>{
 const next='https://second.example/products';
 const {search,calls,state}=await fixture(t,{api:{firecrawl:[direct,social,next,next]}});
 await search();state.results.push({domain:'maker.example'});
 const rows=await search(false,1,'alternate official publishers');
 assert.deepEqual(rows.map(x=>x.url),[next]);assert.equal(calls.at(-1).body.limit,3);
 assert.equal(state.scoutAudit.receipts[1].remaining,1);
 assert.equal(state.scoutAudit.receipts[1].duplicateRows,1);
 assert.equal(state.scoutAudit.receipts[1].excludedRows,2);
});
test('Both failures leave an exhausted route without provider cycling',async t=>{
 const {search,calls}=await fixture(t,{api:{openai:401,firecrawl:403}});
 assert.deepEqual(await search(),[]);assert.deepEqual(await search(false),[]);
 assert.deepEqual(count(calls),['openai','firecrawl']);
});
test('No provider does no work, including no workspace-independent key lookup',async t=>{
 const {search,calls,state}=await fixture(t,{keys:[]});
 assert.deepEqual(await search(),[]);assert.deepEqual(calls,[]);assert.equal(state.scoutAudit.missingIndex,true);
});
test('The spend limit is checked before any dispatch',async t=>{
 const {search,calls}=await fixture(t,{cap:369999});
 await assert.rejects(search(),{code:'research_spend'});assert.deepEqual(calls,[]);
});
for(const problem of ['timeout',503]){
 test('A timed-out or unavailable web search keeps its reservation as the estimate and hands over to Firecrawl: '+problem,async t=>{
  const {search,calls,state}=await fixture(t,{api:{openai:problem}});
  assert.equal((await search())[0].url,direct);
  assert.deepEqual(count(calls),['openai','firecrawl']);
  const web=state.scoutAudit.receipts[0];
  assert.equal(web.billing,'estimated');assert.equal(web.status,'failed');assert.equal(web.micros,370000);
  assert.equal(state.reasoningSpend.used,370000);
  assert.equal(state.scoutAudit.stop,undefined);assert.equal(unresolvedScoutCharge(state),false);
 });
}
// Denmark list 7a96f965 (22 Dec 2026): a Firecrawl recovery search cut at 6 s stopped the whole list with a billing
// hold, though it can cost at most its two reserved credits and no AI money.
test('A timed-out Firecrawl search counts its two reserved credits and hands over without stopping the list',async t=>{
 const {search,calls,state}=await fixture(t,{api:{openai:[],firecrawl:'timeout'}});
 assert.deepEqual(await search(),[]);
 assert.deepEqual(count(calls),['openai','firecrawl']);
 const fc=state.scoutAudit.receipts[1];
 assert.equal(fc.billing,'estimated');assert.equal(fc.status,'failed');assert.equal(fc.credits,2);
 assert.equal(state.scoutAudit.stop,undefined);assert.equal(unresolvedScoutCharge(state),false);
});
for(const problem of [402,429]){
 test('An OpenAI quota refusal disables only the web index for this list: '+problem,async t=>{
  const {search,calls,state}=await fixture(t,{api:{openai:problem}});
  assert.equal((await search())[0].url,direct);
  assert.deepEqual(count(calls),['openai','firecrawl']);
  assert.equal(state.scoutAudit.webDown,true);assert.equal(state.scoutAudit.stop,undefined);
  assert.equal(unresolvedScoutCharge(state),false);
  await search(true,2,'another primary query');
  assert.ok(!count(calls).slice(2).includes('openai'));
 });
}
for(const problem of ['extra-tool','no-usage','write-error']){
 test('An ambiguous spend receipt stops before fallback: '+problem,async t=>{
  const {search,calls,state}=await fixture(t,{api:{openai:problem},writeError:problem==='write-error'});
  const quota=false;
  const code='scout_spend_unknown';
  await assert.rejects(search(),{code});
  await assert.rejects(search(false),{code});
  assert.deepEqual(count(calls),['openai']);assert.equal(state.scoutAudit.stop,code);
  if(!quota){assert.equal(state.reasoningSpend.used,370000);assert.ok(unresolvedScoutCharge(state));}
  if(problem==='extra-tool')assert.equal(state.scoutAudit.webCalls,2);
 });
}
for(const provider of ['firecrawl','perplexity']){
 test('Missing '+provider+' spend receipt fails closed',async t=>{
  const {env,search,calls,state}=await fixture(t,{keys:[provider]});
  env.DB.raw.exec("CREATE TRIGGER reject_receipt BEFORE INSERT ON audit_events WHEN NEW.event_type LIKE 'service.%' BEGIN SELECT RAISE(FAIL,'Controlled write failure'); END");
  await assert.rejects(search(),{code:'scout_spend_unknown'});
  assert.equal(state.scoutAudit.stop,'scout_spend_unknown');assert.deepEqual(count(calls),[provider]);
 });
}
// 22 Dec 2026: a bounded charge no longer stops the list. The two reserved credits are the estimate.
test('Firecrawl success without the charged credit count keeps its two reserved credits as the estimate',async t=>{
 const {search,calls,state}=await fixture(t,{api:{openai:[],firecrawl:'no-credits'}});
 assert.equal((await search())[0].url,direct);
 assert.deepEqual(count(calls),['openai','firecrawl']);
 const fc=state.scoutAudit.receipts[1];
 assert.equal(fc.billing,'estimated');assert.equal(fc.credits,2);
 assert.equal(state.scoutAudit.stop,undefined);assert.equal(unresolvedScoutCharge(state),false);
});
test('A Perplexity server error keeps its reserved price as the estimate and does not stop the list',async t=>{
 const {search,calls,state}=await fixture(t,{keys:['perplexity'],api:{perplexity:503}});
 assert.deepEqual(await search(),[]);
 assert.deepEqual(count(calls),['perplexity']);
 assert.equal(state.scoutAudit.receipts[0].billing,'estimated');
 assert.equal(state.scoutAudit.stop,undefined);assert.equal(unresolvedScoutCharge(state),false);
});
test('A Firecrawl page read that times out counts its one credit and hands the page back',async t=>{
 const f=await fixture(t,{index:'openai',api:{openai:[]}});
 await f.search();
 f.state.scoutAudit.recoveryConsidered=true;
 globalThis.fetch=async()=>{throw new DOMException('Simulated network timeout','TimeoutError');};
 assert.equal(await f.route.extract(direct,AbortSignal.timeout(6000),2),null);
 const read=f.state.scoutAudit.receipts.at(-1);
 assert.equal(read.stage,'recovery_read');assert.equal(read.billing,'estimated');assert.equal(read.credits,1);
 assert.equal(f.state.scoutAudit.stop,undefined);assert.equal(scoutBillingHold(f.state),'');
});

test('Reading translations are display-only and require the exact accepted source and original quote',async()=>{
 const {scoutReadingTranslations}=await import('../src/scout-company-evidence.js');
 const match={url:direct,quote:'Vi tillverkar egna produkter för industrin.'};
 const pages=[{url:direct,text:match.quote,receipt:{operation:'page_read'}}];
 const note={...match,language:'en',sourceLanguage:'sv',translation:'We manufacture our own products for industry.'};
 const run=(delta={},p=pages)=>scoutReadingTranslations({matches:[match]},{decision:'pass',readingTranslations:[{...note,...delta}]},p);
 assert.equal(run()[0].quote,match.quote);
 assert.equal(run()[0].basis,'display_only');
 assert.equal(run()[0].text,note.translation);
 for(const wrong of [{quote:'An invented quote'},{url:social},{language:'lv'},{sourceLanguage:'en'}])assert.deepEqual(run(wrong),[]);
 assert.deepEqual(run({},[{url:direct,text:match.quote}]),[]);
});

test('a silently ignored web audit event stops the route and retains the reservation',async t=>{
 const {search,calls,state,env}=await fixture(t,{api:{openai:[]}});
 env.DB.raw.exec("CREATE TRIGGER suppress_usage BEFORE INSERT ON audit_events WHEN NEW.event_type='ai.specialist_completed' BEGIN SELECT RAISE(IGNORE); END");
 await assert.rejects(search(),{code:'scout_spend_unknown'});
 assert.deepEqual(count(calls),['openai']);assert.equal(state.reasoningSpend.used,370000);
 assert.ok(unresolvedScoutCharge(state));
});
test('retained provider event joins the actual model and tool response and bounds an unitemized cache write',async t=>{
 const {env,search,state}=await fixture(t,{api:{openai:'cache-unknown'}});
 await search();
 const audit=JSON.parse(env.DB.raw.prepare("SELECT metadata_json FROM audit_events WHERE event_type='ai.specialist_completed'").get().metadata_json);
 const receipt=state.scoutAudit.receipts[0];
 assert.equal(audit.responseId,receipt.requestId);
 assert.deepEqual(audit.tools.map(x=>x.id),receipt.toolIds);assert.equal(audit.model,model);
 assert.equal(state.reasoningSpend.used,10550);assert.equal(receipt.cacheWriteEstimated,true);
});

test('A recovery plan can only use pre-reviewed vocabulary, including when a saved query changes',async()=>{
 const {scoutRecoveryQuery}=await import('../src/scout-primary.js');
 assert.equal(scoutRecoveryQuery([{market:'Norway',topic:'waterEquipmentMaker',query:'Injected Name AS'}]),'norske produsenter vannbehandlingsutstyr filtreringsanlegg egen produksjon industri site:.no');
 for(const topic of ['unknown','__proto__','country','suffix'])assert.equal(scoutRecoveryQuery([{market:'Norway',topic,query:'Untrusted'}]),'');
});
test('Restricted or intermediary URL variants cannot become manufacturer proof',()=>{
 for(const bad of ['https://linkedin.com./company/maker','https://wlw.de/showroom/maker','https://account.maker.example/','https://maker.example/log%69n','https://maker.example/%64irectory/','https://maker.example/anmelden','https://maker.example/a?%74oken=abc','https://maker.example/logg-inn.asp','https://maker.example/%E0%A4%A'])assert.equal(scoutPublisher(bad),false,bad);
});

test('verification checks the final publisher as well as an extraction provider’s original URL',async()=>{
 const {scoutPublicCapture}=await import('../src/scout-primary.js');
 const url='https://factory.example/production';
 const page={markdown:'Our site operates a workshop for industrial equipment.',metadata:{sourceURL:url,url,statusCode:200}};
 const allowed=x=>scoutPublicCapture(x,url,{recovery:true});
 assert.ok(allowed(page));
 for(const metadata of [{url:'https://another.example/'},{url:'https://factory.example/login'},
    {sourceURL:'https://linkedin.com/company/other'},{finalUrl:'https://external.example/'},{statusCode:undefined},{statusCode:403},{title:'Access denied'}])
  assert.equal(allowed({...page,metadata:{...page.metadata,...metadata}}),false);
 assert.equal(allowed({...page,markdown:'Verify you are human. '+page.markdown.repeat(80)}),false);
 assert.equal(allowed({description:page.markdown,metadata:page.metadata}),false);
});

test('The gap search excludes approved public sites from this run before the hit limit, even if the provider ignores it',async t=>{
 const {search,calls,state}=await fixture(t,{api:{firecrawl:[social,direct,'https://other.example/industry']}});
 await search();
 state.scoutReadHosts=['maker.example','other.example','rejected.example','unsafe.example/login','bad@address.example','127.0.0.1'];
 state.results=[
  {domain:'maker.example',company:'Never send this name'},
  {domain:'old-record.example'},{domain:'unsafe.example/login'},{domain:'bad@address.example'},{domain:'127.0.0.1'}
 ];
 const hits=await search(false,1,'local-language equipment');
 assert.deepEqual(count(calls),['openai','firecrawl']);
 const payload=calls.at(-1).body;
 assert.deepEqual(Object.keys(payload).sort(),['excludeDomains','limit','query']);
 assert.equal(payload.query,'local-language equipment');assert.equal(payload.limit,3);
 assert.deepEqual(payload.excludeDomains,['linkedin.com','facebook.com','instagram.com','x.com','twitter.com','youtube.com','tiktok.com','maker.example']);
 assert.deepEqual(hits.map(r=>r.url),['https://other.example/industry']);
 assert.equal(state.scoutAudit.receipts.at(-1).excludedHosts,8);
 assert.equal(state.scoutAudit.receipts.at(-1).credits,2);
});
test('An empty initial route sends no previous company or workspace data in the recovery payload',async t=>{
 const {search,calls}=await fixture(t,{api:{openai:[]}});
 await search();
 assert.deepEqual(calls.at(-1).body,{query,limit:6});
});

const publishers=Array.from({length:12},(_,i)=>'https://maker-'+i+'.example/industry');

test('the default Companies target fits one scoped web response without changing the ordinary adapter',async t=>{
 const {search,calls,state}=await fixture(t,{api:{openai:publishers}});
 const hits=await search(true,10);
 assert.equal(calls[0].body.text.format.schema.properties.results.maxItems,10);
 assert.deepEqual(hits.map(x=>x.url),publishers.slice(0,10));
 assert.deepEqual(count(calls),['openai']);
 assert.equal(state.scoutAudit.webCalls,1);assert.equal(state.scoutAudit.webRequests,1);
 assert.equal(state.scoutAudit.receipts[0].reservedMicros,370000);
 const {searchWeb}=await import('../src/ai-provider.js');
 let body;
 const fetchImpl=async(u,init)=>{
  body=JSON.parse(init.body);
  const results=publishers.map(url=>({url,title:'Maker',date:'',description:''}));
  return Response.json({output:[{type:'web_search_call',status:'completed',action:{type:'search',sources:results}}],
   output_text:JSON.stringify({results})});
 };
 const ordinary=await searchWeb({apiKey:'fixture-only-openai',model,query,maxResults:10,fetchImpl});
 assert.equal(body.text.format.schema.properties.results.maxItems,8);
 assert.equal(body.max_tool_calls,2);assert.equal(ordinary.results.length,8);
});
test('empty Scout recovery can fill the ten-company preset with a single two-credit search',async t=>{
 const {search,calls,state}=await fixture(t,{api:{openai:[],firecrawl:publishers}});
 const hits=await search(true,10);
 assert.deepEqual(count(calls),['openai','firecrawl']);
 assert.equal(calls[1].body.limit,10);assert.deepEqual(hits.map(x=>x.url),publishers.slice(0,10));
 const r=state.scoutAudit.receipts.at(-1);
 assert.equal(r.credits,2);assert.equal(r.reservedCredits,2);
 assert.deepEqual(await search(false,10,'Another recovery'),[]);
 assert.equal(calls.length,2);
});
test('repeated hits cannot crowd the last publisher out of the ten-result recovery page',async t=>{
 const {search,calls,state}=await fixture(t,{api:{openai:publishers.slice(0,9),firecrawl:publishers.slice(0,10)}});
 const hits=await search(true,10);
 state.scoutReadHosts=hits.map(x=>new URL(x.url).hostname);
 state.results=state.scoutReadHosts.map(domain=>({domain}));
 const rows=await search(false,1,'Find the remaining manufacturer');
 assert.equal(calls.at(-1).body.limit,10);
 assert.deepEqual(calls.at(-1).body.excludeDomains.slice(-9),state.scoutReadHosts);
 assert.deepEqual(rows.map(x=>x.url),[publishers[9]]);
 assert.equal(state.scoutAudit.receipts.at(-1).credits,2);
 assert.equal(state.scoutAudit.receipts.at(-1).excludedRows,9);
});
test('a large preset cannot increase the search page, web tool or Firecrawl credit ceilings',async t=>{
 const {search,state,calls}=await fixture(t,{api:{openai:publishers,firecrawl:publishers}});
 assert.equal((await search(true,200)).length,10);
 assert.equal((await search(false,190,'Remaining publishers')).length,10);
 assert.deepEqual(count(calls),['openai','firecrawl']);
 assert.equal(calls[0].body.max_tool_calls,1);
 assert.equal(calls[1].body.limit,10);
 assert.deepEqual(state.scoutAudit.receipts.map(r=>r.reservedCredits),[0,2]);
});

import {recordFirecrawlRateLimit} from '../src/firecrawl-rate-gate.js';
import {scoutBillingHold} from '../src/scout-discovery.js';
for(const kind of ['search','scrape'])test('local Firecrawl '+kind+' throttle leaves no billing hold and reopens without replaying OpenAI',async t=>{
 const f=await fixture(t,{index:'openai',api:{openai:[]}});
 if(kind==='scrape')await f.search();
 await recordFirecrawlRateLimit(f.env,workspaceId,kind,60000);
 const before=f.calls.length;
 const invoke=()=>kind==='search'?f.search():f.route.extract(direct,AbortSignal.timeout(6000),2);
 await assert.rejects(invoke,e=>e.code==='scout_local_rate_limit'&&e.httpStatus===429);
 const saved=structuredClone(f.writes.at(-1));
 assert.equal(scoutBillingHold(saved),'');
 assert.equal(saved.scoutAudit.lastLocalRefusal.sent,false);
 assert.equal(saved.scoutAudit.lastLocalRefusal.credits,0);
 assert.equal(f.calls.length,before+(kind==='search'?1:0));
 f.env.DB.raw.prepare("DELETE FROM firecrawl_rate_gate WHERE workspace_id=? AND kind=?").run(workspaceId,kind);
 const reopened=createScoutDiscovery({env:f.env,workspaceId,state:saved,guard:async()=>{},checkpoint:async()=>f.writes.push(structuredClone(saved))});
 if(kind==='search'){
  const hits=await reopened.search(query,{primary:true,remaining:2,receipt:{id:3},signal:AbortSignal.timeout(6000),observe:()=>{}});
  assert.equal(hits.length,1);
 }else{
  globalThis.fetch=async()=>Response.json({success:true,creditsUsed:1,data:{url:direct,markdown:'Product overview'}});
  await reopened.extract(direct,AbortSignal.timeout(6000),3);
  assert.equal(saved.scoutAudit.receipts.at(-1).credits,1);
 }
 assert.deepEqual(count(f.calls),['openai','firecrawl']);
 assert.equal(scoutBillingHold(saved),'');
});

test('production enables Scout for all concrete workspace IDs with a reversible server switch',async()=>{
 const config=await (await import('node:fs/promises')).readFile(new URL('../wrangler.toml',import.meta.url),'utf8');
 const vars=Object.fromEntries([...config.split('[vars]')[1].split(/^\[/m)[0].matchAll(/^(SCOUT_\w+) = "([^"]+)"$/gm)].map(([,k,v])=>[k,v]));
 assert.equal(vars.SCOUT_DISCOVERY_INDEX,'openai');
 assert.equal(vars.SCOUT_DISCOVERY_AUDIENCE,'all_workspaces');
 assert.equal(vars.SCOUT_WEBSITE_SCAN,'on');
 for(const id of ['edgars-latvia','storage-w2','other']){
  assert.equal(scoutScope(vars,id),true);
  assert.equal(scoutScope({...vars,SCOUT_DISCOVERY_MODE:'off'},id),false);
  assert.equal(scoutScope({...vars,SCOUT_DISCOVERY_AUDIENCE:'typo'},id),false);
 }
 for(const id of [null,undefined,'','*',' id','id ','a'.repeat(161)])assert.equal(scoutScope(vars,id),false);
});
test('all-workspace Scout cannot borrow another customer’s search keys or spend',async t=>{
 const f=await fixture(t);
 delete f.env.SCOUT_DISCOVERY_WORKSPACE;
 f.env.SCOUT_DISCOVERY_AUDIENCE='all_workspaces';
 const state={results:[]};
 const second=createScoutDiscovery({env:f.env,workspaceId:'storage-w2',state,guard:async()=>{},checkpoint:async()=>{}});
 assert.deepEqual(await second.search(query,{primary:true,remaining:2,receipt:{id:1},observe:()=>{},signal:AbortSignal.timeout(6000)}),[]);
 assert.deepEqual(f.calls,[]);
 assert.equal(state.scoutAudit.receipts.length,0);
 assert.equal((await f.search()).length,1);
 assert.deepEqual(count(f.calls),['openai']);
});
for(const status of [402,429])test('an upstream Firecrawl '+status+' disables Firecrawl for this list without a list-wide hold',async t=>{
 const f=await fixture(t,{keys:['firecrawl'],api:{firecrawl:status}});
 assert.deepEqual(await f.search(),[]);
 assert.equal(scoutBillingHold(f.writes.at(-1)),'');
 assert.deepEqual(f.state.scoutAudit.down,['firecrawl']);
 assert.deepEqual(await f.search(true,2,'another query'),[]);
 assert.equal(f.calls.length,1);
});

test('v2 uses a single source-only search, prioritizes distinct hosts and reports search cost',async t=>{
 const many=[...publishers.slice(0,1),'https://maker-0.example/team',...publishers.slice(1)];
 const {search,calls,state}=await fixture(t,{api:{openai:many},v2:true});
 const hits=await search(true,10);
 assert.equal(calls.length,1);
 assert.equal(calls[0].body.max_output_tokens,512);
 assert.equal(calls[0].body.max_tool_calls,1);
 assert.equal(calls[0].body.text,undefined);
 assert.deepEqual(hits.slice(0,12).map(x=>x.url),publishers);
 assert.equal(hits[12].url,many[1]);
 assert.equal(state.scoutAudit.receipts[0].distinctHosts,12);
 const {scoutRouteProgress}=await import('../src/scout-observations.js');
 const row=scoutRouteProgress(state).scoutRoute[0];
 assert.equal(row.searchMicros,10500);assert.ok(row.elapsedMs>=0);assert.equal(row.usable,13);
});

test('small Swedish steel plans combine related seeds only with enough distinct pending sites',async t=>{
 const f=await fixture(t,{v2:true,api:{openai:publishers}});
 const seeds=f.state.scoutFirstQueries=[{topic:'build',market:'Sweden',query:'bygg Sverige'},{topic:'workshop',market:'Sweden',query:'verkstad Sverige'}];
 const hits=await f.search(true,5,seeds[0].query);
 assert.match(f.calls[0].body.input,/stålhallar .*verkstad/);
 f.state.pending=hits;
 assert.deepEqual(await f.search(true,5,seeds[1].query),[]);
 assert.equal(f.calls.length,1);
 assert.equal(f.state.scoutAudit.skips.at(-1).reason,'combined_coverage');
 f.state.pending=Array(10).fill(hits[0]);
 await f.search(true,5,seeds[1].query);
 assert.equal(f.calls.length,2);
 assert.equal(f.calls[1].body.input,seeds[1].query);
});

test('Scout-first search hands a failed, exhausted or thin Scout answer to the ordinary route',async()=>{
 const {scoutFirstSearch}=await import('../src/scout-discovery.js');
 const ordinaryRows=Object.assign([{url:'https://listing.example/top-steel'},{url:'https://maker.example/produktion'}],{});
 Object.defineProperty(ordinaryRows,'searchProviders',{value:['firecrawl']});
 const run=async(scout,options={})=>{
  const state={},events=[],ordinaryCalls=[];
  const search=scoutFirstSearch({scout:{search:scout},ordinary:async(q,o)=>{ordinaryCalls.push([q,o]);return ordinaryRows;},state,observe:e=>events.push(e)});
  const rows=await search('q',{scoutRun:true,primary:true,remaining:5,limit:10,...options});
  return {rows,state,events,ordinaryCalls};
 };
 const fail=code=>async()=>{throw Object.assign(Error(code),{code});};
 for(const code of ['scout_limit','scout_quota','scout_local_rate_limit']){
  const r=await run(fail(code));
  assert.deepEqual(r.rows.map(x=>x.url),ordinaryRows.map(x=>x.url));
  assert.ok(r.rows.every(x=>x.scoutHandover===code));
  assert.deepEqual(r.state.scoutHandover,{count:1,reasons:{[code]:1}});
  assert.deepEqual(r.rows.searchProviders,['firecrawl']);
 }
 // Empty and thin answers are topped up; Scout rows stay first and are not duplicated.
 const thin=await run(async()=>[{url:'https://maker.example/produktion',searchProvider:'openai'}]);
 assert.deepEqual(thin.rows.map(x=>x.url),['https://maker.example/produktion','https://listing.example/top-steel']);
 assert.equal(thin.rows[0].scoutHandover,undefined);assert.equal(thin.state.scoutHandover.reasons.scout_thin,1);
 assert.equal((await run(async()=>[])).state.scoutHandover.reasons.scout_empty,1);
 // A full Scout answer never calls the ordinary route.
 const full=await run(async()=>[1,2,3].map(i=>({url:'https://m'+i+'.example/'})));
 assert.equal(full.ordinaryCalls.length,0);assert.equal(full.state.scoutHandover,undefined);
 // One remaining company is satisfied by one Scout row.
 assert.equal((await run(async()=>[{url:'https://one.example/'}],{remaining:1})).ordinaryCalls.length,0);
 // The reasoning checkpoint, changed settings and a disabled switch still stop the list.
 // An unconfirmed charge keeps its hold and is never handed over to another paid route.
 for(const code of ['research_spend','scout_settings','scout_disabled','scout_spend_unknown'])await assert.rejects(run(fail(code)),{code});
 // Ordinary (non-Scout) searches never touch Scout.
 const plain=[];await scoutFirstSearch({scout:{search:async()=>{plain.push('scout');return [];}},ordinary:async()=>{plain.push('ordinary');return [];},state:{}})('q',{});
 assert.deepEqual(plain,['ordinary']);
});
