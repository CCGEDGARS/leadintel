import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {checkPeople,politeReader,runFreshData,freshData} from '../src/company-fresh-data.js';

// Scout program, task 7 (24 Dec 2026). Companies, people and pages are invented.
const DAY=864e5,NOW=Date.parse('2026-12-24T12:00:00Z'),D='hal.example',STAFF='https://hal.example/medarbejdere/';
const card=(name,title)=>`### ${name}\n${title}\nTelefon: 70 10 20 30\n`;
const FILLER='Vi bygger haller og kontorer i hele landet for kunder, der vil have en fast pris og en aftalt dag. '.repeat(4);
const staff=(...people)=>'# Medarbejdere\n'+people.map(p=>card(...p)).join('')+FILLER;
const BOTH=staff(['Asger Fiktivsen','Indkøbschef'],['Birthe Opdigtet','Produktionschef']);
const reader=pages=>async url=>{const v=pages[url];if(typeof v==='number'||v===undefined)throw Object.assign(new Error('HTTP '+(v||404)),{status:v||404});return {markdown:v,metadata:{url}};};
const people=[{name:'Asger Fiktivsen',title:'Indkøbschef',url:STAFF},{name:'Birthe Opdigtet',title:'Produktionschef',url:STAFF}];
const states=row=>row.people.map(p=>p.state);

test('a person is reported gone only after two readings without the name, and a new title is told with the old one',async()=>{
 const first=await checkPeople(D,'Hal A/S',people,{now:NOW,read:reader({[STAFF]:BOTH})});assert.deepEqual(states(first),['there','there']);
 const without=reader({[STAFF]:staff(['Birthe Opdigtet','Direktør'])});
 const second=await checkPeople(D,'Hal A/S',people,{now:NOW+DAY,old:first,read:without});assert.deepEqual(states(second),['missing','title']);
 assert.equal(second.people[1].now,'Direktør');assert.equal(second.people[1].title,'Produktionschef','what was saved stays');
 const third=await checkPeople(D,'Hal A/S',people,{now:NOW+3*DAY,old:second,read:without});assert.deepEqual(states(third),['gone','title']);
 assert.equal(third.people[1].found,second.people[1].found,'one change is dated once');
 const back=await checkPeople(D,'Hal A/S',people,{now:NOW+30*DAY,old:third,read:reader({[STAFF]:BOTH})});assert.deepEqual(states(back),['there','there']);
});

test('a page that fails, refuses or comes back almost empty says nothing about its people',async()=>{
 for(const page of [404,500,403,'Vi er straks tilbage'])assert.deepEqual(states(await checkPeople(D,'Hal A/S',people,{now:NOW,read:reader({[STAFF]:page})})),['unread','unread'],String(page));
 const old={people:[{...people[0],state:'gone',since:'2026-12-01',found:'2026-12-03'}]};
 assert.equal((await checkPeople(D,'Hal A/S',[people[0]],{now:NOW,old,read:reader({[STAFF]:500})})).people[0].found,'2026-12-03');
});

test('the name is found through markup, accents and line breaks; a longer name is another person',async()=>{
 const at=async(name,markdown)=>states(await checkPeople(D,'Hal A/S',[{name,title:'',url:STAFF}],{now:NOW,read:reader({[STAFF]:markdown+FILLER})}))[0];
 assert.equal(await at('Søren Prøve-Gård','**Søren**\n**Prøve‑Gård**\n'),'there');
 assert.equal(await at('Bo Test','Bo Testrup\n'),'missing');
});

test('robots.txt is asked once per site, and a site that refuses is not asked again',async()=>{
 const asked=[],rules=[],read=politeReader({robots:async site=>{rules.push(site);return site==='nej.example'?'User-agent: *\nDisallow: /':'';},read:async url=>{asked.push(url);if(url.includes('shut'))throw Object.assign(new Error('403'),{status:403});return {markdown:'x'};}});
 await read('https://hal.example/a');await read('https://hal.example/b');
 for(const url of ['https://nej.example/a','https://shut.example/a','https://shut.example/b'])await assert.rejects(read(url));
 assert.deepEqual([rules.length,asked],[3,['https://hal.example/a','https://hal.example/b','https://shut.example/a']]);
});

test('the hourly run checks what was read longest ago, flags a planted change and alters nothing saved',async t=>{
 const f=await buyerJobsFixture(t),raw=f.DB.raw,owner=f.users.owner.id;
 raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json,updated_at) VALUES('l1',?,?,'x','complete','{}','{}','2026-12-20 10:00:00')").run(workspaceId,owner);
 const company=(domain,at,quote)=>{
  raw.prepare("INSERT INTO company_market_map(workspace_id,market,domain,state,score,row_json) VALUES(?,'denmark',?,'graded',85,?)").run(workspaceId,domain,JSON.stringify({company:domain.split('.')[0]+' A/S',at,score:85}));
  raw.prepare('INSERT INTO company_list_evidence(list_id,workspace_id,domain,evidence_id,result_json) VALUES(?,?,?,?,?)').run('l1',workspaceId,domain,'e-'+domain,JSON.stringify({company:domain.split('.')[0]+' A/S',website:'https://'+domain+'/',checkedAt:at,commercialFit:{quote,url:'https://'+domain+'/'}}));
 };
 const OLD='2026-11-20T10:00:00Z';company(D,OLD,'Vi bygger haller i stål');company('ny.example',OLD,'Vi bygger haller i stål');company('lukket.example',OLD,'Vi bygger haller i stål');company('frisk.example','2026-12-20T10:00:00Z','Vi bygger haller i stål');
 const saved=JSON.stringify({company:'Hal A/S',domain:D,people:people.map(p=>({name:p.name,title:p.title,publicNameUrl:p.url,organization:'Hal A/S'})).concat({name:'Carl Prøvegaard',title:'CEO',organization:'Hal A/S'})});
 raw.prepare("INSERT INTO buyer_research_jobs(id,workspace_id,requested_by,session_hash,domain,context_key,input_json,result_json,status,updated_at) VALUES('j1',?,?,'x',?,'c','{}',?,'complete','2026-12-10 10:00:00')").run(workspaceId,owner,D,saved);
 const text='Vi bygger haller i stål. '+FILLER,asked=[],pages={['https://'+D+'/']:text,'https://ny.example/':'Vi sælger nu kun vinduer. '+FILLER,'https://lukket.example/':text,'https://frisk.example/':text,[STAFF]:BOTH};
 const run=now=>runFreshData(f.env,{now,robots:async()=>'',read:url=>{asked.push(url);return reader(pages)(url);},registry:async({company})=>company.startsWith('lukket')?{status:'found',active:false,ownerConfirmed:true,statusLabel:'Under konkurs'}:{status:'found',active:true,ownerConfirmed:true}});
 assert.deepEqual(await run(NOW),{status:'completed',companies:3,changed:2,people:2,sites:1});
 assert.ok(!asked.includes('https://frisk.example/'),'read four days ago');
 assert.deepEqual((({companies,people,sites})=>({companies,people,sites}))(await run(NOW+36e5)),{companies:0,people:0,sites:0},'not again the next hour');
 let seen=await freshData(f.env,workspaceId,'Denmark',{now:NOW+36e5});
 assert.deepEqual(seen.changes.map(c=>[c.kind,c.domain,c.label||'']).sort(),[['company_closed','lukket.example','Under konkurs'],['proof_changed','ny.example','']]);
 assert.deepEqual([seen.companies,seen.people],[{total:3,checked:3},{checked:2,there:2}]);
 // Planted: the purchasing head leaves the page.
 pages[STAFF]=staff(['Birthe Opdigtet','Produktionschef']);
 await run(NOW+22*DAY);assert.ok(!(await freshData(f.env,workspaceId,'Denmark',{now:NOW+22*DAY})).changes.some(c=>c.kind==='person_gone'),'one reading is not enough');
 await run(NOW+25*DAY);seen=await freshData(f.env,workspaceId,'Denmark',{now:NOW+25*DAY});
 assert.deepEqual(seen.changes.filter(c=>c.person).map(c=>[c.kind,c.person,c.title,c.url]),[['person_gone','Asger Fiktivsen','Indkøbschef',STAFF]]);
 assert.equal(raw.prepare("SELECT result_json r FROM buyer_research_jobs WHERE id='j1'").get().r,saved,'the saved search is as it was');
 assert.equal(JSON.parse(raw.prepare("SELECT row_json r FROM company_market_map WHERE domain='lukket.example'").get().r).was.score,85,'the old score is kept');
 assert.deepEqual((await freshData(f.env,'another-workspace','Denmark',{now:NOW})).changes,[]);
});

test('a workspace that has not used company lists for 45 days is not read for',async t=>{
 const f=await buyerJobsFixture(t);
 f.DB.raw.prepare("INSERT INTO company_market_map(workspace_id,market,domain,state,score,row_json) VALUES(?,'denmark',?,'graded',85,'{\"company\":\"Hal A/S\"}')").run(workspaceId,D);
 assert.deepEqual(await runFreshData(f.env,{now:NOW,robots:async()=>'',read:async()=>assert.fail('no page is opened'),registry:async()=>assert.fail('no register is asked')}),{status:'completed',companies:0,changed:0,people:0,sites:0});
});
