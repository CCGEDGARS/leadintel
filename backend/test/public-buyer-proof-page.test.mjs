import test from 'node:test';import assert from 'node:assert/strict';
import app from '../src/app.js';import {runBuyerResearchJobs} from '../src/buyer-research-runner.js';import {startBuyerJob,readBuyerJob} from '../src/buyer-research-store.js';
import {scoutPageHold} from '../src/scout-buyer-evidence.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
// A US state agency (25 Dec 2026): the page that put it on the list was its radio programme page. It names both radio
// managers with their addresses as "Title: Name — address", and the buyer search never opened it. Names here are invented.
const D=globalThis.LeadIntelDiscovery;
const page=(domain,lines)=>[{url:'https://'+domain+'/programs/radio',markdown:'# Radio\n\nWe run the statewide radio network. E-mail noc@'+domain+'.\n\n## Unit Leadership\n\n'+lines.join('\n\n')+'\n\n## How to join\n\nWrite to radio@'+domain+'.',sourceRead:true}];
const people=lines=>D.discoverCompanyContacts(page('radio.example.gov',lines),{company:'Example Department of Technology',domain:'radio.example.gov',website:'https://radio.example.gov/',market:'United States',people:[]}).map(p=>[p.name,p.title,p.publicEmail||'']);

test('a line "Title: Name — address" is a person with a title and an address',()=>{
 const expected=[['Lucas Sandoval','Maintenance Operations Manager','lucas.sandoval@radio.example.gov'],['Christopher Perry','Network Operations Manager','chris.perry@radio.example.gov']];
 assert.deepEqual(people(['- Maintenance Operations Manager: Lucas Sandoval — lucas.sandoval@radio.example.gov','- Network Operations Manager: Christopher Perry — chris.perry@radio.example.gov']),expected);
 assert.deepEqual(people(['- **Maintenance Operations Manager:** Lucas Sandoval — [lucas.sandoval@radio.example.gov](mailto:lucas.sandoval@radio.example.gov)']),expected.slice(0,1));
});
test('a department mailbox or another person\'s address makes no person',()=>{
 assert.deepEqual(people(['- Dispatch Center: Santa Fe Control — dispatch@radio.example.gov','- Network Operations Manager: Christopher Perry — lucas.sandoval@radio.example.gov','- Contact: Enterprise Support Desk — support@radio.example.gov']),[]);
});
test('a heading with name and title, and a title standing over a bare name, are people; a site footer is not',()=>{
 assert.deepEqual(people(['## [Haley Nicholson, Statewide Interoperability Coordinator](https://radio.example.gov/contacts/h)\nLocation\n215 E 7th St\nEmail Address\n[nicholson@radio.example.gov](mailto:nicholson@radio.example.gov)','### Communications Director\nFrank Codyson\n[419-555-0150](tel:4195550150)\n[fcodyson@radio.example.gov](mailto:fcodyson@radio.example.gov)','#### Quick Links\n#### Directory','## Site Footer\n### Share & Connect']).map(([n,t])=>[n,t]).sort(),
  [['Frank Codyson','Communications Director'],['Haley Nicholson','Statewide Interoperability Coordinator']]);
 assert.deepEqual(people(['## Contacts for the Procurement Manager\nCentral Purchasing\n[purchasing@radio.example.gov](mailto:purchasing@radio.example.gov)']),[]);
 assert.deepEqual(people(['### Communications Director\nRadio Operations\n[noc@radio.example.gov](mailto:noc@radio.example.gov)']),[]);
});
test('a department of a public body is no person, a person who works there is',()=>{
 for(const name of ['Fire Rescue','Motor Vehicle','Legal Affairs','Veterans Affairs','Human Resources','Tourist Development','Finance Divison','Environmental Health',"Recorder's Office",'Public Record Requests','Broadband About DoIT'])assert.equal(D.hasFullBuyerName(name),false,name);
 for(const name of ['Rose Record','Holly Albany','Jason Health','Captain Matthew Lund'])assert.equal(D.hasFullBuyerName(name),true,name);
});
test('the English word "as" before a colon is no Norwegian company, a second company in small letters still is',()=>{
 const hold=(line,market,company='Example Department of Technology')=>scoutPageHold({url:'https://radio.example.gov/programs/radio',sourceRead:true,markdown:'# '+company+'\n\n'+line},{company,domain:'radio.example.gov',market});
 for(const market of ['United States','Norway'])assert.equal(hold('Features such as: text messaging, caller ID',market),'',market);
 assert.equal(hold('The director acts as: chair of the board','United States'),'');
 for(const line of ['## Nordic Forge as','## Nordic Forge AS'])assert.equal(hold(line,'Norway'),'employer_conflict',line);
 assert.equal(hold('## Nordic Forge AS','United States'),'employer_conflict');
});
for(const [company,publicBody] of [['Forge County',true],['Forge Industries AB',false]])for(const scout of [false,true,'list'])test(`${company}${scout==='list'?', from a Scout list':scout?', Scout first':''}: the page that proved the fit is ${publicBody?'read first':'left in the usual order'}`,async t=>{
 const f=await buyerJobsFixture(t);if(scout)Object.assign(f.env,{SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId,SCOUT_DISCOVERY_V2:'on'});
 const proof='https://forge.example/programs/radio',candidate={...structuredClone(f.candidate),company,crmId:'crm-1',market:'United States',people:[],evidence:[{url:proof,excerpt:'Statewide radio network',sourceRead:true},{url:'https://news.example/story',sourceRead:true}]};
 const job=await startBuyerJob(f.env,workspaceId,f.users.owner,{...f.body,candidate,...(scout?{peopleFirst:true,scoutFirst:true}:{})}),reads=[],noop=async()=>({completed:0});
 // A company opened from a Scout list has no ordinary second pass: its people live or fall by the Scout identity check.
 if(scout==='list')f.DB.raw.prepare("UPDATE buyer_research_jobs SET input_json=json_remove(json_set(input_json,'$.scoutCompanyListId','list-1'),'$.scoutFirst') WHERE id=?").run(job.id);
 const services={search:async()=>[],read:async url=>{reads.push(url);return {url,markdown:url===proof?'# '+company+' Radio\n\nFeatures such as: text messaging and caller ID\n\n- Network Operations Manager: Lucas Sandoval — lucas.sandoval@forge.example':'# '+company+'\n\n### Robert Lund\n\nCommunications Director\n\nrobert.lund@forge.example',metadata:{sourceURL:url}};},dossier:async()=>({status:'complete',people:[],facts:[],channels:[],passes:[]})};
 for(let i=0;i<(scout?12:4);i++){f.DB.raw.prepare('UPDATE buyer_research_jobs SET next_at=0,lease_until=0 WHERE id=?').run(job.id);const pending=[];await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>pending.push(p)},{runBuyerResearchJobs:(env,options)=>runBuyerResearchJobs(env,{...options,jobId:job.id,maxJobs:1,services}),runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(pending);}
 const saved=await readBuyerJob(f.env,workspaceId,{id:job.id}),found=(JSON.parse(saved.result_json).people||[]).map(p=>p.name);
 assert.equal(reads.indexOf(proof)===0,publicBody,reads.join(' '));assert.ok(!reads.includes('https://news.example/story'));
 assert.deepEqual(found.slice(0,2),publicBody?['Lucas Sandoval','Robert Lund']:['Robert Lund']);
});
