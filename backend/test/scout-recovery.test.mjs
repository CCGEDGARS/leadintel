import test from 'node:test';
import assert from 'node:assert/strict';
import {recoverCards,recoveryRoute,learnOutcome} from '../src/scout-recovery.js';
import {scoutAllowedPage,relevantScoutCount} from '../src/scout-buyer-evidence.js';
import {rememberedRoutes} from '../src/scout-coverage.js';
import {buyerJobsFixture,workspaceId,foreignWorkspaceId} from './buyer-research-jobs-fixture.mjs';
const c={company:'Example GmbH',domain:'example.de',market:'Germany',crmId:'abc',buyerRoles:['Head of Procurement','Production Manager'],people:[]};
const base='https://example.de/',url=base+'de/einkauf',staff=base+'mitarbeiter';
const body='# Example GmbH\n## Ihre Ansprechpersonen im Einkauf\n**Zentraler Einkauf**\nEva Lind\ninfo@example.de\n**Direktion Süd**\nPer Holm';
const page=(markdown=body)=>scoutAllowedPage({markdown,url,sourceRead:true},c);
test('under-target role-first repair keeps only the exact published function and no inherited channel',()=>{
 const p=page(),people=recoverCards(c,[p]);
 assert.deepEqual(people.map(x=>[x.name,x.title,x.publicEmail]),[['Eva Lind','Zentraler Einkauf',undefined]]);
 assert.equal(relevantScoutCount({...c,people},[p]),1);
 assert.deepEqual(recoverCards({...c,people},[p]),[]);
 assert.deepEqual(recoverCards({...c,buyerRoles:['Installation Manager']},[p]),[]);
 const q=page('# Example GmbH\n#### Ansprechpartner\n**Einkauf**\nEva Lind\n**Produktionsleitung**\nJan Berg');
 assert.equal(recoverCards(c,[q]).length,2);
});
test('failed employer, stale, duplicate, job offer, ambiguous or unread cards stay out',()=>{
 for(const b of [body+'\nOther GmbH',body.replace('## Ihre','## Ehemalige\n## Ihre'),body+'\nEva Lind',body.replace('Eva Lind','Unser Team'),body.replace('Ihre Ansprechpersonen im Einkauf','Stellenangebote')])assert.deepEqual(recoverCards(c,[page(b)]),[]);
 for(const p of [{...page(),sourceRead:false},{...page(),url:'https://other.de/einkauf'},{...page(),scoutHold:'publisher_refused'}])assert.deepEqual(recoverCards(c,[p]),[]);
});
test('recovery uses only published safe routes in remaining slots and demotes failures',()=>{
 const home={url:base,scoutFirstParty:true,sourceRead:true,links:[staff,url,base+'team?token=1','https://other.de/team']};
 const run=(tasks=[],memory=new Map())=>recoveryRoute(c,[home],tasks,memory);
 assert.equal(run(),url);
 assert.equal(run([base,url]),staff);
 assert.equal(run([base,url,staff]),undefined);
 assert.equal(run([],new Map([['procurement',-1]])),staff);
 assert.equal(recoveryRoute(c,[home,{scoutHold:'publisher_refused'}],[],new Map()),undefined);
 assert.equal(recoveryRoute(c,[{...home,sourceRead:false}],[],new Map()),undefined);
});
test('learn only from scoped, completed evidence on reopening and disregard changed roles',async t=>{
 const {DB,users}=await buyerJobsFixture(t);
 const row={workspace_id:workspaceId,id:'next',domain:c.domain};
 const event={code:'scout_recovery_v1',before:0,after:1,kind:'procurement',read:true};
 const prior={...c,people:recoverCards(c,[page()])};
 DB.raw.prepare(`INSERT INTO buyer_research_jobs(id,workspace_id,requested_by,session_hash,domain,context_key,input_json,result_json,status,diagnostic_json)
 VALUES('old',?,?,?,?,'x',?,?,'needs_review',?)`).run(workspaceId,users.owner.id,users.owner.sessionTokenHash,c.domain,JSON.stringify({candidate:c,scoutCompanyListId:'l'}),JSON.stringify(prior),JSON.stringify([event]));
 const read=async(r=row,who=c)=>{const m=new Map();await rememberedRoutes(DB,r,who,m);return [...m];};
 assert.deepEqual(await read(),[]);
 DB.raw.prepare("INSERT INTO buyer_research_tasks(job_id,task_key,kind,request_value,status,result_json) VALUES('old','k','read',?,'complete',?)").run(url,JSON.stringify({url,sourceRead:true}));
 assert.deepEqual(await read(),[['procurement',1]]);
 // A finished run's bodies move to the archive after a day (26 Dec 2026): the lesson stays.
 DB.raw.exec("INSERT INTO buyer_research_task_archive(job_id,task_key,workspace_id,result_json) SELECT t.job_id,t.task_key,j.workspace_id,t.result_json FROM buyer_research_tasks t JOIN buyer_research_jobs j ON j.id=t.job_id WHERE t.job_id='old';UPDATE buyer_research_tasks SET result_json='{\"pruned\":\"superseded_run\"}' WHERE job_id='old'");
 assert.deepEqual(await read(),[['procurement',1]]);
 assert.deepEqual(await read({...row,workspace_id:foreignWorkspaceId}),[]);
 for(const diff of [{crmId:'other'},{market:'Austria'},{buyerRoles:['Production Manager']}])assert.deepEqual(await read(row,{...c,...diff}),[]);
 const m=new Map();
 learnOutcome(m,c,c,[{...event,after:0}],new Set([url]));
 learnOutcome(m,c,prior,[event],new Set([url]));
 assert.equal(m.get('procurement'),-1);
});
import {learningWindow} from '../src/scout-recovery.js';
test('prefer learned strategies only while below target, without adding slots',()=>{
 const pending=[{url:base+'kontakt'},{url:staff},{url}];
 assert.equal(learningWindow(pending,3,c,new Map()),1);
 assert.equal(pending[0].url,url);
 assert.equal(learningWindow(pending,2,c,new Map([['procurement',-1],['staff',1]])),1);
 assert.equal(pending[0].url,staff);
 assert.equal(learningWindow(pending,0,c,new Map([['staff',1]])),0);
 assert.equal(pending.length,3);
});
import {finishRecovery} from '../src/scout-recovery.js';
test('matching localized copies count once, conflicting titles and later rejected identities cannot earn credit',()=>{
 const first=page(),copy={...first,url:base+'einkauf'};
 const people=recoverCards(c,[first,copy]);
 assert.equal(people.length,1);
 assert.deepEqual(recoverCards(c,[first,{...copy,markdown:body.replace('Zentraler Einkauf','Produktionsleitung')}]),[]);
 const e={before:0,target:3};
 finishRecovery(e,{...c,people},[first]);
 assert.equal(e.after,1);
 finishRecovery(e,{...c,people},[{...first,scoutFirstParty:false}]);
 assert.equal(e.after,0);
 assert.doesNotMatch(JSON.stringify(e),/Eva|example/);
});
test('serialized job roles and role lists give the same target and learned ranking',()=>{
 const job={...c,buyerRoles:'Production Manager; Head of Procurement'};
 const pages=[page()],people=recoverCards(job,pages);
 assert.equal(relevantScoutCount({...job,people},pages),1);
 const memory=new Map();
 learnOutcome(memory,c,{...job,people},[{code:'scout_recovery_v1',before:0,after:1,kind:'procurement',read:true}],new Set([url]));
 assert.equal(memory.get('procurement'),1);
});
import {routeObservations,transferHints,transferWeight} from '../src/scout-transfer.js';
import {routeKind,recentDirectory} from '../src/scout-recovery.js';
test('prefer one Norwegian directory before processing a duplicate about roster',()=>{
 const pending=[{url:'https://example.no/kontakt/'},{url:'https://example.no/om/'}];
 assert.equal(learningWindow(pending,3,{market:'Norway'},new Map()),1);
 assert.equal(learningWindow(pending,0,{market:'Norway'},new Map()),0);
 assert.equal(pending.length,2);
});
test('short repeat window respects original date, refreshes and invalid evidence',()=>{
 const p={...page(),extractedAt:'2026-12-21T12:00:00Z'},now=Date.parse(p.extractedAt);
 assert.ok(recentDirectory(p,{},now+299999));
 for(const age of [-1,300000])assert.equal(recentDirectory(p,{},now+age),false);
 for(const key of ['refresh','recheck','paidResearch','websiteScanId','sourceShortlistId'])assert.equal(recentDirectory(p,{[key]:true},now),false);
 for(const change of [{sourceRead:false},{navigationOnly:true},{scoutHold:'publisher_refused'},{extractedAt:''}])assert.equal(recentDirectory({...p,...change},{},now),false);
});
test('cross-language transfer needs independent employers and stores only category outcomes',async t=>{
 const {DB,users}=await buyerJobsFixture(t);
 const row={workspace_id:workspaceId,domain:'example.no'};
 const target={...c,domain:row.domain,market:'Norge',buyerRoles:'Innkjøper'};
 const p=page(),who={...c,people:recoverCards(c,[p])};
 const signals=routeObservations(who,[p],routeKind);
 assert.deepEqual(signals,[['buying/procurement/localized',1],['production/procurement/localized',0]]);
 assert.deepEqual(routeObservations(who,[{...p,reused:true}],routeKind),[]);
 const add=(id,domain,values=signals)=>DB.raw.prepare(`INSERT INTO buyer_research_jobs(id,workspace_id,requested_by,session_hash,domain,context_key,input_json,result_json,status,diagnostic_json)
 VALUES(?,?,?,?,?,?,'{}','{}','needs_review',?)`).run(id,workspaceId,users.owner.id,users.owner.sessionTokenHash,domain,id,JSON.stringify([{code:'scout_transfer_v1',signals:values}]));
 const read=()=>transferHints(DB,row,target);
 add('one','a.de');add('two','a.de');add('three',target.domain);
 assert.equal((await read()).size,0);
 add('four','b.se');
 const learned=await read();
 assert.deepEqual([...learned],[['buying/procurement/localized',1]]);
 assert.equal(transferWeight(learned,'https://example.no/no/innkjop','procurement'),1);
 assert.equal(transferWeight(learned,'https://example.no/innkjop','procurement'),0.5);
 assert.equal((await transferHints(DB,{...row,workspace_id:foreignWorkspaceId},target)).size,0);
 add('five','d.nl');
 assert.equal((await transferHints(DB,row,{...target,buyerRoles:'Produksjonsleder'})).get('production/procurement/localized'),-1);
 DB.raw.exec("UPDATE buyer_research_jobs SET updated_at=datetime('now','-31 days')");
 assert.equal((await read()).size,0);
});
test('a full search on saved pages learns from every own page that prints the person',()=>{
 const contact='https://forge.example/kontakt/',card=name=>'[**'+name+'**](https://forge.example/x/) [Projektleder](https://forge.example/x/)';
 const page=(name,extra={})=>({url:contact,sourceRead:true,reused:true,markdown:card(name),...extra});
 const gave=(pages,person={},options={ownPages:true})=>Object.fromEntries(routeObservations({buyerRoles:'Project Manager',people:[{publicName:'Mia Holm',title:'Projektleder',identityStatus:'confirmed',publicNameUrl:'https://forge.example/haller/',...person}]},pages,routeKind,options));
 assert.deepEqual(gave([page('Mia Holm')]),{'project/contact/flat':1});
 assert.deepEqual(gave([page('Mia Holmgaard')]),{'project/contact/flat':0});
 assert.deepEqual(gave([page('Mia Holm')],{publicName:'Mia'}),{'project/contact/flat':0});
 assert.deepEqual(gave([page('Mia Holm')],{identityStatus:'pending'}),{'project/contact/flat':0});
 assert.deepEqual(gave([page('Mia Holm',{scoutFirstParty:true})],{},{}),{});
});
test('Norwegian project directory outcomes reorder German links without importing a name or URL',async t=>{
 const {DB,users}=await buyerJobsFixture(t);
 const target={...c,buyerRoles:['Projektleiter']};
 const row={workspace_id:workspaceId,domain:c.domain};
 for(const [id,title] of [['one','Prosjektleder/Senioringeniør'],['two','Prosjektleder mekanisk']]){
  const source='https://'+id+'.no/kontakt'+(id==='one'?'-oss':'')+'/';
  const signals=routeObservations({buyerRoles:'Project Manager',people:[{title,identityStatus:'confirmed',publicNameUrl:source}]},[{url:source,sourceRead:true,scoutFirstParty:true}],routeKind);
  DB.raw.prepare(`INSERT INTO buyer_research_jobs(id,workspace_id,requested_by,session_hash,domain,context_key,input_json,result_json,status,diagnostic_json)
 VALUES(?,?,?,?,?,?,'{}','{}','complete',?)`).run(id,workspaceId,users.owner.id,users.owner.sessionTokenHash,id+'.no',id,JSON.stringify([{code:'scout_transfer_v1',signals}]));
 }
 const hints=await transferHints(DB,row,target);
 const current=[staff,base+'de/kontakt',base+'kontakt'];
 const pending=current.map(url=>({url}));
 assert.equal(learningWindow(pending,2,target,new Map(),hints),2);
 assert.deepEqual(pending.map(e=>e.url),[current[2],current[1],current[0]]);
 const local={url:base,links:current,sourceRead:true,scoutFirstParty:true};
 assert.equal(recoveryRoute(target,[local],[],new Map(),hints),current[2]);
 assert.equal(recoveryRoute(target,[local],[],new Map([['staff',1]]),hints),staff);
 assert.equal(recoveryRoute(target,[local],current,new Map(),hints),undefined);
});
import {purchasingDesks} from '../src/scout-purchasing-desks.js';
import {directoryTimeout,readContactDirectory} from '../src/scout-directory.js';
test('allow slow German contact redirects and retain exact requested functions separately',()=>{
 assert.equal(directoryTimeout(base+'kontakt/','Germany'),8000);
 assert.equal(directoryTimeout(base+'about','Germany'),3000);
 assert.equal(directoryTimeout(base+'kontakt/','Norway'),5000);
 const current={...page('# Example GmbH\n#### Ansprechpartner\n**Einkauf**\nEva Lind\n**Produktionsleitung**\nJan Berg'),url:base+'kontakt-neu'};
 assert.ok(readContactDirectory(current));
 assert.ok(readContactDirectory({...current,url:base+"kontakt.html"}));
 assert.deepEqual(recoverCards(c,[current]).map(r=>r.title),['Einkauf','Produktionsleitung']);
});
const deskBody='# Example GmbH\n## Ihre Ansprechpersonen im Einkauf\n**Direktion Süd**\nEva Lind\n[+49 711 123 0](tel:+497111230)\n[einkauf-sued@example.de](mailto:einkauf-sued@example.de)';
test('department routes are review only, including after reload',()=>{
 const p=page(deskBody),desks=purchasingDesks(c,[p,p]);
 assert.equal(desks.length,1);
 assert.deepEqual(recoverCards(c,[p]),[]);
 const D=globalThis.LeadIntelDiscovery;
 const candidate={...c,website:base,buyerSearchMode:'user_selected_target',buyerDiscovery:{scoutReview:{company:c.company,domain:c.domain,market:c.market,items:[],desks}}};
 const saved=D.normalizeDiscoveryState(JSON.parse(JSON.stringify({selectedProspects:[candidate]}))).selectedProspects[0];
 assert.deepEqual(saved.buyerDiscovery.scoutReview.desks,desks);
 assert.deepEqual(saved.people,[]);
 assert.deepEqual(D.purchasingReviewRows(desks,'other.de'),[]);
 assert.deepEqual(D.purchasingReviewRows([{...desks[0],url:'https://example.de.evil.test/einkauf'}],c.domain),[]);
});
test('reject mismatched, private, stale and cross-employer department addresses',()=>{
 for(const bad of [deskBody.replace('mailto:einkauf','mailto:other'),deskBody.replaceAll('einkauf-sued','eva.lind'),deskBody.replaceAll('@example.de','@other.de'),deskBody.replace('Ihre','Ehemalige'),deskBody.replace('Direktion','Vertrieb')])
  assert.deepEqual(purchasingDesks(c,[page(bad)]),[]);
 const p=page(deskBody);
 for(const diff of [{scoutHold:'publisher_refused'},{navigationOnly:true},{sourceRead:false},{scoutFirstParty:false},{url:'https://other.de/einkauf'}])
  assert.deepEqual(purchasingDesks(c,[{...p,...diff}]),[]);
 assert.deepEqual(purchasingDesks(c,[p,page(deskBody.replace('Eva Lind','Anna Berg'))]),[]);
});
test('a later archive heading cannot suppress a current procurement section, historical parents still block it',()=>{
 assert.equal(purchasingDesks(c,[page(deskBody+'\n## Pressearchiv')]).length,1);
 assert.deepEqual(purchasingDesks(c,[page(deskBody.replace('# Example GmbH','# Archiv Example GmbH'))]),[]);
});
test('reads of other hosts do not use up the recovery slots',()=>{
 // Live 23 Dec 2026 (rsb-stahl.de): two policies.google.com reads from a cookie banner took two of three slots.
 const home={url:base,scoutFirstParty:true,sourceRead:true,links:[staff]};
 assert.equal(recoveryRoute(c,[home],['https://policies.google.com/privacy','https://policies.google.com/privacy?hl=de',base],new Map()),staff);
 assert.equal(recoveryRoute(c,[home],[base,base+'impressum',base+'leistungen'],new Map()),undefined);
});
test('German office and team-section pages are staff routes',async()=>{
 const {routeKind}=await import('../src/scout-recovery.js');
 // Expected buyers 22 Dec 2026: hallenbau-merkl.de/buero/ (Einkauf), dena-stahlform.de/contact_group/team-verwaltung/.
 for(const u of ['https://example.de/buero/','https://example.de/contact_group/team-verwaltung/','https://example.de/unser-team/','https://example.de/company/contact-person/'])assert.equal(routeKind(u),'staff',u);
 assert.equal(routeKind('https://example.de/leistungen/'),'');
});
test('a "Værkfører" or "Driftsleder" counts as the production person a page gave, however the address is written',()=>{
 const roles='Production Manager; Procurement Manager',page={url:'https://www.forge.example/medarbejdere/',sourceRead:true,scoutFirstParty:true};
 const gave=title=>Object.fromEntries(routeObservations({buyerRoles:roles,people:[{title,identityStatus:'confirmed',publicNameUrl:'https://forge.example/medarbejdere'}]},[page],routeKind));
 for(const title of ['Værkfører','Driftsleder','Betriebsleiter','Produktionschef'])assert.deepEqual(gave(title),{'buying/staff/flat':0,'production/staff/flat':1},title);
 assert.deepEqual(gave('Salgschef'),{'buying/staff/flat':0,'production/staff/flat':0});
});
