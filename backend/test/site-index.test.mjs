import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId,foreignWorkspaceId} from './buyer-research-jobs-fixture.mjs';
import {pageKind,pagesToRead,pageText,linkedSites,readSite,runSiteIndex,searchSites,searchMarket,siteIndexStatus,matchFor,unmetSites,siteMaker,noBuyer,heldFrontPages,NAMED_BY,COMMON_FROM} from '../src/site-index.js';

// Scout's own search engine (Edgars, 25 Dec 2026). Companies, people and pages are invented; the trades differ on purpose.
const NOW=Date.parse('2026-12-25T12:00:00Z'),DAY=864e5;
function indexDb(){
 const raw=new DatabaseSync(':memory:');raw.exec('PRAGMA foreign_keys=ON');const dir=new URL('../migrations-site-index/',import.meta.url);
 for(const file of fs.readdirSync(dir).sort())raw.exec(fs.readFileSync(new URL(file,dir),'utf8'));
 const prepare=text=>{let args=[];const s={bind(...v){args=v;return s;},first:async()=>raw.prepare(text).get(...args)||null,all:async()=>({results:raw.prepare(text).all(...args)}),run:async()=>raw.prepare(text).run(...args)};return s;};
 let tail=Promise.resolve();
 return {raw,prepare,batch(list){const done=tail.then(async()=>{raw.exec('BEGIN');try{for(const s of list)await s.run();raw.exec('COMMIT');}catch(e){raw.exec('ROLLBACK');throw e;}});tail=done.catch(()=>{});return done;}};
}
const MENU=d=>`[Forside](https://${d}/)\n${d.startsWith('halbyg')?`[Stålhaller](https://${d}/staalhaller)\n`:''}[English](https://${d}/en-gb/)\n[Ydelser](https://${d}/ydelser)\n[Referencer](https://${d}/referencer)\n[Om os](https://${d}/om-os)\n[Medarbejdere](https://${d}/medarbejdere)\n[Kontakt](https://${d}/kontakt)\n[Privatliv](https://${d}/privatlivspolitik)\n[Brochure](https://${d}/brochure.pdf)\n`;
const SITES={
 'halbyg.example':{'/':'# Vi bygger stålhaller til industri og landbrug\nVærkstedsvej 1, 8000 Aarhus','/staalhaller':'Isolerede stålhaller med egen montage og svejsning.','/ydelser':'Projektering, montage og totalentreprise.','/referencer':'Lagerhal opført for [Nordfrost](https://www.nordfrost.example/) i Horsens.','/om-os':'Familieejet virksomhed siden 1971.','/medarbejdere':'Anna Berg, indkøbschef\nJens Lund, direktør','/kontakt':'Ring til os på hverdage mellem 8 og 16.'},
 'advokat.example':{'/':'# Advokater i erhvervsret og fast ejendom\nHavnegade 4, 5000 Odense','/ydelser':'Rådgivning om kontrakter, tvister og insolvens.','/medarbejdere':'Mette Holm, partner\nLise Dam, økonomichef','/kontakt':'Kontoret er åbent alle hverdage fra 9 til 15.'},
 'smed.example':{'/':'# Smedearbejde og trapper\nIndustrivej 9, 8700 Horsens','/kontakt':'Værkstedet har åbent fra 7 til 15 alle hverdage.'}
};
const reader=(opened=[],sites=SITES)=>async url=>{const u=new URL(url),d=u.hostname.replace(/^www\./,'');opened.push(d+u.pathname);const text=sites[d]?.[u.pathname];if(text===undefined)throw Object.assign(new Error('404'),{status:404});return {data:{markdown:MENU(d)+text,metadata:{title:d.split('.')[0],url}}};};
const free={robots:async()=>''};
const put=(f,domain,state='seen',extra={},id=workspaceId,market='denmark')=>f.DB.raw.prepare('INSERT INTO company_market_map(workspace_id,market,domain,state,score,row_json) VALUES(?,?,?,?,?,?)').run(id,market,domain,state,state==='graded'?85:null,JSON.stringify(extra));
const list=f=>f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json,updated_at) VALUES(?,?,?,'x','complete','{}','{}','2026-12-24 10:00:00')").run(crypto.randomUUID(),workspaceId,f.users.owner.id);
async function world(t){const f=await buyerJobsFixture(t),SITE_INDEX=indexDb(),opened=[];t.after(()=>SITE_INDEX.raw.close());f.env.SITE_INDEX=SITE_INDEX;list(f);
 return {f,opened,raw:SITE_INDEX.raw,run:(now=NOW,more={})=>runSiteIndex(f.env,{now,...free,read:reader(opened),...more})};}

test('the kind of a page is read from its link in the languages of the markets, never from a trade',()=>{
 for(const [text,kind] of [['Ydelser','work'],['Leistungen','work'],['Practice areas','work'],['Referencer','projects'],['Realizacje','projects'],['Om os','about'],['Über uns','about'],['Medarbejdere','staff'],['Kontakt os','contact'],['Stålhaller','other']])assert.equal(pageKind(text,'https://a.example/x'),kind,text);
 assert.equal(pageKind('Læs mere','https://a.example/vores-ydelser/'),'work');
});
test('the pages chosen tell what the company does first; files, private pages and other sites are not opened',()=>{
 const home={url:'https://halbyg.example/',markdown:MENU('halbyg.example')+'[Presse](https://avis.example/om-os)'},found=pagesToRead(home,'halbyg.example');
 assert.deepEqual(found.map(p=>new URL(p.url).pathname),['/ydelser','/referencer','/om-os','/medarbejdere','/kontakt','/staalhaller']);
 assert.equal(pagesToRead(home,'halbyg.example',2).length,2);
});
test('menu lines are kept once, and links leave a trail to other companies',()=>{
 const front=pageText('Forside\nMenu\nVi bygger'),page=pageText('Forside\nMenu\nMontage [her](https://a.example/x)',front.lines);
 assert.equal(page.text,'Montage her');
 assert.deepEqual(linkedSites([{kind:'projects',markdown:'[A](https://www.kunde.example/case) [B](https://egen.example/) [C](https://shop.egen.example/)'}],'egen.example'),[{d:'kunde.example',k:'projects'}]);
});
test('a site is read politely: robots.txt, a refusal ends it, and www is tried when the bare address is silent',async()=>{
 const opened=[];let site=await readSite('halbyg.example',{robots:async()=>'User-agent: *\nDisallow: /medarbejdere',read:reader(opened)});
 assert.equal(site.state,'read');assert.ok(!opened.includes('halbyg.example/medarbejdere'));assert.ok(site.pages.some(p=>p.kind==='contact'),'pages after a closed one are still read');
 assert.deepEqual(site.links,[{d:'nordfrost.example',k:'projects'}]);
 assert.equal((await readSite('halbyg.example',{robots:async()=>'User-agent: *\nDisallow: /',read:reader()})).state,'refused');
 let asked=0;site=await readSite('nej.example',{...free,read:async()=>{asked++;throw Object.assign(new Error('403'),{status:403});}});assert.deepEqual([site.state,asked],['refused',1]);
 const only=reader();site=await readSite('smed.example',{...free,read:async url=>{if(!url.includes('//www.')&&new URL(url).pathname==='/')throw new Error('certificate');return only(url);}});assert.equal(site.state,'read');
 assert.equal((await readSite('flyttet.example',{...free,read:async()=>({data:{markdown:'Et helt andet firma med en lang tekst på siden',metadata:{url:'https://anden.example/'}}})})).state,'failed');
});
test('the job fills the engine from the market map and leaves out what is no company site',async t=>{
 const w=await world(t);put(w.f,'halbyg.example','graded',{company:'Halbyg A/S'});put(w.f,'advokat.example');put(w.f,'smed.example','refused',{check:'excluded'});put(w.f,'portal.example','refused',{check:'company_or_website_missing'});put(w.f,'nede.example');put(w.f,'fremmed.example','seen',{},foreignWorkspaceId);
 const result=await w.run();assert.deepEqual([result.status,result.due,result.read,result.unanswered,result.unsaved],['completed',4,3,1,0]);
 assert.ok(!w.opened.some(p=>/portal|fremmed/.test(p)),'a workspace without a recent list is not read for');
 w.opened.length=0;assert.equal((await w.run(NOW+DAY)).due,0);assert.deepEqual(w.opened,[]);
 assert.equal((await w.run(NOW+4*DAY)).due,1,'a silent site is tried again after three days');
 const status=await siteIndexStatus(w.f.env);assert.equal(status.on,true);assert.ok(status.pages>=10);
 // A month later the site has changed: old words are gone, new ones are found.
 w.f.DB.raw.prepare("UPDATE company_lists SET updated_at='2027-01-24 10:00:00'").run();
 await w.run(NOW+31*DAY,{read:reader([],{...SITES,'smed.example':{'/':'# Vi laver nu altaner og rækværk til boliger'}})});
 const ask=query=>searchSites(w.f.env,{query,market:'Denmark'}).then(a=>a.companies.map(c=>c.domain));
 assert.deepEqual(await ask('altaner'),['smed.example']);assert.deepEqual(await ask('trapper'),[]);
 // Then it refuses us: what was held of it is deleted. A site that is only silent keeps its pages for three months.
 await w.run(NOW+62*DAY,{read:async url=>{throw url.includes('smed')?Object.assign(new Error('403'),{status:403}):new Error('timeout');}});
 w.f.DB.raw.prepare("UPDATE company_lists SET updated_at='2027-02-24 10:00:00'").run();await w.run(NOW+62*DAY,{read:async url=>{throw url.includes('smed')?Object.assign(new Error('403'),{status:403}):new Error('timeout');}});
 assert.deepEqual(await ask('altaner'),[]);assert.deepEqual(await ask('stålhaller'),['halbyg.example']);
});
test('a question is answered by what the whole site says, endings and accents included',async t=>{
 const w=await world(t);for(const d of Object.keys(SITES))put(w.f,d);await w.run();
 const top=async(query,more={})=>(await searchSites(w.f.env,{query,market:'denmark',...more})).companies;
 assert.equal((await top('stålhal montage near Aarhus med indkøbschef'))[0].domain,'halbyg.example');
 assert.equal((await top('insolvens Odense'))[0].domain,'advokat.example');
 assert.deepEqual((await top([['svejsning','smedearbejde'],['Horsens']])).map(c=>c.domain).sort(),['halbyg.example','smed.example']);
 const [first]=await top('indkøbschef');assert.deepEqual([first.found[0].kind,first.found[0].url],['staff','https://halbyg.example/medarbejdere']);assert.match(first.found[0].text,/Anna Berg, indkøbschef/);
 assert.deepEqual(await top('stålhal',{market:'germany'}),[]);assert.deepEqual(await top('stålhal',{only:[]}),[]);assert.deepEqual(await top('stålhal',{only:['smed.example']}),[]);
 for(const odd of ['','""','* OR NEAR(','title:x" AND','a'.repeat(400)])assert.ok(Array.isArray(await top(odd)),odd);
 assert.equal(matchFor(['Stålhal','fast ejendom','el']),'"stålhal" * OR "fast ejendom" * OR "el"');
});
test('a site met in a second country is searchable there without being read again',async t=>{
 const w=await world(t);put(w.f,'halbyg.example');await w.run();w.opened.length=0;put(w.f,'halbyg.example','seen',{},workspaceId,'germany');await w.run(NOW+DAY);
 assert.deepEqual(w.opened,[]);for(const market of ['denmark','germany'])assert.equal((await searchSites(w.f.env,{query:'stålhaller',market})).total,1);
});
test('pages are shared between workspaces; a score, a state and a given name are not',async t=>{
 const w=await world(t);put(w.f,'halbyg.example','graded',{company:'Halbyg A/S'});put(w.f,'advokat.example');await w.run();
 const mine=await searchMarket(w.f.env,workspaceId,{query:'stålhaller',market:'Denmark'}),one=mine.companies[0];assert.deepEqual([one.company,one.state,one.graded,mine.searched],['Halbyg A/S','graded',85,2]);
 const other=(await searchMarket(w.f.env,foreignWorkspaceId,{query:'stålhaller',market:'Denmark'})).companies[0];assert.deepEqual([other.domain,other.company,other.state,other.graded],['halbyg.example','halbyg','new',null]);
 const get=user=>app.fetch(new Request('https://app.fixture.test/api/company-lists?workspace_id='+workspaceId+'&market=Denmark&site_search='+encodeURIComponent('stålhaller'),{headers:{Cookie:'leadintel_session='+user.token}}),w.f.env,{waitUntil(){}});
 const answer=await get(w.f.users.owner);assert.equal(answer.status,200);assert.equal((await answer.json()).siteSearch.companies[0].domain,'halbyg.example');assert.notEqual((await get(w.f.users.foreign)).status,200);
});
test('the minute trigger starts it every fifth minute, and without its database nothing happens',async t=>{
 const w=await world(t),started=[];const jobs=new Proxy({runSiteIndex:async()=>{started.push(1);return {};}},{get:(target,name)=>target[name]||(async()=>({}))});
 const tick=async(minute,env)=>{const waits=[];await app.scheduled({cron:'* * * * *',scheduledTime:Date.parse('2026-12-25T12:00:00Z')+minute*6e4},env,{waitUntil:p=>waits.push(p)},jobs);await Promise.all(waits);};
 await tick(2,w.f.env);await tick(3,w.f.env);assert.equal(started.length,1);
 const {SITE_INDEX,...without}=w.f.env;await tick(7,without);assert.equal(started.length,1);
 assert.deepEqual(await runSiteIndex(without),{status:'completed',off:true});assert.deepEqual((await searchSites(without,{query:'x'})).companies,[]);assert.deepEqual(await siteIndexStatus(without),{on:false});
});

// Danish addresses, since a linked site is taken for a country by its ending. All invented.
const LINKED={
 'halbyg.dk':{'/':'# Vi bygger stålhaller\nLagerhal opført for [Nordfrost](https://www.nordfrost.dk/om) og [Kran](https://kran.dk/). Se [portalen](https://portal.dk/), [vores shop](https://shop.nordfrost.dk/), [tysk partner](https://partner.de/) og [kendt](https://smed.dk/).'},
 'smed.dk':{'/':'# Smedearbejde og trapper i stål\nHjemmeside fra [bureauet](https://bureau.dk/).'},
 'maler.dk':{'/':'# Malerarbejde til erhverv og private\nHjemmeside fra [bureauet](https://bureau.dk/).'},
 'murer.dk':{'/':'# Murerarbejde og facader til boliger\nHjemmeside fra [bureauet](https://bureau.dk/).'},
 'toemrer.dk':{'/':'# Tømrerarbejde og tage til hele byen\nHjemmeside fra [bureauet](https://bureau.dk/).'},
 'nordfrost.dk':{'/':'# Frostlager og kølehuse med montage af stålreoler\nVores leverandør er [Reol](https://reol.dk/).','/kontakt':'Ring til lageret på hverdage mellem 8 og 16.'},
 'bureau.dk':{'/':'# Hjemmesider til håndværkere i hele landet'}
};
test('the engine follows the links of the map\'s sites one step, to plain addresses of the same country',async t=>{
 const w=await world(t),read=reader(w.opened,LINKED),run=(now=NOW)=>w.run(now,{read});
 for(const d of ['halbyg.dk','smed.dk','maler.dk','murer.dk','toemrer.dk'])put(w.f,d);put(w.f,'portal.dk','refused',{check:'company_or_website_missing'});
 const first=await run();assert.deepEqual([first.read,first.followed,first.found,first.linked],[5,0,0,0],'links are followed once a site is read');
 w.opened.length=0;const second=await run(NOW+3e5);assert.deepEqual([second.followed,second.found,second.linked],[5,3,2],JSON.stringify(second));
 const found=Object.fromEntries(w.raw.prepare('SELECT domain,market,sources_json FROM found_sites').all().map(r=>[r.domain,[r.market,JSON.parse(r.sources_json).length]]));
 assert.deepEqual(found,{'nordfrost.dk':['denmark',1],'kran.dk':['denmark',1],'bureau.dk':['denmark',NAMED_BY+1]},'no shop address, no other country, nothing the map knows or has refused as no company');
 assert.ok(w.opened.includes('nordfrost.dk/')&&w.opened.includes('kran.dk/')&&!w.opened.some(p=>/bureau|portal|partner|shop/.test(p)),'an address every site names is not read');
 assert.deepEqual((await searchSites(w.f.env,{query:'kølehuse',market:'Denmark'})).companies.map(c=>c.domain),['nordfrost.dk']);
 // A list then judges a found address to be no company's site: it is not read again when its month is over.
 const third=await run(NOW+6e5);assert.deepEqual([third.followed,third.found,third.linked],[1,0,0],'a found site is not followed further, and an old link is not asked for again at once');
 assert.equal(w.raw.prepare("SELECT COUNT(*) n FROM found_sites WHERE domain='reol.dk'").get().n,0);
 w.opened.length=0;await run(NOW+4*DAY);assert.ok(!w.opened.includes('kran.dk/'),'not after three days');
 // Once a list has met the found company its links are followed too, and nothing is counted twice.
 put(w.f,'nordfrost.dk','graded');w.f.DB.raw.prepare("UPDATE company_lists SET updated_at='2027-01-24 10:00:00'").run();
 await run(NOW+31*DAY);const later=await run(NOW+31*DAY+3e5);assert.ok(later.followed>=6,JSON.stringify(later));
 assert.deepEqual(w.raw.prepare("SELECT domain,json_array_length(sources_json) n FROM found_sites WHERE domain IN ('kran.dk','reol.dk') ORDER BY domain").all().map(r=>[r.domain,r.n]),[['kran.dk',1],['reol.dk',1]]);
 put(w.f,'kran.dk','refused',{check:'listed_site_not_found'});w.opened.length=0;w.raw.prepare("UPDATE sites SET next_at='2027-01-01T00:00:00.000Z' WHERE domain='kran.dk'").run();await run(NOW+32*DAY);assert.ok(!w.opened.includes('kran.dk/'),'refused as no company site since');
 // A found site that is read stays counted: named by more sites later it is an agency after all.
 w.raw.prepare("UPDATE sites SET followed_at=NULL,links_json=json_insert(links_json,'$[#]',json_object('d','nordfrost.dk','k','home')) WHERE domain IN ('smed.dk','maler.dk','murer.dk')").run();await run(NOW+32*DAY+3e5);
 assert.equal(w.raw.prepare("SELECT json_array_length(sources_json) n FROM found_sites WHERE domain='nordfrost.dk'").get().n,4);
});
test('countries take turns when more sites wait than one run reads, and the run says how many still wait',async t=>{
 const w=await world(t);for(let i=0;i<6;i++)put(w.f,'a'+i+'.example');put(w.f,'z1.example','seen',{},foreignWorkspaceId,'germany');put(w.f,'z2.example','seen',{},foreignWorkspaceId,'germany');
 w.f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json,updated_at) VALUES(?,?,?,'x','complete','{}','{}','2026-12-24 10:00:00')").run(crypto.randomUUID(),foreignWorkspaceId,w.f.users.foreign.id);
 const first=await w.run(NOW,{limit:4});assert.deepEqual([first.due,first.waiting],[8,4]);
 assert.deepEqual([...new Set(w.opened.map(p=>p.split('/')[0]))].sort(),['a0.example','a1.example','z1.example','z2.example'],'the small country is not left behind the large one');
});
test('a learned word that stands on more than three sites in ten of a country counts for nothing',async t=>{
 const w=await world(t);put(w.f,'halbyg.example','seen',{},foreignWorkspaceId);put(w.f,'smed.example','seen',{},foreignWorkspaceId);w.f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json,updated_at) VALUES(?,?,?,'x','complete','{}','{}','2026-12-24 10:00:00')").run(crypto.randomUUID(),foreignWorkspaceId,w.f.users.foreign.id);await w.run();
 const learned=[['stålhaller'],['svejsning'],['montage'],['smedearbejde'],['altaner'],['erhvervsbyggeri']],ask=(more={})=>unmetSites(w.f.env,workspaceId,{market:'Denmark',words:['smede'],strong:learned,...more});
 assert.deepEqual(await ask(),['halbyg.example'],'three learned words in a small country');
 for(let i=0;i<COMMON_FROM;i++){const d='fyld'+i+'.example';w.raw.prepare("INSERT INTO sites(domain,markets,state,title,pages,read_at,next_at) VALUES(?,'|denmark|','read','Fyld',1,'2026-12-25T12:00:00.000Z','2027-01-25T12:00:00.000Z')").run(d);w.raw.prepare("INSERT INTO pages(domain,kind,url,title,body,read_at) VALUES(?,'home',?,'Fyld','Vi leverer montage og service til alle kunder','2026-12-25T12:00:00.000Z')").run(d,'https://'+d+'/');}
 assert.deepEqual(await ask(),[],'"montage" now stands on nearly every site: two words are left');assert.deepEqual(await ask({second:true}),['halbyg.example']);
});
test('a seller\'s own reference customer is still found and read for the other workspaces, and never offered to that seller',async t=>{
 const w=await world(t),read=reader(w.opened,LINKED),run=(now=NOW)=>w.run(now,{read});
 put(w.f,'halbyg.dk');put(w.f,'nordfrost.dk','refused',{check:'own_or_reference_site'});put(w.f,'kran.dk','refused',{check:'register_inactive'});
 await run();await run(NOW+3e5);await run(NOW+6e5);
 assert.ok(w.opened.includes('nordfrost.dk/'),'one workspace\'s reference customer is a company like any other for the rest');
 assert.ok(!w.opened.includes('kran.dk/'),'a closed company is closed for everyone');
 const offer=id=>unmetSites(w.f.env,id,{market:'Denmark',words:['montage','stålreoler']});
 assert.deepEqual(await offer(foreignWorkspaceId),['nordfrost.dk']);assert.deepEqual(await offer(workspaceId),[]);
});
test('companies a workspace has never met are named by its trade words, two of several at least, and never its own',async t=>{
 const w=await world(t);for(const d of Object.keys(SITES))put(w.f,d,'seen',{},foreignWorkspaceId);
 w.f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json,updated_at) VALUES(?,?,?,'x','complete','{}','{}','2026-12-24 10:00:00')").run(crypto.randomUUID(),foreignWorkspaceId,w.f.users.owner.id);await w.run();
 const ask=(words,id=workspaceId,more={})=>unmetSites(w.f.env,id,{market:'Denmark',words,...more});
 assert.deepEqual(await ask(['stål','montage','smede']),['halbyg.example'],'"stål" finds "stålhaller"; the smith carries one word of three');
 assert.deepEqual(await ask(['smede']),['smed.example'],'a single word is all there is to ask');
 assert.deepEqual(await ask(['stål','montage'],foreignWorkspaceId),[],'what a workspace has met is not new to it');
 // Six or more learned words replace the trade words: whole words, in any of their spellings, and three of them.
 const learned=[['stålhaller','stålhal'],['svejsning'],['totalentreprise','totalentrepriser'],['smedearbejde'],['altaner'],['erhvervsbyggeri']];
 assert.deepEqual(await ask(['smede'],workspaceId,{strong:learned}),['halbyg.example'],'the hall builder carries three learned words; the smith one, and its trade word no longer counts');
 assert.deepEqual(await ask(['smede'],workspaceId,{strong:[['stål'],['svejs'],['total'],['smede'],['altan'],['erhverv']]}),[],'a learned word is a whole word, not a beginning');
 assert.deepEqual(await ask(['stål','montage','smede'],workspaceId,{strong:learned.slice(0,5)}),['halbyg.example'],'too few learned words: the trade words are asked as before');
 assert.deepEqual(await ask(['smede'],workspaceId,{strong:learned.slice(0,5)}),['smed.example']);
 // The second choice: companies that carry exactly two of the learned words, asked for when those with three run out.
 const more=[...learned,['trapper']];
 assert.deepEqual(await ask(['smede'],workspaceId,{strong:more}),['halbyg.example']);assert.deepEqual(await ask(['smede'],workspaceId,{strong:more,second:true}),['smed.example'],'two learned words, not three');
 assert.deepEqual(await ask(['smede'],workspaceId,{strong:learned,second:true}),[],'one learned word is in neither group');assert.deepEqual(await ask(['stål','montage','smede'],workspaceId,{strong:learned.slice(0,5),second:true}),[],'no second choice among trade words');
 // A web or advertising firm names its clients' trades; its title tells, unless that business is the workspace's own trade.
 w.raw.prepare("UPDATE sites SET title='Nordweb – Webdesign & Online Marketing' WHERE domain='halbyg.example'").run();
 assert.deepEqual(await ask(['stål','montage','smede']),[]);assert.deepEqual(await ask(['stål','montage','webdesign']),['halbyg.example']);
 w.raw.prepare("UPDATE sites SET title='Halbyg A/S' WHERE domain='halbyg.example'").run();
 assert.ok(!siteMaker('Nordweb – Webdesign & Online Marketing',['marketing']),'the second business named is the workspace\'s own');assert.ok(!siteMaker('Online Marketing & Webdesign',['webdesign']));assert.ok(siteMaker('Webdesign & Online Marketing',['stål','ma']));
 for(const title of ['Kompas – Dit Digitale Bureau','Full-service reklamebureau i Horsens','Marketinghus – Digitales Marketing für den Mittelstand','Werbeagentur Passau','Internetagentur | Web Design','Hjemmesider & Online Markedsføring','SEO Agentur Hamburg','Jeres marketingpartner – digitalt og på tryk'])assert.ok(siteMaker(title),title);
 for(const title of ['Engineering til metalindustrien','Vikarbureau til industrien','Norican Group: Foundry Tech & Digital Solutions','Stahlbau Müller GmbH','Strøm og datakommunikation','Museo del Acero','Hjemmeside - Nortabyg',''])assert.ok(!siteMaker(title),title);
 // A trade body, a magazine, a school or a careers site writes about the trade without doing its work.
 w.raw.prepare("UPDATE sites SET title='Nordisk Stålforening – brancheforening for smede' WHERE domain='halbyg.example'").run();
 assert.deepEqual(await ask(['stål','montage','smede']),[]);assert.deepEqual(await ask(['stål','montage','forening']),['halbyg.example'],'unless such bodies are the workspace\'s own trade');
 w.raw.prepare("UPDATE sites SET title='Halbyg A/S' WHERE domain='halbyg.example'").run();
 for(const title of ['Fachverband des Nordhandels e.V.','Verein Norddeutscher Giesser','Wirtschaftsvereinigung Nordstahl','Handwerkskammer Nordtal','Allianz für Industrie','Initiative Leichtbau','Brancheorganisation for leverandører','Kontrolordning for trapper','Das Luftfahrtmagazin','Regionale Wirtschaftsmagazine','Industrietrends & Techniknews','Nyheder om byggeri','Jobbörse und Nachrichtenportal','Das Branchenportal für Stahlbau','BLOG | Nord Hahn','Internationale Fachmesse für Blech','Videnscentre for industrien','Find din erhvervsuddannelse','Ausbildung im Handwerk','Berufsbildungszentrum Nordtal','Home - Metallbau Nord Karriere','Jobs in Ihrer Nähe','B2B-Marktplatz für Industrie','Der Onlineshop für Profis','Pressebüro Nord','Nord Media Service'])assert.ok(noBuyer(title,'nord.example',['stål','montage']),title);
 for(const title of ['Portalschweißanlagen und Laserzellen','Hydrauliske presser og limmaskiner','Repair Workshop for Vessels','Gesellschaft für Stahlbau mbH','Klimakammer Hersteller','Messtechnik und Messen','Pallet Dispensers & Magazines','One-stop shop for robots','Vereinte Stahlwerke','Stahlbau Müller GmbH','Smede- og montagefirma','Organisationsberatung Nord',''])assert.ok(!noBuyer(title,'nordstaal.example',['stål','montage']),title);
 for(const domain of ['karriere-bei-nord.example','jobs-nord.example','nord-karriere.example','job.nord.example','zaun-shop.example','nord-profishop.example'])assert.ok(noBuyer('Nord GmbH',domain,['stål']),domain);
 assert.ok(noBuyer('Deutscher Stahlbauverband','nord.example',['stahlbau','montage']),'a trade word inside the name excuses nothing');assert.ok(!noBuyer('Deutscher Stahlbauverband','nord.example',['verband']));
 for(const domain of ['nord-workshop.example','jobsen-stahl.example','shopfitting-nord.example'])assert.ok(!noBuyer('Nord GmbH',domain,['stål']),domain);
 put(w.f,'halbyg.example','refused',{check:'excluded'});assert.deepEqual(await ask(['stål','montage']),[]);
 assert.deepEqual(await ask(['stål','montage'],workspaceId,{market:'Germany'}),[]);assert.deepEqual(await ask([]),[]);assert.deepEqual(await ask(['" OR *','(']),[]);
 const {SITE_INDEX,...without}=w.f.env;assert.deepEqual(await unmetSites(without,workspaceId,{market:'Denmark',words:['stål']}),[]);
});
test('held front pages are given to a job that would open the same sites again, while they are fresh',async t=>{
 const w=await world(t);put(w.f,'halbyg.example');put(w.f,'nede.example');await w.run();
 const held=await heldFrontPages(w.f.env,['halbyg.example','nede.example','ukendt.example'],{now:NOW});
 assert.deepEqual([...held.keys()],['halbyg.example']);assert.match(held.get('halbyg.example').markdown,/Vi bygger stålhaller/);assert.equal(held.get('halbyg.example').title,'halbyg');
 assert.equal((await heldFrontPages(w.f.env,['halbyg.example'],{now:NOW+60*DAY})).size,0);
 const {SITE_INDEX,...without}=w.f.env;assert.equal((await heldFrontPages(without,['halbyg.example'])).size,0);
});
