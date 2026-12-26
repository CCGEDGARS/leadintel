import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import {marketMapRows,strongerRow,recordMarketMap,backfillMarketMap,recheckMarketMap,marketMapSummary,retryWorthy,proofParts,recheckProof,marketMapPage,retryCandidates,restingRefusals,keptRegisters,countryDomain,offerSites} from '../src/company-market-map.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Measured 23 Dec 2026 on seven saved Denmark lists of one workspace: 194 companies were kept and paid for,
// only 57 of them different, and 11 of the 16 test firms had been proven in some list while the best single
// list held 6. Each list forgot what the others knew. The market map keeps it once per company site.

const criteria={name:'List',markets:['Denmark'],profiles:[{id:'icp-core'},{id:'icp-trigger-led'}]};
const state=(over={})=>({seen:[],reviews:[],results:[],...over});

test('one list gives one row per company site with how far it got',()=>{
 const rows=marketMapRows('list-1',criteria,state({
  seen:['https://www.seen-only.example/om','https://kept.example/','https://refused.example/a'],
  reviews:[
   {url:'https://refused.example/a',company:'Refused A/S',status:'needs_evidence',check:'identity_quote_not_on_page',at:'2026-12-23T10:00:00Z'},
   {url:'https://kept.example/x',company:'Kept A/S',status:'needs_evidence',check:'location_page_not_read',at:'2026-12-23T10:01:00Z'},
   {url:'https://directory.example/list',status:'resolved',check:'listed_companies',at:'2026-12-23T10:02:00Z'}],
  results:[{domain:'kept.example',company:'Kept A/S',score:84.4,checkedAt:'2026-12-23T10:05:00Z',registerKey:'DK-CVR:12345678'}]
 }));
 const by=Object.fromEntries(rows.map(r=>[r.domain,r]));
 assert.deepEqual(Object.keys(by).sort(),['kept.example','refused.example','seen-only.example']);
 assert.equal(by['seen-only.example'].state,'seen');
 assert.deepEqual([by['kept.example'].state,by['kept.example'].score,by['kept.example'].register,by['kept.example'].profiles],['graded',84,'DK-CVR:12345678','icp-core+icp-trigger-led']);
 assert.deepEqual([by['refused.example'].state,by['refused.example'].check,by['refused.example'].retry],['refused','identity_quote_not_on_page',true]);
 assert.ok(rows.every(r=>r.market==='denmark'));
});

test('a list for several countries or a saved search copy gives no rows',()=>{
 const full=state({results:[{domain:'a.example',company:'A',score:90}]});
 assert.deepEqual(marketMapRows('l',{...criteria,markets:['Denmark','Sweden']},full),[]);
 assert.deepEqual(marketMapRows('l',{...criteria,kind:'search_snapshot'},full),[]);
});

test('only proof-format and unread-page refusals are worth another try',()=>{
 for(const check of ['identity_not_named','location_page_not_read','profile_quote_not_on_page','location_label_missing','company_or_website_missing','unreadable_page_home_next','register_unavailable'])assert.equal(retryWorthy({check}),true,check);
 for(const check of ['commercial_not_supported','register_industry_unknown','register_inactive','same_register_entry','named_company_exclusion','identity_other_domain'])assert.equal(retryWorthy({check}),false,check);
 assert.equal(retryWorthy({reason:'Source redirected to another domain or returned no readable evidence'}),true);
 assert.equal(retryWorthy({reason:'Not a contractor'}),false);
 assert.equal(retryWorthy({reason:'Required evidence missing: Industry not checked without a register entry'}),true);
});

test('a keep stands over a later try-again refusal; a newer refusal about the company itself replaces it',()=>{
 const keep={state:'graded',score:82,at:'2026-12-22T19:34:00Z'};
 assert.equal(strongerRow(keep,{state:'refused',check:'identity_not_named',retry:true,at:'2026-12-23T16:00:00Z'}),keep);
 const closed={state:'refused',check:'register_inactive',retry:false,at:'2026-12-23T16:00:00Z'};
 assert.equal(strongerRow(keep,closed),closed,'a company the register reports closed after it was kept leaves the kept set');
 assert.equal(strongerRow(closed,{state:'graded',score:82,at:'2026-12-22T19:34:00Z'}),closed,'an older keep does not bring it back');
 const newer={state:'graded',score:86,at:'2026-12-23T20:00:00Z'};
 assert.equal(strongerRow(keep,newer),newer);
 assert.equal(strongerRow({state:'seen',at:''},{state:'refused',retry:true,at:'x'}).state,'refused');
});

async function fixture(t){
 const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.version=1;
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:f.version++,payload:f.payload});
 return f;
}
const mapRows=f=>f.DB.raw.prepare('SELECT market,domain,state,score,row_json FROM company_market_map WHERE workspace_id=? ORDER BY domain').all(workspaceId);
function insertList(f,input,st,at){
 const id=crypto.randomUUID();
 f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json,created_at) VALUES(?,?,?,?,'complete',?,?,?)")
  .run(id,workspaceId,f.users.owner.id,'fixture-session-hash',JSON.stringify({count:10,profileMode:'any',signalMode:'off',...input}),JSON.stringify({phase:'complete',pending:[],queries:[],...st}),at);
 return id;
}

test('the map is filled once from the lists a workspace already holds, and charged to its storage',async t=>{
 const f=await fixture(t);
 const meter=()=>f.DB.raw.prepare('SELECT records_bytes b FROM workspace_storage_accounts WHERE workspace_id=?').get(workspaceId).b;
 insertList(f,criteria,state({seen:['https://late.example/'],results:[{domain:'early.example',company:'Early A/S',score:82,checkedAt:'2026-12-14T10:00:00Z'}],
  reviews:[{url:'https://late.example/',company:'Late A/S',status:'needs_evidence',check:'identity_page_not_read',at:'2026-12-14T10:00:00Z'}]}),'2026-12-14 10:00:00');
 insertList(f,criteria,state({results:[{domain:'late.example',company:'Late A/S',score:85,checkedAt:'2026-12-22T10:00:00Z'}],
  reviews:[{url:'https://early.example/',company:'Early A/S',status:'needs_evidence',check:'identity_not_named',at:'2026-12-22T10:00:00Z'}]}),'2026-12-22 10:00:00');
 insertList(f,{...criteria,markets:['Sweden']},state({results:[{domain:'svensk.example',company:'Svensk AB',score:90,checkedAt:'2026-12-22T11:00:00Z'}]}),'2026-12-22 11:00:00');
 const before=meter(),done=await backfillMarketMap(f.env,workspaceId);
 assert.deepEqual([done.lists,done.skipped],[3,false]);
 const rows=mapRows(f);
 assert.deepEqual(rows.map(r=>[r.market,r.domain,r.state,r.score]),[['denmark','early.example','graded',82],['denmark','late.example','graded',85],['sweden','svensk.example','graded',90]],
  'each company is kept once, with its keep, although each was refused in the other list');
 assert.equal(meter()-before,rows.reduce((n,r)=>n+Buffer.byteLength(r.row_json),0),'map rows count toward the workspace storage limit');
 assert.deepEqual(await marketMapSummary(f.env,workspaceId,'Denmark'),{seen:0,read:0,graded:2,refused:0});
 assert.equal((await backfillMarketMap(f.env,workspaceId)).skipped,true,'a second call does nothing');
 assert.equal(await recordMarketMap(f.env,workspaceId,'again',criteria,state({seen:['https://early.example/']})),0,'a weaker sighting changes nothing');
 assert.equal(await recordMarketMap(f.env,'other-workspace','l',criteria,state({results:[{domain:'x.example',company:'X',score:80}]})),0,'a workspace that does not exist gets no rows and no error');
 f.DB.raw.prepare('DELETE FROM company_lists WHERE workspace_id=?').run(workspaceId);
 assert.equal(mapRows(f).length,3,'the map outlives the lists it came from');
});

test('a finished list writes what it learned into the map, and a full store does not fail the list',async t=>{
 const f=await fixture(t);f.env.COMPANY_LIST_TEST_SERVICES=profileServices({count:2});
 const request=(body,params={},waits=[])=>app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil:p=>waits.push(p)});
 const tick=async now=>{const waits=[],noop=async()=>{};await app.scheduled({cron:'* * * * *',scheduledTime:now},f.env,{waitUntil:p=>waits.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);};
 const run=async name=>{
  const fingerprint=(await (await request(null,{options:'1'})).json()).options.contextFingerprint,waits=[];
  const r=await request({action:'start',name,count:2,budget:100,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:fingerprint,includeKnown:true},{},waits);
  assert.equal(r.status,200,await r.clone().text());const {list}=await r.json();await Promise.all(waits);
  for(let i=0;i<14;i++){const now=await readCompanyList(f.env,workspaceId,list.id);if(['complete','incomplete'].includes(now.status))return now;await tick(now.progress.nextAttemptAt?now.progress.nextAttemptAt+1:Date.now());}
  assert.fail('list did not finish');
 };
 const first=await run('First');
 assert.equal(first.status,'complete');
 const rows=mapRows(f),kept=rows.filter(r=>r.state==='graded');
 assert.deepEqual(kept.map(r=>r.domain).sort(),first.results.map(r=>r.domain).sort(),'every kept company is in the map');
 assert.ok(rows.every(r=>r.market==='sweden'));
 f.DB.raw.exec("CREATE TRIGGER fixture_map_full BEFORE INSERT ON company_market_map BEGIN SELECT RAISE(ABORT,'WORKSPACE_STORAGE_FULL'); END;CREATE TRIGGER fixture_map_full_u BEFORE UPDATE ON company_market_map BEGIN SELECT RAISE(ABORT,'WORKSPACE_STORAGE_FULL'); END;");
 f.DB.raw.prepare('DELETE FROM company_market_map').run();
 const second=await run('Second');
 assert.equal(second.status,'complete','the list finishes although its map rows could not be stored');
});

// 23 Dec 2026: cphsteel.dk holds a keep from 22 Dec although the register lists it bankrupt, and saved lists keep
// no page text of kept companies, so old proof cannot be confirmed from saved data. It is re-read, free.
const contains=globalThis.LeadIntelCompanyLists.quoteOnPage;
const kept={company:'Hal A/S',website:'https://hal.example/',checkedAt:'2026-12-20T10:00:00Z',
 identity:{url:'https://hal.example/om',quote:'Hal A/S bygger stålhaller til erhverv'},
 locationEvidence:{url:'https://hal.example/om',quote:'Industrivej 4, 7400 Herning, Danmark'},
 commercialFit:{url:'https://hal.example/om',quote:'Vi leverer totalentrepriser i hele landet'},
 profileMatches:[{profileId:'icp-core',url:'https://hal.example/referencer',quote:'Ny lagerhal på 4.000 m2 til en kunde i Vejle'}]};
const pageText={'https://hal.example/om':'Om os\n\nHal A/S   bygger stålhaller til erhverv. Industrivej 4, 7400 Herning, Danmark. Vi leverer totalentrepriser i hele landet.',
 'https://hal.example/referencer':'Referencer: Ny lagerhal på 4.000 m2 til en kunde i Vejle, afleveret 2026.'};
const active=async()=>({status:'found',active:true,ownerConfirmed:true,registry:'DK-CVR',id:'1'});
const now=()=>'2026-12-24T01:00:00.000Z';

test('old proof is proven again only when every quote is still on its page',async()=>{
 assert.deepEqual(proofParts(kept).map(p=>p.part),['identity','location','commercial','profile icp-core']);
 const read=async url=>({data:{url,markdown:pageText[url]}});
 const ok=await recheckProof(kept,{read,registry:active,contains,now});
 assert.deepEqual([ok.verdict,ok.quotes,ok.held,ok.missing,ok.unread,ok.register,ok.at],['proven',4,4,[],0,'active','2026-12-24T01:00:00.000Z']);
 const changed=await recheckProof(kept,{read:async url=>({data:{markdown:url.endsWith('/om')?'Om os. Hal A/S bygger stålhaller til erhverv. Vi er flyttet til Ringvej 9, 8000 Aarhus. Vi leverer totalentrepriser i hele landet.':pageText[url]}}),registry:active,contains,now});
 assert.deepEqual([changed.verdict,changed.held,changed.missing],['changed',3,['location']]);
});

test('a page that refuses is not read another way, and a closed company is never proven',async()=>{
 let reads=0;const refused=async url=>{reads++;if(url.endsWith('/om'))throw Object.assign(new Error('403'),{status:403});return {data:{markdown:pageText[url]}};};
 const unread=await recheckProof(kept,{read:refused,registry:active,contains,now});
 assert.deepEqual([unread.verdict,unread.held,unread.unread,reads],['unread',1,1,2],'each proof page is asked for once');
 const closed=await recheckProof(kept,{read:async url=>({data:{markdown:pageText[url]}}),registry:async()=>({status:'found',active:false,ownerConfirmed:true,statusLabel:'Under konkurs'}),contains,now});
 assert.deepEqual([closed.verdict,closed.register,closed.registerLabel,closed.held],['closed','closed','Under konkurs',4]);
 const namesake=await recheckProof(kept,{read:async url=>({data:{markdown:pageText[url]}}),registry:async()=>({status:'found',active:false,ownerConfirmed:false}),contains,now});
 assert.equal(namesake.verdict,'proven','a closed register entry that is not confirmed as this company removes nothing');
 const offline=await recheckProof(kept,{read:async url=>({data:{markdown:pageText[url]}}),registry:async()=>{throw new Error('offline');},contains,now});
 assert.deepEqual([offline.verdict,offline.register],['proven','unavailable'],'the register being away is shown, not passed off as active');
});

test('the recheck call fills the map from saved lists, rechecks a few kept companies and takes a closed one out',async t=>{
 const f=await fixture(t);
 const listId=insertList(f,criteria,state({results:[{domain:'hal.example',company:'Hal A/S',score:84,checkedAt:'2026-12-20T10:00:00Z'},{domain:'lukket.example',company:'Lukket ApS',score:82,checkedAt:'2026-12-20T10:00:00Z'}]}),'2026-12-20 10:00:00');
 const evidence=(domain,value)=>f.DB.raw.prepare('INSERT INTO company_list_evidence(workspace_id,list_id,domain,evidence_id,result_json) VALUES(?,?,?,?,?)').run(workspaceId,listId,domain,'e-'+domain,JSON.stringify(value));
 evidence('hal.example',kept);
 evidence('lukket.example',{...kept,company:'Lukket ApS',website:'https://lukket.example/',identity:{url:'https://lukket.example/',quote:'Lukket ApS leverer stålkonstruktioner'},locationEvidence:null,commercialFit:null,profileMatches:[]});
 let aiCalls=0;
 f.env.COMPANY_LIST_TEST_SERVICES={generate:async()=>{aiCalls++;return {};},search:async()=>{aiCalls++;return [];},
  read:async url=>({data:{markdown:pageText[url]||'Lukket ApS leverer stålkonstruktioner til byggeri i Danmark.'}}),
  registry:async input=>/Lukket/.test(input.company)?{status:'found',active:false,ownerConfirmed:true,statusLabel:'Under konkurs'}:{status:'found',active:true,ownerConfirmed:true}};
 const call=(body,method='POST',params={})=>app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method,headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil(){}});
 const r=await call({action:'recheck_map',market:'Denmark',limit:5});assert.equal(r.status,200,await r.clone().text());
 const {rechecked}=await r.json(),by=Object.fromEntries(rechecked.map(x=>[x.domain,x]));
 assert.deepEqual([by['hal.example'].verdict,by['hal.example'].proofAt,by['lukket.example'].verdict],['proven','2026-12-20T10:00:00Z','closed']);
 assert.equal(aiCalls,0,'no AI call and no search');
 assert.deepEqual(mapRows(f).map(x=>[x.domain,x.state,x.score]),[['hal.example','graded',84],['lukket.example','refused',null]]);
 assert.equal(JSON.parse(mapRows(f)[1].row_json).check,'register_inactive');
 const summary=await (await call(null,'GET',{market_map:'Denmark'})).json();
 assert.deepEqual(summary.marketMap,{seen:0,read:0,graded:1,refused:1});
 const again=(await (await call({action:'recheck_map',market:'Denmark'})).json()).rechecked;
 assert.deepEqual(again.map(x=>x.domain),['hal.example'],'a company taken out is not rechecked as kept again');
});

test('the ranked view gives companies at or above the chosen score first, then the rest, ten at a time',async t=>{
 const f=await fixture(t);
 const results=Array.from({length:14},(_,i)=>({domain:`firm${String(i).padStart(2,'0')}.example`,company:'Firm '+i,score:60+i*2,checkedAt:'2026-12-20T10:00:00Z'}));
 const rankedList=insertList(f,criteria,state({results,seen:['https://seen.example/'],reviews:[{url:'https://again.example/',company:'Again',check:'identity_not_named',at:'2026-12-20T10:00:00Z'},{url:'https://no.example/',company:'No',check:'commercial_not_supported',at:'2026-12-20T10:00:00Z'}]}),'2026-12-20 10:00:00');
 await backfillMarketMap(f.env,workspaceId);
 // The reason to contact comes from the saved proof of the company, never from anywhere else.
 const proofOf=(domain,value)=>f.DB.raw.prepare('INSERT INTO company_list_evidence(workspace_id,list_id,domain,evidence_id,result_json) VALUES(?,?,?,?,?)').run(workspaceId,rankedList,domain,'e-'+domain,JSON.stringify(value));
 proofOf('firm13.example',{checkedAt:'2026-12-20T10:00:00Z',commercialFit:{url:'https://firm13.example/om',quote:'Vi  bygger\nstålhaller.',reason:'Hall builder.'},
  signalMatches:[{name:'Weak',quote:'Old news.',url:'https://firm13.example/a',score:10},{name:'New project',quote:'Ny hal i maj.',url:'https://firm13.example/nyt',date:'01-12-2026',score:41},{name:'No page',quote:'x',url:'',score:99}]});
 proofOf('firm12.example',{checkedAt:'2026-12-20T10:00:00Z',commercialFit:{url:'javascript:alert(1)',quote:'Bad link.'}});
 const first=await marketMapPage(f.env,workspaceId,'Denmark',{minimumScore:80,profiles:'icp-core+icp-trigger-led'});
 assert.deepEqual(first.companies[0].why,{quote:'Vi bygger stålhaller.',url:'https://firm13.example/om',note:'Hall builder.'});
 assert.deepEqual(first.companies[0].signal,{name:'New project',quote:'Ny hal i maj.',url:'https://firm13.example/nyt',date:'01-12-2026'},'the strongest signal that has a quote and a page');
 assert.deepEqual([first.companies[1].why,first.companies[1].signal,first.companies[2].why],[undefined,undefined,undefined],'no proof with a real page, no reason');
 assert.deepEqual(first.totals,{atOrAbove:4,below:10,retry:1,refused:1,unchecked:1});
 assert.deepEqual(first.companies.map(c=>c.score),[86,84,82,80,78,76,74,72,70,68]);
 assert.deepEqual(first.companies.map(c=>c.meetsScore),[true,true,true,true,false,false,false,false,false,false]);
 assert.deepEqual([first.next,first.companies[0].proofAt,first.companies[0].recheck,first.companies[0].otherProfiles],[10,'2026-12-20T10:00:00Z',null,undefined]);
 const second=await marketMapPage(f.env,workspaceId,'Denmark',{minimumScore:80,offset:first.next});
 assert.deepEqual([second.companies.map(c=>c.score),second.next],[[66,64,62,60],null]);
 const lower=await marketMapPage(f.env,workspaceId,'Denmark',{minimumScore:60,profiles:'icp-core'});
 assert.deepEqual([lower.totals.atOrAbove,lower.totals.below,lower.companies[0].otherProfiles],[14,0,true],'a score given under other profiles is marked');
 assert.deepEqual((await marketMapPage(f.env,workspaceId,'Sweden')).companies,[]);
 const r=await app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,market_map:'Denmark',page:'0',minimum_score:'70'}),{headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN}}),f.env,{waitUntil(){}});
 assert.equal(r.status,200);assert.equal((await r.json()).marketMapPage.totals.atOrAbove,9);
});

// 24 Dec 2026, edgars-latvia: a list's kept companies carry no time, so an older list's refusal "about the company
// itself" replaced the keeps of every later list (53 kept in the map, 72 in the lists; Nordstern refused).
test('a keep without its own time is as new as its list, so an older refusal does not replace it',()=>{
 const criteria={markets:['Denmark'],profiles:[{id:'icp-core'}]};
 const old=marketMapRows('old',criteria,{seen:[],reviews:[{url:'https://builder.example/',status:'needs_evidence',check:'commercial_not_supported',at:'2026-12-13T14:00:00.000Z'}],results:[]});
 const later=marketMapRows('later',criteria,{seen:[],reviews:[{url:'https://other.example/',status:'needs_evidence',check:'identity_not_named',at:'2026-12-23T19:01:00.000Z'}],results:[{domain:'builder.example',company:'Builder',score:84}]});
 const keep=later.find(r=>r.domain==='builder.example');
 assert.equal(keep.at,'2026-12-23T19:01:00.000Z');
 assert.equal(strongerRow(old[0],keep).state,'graded');
 assert.equal(strongerRow(keep,old[0]).state,'graded','whichever list is read first');
 const newerRefusal={...old[0],at:'2026-12-24T08:00:00.000Z'};
 assert.equal(strongerRow(keep,newerRefusal).state,'refused','a newer refusal about the company itself still replaces the keep');
});

// 24 Dec 2026, edgars-latvia: 418 Danish companies stood refused over the proof or an unread page, most read before
// the reader was repaired, and every new list searched the web again instead of going back to them.
test('a new list first gives refused companies one second try: proof and page refusals only, once each',async t=>{
 const f=await fixture(t);
 const at=n=>`2026-12-1${n}T10:00:00Z`;
 await recordMarketMap(f.env,workspaceId,'l1',criteria,state({seen:['https://seen-only.example/'],
  results:[{domain:'kept.example',company:'Kept A/S',score:84,checkedAt:at(2)}],
  reviews:[
   {url:'https://named.example/om',company:'Named A/S',status:'needs_evidence',check:'identity_quote_not_on_page',at:at(2)},
   {url:'https://nameless.example/',status:'needs_evidence',check:'company_or_website_missing',at:at(3)},
   {url:'https://wrong-kind.example/',company:'Wrong ApS',status:'needs_evidence',check:'commercial_not_supported',at:at(3)},
   {url:'https://portal.example/list',status:'needs_evidence',check:'company_or_website_missing',at:at(4)}]}));
 const ownSite=url=>!/portal/.test(url);
 assert.deepEqual(['Denmark','germany','United Kingdom','Atlantis'].map(countryDomain),['dk','de','uk','']);
 assert.deepEqual(await retryCandidates(f.env,workspaceId,{markets:['Sweden']},{ownSite}),[],'another country has none');
 assert.deepEqual(await retryCandidates(f.env,workspaceId,{markets:['Denmark','Sweden']},{ownSite}),[],'a list for several countries takes none');
 const now='2026-12-20T10:00:00.000Z',later='2026-12-21T10:00:00.000Z';
 assert.deepEqual(await retryCandidates(f.env,workspaceId,criteria,{ownSite,now}),['https://named.example/','https://seen-only.example/','https://nameless.example/'],
  'the company named in its refusal first, then a site a search found that no list read; no kept or wrong-kind company, and no page that is not a company site');
 assert.deepEqual(await restingRefusals(f.env,workspaceId,criteria,{now}),[],'nothing rests before a second refusal');
 assert.deepEqual(await retryCandidates(f.env,workspaceId,criteria,{ownSite,now:later}),['https://named.example/','https://seen-only.example/','https://nameless.example/'],
  'a company the list never reached is still in line for the next one');
 await recordMarketMap(f.env,workspaceId,'l2',criteria,state({reviews:[{url:'https://nameless.example/',status:'needs_evidence',check:'company_or_website_missing',at:'2026-12-22T10:00:00Z'},
  {url:'https://seen-only.example/',status:'needs_evidence',check:'identity_not_named',at:'2026-12-22T10:00:00Z'}]}));
 const after='2026-12-23T10:00:00.000Z';
 assert.deepEqual(await retryCandidates(f.env,workspaceId,criteria,{ownSite,now:after}),['https://named.example/','https://seen-only.example/'],
  'refused again on its second try, a company is not handed out a third time; one refused for the first time is');
 assert.deepEqual(await restingRefusals(f.env,workspaceId,criteria,{now:after}),['nameless.example'],'and a new list does not read it');
 assert.deepEqual(await restingRefusals(f.env,workspaceId,{markets:['Sweden']},{now:after}),[],'another country is not touched');
 assert.deepEqual(await restingRefusals(f.env,workspaceId,criteria,{now:'2027-01-25T10:00:00.000Z'}),[],'after 30 days it no longer rests');
 assert.ok((await retryCandidates(f.env,workspaceId,criteria,{ownSite,now:'2027-01-25T10:00:00.000Z'})).includes('https://nameless.example/'),'and gets one more try');
 await recordMarketMap(f.env,workspaceId,'l3',criteria,state({results:[{domain:'named.example',company:'Named A/S',score:83,checkedAt:'2026-12-23T12:00:00Z'}]}));
 const by=Object.fromEntries(mapRows(f).map(r=>[r.domain,r]));
 assert.equal(by['named.example'].state,'graded','a second try that passes is a kept company');
 assert.equal(by['portal.example'].state,'refused');
});

// 24 Dec 2026, edgars-latvia: a paid Danish list spent 85 of its 149 checks on 32 sites that earlier lists had
// already refused (one lead database had been read by nine lists). A later list that finds a refused site again by
// itself and refuses it again has given it its second try.
test('a site that two lists refused rests for 30 days; refusals copied from old lists do not count as a second try',async t=>{
 const f=await fixture(t);
 const refusal=(url,at)=>state({reviews:[{url,status:'needs_evidence',check:'company_or_website_missing',at}]});
 await recordMarketMap(f.env,workspaceId,'a',criteria,refusal('https://database.example/dk','2026-12-12T10:00:00Z'));
 await recordMarketMap(f.env,workspaceId,'a',criteria,refusal('https://database.example/dk','2026-12-12T11:00:00Z'));
 assert.deepEqual(await restingRefusals(f.env,workspaceId,criteria,{now:'2026-12-13T10:00:00.000Z'}),[],'the same list twice is one try');
 await recordMarketMap(f.env,workspaceId,'b',criteria,refusal('https://database.example/firms','2026-12-13T10:00:00Z'),{history:true});
 assert.deepEqual(await restingRefusals(f.env,workspaceId,criteria,{now:'2026-12-14T10:00:00.000Z'}),[],'an old list copied into the map is not a second try');
 await recordMarketMap(f.env,workspaceId,'c',criteria,refusal('https://database.example/firms','2026-12-24T10:00:00Z'));
 assert.deepEqual(await restingRefusals(f.env,workspaceId,criteria,{now:'2026-12-25T10:00:00.000Z'}),['database.example']);
 assert.deepEqual(await retryCandidates(f.env,workspaceId,criteria,{now:'2026-12-25T10:00:00.000Z'}),[]);
});

// 24 Dec 2026, edgars-latvia: 230 reviews in the Danish lists read "Reviewed score N is below the required 80" (LPM
// Production 78, VL Staal 78, Munck 79). Each had passed every proof check and was only written down as rejected, so
// the ranked view said "0 below" while the owner's design asks for "then all the others with lower score".
test('a company graded under the list minimum is a checked company with a score, shown after those at the minimum',async t=>{
 const f=await fixture(t);
 const under=(url,company,score,at)=>({url,company,status:'rejected',reason:`Reviewed score ${score} is below the required 80. icp-core ${score}: Band 70-79: a steel contractor.`,at});
 const rows=marketMapRows('l1',criteria,state({results:[{domain:'kept.example',company:'Kept A/S',score:84,checkedAt:'2026-12-22T10:00:00Z'}],reviews:[
  under('https://under.example/om','Under ApS',78,'2026-12-22T09:00:00Z'),
  under('https://kept.example/','Kept A/S',76,'2026-12-22T09:30:00Z'),
  {url:'https://worded.example/',company:'Worded',status:'rejected',reason:'The reviewer says: Reviewed score 70 is below the required 80.',at:'2026-12-22T09:00:00Z'},
  {url:'https://coded.example/',company:'Coded',status:'rejected',check:'excluded',reason:'Reviewed score 70 is below the required 80.',at:'2026-12-22T09:00:00Z'}]}));
 const by=Object.fromEntries(rows.map(r=>[r.domain,r]));
 assert.deepEqual([by['under.example'].state,by['under.example'].score,by['under.example'].below,by['under.example'].company],['graded',78,80,'Under ApS']);
 assert.equal(by['kept.example'].score,84,'the keep of the same list stands');assert.equal(by['kept.example'].below,undefined);
 assert.equal(by['worded.example'].state,'refused','only the list\'s own sentence counts');
 assert.equal(by['coded.example'].state,'refused','a refusal with its own check is a refusal');
 const keep={state:'graded',score:84,at:'2026-12-20T10:00:00Z'},low={state:'graded',score:78,below:80,at:'2026-12-24T10:00:00Z'};
 assert.equal(strongerRow(keep,low),keep,'a kept company stands over a later grade under a minimum');
 assert.equal(strongerRow(low,keep),keep);
 assert.equal(strongerRow({state:'refused',retry:true,at:'2026-12-25T10:00:00Z'},low),low);
 await recordMarketMap(f.env,workspaceId,'l1',criteria,state({results:[{domain:'kept.example',company:'Kept A/S',score:84,checkedAt:'2026-12-22T10:00:00Z'}],reviews:[under('https://under.example/om','Under ApS',78,'2026-12-22T09:00:00Z')]}));
 const page=await marketMapPage(f.env,workspaceId,'Denmark',{minimumScore:80});
 assert.deepEqual(page.totals,{atOrAbove:1,below:1,retry:0,refused:0,unchecked:0});
 assert.deepEqual(page.companies.map(c=>[c.company,c.score,c.meetsScore,c.proofKept,c.measuredAgainst]),[['Kept A/S',84,true,undefined,undefined],['Under ApS',78,false,false,80]]);
 assert.deepEqual((await marketMapPage(f.env,workspaceId,'Denmark',{minimumScore:70})).totals.atOrAbove,2,'at a chosen match of 70 it counts');
 const rechecked=await recheckMarketMap(f.env,workspaceId,'Denmark',{limit:5,read:async()=>({text:''}),registry:async()=>({status:'unavailable'}),contains:()=>false,now:()=>'2026-12-24T12:00:00.000Z'});
 assert.ok(!rechecked.some(r=>r.domain==='under.example'),'nothing is re-read for a company whose proof was not kept');
 assert.deepEqual(await retryCandidates(f.env,workspaceId,criteria,{}),[],'and it is not queued as a refused company');
});

// Owner, 23 Dec 2026: "first all the companies 80/100 then all the others with lower score based on selected triggers".
// On 24 Dec 2026 no company under the minimum had any saved proof or buying signal, so there was nothing to order by.
test('under the chosen score, companies with the selected buying signals come first and say why',async t=>{
 const f=await fixture(t);
 const under=(name,score,signals)=>({url:`https://${name}.example/`,company:name,status:'rejected',reason:`Reviewed score ${score} is below the required 80.`,at:'2026-12-24T09:00:00Z',
  ...(signals?{proof:{fit:{quote:name+' builds halls.',url:`https://${name}.example/om`,reason:'Hall builder.'},signals}}:{})});
 const signal=(id,score,domain)=>({id,name:id,score,quote:'New '+id+' in May.',url:`https://${domain}.example/nyt`,date:'2026-12-01'});
 await recordMarketMap(f.env,workspaceId,'l1',criteria,state({
  results:[{domain:'top.example',company:'top',score:90,checkedAt:'2026-12-24T09:00:00Z'},{domain:'kept.example',company:'kept',score:82,checkedAt:'2026-12-24T09:00:00Z',signals:[{id:'hiring',score:90}]},
   {domain:'older.example',company:'older',score:66,checkedAt:'2026-12-24T09:00:00Z',signalMatches:[{signalId:'hiring',score:30}]}],
  reviews:[under('plain',79),under('strong',62,[signal('hiring',80,'strong'),signal('other',95,'strong')]),under('weak',70,[signal('hiring',20,'weak')]),under('unasked',75,[signal('other',95,'unasked')])]}));
 const names=async signals=>(await marketMapPage(f.env,workspaceId,'Denmark',{minimumScore:80,signals})).companies.map(c=>c.company);
 assert.deepEqual(await names(undefined),['top','kept','plain','unasked','weak','older','strong'],'without selected signals the score decides, as before');
 assert.deepEqual(await names(['hiring']),['top','kept','strong','older','weak','plain','unasked'],'at or above the score nothing moves');
 assert.deepEqual(await names(["x') OR 1=1 --"]),['top','kept','plain','unasked','weak','older','strong']);
 // The strength set in the profile weighs in, and a signal that is off there is not shown (owner, 25 Dec 2026).
 const ranked=async strengths=>(await marketMapPage(f.env,workspaceId,'Denmark',{minimumScore:80,signals:Object.keys(strengths),strengths})).companies.slice(2).map(c=>c.company+(c.signal?' '+c.signal.name:''));
 assert.deepEqual(await ranked({hiring:9,other:2}),['strong hiring','older','unasked other','weak hiring','plain']);
 assert.deepEqual(await ranked({hiring:2,other:9}),['strong other','unasked other','older','weak hiring','plain']);
 assert.deepEqual(await ranked({hiring:9}),['strong hiring','older','weak hiring','plain','unasked']);
 const page=await marketMapPage(f.env,workspaceId,'Denmark',{minimumScore:80,signals:['hiring']}),by=Object.fromEntries(page.companies.map(c=>[c.company,c]));
 assert.deepEqual(by.strong.why,{quote:'strong builds halls.',url:'https://strong.example/om',note:'Hall builder.'});
 assert.equal(by.strong.signal.name,'hiring','the selected signal is shown, not a stronger one nobody asked for');
 assert.deepEqual([by.strong.proofKept,by.plain.proofKept,by.plain.why],[true,false,undefined]);
 const r=await app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams([['workspace_id',workspaceId],['market_map','Denmark'],['page','0'],['minimum_score','80'],['signal','hiring'],['signal','other'],['strength','hiring:2'],['strength','other:9']]),{headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN}}),f.env,{waitUntil(){}});
 assert.equal((await r.json()).marketMapPage.companies.slice(2,4).map(c=>c.company).join(),'strong,unasked','the route passes the selected signals and their strengths on');
});

test('a page left unread because the backup reader had no credits keeps its second try, once',async t=>{
 const f=await fixture(t),domain='closed-page.example';
 const refusal=(at,extra={})=>state({reviews:[{url:`https://${domain}/`,company:'Closed Page',status:'needs_evidence',check:'unreadable_page',reason:'The page could not be read.',at,...extra}]});
 const offered=now=>retryCandidates(f.env,workspaceId,criteria,{now});
 await recordMarketMap(f.env,workspaceId,'l1',criteria,refusal('2026-12-20T09:00:00.000Z'));
 assert.deepEqual(await offered('2026-12-21T09:00:00.000Z'),[`https://${domain}/`]);
 await recordMarketMap(f.env,workspaceId,'l2',criteria,refusal('2026-12-21T09:05:00.000Z',{backupReader:'no_credits'}));
 assert.deepEqual(await offered('2026-12-22T09:00:00.000Z'),[`https://${domain}/`],'it was not really read, so it is offered again');
 await recordMarketMap(f.env,workspaceId,'l3',criteria,refusal('2026-12-22T09:05:00.000Z',{backupReader:'no_credits'}));
 assert.deepEqual(await offered('2026-12-23T09:00:00.000Z'),[],'the second time it rests like any other');
});

// Lists before 24 Dec 2026 kept three Danish companies twice, each under two web addresses with one register entry.
test('a company saved under two web addresses is shown and counted once; another company with the same number stays',async t=>{
 const f=await fixture(t),row=(domain,company,score,registerKey)=>({domain,company,score,checkedAt:'2026-12-22T10:00:00Z',...(registerKey?{registerKey}:{})});
 await recordMarketMap(f.env,workspaceId,'l1',criteria,state({seen:['https://seen.example/'],results:[row('firm.example','Firm',88,'DK-CVR:1'),row('firm-second.example','Firm',84,'DK-CVR:1'),row('sister.example','Sister',82,'DK-CVR:1'),row('one.example','Same Name',81),row('two.example','Same Name',80)]}));
 const page=await marketMapPage(f.env,workspaceId,'Denmark',{minimumScore:80});
 assert.deepEqual(page.companies.map(c=>c.domain),['firm.example','sister.example','one.example','two.example']);
 assert.deepEqual(page.totals,{atOrAbove:4,below:0,retry:0,refused:0,unchecked:1});
});

test('a company kept without its register entry gets it once from its own saved proof',async t=>{
 const f=await fixture(t),list=insertList(f,criteria,state({results:['own','parent','none'].map((n,i)=>({domain:n+'.example',company:n,score:90-i,checkedAt:'2026-12-23T10:00:00Z'}))}),'2026-12-23T10:00:00Z');
 const proof=(domain,value)=>f.DB.raw.prepare('INSERT INTO company_list_evidence(workspace_id,list_id,domain,evidence_id,result_json) VALUES(?,?,?,?,?)').run(workspaceId,list,domain,'e-'+domain,JSON.stringify({checkedAt:'2026-12-23T10:00:00Z',...value}));
 proof('own.example',{register:{status:'found',registry:'DK-CVR',id:'1',ownerConfirmed:true}});
 proof('parent.example',{register:{status:'found',registry:'DK-CVR',id:'2',ownerConfirmed:false}});
 await backfillMarketMap(f.env,workspaceId);
 const register=domain=>JSON.parse(f.DB.raw.prepare('SELECT row_json FROM company_market_map WHERE domain=?').get(domain).row_json).register;
 assert.deepEqual(['own.example','parent.example','none.example'].map(register),['DK-CVR:1',undefined,undefined]);
 assert.deepEqual(await keptRegisters(f.env,workspaceId,criteria),['DK-CVR:1']);
 // A map that was filled before this step existed gets it on the next call, and only once.
 f.DB.raw.prepare("UPDATE company_market_map SET row_json=json_remove(row_json,'$.register')").run();
 f.DB.raw.prepare("UPDATE company_market_map SET row_json=json_set(row_json,'$.v',4) WHERE json_extract(row_json,'$.v') IS NOT NULL").run();
 assert.equal((await backfillMarketMap(f.env,workspaceId)).skipped,true);assert.equal(register('own.example'),'DK-CVR:1');
 f.DB.raw.prepare("UPDATE company_market_map SET row_json=json_remove(row_json,'$.register')").run();
 await backfillMarketMap(f.env,workspaceId);assert.equal(register('own.example'),undefined);
});
test('sites found outside a list are unread in the map, and change nothing a list has settled',async t=>{
 const f=await fixture(t),call=body=>app.fetch(new Request('https://app.fixture.test/api/company-lists?workspace_id='+workspaceId,{method:'POST',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},body:JSON.stringify(body)}),f.env,{waitUntil(){}});
 await recordMarketMap(f.env,workspaceId,'l1',criteria,state({results:[{domain:'hal.example',company:'Hal A/S',score:84,checkedAt:'2026-12-20T10:00:00Z'}]}));
 const kept=()=>mapRows(f).filter(r=>r.domain==='hal.example').map(r=>[r.state,r.score,JSON.parse(r.row_json).listId]),before=kept(),sites=['hal.example','ny.example','https://www.ny.example/kontakt'];
 assert.deepEqual(await (await call({action:'offer_sites',market:'Denmark',sites})).json(),{added:1,known:1,notCompanies:0});
 assert.deepEqual(kept(),before,'the kept company is untouched');
 assert.deepEqual(mapRows(f).find(r=>r.domain==='ny.example').state,'seen');
 assert.deepEqual(await (await call({action:'offer_sites',market:'Denmark',sites})).json(),{added:0,known:2,notCompanies:0});
 for(const wrong of [{market:'',sites},{market:'Denmark',sites:[]},{market:'Denmark',sites:'ny.example'},{market:'Denmark',sites:Array(501).fill('a.example')}])assert.equal((await call({action:'offer_sites',...wrong})).status,400);
});

// 26 Dec 2026: a paid list of 30 rewrote 60 rows that Apollo or the search engine had given, judged or only seen, and
// none said afterwards who had given it, so the kept companies could not be counted per source.
test('a site keeps the mark of who first gave it when a list reads, keeps or refuses it',async t=>{
 const f=await fixture(t),mark=d=>{const r=JSON.parse(mapRows(f).find(r=>r.domain===d).row_json);return [r.via,Boolean(r.offered)];};
 await offerSites(f.env,workspaceId,'Denmark',['kept.example','refused.example','seen.example'],{via:'apollo',now:'2026-12-25T22:00:00Z'});
 await offerSites(f.env,workspaceId,'Denmark',['town.example'],{now:'2026-12-25T15:00:00Z'});
 await recordMarketMap(f.env,workspaceId,'l1',criteria,state({seen:['https://seen.example/','https://kept.example/','https://refused.example/','https://town.example/','https://own.example/'],
  reviews:[{url:'https://refused.example/',company:'Refused A/S',status:'rejected',check:'excluded',at:'2026-12-26T07:46:00Z'}],
  results:[{domain:'kept.example',company:'Kept A/S',score:84,checkedAt:'2026-12-26T07:47:00Z'},{domain:'town.example',company:'Town A/S',score:82,checkedAt:'2026-12-26T07:47:00Z'}]}));
 assert.deepEqual(['kept.example','refused.example','seen.example'].map(d=>[mapRows(f).find(r=>r.domain===d).state,...mark(d)]),[['graded','apollo',true],['refused','apollo',true],['seen','apollo',true]]);
 assert.deepEqual(mark('town.example'),[undefined,true]);
 assert.deepEqual(mark('own.example'),[undefined,false],'a site the list found itself has no mark');
});
