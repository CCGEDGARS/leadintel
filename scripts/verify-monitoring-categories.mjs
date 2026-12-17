import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {step1Fixture} from '../backend/test/step1-journey-fixture.mjs';
import {loadPlaywright,sessionToken,workspaceId} from '../backend/test/step5-journey-fixture.mjs';
import app from '../backend/src/app.js';
import '../customer/strategy-integrity.js';
export async function verifyMonitoringCategories({artifactDir='/tmp/leadintel-monitoring-categories'}={}){
 const f=await step1Fixture();await f.connectControlledExtraction();const originalFetch=globalThis.fetch;let reads=0,creditChecks=0,radarId='J-100';const published=new Date(Date.now()-60000).toISOString();const readUrls=[];
 globalThis.fetch=async(input,options={})=>{const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);if(url.hostname==='api.firecrawl.dev'){
   // A new signed-in tab also checks the credit balance. Count the exact
   // endpoint separately. Any other provider operation counts as research.
   if(url.pathname==='/v2/team/credit-usage'&&options.method==='GET'){
    creditChecks++;
    // The full multi-monitor journey exceeds ten setup reads per minute.
    // Model a Hobby plan and keep the real workspace rate gate enabled.
    return Response.json({success:true,data:{remainingCredits:5000-reads,planCredits:5000}});
   }
   reads++;const body=JSON.parse(options.body||'{}'),source=body.url||'';readUrls.push(source);return Response.json({success:true,data:{markdown:source.includes('radar')?'Vacancy ID: '+radarId+'\nPublished: '+published+'\nEmployer: Example Works\nJob role: Welder\nStatus: Hiring welders':source.includes('procurement')?'Notice ID: P-24\nContracting authority: Public Works Authority\nDeadline: 2027-12-20\nStatus: New construction procurement':source.includes('jobs')?'Vacancy ID: J-12\nEmployer: Example Works\nJob role: Welder\nStatus: Hiring welders':'Case number: C-24\nHearing date: 2027-12-20\nClaimant (individual): Alex Rowan\nDefendant (company): Example Works Ltd\nStatus: Civil hearing scheduled',metadata:{title:'Synthetic public notice'}}});}return originalFetch(input,options);};
 const request=async(path,method='GET',body)=>{const r=await fetch(f.origin+'/api/market-monitoring'+path+(path.includes('?')?'&':'?')+'workspace_id='+workspaceId,{method,headers:{Cookie:'leadintel_session='+sessionToken,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});const result=await r.json();assert.equal(r.status,200,JSON.stringify(result));return result;};
 const main={...(await f.getState()).payload.main,approved:true,website:'https://seller.example/',profile:{companyName:'Fixture Seller',targetMarkets:'Denmark',priorityOffers:'Engineering'},targetMarkets:['Denmark'],messageStudio:{myTemplates:{'template-1':{id:'template-1',name:'Monitored case letter',subject:'Regarding {{reference}}',body:'Hello {{name}},\n\nRegarding {{event}}.\n{{sourceUrl}}\n\nRegards,\n{{sender}}'}},essentials:{sender:'Synthetic Sender',offer:'Engineering'}},market:{strategyApproved:true,signals:[{id:'hiring',active:true,name:'Hiring',keywords:'welder',weight:10}],icps:[{id:'core',type:'core',active:true,name:'Industrial buyers',description:'Manufacturers'}]}};const {createRequire}=await import('node:module'),require=createRequire(import.meta.url),Profile=require('../customer/profile-engine.js'),Canonical=require('../customer/canonical-intelligence.js'),Targeting=require('../customer/targeting-policy.js');main.answers={priority_offers:'Engineering',ideal_customer:'Manufacturers',buyer_roles:'Engineering Director',exclusions:'Private consumers',buying_triggers:'Hiring',buying_outcomes:'Reduce production equipment downtime'};main.profile=Profile.buildCompanyIntelligenceProfile(main);Canonical.confirmProfileContext(main);main.approved=true;main.targetingConfirmation=Targeting.confirm(main,new Date().toISOString());const messageStudio=main.messageStudio;Object.assign(main,Profile.normalizeSavedState(main));main.market=require('../customer/market-engine.js').normalizeMarketState(main.market);main.profile.companyClassification=require('../customer/company-brain.js').classifyCompany(main);main.profile.customerPainPointsStatus='Customer-confirmed';main.profile.customerPainPointsLanguage='en';main.answerStatus=Object.fromEntries(Object.entries(main.answers).map(([key,value])=>[key,String(value||'').trim()?'user':'missing']));main.approved=true;main.market.strategyApproved=true;main.targetingConfirmation=Targeting.confirm(main,new Date().toISOString());main.market.strategyApproval=globalThis.LeadIntelStrategyIntegrity.approval(main);const saved=(await f.getState()).payload;saved.main=main;
 saved.meta={...saved.meta,discovery:{...saved.meta?.discovery,website:main.website}};
 saved.outreach={...saved.outreach,messageStudio};delete main.messageStudio;
 const {putCustomerState}=await import('../backend/src/customer-state.js');
 const seeded=await putCustomerState(f.env,{workspaceId,userId:'storage-owner',expectedVersion:(await f.getState()).version,payload:saved});
 assert.equal(seeded.conflict,false);
 const legacy=(await request('/config','PUT',{enabled:true,frequency:'weekly',researchDepth:'quick',minimumScore:80,customSources:['https://public.example/jobs']})).config;
 f.DB.raw.prepare("UPDATE market_monitoring_configs SET next_run_at='2099-01-01T00:00:00Z'").run();
 const {chromium}=await loadPlaywright();let browser;const errors=[],evidence={actualOutreach:false,paidContacts:false};await fs.mkdir(artifactDir,{recursive:true});
 try{
  browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
  async function open(){const context=await browser.newContext({viewport:{width:1440,height:1050}});await context.route('**/*',route=>new URL(route.request().url()).origin===f.origin?route.continue():route.abort());await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);const page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));await page.goto(f.origin+'/customer/');await page.waitForFunction(()=>window.LeadIntelServerBridge?.ready&&window.LeadIntelMonitoringManager&&window.LeadIntelCustomerNavigation&&window.LeadIntelProfileAnswers?.isReady());await page.waitForLoadState('networkidle');const saved=await page.evaluate(()=>LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true}));assert.equal(saved.saved,true);await page.waitForFunction(()=>!LeadIntelWorkspacePersistence.hasUnsavedChanges());await page.locator('#open-monitoring-inbox').click();await page.locator('[data-mi="monitors"]').click();await page.locator('[data-mm="add"]').waitFor();return page;}
  async function assertStrategy(label){const current=(await f.getState()).payload.main;if(!globalThis.LeadIntelStrategyIntegrity.status(current).current){await fs.writeFile(artifactDir+'/strategy-drift.json',JSON.stringify({initial:main,current}));throw Error('Fixture Strategy drift at '+label);}}
  let page=await open();await assertStrategy('open');await page.locator('[data-mm="add"]').click();await page.locator('[name=name]').fill('Civil hearings');await page.locator('[name=customSources]').fill('https://public.example/court');await page.locator('[name=purpose]').selectOption('add-category');await page.locator('[name=categoryName]').fill('Civil court notices');await page.locator('[name=basePurpose]').selectOption('court');await page.locator('textarea[name=description]').fill('Hearings with named parties, dates and case references.');await page.locator('[name=categoryTerms]').fill('hearing');await page.locator('[data-mm="category-save"]').click();await page.getByText('Category saved and selected.',{exact:false}).waitFor();assert.equal(await page.locator('[name=name]').inputValue(),'Civil hearings');await page.locator('[name=readMode]').selectOption('page');await page.locator('[data-mm="test"]').click();await page.locator('[data-li-confirm] [data-li-accept]').click();await page.getByText('Page test complete.',{exact:false}).waitFor();assert.match(await page.locator('[data-mm-preview]').textContent(),/Alex Rowan/);assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM monitoring_previews WHERE can_activate=1').get().n,1);await assertStrategy('preview');assert.equal(readUrls.filter(u=>u==='https://public.example/court').length,1);assert.equal((await request('/inbox')).findings.length,0);await page.screenshot({path:artifactDir+'/category-page-test-desktop.png'});await page.setViewportSize({width:390,height:844});assert.ok(await page.locator('#monitoring-manager').evaluate(el=>el.getBoundingClientRect().width<=390));await page.locator('[data-mm-preview]').scrollIntoViewIfNeeded();await page.screenshot({path:artifactDir+'/category-page-test-mobile.png'});await page.setViewportSize({width:1440,height:1050});await page.locator('[data-mm="enable"]').click();await page.locator('[data-li-confirm] [data-li-accept]').click();await page.getByText('Monitor enabled.',{exact:false}).waitFor().catch(async e=>{console.error('Activation notice:',await page.locator('[data-mm-notice]').textContent());console.error(JSON.stringify(f.calls.filter(c=>c.path?.startsWith('/api/market-monitoring')).slice(-4).map(c=>({method:c.method,path:c.path,status:c.status,error:c.result?.error}))));throw e;});
  await page.locator('[data-mm="add"]').click();await page.locator('[name=name]').fill('Public procurement');await page.locator('[name=purpose]').selectOption('procurement');await page.locator('[name=queryTerms]').fill('procurement');await page.locator('[name=customSources]').fill('https://public.example/procurement');await page.locator('[data-mm="test"]').click();await page.locator('[data-li-confirm] [data-li-accept]').click();await page.getByText('Page test complete.',{exact:false}).waitFor();await assertStrategy('second preview');await page.locator('[data-mm="enable"]').click();await page.locator('[data-li-confirm] [data-li-accept]').click();await page.getByText('Monitor enabled.',{exact:false}).waitFor().catch(async e=>{console.error('Activation notice:',await page.locator('[data-mm-notice]').textContent());console.error(JSON.stringify(f.calls.filter(c=>c.path?.startsWith('/api/market-monitoring')).slice(-4).map(c=>({method:c.method,path:c.path,status:c.status,error:c.result?.error}))));throw e;});assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM monitoring_previews WHERE can_activate=1').get().n,2);await page.context().close();
  page=await open();const list=(await request('/monitors')).monitors,court=list.find(m=>m.name==='Civil hearings'),procurement=list.find(m=>m.name==='Public procurement');assert.equal(court.enabled,true);assert.equal(procurement.enabled,true);await page.locator('[data-mm="pause"][data-id="'+court.id+'"]').click();await page.getByText('Monitor paused.',{exact:false}).waitFor();const after=(await request('/monitors')).monitors;assert.equal(after.find(m=>m.id===court.id).enabled,false);assert.equal(after.find(m=>m.id===procurement.id).enabled,true);await page.screenshot({path:artifactDir+'/independent-monitors.png'});await page.context().close();
  // Real registered hourly wrapper, with no browser open. Keep legacy future-due
  // to prove the original schedule is not overwritten by new monitor execution.
  f.DB.raw.prepare("UPDATE market_monitoring_configs SET next_run_at='2099-01-01T00:00:00Z'").run();f.DB.raw.prepare("UPDATE monitoring_monitors SET next_run_at='2000-01-01T00:00:00Z' WHERE id=?").run(procurement.id);
  const pending=[];await app.scheduled({cron:'0 * * * *',scheduledTime:Date.now()+1000},f.env,{waitUntil:p=>pending.push(p)});await Promise.all(pending);const inbox=await request('/inbox');assert.equal(inbox.findings.length,1,JSON.stringify(f.DB.raw.prepare('SELECT monitor_id,status,error_message FROM market_monitoring_runs').all()));assert.equal(inbox.findings[0].monitor_id,procurement.id);assert.equal((await request('/monitors/'+court.id+'/runs')).runs.length,0);assert.equal((await request('/monitors/'+procurement.id+'/runs')).runs.length,1);assert.equal((await request('/config')).config.revision,legacy.revision);assert.equal((await request('/config')).config.frequency,'weekly');
  page=await open();await page.locator('[data-mm="inbox"]').click();await page.locator('[data-mi-monitor]').selectOption(procurement.id);await page.locator('[data-mi="finding"]').first().waitFor();assert.match(await page.locator('[data-mi-rows]').textContent(),/Public procurement/);await page.locator('[data-mi="finding"]').first().click();assert.match(await page.locator('[data-mi-content]').textContent(),/P-24/);assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM gmail_messages').get().n,0);await page.context().close();assert.deepEqual(errors,[]);
  // The HTTP routes and SQLite state are real. Intercept discovery only here.
  // Provider adapters and the permission boundary have their own integration tests.
  page=await open();
  await page.screenshot({path:artifactDir+'/radar-overview.png'});
  await page.locator('#monitoring-manager').getByRole('button',{name:'New Opportunity Radar',exact:true}).click();
  const panel=page.locator('#monitoring-manager');
  await panel.getByRole('heading',{name:'New Opportunity Radar',exact:true}).waitFor();
  const field=name=>panel.locator('[name="'+name+'"]');
  await field('name').fill('Welder opportunities');
  await field('purpose').selectOption('hiring');
  await field('readMode').selectOption('page');
  await field('frequency').selectOption('six');
  assert.ok((await request('/monitors')).formats.some(t=>t.id==='template-1'),'Expected a persisted personal format before opening Messages');
  assert.equal(await field('writing').inputValue(),'personalized');
  await field('writing').selectOption('original');
  assert.equal(await field('templateId').isVisible(),false);
  await field('writing').selectOption('fixed');
  await panel.locator('[data-compose] summary').click();
  await field('scriptName').fill('Shared factory format');
  await field('scriptSubject').fill('Regarding {{reference}}');
  await field('scriptBody').fill('Hello {{buyerCompany}},\n\nRegarding {{event}}.');
  await panel.locator('[data-mm="script"]').click();
  await page.getByText('Template saved in Messages and selected.',{exact:false}).waitFor();
  const scriptId=await field('templateId').inputValue();
  assert.match(scriptId,/^personal-/);
  assert.ok((await request('/monitors')).formats.some(t=>t.id===scriptId));
  await field('brief').fill('Find new jobs for welders in Denmark');
  await field('customSources').fill('https://public.example/radar');
  await page.route('**/api/workspace-skills?*',r=>r.fulfill({json:{
   builtIns:[{id:'built-in',title:'Clear writing',status:'Ready',revision:1,enabled:true}],
   skills:[{id:'custom',title:'My skill',status:'Ready',revision:3,enabled:true},{id:'paused',status:'Ready',enabled:false}]
  }}));
  await panel.locator('[data-mm="skills"]').click();
  await panel.locator('[data-skill-ref][value="custom"]').check();
  assert.equal(await panel.locator('[data-skill-ref]').count(),2);
  assert.ok(await panel.locator('[data-skill-ref]').first().evaluate(el=>getComputedStyle(el.parentElement).flexDirection==='row'&&el.getBoundingClientRect().height<=22));
  await page.route('**/api/market-monitoring/monitors/suggest*',r=>r.fulfill({json:{
   provider:'controlled',attempts:[{}],queryTerms:['welder'],excludeTerms:['trainee'],intro:'I saw your opening for a {{jobRole}}.',
   pages:[{url:'https://public.example/radar-2',title:'Job board',reason:'Second public board'}]
  }}));
  await panel.locator('[data-mm="suggest"]').click();
  await page.locator('[data-li-confirm] [data-li-accept]').click();
  await panel.locator('[data-page]').check();await panel.locator('[data-terms]').check();
  await panel.locator('[data-intro]').check();await panel.locator('[data-apply-radar]').click();
  assert.equal(await field('queryTerms').inputValue(),'welder');
  assert.equal((await field('customSources').inputValue()).split('\n').length,2);
  assert.equal(await field('intro').inputValue(),'I saw your opening for a {{jobRole}}.');
  assert.equal(await field('messageMode').inputValue(),'draft');
  await panel.evaluate(d=>d.scrollTop=0);await page.screenshot({path:artifactDir+'/radar-desktop.png'});
  await page.setViewportSize({width:390,height:844});
  assert.ok(await panel.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
  await page.screenshot({path:artifactDir+'/radar-mobile.png'});
  await page.setViewportSize({width:1440,height:1050});
  await panel.locator('[data-mm="test"]').click();
  await page.locator('[data-li-confirm] [data-li-accept]').click();
  await page.getByText('Page test complete.',{exact:false}).waitFor();
  await panel.locator('[data-mm="enable"]').click();
  await page.locator('[data-li-confirm] [data-li-accept]').click();
  await page.getByText('Monitor enabled.',{exact:false}).waitFor();
  await page.context().close();
  const radar=(await request('/monitors')).monitors.find(m=>m.name==='Welder opportunities');
  assert.deepEqual(radar.workflow.radar.skillRefs,[{id:'custom',revision:3}]);
  assert.equal(radar.workflow.templateId,scriptId);assert.equal(radar.workflow.radar.intervalHours,6);assert.equal(radar.customSources.length,2);
  const check=async()=>{
   f.DB.raw.prepare("UPDATE monitoring_monitors SET next_run_at='2001-01-01T00:00:00Z' WHERE id=?").run(radar.id);
   const work=[];await app.scheduled({cron:'0 * * * *',scheduledTime:Date.now()+1000},f.env,{waitUntil:p=>work.push(p)});await Promise.all(work);
   return (await request('/inbox?status=opportunities&monitor_id='+radar.id)).findings.filter(v=>v.monitor_id===radar.id);
  };
  assert.equal((await check()).length,0);
  radarId='J-200';assert.equal((await check()).length,1);assert.equal((await check()).length,1);
  page=await open();await panelFromPage(page);
  async function panelFromPage(page){
   await page.locator('[data-mm="inbox"]').click();
   await page.locator('[data-mi-monitor]').selectOption(radar.id);
   await page.locator('[data-mi="finding"]').first().click();
   await page.getByText('J-200',{exact:true}).first().waitFor();
   await page.getByText('Personalized draft preview',{exact:true}).waitFor();
   assert.match(await page.locator('[data-mi-content] .mi-message pre').first().textContent(),/I saw your opening for a Welder\./);
   assert.match(await page.locator('[data-mi-content] .mi-message').first().textContent(),/Regarding J-200/);
   await page.getByText('Personalized draft preview',{exact:true}).scrollIntoViewIfNeeded();
   await page.screenshot({path:artifactDir+'/radar-reopened.png'});
   await page.context().close();
  }
  // The writer is simulated. The scheduler, authenticated HTTP, UI and
  // database are real. Use a new monitor to keep the fixed example intact.
  await f.connectControlledAi('openai');
  f.DB.raw.prepare("UPDATE workspace_ai_integrations SET model='gpt-4.1-mini' WHERE workspace_id=? AND provider='openai'").run(workspaceId);
  let writes=0;const upstream=globalThis.fetch;
  globalThis.fetch=async(input,options={})=>{
   const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
   if(url.hostname!=='api.openai.com')return upstream(input,options);
   writes++;
   return Response.json({output_text:JSON.stringify(writes===1?
    {subject:'Your vacancy',body:'Can we discuss engineering?'}:
    {subject:'Jaunā vakance',body:'Pamanīju jūsu sludinājumu. Vai varam sarunāt īsu sarunu?'})});
  };
  const retryUrl='https://public.example/radar-draft';
  const {monitor:paused}=await request('/monitors','POST',{name:'Draft retry',frequency:'daily',researchDepth:'quick',minimumScore:65,customSources:[retryUrl],
    workflow:{purpose:'hiring',readMode:'page',messageMode:'draft',queryTerms:['welder'],radar:{version:1,maxAgeHours:48,operations:1,writing:'original',language:'Latvian',aiLimit:2}}});
  const {preview:sample}=await request('/previews','POST',{config:paused,url:retryUrl});
  const {monitor:live}=await request('/monitors/'+paused.id,'PUT',{...paused,enabled:true,previewId:sample.id,confirmWriting:true});
  async function checkDraft(){
   f.DB.raw.prepare("UPDATE monitoring_monitors SET next_run_at='2001-01-01T00:00:00Z' WHERE id=?").run(live.id);
   const work=[];await app.scheduled({cron:'0 * * * *',scheduledTime:Date.now()+1000},f.env,{waitUntil:p=>work.push(p)});await Promise.all(work);
  }
  await checkDraft();radarId='J-300';await checkDraft();assert.equal(writes,1);
  async function viewDraft(){
   const p=await open();await p.locator('[data-mm="inbox"]').click();
   await p.locator('[data-mi-monitor]').selectOption(live.id);
   await p.locator('[data-mi="finding"]').first().click();
   await p.getByText('J-300',{exact:true}).first().waitFor();
   return p;
  }
  page=await viewDraft();
  const retry=page.locator('[data-mi="retry-writing"]'),initialReads=reads,initialChecks=creditChecks;
  await retry.scrollIntoViewIfNeeded();
  await page.screenshot({path:artifactDir+'/radar-before-retry.png'});
  await retry.click();await page.keyboard.press('Escape');
  await page.locator('[data-li-confirm]').waitFor({state:'hidden'});assert.equal(writes,1);
  await retry.click();await page.locator('[data-li-confirm] [data-li-accept]').click();
  await page.locator('[data-mi-preview] pre').waitFor();
  assert.equal(writes,2);assert.equal(reads,initialReads);
  await page.context().close();page=await viewDraft();
  const result=page.locator('[data-mi-preview] pre');
  assert.match(await result.textContent(),/Pamanīju jūsu sludinājumu/);
  assert.equal(await page.locator('[data-mi="retry-writing"]').count(),0);
  await result.scrollIntoViewIfNeeded();await page.screenshot({path:artifactDir+'/radar-after-retry.png'});
  await page.context().close();assert.equal(writes,2);
  assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM monitoring_messages WHERE monitor_id=?').get(live.id).n,0);
  assert.equal(reads,initialReads,'reopening must not search or scrape');
  evidence.draftRetry={writes,extraSourceReads:reads-initialReads,creditChecks:creditChecks-initialChecks,reopened:true};
  assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM gmail_messages').get().n,0);
  assert.deepEqual(errors,[]);evidence.radarReopened=true;evidence.personalFormatReopened=true;
  Object.assign(evidence,{workspaceCategoryFromDropdown:true,draftPreserved:true,oneReadPerPreview:true,noPreviewFindings:true,twoMonitorsSavedReopened:true,pauseIsolated:true,registeredSchedulerWithoutBrowser:true,sharedInboxWithOriginFilter:true,legacySettingsPreserved:true,mobile:true});await fs.writeFile(artifactDir+'/acceptance.json',JSON.stringify(evidence,null,2));return evidence;
 }finally{await browser?.close();globalThis.fetch=originalFetch;await f.close();}
}
if(process.argv[1]&&import.meta.url===new URL(process.argv[1],'file:').href)verifyMonitoringCategories().then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(e);process.exitCode=1;});
