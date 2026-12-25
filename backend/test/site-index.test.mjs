import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId,foreignWorkspaceId} from './buyer-research-jobs-fixture.mjs';
import {pageKind,pagesToRead,pageText,linkedSites,readSite,runSiteIndex,searchSites,searchMarket,siteIndexStatus,matchFor} from '../src/site-index.js';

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
