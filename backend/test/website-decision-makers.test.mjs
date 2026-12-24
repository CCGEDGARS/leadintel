import {readFileSync} from 'node:fs';
import {fetchDirectPublicPage} from '../src/service-integrations.js';
import staffFixture from '../../customer/test/fixtures/exaco-staff-pages.cjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {startBuyerJob,readBuyerJob,publicBuyerJob,commandBuyerJob} from '../src/buyer-research-store.js';
import {putCustomerState} from '../src/customer-state.js';
import {runBuyerResearchJobs,SHORTLIST_CONTACTS_MS} from '../src/buyer-research-runner.js';
import '../../customer/discovery-engine.js';
import '../../customer/company-dossier.js';
const D=globalThis.LeadIntelDiscovery;

// A manually selected website uses the workspace research sequence for current and legacy scans.
const domain='exaco.com',home='https://exaco.com/',staff=home+'meet-our-staff/';
const prose='Small and medium size dealers and garden centers: the owner decides. Retailers and online stores: the purchasing, merchandise or category manager selects, the owner or finance approves. Importers, distributors and private-label brands: the head of sourcing or product development selects, the CEO approves. Target the owner in small firms, otherwise the buyer for outdoor products.';
const priceList=home+'wp-content/uploads/2026/05/2026-July-20-Exaco-Dealer-pricelist-FINAL.pdf';
// Transcribed contact rows from page 26, after a long product table.
const documentBody='Product catalogue\n'.repeat(4100)+'Customer Service Manager: Claudia Hausken - claudia@exaco.com 512-407-8500 ext 701\nSales/V.P.: Andrew Cook - Andrew@exaco.com (ext 705)';
const staffPage=staffFixture.rows[0].markdown;
const pages=new Map([[home,'# EXACO\n\nPremium European Greenhouses. [Meet Our Staff]('+staff+') [Contact](https://exaco.com/contact-us/)\n\nCall Now: (877) 760-8500'],[staff,staffPage],['https://exaco.com/contact-us/','EXACO Trading Co. 16001 Impact Way, Pflugerville, TX 78660. Toll free (877) 760-8500']]);

for(const scan of [{websiteScanId:'scan-exaco-shortlist',shortlistOnly:true},{websiteScanId:'scan-directory-unavailable',shortlistOnly:true},{websiteScanId:'scan-blocked-direct',shortlistOnly:true},{websiteScanId:'scan-exaco-1'},{}])test('website Find contacts'+(scan.websiteScanId==='scan-blocked-direct'?' (direct reader blocked)':scan.websiteScanId==='scan-directory-unavailable'?' (directory unavailable)':scan.shortlistOnly?' (shortlist)':scan.websiteScanId?'':' (older saved scan without an id)')+' runs the decision-maker sequence without a dossier and ranks the General Manager first',{timeout:60000},async t=>{
 const f=await buyerJobsFixture(t),calls={dossier:0,metered:[],publicIndex:[],review:0,apollo:0,order:[]};
 const directHtml=readFileSync(new URL('./fixtures/exaco-staff-direct.html',import.meta.url));
 const originalFetch=globalThis.fetch;
 const directoryReads=[];
 // The provider view can omit navigation and staff cards even on a readable site.
 // The independently read public homepage still publishes the directory.
 const readStaffPage=async(url,options)=>{
  directoryReads.push(url);
  if(['scan-blocked-direct','scan-directory-unavailable'].includes(scan.websiteScanId))throw Error('Homepage unavailable');
  if(url===home)return {data:{markdown:'# EXACO',links:[staff],metadata:{sourceURL:home}}};
  return fetchDirectPublicPage(url,options);
 };
 t.mock.method(globalThis,'fetch',(url,options)=>url===staff?new Response(directHtml,{headers:{'Content-Type':'text/html'}}):originalFetch(url,options));
 const withDocument=scan.websiteScanId==='scan-exaco-shortlist';
 const services={
  readStaffPage,
  read:async url=>{if(withDocument&&url===priceList)return {url,markdown:documentBody,metadata:{sourceURL:url}};if(scan.shortlistOnly&&url===home)return {url,markdown:'# EXACO\nPremium European Greenhouses',links:[],metadata:{sourceURL:home}};
   if(scan.shortlistOnly&&url===staff&&scan.websiteScanId!=='scan-blocked-direct')throw Error('Provider did not return directory content');
   if(scan.websiteScanId&&url===staff)return fetchDirectPublicPage(url);const markdown=pages.get(url);if(!markdown)throw Error('Page unavailable in fixture');return {url,markdown,links:url===home?[staff]:[],metadata:{sourceURL:url,source:'direct-fallback'},researchTrace:[{provider:'direct',status:'succeeded',operation:'extract',results:1}]};},
  search:async query=>{calls.metered.push(query);if(/@gmail\.com/.test(query)&&!calls.order.includes('person research'))calls.order.push('person research');
   const hits=withDocument&&query.includes('filetype:pdf')?[{url:priceList,title:'Dealer price list'}]:scan.websiteScanId==='scan-blocked-direct'&&query==='site:exaco.com staff team leadership kontakt contact directory'?[{url:staff,title:'Meet our staff'}]:[];
   return Object.assign(hits,{searchProviders:['controlled']});},
  publicIndex:async query=>{calls.publicIndex.push(query);return [];},
  emailWaterfall:async(_env,_ws,_domain,names)=>{calls.order.push('email lookup');return names.map(name=>({status:'not_found',reason:'fixture'}));},
  mailboxVerify:async(_env,_ws,emails)=>{calls.order.push('mailbox check');return emails.map(()=>({status:'invalid'}));},
  apollo:async()=>{calls.apollo++;return {people:[{id:'a1',first_name:'Scott',last_name_obfuscated:'Ri***y',title:'General Manager',organization:{name:'Exaco'}},{id:'a2',first_name:'Kim',last_name_obfuscated:'Co***k',title:'Past President',organization:{name:'Exaco'}},{id:'a3',first_name:'Rabia',last_name_obfuscated:'Kh***i',title:'Management Controller',organization:{name:'Exaco'}},{id:'a4',first_name:'Katarzyna',last_name_obfuscated:'G',title:'Executive Assistant',organization:{name:'Exaco'}}]};},
  plan:async(_env,_ws,{queries})=>({queries:queries.slice(0,3),findMorePeople:false}),
  registry:async()=>({status:'unsupported'}),
  dossier:async()=>{calls.dossier++;throw Error('The company dossier must not run for website Find buyers');},
  independent:async()=>{throw Error('No independent research in the decision-maker run');},
  review:async()=>{calls.review++;return {supervisor:{status:'not_assessed'},conflicts:[]};}
 };
 const profile={priorityOffers:'European greenhouses',idealCustomer:'garden retailers',targetMarkets:'United States',decisionMakers:prose,website:'https://seller.example/'};
 const candidate={company:'EXACO',domain,website:home,people:[]};
 const version=f.DB.raw.prepare('SELECT version FROM customer_workspace_state WHERE workspace_id=?').get(workspaceId).version;
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:version,payload:{...f.payload,main:{...f.payload.main,profile:{...profile,exclusions:''},website:profile.website,answers:{...(f.payload.main.answers||{}),priority_offers:profile.priorityOffers,ideal_customer:profile.idealCustomer,buyer_roles:profile.decisionMakers,exclusions:''}},discovery:{selectedProspects:[candidate]}}});

 const job=await startBuyerJob(f.env,workspaceId,f.users.owner,{action:'start',candidate,peopleFirst:true,fullResearch:true,allowFreeFallback:true,...scan,decisionMakers:true});
 const input=JSON.parse(f.DB.raw.prepare('SELECT input_json FROM buyer_research_jobs WHERE id=?').get(job.id).input_json);
 assert.equal(input.decisionMakers,true);
 const phases=[];let row,budgetSpent=false;
 for(let pass=0;pass<30;pass++){
  row=await readBuyerJob(f.env,workspaceId,{id:job.id});
  if(!['queued','running'].includes(row.status))break;
  // Owner, 2 Dec 2026: a contact stage that has used its budget must finish the search, not wait for the window.
  if(scan.websiteScanId==='scan-exaco-shortlist'&&row.phase==='contacts'&&!budgetSpent){f.DB.raw.prepare('UPDATE buyer_research_jobs SET phase_ms=? WHERE id=?').run(SHORTLIST_CONTACTS_MS,job.id);budgetSpent=true;}
  phases.push(row.phase);
  const continueImmediately=scan.websiteScanId&&pass===0;
  // While the spent budget is being tested, searches are slower than the slice, as in the live runs.
  const slow=budgetSpent&&row.phase==='contacts'?{...services,search:async(query,options)=>{await new Promise(resolve=>setTimeout(resolve,2500));return services.search(query,options);}}:services;
  await runBuyerResearchJobs(f.env,{jobId:job.id,maxJobs:1,windowMs:continueImmediately?50000:2000,services:slow});
  if(continueImmediately)assert.equal(calls.apollo,1,'the first scheduler tick must reach identity discovery without a minute of idle time');
 }
 assert.ok(!['queued','running'].includes(row.status),'the run must finish');
 if(!scan.websiteScanId)assert.deepEqual([...new Set(phases)].filter(phase=>phase!=='review'),['official','identities','contacts']);
 const view=await publicBuyerJob(f.env,row);
 assert.equal(view.input.decisionMakers,true);
 if(!scan.shortlistOnly)assert.equal(view.progress.stages.official,true,'the targeted official site read satisfies the website stage');
 if(scan.websiteScanId==='scan-directory-unavailable'){
  assert.deepEqual(directoryReads,[home]);
  assert.equal(view.status,'needs_review');
  assert.ok(view.diagnostics.some(d=>d.code==='shortlist_staff_gap'));
  assert.ok(view.candidate.buyerDiscovery.pool.some(p=>p.name==='Rabia'));
  return;
 }
 if(scan.shortlistOnly)assert.deepEqual(directoryReads,scan.websiteScanId==='scan-blocked-direct'?[home]:[home,staff]);
 assert.equal(calls.dossier,0);assert.equal(calls.apollo,1);assert.equal(calls.review,scan.shortlistOnly?0:1);
 const result=JSON.parse(row.result_json);
 assert.equal(row.status,'complete',JSON.stringify({status:row.status,error:row.last_error,people:result.people?.map(p=>p.name)}));
 if(budgetSpent)assert.ok(view.diagnostics.some(d=>d.code==='shortlist_contacts_finished'),'the spent contact budget finishes the search as complete');
 const names=result.people.map(p=>p.name);
 for(const name of ['Scott Richey','Andrew Cook','Kim Cook'])assert.ok(names.includes(name),name+' in '+names.join(', '));
 for(const junk of ['Our Staff','Meet The Founders','Scott Ri***y','Gardening Tips','Customer Reviews','Toggle Essential Essential'])assert.ok(!names.includes(junk),junk);
 const roster=view.candidate.buyerDiscovery.officialStaffRoster;
 const published={
  'Scott Richey':'General Manager',Claudia:'Customer Service Manager',Diane:'Customer Service',Tyler:'Customer Service',
  Alan:'IT & Customer Support',Erwin:'Accounting',Michael:'Sales Manager',Greg:'Data & Inventory',Jodie:'Marketing',
  'Kim Cook':'Founder','Andrew Cook':'Founder'
 };
 assert.equal(roster.length,11,'repeated founder bios must count once');
 assert.deepEqual(Object.fromEntries(roster.map(p=>[p.name,p.title])),published);
 assert.ok(roster.every(p=>p.url===staff));
 assert.deepEqual(D.buyerResearchDiagnostic(view.candidate).officialStaffRoster,roster);
 const pool=view.candidate.buyerDiscovery.pool;
 assert.deepEqual(pool.filter(p=>p.identityStatus==='pending').map(p=>p.name).sort(),(withDocument?[]:['Claudia']).concat(['Jodie','Katarzyna','Michael','Rabia']));
 assert.equal(pool.length,8,'three full names and five partial identities across both sources');
 assert.equal(result.people.find(p=>p.name==='Kim Cook').title,'Past President');
 assert.equal(pool.find(p=>p.name==='Kim Cook').directoryTitle,'Past President');
 assert.ok(calls.metered.slice(0,3).every(q=>q.includes(domain)),'website identity searches must be tied to the exact company');
 assert.ok(names.every(n=>!['Michael','Jodie','Claudia','Rabia','Katarzyna'].includes(n)),'partial identities cannot qualify for outreach');
 // Individual checks continue through the workspace providers, with no paid contact reveals.
 const contactQueries=result.people.flatMap(person=>Object.values(D.buyerResearchQueryPlan(result,person)).flat());
 // Owner spec 2 Dec 2026: Find buyers gathers the listed managers' public contact details in the same run.
 assert.equal(calls.metered.some(query=>contactQueries.includes(query)),true,'adaptive person-specific checks use the configured search');
 assert.equal(calls.publicIndex.length,0);
 if(scan.shortlistOnly){
  assert.deepEqual(view.input.personIds,[]);
  assert.equal(Date.parse(view.progress.timing.runWindow.deadlineAt)-Date.parse(view.progress.timing.runWindow.startedAt),480000);
  assert.ok(phases.includes('contacts'),'Find buyers runs the contact phase for the listed managers');
  // Live EXACO run, 2 Dec: the e-mail lookup must run before the long per-person research uses up the window.
  if(calls.order.includes('email lookup')&&calls.order.includes('person research'))assert.ok(calls.order.indexOf('email lookup')<calls.order.indexOf('person research'),calls.order.join(' > '));
  if(withDocument){
   const claudia=pool.find(p=>p.name==='Claudia Hausken');
   assert.ok(claudia,'the shortlist resolves the official first-name staff card from the late catalogue row');
   assert.equal(D.acceptedOfficialBuyerEmail(view.candidate,claudia),'claudia@exaco.com');
   assert.equal(claudia.publicEmailUrl,priceList);
   assert.equal(D.acceptedOfficialBuyerEmail(view.candidate,pool.find(p=>p.name==='Andrew Cook')),'andrew@exaco.com');
   const command={action:'open_profile',jobId:job.id,websiteScanId:scan.websiteScanId,personId:claudia.id};
   const child=await commandBuyerJob(f.env,workspaceId,f.users.owner,command);
   const childView=await publicBuyerJob(f.env,child);
   assert.equal(D.acceptedOfficialBuyerEmail(childView.candidate,childView.candidate.people[0]),'claudia@exaco.com');
   await commandBuyerJob(f.env,workspaceId,f.users.owner,{action:'cancel',jobId:child.id,expectedRevision:child.revision});
  }
  const michael=pool.find(p=>p.name==='Michael'),open={action:'open_profile',jobId:job.id,websiteScanId:scan.websiteScanId,personId:michael.id};
  await assert.rejects(commandBuyerJob(f.env,workspaceId,f.users.owner,{...open,websiteScanId:'different-scan'}),/finished website shortlist/);
  await assert.rejects(commandBuyerJob(f.env,workspaceId,f.users.owner,{...open,personId:'unknown-person'}),/absent/);
  const [first,again]=await Promise.all([commandBuyerJob(f.env,workspaceId,f.users.owner,open),commandBuyerJob(f.env,workspaceId,f.users.owner,open)]);
  assert.equal(first.id,again.id);
  assert.deepEqual(JSON.parse(first.input_json).personIds,[michael.id]);
  assert.deepEqual(JSON.parse(first.result_json).people.map(p=>[p.name,p.title]),[['Michael','Sales Manager']]);
  const beforeSearch=calls.metered.length;
  const wrongRole=async query=>{
   calls.metered.push(query);
   return [{url:'https://www.linkedin.com/in/michael-other',title:'Michael Other - General Manager at EXACO | LinkedIn',description:'Michael Other, General Manager at EXACO.'}];
  };
  await runBuyerResearchJobs(f.env,{jobId:first.id,maxJobs:1,windowMs:50000,services:{...services,search:wrongRole}});
  const stopped=await readBuyerJob(f.env,workspaceId,{id:first.id}),outcome=await publicBuyerJob(f.env,stopped);
  assert.equal(stopped.status,'needs_review');
  assert.ok(outcome.diagnostics.some(d=>d.code==='selected_identity_unresolved'));
  assert.ok(calls.metered.slice(beforeSearch).some(q=>q.includes('Michael')&&q.includes('linkedin.com')&&q.includes(domain)));
  assert.equal((await commandBuyerJob(f.env,workspaceId,f.users.owner,open)).id,first.id);
  const retry={...open,retryIdentityJobId:first.id};
  const retried=await commandBuyerJob(f.env,workspaceId,f.users.owner,retry);
  assert.notEqual(retried.id,first.id);
  assert.equal((await commandBuyerJob(f.env,workspaceId,f.users.owner,retry)).id,retried.id);
  const identitySearch=async q=>q.includes('"Michael"')?[{url:'https://www.linkedin.com/in/michael-fixture',title:'Michael Fixture - Sales Manager at EXACO | LinkedIn',description:'Michael Fixture, Sales Manager at EXACO.'}]:[];
  await runBuyerResearchJobs(f.env,{jobId:retried.id,maxJobs:1,windowMs:50000,services:{...services,search:identitySearch}});
  const found=await publicBuyerJob(f.env,await readBuyerJob(f.env,workspaceId,{id:retried.id}));
  assert.ok(found.diagnostics.some(d=>d.code==='selected_identity_confirmed'),JSON.stringify(found.diagnostics));
  assert.deepEqual(found.candidate.people.map(p=>[p.id,p.publicName]),[[michael.id,'Michael Fixture']]);
 }
 const ranked=D.rankedBuyerShortlist(result.people,input.profile,result);
 assert.equal(ranked.people[0]?.name,'Scott Richey',JSON.stringify(ranked.people.map(p=>[p.name,p.buyerQualification?.total])));
 assert.ok(ranked.priorityIds.includes('Scott Richey')||ranked.priorityIds.some(id=>String(id).includes('scott')),JSON.stringify(ranked.priorityIds));
});

test('ambiguous surnames, outside domains, excerpts and mismatched roles leave a partial identity intact',async()=>{
 const {reviewShortlistDocuments}=await import('../src/shortlist-documents.js');
 const person={id:'official-1',name:'Claudia',title:'Customer Service Manager',publicNameUrl:staff,identityStatus:'pending'};
 const base={company:'EXACO',domain,people:[person],buyerDiscovery:{pool:[person]}};
 const line='Customer Service Manager: Claudia Hausken - claudia@exaco.com';
 for(const [url,markdown,sourceRead] of [
  [priceList,line+'\nCustomer Service Manager: Claudia Jones - claudia.jones@exaco.com',true],
  ['https://other.example/guide.pdf',line,true],[priceList,line,false],
  [priceList,line.replace('Service Manager','Service Assistant'),true]
 ]){
  const candidate=structuredClone(base);
  const added=await reviewShortlistDocuments(candidate,{rows:[{url,description:line,markdown,sourceRead}],search:null,read:async()=>({url,markdown,sourceRead}),interrupted:()=>false});
  assert.equal(added,0);assert.deepEqual(candidate,base);
 }
});

test('an empty document index falls back to the official signed bulletin without guessing an address',async()=>{
 const {reviewShortlistDocuments}=await import('../src/shortlist-documents.js');
 const person={id:'staff:exaco.com:claudia:customer service manager',name:'Claudia',title:'Customer Service Manager',publicNameUrl:staff,identityStatus:'pending'};
 const candidate={company:'EXACO',domain,people:[person],buyerDiscovery:{pool:[person]}};
 const bulletin=home+'wp-content/uploads/2026/06/Exaco-Retailer-June-News-and-Promos-2026.pdf',queries=[];
 const count=await reviewShortlistDocuments(candidate,{rows:[],search:async q=>{queries.push(q);return queries.length===2?[{url:bulletin}]:[];},read:async url=>({url,sourceRead:true,markdown:'Thank you!\n\nClaudia Hausken\n\nCustomer Service Manager & Greenhouse Manager'}),interrupted:()=>false});
 assert.equal(count,1);assert.equal(queries.length,2);assert.equal(candidate.people[0].name,'Claudia Hausken');
 assert.equal(candidate.people[0].publicNameUrl,bulletin);assert.equal(candidate.people[0].publicEmail,undefined);
});
