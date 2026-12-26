import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {retainIntelligence,currentProfiles,reviewedProfiles,scoutIntelligence,screenDirectory,selectivePayload} from '../src/scout-buyer-intelligence.js';
const ui=createRequire(import.meta.url)('../../customer/company-dossier-ui.js');
const D=globalThis.LeadIntelDiscovery;
const c={company:'Example Stahl GmbH',website:'https://example.de/',domain:'example.de',market:'Germany',buyerRoles:'Project Manager, Production Manager',crmId:'abc',people:[]};
const x={url:'https://www.xing.com/profile/Eva_Lind',title:'Eva Lind - Projektleiter Hochbau - Example Stahl GmbH | XING',
 description:'# Eva Lind\nAngestellt, Projektleiter Hochbau, Example Stahl GmbH\n* Bis heute 2 Jahre\n#### Projektleiter Hochbau\nExample Stahl GmbH'};
const li={url:'https://de.linkedin.com/in/eva-lind',title:'Eva Lind - Example Stahl GmbH | LinkedIn',description:'# Eva Lind\n**Project Manager**\n**Example Stahl GmbH**\n2023 - Present'};
const directory={name:'Eva Lind',title:'Project Manager',organization_name:c.company,email:'private@example.de',phone:'123456789'};
const opts={guard:async()=>{},record:()=>{},interrupt:e=>e.code==='CANCELED',signal:new AbortController().signal,task:async(k,id,fn)=>fn()};
test('explicit current exact employer and requested role only',()=>{
 assert.equal(currentProfiles(c,[x]).length,1);
 assert.equal(currentProfiles(c,[li]).length,1);
 for(const diff of [{title:x.title.replace('Hochbau','Other')},{description:x.description.replace('Bis heute','2019 - 2022')},{description:x.description.replace('# Eva','# Petra')},{url:x.url+'?token=q'},{url:x.url.replace('xing.com','xing.com.evil.example')},{description:x.description.replaceAll('GmbH','AG')}])
  assert.deepEqual(currentProfiles(c,[{...x,...diff}]),[]);
 assert.deepEqual(currentProfiles({...c,buyerRoles:['Installation Manager']},[x]),[]);
 assert.deepEqual(currentProfiles(c,[{...li,description:li.description.replace('Present','2024')}]),[]);
 assert.deepEqual(currentProfiles(c,[{...li,description:li.description.replace('GmbH','AG')}]),[]);
});
test('masked surnames, non-buyers and subsidiaries never corroborate a profile',()=>{
 const d=screenDirectory(c,[{...directory,name:'Eva',last_name_obfuscated:'L.'},{...directory,organization_name:'Example Stahl Service GmbH'},{...directory,title:'Assistant Project Manager'}]);
 assert.deepEqual(d,{named:[],masked:1});
 assert.equal(reviewedProfiles(c,currentProfiles(c,[x]),d)[0].source,'profile');
 assert.deepEqual(reviewedProfiles(c,currentProfiles(c,[x]),screenDirectory(c,[{...directory,title:'Production Manager'}])),[]);
 assert.deepEqual(reviewedProfiles(c,currentProfiles(c,[x,{...x,url:x.url+'2'}]),d),[]);
});
test('search-only fallback, scoped receipts, matched sources, and safe dossier reopening',async()=>{
 const receipts=new Map();let calls=0;
 const options={...opts,observed:[],task:async(k,key,fn)=>{if(!receipts.has(key))receipts.set(key,await fn());return receipts.get(key);},
 lookup:async q=>q.includes('xing.com')?[x]:[],apollo:async payload=>{
  calls++;assert.deepEqual(payload.q_organization_domains_list,['example.de']);assert.ok(payload.person_titles.includes('Projektleiter'));assert.equal(payload.per_page,10);
  return {people:[directory]};
 }};
 const r=await scoutIntelligence(c,options);
 assert.deepEqual(await scoutIntelligence(c,options),r);assert.equal(calls,1);
 assert.equal(r.profiles[0].source,'both');
 assert.doesNotMatch(JSON.stringify([...receipts]),/private@|123456789|description/);
 const saved=D.normalizeDiscoveryState({selectedProspects:[{...c,buyerSearchMode:'user_selected_target',buyerDiscovery:{scoutReview:{company:c.company,domain:c.domain,market:c.market,items:[],...r}}}]}).selectedProspects[0];
 assert.equal(saved.people.length,0);
 assert.match(ui.render(saved),/Profile and Apollo agree/);
 assert.doesNotMatch(ui.render({...saved,company:'Other GmbH'}),/Eva Lind/);
 assert.doesNotMatch(ui.render(saved),/mailto:/);
});
test('unavailable index leaves Apollo available, cancellation and missing scope stop dispatch',async()=>{
 const r=await scoutIntelligence(c,{...opts,lookup:async()=>{throw Error('offline')},apollo:async()=>({people:[directory]})});
 assert.equal(r.checks.profiles,'unavailable');assert.equal(r.profiles[0].source,'apollo');
 await assert.rejects(scoutIntelligence(c,{...opts,lookup:async()=>{throw Object.assign(Error('stopped'),{code:'CANCELED'})},apollo:assert.fail}),/stopped/);
 assert.equal(await scoutIntelligence({...c,website:'https://other.de/'},{...opts,lookup:assert.fail,apollo:assert.fail}),undefined);
 assert.deepEqual(selectivePayload({...c,buyerRoles:[]}).person_titles,[]);
});
// Live, 23 to 26 Dec 2026: the free index answered none of six profile lookups of this step (refused or too slow), so a
// company without staff on its website got no profile at all, although the buyer search's own profile search worked.
test('a failed free index hands the LinkedIn question to the buyer search and keeps its answer',async()=>{
 const asked=[];
 const r=await scoutIntelligence(c,{...opts,lookup:async()=>{throw Error('offline')},fallback:async q=>{asked.push(q);return [li];},apollo:async()=>({people:[]})});
 assert.equal(asked.length,1,'LinkedIn only: the profile search has no XING');
 assert.match(asked[0],/^site:linkedin\.com\/in\/ "Example Stahl GmbH" \("[^"]+"(?: OR "[^"]+")*\)$/);
 assert.equal(r.checks.profiles,'routes');assert.equal(r.profiles[0].name,'Eva Lind');assert.equal(r.profiles[0].source,'profile');
 const none=await scoutIntelligence(c,{...opts,lookup:async()=>{throw Error('offline')},fallback:async()=>{throw Error('refused')},apollo:async()=>({people:[]})});
 assert.equal(none.checks.profiles,'unavailable');
 await assert.rejects(scoutIntelligence(c,{...opts,lookup:async()=>{throw Error('offline')},fallback:async()=>{throw Object.assign(Error('stopped'),{code:'CANCELED'})},apollo:assert.fail}),/stopped/);
 const refused=[];
 const paused=await scoutIntelligence(c,{...opts,lookup:async()=>{throw Object.assign(Error('refused'),{code:'SCOUT_INDEX_PAUSED'})},fallback:async q=>{refused.push(q);return [li];},apollo:async()=>({people:[]})});
 assert.equal(refused.length,1,'a refusal at the first site still asks the buyer search once');assert.equal(paused.checks.profiles,'routes');
 const working=await scoutIntelligence(c,{...opts,lookup:async()=>[li],fallback:assert.fail,apollo:async()=>({people:[]})});
 assert.equal(working.checks.profiles,'routes','a working free index is not asked twice');
});
test('a later website pass keeps only completed same-job and same-company checks',()=>{
 const next={...c,checks:{web:'empty'}},prior={...c,checks:{web:'paused',profiles:'routes',apollo:'disabled'},profiles:currentProfiles(c,[x]),masked:2};
 const result=retainIntelligence(next,prior,true);
 assert.equal(result.profiles.length,1);assert.equal(result.masked,2);
 assert.deepEqual(result.checks,{web:'empty',profiles:'routes',apollo:'disabled'});
 assert.equal(retainIntelligence(next,prior,false),next);
 for(const k of ['company','domain','market'])assert.equal(retainIntelligence(next,{...prior,[k]:'other'},true),next);
});

import {indexProfiles,profileKey,secondaryProfiles} from '../src/scout-secondary-index.js';
const workspace='ws-index';
const query=site=>'site:'+site+' "'+c.company+'" ('+selectivePayload(c).person_titles.slice(0,5).join(' OR ')+')';
const q=query('xing.com/profile');
function memory(){
 const map=new Map();
 return {put:(k,v)=>map.set(k,v),get:k=>map.get(k)};
}
test('secondary index isolates scope and rejects stale, corrupted and cross-site evidence',async()=>{
 const store=memory(),at=Date.now();
 await indexProfiles(store,workspace,c,{q,hits:[x],at});
 const read=(id=workspace,company=c,term=q)=>secondaryProfiles(store,id,company,term,opts.signal);
 assert.deepEqual(await read(),[x]);
 await assert.rejects(read('another'));
 for(const key of ['domain','company','market'])await assert.rejects(read(workspace,{...c,[key]:'new'}));
 await assert.rejects(read(workspace,c,q+' extra'));
 await assert.rejects(indexProfiles(store,workspace,c,{q,hits:[li],at}));
 await assert.rejects(indexProfiles(store,workspace,c,{q,hits:[],at:at-900001}));
 const key=await profileKey(workspace,c,q);
 store.put(key,JSON.stringify({key,at:at-900001,hits:[x]}));await assert.rejects(read());
 store.put(key,'{}');await assert.rejects(read());
});
test('primary challenge still checks both secondary sites, preserves empty and unavailable separately',async()=>{
 const secondary=memory(),at=Date.now();
 let calls=0;
 const options={...opts,workspaceId:workspace,secondary,lookup:async()=>{calls++;throw Object.assign(Error('limited'),{status:429})},apollo:async()=>({people:[]})};
 assert.equal((await scoutIntelligence(c,options)).checks.profiles,'unavailable');
 for(const site of ['xing.com/profile','linkedin.com/in'])await indexProfiles(secondary,workspace,c,{q:query(site),hits:[],at});
 const empty=await scoutIntelligence(c,options);
 assert.equal(empty.checks.profiles,'empty');assert.equal(empty.secondaryReads,2);
 await indexProfiles(secondary,workspace,c,{q,hits:[x],at});
 const hit=await scoutIntelligence(c,options);
 assert.equal(hit.profiles[0].name,'Eva Lind');assert.equal(hit.secondaryReads,2);assert.equal(calls,1);
});
test('cancelled primary dispatch never starts the secondary and a stalled read can be aborted',async()=>{
 const stop=new AbortController();
 const pending=secondaryProfiles({get:()=>new Promise(()=>{})},workspace,c,q,stop.signal);
 setTimeout(()=>stop.abort(),10);
 await assert.rejects(pending,/abort/i);
 let calls=0;
 await assert.rejects(scoutIntelligence(c,{...opts,workspaceId:'ws-cancel',secondary:{get:()=>calls++},
 lookup:async()=>{throw Object.assign(Error('stop'),{code:'UNCERTAIN_DISPATCH'})},apollo:assert.fail}),/stop/);
 assert.equal(calls,0);
});

import {connectSnapshot} from './scout-connector-fixture.mjs';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {searchWorkspaceApolloPeople,apolloCapabilities} from '../src/service-integrations.js';
test('exact free connector result passes through the workspace adapter with both reveals off',async t=>{
 const {env,users}=await buyerJobsFixture(t);
 env.OAUTH_TOKEN_ENCRYPTION_KEY=Buffer.alloc(32,23).toString('base64');
 const payload=selectivePayload(c);
 const args={...payload,person_seniorities:['owner','founder','c_suite','partner','vp','head','director','manager']};
 const handle=await connectSnapshot(env,workspaceId,[{...c,entries:[{q,hits:[x],at:Date.now()}],apollo:{args,people:[directory]}}]);
 assert.deepEqual(await apolloCapabilities(env,workspaceId),{discovery:true,email:false,phone:false});
 const original=globalThis.fetch;
 try{
  globalThis.fetch=async (url,init)=>handle(url,init);
  const auth={userId:users.owner.id,guard:async()=>{}};
  const found=await searchWorkspaceApolloPeople(env,workspaceId,payload,auth);
  assert.equal(found.people[0].name,directory.name);
  assert.doesNotMatch(JSON.stringify(found),/private@|123456789/);
  await assert.rejects(searchWorkspaceApolloPeople(env,workspaceId,{...payload,person_titles:['Sales']},auth));
  await assert.rejects(searchWorkspaceApolloPeople(env,'storage-w2',payload,auth));
  assert.throws(()=>handle('https://api.apollo.io/api/v1/people/match',{method:'POST'}));
 }finally{globalThis.fetch=original}
});
test('private free binding supplies missing queries with no CRM data and rejects wrong queries or spend',async()=>{
 const source={searchFreeProfiles:async args=>{
  assert.deepEqual(args,{query:q,limit:10,maxCredits:0});
  return {q,credits:0,at:Date.now(),hits:[x]};
 }};
 const run=provider=>secondaryProfiles(memory(),workspace,c,q,opts.signal,provider);
 assert.deepEqual(await run(source),[x]);
 for(const diff of [{credits:1},{q:'wrong'},{at:1}]){
  await assert.rejects(run({searchFreeProfiles:async args=>({...await source.searchFreeProfiles(args),...diff})}));
 }
});
test('German connector planning starts from the saved role list before the ten-title cap',()=>{
 const buyerRoles=D.buyerSelectionRoles({decisionMakers:'Head of Procurement, Purchasing Manager, Project Manager, Production Manager, Installation Manager, Workshop Manager'});
 assert.deepEqual(selectivePayload({...c,buyerRoles}).person_titles,[
  'Einkaufsleiter','Projektleiter','Produktionsleiter','Werkstattleiter','Montageleiter',
  'Procurement Director','Head of Procurement','Purchasing Manager','Project Manager','Production Manager'
 ]);
});
