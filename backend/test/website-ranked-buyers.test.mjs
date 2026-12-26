import test from 'node:test';
import {access} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {readBuyerCheckpoint} from '../src/buyer-checkpoint.js';
import {journeyFixture,loadPlaywright,sessionToken} from './step5-journey-fixture.mjs';

// Simulate requests issued by the previous client so its saved full-research
// jobs continue to support reopens, reports, contact evidence and CRM handoff.
async function previousWebsiteJob(route){
 const req=route.request();
 if(req.method()!=='POST')return route.fallback();
 const data=req.postDataJSON();
 if(!data?.shortlistOnly)return route.fallback();
 delete data.shortlistOnly;
 return route.continue({postData:JSON.stringify(data)});
}

test('a saved website scan starts the ranked public job and opens Messages for its exact buyer',{timeout:85000},async t=>{
 let chromium;
 try{({chromium}=await loadPlaywright());await access(process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium');}
 catch(error){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw error;t.skip('Chromium unavailable in this test environment');return;}
 const f=await journeyFixture({durableJobs:true});
 t.after(()=>f.close());
 const state=await f.getState(),{payload}=state,c=f.candidate,url='https://'+c.domain+'/';
 payload.main.step=2;
 payload.main.market.campaignRequirements='Find US wholesale distributors of premium European glass greenhouses.';
 payload.main.market.priorityBuyerRole='Head of Purchasing';
 payload.main.profile.exclusions='Historical targeting before review';
 payload.main.answers.exclusions='Direct-to-consumer only';
 payload.main.targetingConfirmation=globalThis.LeadIntelTargeting.confirm(payload.main);
 payload.main.market.strategyApproval=globalThis.LeadIntelStrategyIntegrity.approval(payload.main);
 payload.meta.discovery.visibleStep=2;
 payload.discovery.selectedProspects=[];
 payload.main.websiteScans={activeId:'scan',items:[{id:'scan',name:'Website prospects',url,managementLimit:5,rows:[{id:'row',name:c.company,website:url,crmId:c.crmId,sourceUrl:url,quote:'Forge Industries builds equipment.',selected:true,identityStatus:'verified',identityUrl:url}]}]};
 await f.replace(payload,state.version);
 const browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});t.after(()=>browser.close());
 const context=await browser.newContext(),page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await context.route('**/*',route=>new URL(route.request().url()).origin===f.origin?route.fallback():route.abort());
 await context.route('**/api/buyers/research?*',previousWebsiteJob);
 await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);
 const evidence={version:1,domain:c.domain,records:[{name:'Alice Berg',email:'alice@forge.example',finder:'Test finder',qualification:'valid'}]};
 await page.goto(f.origin+'/customer/#buyer-email-evidence='+encodeURIComponent(JSON.stringify(evidence)));await page.waitForFunction(()=>window.LeadIntelServerBridge?.ready&&window.LeadIntelServerBridge?.session?.authenticated&&window.LeadIntelDiscoveryUI?.openWebsiteBuyers);
 await page.locator('[data-step-marker="2"]').click();
 await page.locator('#website-scanning-open').click();
 const find=page.getByRole('button',{name:'Find buyers',exact:true}).filter({visible:true});
 await find.click();
 const panel=page.locator('#website-buyer-results');
 await panel.waitFor();
 try{await page.waitForFunction(()=>discovery?.selectedProspects?.some(c=>c.buyerResearchJob?.id),null,{timeout:9000});}
 catch(error){throw Error('Scanner job did not start: '+await panel.innerText()+' '+errors.join(', ')+' '+JSON.stringify(f.calls.slice(-8)),{cause:error});}
 const job=f.DB.raw.prepare('SELECT * FROM buyer_research_jobs').get();
 const input=JSON.parse(job.input_json);
 assert.equal(input.profile.campaignRequirements,payload.main.market.campaignRequirements);
 assert.equal(input.profile.priorityBuyerRole,payload.main.market.priorityBuyerRole);
 assert.ok(input.profile.exclusions.includes('Direct-to-consumer only'));
 assert.ok(!input.profile.exclusions.includes('Historical targeting'));
 assert.equal(input.fullResearch,true);assert.equal(input.decisionMakers,true);assert.ok(!JSON.parse(job.input_json).paidResearch);
 for(let n=0;n<16;n++){
  const current=f.DB.raw.prepare('SELECT status FROM buyer_research_jobs WHERE id=?').get(job.id);
  if(!['queued','running'].includes(current.status))break;
  await f.runJobs(job.id);
 }
 const cards=panel.locator('.selected-prospect-person'),card=cards.filter({hasText:'Robert Lund'});
 try{await card.getByRole('button',{name:'Proceed',exact:true}).waitFor({timeout:18000});}
 catch(error){throw Error('Missing ranked buyer: '+await panel.innerText()+' '+errors.join(', '),{cause:error});}
 const roster=panel.locator('details').filter({has:page.getByText('2 people listed on the company website',{exact:true})});
 const assertRoster=async()=>{
  await roster.locator('summary').click();
  assert.deepEqual(await roster.locator('li strong').allTextContents(),['Robert Lund','Alice Berg']);
  assert.deepEqual(await roster.locator('li a').allTextContents(),['Source','Source']);
  // Each listed staff member says whether they are in the buyer list or offers Research (owner request, 2 Dec 2026).
  const statuses=await roster.locator('li').evaluateAll(rows=>rows.map(row=>row.querySelector('[data-open-scan-person]')?'research':(row.textContent.match(/Buyer #\d+/)||['none'])[0]));
  assert.ok(statuses.every(status=>status==='research'||/^Buyer #\d+$/.test(status)),statuses.join(', '));
  await roster.locator('summary').click();
 };
 await assertRoster();
 assert.equal(await cards.count(),2);
 assert.deepEqual(await card.locator('.buyer-four-actions button').allTextContents(),['Paid email','Paid phone','Refresh','Proceed']);
 assert.match(await card.innerText(),/robert@forge.example/);
 assert.equal(await card.locator('a[href="https://forge.example/team"]').count()>0,true);
 await page.waitForFunction(()=>discovery.selectedProspects[0]?.buyerResearchJob?.status&&!["running","queued"].includes(discovery.selectedProspects[0].buyerResearchJob.status));
 await panel.getByRole('button',{name:'Apply saved email evidence'}).click();
 await page.getByRole('button',{name:'Save evidence',exact:true}).click();
 const alice=cards.filter({hasText:'Alice Berg'});
 await alice.getByText('Imported provider report · Test finder · valid').waitFor();
 assert.match(await alice.innerText(),/Mailbox unverified/);
 const download=page.waitForEvent('download');
 await panel.getByRole('button',{name:'Download research report',exact:true}).click();
 const {readFile}=await import('node:fs/promises');
 const report=JSON.parse(await readFile(await (await download).path(),'utf8'));
 assert.equal(report.execution.jobId,job.id);assert.equal(report.domain,c.domain);
 assert.ok(report.execution.completedChecks>0);
 // Owner decision, 10 Dec 2026: the run is a draft until its explicit Save; only a saved run reopens.
 // The header Save buyers button (next to Close buyers) saves the whole run in one click.
 await panel.getByRole('button',{name:'Save buyers',exact:true}).click();
 await panel.getByText('Not saved.').waitFor({state:'hidden'});
 await panel.getByRole('button',{name:'Buyers saved ✓'}).waitFor();
 const commands=f.calls.filter(call=>call.path.startsWith('/api/buyers/research')&&call.action==='start').length;
 const save=await page.evaluate(()=>LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true}));assert.equal(save.saved,true);
 await page.reload();
 await page.waitForFunction(()=>window.LeadIntelDiscoveryUI?.openWebsiteBuyers&&window.LeadIntelServerBridge?.ready);
 await page.locator('[data-step-marker="2"]').click();await page.locator('#website-scanning-open').click();
 await card.getByRole('button',{name:'Proceed',exact:true}).waitFor();
 await alice.getByText('Imported provider report · Test finder · valid').waitFor();
 await assertRoster();
 assert.equal(f.calls.filter(call=>call.path.startsWith('/api/buyers/research')&&call.action==='start').length,commands);
 await card.getByRole('button',{name:'Proceed',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('#step-6.active'));
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('leadintel_customer_v2_discovery_meta')).selectedEmailBuyer.email),'robert@forge.example');
 assert.deepEqual(errors,[]);
 assert.equal(f.externalCalls.some(c=>/people\/match|enrich|send_email/.test(c.url)),false);
});

test('a fresh Danish website scan ranks three sourced buyers and preserves each email outcome without a second lookup', {timeout:90000}, async t=>{
 const executablePath=process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium';
 let chromium;
 try{({chromium}=await loadPlaywright());await access(executablePath);}
 catch(error){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw error;t.skip('Chromium unavailable');return;}

 const domain='fjord-form.dk',company='Fjord Form',home='https://'+domain+'/';
 const profile='https://dk.linkedin.com/in/karl-vester-fixture';
 const ceoProfile='https://dk.linkedin.com/in/lars-jensen-fixture';
 const decoy='https://dk.linkedin.com/in/lars-jensen-unrelated';
 const about='I dag ejes Fjord Form A/S af produktionsdirektør Erik Madsen og CEO Lars Jensen. Erik Madsen og Lars Jensen står for den daglige drift af virksomheden.';
 const pages=new Map([
  [home,company],[home+'om-os/',about],[home+'kontakt/','Kontakt Fjord Form'],
  [ceoProfile,'# Lars Jensen\n\nFjord Powder ApS\n\n## Websteder\n\nVirksomhedswebsted\n    '+home+'\n\n## Aktivitet'],
  [decoy,'# Lars Jensen\n\n## Aktivitet\n\nShared a post linking to '+home],
  [profile,'# Karl Vester\n\n**Projektleder**\n\n## Employment History\n\n### [Fjord Form](https://www.linkedin.com/company/fjord-form)\n\n- 2023-02-01 - now: Projektleder']
 ]);
 const batch=[],sequence=[],registerMarkets=[];
 const f=await journeyFixture({
  durableJobs:true,durableWebsite:true,
  initialCandidate:{company:'Existing Company',domain:'existing.example',buyerRoles:['CEO','Production Director','Project Manager'],people:[]},
  externalFetch:async input=>{
   if(String(input)===home)return new Response('<html><title>Fjord Form</title><h1>Fjord Form</h1><p>Fjord Form manufactures steel structures for industrial customers.</p></html>',{headers:{'Content-Type':'text/html'}});
  },
  researchServices:{
   read:async url=>{
    if(url===home)sequence.push('company website');
    const markdown=pages.get(url);
    if(!markdown)throw Error('Page unavailable in fixture');
    return {data:{url,markdown,links:[],metadata:{sourceURL:url,statusCode:200}}};
   },
   search:async query=>{
    if(query==='"Lars Jensen" "Fjord Form" site:linkedin.com/in "fjord-form.dk"')return [{url:decoy,title:'Lars Jensen - Unrelated Company | LinkedIn'},{url:ceoProfile,title:'Lars Jensen - Fjord Powder | LinkedIn'}];
    if(/linkedin|projekt|project|manager/i.test(query)){
     if(sequence.includes('AI search plan'))sequence.push('public people search');
     return [{url:profile,title:'Karl Vester - Projektleder',description:'Projektleder · Erfaring: Fjord Form'}];
    }
    return [];
   },
   registry:async({market})=>{registerMarkets.push(market);return {status:'unsupported'};},apollo:async()=>{sequence.push('Apollo identities');return {people:[{
    id:'pending-project-manager',first_name:'Claus',last_name_obfuscated:'Ma***n',title:'Project Manager',organization:{name:company},has_email:true
   }]};},
   plan:async(_env,_workspace,{queries})=>{
    sequence.push('AI search plan');
    return {queries:queries.slice(0,4),findMorePeople:false};
   },
   publicIndex:async()=>{sequence.push('free contact search');return [];},
   dossier:async()=>{sequence.push('company research');return {status:'partial',continuation:false,people:[],facts:[],channels:[],sources:[],passes:[]};},
   review:async()=>({supervisor:{status:'not_assessed'},conflicts:[]}),
   emailWaterfall:async(_env,_workspace,owner,names,options)=>{
    sequence.push('priority email lookup');
    assert.equal(owner,domain);assert.equal(options.maxCredits,0);batch.push([...names]);
    return names.map(name=>{
     if(name==='Karl Vester')return {status:'incomplete',reason:'No provider ran within the credit allowance.'};
     if(name==='Erik Madsen')return {status:'found',email:'em@'+domain,finder:'enrow',qualification:'valid',mailbox:'unverified'};
     assert.equal(name,'Lars Jensen');
     return {status:'found',email:'lj@'+domain,finder:'orbisearch',qualification:'safe',mailbox:'deliverable',verifier:'orbisearch',confidence:98,catchAll:false};
    });
   }
  }
 });
 t.after(()=>f.close());
 const state=await f.getState();
 state.payload.discovery.selectedProspects=[];
 state.payload.main.step=2;state.payload.meta.discovery.visibleStep=2;
 await f.replace(state.payload,state.version);
 const browser=await chromium.launch({executablePath,args:['--no-sandbox']});t.after(()=>browser.close());
 const context=await browser.newContext();
 await context.route('**/api/buyers/research?*',previousWebsiteJob);
 await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);
 await context.route('**/*',route=>new URL(route.request().url()).origin===f.origin?route.fallback():route.abort());
 const page=await context.newPage();
 async function openScanner(){
  await page.waitForFunction(()=>window.LeadIntelServerBridge?.session?.authenticated&&window.LeadIntelDiscoveryUI?.openWebsiteBuyers);
  await page.locator('[data-step-marker="2"]').click();
  await page.locator('#website-scanning-open').click();
 }
 await page.goto(f.origin+'/customer/');await openScanner();
 await page.locator('#website-scanning-url').fill(home);
 await page.getByRole('button',{name:'Scan website',exact:true}).click();
 await page.getByRole('table',{name:'Website scan results'}).waitFor();
 await page.getByRole('button',{name:'Find buyers',exact:true}).filter({visible:true}).click();
 await page.waitForFunction(()=>discovery?.selectedProspects?.some(c=>c.buyerResearchJob?.id));
 const job=f.DB.raw.prepare('SELECT id FROM buyer_research_jobs WHERE domain=?').get(domain);
 for(let i=0;i<25;i++){
  const {status}=f.DB.raw.prepare('SELECT status FROM buyer_research_jobs WHERE id=?').get(job.id);
  if(!['running','queued'].includes(status))break;
  await f.runJobs(job.id);
 }
 const panel=page.locator('#website-buyer-results'),cards=panel.locator('.selected-prospect-person');
 async function assertResults(){
  try{await panel.getByText('3 priority buyers',{exact:true}).waitFor({timeout:12000});}
  catch(error){throw Error('Unexpected shortlist: '+await panel.innerText(),{cause:error});}
  assert.equal(await panel.locator('.buyer-pending-identities li').filter({hasText:'Claus'}).count(),1);
  assert.equal(await cards.filter({hasText:'Claus'}).count(),0);
  const ceo=cards.filter({hasText:'Lars Jensen'});
  assert.ok(await ceo.locator('a[href="'+ceoProfile+'"]').count(),'profile linked to the company survives on the CEO card');
  assert.equal(await ceo.locator('a[href="'+decoy+'"]').count(),0);
  for(const [name,expected] of [
   ['Lars Jensen',['lj@'+domain,'Mailbox deliverable']],
   ['Erik Madsen',['em@'+domain,'Mailbox unverified']],
   ['Karl Vester',['Check incomplete','No provider ran within the credit allowance.']]
  ]){
   const card=cards.filter({hasText:name});const text=await card.innerText();
   assert.deepEqual(await card.locator('[data-contact-channel]').evaluateAll(nodes=>nodes.map(node=>node.dataset.contactChannel)),['linkedin','phone','company'],'private Gmail is not searched for, so it has no field');
   const workEmail=card.locator('[data-contact-channel=company]');
   assert.equal(await workEmail.getAttribute('data-contact-status'),name==='Karl Vester'?'incomplete':'found',name+' work email field state');
   for(const value of expected)assert.ok(text.includes(value),name+' should show '+value+'; actual '+text);
   assert.deepEqual(await card.locator('.buyer-four-actions button').allTextContents(),['Paid email','Paid phone','Refresh','Proceed']);
  }
 }
 await page.waitForFunction(()=>discovery?.selectedProspects?.some(c=>c.buyerResearchJob?.id&&!['queued','running'].includes(c.buyerResearchJob.status)));
 await assertResults();
 const first=stage=>{assert.ok(sequence.includes(stage),stage+' must run');return sequence.indexOf(stage);};
 // The scanned address names the country, so the national register and the local titles are searched.
 assert.deepEqual([...new Set(registerMarkets)],['Denmark']);
 assert.ok(first('company website')<first('Apollo identities'));
 assert.ok(first('AI search plan')<first('company website'));
 assert.ok(first('public people search')<first('Apollo identities'));
 // Website contact discovery skips the company dossier and preserves the separate paid reveal actions.
 assert.ok(!sequence.includes('company research'),'the company dossier must not run for website Find buyers');
 assert.ok(first('public people search')<first('priority email lookup'));
 const callsBeforeReload=[...sequence];
 // Owner decision, 10 Dec 2026: the fresh scan and its run are drafts until the explicit Save.
 // Save buyer research keeps the run and saves the draft scan with it.
 await panel.getByRole('button',{name:'Save buyer research',exact:true}).click();
 await panel.getByText('Not saved.').waitFor({state:'hidden'});
 assert.equal((await page.evaluate(()=>LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true}))).saved,true);
 await page.reload();await openScanner();await assertResults();
 assert.deepEqual(sequence,callsBeforeReload);
 assert.deepEqual(batch.map(names=>names.sort()),[['Erik Madsen','Karl Vester','Lars Jensen']]);
 assert.equal(f.DB.raw.prepare('SELECT count(*) AS n FROM buyer_research_jobs WHERE domain=?').get(domain).n,1);
 assert.equal(f.DB.raw.prepare('SELECT count(*) AS n FROM additional_contact_attempts').get().n,0);
 await panel.getByRole('button',{name:'Close buyers'}).click();
 await page.getByRole('button',{name:'Keep working'}).click();
 assert.equal(f.DB.raw.prepare('SELECT COUNT(*) n FROM saved_buyer_shortlists').get().n,0);
 await panel.getByRole('button',{name:'Close buyers'}).click();
 await page.getByRole('dialog').getByRole('button',{name:'Save shortlist',exact:true}).click();
 await panel.waitFor({state:'hidden'});
 const savedDocument=f.DB.raw.prepare('SELECT * FROM saved_buyer_shortlists WHERE id=?').get(job.id);
 for(const value of ['Lars Jensen','lj@'+domain,'em@'+domain,'LinkedIn','Direct work phone','Work email'])assert.ok(savedDocument.body.includes(value),value);
 assert.deepEqual(sequence,callsBeforeReload);
 const previousScan=await page.locator('#website-scanning-history').inputValue();
 f.DB.raw.prepare("UPDATE buyer_research_jobs SET status='needs_review',last_error='workspace_records_full:5678',revision=revision+1 WHERE id=?").run(job.id);
 await page.getByRole('button',{name:'Scan website',exact:true}).click();
 // The new scan is an unsaved draft: the history select shows it as the unsaved current entry.
 await page.waitForFunction(old=>{const select=document.querySelector('#website-scanning-history');return select&&select.value!==old&&select.options.length===2;},previousScan);
 assert.equal(await panel.isVisible(),false);
 const started=page.waitForResponse(response=>{
  const request=response.request();
  return request.method()==='POST'&&new URL(response.url()).pathname==='/api/buyers/research'&&request.postDataJSON()?.action!=='open_profile'&&Boolean(request.postDataJSON()?.websiteScanId);
 });
 await page.getByRole('button',{name:'Find buyers',exact:true}).filter({visible:true}).click();
 const response=await started;
 assert.ok(response.ok(),await response.text());
 // Find buyers always searches under a key no earlier run used (owner decision, 10 Dec 2026).
 const freshKey=response.request().postDataJSON().websiteScanId;
 assert.ok(freshKey&&freshKey!==previousScan,'a fresh run must not reuse the saved scan key');
 const fresh=f.DB.raw.prepare("SELECT * FROM buyer_research_jobs WHERE json_extract(input_json,'$.websiteScanId')=?").get(freshKey);
 assert.ok(fresh,'the start response must correspond to a persisted job for this run');
 assert.notEqual(fresh.id,job.id);
 assert.equal(await panel.getByText(/Buyer research paused · CRM/).count(),0);
 assert.equal(f.DB.raw.prepare('SELECT COUNT(*) n FROM buyer_research_jobs WHERE domain=?').get(domain).n,2);

 for(let i=0;i<25;i++){
  const {status}=f.DB.raw.prepare('SELECT status FROM buyer_research_jobs WHERE id=?').get(fresh.id);
  if(!['running','queued'].includes(status))break;
  await f.runJobs(fresh.id);
 }
 await page.waitForFunction(id=>discovery.selectedProspects.some(c=>c.buyerResearchJob?.id===id&&!['running','queued'].includes(c.buyerResearchJob.status)),fresh.id);
 // Save the new run; this also saves the draft scan, so both scans can be switched between.
 await panel.getByRole('button',{name:'Save buyer research',exact:true}).click();
 await panel.getByText('Not saved.').waitFor({state:'hidden'});
 const newScan=await page.locator('#website-scanning-history').inputValue();
 assert.ok(newScan&&newScan!==previousScan);
 await page.locator('#website-scanning-history').selectOption(previousScan);
 await panel.getByText(/Buyer research paused · CRM/).first().waitFor();
 await page.locator('#website-scanning-history').selectOption(newScan);
 await page.waitForFunction(id=>discovery.selectedProspects.some(c=>c.buyerResearchJob?.id===id),fresh.id);
 assert.equal(await panel.getByText(/Buyer research paused · CRM/).count(),0);
 assert.ok(f.DB.raw.prepare("SELECT COUNT(*) AS n FROM buyer_research_tasks WHERE job_id=? AND kind='read' AND json_extract(result_json,'$.reused')=1").get(fresh.id).n>0);
 for(const email of ['lj@'+domain,'em@'+domain])await panel.getByText(email,{exact:true}).first().waitFor();
 assert.equal(batch.flat().filter(name=>name==='Lars Jensen'||name==='Erik Madsen').length,2,'Previously found addresses require no second lookup');

 // Delete the paused scan, then scan that same URL again while its CRM record still exists.
 await page.locator('#website-scanning-history').selectOption(previousScan);
 await panel.getByText(/Buyer research paused · CRM/).first().waitFor();
 await page.getByRole('button',{name:'Delete this scan',exact:true}).click();
 await page.getByRole('dialog').getByRole('button').last().click();
 await page.waitForFunction(()=>document.querySelector('#website-scanning-history')?.options.length===1);
 await page.getByRole('button',{name:'Scan website',exact:true}).click();
 // The rescan is an unsaved draft: the select shows it as the unsaved current entry, not a saved scan.
 await page.waitForFunction(deleted=>{
  const select=document.querySelector('#website-scanning-history');
  return select?.options.length===2&&select.value===''&&![...select.options].some(o=>o.value===deleted);
 },previousScan);
 assert.equal(await panel.isVisible(),false);
 assert.equal(f.DB.raw.prepare('SELECT COUNT(*) n FROM buyer_research_jobs WHERE domain=?').get(domain).n,2,'Scanning alone starts no buyer lookup');

});

test('a saved scan recovers its directory after reopening, including when a page receipt is missing',{timeout:75000},async t=>{
 const executablePath=process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium';
 let chromium;
 try{({chromium}=await loadPlaywright());await access(executablePath);}
 catch(error){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw error;t.skip('Chromium unavailable');return;}
 const documentUrl='https://forge.example/dealer-guide.pdf';
 const services={};
 const f=await journeyFixture({durableJobs:true,researchServices:services});t.after(()=>f.close());
 const {payload,version}=await f.getState(),c=f.candidate,url='https://'+c.domain+'/';
 payload.main.step=2;payload.meta.discovery.visibleStep=2;
 payload.main.websiteScans={activeId:'scan',items:[{id:'scan',scopedBuyers:true,url,name:c.company,rows:[{id:'row',name:c.company,website:url,crmId:c.crmId,sourceUrl:url,quote:c.company,selected:true,identityStatus:'verified',identityUrl:url}]}]};
 await f.replace(payload,version);
 const browser=await chromium.launch({executablePath,args:['--no-sandbox']});t.after(()=>browser.close());
 const context=await browser.newContext(),page=await context.newPage();

 await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);
 await context.route('**/*',route=>new URL(route.request().url()).origin===f.origin?route.fallback():route.abort());
 async function openScan(){
  await page.goto(f.origin+'/customer/');
  await page.waitForFunction(()=>window.LeadIntelDiscoveryUI?.openWebsiteBuyers&&window.LeadIntelServerBridge?.ready);
  await page.locator('[data-step-marker="2"]').click();await page.locator('#website-scanning-open').click();
 }
 await openScan();
 const started=page.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON()?.action==='start'&&new URL(r.url()).pathname==='/api/buyers/research');
 await page.getByRole('button',{name:'Find buyers',exact:true}).filter({visible:true}).click();await started;
 const job=f.DB.raw.prepare('SELECT * FROM buyer_research_jobs').get();
 for(let i=0;i<20;i++){
  if(!['queued','running'].includes(f.DB.raw.prepare('SELECT status FROM buyer_research_jobs WHERE id=?').get(job.id).status))break;
  await f.runJobs(job.id);
 }
 const panel=page.locator('#website-buyer-results');
 const roster=panel.getByText('2 people listed on the company website',{exact:true});
 const assertRoster=async()=>{await roster.click();assert.deepEqual(await roster.locator('..').locator('li strong').allTextContents(),['Robert Lund','Alice Berg']);await roster.click();};
 await assertRoster();
 // Owner decision, 10 Dec 2026: the run is a draft until its explicit Save; only a saved run reopens.
 await panel.getByRole('button',{name:'Save buyer research',exact:true}).click();
 await panel.getByText('Not saved.').waitFor({state:'hidden'});
 const commands=f.calls.filter(call=>call.action==='start').length;
 await page.evaluate(()=>LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true}));
 // A terminal scan with existing buyers used to skip recovery entirely. Replay
 // the old direct-reader receipt, where indentation split the heading and name.
 const db=f.DB.raw;
 const checkpoint=readBuyerCheckpoint(db.prepare('SELECT result_json FROM buyer_research_jobs WHERE id=?').get(job.id).result_json);
 delete checkpoint.buyerDiscovery.officialStaffRoster;
 db.prepare('UPDATE buyer_research_jobs SET result_json=? WHERE id=?').run(JSON.stringify(checkpoint),job.id);
 const receipt=db.prepare("SELECT task_key,result_json FROM buyer_research_tasks WHERE job_id=? AND request_value=? AND status='complete'").get(job.id,url+'team');
 assert.ok(receipt);
 const oldPage=JSON.parse(receipt.result_json);
 oldPage.metadata={...oldPage.metadata,source:'direct-fallback'};
 oldPage.markdown='###\nRobert Lund\nHead of Procurement\n###\nAlice Berg\nChief Operating Officer';
 db.prepare('UPDATE buyer_research_tasks SET result_json=? WHERE job_id=? AND task_key=?').run(JSON.stringify(oldPage),job.id,receipt.task_key);
 await openScan();
 await assertRoster();
 // If the directory receipt was never saved, repair only this scan using
 // the public homepage's published staff link. The rest of the job is retained.
 db.prepare('DELETE FROM buyer_research_tasks WHERE job_id=? AND task_key=?').run(job.id,receipt.task_key);
 checkpoint.people=[];checkpoint.buyerDiscovery.pool=[];
 db.prepare('UPDATE buyer_research_jobs SET result_json=? WHERE id=?').run(JSON.stringify(checkpoint),job.id);
 await openScan();
 await panel.getByText(/staff directory not read|no staff names found/).first().waitFor();
 // Find buyers never rewrites a saved run any more; the staff directory is repaired through its own control.
 await panel.locator('[data-read-staff]').click();
 await assertRoster();
 assert.equal(f.calls.filter(call=>call.action==='read_staff').length,1);
 assert.equal(f.calls.filter(call=>call.action==='start').length,commands);
 const repaired=readBuyerCheckpoint(db.prepare('SELECT result_json FROM buyer_research_jobs WHERE id=?').get(job.id).result_json);
 assert.ok(repaired.buyerDiscovery.pool.some(p=>p.name==='Alice Berg'));
 await openScan();await assertRoster();
 assert.deepEqual(repaired.buyerDiscovery.officialStaffRoster.map(p=>p.name),['Robert Lund','Alice Berg']);
 // Owner decision, 10 Dec 2026: Find buyers never rewrites a saved run. A fresh search starts under
 // its own key, discovers the first-name-only manager on the website, and its own document review
 // confirms her full name and published e-mail; the saved run stays untouched.
 services.search=async()=>[{url:documentUrl,title:'Dealer contacts'}];
 services.read=async address=>({url:address,markdown:address===documentUrl?'<td>Sales Manager: Dana Smith - dana@forge.example (ext 15)<br></td>':'# Forge Industries\n\nForge Industries builds equipment.\n\n### Robert Lund\n\nHead of Procurement\n\n### Alice Berg\n\nChief Operating Officer\n\n### Dana\n\nSales Manager',metadata:{sourceURL:address}});
 await openScan();await assertRoster();
 const savedRevision=db.prepare('SELECT revision FROM buyer_research_jobs WHERE id=?').get(job.id).revision;
 const startedFresh=page.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON()?.action==='start');
 await page.getByRole('button',{name:'Find buyers',exact:true}).filter({visible:true}).click();
 assert.ok((await startedFresh).ok());
 const freshJob=()=>db.prepare('SELECT * FROM buyer_research_jobs WHERE id<>? ORDER BY rowid DESC LIMIT 1').get(job.id);
 assert.ok(freshJob(),'Find buyers starts its own job instead of rewriting the saved run');
 assert.notEqual(JSON.parse(freshJob().input_json).websiteScanId,JSON.parse(job.input_json).websiteScanId);
 for(let i=0;i<25;i++){
  if(!['queued','running'].includes(freshJob().status))break;
  await f.runJobs(freshJob().id);
 }
 assert.equal(f.calls.filter(call=>call.action==='review_documents').length,0,'documents are reviewed inside the fresh run, not by a client repair call');
 assert.equal(db.prepare('SELECT revision FROM buyer_research_jobs WHERE id=?').get(job.id).revision,savedRevision,'the saved run is untouched by the fresh search');
 const matched=panel.locator('.website-shortlist-person').filter({hasText:'Dana Smith'});
 const published=matched.getByRole('link',{name:/dana@forge.example/});
 try{await published.waitFor();}catch(e){throw Error('Dana missing. PANEL: '+await panel.innerText()+' JOB people: '+JSON.stringify(readBuyerCheckpoint(freshJob().result_json).people?.map(p=>({name:p.name,publicName:p.publicName,title:p.title,id:p.id})))+' DIAG: '+freshJob().diagnostic_json?.slice(0,1500),{cause:e});}
 assert.equal(await published.getAttribute('href'),documentUrl);
 await matched.getByRole('button',{name:'Open',exact:true}).click();
 await panel.locator('.buyer-four-actions').waitFor();
 await panel.getByText('dana@forge.example',{exact:true}).first().waitFor();
 assert.equal(db.prepare('SELECT count(*) n FROM buyer_research_jobs WHERE id<>?').get(job.id).n,2,'the fresh search and the opened profile are their own jobs');

});

for(const partial of [false,true])test(partial?'An unresolved profile explains the paid hold and Refresh can confirm the selected identity':'Find buyers stops at the shortlist and Proceed opens one saved person profile', {timeout:80000}, async t=>{
 const executablePath=process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium';
 let chromium;
 try{({chromium}=await loadPlaywright());await access(executablePath);}catch(error){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw error;t.skip('Chromium unavailable');return;}
 let publishSurname=false;
 const researchServices=partial?{
  apollo:async()=>({people:[{id:'michael-identity',first_name:'Michael',last_name_obfuscated:'Fi***e',title:'Head of Procurement',organization:{name:'Forge Industries'}}]}),
  search:async query=>publishSurname&&query.includes('"Michael"')?[{url:'https://www.linkedin.com/in/michael-fixture',title:'Michael Fixture - Head of Procurement at Forge Industries | LinkedIn',description:'Michael Fixture, Head of Procurement at Forge Industries.'}]:[]
 }:undefined;
 const f=await journeyFixture({durableJobs:true,durableWebsite:true,researchServices});
 let browser;
 t.after(async()=>{try{await browser?.close();}finally{await f.close();}});
 const {payload,version}=await f.getState(),c=f.candidate,home='https://'+c.domain+'/';
 payload.main.step=2;payload.meta.discovery.visibleStep=2;
 payload.main.websiteScans={activeId:'scan',items:[{id:'scan',scopedBuyers:true,url:home,name:c.company,rows:[{id:'row',name:c.company,website:home,crmId:c.crmId,sourceUrl:home,quote:c.company,selected:true,identityStatus:'verified',identityUrl:home}]}]};
 await f.replace(payload,version);
 browser=await chromium.launch({executablePath,args:['--no-sandbox']});
 const ctx=await browser.newContext(),page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await ctx.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);
 await ctx.route('**/*',route=>new URL(route.request().url()).origin===f.origin?route.continue():route.abort());
 async function openScan(){
  await page.goto(f.origin+'/customer/');
  await page.waitForFunction(()=>window.LeadIntelDiscoveryUI?.openWebsiteBuyers&&window.LeadIntelServerBridge?.ready);
  await page.locator('[data-step-marker="2"]').click();await page.locator('#website-scanning-open').click();
 }
 const db=f.DB.raw, jobs=()=>db.prepare('SELECT * FROM buyer_research_jobs ORDER BY rowid').all();
 await openScan();assert.equal(jobs().length,0);
 const start=page.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON()?.action==='start');
 const time=Date.now();await page.locator('#website-scanning-workspace').getByRole('button',{name:'Find buyers',exact:true}).click();await start;
 const parent=jobs()[0];assert.ok(JSON.parse(parent.input_json).shortlistOnly);
 const progress=page.locator('#website-buyer-results .shortlist-progress');
 if(!partial){
  // Owner, 2 Dec 2026: the search says what it is doing, why, what comes next and about how long it takes.
  await progress.getByText(/^Step \d of 5 · (About \d+ min left|Less than a minute left)$/).waitFor();
  assert.ok(await progress.getByText(/^Next: /).isVisible());
  assert.equal(await progress.getByText(/saved checks|credits/i).count(),0);
  assert.ok(await progress.getByRole('progressbar').isVisible());
  const clock=progress.locator('[data-shortlist-clock]');
  const firstTime=await clock.textContent();
  await page.waitForFunction(value=>{const clock=document.querySelector('#website-buyer-results [data-shortlist-clock]');return clock&&clock.textContent!==value;},firstTime);
  assert.match(await clock.textContent(),/^\d+:\d{2}$/);
 }

 await f.runJobs(parent.id);
 for(let i=0;i<8&&['queued','running'].includes(jobs()[0].status);i++)await f.runJobs(parent.id);
 const panel=page.locator('#website-buyer-results');
 const row=panel.locator('.selected-prospect-person').filter({hasText:partial?'Michael':'Alice Berg'});
 try{await row.locator('[data-open-scan-person]:enabled').waitFor({timeout:15000});}catch(e){throw Error(await panel.innerText()+' '+errors.join('; '),{cause:e});}
 t.diagnostic('Controlled click to shortlist '+((Date.now()-time)/1000).toFixed(1)+' seconds (simulated providers).');
 assert.equal(jobs()[0].phase,'done');assert.equal(jobs().length,1);assert.equal(await panel.locator('.buyer-four-actions').count(),0);
 assert.equal(await progress.getByRole('progressbar').getAttribute('value'),'5','all five steps are shown as done');
 assert.equal(await progress.locator('[data-shortlist-clock]').count(),0);
 assert.match(await progress.innerText(),/Search finished/);
 const parentFinal=jobs()[0];
 const personId=await row.locator('button').getAttribute('data-open-scan-person');
 async function select(){
  const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON()?.action==='open_profile');
  await row.getByRole('button',{name:'Open',exact:true}).click();const res=await response;assert.equal(res.status(),200,await res.text());
  assert.deepEqual((await panel.locator('.buyer-four-actions button').allTextContents()).map(label=>label==='Refreshing…'?'Refresh':label),['Paid email','Paid phone','Refresh','Proceed']);
 }
 await select();
 if(partial){
  await f.runJobs(jobs()[1].id);
  await panel.getByText(/Full name not confirmed for Michael.*Paid e-mail and phone need a full name/).waitFor();
  assert.ok(await panel.getByRole('button',{name:'Paid phone'}).isDisabled());
  assert.ok(await panel.getByRole('button',{name:'Paid email'}).isDisabled());
  publishSurname=true;
  const response=page.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON()?.retryIdentityJobId===jobs()[1].id);
  await panel.getByRole('button',{name:'Refresh',exact:true}).click();
  assert.equal((await response).status(),200);
  assert.equal(jobs().length,3);
  const retry=jobs()[2];
  for(let i=0;i<12&&['running','queued'].includes(jobs()[2].status);i++)await f.runJobs(retry.id);
  await panel.locator('.selected-prospect-person-name strong').getByText('Michael Fixture',{exact:true}).waitFor();
  await page.waitForFunction(()=>{const b=document.querySelector('#website-buyer-results [data-prospect-enrich-phone]');return b&&!b.disabled;});
  assert.ok(await panel.getByRole('button',{name:'Paid email'}).isEnabled());
  assert.deepEqual(errors,[]);return;
 }
 const child=jobs()[1],input=JSON.parse(child.input_json);assert.deepEqual(input.personIds,[personId]);assert.equal(input.sourceShortlistId,parent.id);assert.equal(child.phase,'contacts');
 assert.deepEqual(JSON.parse(child.result_json).people.map(p=>p.name),['Alice Berg']);
 await panel.getByRole('button',{name:'Back to shortlist'}).click();await select();assert.equal(jobs().length,2);
 await f.runJobs(child.id);
 const updated=jobs()[1];
 assert.deepEqual(readBuyerCheckpoint(updated.result_json).people.map(p=>p.name),['Alice Berg']);
 assert.equal(jobs()[0].revision,parentFinal.revision);
 // Owner decision, 10 Dec 2026: the run is a draft until its explicit Save; only a saved run reopens.
 await panel.getByRole('button',{name:'Back to shortlist'}).click();
 await panel.getByRole('button',{name:'Save buyer research',exact:true}).click();
 await panel.getByText('Not saved.').waitFor({state:'hidden'});
 await page.evaluate(()=>LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true}));
 await openScan();await select();assert.equal(jobs().length,2);
 assert.deepEqual(errors,[]);
});
