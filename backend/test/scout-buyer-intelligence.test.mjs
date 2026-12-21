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
test('a later website pass keeps only completed same-job and same-company checks',()=>{
 const next={...c,checks:{web:'empty'}},prior={...c,checks:{web:'paused',profiles:'routes',apollo:'disabled'},profiles:currentProfiles(c,[x]),masked:2};
 const result=retainIntelligence(next,prior,true);
 assert.equal(result.profiles.length,1);assert.equal(result.masked,2);
 assert.deepEqual(result.checks,{web:'empty',profiles:'routes',apollo:'disabled'});
 assert.equal(retainIntelligence(next,prior,false),next);
 for(const k of ['company','domain','market'])assert.equal(retainIntelligence(next,{...prior,[k]:'other'},true),next);
});
