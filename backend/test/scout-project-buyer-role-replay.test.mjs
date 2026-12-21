import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {readCompanyList,runCompanyListJobs} from '../src/company-lists.js';
import {runBuyerResearchJobs} from '../src/buyer-research-runner.js';

// Independently judged from public pages; domains and contacts in this fixture
// are deliberately fictional. The app uses its native job, proof and handoff
// paths. Only search, page reads and reasoning responses are controlled.
const corpus={
 'clear.example':{name:'Clear Contractor',identity:'Clear Contractor A/S, registered in Copenhagen, Denmark.',
   source:'https://nordec.com/blog/verdion-sodertalje-logistics-centre/',evidence:'The client was Clear Contractor A/S and the developer was Site Owner AB. Its supplier delivered the full steel-frame package in 2025.',outcome:'buyer'},
 'owner.example':{name:'Owner Contractor',identity:'Owner Contractor A/S, registered in Copenhagen, Denmark.',
   source:'https://www.padberg-projektbau.de/projekte/industrie/logistikhalle-deutz-ag-herschbach',evidence:'Owner Contractor delivered the logistics hall for its end customer in close cooperation with a local construction partner.',outcome:'owner-only'},
 'parts.example':{name:'Parts Contractor',identity:'Parts Contractor A/S, registered in Copenhagen, Denmark.',
   source:'https://www.pretec.se/en-gb/all-projects/stigamo-logistics-hall',evidence:'Parts Contractor purchased tie rods and dowels for the project. Another contractor supplied the steel frame.',outcome:'wrong-package'},
 'old.example':{name:'Old Contractor',identity:'Old Contractor A/S, registered in Copenhagen, Denmark.',
   source:'https://novab.se/projekt/kv-jarnet/',evidence:'Project period February to December 2023. Old Contractor delivered the building with a frame by a steel fabricator.',outcome:'old-project'}
};
const criteria='Danish general contractors building industrial halls. Require evidence that the prospect commissioned external structural steel for a project from 2024 onward.';
const offer='Structural steel fabrication and installation';
const q='Danish industrial hall frame buyers';
const local='totalentreprenør erhvervsbyggeri stålhaller referencer Danmark';
const lesson=/project, package and direction of the transaction/i;
const firmNames=Object.values(corpus).map(x=>x.name);

for(const [mode,strict] of [['ordinary',true],['scout_first',true],['ordinary',false],['scout_first',false]])test('Companies and Buyers preserve the brief, '+mode+' strict='+strict,async t=>{
 const description=strict?criteria:'Danish general contractors building industrial halls.';
 const f=await buyerJobsFixture(t),calls=[];
 const main=f.payload.main;
 f.payload.main={...main,targetMarkets:['Denmark'],answers:{...main.answers,ideal_customer:description,priority_offers:offer,buyer_roles:'Head of Procurement'},
 profile:{...main.profile,idealCustomer:description,priorityOffers:offer,decisionMakers:'Head of Procurement'},
 market:{...main.market,icps:[{id:'icp-core',active:true,type:'core',description}]}};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{SCOUT_DISCOVERY_MODE:mode,SCOUT_DISCOVERY_WORKSPACE:workspaceId,COMPANY_LIST_LANES:1,
  COMPANY_LIST_TEST_SERVICES:{
   registerDiscovery:async()=>({status:'found',rows:[]}),
   registry:async()=>({status:'not_configured'}),
   search:async query=>[q,local].includes(query)?Object.keys(corpus).map(d=>({url:'https://'+d+'/'})):[],
   read:async url=>{const x=corpus[new URL(url).hostname];assert.ok(x,'No live reads');return {url,markdown:x.identity+' '+x.evidence};},
   generate:async p=>{
    calls.push(p);
    if(p.stage==='plan')return {queries:p.round?[]:[q]};
    if(p.stage==='review'){
     const x=corpus[new URL(p.candidate.website).hostname];
     const required=p.criteria.profiles.some(profile=>profile.description.includes('Require evidence'));
     const refuse=required&&x.outcome!=='buyer';
     return {decision:refuse?'needs_evidence':'pass',identityConfirmed:true,marketConfirmed:true,commercialFitConfirmed:!refuse,exclusionsChecked:true,
      supportedProfileIds:['icp-core'],profileStrengths:[{profileId:'icp-core',strength:88,reason:'Controlled explicit profile rating.'}],supportedSignalIds:[],
      reason:refuse?'Confirmed participant, but no qualifying dated steel package award.':'Available page supports scope.',gaps:refuse?['Project-level procurement not supported.']:[],followupUrls:[]};
    }
    const page=p.pages.at(-1),x=corpus[new URL(page.url).hostname],proof={url:page.url,quote:x.evidence};
    return {company:x.name,website:page.url,identity:{url:page.url,quote:x.identity},location:{market:'Denmark',label:'Copenhagen',url:page.url,quote:x.identity},
      commercialFit:{status:'supported',...proof,reason:'Deliberately optimistic first assessment for independent review.'},
      profileMatches:[{...proof,profileId:'icp-core',strength:88,reason:'Read page supports the general contractor role.'}],signalMatches:[]};
   }
  }});
 const orig=globalThis.fetch;
 globalThis.fetch=async input=>{
  const u=new URL(input?.url||input);
  assert.equal(u.hostname,'clear.example','No live provider or non-shortlisted domain request');
  calls.push({fetched:u.pathname});
  return new Response('<html><body>'+(u.pathname==='/kontakt/'?'<h1>Clear Contractor</h1><h3>Indkøbschef</h3><h4>Lars Møller</h4><p><a href="mailto:lm@clear.example">Skriv til Lars</a></p><p>Telefon: <a href="tel:40130001">40 13 00 01</a></p>':'<h1>Clear Contractor</h1><a href="/kontakt/">Kontakt</a>')+'</body></html>',{headers:{'Content-Type':'text/html'}});
 };
 try{
  const hdr={Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'};
  const api=async(path,params={},body)=>{
   const url=f.env.APP_ORIGIN+'/api/'+path+'?'+new URLSearchParams({workspace_id:workspaceId,...params});
   const r=await app.fetch(new Request(url,{method:body?'POST':'GET',headers:hdr,body:body?JSON.stringify(body):undefined}),f.env,{});
   assert.ok(r.ok,await r.clone().text());return await r.json();
  };
  const {options}=await api('company-lists',{options:'1'});
  const {list:{id}}=await api('company-lists',{},{action:'start',name:'Frozen steel buyer evidence',count:6,budget:65,minimumScore:80,
   profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Denmark'],contextFingerprint:options.contextFingerprint});
  let list;
  for(let i=0;i<34;i++){
   await runCompanyListJobs(f.env,{jobId:id});
   list=await readCompanyList(f.env,workspaceId,id);
   if(!['queued','running'].includes(list.status))break;
  }
  assert.ok(calls.filter(x=>x.stage==='review').length>=4,'Each fixture should reach native review');
  assert.deepEqual(list.results.map(r=>r.company).sort(),(strict?[firmNames[0]]:firmNames).slice().sort(),JSON.stringify({results:list.results.map(x=>x.company),gaps:list.incompleteChecks}));
  assert.ok(calls.filter(x=>x.stage==='assess'||x.stage==='review').every(x=>lesson.test(x.instructions)===(mode==='scout_first')));
  for(const stage of ['assess','review']){
   const checks=calls.filter(x=>x.stage===stage);
   assert.ok(checks.length>=4);
   for(const check of checks){
    const rules=['when the selected criteria explicitly require local production or a facility',
     'A contact address alone does not locate a factory', 'identify the missing fact',
     'Keep the selected profile mode and optional signals unchanged'];
    for(const rule of rules)assert.equal(check.instructions.includes(rule),mode==='scout_first',stage+' '+rule);
   }
  }
  if(!strict){
   if(mode==='scout_first')assert.ok(calls.filter(x=>x.stage==='review').every(x=>x.instructions.includes('does not impose a demand signal on ordinary profile searches')));
   return;
  }
  const {list:saved}=await api('company-lists',{},{action:'save',id,revision:list.revision});
  const {list:reopened}=await api('company-lists',{id});
  assert.equal(reopened.results.length,1);
  const {candidate}=await api('company-lists',{},{action:'buyer',id,domain:'clear.example',revision:saved.revision});
  const pick={...candidate,buyerRoles:['Head of Procurement'],buyerSearchMode:'user_selected_target'};
  const {job}=await api('buyers/research',{},{action:'start',candidate:pick,paidResearch:false});
  const fixtureRead=async url=>{
   const u=new URL(url);
   assert.equal(u.hostname,'clear.example','The buyer reader uses only the frozen official fixture.');
   const isRoster=u.pathname==='/kontakt/';
   return {url,metadata:{source:'direct-fallback',sourceURL:url,url,statusCode:200},
    markdown:isRoster?'# Clear Contractor\n### Indkøbschef\n#### Lars Møller\nE-mail: lm@clear.example\nTelefon: 40 13 00 01':
      '# Clear Contractor\n[Kontakt](https://clear.example/kontakt/)',
    links:isRoster?[]:['https://clear.example/kontakt/']};
  };
  let buyer;
  for(let i=0;i<9;i++){
   await runBuyerResearchJobs(f.env,{jobId:job.id,services:{registry:async()=>({status:'not_configured'}),search:async()=>[],read:fixtureRead,readStaffPage:fixtureRead}});
   buyer=(await api('buyers/research',{job_id:job.id})).job;
   if(!['queued','running'].includes(buyer.status))break;
  }
  assert.equal(buyer.candidate.domain,'clear.example');
  assert.match(buyer.status,/needs_review|complete/);
  const contact=buyer.candidate.people.find(p=>p.publicEmail==='lm@clear.example');
  assert.equal(contact?.publicEmailUrl,'https://clear.example/kontakt/',JSON.stringify({people:buyer.candidate.people,job:buyer.status,fetchPaths:calls.filter(x=>x.fetched)} ));
  assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM gmail_messages').get().n,0);
  assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM additional_contact_attempts').get().n,0);
  t.diagnostic(JSON.stringify({mode,operations:list.progress.operations,retained:list.results.length,buyer:buyer.status,paid:0,delivery:0}));
 }finally{globalThis.fetch=orig;}
});
