const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises');
const openCompanySearchHistory=require('./helpers/open-company-search-history.cjs');

// Match the browser's Profile pipeline before signing fixture approval. A saved
// targeting edit must be confirmed into canonical Profile context first.
function companyFixtureProfileRuntime(){
 const vm=require('node:vm'),readFileSync=require('node:fs').readFileSync,r={URL,console,Date,TextEncoder};vm.createContext(r);
 for(const file of ['step2-brief-schema.js','profile-engine.js','company-brain.js','canonical-intelligence.js','canonical-profile-runtime.js','step2-readiness-engine.js','monitoring-model.js','market-engine.js','strategy-integrity.js'])vm.runInContext('(function(){'+readFileSync(require.resolve('../'+file),'utf8')+'\n})()',r);
 r.LeadIntelStep2Readiness.patchProfileEngine(r.LeadIntelProfile,r);
 return r;
}

for(const failFirst of [false,true])test('CRM-only Companies selection awaits saved research and retains its manual committee after reopen (read failure='+failFirst+')',{timeout:90000},async t=>{
 if(!process.execArgv.some(a=>a.includes('register-wasm-loader'))){t.skip('Required native Companies CI runs this SQL/browser journey.');return;}
 const {journeyFixture,loadPlaywright,workspaceId,sessionToken}=await import('../../backend/test/step5-journey-fixture.mjs'),{activeBuyerProfile}=await import('../../backend/src/buyer-research-store.js'),D=require('../discovery-engine.js'),Crm=require('../crm-engine.js'),f=await journeyFixture({durableJobs:true}),{chromium}=await loadPlaywright(),browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});let context,release;const errors=[];
 try{
  const initial=await f.getState(),now=new Date().toISOString(),profile=activeBuyerProfile(initial.payload),text='Forge manufactures industrial equipment in Sweden. Its production facilities use industrial automation and custom machinery to coordinate production lines and engineering operations for business customers.',base={company:'Forge',domain:f.candidate.domain,website:'https://forge.example/',crmId:f.candidate.crmId,market:'Sweden',people:[],evidence:[{url:'https://forge.example/operations',title:'Forge',text,sourceRead:true,verifiedAt:now}]};
  const parsed=D.parseBuyerFit(JSON.stringify({companies:[{domain:base.domain,fit:85,relationship:'buyer',offerId:'offer-0',reason:'Production operations use the confirmed industrial automation offer.',buyerRole:'manufacturer',evidence:[{sourceId:'source-0',quote:text}]}]}),[base],profile)[0],q=D.assessCompanyQualification(parsed,profile,initial.payload.main.market,{researchedAt:now});assert.equal(q.eligible,true);
  const fresh={...parsed,qualification:q,qualified:true,marketVerified:true,fitVerified:true,buyerVerified:true,qualificationGaps:[],score:{total:q.score,fit:q.buyerFitPoints,signal:q.signalPoints},people:[],peopleStatus:'idle',researchedAt:now,needsRecheck:false},old={...f.candidate,company:'Forge',website:base.website,buyerRoles:'Head of Procurement',buyerRolesSource:'manual',buyerRolesChanged:false,buyerDiscovery:{opportunityRoles:['Head of Procurement'],checkedAt:now,researchIncomplete:true,providerStatus:{firecrawl:{status:'complete'}}},publicResearch:{sources:['https://forge.example/team']}};
  const seed=await fetch(f.origin+'/api/crm/companies?workspace_id='+workspaceId,{method:'POST',headers:{Cookie:'leadintel_session='+sessionToken,'Content-Type':'application/json'},body:JSON.stringify(Crm.mapDiscoveryCandidateToCrm(old))});assert.equal(seed.ok,true);initial.payload.discovery={...initial.payload.discovery,qualityVersion:D.DISCOVERY_QUALITY_VERSION,candidates:[fresh],selectedProspects:[],status:'complete',lastRunAt:now,needsRefresh:false};initial.payload.meta.discovery.activeJourneyStage=4;assert.equal((await f.replace(initial.payload,initial.version)).conflict,false);
  async function open(){context=await browser.newContext({viewport:{width:1440,height:1000}});await context.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort());await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(f.origin+'/customer/');await page.waitForFunction(()=>window.LeadIntelServerBridge?.ready&&window.LeadIntelDiscoveryUI&&typeof discovery!=='undefined'&&discovery);await page.waitForLoadState('networkidle');return page;}
  let page=await open();await page.evaluate(()=>{for(const c of discovery.candidates)c.strategyFingerprint=fingerprint();saveDiscovery();});assert.equal((await page.evaluate(()=>LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true}))).saved,true);await page.locator('.steps [data-workflow-stage="4"] strong').click();await openCompanySearchHistory(page);const select=page.locator('[data-action="select-qualified-buyers"][data-company-key="forge.example"]');await select.locator('xpath=ancestor::details[contains(@class,"company-result-row")]').locator(':scope > summary').click();
  let entered;const requested=new Promise(resolve=>entered=resolve),gate=new Promise(resolve=>release=resolve);let broken=failFirst;
  await page.route('**/api/crm/companies/*',async route=>{if(route.request().method()==='GET'&&new URL(route.request().url()).pathname==='/api/crm/companies/'+old.crmId){if(broken)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Controlled CRM unavailable'})});entered();await gate;}return route.continue();});
  await select.click();if(failFirst){await page.waitForFunction(()=>discovery.selectedProspects[0]?.peopleStatus==='error'&&!discovery.selectedProspects[0]?.__leadIntelBuyerStart);assert.equal(f.DB.raw.prepare('SELECT COUNT(*) n FROM buyer_research_jobs').get().n,0);broken=false;await page.locator('.primary-btn[data-find-prospect-buyers="forge.example"]').click();}
  await requested;assert.equal(f.DB.raw.prepare('SELECT COUNT(*) n FROM buyer_research_jobs').get().n,0,'No Buyer job starts while current CRM research is unread');release();await page.waitForFunction(explicitFind=>{const c=discovery.selectedProspects[0];return c?.people.length===2&&(explicitFind?Boolean(c.buyerResearchJob?.id):!c.__leadIntelBuyerStart);},failFirst);
  if(failFirst){const job=f.DB.raw.prepare('SELECT input_json FROM buyer_research_jobs').get(),input=JSON.parse(job.input_json);assert.equal(input.fullResearch,true);assert.ok(!input.paidResearch);assert.ok(input.roles.includes('Head of Procurement'));}
  const restored=await page.evaluate(()=>({roles:discovery.selectedProspects[0].buyerRoles,source:discovery.selectedProspects[0].buyerRolesSource}));assert.equal(restored.roles,'Head of Procurement');assert.equal(restored.source,'manual');assert.equal((await page.evaluate(()=>LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true}))).saved,true);await context.close();page=await open();
  const reopened=await page.evaluate(()=>({roles:discovery.selectedProspects[0].buyerRoles,source:discovery.selectedProspects[0].buyerRolesSource,changed:discovery.selectedProspects[0].buyerRolesChanged,people:discovery.selectedProspects[0].people.length}));assert.deepEqual(reopened,{roles:'Head of Procurement',source:'manual',changed:false,people:2});assert.equal(f.DB.raw.prepare('SELECT COUNT(*) n FROM buyer_research_jobs').get().n,failFirst?1:0);assert.equal(f.providerCalls.length,0);assert.deepEqual(errors,[]);
 }finally{release?.();await context?.close();await browser.close();await f.close();}
});

test('actual Companies Save preserves current CRM Buyer research and committee decisions',{timeout:90000},async t=>{
 if(!process.execArgv.some(a=>a.includes('register-wasm-loader'))){t.skip('Required native Companies CI runs this SQL/browser journey.');return;}
 const {journeyFixture,loadPlaywright,workspaceId,sessionToken}=await import('../../backend/test/step5-journey-fixture.mjs'),{activeBuyerProfile}=await import('../../backend/src/buyer-research-store.js'),{ready,settleInitialSave}=await import('../../scripts/verify-step5-journey.mjs');
 const D=require('../discovery-engine.js'),Crm=require('../crm-engine.js'),f=await journeyFixture(),{chromium}=await loadPlaywright(),browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});let context;const errors=[];
 try{
  const initial=await f.getState(),now=new Date().toISOString(),profile=activeBuyerProfile(initial.payload),text='Forge manufactures industrial equipment in Sweden. Its production facilities use industrial automation and custom machinery to coordinate production lines and engineering operations for business customers.',base={company:'Forge',domain:f.candidate.domain,website:'https://forge.example/',crmId:f.candidate.crmId,market:'Sweden',people:[],evidence:[{url:'https://forge.example/operations',title:'Forge',text,sourceRead:true,verifiedAt:now}]};
  const parsed=D.parseBuyerFit(JSON.stringify({companies:[{domain:base.domain,fit:85,relationship:'buyer',offerId:'offer-0',reason:'Production operations use the confirmed industrial automation offer.',buyerRole:'manufacturer',evidence:[{sourceId:'source-0',quote:text}]}]}),[base],profile)[0],q=D.assessCompanyQualification(parsed,profile,initial.payload.main.market,{researchedAt:now});assert.equal(q.eligible,true,JSON.stringify(q.gaps));
  const fresh={...parsed,qualification:q,qualified:true,marketVerified:true,fitVerified:true,buyerVerified:true,qualificationGaps:[],score:{total:q.score,fit:q.buyerFitPoints,signal:q.signalPoints},people:[],peopleStatus:'idle',researchedAt:now,needsRecheck:false},old={...f.candidate,company:'Forge',website:base.website,buyerRoles:'Head of Procurement',buyerRolesSource:'manual',buyerRolesChanged:true,buyerDiscovery:{checkedAt:now,researchIncomplete:true,providerStatus:{firecrawl:{status:'complete'}}},publicResearch:{sources:['https://forge.example/team'],issues:['Retained research issue']}};
  const seeded=await fetch(f.origin+'/api/crm/companies?workspace_id='+workspaceId,{method:'POST',headers:{Cookie:'leadintel_session='+sessionToken,'Content-Type':'application/json'},body:JSON.stringify(Crm.mapDiscoveryCandidateToCrm(old))});assert.equal(seeded.ok,true);
  initial.payload.discovery={...initial.payload.discovery,qualityVersion:D.DISCOVERY_QUALITY_VERSION,candidates:[fresh],selectedProspects:[old],status:'complete',lastRunAt:now,needsRefresh:false};initial.payload.meta.discovery.activeJourneyStage=4;assert.equal((await f.replace(initial.payload,initial.version)).conflict,false);
  context=await browser.newContext({viewport:{width:1440,height:1000}});await context.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort());await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(f.origin+'/customer/');await ready(page);await page.evaluate(()=>{for(const c of discovery.candidates)c.strategyFingerprint=fingerprint();saveDiscovery();});await settleInitialSave(page);await page.locator('.steps [data-workflow-stage="4"] strong').click();await openCompanySearchHistory(page);
  const save=page.locator('[data-action="save-crm"][data-company-key="forge.example"]');await save.locator('xpath=ancestor::details[contains(@class,"company-result-row")]').locator(':scope > summary').click();await save.waitFor({state:'visible'});
  const read=()=>JSON.parse(f.DB.raw.prepare('SELECT research_snapshot_json FROM crm_intelligence WHERE company_id=?').get(old.crmId).research_snapshot_json),before=read();await save.click();await page.waitForFunction(()=>document.getElementById('toast')?.textContent.includes('saved to Master CRM'),null,{timeout:15000});const after=read();
  assert.deepEqual(after.buyerResearch,before.buyerResearch);assert.equal(after.buyerRoles,before.buyerRoles);assert.equal(after.buyerRolesChanged,true);assert.equal(after.companyResearch.buyerRolesSource,'manual');assert.equal(await page.evaluate(()=>discovery.selectedProspects[0].people.length),2);assert.deepEqual(errors,[]);assert.equal(f.providerCalls.length,0);
 }finally{await context?.close();await browser.close();await f.close();}
});

test('authenticated Companies restores checked results after a derived-priority false reset and fresh browser reopen',{timeout:90000},async t=>{
 if(!process.execArgv.some(a=>a.includes('register-wasm-loader'))){t.skip('Required native Companies CI runs this SQL/browser journey.');return;}
 const {loadPlaywright,sessionToken}=await import('../../backend/test/step5-journey-fixture.mjs'),{step7Fixture}=await import('../../backend/test/step7-journey-fixture.mjs'),{ready,settleInitialSave}=await import('../../scripts/verify-step5-journey.mjs');
 const {chromium}=await loadPlaywright(),f=await step7Fixture({activated:false,connected:false}),browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});let context,page;
 const seed=await f.getState(),main=seed.payload.main;main.step=5;main.market.opportunities=[{id:'opp-sweden',market:'Sweden',active:true,evidence:[],score:{total:0}}];main.market.strategyApproval=companyFixtureProfileRuntime().LeadIntelStrategyIntegrity.approval(main);seed.payload.meta.discovery={...seed.payload.meta.discovery,activeJourneyStage:4,visibleStep:5};await f.replace(seed.payload,seed.version);
 const protectedWork=p=>JSON.stringify([p.discovery.selectedProspects.map(c=>[c.domain,c.people.map(b=>[b.id,b.name,b.title,b.publicEmail,b.publicEmailUrl,b.publicLinkedinUrl,b.kept])]),[...(p.outreach?.items||[]),...Object.values(p.outreach?.buyerDrafts||{})].map(i=>[i.domain,i.selectedPersonId,i.drafts?.emailSubject,i.drafts?.emailBody,i.drafts?.emailBodyHtml,i.messageStudioDraft?.savedDraft])]);const before=protectedWork(seed.payload);
 async function open(){context=await browser.newContext({viewport:{width:1440,height:1000}});await context.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort());await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);page=await context.newPage();await page.goto(f.origin+'/customer/');await ready(page);await settleInitialSave(page);await page.locator('.steps [data-workflow-stage="4"] strong').click();await openCompanySearchHistory(page);await page.waitForFunction(()=>document.querySelector('#step-5 .discovery-panel')?.hidden===false);}
 try{
  await open();const baseline=await page.evaluate(()=>{const profile=companyQualificationProfile(mainState()),now=new Date().toISOString(),company='Northforge',domain='northforge.example',market=String(profile.targetMarkets).split(/[;,]/)[0].trim(),text=company+' manufactures industrial equipment in '+market+'. Our production facilities use industrial automation to coordinate manufacturing operations and improve production flow. Engineering teams plan and operate machinery used for industrial customers. We employ 120 people.',evidence=[{url:'https://'+domain+'/operations',text,sourceRead:true,verifiedAt:now},{url:'https://industry-journal.example/checked',text:company+' operates a manufacturing facility in '+market+' for business customers.',sourceRead:true,verifiedAt:now}],parsed=LeadIntelDiscovery.parseBuyerFit(JSON.stringify({companies:[{domain,fit:84,relationship:'buyer',offerId:'offer-0',reason:'Operating machinery creates a specific application for industrial automation.',buyerRole:'industrial manufacturer',evidence:[{sourceId:'source-0',quote:text}]}]}),[{company,domain,website:'https://'+domain+'/',market,evidence}],profile)[0],q=LeadIntelDiscovery.assessCompanyQualification(parsed,profile,mainState().market,{researchedAt:now}),c={...parsed,qualification:q,qualified:q.eligible,marketVerified:q.eligible,buyerVerified:q.eligible,qualificationGaps:q.gaps,matchedSignals:q.matchedSignals,score:{total:q.score,fit:q.buyerFitPoints,signal:q.signalPoints},researchedAt:now,strategyFingerprint:fingerprint(),searchContextKey:LeadIntelDiscovery.searchContextKey(profile)};if(!q.eligible)throw Error('The retained fixture must be a checked company: '+q.gaps.join('; '));discovery.candidates=[c];discovery.needsRefresh=false;discovery.status='complete';saveMeta({...loadMeta(),fingerprint:fingerprint(),lastCompanyRun:{fingerprint:fingerprint(),scope:'recheck',requestedCount:1}});saveDiscovery();renderAll();return {signature:LeadIntelStrategyIntegrity.signature(mainState()),evidence:JSON.stringify(c.evidence),count:rankedCheckedCompanies().length};});assert.equal(baseline.count,1);
  await settleInitialSave(page);const persisted=await f.getState();assert.equal(persisted.payload.discovery.candidates.length,1,'The actual HTTP/SQL save retained the checked company');await context.close();
  // Simulate the historical saved fingerprint before automatic rescoring.
  // Only its derived total differs; authoritative Strategy/evidence is exact.
  const earlier=raw=>{const fp=JSON.parse(raw);fp.opps=fp.opps.map(row=>[row[0],row[1],row[2]+1]);return JSON.stringify(fp);};
  persisted.payload.discovery.candidates[0].strategyFingerprint=earlier(persisted.payload.discovery.candidates[0].strategyFingerprint);persisted.payload.discovery.needsRefresh=true;const meta=persisted.payload.meta.discovery;meta.fingerprint=earlier(meta.fingerprint);meta.lastCompanyRun.fingerprint=earlier(meta.lastCompanyRun.fingerprint);assert.equal(companyFixtureProfileRuntime().LeadIntelStrategyIntegrity.signature(persisted.payload.main),baseline.signature);const updated=await f.replace(persisted.payload,persisted.version);assert.equal(updated.conflict,false,'The controlled historical snapshot must be committed');await open();
  assert.equal(await page.locator('[data-company-row-key="northforge.example"]').count(),1);assert.equal(await page.locator('[data-company-row-key="northforge.example"] [data-score-state="previous"]').count(),0);const restored=await page.evaluate(()=>({count:rankedCheckedCompanies().length,needsRefresh:discovery.needsRefresh,evidence:JSON.stringify(discovery.candidates[0].evidence)}));assert.equal(restored.count,1);assert.equal(restored.needsRefresh,false);assert.equal(restored.evidence,baseline.evidence);await settleInitialSave(page);
  const saved=(await f.getState()).payload;assert.equal(protectedWork(saved),before,'Saved Buyers and Messages remain intact');assert.equal(f.providerCalls.length,0);
 }catch(error){if(page&&!page.isClosed())t.diagnostic(JSON.stringify(await page.evaluate(()=>({candidates:discovery.candidates.map(c=>({domain:c.domain,company:c.company,current:companyStrategyCurrent(c),eligible:qualificationAssessment(c).eligible})),needsRefresh:discovery.needsRefresh,meta:loadMeta(),active:document.querySelector('.step-view.active')?.id,rows:[...document.querySelectorAll('[data-company-row-key]')].map(e=>e.dataset.companyRowKey),strategy:LeadIntelStrategyIntegrity.status(mainState())}))));throw error;}finally{await context?.close();await browser.close();await f.close();}
});

test('authenticated cumulative ranking keeps ten visible, promotes a new higher score and survives SQL/browser reopen',{timeout:90000},async t=>{
 if(!process.execArgv.some(a=>a.includes('register-wasm-loader'))){t.skip('Required native Companies CI runs this SQL/browser journey.');return;}
 const {loadPlaywright,sessionToken}=await import('../../backend/test/step5-journey-fixture.mjs'),{step7Fixture}=await import('../../backend/test/step7-journey-fixture.mjs'),{ready,settleInitialSave}=await import('../../scripts/verify-step5-journey.mjs');
 const artifactDir=await fs.mkdtemp(require('node:path').join(require('node:os').tmpdir(),'leadintel-company-ranking-'));const {chromium}=await loadPlaywright(),f=await step7Fixture({activated:false,connected:false}),browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});let context,page;const errors=[];
 const seed=await f.getState();seed.payload.main.step=5;seed.payload.meta.discovery={...seed.payload.meta.discovery,activeJourneyStage:4,visibleStep:5};await f.replace(seed.payload,seed.version);const before=seed.payload;const selectedText=p=>JSON.stringify(p.discovery.selectedProspects.map(c=>[c.domain,c.people.map(p=>[p.id,p.name,p.title,p.organization,p.publicName,p.publicEmail,p.publicEmailUrl,p.publicPhone,p.publicPhoneUrl,p.publicLinkedinUrl,p.linkedin_url||'',p.kept,p.publicEmailEvidence?.url,p.publicEmailEvidence?.quote,p.publicPhoneEvidence?.url,p.publicPhoneEvidence?.quote])]));const selected=selectedText(before);assert.ok(before.outreach.items[0]?.drafts?.emailBody?.length>0,'protected draft fixture must contain real saved text');
 const messageText=p=>JSON.stringify([...(p.outreach?.items||[]),...Object.values(p.outreach?.buyerDrafts||{})].map(i=>[i.domain,i.selectedPersonId,i.drafts?.emailSubject,i.drafts?.emailBody,i.drafts?.emailBodyHtml,i.messageStudioDraft?.savedDraft]));const protectedText=messageText(before);
 async function open(){context=await browser.newContext({viewport:{width:1440,height:1100}});await context.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort());await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));await page.goto(f.origin+'/customer/');await ready(page);await settleInitialSave(page);await page.locator('.steps [data-workflow-stage="4"] strong').click();await openCompanySearchHistory(page);await page.waitForFunction(()=>document.querySelector('#step-5 .discovery-panel')?.hidden===false);return page;}
 async function check(){await page.waitForFunction(()=>document.querySelector('#company-candidates [data-company-score]')?.dataset.companyScore==='99');assert.equal(await page.locator('#company-candidates [data-company-rank]').count(),10);assert.equal(await page.locator('[data-company-total]').getAttribute('data-company-total'),'15');const other=page.locator('#discovery-potential-matches details.company-other-results');assert.equal(await other.getAttribute('open'),null);assert.match(await other.locator(':scope > summary').textContent(),/5/);await other.locator(':scope > summary').click();assert.equal(await page.locator('[data-company-rank]').count(),13);assert.equal(await page.locator('[data-company-rank][data-company-key="ranked12.example"]').count(),1);assert.equal(await page.locator('[data-score-state="pending"][data-company-score=""]').count(),2);}
 try{
  await open();await settleInitialSave(page);
  const created=await page.evaluate(()=>{const profile=companyQualificationProfile(mainState()),now=new Date().toISOString();const rows=Array.from({length:13},(_,i)=>{const company='Ranked'+i,domain='ranked'+i+'.example',fit=i===12?99:84-i,text=company+' manufactures industrial equipment in Sweden. Our production facilities use industrial automation to coordinate manufacturing operations and improve production flow. Engineering teams plan and operate machinery used for industrial customers. We employ 120 people.',evidence=[{url:'https://'+domain+'/operations',text,sourceRead:true,verifiedAt:now},{url:'https://industry-journal.example/ranked'+i,text:company+' operates a manufacturing facility in Sweden for business customers.',sourceRead:true,verifiedAt:now}];const c=LeadIntelDiscovery.parseBuyerFit(JSON.stringify({companies:[{domain,fit,relationship:'buyer',offerId:'offer-0',reason:'Operating machinery creates a specific application for industrial automation.',buyerRole:'industrial manufacturer',evidence:[{sourceId:'source-0',quote:text}]}]}),[{company,domain,website:'https://'+domain+'/',market:'Sweden',evidence}],profile)[0],q=LeadIntelDiscovery.assessCompanyQualification(c,profile,mainState().market,{researchedAt:now});if(!q.eligible)throw Error('Controlled company not checked: '+q.gaps.join(';'));return {...c,qualification:q,qualified:true,marketVerified:true,buyerVerified:true,researchedAt:now,strategyFingerprint:fingerprint(),searchContextKey:LeadIntelDiscovery.searchContextKey(profile),people:[]};});window.__newRankedCompany=rows[12];discovery.candidates=rows.slice(0,12);discovery.potentialMatches=[{company:'Pending Manufacturer',domain:'pending.example',market:'Sweden',qualificationGaps:['Verify operating evidence'],evidence:[{url:'https://pending.example/',text:'Pending Manufacturer operates a company in Sweden; its purchasing application still needs verification.',evidenceKind:'search_excerpt'}]}];discovery.status='complete';discovery.needsRefresh=false;discovery.lastRunAt=now;saveMeta({...loadMeta(),targetCount:5,activeJourneyStage:4});saveDiscovery();renderAll();return rankedCompanyResults().total;});
  assert.equal(created,14);await settleInitialSave(page);assert.equal(await page.locator('#company-candidates [data-company-score]').first().getAttribute('data-company-score'),'84');
  const demoted=page.locator('[data-company-row-key="ranked9.example"]');await demoted.locator(':scope > summary').click();await demoted.locator(':scope > summary').focus();await page.evaluate(()=>{discovery.candidates=mergeWorkflowCompanies(discovery.candidates,[window.__newRankedCompany]);saveDiscovery();renderAll();});await settleInitialSave(page);await page.waitForFunction(()=>document.querySelector('#company-candidates [data-company-score]')?.dataset.companyScore==='99');assert.equal(await page.locator('.company-other-results').evaluate(el=>el.open),true,'a focused company moving below rank ten stays visible');assert.equal(await page.evaluate(()=>document.activeElement?.closest('.company-result-row')?.dataset.companyRowKey),'ranked9.example','keyboard focus follows the same company into the remaining list');await page.locator('.company-other-results > summary').click();await page.locator('.steps [data-workflow-stage="4"] strong').click();await openCompanySearchHistory(page);await check();
  const first=page.locator('#company-candidates details.company-result-row').first();assert.equal(await first.getAttribute('open'),null);await first.locator(':scope > summary').focus();await page.keyboard.press('Enter');assert.notEqual(await first.getAttribute('open'),null);await page.evaluate(()=>renderAll());assert.notEqual(await first.getAttribute('open'),null);assert.equal(await first.locator(':scope > summary').evaluate(el=>document.activeElement===el),true,'keyboard focus stays on the reviewed row after rerender');await first.locator(':scope > summary').click();
  await page.evaluate(()=>{discovery.needsRefresh=true;renderAll();});assert.equal(await page.locator('.company-strategy-notice').count(),0);assert.equal(await page.locator('#company-candidates .company-row-status').filter({hasText:'Needs recheck'}).count(),10);
  const geometry=await page.locator('#company-candidates .company-row-summary').evaluateAll(rows=>rows.slice(0,3).map(row=>({name:row.querySelector('.company-row-name').getBoundingClientRect().x,status:row.querySelector('.company-row-status').getBoundingClientRect().x,height:row.getBoundingClientRect().height})));assert.ok(geometry.every(row=>Math.abs(row.name-geometry[0].name)<1&&Math.abs(row.status-geometry[0].status)<1&&row.height<=112),'desktop columns align in compact rows');
  await page.locator('.company-ranking-summary').scrollIntoViewIfNeeded();await page.screenshot({path:artifactDir+'/desktop.png'});await first.locator(':scope > summary').click();assert.equal(await first.locator('.research-check-company').isHidden(),true,'expanded details do not repeat the comparison heading');await first.locator('.company-row-details').screenshot({path:artifactDir+'/desktop-details.png'});await first.locator(':scope > summary').click();for(const width of [1024,820]){await page.setViewportSize({width,height:1000});assert.equal(await page.locator('#company-candidates').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true,'comparison columns fit at '+width+'px');}await page.setViewportSize({width:390,height:844});assert.equal(await page.locator('#company-candidates').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);assert.equal(await page.locator('#discovery-potential-matches').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);await page.locator('#company-candidates .company-row-summary').first().scrollIntoViewIfNeeded();await page.screenshot({path:artifactDir+'/mobile.png'});await page.evaluate(()=>{discovery.needsRefresh=false;renderAll();});await context.close();await open();await check();
  const saved=(await f.getState()).payload;assert.equal(saved.discovery.candidates.length,13);assert.equal(selectedText(saved),selected);assert.equal(messageText(saved),protectedText);assert.equal(f.providerCalls.length,0);assert.deepEqual(errors,[]);
  t.diagnostic(JSON.stringify({httpAuth:true,realSql:true,uniqueCompanies:15,topTen:10,newHigherScoreFirst:true,collapsedOthers:5,unscoredNeverZero:true,freshBrowserReopen:true,mobile:true,alignedCompactRows:true,keyboardDisclosure:true,strategyExplanationOnce:true,originalBuyersAndMessagesPreserved:true,providerCalls:0}));
 }catch(error){if(page&&!page.isClosed()){t.diagnostic(JSON.stringify(await page.evaluate(()=>{const e=document.getElementById('discovery-potential-matches');return {active:document.querySelector('.step-view.active')?.id,ancestors:Array.from((function*(node){while(node){yield node;node=node.parentElement;}})(e)).map(n=>({tag:n.tagName,id:n.id,cls:n.className,hidden:n.hidden,display:getComputedStyle(n).display,visibility:getComputedStyle(n).visibility,open:n.open})).slice(0,8)};})));await page.screenshot({path:'/tmp/company-ranking-native-failure.png',fullPage:true});}throw error;}finally{await context?.close();await browser.close();await f.close();}
});


const savedScores=[66,66,64,58,58,55];
function retainedCompanyWork(payload){
 const d=payload.discovery;
 return {rows:d.potentialMatches.map(c=>[c.domain,c.qualification?.score??null,c.evidence[0]?.url,c.evidence[0]?.text]),
  selected:d.selectedProspects.map(c=>[c.domain,c.crmId,c.people.map(p=>[p.id,p.name,p.kept])]),receipts:d.researchAudit};
}

async function assertSavedCompanyScores(page){
 const snapshot=await page.waitForFunction(()=>{
  const rows=[...document.querySelectorAll('#step-5.active #company-candidates details.company-result-row')];
  if(rows.length!==8)return null;
  return rows.map(row=>({
   rank:row.querySelector('summary .company-row-rank')?.textContent??null,
   score:row.querySelector('summary .company-row-score strong')?.textContent??null,
   label:row.querySelector('summary .company-row-score small')?.textContent??null,
   history:row.querySelector('.company-review-assessment')?.textContent
  }));
 });
 const results=await snapshot.jsonValue();
 assert.deepEqual(results,[...savedScores.map((score,index)=>({
  rank:String(index+1),score:score+'/100',label:'Previous score',history:'Previous score · '+score+'/100'
 })),...Array.from({length:2},()=>({rank:null,score:null,label:null,history:'Awaiting score'}))]);
}

async function savedCompanyBrowser(t){
 const {journeyFixture,loadPlaywright,sessionToken}=await import('../../backend/test/step5-journey-fixture.mjs');
 const D=require('../discovery-engine.js');
 const f=await journeyFixture(),{chromium}=await loadPlaywright();
 const browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 const researchRequests=[],errors=[];let context,page;
 t.after(async()=>{await context?.close();await browser.close();await f.close();});
 async function closePage(){await context?.close();context=null;}
 async function open({openCompanies=true}={}){
  await closePage();
  context=await browser.newContext({viewport:{width:1440,height:1000}});
  await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);
  await context.route('**/*',route=>{
   const request=route.request(),url=new URL(request.url());
   if(request.method()==='POST'&&/firecrawl|\/ai\/|\/buyers\/research|\/company-lists|\/apollo\/|\/hunter\//i.test(url.pathname)){
    researchRequests.push(url.pathname);return route.abort();
   }
   return url.origin===f.origin?route.continue():route.abort();
  });
  page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(f.origin+'/customer/',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.LeadIntelServerBridge?.ready&&LeadIntelServerBridge.session?.authenticated&&
   window.LeadIntelJourney?.getModel&&window.LeadIntelDiscoveryUI?.open&&typeof discovery!=='undefined'&&
   discovery?.selectedProspects?.length===1&&discovery?.potentialMatches?.length===8);
  await page.waitForLoadState('networkidle');
  if(openCompanies)await companies();
  return page;
 }
 async function saveWorkspace(){
  const saved=await page.evaluate(()=>LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true}));
  assert.equal(saved.saved,true,JSON.stringify(saved));
 }
 async function companies(){
  await page.locator('.steps [data-workflow-stage="4"] strong').click({noWaitAfter:true});await openCompanySearchHistory(page);
  try{await page.locator('#step-5.active .company-result-row').first().waitFor({state:'visible'});}
  catch(e){
   t.diagnostic(JSON.stringify(await page.evaluate(()=>({
    active:document.querySelector('.step-view.active')?.id,stage:loadMeta().activeJourneyStage,
    websites:mainState().websiteActivation?.status,context:LeadIntelStrategyIntegrity.status(mainState()),
    ui:document.getElementById('company-candidates')?.innerText.slice(0,400),
    filter:document.querySelector('#step-5 .discovery-panel')?.hidden,toast:document.getElementById('toast')?.textContent
   }))));t.diagnostic(JSON.stringify(errors));
   throw e;
  }
 }
 const at='2026-11-18T09:30:00Z';
 const seed=await f.getState(),payload=seed.payload,market=payload.main.market;
 payload.main.websiteActivation={status:'active',url:payload.main.website,activatedAt:at};
 payload.main.scrapedSources=[{type:'website',url:payload.main.website,title:'Fixture Industrial',text:'Fixture Industrial supplies industrial automation and custom machinery.',status:'ready'}];
 market.strategyApproved=false;market.strategyApproval=null;market.researchContextStale=true;
 market.researchContextFingerprint='stale:website-reactivated';market.researchStatus='complete';
 market.researchMode='quick';market.lastResearchAt=at;
 market.researchResults=Array.from({length:20},(_,i)=>({
  url:'https://industry.example/report-'+i,title:'Swedish industrial production '+(i+1),
  text:'Earlier research about Swedish manufacturing operation '+(i+1)+'.',market:'Sweden',extractedAt:at
 }));
 market.researchHistory=[{id:'saved-quick',mode:'quick',status:'complete',sourceCount:20,queryCount:4,completedAt:at}];
 const potentialMatches=Array.from({length:8},(_,i)=>{
  const domain=i?'maker'+i+'.example':f.candidate.domain,company=i?'Manufacturer '+i:f.candidate.company;
  return {domain,company,website:'https://'+domain+'/',market:'Sweden',researchedAt:at,needsRecheck:true,
   qualification:i<savedScores.length?{qualificationKind:'company',score:savedScores[i],researchedAt:at}:undefined,
   qualificationGaps:['Verify operating evidence'],evidence:[{url:'https://'+domain+'/operations',text:company+' manufactures equipment in Sweden.',sourceRead:true,verifiedAt:at}]};
 });
 const entries=Array.from({length:60},(_,i)=>({id:'op-'+i,key:'source-'+i,phase:'market',operation:'search',outcome:'succeeded'}));
 entries.push({id:'op-page',key:'official-page',phase:'operations',operation:'page',outcome:'succeeded'},
  {id:'op-reuse',key:'source-0',phase:'market',operation:'search',outcome:'reused'});
 Object.assign(payload.discovery,{qualityVersion:D.DISCOVERY_QUALITY_VERSION,status:'complete',needsRefresh:true,lastRunAt:at,potentialMatches,
  funnel:{companiesIdentified:26,companySitesChecked:11,qualifiedCompanies:0},
  researchAudit:D.normalizeDiscoveryState({researchAudit:{version:1,requestId:'previous-search',entries}}).researchAudit});
 Object.assign(payload.meta.discovery,{activeJourneyStage:4,visibleStep:5,targetCount:5});
 const before=retainedCompanyWork(payload);assert.equal(before.selected.length,1);assert.equal(before.receipts.entries.length,62);
 assert.equal((await f.replace(payload,seed.version)).conflict,false);
 return {f,before,open,companies,saveWorkspace,closePage,
  assertNoResearch(){
   assert.deepEqual(researchRequests,[]);assert.deepEqual(f.providerCalls,[]);assert.deepEqual(errors,[]);
   assert.equal(f.DB.raw.prepare('SELECT COUNT(*) n FROM buyer_research_jobs').get().n,0);
  }};
}

test('Companies recovery routes eight saved companies to Strategy without spending or changing selection',{timeout:120000},async t=>{
 if(!process.execArgv.some(a=>a.includes('register-wasm-loader'))){t.skip('Required native Companies CI runs this SQL/browser journey.');return;}
 const h=await savedCompanyBrowser(t),{f,before,saveWorkspace}=h,integrity=require('../strategy-integrity.js');
 let page;
 async function checkRows(){
  await assertSavedCompanyScores(page);
  assert.match(await page.locator('#company-search-progress h3').textContent(),/Saved results need review/);
  assert.equal(await page.locator('.company-search-progress-stats dt').nth(1).textContent(),'Websites recorded this run');
  assert.deepEqual(await page.locator('.company-search-progress-stats dd').allTextContents(),['26','11','0','0']);
  assert.equal(await page.locator('#review-next-companies').isDisabled(),true);
  assert.match(await page.locator('#company-research-usage summary').textContent(),/61 requests · 60 searches · 1 page reads? · 1 reused/);
 }
 const entryPoints=['#company-search-recovery','.steps [data-workflow-stage="4"] [data-sidebar-next-action]','#journey-stage-guide [data-stage-next-action]','#company-review-batch [data-company-review-strategy]'];
 async function checkRecovery(contextIsStale,selectors){
  const state=await page.evaluate(()=>({unapproved:!mainState().market.strategyApproved,stale:LeadIntelStrategyIntegrity.researchContext(mainState()).stale}));
  assert.deepEqual(state,{unapproved:true,stale:contextIsStale});
  for(const selector of selectors){
   const action=page.locator(selector);assert.match(await action.innerText(),/strategy/i);
   await action.click({noWaitAfter:true});
   await page.locator('#step-4.active #activate-market-strategy').waitFor({state:'visible'});
   assert.equal(await page.evaluate(()=>mainState().market.strategyApproved),false);
   await h.companies();
  }
 }
 page=await h.open();await checkRows();
 await page.evaluate(()=>{LeadIntelServerBridge.conflict=true;dispatchEvent(new CustomEvent('leadintel:server-conflict'));});
 const primary=page.locator('#company-search-recovery');
 assert.equal(await primary.textContent(),'Review workspace sync');assert.equal(await page.locator('#run-company-discovery').isVisible(),false);
 await primary.click();await page.locator('#workspace-attention-drawer [data-sync-review]').waitFor({state:'visible'});
 assert.equal(await page.evaluate(()=>document.activeElement.id),'workspace-sync-title');
 assert.equal(await page.evaluate(()=>LeadIntelServerBridge.conflict),true);
 await page.keyboard.press('Escape');
 await page.evaluate(()=>{LeadIntelServerBridge.conflict=false;dispatchEvent(new CustomEvent('leadintel:server-synced'));});
 await checkRecovery(true,entryPoints.slice(0,1));await saveWorkspace();
 assert.deepEqual(retainedCompanyWork((await f.getState()).payload),before);
 page=await h.open();await checkRows();await checkRecovery(true,entryPoints.slice(1));await saveWorkspace();await h.closePage();
 // Change only the research fingerprint in the fixture to exercise the next
 // prerequisite without purchasing a real run or approving Strategy.
 const fresh=await f.getState(),main=fresh.payload.main;
 Object.assign(main.market,{researchContextFingerprint:integrity.researchFingerprint(main),researchContextStale:false});
 assert.equal((await f.replace(fresh.payload,fresh.version)).conflict,false);
 page=await h.open();await checkRows();await checkRecovery(false,entryPoints);await saveWorkspace();
 const final=(await f.getState()).payload;
 assert.deepEqual(retainedCompanyWork(final),before);assert.equal(final.main.market.strategyApproved,false);
 h.assertNoResearch();
});

test('explicit Strategy approval after Profile review preserves twenty older Quick Overview sources and opens Companies without starting research',{timeout:120000},async t=>{
 if(!process.execArgv.some(a=>a.includes('register-wasm-loader'))){t.skip('Required native Companies CI runs this SQL/browser journey.');return;}
 const h=await savedCompanyBrowser(t),{f,before}=h,integrity=require('../strategy-integrity.js');
 const historical=main=>main.market.researchResults.map(r=>[r.url,r.title,r.text,r.extractedAt]);
 let page=await h.open({openCompanies:false});
 const oldSources=historical((await f.getState()).payload.main);
 assert.equal(oldSources.length,20);
 async function openOlderResearch(){
  await page.locator('.steps [data-workflow-stage="3"] strong').click({noWaitAfter:true});
  await page.locator('#step-4.active [data-open-profile-market]').click({noWaitAfter:true});
  const workbench=page.locator('#market-intelligence-panel #market-research-workbench');
  await workbench.waitFor({state:'visible'});
  assert.match(await workbench.locator('#profile-market-result-status').textContent(),/20/);
  return workbench;
 }
 const workbench=await openOlderResearch();
 await workbench.getByRole('button',{name:'Proceed to profile review'}).click({noWaitAfter:true});
 await page.locator('#step-3.active #profile-company-name').waitFor({state:'visible'});
 await page.locator('#continue-market-strategy').click({noWaitAfter:true});
 await page.locator('#step-4.active #activate-market-strategy').click({noWaitAfter:true});
 const handoff=page.locator('#strategy-handoff-dialog');
 await page.locator('#strategy-handoff-dialog[open], #reference-customer-modal:not([hidden]) #market-research-workbench').first().waitFor({state:'visible'});
 assert.equal(await handoff.isVisible(),true,'Review & Continue returned to the Market Research workbench after Profile review');
 assert.equal(await page.evaluate(()=>mainState().market.strategyApproved),false);
 assert.equal(await handoff.getByRole('button',{name:/update market research/i}).isVisible(),true);
 assert.match(await handoff.innerText(),/exclud|not used|without (?:the )?(?:earlier|older|saved) research/i);
 h.assertNoResearch();
 const approve=handoff.getByRole('button',{name:/approve strategy and open companies/i});
 assert.equal(await approve.isEnabled(),true);
 await approve.click({noWaitAfter:true});
 async function waitForCompanies(){
  await openCompanySearchHistory(page);
  try{await page.locator('#step-5.active #company-candidates .company-result-row').first().waitFor({state:'visible'});}
  catch(e){
   t.diagnostic(JSON.stringify(await page.evaluate(()=>({
    step:document.querySelector('.step-view.active')?.id,
    handoff:document.getElementById('strategy-handoff-dialog')?.open,
    feedback:document.getElementById('strategy-activation-feedback')?.textContent,
    status:LeadIntelStrategyIntegrity.status(mainState()),
    toast:document.getElementById('toast')?.textContent,
    rows:document.getElementById('company-candidates')?.innerText.slice(0,400),
    discovery:discovery?.status,scope:mainState().market?.strategyApproval?.researchBasis
   }))));
   throw e;
  }
 }
 await waitForCompanies();
 await assertSavedCompanyScores(page);
 await h.saveWorkspace();
 async function checkSaved(){
  const payload=(await f.getState()).payload;
  assert.deepEqual(historical(payload.main),oldSources);
  assert.deepEqual(retainedCompanyWork(payload),before);
  assert.equal(payload.main.market.strategyApproved,true);
  assert.equal(payload.main.market.strategyApproval.researchBasis,'profile');
  assert.equal(payload.main.market.researchContextStale,true);
  const status=integrity.status(payload.main);
  assert.equal(status.current,true,JSON.stringify(status));
  assert.equal((await page.evaluate(()=>LeadIntelStrategyIntegrity.status(mainState()))).current,true);
 }
 await checkSaved();
 page=await h.open({openCompanies:false});
 await waitForCompanies();
 await assertSavedCompanyScores(page);
 await checkSaved();await openOlderResearch();h.assertNoResearch();
});

test('authenticated Companies preserves mixed scores, honest shortfall and the pending queue across SQL save and browser reopen',{timeout:90000},async t=>{
 if(!process.execArgv.some(a=>a.includes('register-wasm-loader'))){t.skip('The required Profile/Strategy browser job runs this SQL journey with the WASM loader.');return;}
 const {journeyFixture,loadPlaywright,sessionToken}=await import('../../backend/test/step5-journey-fixture.mjs');
 const {ready,settleInitialSave}=await import('../../scripts/verify-step5-journey.mjs');
 const {chromium}=await loadPlaywright(),f=await journeyFixture(),browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});let context;
 const dir='/tmp/leadintel-company-search-outcome';await fs.mkdir(dir,{recursive:true});
 async function open(){context=await browser.newContext({viewport:{width:1440,height:1100}});await context.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort());await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);const p=await context.newPage();await p.goto(f.origin+'/customer/');await ready(p);await p.waitForFunction(()=>typeof discovery!=='undefined'&&discovery&&window.LeadIntelDiscoveryUI?.getCompanyOutcome);return p;}
 try{
  const initial=await f.getState();initial.payload.meta.discovery.activeJourneyStage=4;
  const input=initial.payload.main;input.answers.exclusions='companies with less than 30 people';input.profile.exclusions='ISO 9001 certification required';
  assert.equal(input.profile.canonical.fields.exclusions.value,'none','the controlled edit starts with superseded canonical exclusions');
  const r=companyFixtureProfileRuntime(),normalize=saved=>{const restored=r.LeadIntelProfile.normalizeSavedState(JSON.parse(JSON.stringify(saved)));restored.market=r.LeadIntelMarket.recoverInterruptedResearch(saved.market);return restored;};
  const main=normalize(input);assert.equal(main.approved,false,'changing authoritative exclusions requires fresh Profile confirmation');
  assert.equal(main.profile.exclusions,'companies with less than 30 people','confirmed targeting replaces superseded generated exclusions');
  main.profile.companyClassification=r.LeadIntelCompanyBrain.classifyCompany(main);main.profile.customerPainPointsStatus='User confirmed';main.profile.customerPainPointsLanguage='en';
  r.LeadIntelCanonicalIntelligence.confirmProfileContext(main);main.approved=true;
  main.targetingConfirmation=require('../targeting-policy.js').confirm(main);main.market.strategyApproval=r.LeadIntelStrategyIntegrity.approval(main);
  assert.equal(r.LeadIntelStrategyIntegrity.status(main).current,true);
  let reloaded=main;for(let cycle=0;cycle<2;cycle++){reloaded=normalize(reloaded);assert.equal(reloaded.approved,true,'reviewed Profile remains approved on reload '+cycle);assert.equal(r.LeadIntelStrategyIntegrity.status(reloaded).current,true,'Strategy remains current on reload '+cycle);assert.equal(reloaded.profile.exclusions,'companies with less than 30 people');}
  initial.payload.main=main;await f.replace(initial.payload,initial.version);
  let page=await open();await settleInitialSave(page);
  await page.evaluate(()=>{
   const profile=companyQualificationProfile(mainState()),now=new Date().toISOString();
   discovery.candidates=[81,69].map((fit,i)=>{
    const company=i?'Beacon Machinery':'Atlas Machinery',domain=i?'beacon-machinery.example':'atlas-machinery.example';
    const text=`${company} manufactures industrial equipment in Sweden. Our production facilities use industrial automation to coordinate manufacturing operations and improve production flow. Engineering teams plan and operate the machinery used for our industrial customers. We employ 120 people.`;
    const evidence=[{url:`https://${domain}/operations`,title:company+' operations',text,sourceRead:true,verifiedAt:now},{url:`https://industry-journal.example/company-${i}`,title:company+' factory',text:`${company} manufactures industrial equipment in Sweden for business customers.`,sourceRead:true,verifiedAt:now}];
    const c=LeadIntelDiscovery.parseBuyerFit(JSON.stringify({companies:[{domain,fit,relationship:'buyer',offerId:'offer-0',reason:'Production equipment creates a specific inferred application for the approved industrial automation offer.',buyerRole:'industrial manufacturer',evidence:[{sourceId:'source-0',quote:text}]}]}),[{company,domain,website:`https://${domain}/`,market:'Sweden',evidence}],profile)[0];
    if(profile.exclusions!=='companies with less than 30 people')throw new Error('Superseded generated exclusions leaked into current targeting');
    const q=LeadIntelDiscovery.assessCompanyQualification(c,profile,mainState().market,{researchedAt:now});
    return {...c,strategyFingerprint:fingerprint(),searchContextKey:LeadIntelDiscovery.searchContextKey(profile),researchedAt:now,qualification:q,qualified:q.eligible,marketVerified:q.eligible,buyerVerified:q.eligible,score:{total:q.score,fit:q.buyerFitPoints,signal:q.signalPoints},needsRecheck:false,people:[]};
   });
   discovery.potentialMatches=Array.from({length:22},(_,i)=>({company:`Pending Manufacturer ${i}`,domain:`pending-${i}.example`,website:`https://pending-${i}.example/`,market:'Sweden',evidence:[{url:`https://pending-${i}.example/`,title:`Pending Manufacturer ${i}`,text:`Pending Manufacturer ${i} is mentioned as a manufacturer in Sweden; its operating scope still needs verification.`,evidenceKind:'search_excerpt'}],qualificationGaps:['Verify readable operating evidence'],searchContextKey:LeadIntelDiscovery.searchContextKey(profile)}));
   discovery.status='complete';discovery.lastRunAt=now;discovery.needsRefresh=false;discovery.funnel={...discovery.funnel,companiesIdentified:25,companySitesChecked:9,qualifiedCompanies:2};
   saveMeta({...loadMeta(),activeJourneyStage:4,targetCount:5,autonomousDiscovery:{active:false,pass:3,maxPasses:3,exhausted:true,callsUsed:90,callLimit:200},lastCompanyRun:{startedAt:now,completedAt:now,status:'complete'}});saveDiscovery();
  });
  await settleInitialSave(page);await page.locator('.steps [data-workflow-stage="4"] strong').click();await openCompanySearchHistory(page);
  async function check(){await page.locator('#company-search-progress').waitFor({state:'visible'});await page.waitForFunction(()=>document.getElementById('company-candidates')?.textContent.includes('2 checked companies'));const text=await page.locator('.discovery-panel').textContent();assert.match(text,/1 strong fit \(80\+\)/);assert.match(text,/Manual review · below 80/);assert.match(text,/pass limit/);assert.doesNotMatch(text,/2 qualified companies|exhausted the current research budget/);assert.doesNotMatch(await page.locator('#step-5 .discovery-panel').textContent(),/Qualified companies/);assert.match(await page.locator('#company-review-batch').textContent(),/22 companies awaiting review/);assert.match(await page.locator('#company-search-progress').textContent(),/Search paused · 1 of 5 strong fits/);assert.equal(await page.locator('#company-search-progress [aria-valuenow="100"]').count(),0);}
  await check();await page.locator('.company-search-advanced summary').click();await page.locator('#discovery-web-cap').fill('20');await page.locator('#discovery-web-cap').dispatchEvent('change');assert.match(await page.locator('#discovery-cost-estimate').textContent(),/up to 20 Firecrawl calls/);assert.match(await page.locator('#company-research-usage').textContent(),/Detailed usage was not recorded/);await page.locator('.company-search-advanced summary').click();await page.evaluate(()=>{discovery.researchAudit={version:1,requestId:'test-request',startedAt:new Date().toISOString(),completedAt:new Date().toISOString(),goal:'strong_fit',entries:[{id:'op-1',operation:'search',phase:'market-presence',key:'test-key',outcome:'succeeded',resultCount:2,status:200},{id:'op-2',operation:'search',phase:'market-presence',key:'test-key',outcome:'reused',resultCount:2,status:200}]};saveDiscovery();renderAll();});assert.match(await page.locator('#company-research-usage').textContent(),/1 requests · 1 searches · 0 page reads · 1 reused/);await page.screenshot({path:dir+'/desktop.png',fullPage:true});await page.locator('#company-search-progress').screenshot({path:dir+'/desktop-outcome.png'});await page.locator('#company-candidates').screenshot({path:dir+'/desktop-candidates.png'});
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:dir+'/mobile.png',fullPage:true});await page.locator('#company-search-progress').screenshot({path:dir+'/mobile-outcome.png'});
  await settleInitialSave(page);await context.close();page=await open();await page.locator('.steps [data-workflow-stage="4"] strong').click();await openCompanySearchHistory(page);await check();assert.equal(await page.locator('#discovery-web-cap').inputValue(),'20');
  const saved=(await f.getState()).payload;assert.equal(saved.discovery.researchAudit.entries.length,2);assert.match(await page.locator('#company-research-usage').textContent(),/1 reused/);assert.equal(saved.discovery.candidates.length,2);assert.equal(saved.discovery.potentialMatches.length,22);assert.equal(saved.discovery.selectedProspects.length,1);assert.equal(f.providerCalls.length,0,'opening results cannot start paid or public contact research');
  await fs.writeFile(dir+'/evidence.json',JSON.stringify({realAuth:true,realSql:true,checked:2,strongFit:1,pending:22,shortfallVisible:true,passLimitNotBudget:true,reopen:true,mobile:true,selectedCompanyPreserved:true,newResearchCalls:0,outreachSent:0},null,2));
 }catch(error){const p=context?.pages().at(-1);if(p){await p.screenshot({path:dir+'/failure.png',fullPage:true});const diagnostic=await p.evaluate(()=>({cards:document.getElementById('company-candidates')?.textContent,active:document.querySelector('.step-view.active')?.id,status:discovery?.status,context:companyQualificationProfile(mainState()),candidates:(discovery?.candidates||[]).map(c=>({company:c.company,needsRecheck:c.needsRecheck,current:companyStrategyCurrent(c),assessment:qualificationAssessment(c),fitIssue:c.buyerFitIssue,fitContext:c.buyerFit?.context})),outcome:companySearchOutcome()}));await fs.writeFile(dir+'/failure.json',JSON.stringify(diagnostic,null,2));console.error(JSON.stringify({active:diagnostic.active,status:diagnostic.status,candidates:diagnostic.candidates.map(c=>({company:c.company,needsRecheck:c.needsRecheck,current:c.current,gaps:c.assessment.gaps,score:c.assessment.score}))}));}throw error;
 }finally{await context?.close();await browser.close();await f.close();}
});

test('the real review button qualifies retained operating pages without web requests and keeps them after SQL reopen',{timeout:90000},async t=>{
 if(!process.execArgv.some(a=>a.includes('register-wasm-loader'))){t.skip('The mandatory Profile/Strategy browser job executes this SQL journey.');return;}
 const {journeyFixture,loadPlaywright,sessionToken}=await import('../../backend/test/step5-journey-fixture.mjs'),{ready,settleInitialSave}=await import('../../scripts/verify-step5-journey.mjs');
 const {chromium}=await loadPlaywright(),f=await journeyFixture(),browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});let context;const web=[],ai=[],dir='/tmp/leadintel-company-review-button/evidence-first';await fs.mkdir(dir,{recursive:true});
 async function open(){
  context=await browser.newContext({viewport:{width:1440,height:1100}});await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);
  await context.route('**/*',async route=>{
   const request=route.request(),url=new URL(request.url());
   if(/firecrawl(?:\/|-)search|firecrawl(?:\/|-)scrape/.test(url.pathname)){web.push(request.url());return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({success:true,data:[]})});}
   if(url.pathname==='/api/ai/generate'){
    const body=request.postDataJSON();ai.push(body);const companies=JSON.parse(body.prompt.split('. Companies: ')[1]);
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({text:JSON.stringify({companies:companies.map(c=>({domain:c.domain,fit:85,relationship:c.domain==='retainedmanufacturer7.example'?'Competitor':'buyer',offerId:'offer-0',reason:'Production facilities are a purchasing application for industrial automation.',buyerRole:'industrial manufacturer',evidence:[{sourceId:c.evidence[0].sourceId,quoteId:c.evidence[0].quoteOptions.find(q=>q.quote.includes('Sweden')).quoteId}]}))})})});
   }
   return url.origin===f.origin?route.continue():route.abort();
  });
  const page=await context.newPage();await page.goto(f.origin+'/customer/');await ready(page);await page.waitForFunction(()=>typeof discovery!=='undefined'&&discovery&&window.LeadIntelDiscoveryUI?.getCompanyOutcome);await page.locator('.steps [data-workflow-stage="4"] strong').click();await openCompanySearchHistory(page);return page;
 }
 try{
  const initial=await f.getState(),now=new Date().toISOString();
  const r=companyFixtureProfileRuntime(),main=r.LeadIntelProfile.normalizeSavedState(JSON.parse(JSON.stringify(initial.payload.main)));main.market=r.LeadIntelMarket.recoverInterruptedResearch(initial.payload.main.market);main.profile.companyClassification=r.LeadIntelCompanyBrain.classifyCompany(main);main.profile.customerPainPointsStatus='User confirmed';main.profile.customerPainPointsLanguage='en';r.LeadIntelCanonicalIntelligence.confirmProfileContext(main);main.approved=true;main.targetingConfirmation=require('../targeting-policy.js').confirm(main);main.market.strategyApproval=r.LeadIntelStrategyIntegrity.approval(main);
  initial.payload.main=main;initial.payload.meta.discovery={...initial.payload.meta.discovery,activeJourneyStage:4,targetCount:5,webCallCap:1};
  const pending=Array.from({length:5},(_,i)=>({company:`Retained Manufacturer ${i}`,domain:`retainedmanufacturer${i}.example`,website:`https://retainedmanufacturer${i}.example/`,market:'Sweden',evidence:[],qualificationGaps:['Verify readable operating evidence']}));
  // Saved review rows require an identity-bearing source. The full operating
  // page lives in rawResults; this unverified mention cannot itself qualify.
  for(const c of pending)c.evidence=[{url:c.website,title:c.company,text:c.company+' is mentioned as a manufacturer in Sweden; operating evidence needs review.',evidenceKind:'search_excerpt',sourceRead:false}];
  initial.payload.discovery={...initial.payload.discovery,status:'partial',potentialMatches:pending,rawResults:pending.map(c=>({domain:c.domain,market:'Sweden',url:c.website+'operations',title:c.company+' production operations',sourceRead:true,verifiedAt:now,text:c.company+' operates industrial manufacturing facilities in Sweden. Our engineering teams use industrial automation systems to coordinate machinery and production operations across our manufacturing business facilities.'}))};
  const engine=require('../discovery-engine.js');assert.equal(engine.normalizeDiscoveryState(initial.payload.discovery).potentialMatches.length,5,'the controlled seed must satisfy the real saved-record shape');assert.ok(pending.every(c=>engine.domainMatchesCompany(c.domain,c.company)),'fixture company names and official domains must satisfy the real identity gate');
  await f.replace(initial.payload,initial.version);let page=await open();await settleInitialSave(page);
  assert.equal(await page.locator('#discovery-target-label').textContent(),'Saved companies to review');
  assert.match(await page.locator('#run-company-discovery').innerText(),/Review next 5 saved companies/);
  await page.locator('#run-company-discovery').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('leadintel_customer_v2_discovery_meta')||'{}').companyReviewQueue?.lastBatch?.finishedAt);await settleInitialSave(page);
  const saved=(await f.getState()).payload;assert.equal(saved.discovery.candidates.length,5);assert.equal(saved.discovery.potentialMatches.length,0);assert.equal(web.length,0);assert.equal(ai.length,5);assert.equal(saved.discovery.selectedProspects.length,1);assert.ok(saved.discovery.candidates.every(c=>c.evidence.some(e=>e.verifiedAt===now)));
  await page.evaluate(()=>{const text='Retained Manufacturer 5 operates industrial manufacturing facilities in Sweden. Our engineering teams use industrial automation systems to coordinate machinery and production operations across our manufacturing business facilities.',now=new Date().toISOString(),c={company:'Retained Manufacturer 5',domain:'retainedmanufacturer5.example',website:'https://retainedmanufacturer5.example/',market:'Sweden',evidence:[{url:'https://retainedmanufacturer5.example/',sourceRead:true,verifiedAt:now,text}]};discovery.potentialMatches=[c];discovery.rawResults.push({...c.evidence[0],text:text+' We are proud to employ over 350 dedicated professionals.'});saveDiscovery();renderDiscoverySafely();});
  if(await page.locator('.company-other-results').count()&&!await page.locator('.company-other-results').evaluate(node=>node.open))await page.locator('.company-other-results > summary').click();
  await page.locator('.company-result-row').filter({hasText:'Retained Manufacturer 5'}).locator(':scope > summary').click();await page.locator('.research-check-row').filter({hasText:'Retained Manufacturer 5'}).getByRole('button',{name:'Review saved evidence',exact:true}).click();await page.waitForFunction(()=>discovery.status!=='running'&&discovery.candidates.length===6);await settleInitialSave(page);const extended=(await f.getState()).payload.discovery.candidates.find(c=>c.domain==='retainedmanufacturer5.example');assert.match(extended.evidence[0].text,/350 dedicated professionals/);assert.equal(web.length,0);assert.equal(ai.length,6);
  await page.evaluate(()=>{const c={company:'Retained Manufacturer 6',domain:'retainedmanufacturer6.example',website:'https://retainedmanufacturer6.example/',market:'Sweden',evidence:[{url:'https://retainedmanufacturer6.example/',text:'Retained Manufacturer 6 is mentioned in Sweden.',sourceRead:false}]};discovery.potentialMatches=[c];saveMeta({...loadMeta(),autonomousDiscovery:{callsUsed:4,callLimit:4}});saveDiscovery();renderDiscoverySafely();});
  if(await page.locator('.company-other-results').count()&&!await page.locator('.company-other-results').evaluate(node=>node.open))await page.locator('.company-other-results > summary').click();await page.locator('.company-result-row').filter({hasText:'Retained Manufacturer 6'}).locator(':scope > summary').click();await page.locator('.research-check-row').filter({hasText:'Retained Manufacturer 6'}).getByRole('button',{name:'Review saved evidence',exact:true}).click();await page.waitForFunction(()=>discovery.status!=='running'&&loadMeta().lastCompanyRun?.savedEvidenceOnly);await settleInitialSave(page);await page.waitForFunction(()=>document.getElementById('discovery-status')?.textContent.includes('6 checked'));assert.equal(web.length,0);const latest=(await f.getState()).payload.meta.discovery.lastCompanyRun;assert.equal(latest.callsUsed,0);assert.equal(latest.callLimit,0);assert.equal(ai.length,6,'unread source gaps must not buy another AI assessment');
  await context.close();page=await open();await page.waitForFunction(()=>document.getElementById('company-candidates')?.textContent.includes('6 checked companies'));assert.equal((await f.getState()).payload.discovery.candidates.length,6);assert.match(await page.locator('#discovery-status').textContent(),/6 checked/);assert.equal(web.length,0);assert.equal(ai.length,6,'reopening cannot repeat paid AI assessment');
  await page.evaluate(()=>{
   const company='Retained Manufacturer 7',domain='retainedmanufacturer7.example',website='https://'+domain+'/',verifiedAt=new Date().toISOString();
   const text=company+' operates industrial manufacturing facilities in Sweden. Our engineering teams use industrial automation systems to coordinate machinery and production operations across our manufacturing business facilities.';
   const evidence=[{url:website,sourceRead:true,verifiedAt,text}];
   discovery.potentialMatches=[{company,domain,website,market:'Sweden',evidence}];discovery.rawResults.push(...evidence);saveDiscovery();renderDiscoverySafely();
  });
  if(await page.locator('.company-other-results').count()&&!await page.locator('.company-other-results').evaluate(node=>node.open))await page.locator('.company-other-results > summary').click();
  const previousStartedAt=await page.evaluate(()=>loadMeta().lastCompanyRun?.startedAt);
  await page.locator('.company-result-row').filter({hasText:'Retained Manufacturer 7'}).locator(':scope > summary').click();
  await page.locator('.research-check-row').filter({hasText:'Retained Manufacturer 7'}).getByRole('button',{name:'Review saved evidence',exact:true}).click();
  await page.waitForFunction(startedAt=>discovery.status!=='running'&&loadMeta().lastCompanyRun?.savedEvidenceOnly&&loadMeta().lastCompanyRun?.startedAt!==startedAt,previousStartedAt);
  await settleInitialSave(page);
  assert.equal(ai.length,7,'one controlled assessment for the competitor');
  assert.equal(web.length,0,'company assessment must reuse the saved source');
  async function checkCompetitor(){
   const state=(await f.getState()).payload.discovery;
   assert.equal(state.candidates.length,6,'the 85-point competitor must not be added to the qualified Companies view');
   assert.ok(!state.candidates.some(c=>c.domain==='retainedmanufacturer7.example'));
   assert.ok(state.potentialMatches.some(c=>c.domain==='retainedmanufacturer7.example'&&c.evidence.some(e=>e.sourceRead)),'the unqualified company and its source must be retained');
  }
  await checkCompetitor();await context.close();page=await open();await checkCompetitor();assert.equal(ai.length,7);assert.equal(web.length,0);
 }catch(error){const page=context?.pages().at(-1);if(page){await page.screenshot({path:dir+'/failure.png',fullPage:true});const diagnostic=await page.evaluate(()=>({active:document.querySelector('.step-view.active')?.id,status:typeof discovery!=='undefined'?discovery?.status:null,pending:typeof discovery!=='undefined'?discovery?.potentialMatches?.length:null,checked:typeof discovery!=='undefined'?discovery?.candidates?.length:null,body:document.body.innerText.slice(-10000),panel:document.getElementById('company-review-batch')?.textContent}));await fs.writeFile(dir+'/failure.json',JSON.stringify(diagnostic,null,2));console.error(JSON.stringify(diagnostic));}throw error;
 }finally{await context?.close();await browser.close();await f.close();}
});

for(const cap of [20,1])test('the real review button survives a pointer-time refresh and persists its bounded batch · cap '+cap,{timeout:90000},async t=>{
 if(!process.execArgv.some(a=>a.includes('register-wasm-loader'))){t.skip('The mandatory Profile/Strategy browser job executes this SQL journey.');return;}
 const {journeyFixture,loadPlaywright,sessionToken}=await import('../../backend/test/step5-journey-fixture.mjs');
 const {ready,settleInitialSave}=await import('../../scripts/verify-step5-journey.mjs');
 const {chromium}=await loadPlaywright(),f=await journeyFixture(),requests=[];
 const browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});let context;
 let expectedMaterial=null;
 const dir='/tmp/leadintel-company-review-button'+(cap===20?'':'/cap-1');await fs.mkdir(dir,{recursive:true});
 async function open(){
  context=await browser.newContext({viewport:{width:1440,height:1100}});
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(/firecrawl(?:\/|-)search|firecrawl(?:\/|-)scrape/.test(url.pathname)){
    requests.push(route.request().postDataJSON());return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({success:true,data:[]})});
   }
   if(url.pathname==='/api/ai/generate')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({text:'{"companies":[]}'})});
   if(url.pathname==='/api/ai/web-search')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({results:[]})});
   return url.origin===f.origin?route.continue():route.abort();
  });
  await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);
  const p=await context.newPage();await p.goto(f.origin+'/customer/');await ready(p);
  await p.waitForFunction(()=>typeof discovery!=='undefined'&&discovery&&window.LeadIntelDiscoveryUI?.getCompanyOutcome);
  await p.locator('.steps [data-workflow-stage="4"] strong').click();await openCompanySearchHistory(p);return p;
 }
 try{
  const initial=await f.getState(),storedMarket=initial.payload.main.market;
  // Match the app's canonical saved shape before approving this controlled fixture.
  const main=require('../step2-brief-schema.js').migrateState(require('../profile-engine.js').normalizeSavedState(initial.payload.main));
  main.profile.companyClassification=require('../company-brain.js').classifyCompany({...main,profile:main.profile});
  main.profile.customerPainPointsStatus='User confirmed';main.profile.customerPainPointsLanguage='en';
  main.market=require('../market-engine.js').recoverInterruptedResearch(storedMarket||{});
  initial.payload.main=main;
  main.targetingConfirmation=require('../targeting-policy.js').confirm(main);
  main.market.strategyApproval=require('../strategy-integrity.js').approval(main);
  initial.payload.meta.discovery={...initial.payload.meta.discovery,activeJourneyStage:4,targetCount:5,webCallCap:cap};
  initial.payload.discovery={...initial.payload.discovery,status:'complete',lastRunAt:'2026-11-10T10:00:00Z',potentialMatches:Array.from({length:31},(_,i)=>({company:`Pending Manufacturer ${i}`,domain:`pending-${i}.example`,website:`https://pending-${i}.example/`,market:'Sweden',evidence:[{url:`https://pending-${i}.example/`,title:`Pending Manufacturer ${i}`,text:`Pending Manufacturer ${i} is mentioned as a manufacturer in Sweden; its operating scope needs verification.`,evidenceKind:'search_excerpt'}],qualificationGaps:['Verify readable operating evidence']}))};
  await f.replace(initial.payload,initial.version);expectedMaterial=require('../strategy-integrity.js').material((await f.getState()).payload.main);let page=await open();await settleInitialSave(page);
  const button=page.locator('#review-next-companies');await button.waitFor({state:'visible'});await page.waitForFunction(()=>!document.getElementById('review-next-companies')?.disabled);await button.scrollIntoViewIfNeeded();
  assert.equal(requests.length,0,'rendering the saved queue never starts research');
  await button.evaluate(el=>{el.dataset.pressedIdentity='kept';});const box=await button.boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
  await page.evaluate(()=>renderCompanyReviewBatch());
  assert.equal(await button.getAttribute('data-pressed-identity'),'kept','the same DOM control must survive between pointer down and up');
  await page.mouse.up();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('leadintel_customer_v2_discovery_meta')||'{}').companyReviewQueue?.lastBatch?.finishedAt);
  assert.ok(requests.length>0&&requests.length<=cap);assert.match(requests.find(body=>body.query)?.query||'',/Pending Manufacturer|pending-/);
  await settleInitialSave(page);const saved=(await f.getState()).payload,batch=saved.meta.discovery.companyReviewQueue.lastBatch;
  assert.equal(batch.domains.length,5);assert.ok(batch.finishedAt);assert.equal(saved.discovery.potentialMatches.length,31);assert.equal(saved.discovery.selectedProspects.length,1);
  if(cap===1){assert.equal(requests.length,1);assert.equal(saved.discovery.status,'partial');assert.equal(saved.meta.discovery.lastCompanyRun.budgetIncomplete,true);assert.equal(batch.completedCount,0);assert.equal(batch.pendingCount,5);for(const domain of batch.domains){const completedAt=saved.meta.discovery.targetResearchByDomain?.[domain]?.completedAt;assert.notEqual(completedAt,saved.discovery.lastRunAt,'unfinished target must not get a new completion timestamp');if(completedAt)assert.equal(completedAt,'2026-11-10T10:00:00Z','retain the earlier research timestamp');}assert.equal(await page.evaluate(()=>LeadIntelTaskCentre.list().find(task=>task.type==='company-discovery')?.status),'partial');assert.equal(await page.locator('#company-search-progress').getAttribute('data-state'),'partial');assert.equal(await page.locator('#company-search-progress [aria-valuenow=\"100\"]').count(),0);}
  await page.screenshot({path:dir+'/completed.png',fullPage:true});await context.close();page=await open();
  await page.waitForFunction(()=>document.getElementById('company-review-batch')?.textContent.includes('Last batch:'));
  assert.match(await page.locator('#company-review-batch').textContent(),/still need evidence/);
  assert.equal((await f.getState()).payload.meta.discovery.companyReviewQueue.lastBatch.id,batch.id);
  if(cap===1){assert.equal((await f.getState()).payload.discovery.status,'partial');assert.equal(await page.evaluate(()=>LeadIntelDiscoveryUI.getCompanyOutcome().stopReason),'budget_limit');assert.match(await page.locator('#company-search-progress').textContent(),/Search paused|1 of 1 calls/);}
  await fs.writeFile(dir+'/evidence.json',JSON.stringify({realAuth:true,realSql:true,pointerRefresh:true,requests:requests.length,cap,reservedCompanies:5,savedQueue:31,reopen:true,paidContactCalls:0,outreachSent:0},null,2));
 }catch(error){const page=context?.pages().at(-1);if(page){await page.screenshot({path:dir+'/failure.png',fullPage:true});const diagnostic=await page.evaluate(expected=>{const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;const actual=LeadIntelStrategyIntegrity.material(mainState());return {active:document.querySelector('.step-view.active')?.id,status:typeof discovery!=='undefined'?discovery?.status:null,pending:typeof discovery!=='undefined'?discovery?.potentialMatches?.length:null,panel:document.getElementById('company-review-batch')?.textContent,button:document.getElementById('review-next-companies')?.outerHTML,materialChanges:expected?Object.keys(actual).filter(k=>JSON.stringify(stable(actual[k]))!==JSON.stringify(stable(expected[k]))).map(k=>({field:k,before:expected[k],after:actual[k]})):[]};},expectedMaterial);await fs.writeFile(dir+'/failure.json',JSON.stringify(diagnostic,null,2));console.error(JSON.stringify(diagnostic));}throw error;
 }finally{await context?.close();await browser.close();await f.close();}
});
