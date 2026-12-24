import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import {recordMarketMap} from '../src/company-market-map.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Owner cost decision, 4 Dec 2026 (live Ercon Denmark run): a fresh list re-searched and
// re-read everything earlier lists of the same workspace had already paid to learn, including
// ~10 directory pages that named no usable companies. A new list now starts from prior lists'
// matches in a shared market and never re-reads a list page an earlier list found fruitless.

async function setup(t,services){
 const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.version=1;
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:f.version++,payload:f.payload});
 f.env.COMPANY_LIST_TEST_SERVICES=services;
 return f;
}
function insertPriorList(f,{markets=['Sweden'],results=[],reviews=[],profiles}={}){
 const state={phase:'complete',results,reviews,pending:[],seen:[],queries:[],checked:40,operations:120,allowance:200,receipts:[]};
 f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json) VALUES(?,?,?,?,'complete',?,?)")
  .run(crypto.randomUUID(),workspaceId,f.users.owner.id,'fixture-session-hash',JSON.stringify({name:'Earlier list',count:10,markets,profileIds:['icp-core'],...(profiles?{profiles}:{}),profileMode:'any',signalMode:'off'}),JSON.stringify(state));
}
async function request(f,body,params={},waits=[]){return app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil:p=>waits.push(p)});}
const input={action:'start',name:'Reuse list',count:2,budget:100,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden']};
// The kick-off slice runs in waitUntil and starts consuming seeded candidates at once,
// so onCreated reads the stored state after the insert and before that background work.
async function start(f,onCreated){const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint,waits=[],r=await request(f,{...input,contextFingerprint:fingerprint},{},waits);assert.equal(r.status,200,await r.clone().text());const body=await r.json();await onCreated?.(body.list);await Promise.all(waits);return body.list;}
async function tick(f,now=Date.now()){const waits=[],noop=async()=>{};await app.scheduled({cron:'* * * * *',scheduledTime:now},f.env,{waitUntil:p=>waits.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);}
async function finish(f,id){for(let i=0;i<14;i++){const list=await readCompanyList(f.env,workspaceId,id);if(['complete','incomplete'].includes(list.status))return list;await tick(f,list.progress.nextAttemptAt?list.progress.nextAttemptAt+1:Date.now());}assert.fail('Company-list scheduler did not finish');}
const stateOf=(f,id)=>JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);

test('a new list starts from prior matches in a shared market, before any search',async t=>{
 const services=profileServices({count:2});
 const f=await setup(t,services);
 insertPriorList(f,{markets:['Sweden'],results:[{domain:'factory7.example',website:'https://factory7.example/',company:'Factory7'},{domain:'factory8.example',website:'https://factory8.example/',company:'Factory8'}]});
 insertPriorList(f,{markets:['Germany'],results:[{domain:'other.example',website:'https://other.example/',company:'Other'}]});
 const {id}=await start(f,list=>{
  const state=stateOf(f,list.id);
  assert.deepEqual(state.pending.map(p=>p.url),['https://factory7.example/','https://factory8.example/'],'the shared-market matches are queued first');
  assert.ok(state.pending.every(p=>p.reused),'seeded candidates are marked as reused');
  assert.ok(!state.pending.some(p=>p.url.includes('other.example')),'another market matches are not assumed to fit');
  assert.equal(state.receipts[0].operation,'knowledge_reuse');
 });
 const list=await finish(f,id);
 assert.equal(list.status,'complete',list.progress.reason);
 assert.deepEqual(list.results.map(r=>r.domain).sort(),['factory7.example','factory8.example'],'the reused candidates were verified afresh and matched');
});

test('a list page an earlier list found fruitless is never read again, and the skip is on the record',async t=>{
 const reads=[];
 const services=profileServices({count:2});
 const base=services.search,read=services.read;
 services.search=async q=>[{url:'https://dead-directory.example/members'},...(await base(q))];
 services.read=async url=>{reads.push(url);return read(url);};
 const f=await setup(t,services);
 insertPriorList(f,{markets:['Sweden'],reviews:[{url:'https://dead-directory.example/members',status:'resolved',reason:'This page lists companies; 0 of the 12 it names are queued for their own check.',check:'listed_companies',at:new Date().toISOString()}]});
 const {id}=await start(f,list=>{
  assert.deepEqual(stateOf(f,list.id).knownListPages,['https://dead-directory.example/members'],'the fruitless page is known by its exact URL before research starts');
 });
 const list=await finish(f,id);
 assert.equal(list.status,'complete',list.progress.reason);
 assert.ok(!reads.some(u=>u.includes('dead-directory.example')),'the fruitless directory was not read again');
 assert.ok(stateOf(f,id).reviews.some(r=>r.check==='reused_list_page'),'the skip is recorded for the receipts view');
});

test('a saved search copy from the older Company Search seeds new lists; mismatched markets stay out',async t=>{
 const services=profileServices({count:2});
 const f=await setup(t,services);
 f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json) VALUES(?,?,?,?,'complete',?,?)")
  .run('search_copy1',workspaceId,f.users.owner.id,'fixture-session-hash',
   JSON.stringify({kind:'search_snapshot',name:'Saved copy',fingerprint:'f'.repeat(64),count:2}),
   JSON.stringify({results:[{company:'Legacy Fit',website:'https://legacyfit.example/',market:'Sweden',score:84},{company:'Wrong Market',website:'https://wrongmarket.example/',market:'Denmark',score:82}]}));
 await start(f,list=>{
  const urls=stateOf(f,list.id).pending.map(p=>p.url);
  assert.ok(urls.includes('https://legacyfit.example/'),'the legacy company with a fitting market tag is seeded');
  assert.ok(!urls.includes('https://wrongmarket.example/'),'a legacy company tagged for another market is not');
 });
});

test('a dead start vanishes after 3 minutes; drafts with knowledge stay (owner decision, 4 Dec 2026)',async t=>{
 const f=await setup(t,profileServices({count:1}));
 const insert=(id,state,when)=>f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json,updated_at) VALUES(?,?,?,?,'canceled',?,?,?)")
  .run(id,workspaceId,f.users.owner.id,'fixture-session-hash',JSON.stringify({name:'My company list',count:10,markets:['Sweden']}),JSON.stringify(state),when);
 const old='2026-12-01 10:00:00',fresh=new Date(Date.now()-60000).toISOString().replace('T',' ').slice(0,19);
 insert('spam-old',{results:[],operations:0},old);
 insert('spam-fresh',{results:[],operations:0},fresh);
 insert('knowledge-old',{results:[],operations:40,reviews:[{url:'https://dir.example/x',status:'resolved',reason:'This page lists companies; 0 of the 9 it names are queued for their own check.',check:'listed_companies',at:old}]},old);
 insert('matches-old',{results:[{domain:'kept.example',website:'https://kept.example/'}],operations:12},old);
 const index=await request(f,null);
 assert.equal(index.status,200);
 const ids=(await index.json()).lists.map(l=>l.id);
 assert.ok(!ids.includes('spam-old'),'the stale dead start is gone');
 assert.ok(ids.includes('spam-fresh'),'a dead start under 3 minutes old survives, in case the user is still setting it up');
 assert.ok(ids.includes('knowledge-old'),'a draft with spent operations keeps its fruitless-page knowledge');
 assert.ok(ids.includes('matches-old'),'a draft with matches is never auto-removed');
});

// Audit 13 Dec 2026 (finding 01): a fruitless German directory page blocked a different Swedish
// page on the same domain, because skips were keyed by domain and ignored the market.
test('a fruitless page skips only that exact URL in a shared market, never other pages of its domain',async t=>{
 const reads=[];
 const services=profileServices({count:2});
 const base=services.search,read=services.read;
 services.search=async q=>[{url:'https://portal.example/de/verzeichnis'},{url:'https://portal.example/se/drift'},{url:'https://shared.example/members'},{url:'https://shared.example/sv/foretag'},...(await base(q))];
 services.read=async url=>{reads.push(url);return read(url);};
 const f=await setup(t,services);
 const fruitless=url=>({url,status:'resolved',reason:'This page lists companies; 0 of the 12 it names are queued for their own check.',check:'listed_companies',at:new Date().toISOString()});
 insertPriorList(f,{markets:['Germany'],reviews:[fruitless('https://portal.example/de/verzeichnis')]});
 insertPriorList(f,{markets:['Sweden'],reviews:[fruitless('https://shared.example/members')]});
 const {id}=await start(f,list=>{
  assert.deepEqual(stateOf(f,list.id).knownListPages,['https://shared.example/members'],'only the shared-market page, by exact URL');
 });
 await finish(f,id);
 assert.ok(!reads.includes('https://shared.example/members'),'the identical fruitless page is still not read again');
 for(const url of ['https://portal.example/de/verzeichnis','https://portal.example/se/drift','https://shared.example/sv/foretag'])assert.ok(reads.includes(url),url+' must be read');
 const skips=stateOf(f,id).reviews.filter(r=>r.check==='reused_list_page');
 assert.deepEqual(skips.map(r=>r.url),['https://shared.example/members'],'the receipt names only the page actually skipped');
});

// Never pay twice (owner goal, 23 Dec 2026): Denmark run 5 read and graded 24 companies again that earlier
// lists already held and returned 6 new ones. A company an earlier list kept for the same market and profile
// is left out unread, and its places go to new companies.
test('a repeat list for the same market and profile returns only new companies, and reads none it already holds',async t=>{
 const reads=[];
 const services=profileServices({count:4});
 const read=services.read;services.read=async url=>{reads.push(url);return read(url);};
 const f=await setup(t,services);
 insertPriorList(f,{markets:['Sweden'],profiles:[{id:'icp-core'}],results:[{domain:'factory0.example',website:'https://factory0.example/',company:'Factory0'},{domain:'factory1.example',website:'https://factory1.example/',company:'Factory1'}]});
 const {id}=await start(f,list=>{
  const state=stateOf(f,list.id);
  assert.deepEqual(state.pending,[],'nothing the workspace already holds is queued');
  assert.deepEqual(state.knownDomains.sort(),['factory0.example','factory1.example']);
  assert.match(state.receipts[0].target,/2 companies already in earlier lists are not checked again/);
 });
 const list=await finish(f,id);
 assert.equal(list.status,'complete',list.progress.reason);
 assert.deepEqual(list.results.map(r=>r.domain).sort(),['factory2.example','factory3.example'],'both places went to new companies');
 assert.ok(!reads.some(u=>/factory[01]\.example/.test(u)),'no page of a company already held was read');
 assert.equal(list.progress.knownLeftOut,2,'the list says how many were left out');
});

// 24 Dec 2026: with 33 lists in the workspace a "new only" Danish list kept AGJ and Skanda again. Lists of 26 Nov
// and 4 Dec held them, but the start of a list read its newest twenty lists only. The market map holds every list.
test('a company kept by a list older than the newest twenty is still left out: the market map remembers it',async t=>{
 const reads=[];
 const services=profileServices({count:4});
 const read=services.read;services.read=async url=>{reads.push(url);return read(url);};
 const f=await setup(t,services);
 await recordMarketMap(f.env,workspaceId,'long-ago',{markets:['Sweden'],profiles:[{id:'icp-core'}]},{seen:[],reviews:[{url:'https://factory0.example/',status:'kept',at:'2026-11-26T18:00:00Z'}],results:[{domain:'factory0.example',website:'https://factory0.example/',company:'Factory0',score:85}]});
 await recordMarketMap(f.env,workspaceId,'other-profile',{markets:['Sweden'],profiles:[{id:'icp-opportunity-led'}]},{seen:[],reviews:[{url:'https://factory1.example/',status:'kept',at:'2026-11-26T18:00:00Z'}],results:[{domain:'factory1.example',website:'https://factory1.example/',company:'Factory1',score:85}]});
 const {id}=await start(f,list=>assert.deepEqual(stateOf(f,list.id).knownDomains,['factory0.example'],'only the company kept for a profile asked for now'));
 const list=await finish(f,id);
 assert.equal(list.status,'complete',list.progress.reason);
 assert.ok(!list.results.some(r=>r.domain==='factory0.example'),'the company the workspace already holds is not returned again');
 assert.ok(!reads.some(u=>/factory0\.example/.test(u)),'and none of its pages was read');
 assert.ok(list.results.some(r=>r.domain==='factory1.example'),'a company kept only for another profile is checked for this one');
});

test('a list asked to include known companies starts from them as before',async t=>{
 const f=await setup(t,profileServices({count:4}));
 insertPriorList(f,{markets:['Sweden'],profiles:[{id:'icp-core'}],results:[{domain:'factory0.example',website:'https://factory0.example/',company:'Factory0'}]});
 const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint,waits=[];
 const r=await request(f,{...input,includeKnown:true,contextFingerprint:fingerprint},{},waits);assert.equal(r.status,200,await r.clone().text());
 const created=(await r.json()).list,state=stateOf(f,created.id);
 assert.ok(!state.knownDomains,'nothing is left out');
 assert.ok(state.seen.includes('https://factory0.example/'),'the earlier match is a candidate again');
 await Promise.all(waits);
});
