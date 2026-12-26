import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {pageWords,learn,unlearn,likeness,byKind,sortedByKind,runSiteKinds,apolloSource,tradeWords,engineWords,savedTradeWords,ENOUGH} from '../src/company-site-kinds.js';

// Scout program, tasks 4 and 5 (25 Dec 2026). The seller is a law firm: nothing here knows steel or building.
// Companies, sites and pages are invented.
const NOW=Date.parse('2026-12-25T12:00:00Z'),HOUR=36e5,DAY=24*HOUR;
const MENU='Forside Kontakt Ansatte Karriere Nyheder Privatliv Cookies Telefon Adresse Postnummer Virksomhed Velkommen Danmark Læs mere Åbningstider Medarbejder Historie Værdier Bæredygtighed Certifikat Partnere ';
const SHIP='Rederi med tankskibe, befragtning og havneagentur. Skibsfart er vores speciale.',SHOP='Webshop med legetøj, gavekort og børnetøj. Hurtig levering til hele familien.';
const page=text=>({markdown:'# '+MENU+'\n'+text,metadata:{title:'Forside'}});
const model=(kept=ENOUGH,refused=ENOUGH)=>{const m={kept:0,refused:0,words:{}};for(let i=0;i<kept;i++)learn(m,pageWords(page(SHIP)),true);for(let i=0;i<refused;i++)learn(m,pageWords(page(SHOP)),false);return m;};

test('the words of a page are counted once each, without its addresses',()=>{
 const words=pageWords({markdown:'Rederi rederi [Befragtning](https://hemmelig.example/adresse) https://andet.example/side og 1234 __proto__ constructor',metadata:{title:'Tankskibe'}});
 assert.deepEqual(words.sort(),['befragtning','constructor','proto','rederi','tankskibe']);
 const m=learn({kept:0,refused:0,words:{}},['constructor'],true);assert.deepEqual(m.words.constructor,[1,0]);
});
test('a page like the kept companies scores above one like the refused, and shared words say nothing',()=>{
 const m=model(),score=text=>likeness(m,pageWords(page(text)));
 assert.ok(score(SHIP)>.5);assert.ok(score(SHOP)<-.5);assert.equal(score(''),0);
 assert.equal(likeness(model(ENOUGH-1),pageWords(page(SHIP))),null,'too few examples say nothing');
});
test('the engine\'s words are those far commoner on kept front pages than on refused ones, two spellings as one',()=>{
 const m={kept:199,refused:238,words:{'stål':[130,40],'montage':[70,27],'smede':[44,13],'svejsning':[56,17],'kvalitet':[127,85],'stålkonstruktioner':[67,10],'stålkonstruktion':[27,4],'erhvervsbyggeri':[40,6],'altaner':[28,4],'specialopgaver':[27,5],'rustfrit':[34,8],'tegning':[24,5],'totalentreprise':[45,12],'totalentrepriser':[26,6],'hovedentreprise':[29,7],'smedearbejde':[32,8],'laserskæring':[24,8],'sjælden':[12,0]}};
 const words=engineWords(m);
 assert.deepEqual(words.map(forms=>forms[0]),['stålkonstruktioner','erhvervsbyggeri','altaner','specialopgaver','rustfrit','tegning','totalentreprise','hovedentreprise','smedearbejde']);
 assert.deepEqual(words[0],['stålkonstruktioner','stålkonstruktion']);assert.deepEqual(words[6],['totalentreprise','totalentrepriser']);
 assert.equal(engineWords(m,3).length,3);assert.deepEqual(engineWords({...m,kept:ENOUGH-1}),[],'too few examples say nothing');
 assert.deepEqual(engineWords({kept:55,refused:36,words:{'lohnfertigung':[12,0],'fertigen':[21,0],'unsere':[51,19]}}).flat(),['fertigen'],'twelve kept pages and no refused one are too few to trust');
});
test('the trade words are the kept pages\' own words that the kept companies are also named by',()=>{
 const m=model();
 assert.deepEqual(tradeWords(m,['nord-rederi.example','rederiet-syd.example','tankskibe.example','hansen.example']),['rederi'],'two names carry it; "tankskibe" names one company only');
 assert.deepEqual(tradeWords(m,['forside-a.example','forside-b.example','legetoej-a.example','legetoej-b.example']),[],'a word of every page or of the refused ones is no trade word');
 assert.deepEqual(tradeWords(model(ENOUGH-1),['nord-rederi.example','rederiet-syd.example']),[],'too few examples say nothing');
 const steel={kept:30,refused:30,words:{'stål':[20,2],'stålkonstruktioner':[12,0],'smede':[10,3],'kvalitet':[25,24],'montage':[9,8]}};
 const names=['nord-staal.example','jtstaal.example','stal-byg.example','staalkonstruktioner-syd.example','hc-smede.example','smedeland.example','montage-a.example','montage-b.example','kvalitet-a.example','kvalitet-b.example'];
 assert.deepEqual(tradeWords(steel,names),['stål','smede'],'a local letter is found in both spellings; a longer word that names too few does not replace the shorter');
 assert.deepEqual(tradeWords({...steel,words:{...steel.words,'stålbyg':[8,0]}},[...names,'staalbyg-a.example','staalbyg-b.example','staalbyg-c.example']),['stålbyg','smede'],'the longer word stands for the shorter one when it names half as many');
 assert.deepEqual(tradeWords(steel,names,1),['stål']);
 const named={...steel,words:{...steel.words,'pedersen':[4,0]}};
 assert.deepEqual(tradeWords(named,[...names,'je-pedersen.example','sejer-pedersen.example']),['stål','smede'],'a surname in two addresses and on four of thirty pages is no trade word');
 assert.deepEqual(tradeWords({...named,words:{...named.words,'pedersen':[5,0]}},[...names,'je-pedersen.example','sejer-pedersen.example']),['stål','smede','pedersen'],'from one page in seven on it counts');
});
test('the likest come first, an unscored site in the middle, one that did not open last, and nobody is left out',()=>{
 const sites=['a','b','c','d','e'];
 assert.deepEqual(byKind(sites,{a:{s:-1},b:{x:'refused'},d:{s:2},e:{s:.5}}),['d','c','e','a','b']);
 for(const none of [undefined,{},{a:{x:'failed'}}])assert.deepEqual(byKind(sites,none),sites,'without a score the order stays');
});

const put=(f,domain,state,extra={},market='denmark')=>f.DB.raw.prepare('INSERT INTO company_market_map(workspace_id,market,domain,state,score,row_json) VALUES(?,?,?,?,?,?)').run(workspaceId,market,domain,state,state==='graded'?85:null,JSON.stringify({profiles:'icp-core',...extra}));
const list=(f,extra={})=>f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json,updated_at) VALUES(?,?,?,'x','complete',?,'{}','2026-12-24 10:00:00')").run(crypto.randomUUID(),workspaceId,f.users.owner.id,JSON.stringify({markets:['Denmark'],profiles:[{id:'icp-core'}],target:{industries:['50']},...extra}));
const criteria={markets:['Denmark'],profiles:[{id:'icp-core'}]};
async function world(t,{kept=22,refused=22}={}){
 const f=await buyerJobsFixture(t),opened=[],asked=[];
 for(let i=0;i<kept;i++)put(f,`skib${i}.example`,'graded');
 for(let i=0;i<refused;i++)put(f,`butik${i}.example`,'refused',{check:i%2?'excluded':'commercial_not_supported'});
 put(f,'proof.example','refused',{check:'identity_page_not_read'});put(f,'weak.example','graded',{below:80});put(f,'other.example','graded',{profiles:'icp-other'});
 const found={status:'checked',sites:['legetoej.example','nej.example','lukket.example','tanker.example','robot.example'],groups:[new Map([['606',new Set(['legetoej.example','nej.example','lukket.example','tanker.example','robot.example','skib1.example'])]])]};found.sites.push('skib1.example');
 const read=async url=>{const d=new URL(url).hostname;opened.push(d);if(d==='nej.example')throw Object.assign(new Error('403'),{status:403});if(d==='lukket.example')throw new Error('timeout');return {data:page(/^(?:skib|tanker)/.test(d)?SHIP:SHOP)};};
 const run=(now=NOW,more={})=>runSiteKinds(f.env,{now,read,robots:async d=>d==='robot.example'?'User-agent: *\nDisallow: /':'',winners:async c=>{asked.push(c);return found;},...more});
 return {f,opened,asked,run,found,row:()=>JSON.parse(f.DB.raw.prepare("SELECT row_json FROM company_site_kinds WHERE workspace_id=? AND market='denmark'").get(workspaceId)?.row_json||'null')};
}

test('the hourly run learns from what the company is judged to be, scores the unread winners and sorts them',async t=>{
 const w=await world(t);list(w.f);
 assert.deepEqual(await w.run(),{status:'completed',places:1,learned:44,relearned:0,scored:2,unopened:3,unsaved:0,unasked:0,apollo:0,reopened:0,lent:0,engine:0});
 for(const d of ['proof.example','weak.example','other.example'])assert.ok(!w.opened.includes(d),d+' teaches nothing');
 assert.ok(!w.opened.includes('robot.example'),'robots.txt is followed');
 assert.deepEqual([w.row().model.kept,w.row().model.refused],[22,22]);assert.deepEqual(w.asked[0].target.industries,['50']);
 assert.ok(!('skib1.example' in w.row().sites),'a company met before is no unread one');
 const order=['nej.example','legetoej.example','ny.example','tanker.example'];
 assert.deepEqual(await sortedByKind(w.f.env,workspaceId,order,criteria),['ny.example','tanker.example','legetoej.example','nej.example']);
 for(const other of [{...criteria,profiles:[{id:'icp-new'}]},{...criteria,markets:['Germany']},{...criteria,markets:['Denmark','Germany']}])assert.deepEqual(await sortedByKind(w.f.env,workspaceId,order,other),order,'another customer definition or country has its own order');
 assert.deepEqual(await sortedByKind(w.f.env,'someone-else',order,criteria),order,'never another workspace');
 // The next hour nothing is read again; a day later the winners are asked for, and nothing known is reopened.
 w.opened.length=0;await w.run(NOW+HOUR);assert.equal(w.asked.length,1);await w.run(NOW+DAY);assert.equal(w.asked.length,2);assert.deepEqual(w.opened,[]);
});
test('unread sites of the map are sorted with the winners, and also when no winner is known',async t=>{
 const w=await world(t);list(w.f);put(w.f,'fundet.example','seen');put(w.f,'gave.example','seen',{},'germany');w.found.sites.length=0;
 assert.equal((await w.run()).scored,1);assert.deepEqual(Object.keys(w.row().sites),['fundet.example']);assert.ok(!w.opened.includes('gave.example'));
});
test('a site that did not open is tried again after a month, and all are scored anew when half as many more are known',async t=>{
 const w=await world(t);list(w.f);await w.run();w.opened.length=0;
 w.f.DB.raw.prepare("UPDATE company_lists SET updated_at='2027-01-24 10:00:00'").run();
 await w.run(NOW+31*DAY);assert.deepEqual(w.opened.sort(),['lukket.example','nej.example']);
 for(let i=0;i<22;i++)put(w.f,`skib-ny${i}.example`,'graded');w.opened.length=0;await w.run(NOW+32*DAY);
 assert.ok(w.opened.includes('tanker.example')&&w.opened.includes('legetoej.example'));assert.equal(w.row().sites['tanker.example'].n,66);
});
test('with few examples, or no list with industries, no winner is asked for and the order stays',async t=>{
 const few=await world(t,{kept:5});list(few.f);await few.run();assert.equal(few.asked.length,0);
 assert.deepEqual(await sortedByKind(few.f.env,workspaceId,['b.example','a.example'],criteria),['b.example','a.example']);
 const none=await world(t);list(none.f,{target:{industries:[]}});list(none.f,{markets:['Denmark','Germany']});assert.deepEqual((await none.run()).places,0);
});
test('a run keeps to its number of sites, goes on the next hour, and starts anew for another customer definition',async t=>{
 const w=await world(t);list(w.f);
 await w.run(NOW,{limit:30});assert.equal(w.opened.length,30);assert.deepEqual([w.row().model.kept,w.row().model.refused],[15,15],'both kinds in turn');
 await w.run(NOW+HOUR,{limit:30});assert.equal(w.row().model.kept,22);assert.equal(new Set(w.opened).size,w.opened.length,'no site twice');
 w.f.DB.raw.prepare('DELETE FROM company_lists').run();list(w.f,{profiles:[{id:'icp-other'}]});
 await w.run(NOW+2*HOUR);assert.deepEqual([w.row().definition,w.row().model.kept],['icp-other',1]);
});
test('reads that one country does not need go to the others in the same run',async t=>{
 const w=await world(t);list(w.f);list(w.f,{markets:['Sweden']});
 const run=await w.run(NOW,{limit:50});
 assert.equal(run.places,2);assert.deepEqual([w.opened.length+1>=49,w.row().model.kept,w.row().model.refused],[true,22,22],JSON.stringify(run));
 assert.equal(new Set(w.opened).size,w.opened.length,'no site twice');
});
test("once a day the seller's Apollo account adds sites, which are scored before a list reads them",async t=>{
 const w=await world(t),asked=[],answers=[{status:'unreachable',sites:[],next:{},problem:'down'},{status:'checked',sites:['fragt.example','tanker.example','skib1.example'],next:{50:2}},{status:'checked',sites:[],next:{50:0}}];list(w.f);
 const said=[],apollo=async(_env,id,c,{next,words})=>{asked.push([id,c.markets[0],next]);said.push(words);return answers[asked.length-1];};
 put(w.f,'rederi-nord.example','graded');put(w.f,'rederiet-syd.example','graded');
 await w.run(NOW,{apollo});assert.deepEqual(said[0],['rederi'],'asked by the word the kept companies are named by');assert.deepEqual([w.row().apollo.status,w.row().apollo.problem,w.row().apollo.at],['unreachable','down',undefined]);
 const run=await w.run(NOW+HOUR,{apollo});assert.equal(run.apollo,2,'without an answer it is asked again; a company met before is not added');
 assert.equal(w.row().apollo.added,2);assert.ok(Number.isFinite(w.row().sites['fragt.example'].s));
 assert.equal(w.f.DB.raw.prepare("SELECT state||':'||json_extract(row_json,'$.via') v FROM company_market_map WHERE domain='fragt.example'").get().v,'seen:apollo');
 await w.run(NOW+2*HOUR,{apollo});assert.equal(asked.length,2,'once a day');
 w.opened.length=0;await w.run(NOW+26*HOUR,{apollo});assert.deepEqual(asked[2],[workspaceId,'Denmark',{50:2}]);
 assert.deepEqual(w.opened,[],"the day's new winners do not make a scored site be read again");assert.ok(Number.isFinite(w.row().sites['fragt.example'].s));
});
test('Apollo is not asked while enough sites wait for a score',async t=>{
 const w=await world(t);list(w.f);for(let i=0;i<301;i++)put(w.f,`venter${i}.example`,'seen');let asked=0;
 await w.run(NOW,{apollo:async()=>{asked++;return {status:'checked',sites:[],next:{}};}});assert.equal(asked,0);
 assert.deepEqual(await apolloSource(w.f.env,workspaceId,'Denmark'),{status:'enough_waiting',triedAt:new Date(NOW).toISOString(),added:0});
});
test('a site no list could open is read first; one that opens now and is like the kept companies gets one more try',async t=>{
 const w=await world(t);list(w.f);const day='2026-12-24T10:00:00.000Z',closed={check:'unreadable_page',retry:1,retried:'2026-12-23T10:00:00.000Z',at:day};
 put(w.f,'tanker-syd.example','refused',closed);put(w.f,'butik-syd.example','refused',closed);put(w.f,'lukket.example','refused',closed);
 put(w.f,'tanker-proof.example','refused',{...closed,check:'identity_not_named'});
 const {restingRefusals,retryCandidates}=await import('../src/company-market-map.js'),c={...criteria,minimumScore:80},rest=async()=>(await restingRefusals(w.f.env,workspaceId,c,{now:new Date(NOW).toISOString()})).sort();
 assert.deepEqual(await rest(),['butik-syd.example','lukket.example','tanker-proof.example','tanker-syd.example']);
 const run=await w.run(NOW,{limit:60});assert.equal(run.reopened,1,JSON.stringify(run));
 assert.ok(w.opened.indexOf('tanker-syd.example')>=0&&w.opened.indexOf('tanker-syd.example')<w.opened.indexOf('legetoej.example'),'read before the other unread sites');
 const opened=d=>JSON.parse(w.f.DB.raw.prepare("SELECT row_json FROM company_market_map WHERE domain=?").get(d).row_json).opened;
 assert.deepEqual([opened('tanker-syd.example'),opened('butik-syd.example'),opened('lukket.example'),opened('tanker-proof.example')],[new Date(NOW).toISOString(),undefined,undefined,undefined],'only the one that opens and is the kept kind; another refusal is not touched');
 assert.deepEqual(await rest(),['butik-syd.example','lukket.example','tanker-proof.example']);
 assert.ok((await retryCandidates(w.f.env,workspaceId,c,{now:new Date(NOW+HOUR).toISOString()})).includes('https://tanker-syd.example/'));
 w.opened.length=0;assert.equal((await w.run(NOW+HOUR,{limit:60})).reopened,0);assert.ok(!w.opened.includes('tanker-syd.example'),'once');
 // The list tried it and could not open it again: it rests, and is not given back by the old score.
 w.f.DB.raw.prepare("UPDATE company_market_map SET row_json=json_set(row_json,'$.at',?) WHERE domain='tanker-syd.example'").run(new Date(NOW+2*HOUR).toISOString());
 assert.equal((await w.run(NOW+3*HOUR,{limit:60})).reopened,0);assert.ok((await rest()).includes('tanker-syd.example'));
});
test('a closed site this job scored or failed to read before the list refused it still gets its one try',async t=>{
 const w=await world(t);list(w.f);put(w.f,'tanker-vest.example','seen');put(w.f,'tanker-nord.example','seen');
 await w.run(NOW,{limit:60});assert.ok(Number.isFinite(w.row().sites['tanker-vest.example'].s));
 // The sorter could not read one of them an hour ago; later a list refused both as unreadable.
 w.f.DB.raw.prepare("UPDATE company_site_kinds SET row_json=json_set(row_json,'$.sites.\"tanker-nord.example\"',json(?))").run(JSON.stringify({x:'failed',at:new Date(NOW).toISOString()}));
 const closed=JSON.stringify({profiles:'icp-core',check:'unreadable_page',retry:1,retried:new Date(NOW).toISOString(),at:new Date(NOW+HOUR).toISOString()});
 w.f.DB.raw.prepare("UPDATE company_market_map SET state='refused',row_json=? WHERE domain IN ('tanker-vest.example','tanker-nord.example')").run(closed);
 w.opened.length=0;const run=await w.run(NOW+2*HOUR,{limit:60});
 assert.ok(w.opened.includes('tanker-vest.example')&&w.opened.includes('tanker-nord.example'),'both are read again: '+w.opened.join(','));assert.equal(run.reopened,2,JSON.stringify(run));
 w.opened.length=0;await w.run(NOW+3*HOUR,{limit:60});assert.deepEqual(w.opened.filter(d=>/^tanker-(?:vest|nord)/.test(d)),[],'once');
});
test('with a full stock of unread sites only the trade words are asked for, and without such words nothing',async t=>{
 const w=await world(t);list(w.f);const said=[],apollo=async(_env,_id,_c,options)=>{said.push(options);return {status:'checked',sites:[],next:options.next||{}};};
 await w.run(NOW,{apollo:async()=>({status:'unreachable',sites:[],next:{}})});
 const row=w.row(),known=row.model.kept+row.model.refused;
 for(let i=0;i<1000;i++){put(w.f,`lager${i}.example`,'seen');row.sites[`lager${i}.example`]={s:.1,n:known};}
 w.f.DB.raw.prepare("UPDATE company_site_kinds SET row_json=? WHERE workspace_id=? AND market='denmark'").run(JSON.stringify(row),workspaceId);
 await w.run(NOW+HOUR,{apollo});assert.equal(said.length,0,'no trade word is known: the stock is enough');
 assert.equal((await apolloSource(w.f.env,workspaceId,'Denmark')).status,'enough_waiting');
 put(w.f,'rederi-nord.example','graded');put(w.f,'rederiet-syd.example','graded');
 await w.run(NOW+2*HOUR,{apollo});assert.deepEqual([said.length,said[0].words,said[0].wordsOnly],[1,['rederi'],true]);
 assert.deepEqual(await savedTradeWords(w.f.env,workspaceId,'Denmark'),['rederi']);assert.deepEqual(await savedTradeWords(w.f.env,'someone-else','Denmark'),[]);
});
test('a refused key is tried again the next hour and its reason goes once it works',async t=>{
 const w=await world(t);list(w.f);assert.equal(await apolloSource(w.f.env,workspaceId,'Denmark'),null);
 await w.run(NOW,{apollo:async()=>({status:'not_allowed',sites:[],next:{},problem:'refused'})});assert.equal((await apolloSource(w.f.env,workspaceId,'Denmark')).status,'not_allowed');
 await w.run(NOW+HOUR,{apollo:async()=>({status:'checked',sites:[],next:{}})});assert.equal((await apolloSource(w.f.env,workspaceId,'Denmark')).status,'checked');
 assert.equal(await apolloSource(w.f.env,'someone-else','Denmark'),null);
});
test('the scheduler runs it every hour',async t=>{
 const w=await world(t),pending=[],ran=[],jobs=new Proxy({},{get:(_,name)=>async()=>{ran.push(name);return {status:'completed'};}});
 await app.scheduled({cron:'0 * * * *',scheduledTime:NOW},w.f.env,{waitUntil:p=>pending.push(p)},jobs);
 await Promise.allSettled(pending);assert.equal(ran.filter(name=>name==='runSiteKinds').length,1);
});

test('a front page the search engine holds is not opened again and costs none of the hour\'s reads',async t=>{
 const w=await world(t);list(w.f);put(w.f,'fundet.example','seen');const asked=[];
 const held=async(_env,domains)=>{asked.push(domains.length);return new Map(domains.filter(d=>/^(?:skib|butik)\d|^fundet/.test(d)).map(d=>[d,page(/^butik/.test(d)?SHOP:SHIP)]));};
 const run=await w.run(NOW,{held,limit:20});assert.deepEqual([run.learned,run.lent,w.row().model.kept,w.row().model.refused],[44,45,22,22],JSON.stringify(run));
 assert.ok(!w.opened.some(d=>/^(?:skib|butik|fundet)/.test(d)),'none of the held sites is opened');assert.ok(w.row().sites['fundet.example'].s>.5);
 assert.ok(w.opened.includes('tanker.example'),'what is not held is read as before');
 const empty=await world(t);list(empty.f);await empty.run(NOW,{held:async(_env,domains)=>new Map(domains.map(d=>[d,{markdown:'Forside'}]))});assert.equal(empty.row().model.kept,22,'a held page without words is read from the site');
});
test('every hour the engine names unmet companies by the trade words; they are added once and scored at once',async t=>{
 const w=await world(t);list(w.f);put(w.f,'rederi-nord.example','graded');put(w.f,'rederiet-syd.example','graded');const asked=[];
 let strong;const engine=async(_env,id,options)=>{if(options.second)return ['tanker2.example','nyrederi.example'];strong=options.strong;asked.push([id,options.market,options.words]);return ['nyrederi.example','skib1.example','https://login.nyrederi.example/'];};
 const read=async url=>{const d=new URL(url).hostname;w.opened.push(d);return {data:page(/^(?:skib|tanker|rederi|nyrederi)/.test(d)?SHIP:SHOP)};};
 const run=await w.run(NOW,{engine,read});assert.deepEqual([run.engine,asked[0]],[2,[workspaceId,'denmark',['rederi']]],JSON.stringify(run));
 assert.equal(w.f.DB.raw.prepare("SELECT state||':'||json_extract(row_json,'$.via') v FROM company_market_map WHERE domain='tanker2.example'").get().v,'seen:site_index_2','a company with two of the learned words is the second choice, marked apart');
 assert.equal(w.f.DB.raw.prepare("SELECT state||':'||json_extract(row_json,'$.via') v FROM company_market_map WHERE domain='nyrederi.example'").get().v,'seen:site_index');
 assert.ok(w.row().sites['nyrederi.example'].s>.5,'scored in the same run');assert.deepEqual(strong,engineWords(w.row().model),'the learned words go with the trade words');assert.ok(Array.isArray(strong));assert.equal(w.row().engine.added,2);
 assert.equal((await w.run(NOW+HOUR,{engine,read})).engine,0,'a company the map knows is not added again');assert.equal(asked.length,2,'asked every hour');
 const none=await world(t);list(none.f);let calls=0;await none.run(NOW,{engine:async()=>{calls++;return [];}});assert.equal(calls,0,'without a trade word nothing is asked');
 const full=await world(t);list(full.f);put(full.f,'rederi-nord.example','graded');put(full.f,'rederiet-syd.example','graded');for(let i=0;i<400;i++)put(full.f,`venter${i}.example`,'seen');
 await full.run(NOW,{engine:async()=>{calls++;return ['ny.example'];},limit:60});assert.equal(calls,0,'not while many sites wait for a score');
});

// Outside review of 26 Dec 2026, findings 11, 12 and 15. Before this a company kept and later refused went on teaching
// the kept side, a page that failed once was never read again, and a source that failed looked like an empty answer.
test('a company whose verdict changed is learned again on its new side',async t=>{
 const w=await world(t);list(w.f);await w.run();
 const before=w.row();assert.deepEqual([before.model.kept,before.model.refused,before.learned['skib3.example'],before.learned['butik3.example']],[22,22,2,3]);
 w.f.DB.raw.prepare("UPDATE company_market_map SET state='refused',score=NULL,row_json=? WHERE domain='skib3.example'").run(JSON.stringify({profiles:'icp-core',check:'excluded'}));
 w.opened.length=0;const run=await w.run(NOW+HOUR),after=w.row();
 assert.deepEqual([run.relearned,run.learned,w.opened.filter(d=>d==='skib3.example').length],[1,1,1]);
 assert.deepEqual([after.model.kept,after.model.refused,after.learned['skib3.example'],after.model.turned],[21,23,3,1],'the turn is counted, so saved site scores age by it');
 assert.equal(after.model.words.rederi[0],before.model.words.rederi[0]-1,'its words leave the kept side');assert.equal(after.model.words.rederi[1],(before.model.words.rederi[1]||0)+1);
 w.opened.length=0;assert.equal((await w.run(NOW+2*HOUR)).relearned,0);assert.ok(!w.opened.includes('skib3.example'),'once is enough');
 const m=unlearn({kept:0,refused:1,words:{a:[0,1]}},['a','b'],true);assert.deepEqual(m,{kept:0,refused:1,words:{a:[0,1]}},'no count falls below zero');
});
test('a judged site whose page could not be read is asked again a month later, not the next hour',async t=>{
 const w=await world(t);list(w.f);let down=true;
 const read=async url=>{const d=new URL(url).hostname;w.opened.push(d);if(d==='skib5.example'&&down)throw new Error('timeout');return {data:page(/^(?:skib|tanker)/.test(d)?SHIP:SHOP)};};
 const first=await w.run(NOW,{read});assert.equal(first.learned,43);assert.equal(w.row().learned['skib5.example'],-Math.floor(NOW/DAY));
 down=false;w.opened.length=0;await w.run(NOW+HOUR,{read});assert.ok(!w.opened.includes('skib5.example'),'not the next hour');
 const later=await w.run(NOW+30*DAY,{read});assert.equal(later.learned,1);assert.deepEqual([w.row().learned['skib5.example'],w.row().model.kept],[2,22]);
 // A row saved before this change holds 0 for a failed read: it is asked again at once.
 const old=w.row();old.learned['skib5.example']=0;old.model.kept=21;w.f.DB.raw.prepare("UPDATE company_site_kinds SET row_json=?").run(JSON.stringify(old));
 assert.equal((await w.run(NOW+31*DAY,{read})).learned,1);assert.equal(w.row().learned['skib5.example'],2);
});
test('a source that could not be asked makes the hour partial, never a completed empty run',async t=>{
 const w=await world(t);list(w.f);
 const run=await w.run(NOW,{winners:async()=>{throw new Error('register down');}});
 assert.deepEqual([run.status,run.unasked,run.learned],['partial',1,44]);
 const held=await world(t);list(held.f);const second=await held.run(NOW,{held:async()=>{throw new Error('index down');}});
 assert.equal(second.status,'partial');assert.ok(second.unasked>=1);assert.equal(second.learned,44,'the pages are read the ordinary way');
});
