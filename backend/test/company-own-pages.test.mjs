import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {recordMarketMap} from '../src/company-market-map.js';
import {buyingNow} from '../src/company-buying-events.js';
import {ownPageLinks,openPositions,datedHeadlines,robotsAllow,readOwnPages,runOwnPages,titleNames,ownPageEvents} from '../src/company-own-pages.js';
import {profileMain} from './company-list-profile-fixture.mjs';

// Scout program, task 1, step 4 (24 Dec 2026). Page shapes are those of 59 real Danish job and news pages read that
// day; companies and texts are invented.
const NOW=Date.parse('2026-12-24T12:00:00Z'),D='hal.example',at=path=>'https://'+D+path;
const page=(path,markdown)=>({url:at(path),markdown});
const home=page('/',`[Om os](${at('/om')})\n[Job](${at('/job')})\n[Bliv lærling](${at('/job/laerling')})\n[Nyheder](${at('/nyheder')})\n[Læs den store nyhed om vores nye og meget lange projekt i havnen](${at('/nyheder/havnen')})\n[Presse hos avisen](https://avis.example/presse)`);
const WORKERS={id:'w',name:'Workforce shortages',keywords:'svejser, smed, CNC-operatør, bemanding, ubesatte stillinger'},PROJECT={id:'p',name:'New industrial project or production contract',keywords:''},HALL={id:'h',name:'Facility expansion',keywords:'udvidelse'};

test('the start page leads to the company\'s own job and news overview, never to another host',()=>{
 assert.deepEqual(ownPageLinks(home,D),{jobs:at('/job'),news:at('/nyheder'),board:''});
 assert.deepEqual(ownPageLinks(page('/',`[Ledige stillinger](https://hal.board.example/list)\n[Projekter](${at('/projekter')})`),D),{jobs:'',news:'',board:'hal.board.example'});
 assert.deepEqual(ownPageLinks(page('/',`[Lærling og elev](${at('/job/laerling')})\n[Karriere som pdf](${at('/karriere.pdf')})`),D).jobs,'');
});

test('open positions are read from headings, adverts and "is sought" lines; menus, trainees and appeals are not positions',()=>{
 const titles=md=>openPositions(page('/job',md),home,D).map(j=>j.title);
 assert.deepEqual(titles(`# Job\nSmede og svejsere søges\nVi søger en CNC-operatør:\nVi søger\nVi søger også følgende\nVi søger nye kolleger\nSmedelærling søges\nMontør søges (besat)`),['Smede og svejsere søges','Vi søger en CNC-operatør']);
 assert.deepEqual(titles(`[Om os](${at('/om')})\n[Projektleder, stål](${at('/job/projektleder')})\n[Kontorelev](${at('/job/kontorelev')})\n[Læs mere](${at('/job/projektleder')})\n[English](${at('/job/en')})`),['Projektleder, stål']);
 assert.deepEqual(titles('## Montører\nSe opslag\n## Vores værdier\nVi passer på hinanden'),['Montører']);
 assert.deepEqual(titles('[**Receptionist til Hal** Lokation: Aalborg Ansøgningsfrist: Snarest muligt Trives du](https://board.example/1)\n[**Send uopfordret ansøgning** Ansøgningsfrist: Løbende](https://board.example/2)'),['Receptionist til Hal']);
});

test('headlines carry the date printed with them, above, below, inside the link or in the address; undated or old ones are left out',()=>{
 const news=md=>datedHeadlines(page('/nyheder',md),D,NOW).map(n=>[n.date,n.title]);
 assert.deepEqual(news(`01-12-2026\n[Rejsegilde på ny hal i Vejle](${at('/n/1')})\n03-11-2026\n[Første spadestik i Horsens](${at('/n/2')})`),[['2026-12-01','Rejsegilde på ny hal i Vejle'],['2026-11-03','Første spadestik i Horsens']]);
 assert.deepEqual(news(`### Rejsegilde på ny hal i Vejle\n1. december 2026\n### Første spadestik i Horsens\n3. november 2026`),[['2026-12-01','Rejsegilde på ny hal i Vejle'],['2026-11-03','Første spadestik i Horsens']]);
 assert.deepEqual(news(`[**Ny hal til kunde i Vejle** 01.12.2026 Endnu en ny byggeleder er startet](${at('/n/1')})`),[['2026-12-01','Ny hal til kunde i Vejle']],'the teaser is not the headline');
 assert.deepEqual(news(`[Første spadestik i Horsens](${at('/2026/11/03/spadestik')})`),[['2026-11-03','Første spadestik i Horsens']]);
 assert.deepEqual(news(`[Første spadestik i Horsens](${at('/n/2')})\n01-12-2025\n[Rejsegilde på gammel hal](${at('/n/3')})\n01-12-2027\n[Rejsegilde i fremtiden](${at('/n/4')})`),[]);
});

test('robots.txt is followed: the longest rule wins, a group for LeadIntel beats the general one',()=>{
 const txt='User-agent: *\nDisallow: /job\nAllow: /job/ledige\n\nUser-agent: BadBot\nDisallow: /';
 assert.deepEqual(['/','/job','/job/ledige-stillinger','/nyheder'].map(p=>robotsAllow(txt,at(p))),[true,false,true,true]);
 assert.equal(robotsAllow('User-agent: *\nDisallow: /\n\nUser-agent: LeadIntel\nDisallow:',at('/job')),true);
 assert.equal(robotsAllow('User-agent: *\nDisallow: /*.php$',at('/a.php')),false);
 assert.equal(robotsAllow('',at('/job')),true);
});

const site=(pages,asked=[])=>async url=>{asked.push(url);const v=pages[url];if(typeof v==='number')throw Object.assign(new Error('HTTP '+v),{status:v});if(v===undefined)throw Object.assign(new Error('HTTP 404'),{status:404});return {markdown:v,metadata:{url}};};
const none=async()=>'';
const pages={[at('/')]:home.markdown,[at('/job')]:`Vi passer på hinanden\n[Se ledige stillinger](${at('/job/ledige')})`,[at('/job/ledige')]:'Svejser søges',[at('/nyheder')]:`01-12-2026\n[Hal A/S skal bygge ny fabrik i Vejle](${at('/n/1')})`};

test('one company costs at most four pages, and a position keeps the first day it was seen',async()=>{
 const asked=[],row=await readOwnPages(D,{now:NOW,robots:none,read:site(pages,asked)});
 assert.equal(row.status,'read');assert.deepEqual(asked,[at('/'),at('/job'),at('/job/ledige'),at('/nyheder')]);
 assert.deepEqual(row.jobs,[{title:'Svejser søges',url:at('/job/ledige'),since:'2026-12-24'}]);assert.equal(row.news[0].date,'2026-12-01');
 const later=await readOwnPages(D,{now:NOW+7*864e5,old:row,robots:none,read:site(pages)});
 assert.equal(later.jobs[0].since,'2026-12-24');
});

test('a site that refuses is left alone, a silent one keeps last week\'s answer, a site without such pages says so',async()=>{
 const asked=[];assert.equal((await readOwnPages(D,{now:NOW,robots:none,read:site({[at('/')]:403},asked)})).status,'refused');assert.equal(asked.length,1);
 const closed=[];assert.equal((await readOwnPages(D,{now:NOW,robots:async()=>'User-agent: *\nDisallow: /',read:site(pages,closed)})).status,'refused');assert.equal(closed.length,0,'robots.txt says no, no page is opened');
 const old={status:'read',at:'2026-12-17T12:00:00.000Z',jobs:[{title:'Smed søges',url:at('/job'),since:'2026-12-01'}],news:[]};
 const stale=await readOwnPages(D,{now:NOW,old,robots:none,read:site({[at('/')]:500})});
 assert.deepEqual([stale.status,stale.at,stale.jobs.length],['stale',old.at,1]);
 assert.equal((await readOwnPages(D,{now:NOW,robots:none,read:site({[at('/')]:'Velkommen'})})).status,'no_pages');
});

test('the customer\'s own words decide which position is a signal, in the forms a title uses',()=>{
 for(const [title,word] of [['Smede søges','smed'],['Klejnsmed til Vejle','smed'],['Svejsere til aftenhold','svejser'],['CNC-operatører søges','CNC-operatør']])assert.ok(titleNames(title,word),title);
 for(const [title,word] of [['Smedearbejde i Vejle','smed'],['Receptionist til Vejle Smed','smed'],['Projektleder','svejser']])assert.ok(!titleNames(title,word,'Vejle Smed A/S'),title);
 const row={status:'read',at:'2026-12-24T10:00:00Z',news:[],jobs:['Svejser søges','Rørsvejser søges','Smed søges','Receptionist søges'].map(title=>({title,url:at('/job'),since:'2026-12-20'}))};
 assert.deepEqual(ownPageEvents(row,[WORKERS]).map(e=>e.quote),['Svejser søges','Smed søges'],'one line per kind of worker');
 assert.deepEqual(ownPageEvents(row,[{id:'l',name:'Hiring',keywords:'receptionist'}]).map(e=>e.quote),['Receptionist søges'],'another trade, its own words');
 assert.deepEqual(ownPageEvents(row,[PROJECT]),[],'a signal that is not about hiring reads no positions');
 assert.deepEqual(ownPageEvents({...row,status:'refused'},[WORKERS]),[]);
});

test('news counts for the signal it speaks to; prizes, results, handovers and colleagues are not buying events',()=>{
 const of=(title,...signals)=>ownPageEvents({status:'read',at:'',jobs:[],news:[{title,date:'2026-12-01',url:at('/n')}]},signals).map(e=>e.kind);
 for(const t of ['Hal skal opføre nyt kontorhus i Nordhavn','Første spadestik på logistikcenter','Hal vinder rekordordre','Hal bygger plejecenter i Vejle'])assert.deepEqual(of(t,PROJECT),['signal:p'],t);
 assert.deepEqual(of('Hal udvider med ny fabrik',HALL),['signal:h']);
 for(const t of ['Hal øger omsætningen til 40 millioner','Hal bygger relationer','Mange udfordrende og spændende projekter','Hvad koster det at bygge en hal','Aflevering af kontrakthus','Ny byggeleder på holdet'])assert.deepEqual(of(t,PROJECT,HALL),[],t);
 assert.deepEqual(of('Første spadestik på logistikcenter',WORKERS),[]);
 // Shapes of the headlines 65 live company sites gave on the first night (25 Dec 2026); names are invented.
 for(const t of ['Hal vinder stort gas-konverteringsprojekt ved Vejle','Nyhed Nyt projekt i ordrebogen','Hal er endnu en gang valgt som totalentreprenør','56.000 m² parkeringshus under opførelse i Vejle','Vi skal udvide motorvejen for 365 millioner kroner'])assert.deepEqual(of(t,PROJECT),['signal:p'],t);
 for(const t of ['Fremtidens håndværkere bygger ikke sig selv','Forskere undersøger byggeriets udfordringer','Elever bygger et nyt rum til deres kammerater','16 km autoværn til udvidelsen af motorvejen'])assert.deepEqual(of(t,PROJECT,{...HALL,keywords:''}),[],t);
 assert.deepEqual(of('16 km autoværn til udvidelsen af motorvejen',HALL),['signal:h'],'"udvidelse" is the customer\'s own keyword, so it counts');
});

test('a keyword of the customer counts in a headline for any signal, and the strongest signal gets the headline',()=>{
 const of=(title,...signals)=>ownPageEvents({status:'read',at:'',jobs:[],news:[{title,date:'2026-12-01',url:at('/n')}]},signals).map(e=>[e.kind,e.weight]);
 const quality={id:'q',name:'New certification',keywords:'certificering; jubilæum',weight:4};
 assert.deepEqual(of('Hal får ny certificering',quality),[['signal:q',4]],'a signal no built-in word list knows');
 assert.deepEqual(of('Hal fejrer 25 års jubilæum',quality),[['signal:q',4]],'the customer\'s word goes before our list of words that are no event');
 assert.deepEqual(of('Hal fejrer 25 års jubilæum',PROJECT),[]);
 assert.deepEqual(of('Smed fejrer rund dag',WORKERS),[],'a worker who is not sought is no hiring');
 const title='Hal skal opføre ny fabrik i Vejle';
 assert.deepEqual(of(title,{...PROJECT,weight:3},{...HALL,weight:9}),[['signal:h',9]]);
 assert.deepEqual(of(title,{...PROJECT,weight:9},{...HALL,weight:3}),[['signal:p',9]]);
});

test('the hourly run reads kept companies of active workspaces once a week, and the hot list shows what it found',async t=>{
 const f=await buyerJobsFixture(t),main=profileMain();main.market.signals=[{...WORKERS,active:true}];f.payload.main={...f.payload.main,...main};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 await recordMarketMap(f.env,workspaceId,'l1',{name:'L',markets:['Denmark'],profiles:[{id:'icp-core'}]},{seen:[],reviews:[],results:[
  {domain:D,company:'Hal A/S',score:85,checkedAt:'2026-12-20T10:00:00Z'},{domain:'shut.example',company:'Lukket',score:95,checkedAt:'2026-12-20T10:00:00Z'},{domain:'low.example',company:'Lav',score:62,checkedAt:'2026-12-20T10:00:00Z'}]});
 const asked=[],run=now=>runOwnPages(f.env,{now,robots:none,read:site({...pages,'https://shut.example/':403},asked)});
 assert.equal((await run(NOW)).due,0,'a workspace without a recent list is not read for');
 f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json,updated_at) VALUES('l1',?,?,'x','complete','{}','{}','2026-12-20 10:00:00')").run(workspaceId,f.users.owner.id);
 assert.deepEqual(await run(NOW),{status:'completed',due:2,read:1,refused:1});
 assert.ok(!asked.some(u=>u.includes('low.example')));
 assert.equal((await run(NOW+36e5)).due,0,'not again the same week');
 assert.equal((await run(NOW+8*864e5)).due,1,'the refusing site is left alone for a month');
 const hot=await buyingNow(f.env,workspaceId,'Denmark',{signals:[{...WORKERS}],now:NOW+8*864e5,fetch:async()=>assert.fail('no contract signal')});
 assert.deepEqual([hot.pagesChecked,hot.withEvent,hot.companies[0].events[0]],[2,1,{kind:'signal:w',name:'Workforce shortages',date:'2026-12-24',seen:'2027-01-01',quote:'Svejser søges',url:at('/job/ledige'),weight:10}]);
 assert.equal((await buyingNow(f.env,'another-workspace','Denmark',{signals:[WORKERS],now:NOW})).withEvent,0);
 // 25 Dec 2026, 01:01: two silent sites of forty wrote the whole run down as failed, and three such hours are a critical alarm.
 f.DB.raw.prepare('DELETE FROM company_own_pages').run();
 const silent=await runOwnPages(f.env,{now:NOW,robots:none,read:site({'https://shut.example/':503,['https://'+D+'/']:503},[])});
 assert.deepEqual(silent,{status:'completed',due:2,unanswered:2});
});
