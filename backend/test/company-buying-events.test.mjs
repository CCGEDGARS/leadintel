import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {recordMarketMap} from '../src/company-market-map.js';
import {nameKey,sameCompanyName,awardQuery,awardEvents,eventDate,wantsContracts,heat,buyingNow,runBuyingEvents,contractStrength} from '../src/company-buying-events.js';
import app from '../src/app.js';
import {profileMain} from './company-list-profile-fixture.mjs';

// Scout program, task 1 (24 Dec 2026): of 162 kept Danish companies 10 had a saved buying signal. The EU's public award
// notices name winners with register numbers. Field shapes below are those TED returned that day; companies are invented.
const NOW=Date.parse('2026-12-24T12:00:00Z');
const notice=(n,over={})=>({'publication-number':n+'-2026','publication-date':'2026-12-16+01:00','notice-title':{dan:'Danmark – Byggearbejde – Ny skole',eng:'Denmark – Construction work – Ny skole'},'buyer-name':{dan:['Prøveby Kommune']},'winner-name':{dan:['Hal A/S']},'winner-identifier':['11111111'],'winner-country':['DNK'],'total-value':127927965,'total-value-cur':['DKK'],'framework-agreement-lot':['none'],...over});
const co=(domain,company,register='')=>({domain,company,register,score:85,signals:[]});
const dk={country:'DK',alpha3:'DNK'};

test('one name in its legal forms is one company, a longer name is another',()=>{
 for(const [a,b] of [['ARKON A/S','Arkon'],['M.J. Hansen A/S','M.J. HANSEN AKTIESELSKAB'],['Muster GmbH & Co. KG','Muster'],['Berg & Søn ApS','BERG & SØN']])assert.equal(nameKey(a),nameKey(b),a);
 for(const [a,b] of [['Arkon A/S','Arkon Fundering A/S'],['Konsortiet Arkon-Miljø','Arkon'],['Ed. Berg AG','Berg A/S']])assert.notEqual(nameKey(a),nameKey(b),a);
 assert.notEqual(nameKey('A/S'),'','a name that is only a legal form is not emptied');
});

test('two stated legal forms are two companies, and a very short name counts only with its form',()=>{
 for(const [a,b] of [['ARKON A/S','Arkon Aktieselskab'],['Arkon','Arkon A/S'],['Muster GmbH & Co. KG','Muster KG'],['ABC KG','ABC GmbH & Co. KG'],['ABC ApS','ABC Anpartsselskab'],['Berg & Søn ApS','BERG & SØN']])assert.equal(sameCompanyName(a,b),true,a+' | '+b);
 for(const [a,b] of [['ABC KG','ABC GmbH'],['ABC','ABC GmbH'],['ABC KG','ABC'],['Arkon A/S','Arkon ApS'],['Muster KG','Muster AG'],['Arkon A/S','Arkon Fundering A/S']])assert.equal(sameCompanyName(a,b),false,a+' | '+b);
 const notice=name=>[{'publication-number':'1-2026','publication-date':'2026-07-31+02:00','winner-name':{deu:[name]},'winner-country':['DEU']}],ours=[{domain:'abc.example',company:'ABC KG'}];
 assert.deepEqual(awardEvents(notice('ABC GmbH'),ours,{country:'DE',alpha3:'DEU'}),{});
 assert.equal(awardEvents(notice('ABC GmbH & Co. KG'),ours,{country:'DE',alpha3:'DEU'})['abc.example'].length,1);
});

test('companies are asked for by register number, by name only without one, and the query cannot be broken by a name',()=>{
 const query=awardQuery([co('a','Hal A/S','DK-CVR:11111111'),co('b','Berg "&) OR x~(" Søn ApS'),co('c','AB')],{...dk,since:'2026-06-27'});
 assert.equal(query,'(winner-identifier IN (11111111 DK11111111) OR ((winner-name~("Berg & OR x Søn")) AND winner-country=DNK)) AND form-type=result AND publication-date>=20260627');
 assert.equal(awardQuery([co('d','Muster GmbH & Co. KG')],{country:'DE',alpha3:'DEU',since:'2026-06-27'}).split(' AND ')[0],'(((winner-name~("Muster"))','no part of a legal form is left in the name');
 assert.equal(awardQuery([co('c','AB')],{...dk,since:'2026-06-27'}),'','nobody to ask for, no request');
});

test('a win counts for the winner itself: same register number, or same full name in the same country',()=>{
 const list=[co('hal.example','Hal A/S','DK-CVR:11111111'),co('berg.example','Bergholt'),co('other.example','Skov A/S','DK-CVR:22222222')];
 const of=(...n)=>awardEvents(n,list,dk);
 assert.deepEqual(of(notice(1)),{'hal.example':[{kind:'contract_award',date:'2026-12-16',title:'Denmark – Construction work – Ny skole',buyer:'Prøveby Kommune',winners:1,url:'https://ted.europa.eu/en/notice/-/detail/1-2026',value:127927965,currency:'DKK',match:'register'}]});
 assert.equal(of(notice(1,{'winner-identifier':['DK 11 11 11 11']}))['hal.example'].length,1,'the number as printed with prefix and spaces');
 assert.deepEqual(of(notice(2,{'winner-name':{dan:['Skov A/S']},'winner-identifier':['99999999']})),{},'a namesake with another number is not our company');
 const byName=notice(3,{'winner-name':{dan:['BERGHOLT A/S']},'winner-identifier':['33333333']});
 assert.equal(of(byName)['berg.example'][0].match,'name');
 assert.deepEqual(of({...byName,'winner-country':['SWE']}),{},'the same name in another country is another company');
 assert.deepEqual(of({...byName,'winner-country':null}),{},'an unknown country proves nothing');
 assert.deepEqual(of({...byName,'winner-name':{dan:['Bergholt Fundering A/S']}}),{});
 assert.deepEqual(of(notice(4,{'publication-date':''}),notice('x')),{},'no date or no notice number, no event');
});

test('several winners, a framework, a repeated round and a missing value are told as they are',()=>{
 const list=[co('hal.example','Hal A/S','DK-CVR:11111111')];
 const [first,second,...more]=awardEvents([
  notice(1,{'winner-name':{dan:['Hal A/S','Skov A/S','Hal A/S']},'winner-identifier':['11111111','22222222'],'framework-agreement-lot':['fa-wo-rc','none'],'total-value':null}),
  notice(2,{'notice-title':{eng:'System'},'publication-date':'2026-11-20Z'}),notice(3,{'notice-title':{eng:'System'},'publication-date':'2026-10-12Z'})],list,dk)['hal.example'];
 assert.deepEqual([first.winners,first.framework,'value' in first],[2,true,false]);
 assert.deepEqual([second.date,more.length],['2026-11-20',0],'the newest round stands for the purchase');
});

test('dates printed the way pages print them are read; anything else gives no date',()=>{
 assert.deepEqual(['20. november 2026','09.12.2026','01-12-2026','2026-12-01','soon',null].map(eventDate),['2026-11-20','2026-12-09','2026-12-01','2026-12-01','','']);
});

test('fresh beats old, an order beats a place on a framework, and two kinds of event beat one',()=>{
 const win=(date,over={})=>({kind:'contract_award',date,...over}),signal={kind:'signal:hiring',date:'2026-12-20',strength:80};
 assert.ok(heat([win('2026-12-20')],NOW)>heat([win('2026-10-20')],NOW));
 assert.ok(heat([win('2026-10-20')],NOW)>heat([win('2026-07-20')],NOW));
 assert.ok(heat([win('2026-12-20')],NOW)>heat([win('2026-12-20',{framework:true})],NOW));
 assert.ok(heat([win('2026-12-20'),signal],NOW)>heat([win('2026-12-20')],NOW));
 assert.equal(heat([win('2026-12-20'),win('2026-12-18')],NOW),heat([win('2026-12-20')],NOW),'two notices of one kind are one kind of signal');
});

// Owner, 25 Dec 2026: "scout must implement and obey these settings". Until then a contract win counted 100, a job advert
// 72 and a headline 68 for everybody, whatever strength the profile gave the signal.
test('the strength set in the profile decides which kind of event comes first',()=>{
 const date='2026-12-20',win=weight=>[{kind:'contract_award',date,weight}],job=weight=>[{kind:'signal:hiring',date,strength:100,weight}];
 assert.ok(heat(job(9),NOW)>heat(win(5),NOW));assert.ok(heat(win(9),NOW)>heat(job(5),NOW));
 assert.equal(heat(job(7),NOW),heat(win(7),NOW),'with the same strength no kind goes first');
 const tender={name:'Tender activity',weight:3},halls={name:'New hall projects',weight:9};
 assert.equal(contractStrength([tender,halls]),3,'the signal about tenders answers for a contract, not the one about halls');
 assert.equal(contractStrength([halls,{name:'Hiring',weight:10}]),9);
});

test('a changed strength changes the order of the hot list at once, and a signal switched off gives nothing',async t=>{
 const f=await fixture(t),fetch=answering([notice(1)]);
 f.DB.raw.prepare("INSERT INTO company_own_pages(workspace_id,domain,next_at,row_json) VALUES(?,'quiet.example','2027-01-01',?)").run(workspaceId,JSON.stringify({status:'read',at:'2026-12-24T10:00:00Z',news:[],jobs:[{title:'Svejser søges',url:'https://quiet.example/job',since:'2026-12-20'}]}));
 const order=async(tender,hiring)=>{
  const main={market:{signals:[{id:'tender',name:'Tender or procurement activity',active:tender>0,weight:tender},{id:'hiring',name:'Workforce shortages',active:hiring>0,weight:hiring,keywords:'svejser'}]}};
  return (await buyingNow(f.env,workspaceId,'Denmark',{signals:globalThis.LeadIntelCompanyLists.options(main).signals.filter(s=>s.kind!=='lookalike'),now:NOW,fetch})).companies.map(c=>c.domain+' '+c.events[0].weight);
 };
 assert.deepEqual(await order(9,4),['hal.example 9','quiet.example 4']);
 assert.deepEqual(await order(4,9),['quiet.example 9','hal.example 4']);
 assert.deepEqual(await order(9,0),['hal.example 9']);assert.deepEqual(await order(0,9),['quiet.example 9']);
});

async function fixture(t,signals=[{id:'tender',name:'Tender or procurement activity',active:true,keywords:'udbud'},{id:'hiring',name:'Engineering hiring',active:true,keywords:'engineers'}]){
 const f=await buyerJobsFixture(t),main=profileMain();main.market.signals=signals;f.payload.main={...f.payload.main,...main};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 await recordMarketMap(f.env,workspaceId,'l1',{name:'L',markets:['Denmark'],profiles:[{id:'icp-core'}]},{seen:[],reviews:[],results:[
  {domain:'hal.example',company:'Hal A/S',score:85,checkedAt:'2026-12-20T10:00:00Z',registerKey:'DK-CVR:11111111'},
  {domain:'hal-group.example',company:'Hal',score:82,checkedAt:'2026-12-20T10:00:00Z',registerKey:'DK-CVR:11111111'},
  {domain:'quiet.example',company:'Stille A/S',score:95,checkedAt:'2026-12-20T10:00:00Z'},
  {domain:'low.example',company:'Lav A/S',score:62,checkedAt:'2026-12-20T10:00:00Z',registerKey:'DK-CVR:44444444'}]});
 return f;
}
const answering=(notices,asked=[])=>async(url,init)=>{asked.push(JSON.parse(init.body));return Response.json({notices,totalNoticeCount:notices.length});};
const chosen=[{id:'tender',name:'Tender or procurement activity'}];

test('the hot list holds only kept companies with an event, is saved for a day, and keeps its last answer when the site is silent',async t=>{
 const f=await fixture(t),asked=[],fetch=answering([notice(1),notice(2,{'winner-identifier':['44444444'],'winner-name':{dan:['Lav A/S']}})],asked);
 const first=await buyingNow(f.env,workspaceId,'Denmark',{signals:chosen,now:NOW,fetch});
 assert.deepEqual([first.kept,first.withEvent,first.contracts.status],[3,1,'checked']);
 assert.deepEqual(first.companies.map(c=>[c.domain,c.events[0].match]),[['hal.example','register']],'one company under two addresses is called once');
 assert.equal(asked.length,1);assert.ok(asked[0].limit<=250&&!asked[0].query.includes('44444444'),'a company under the asked score is not looked up');
 await buyingNow(f.env,workspaceId,'Denmark',{signals:chosen,now:NOW+36e5,fetch});
 assert.equal(asked.length,1,'the same day is not asked again');
 const silent=async()=>{throw new Error('down');};
 const later=await buyingNow(f.env,workspaceId,'Denmark',{signals:chosen,now:NOW+2*864e5,fetch:silent});
 assert.deepEqual([later.contracts.status,later.withEvent,later.contracts.checkedAt],['unreachable',1,'2026-12-24T12:00:00.000Z']);
 const none=await buyingNow(f.env,workspaceId,'Denmark',{minimumScore:60,signals:chosen,now:NOW+200*864e5,fetch:silent});
 assert.equal(none.withEvent,0,'an event older than the window is not shown as current');
 const meter=f.DB.raw.prepare('SELECT records_bytes b FROM workspace_storage_accounts WHERE workspace_id=?').get(workspaceId).b;
 f.DB.raw.prepare('DELETE FROM company_buying_events WHERE workspace_id=?').run(workspaceId);
 assert.ok(f.DB.raw.prepare('SELECT records_bytes b FROM workspace_storage_accounts WHERE workspace_id=?').get(workspaceId).b<meter,'its size counts toward the workspace');
});

test('contracts are read only when the profile asks for them, and an uncovered country says so',async t=>{
 const f=await fixture(t);const never=async()=>assert.fail('no request expected');
 assert.equal(wantsContracts([{name:'Insolvency proceedings opened',keywords:['konkurs']}]),false);
 assert.equal((await buyingNow(f.env,workspaceId,'Denmark',{signals:[{id:'hiring',name:'Engineering hiring'}],now:NOW,fetch:never})).contracts.status,'not_selected');
 await recordMarketMap(f.env,workspaceId,'l2',{name:'L',markets:['United States'],profiles:[]},{seen:[],reviews:[],results:[{domain:'us.example',company:'US Inc',score:90,checkedAt:'2026-12-20T10:00:00Z'}]});
 assert.equal((await buyingNow(f.env,workspaceId,'United States',{signals:chosen,now:NOW,fetch:never})).contracts.status,'unsupported');
 assert.equal((await buyingNow(f.env,'another-workspace','Denmark',{signals:chosen,now:NOW,fetch:never})).contracts.status,'no_companies','another workspace sees nothing');
});

test('the route answers a signed-in member with the profile\'s own signals',async t=>{
 const f=await fixture(t),asked=[];f.env.COMPANY_LIST_TEST_SERVICES={awards:answering([notice(1,{'publication-date':new Date().toISOString()})],asked)};
 const get=(params,token)=>app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,buying_now:'Denmark',...params}),{headers:{Cookie:'leadintel_session='+token}}),f.env,{waitUntil(){}});
 const r=await get({},f.users.owner.token);assert.equal(r.status,200,await r.clone().text());
 assert.deepEqual((await r.json()).buyingNow.companies.map(c=>c.domain),['hal.example']);
 assert.equal((await (await get({signal:'hiring'},f.users.owner.token)).json()).buyingNow.contracts.status,'not_selected');
 assert.equal((await get({},'nobody')).status,403);
 assert.equal(asked.length,1);
});

const usedList=f=>f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,input_json,state_json,status) VALUES('l1',?,?,'s','{}','{}','complete')").run(workspaceId,f.users.owner.id);
test('the hourly run asks once a day, only where the profile wants contracts and a list is in use',async t=>{
 const now=Date.now(),asked=[],fetch=answering([notice(1,{'publication-date':new Date(now).toISOString()})],asked);
 const f=await fixture(t),row=()=>JSON.parse(f.DB.raw.prepare("SELECT row_json FROM company_buying_events WHERE workspace_id=?").get(workspaceId)?.row_json||'null');
 assert.equal((await runBuyingEvents(f.env,{now,fetch})).due,0,'a workspace without a recent list is left alone');
 usedList(f);
 assert.deepEqual(await runBuyingEvents(f.env,{now,fetch}),{status:'completed',due:1,checked:1});
 assert.deepEqual(Object.keys(row().events).sort(),['hal-group.example','hal.example']);
 assert.equal((await runBuyingEvents(f.env,{now:now+36e5,fetch})).due,0);
 assert.equal((await buyingNow(f.env,workspaceId,'Denmark',{signals:chosen,now:now+36e5,fetch})).withEvent,1);
 assert.equal(asked.length,1,'the page uses the answer that is already there');
 assert.equal((await runBuyingEvents(f.env,{now:now+864e5+6e4,fetch})).checked,1);assert.equal(asked.length,2);
});

test('a profile without contract signals costs no request, and choosing one later is answered at once',async t=>{
 const now=Date.now(),asked=[],fetch=answering([notice(1,{'publication-date':new Date(now).toISOString()})],asked);
 const f=await fixture(t,[{id:'hiring',name:'Engineering hiring',active:true,keywords:'engineers'}]);
 usedList(f);
 assert.equal((await runBuyingEvents(f.env,{now,fetch})).not_selected,1);
 assert.equal((await runBuyingEvents(f.env,{now:now+36e5,fetch})).due,0,'the profile is not read again every hour');
 assert.equal(asked.length,0);
 assert.equal((await buyingNow(f.env,workspaceId,'Denmark',{signals:chosen,now:now+6e4,fetch})).contracts.status,'checked');
 assert.equal(asked.length,1);
});

test('the award site is asked one request at a time, a refused one once more, and an incomplete answer is asked again the next hour',async t=>{
 const now=Date.now(),f=await fixture(t);usedList(f);
 await recordMarketMap(f.env,workspaceId,'l3',{name:'L',markets:['Denmark'],profiles:[]},{seen:[],reviews:[],results:Array.from({length:110},(_,i)=>({domain:'c'+i+'.example',company:'Company '+i+' A/S',score:81,checkedAt:'2026-12-20T10:00:00Z',registerKey:'DK-CVR:'+(20000000+i)}))});
 let open=0,most=0,calls=0,refuse=()=>false;
 const fetch=async(url,init)=>{open++;most=Math.max(most,open);const n=++calls;await new Promise(r=>setTimeout(r,1));open--;if(refuse(n))return new Response('busy',{status:429,headers:{'Retry-After':'60'}});return Response.json({notices:JSON.parse(init.body).query.includes('11111111')?[notice(1,{'publication-date':new Date(now).toISOString()})]:[],totalNoticeCount:0});};
 const waits=[],pause=async ms=>{waits.push(ms);},run=at=>runBuyingEvents(f.env,{now:at,fetch,pause}),saved=()=>JSON.parse(f.DB.raw.prepare('SELECT row_json FROM company_buying_events WHERE workspace_id=?').get(workspaceId).row_json);
 refuse=n=>n===1;
 assert.equal((await run(now)).checked,1);
 assert.deepEqual([most,calls,waits],[1,4,[3000]],'three requests, and the refused one again after the wait the site names');
 calls=0;refuse=n=>n>=2;
 const partial=await run(now+25*36e5);
 assert.deepEqual([partial.status,partial.partial],['partial',1]);assert.equal(saved().problem,'HTTP 429 busy');
 refuse=()=>false;
 assert.equal((await run(now+26*36e5)).checked,1,'not a day later');assert.equal(saved().problem,undefined);
});

// 25 Dec 2026: the first live run was "completed" in seven seconds and had saved nothing, and no record said why.
test('a run without any answer says so, keeps what was known, and is tried again the next hour',async t=>{
 const now=Date.now(),f=await fixture(t);usedList(f);
 const saved=()=>JSON.parse(f.DB.raw.prepare('SELECT row_json FROM company_buying_events WHERE workspace_id=?').get(workspaceId).row_json);
 const options=at=>({now:at,fetch:async()=>new Response('quota',{status:429}),pause:async()=>{}});
 assert.deepEqual(await runBuyingEvents(f.env,options(now)),{status:'partial',due:1,unreachable:1});
 assert.deepEqual([saved().status,saved().problem,saved().checkedAt],['unreachable','HTTP 429 quota',undefined]);
 const never=async()=>assert.fail('asked a minute ago');
 assert.equal((await buyingNow(f.env,workspaceId,'Denmark',{signals:chosen,now:now+6e4,fetch:never})).contracts.status,'unreachable');
 const fetch=answering([notice(1,{'publication-date':new Date(now).toISOString()})],[]);
 assert.equal((await runBuyingEvents(f.env,{now:now+36e5,fetch})).checked,1);
 assert.equal((await runBuyingEvents(f.env,options(now+25*36e5))).unreachable,1);
 assert.deepEqual([saved().status,saved().checkedAt,Object.keys(saved().events).length],['unreachable',new Date(now+36e5).toISOString(),2]);
});
