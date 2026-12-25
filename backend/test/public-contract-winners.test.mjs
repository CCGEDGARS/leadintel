import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {readCompanyList,runCompanyListJobs} from '../src/company-lists.js';
import {recordMarketMap} from '../src/company-market-map.js';
import {contractQuery,contractTrades,contractWinnerSites,winnerSites,winnersInOrder,CONTRACT_WINNERS} from '../src/public-contract-winners.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';
import '../../customer/target-criteria.js';

// The shapes are TED's own answers of 24 Dec 2026; names and addresses are made up.
const notice=(site,extra={})=>({'publication-number':'1-2026','main-classification-proc':['45214100'],'winner-name':{dan:['Nordbyg A/S']},'winner-country':['DNK'],'winner-email':['info@nordbyg.example'],
 'buyer-internet-address':['https://www.byen.example/'],'buyer-email':['udbud@byen.example'],...(site?{'winner-internet-address':[].concat(site)}:{}),...extra});
const sites=(rows,trades=['45'])=>winnerSites(rows,{alpha3:'DNK',trades});

test('a notice gives the sites of its winners, the newest first and each once',()=>{
 assert.deepEqual(sites([notice('www.first.example'),notice(['https://second.example/kontakt/','http://www.first.example/'])]),['first.example','second.example']);
});
test('a notice about another trade, winners from several countries and the buyer’s own site are left out',()=>{
 assert.deepEqual(sites([notice('adviser.example',{'main-classification-proc':['71311000']}),notice('mixed.example',{'winner-country':['DNK','SWE']}),notice('foreign.example',{'winner-country':['DEU']}),notice('https://byen.example/')]),[]);
});
test('without a website the e-mail address names the company only when it carries its name',()=>{
 assert.deepEqual(sites([notice(''),notice('',{'winner-email':['nordbyg@mailprovider.example']}),notice('',{'winner-email':null})]),['nordbyg.example']);
});
test('winners in a chosen trade or of a whole project come first, one trade in turn, and those only the broad code covers last',()=>{
 const won=(site,code)=>notice(site+'.example',{'main-classification-proc':[code]}),trades=contractTrades(['41','43','25']);
 assert.deepEqual(sites([won('painter','45442100'),won('school1','45214200'),won('school2','45214200'),won('floor','45432100'),won('steel','45223210'),won('whole','45000000'),won('station','45200000'),won('school1','45400000')],trades),
  ['school1.example','steel.example','whole.example','school2.example','station.example','painter.example','floor.example']);
 // One broad trade alone has nothing to put last.
 assert.deepEqual(sites([won('painter','45442100'),won('school','45214200')],['45']),['painter.example','school.example']);
});
test('a trade whose winners became companies here is read more often than one whose winners did not',()=>{
 const group=(trade,n)=>[trade,new Set(Array.from({length:n},(_,i)=>trade+'-'+i+'.example'))],groups=[new Map([group('38',12),group('45',12),group('71',12),['rest',new Set(['rest.example'])]])];
 const met=new Map([...[0,1,2,3].map(i=>['38-'+i+'.example',false]),...[0,1,2].map(i=>['45-'+i+'.example',true]),['45-3.example',false],['71-0.example',null]]);
 const {sites,trades}=winnersInOrder({groups},met),count=trade=>sites.slice(0,12).filter(site=>site.startsWith(trade)).length;
 assert.deepEqual([count('45'),count('71'),count('38')],[6,5,1]);
 assert.deepEqual(trades['38'],{kept:0,read:4,unread:8});
 assert.deepEqual(trades['71'],{kept:0,read:0,unread:11},'met but not judged says nothing about the trade');
 assert.equal(sites.at(-1),'rest.example');
 assert.equal(sites.length,8+8+11+1,'every unread site is still offered, and none that was met');
 // Nothing known: the plain order, one trade in turn.
 assert.deepEqual(winnersInOrder({groups},new Map()).sites.slice(0,4),['38-0.example','45-0.example','71-0.example','38-1.example']);
});
test('every kind of seller has trades of its own and unknown industries have none',()=>{
 assert.deepEqual(contractTrades(['41','43']),['4521','45']);
 assert.deepEqual(contractTrades(['69']),['791','792']);
 assert.deepEqual(contractTrades(['46','99']),[]);
 for(const {code} of globalThis.LeadIntelTargetCriteria.DIVISIONS)for(const trade of contractTrades([code]))assert.match(trade,/^\d{2,5}$/);
 assert.equal(contractQuery('DNK',['45','791'],'2025-12-24'),'winner-country=DNK AND classification-cpv IN (45000000 79100000) AND form-type=result AND publication-date>=20251224 SORT BY publication-number DESC');
});
test('no industries or a country without TED asks nothing, and no answer is said as such',async()=>{
 let asked=0;const fetch=async()=>{asked++;return new Response('busy',{status:503});};
 assert.equal((await contractWinnerSites({markets:['Denmark'],target:{industries:[]}},{fetch})).status,'not_run');
 assert.equal((await contractWinnerSites({markets:['United States'],target:{industries:['41']}},{fetch})).status,'not_run');
 assert.equal(asked,0);
 assert.deepEqual(await contractWinnerSites({markets:['Denmark'],target:{industries:['41']}},{fetch,pause:async()=>{}}),{status:'unreachable',sites:[],problem:'HTTP 503 busy'});
 assert.equal(asked,3,'asked three times, then left');
});
test('pages are asked one after the other, a page refused for the moment again after the wait TED names, and a short page is the last',async()=>{
 const full=Array.from({length:250},(_,i)=>notice('www.firm'+i+'.example')),waits=[],pages=[];let open=0,refused=false;
 const fetch=async(_url,init)=>{
  assert.equal(++open,1,'one request at a time');await new Promise(done=>setImmediate(done));open--;
  const {page}=JSON.parse(init.body);pages.push(page);
  if(page===2&&!refused){refused=true;return new Response('',{status:429,headers:{'Retry-After':'2'}});}
  return Response.json({notices:page===1?full:[notice('www.last.example')]});
 };
 const found=await contractWinnerSites({markets:['Denmark'],target:{industries:['41']}},{fetch,pause:async ms=>{waits.push(ms);}});
 assert.deepEqual([found.status,found.sites.length,found.sites.at(-1),pages,waits],['checked',251,'last.example',[1,2,2],[2000]]);
});
test('a refusal that is not for the moment is final and what was read before it is kept',async()=>{
 const full=Array.from({length:250},(_,i)=>notice('www.firm'+i+'.example')),pages=[];
 const fetch=async(_url,init)=>{const {page}=JSON.parse(init.body);pages.push(page);return page===1?Response.json({notices:full}):new Response('no',{status:403});};
 const found=await contractWinnerSites({markets:['Denmark'],target:{industries:['41']}},{fetch,pause:async()=>{throw Error('no wait');}});
 assert.deepEqual([found.status,found.sites.length,found.problem,pages],['partial',250,'HTTP 403 no',[1,2]]);
});

test('a list reads unmet contract winners through its ordinary checks, before second tries, and counts what they gave',async t=>{
 const f=await buyerJobsFixture(t),base=profileServices({count:0}),reads=[],asked=[];
 f.payload.main={...f.payload.main,...profileMain()};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{COMPANY_LIST_LANES:1,SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId});
 await recordMarketMap(f.env,workspaceId,'earlier',{markets:['Sweden'],profiles:[{id:'icp-core'}]},{seen:[],results:[],reviews:[
  {url:'https://factory1.example/',company:'Factory1',status:'rejected',check:'commercial_not_supported',reason:'Another trade',at:'2026-12-13T10:00:00Z'},
  {url:'https://factory2.example/',company:'Factory2',status:'needs_evidence',check:'identity_page_not_read',at:'2026-12-13T10:00:00Z'}]});
 // Factory4 looks more like the companies kept here (company-site-kinds.js), so it is read before Factory3.
 f.DB.raw.prepare("INSERT INTO company_site_kinds(workspace_id,market,row_json) VALUES(?,'sweden',?)").run(workspaceId,JSON.stringify({definition:'icp-core',model:{},learned:{},sites:{'factory3.example':{s:-1},'factory4.example':{s:1},'factory5.example':{s:2},'factory6.example':{s:-2}}}));
 const won=['factory1','factory3','factory4'].map(name=>notice('www.'+name+'.example',{'main-classification-proc':['42000000'],'winner-country':['SWE']}));
 f.env.COMPANY_LIST_TEST_SERVICES={...base,registry:async({company})=>({status:'found',id:company,industry:{code:'280000'}}),
  generate:p=>p.stage==='plan'?{queries:[]}:base.generate(p),search:async()=>[],read:async u=>{reads.push(u);return base.read(u);},
  contractNotices:async(url,init)=>{asked.push(JSON.parse(init.body));return Response.json({totalNoticeCount:3,notices:asked.length===1?won:[]});}};
 const send=(params={},body,waits=[])=>app.fetch(new Request(f.env.APP_ORIGIN+'/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil:p=>waits.push(p)});
 // Two sites found outside a list: the one that looks like the kept companies is read with the winners.
 const offered=await (await send({},{action:'offer_sites',market:'Sweden',sites:['https://www.factory5.example/om-os','factory6.example','factory1.example','http://localhost/','']})).json();
 assert.deepEqual(offered,{added:2,known:1,notCompanies:0});
 const {options}=await (await send({options:'1'})).json(),waits=[];
 const reply=await send({},{action:'start',name:'Winners',count:4,budget:200,minimumScore:80,target:{industries:['28']},profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Sweden'],contextFingerprint:options.contextFingerprint},waits);
 assert.ok(reply.ok,JSON.stringify(await reply.clone().json()));
 const {list:{id}}=await reply.json();await Promise.all(waits);
 let list;const noop=async()=>{};
 for(let i=0;i<40;i++){
  const jobs=[];
  await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>jobs.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});
  await Promise.all(jobs);list=await readCompanyList(f.env,workspaceId,id);
  if(['complete','incomplete'].includes(list.status))break;
 }
 const state=JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);
 assert.match(asked[0].query,/^winner-country=SWE AND classification-cpv IN \(42000000 43000000\)/);
 assert.deepEqual(state.results.map(r=>r.company).sort(),['Factory2','Factory3','Factory4','Factory5']);
 assert.ok(!reads.some(u=>/factory1/.test(u)),'a winner an earlier list refused for what it is, is not read');
 const first=name=>reads.findIndex(u=>u.includes(name));
 assert.ok(first('factory5')>=0&&first('factory5')<first('factory4'),'a site found elsewhere takes its place by kind: '+reads);
 assert.ok(first('factory4')<first('factory3'),'the likest first: '+reads);
 assert.ok(first('factory3')<first('factory2')&&first('factory4')<first('factory2'),'unread winners come before a second try: '+reads);
 assert.deepEqual(state.searchYield[0],{source:'public_contracts',query:CONTRACT_WINNERS,found:3,unseen:2,kept:2});
});
