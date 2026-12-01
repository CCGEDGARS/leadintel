import test from 'node:test';
import assert from 'node:assert/strict';
import {access} from 'node:fs/promises';
import {putCustomerState} from '../src/customer-state.js';
import {step1Fixture,pdfPath} from './step1-journey-fixture.mjs';
import {sessionToken,workspaceId,loadPlaywright} from './step5-journey-fixture.mjs';

for(const mode of ['description','pdf','country only'])test('website-free '+mode+' setup carries its editable campaign brief into Companies',{timeout:90000},async t=>{
 const executablePath=process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium';
 let chromium;
 try{await access(executablePath);({chromium}=await loadPlaywright());}
 catch(error){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw error;t.skip('Browser dependencies unavailable');return;}
 const f=await step1Fixture();
 try{
  const description='We fabricate custom steel assemblies for industrial equipment manufacturers.';
  if(mode==='description'){
   const saved=await f.getState();
   Object.assign(saved.payload.main,{sellerName:'Fixture Fabrication',sellerDescription:description});
   await putCustomerState(f.env,{workspaceId,userId:'storage-owner',expectedVersion:saved.version,payload:saved.payload});
  }
  if(mode==='pdf')for(const id of ['catalogue','other']){
   f.DB.raw.prepare("INSERT INTO company_materials(id,workspace_id,filename,mime,kind,byte_size,digest,original_key,text_key,status) VALUES(?,?,?,'application/pdf','pdf',100,?,?,?,'Ready')").run(id==='other'?'b2':'a1',workspaceId,id+'.pdf',id,id,id+'-text');
   f.objects.set(id+'-text',JSON.stringify({sections:[{location:'Page 1',text:id+' describes a custom industrial assembly service for equipment manufacturers.'}]}));
  }
  const browser=await chromium.launch({executablePath,args:['--no-sandbox']});
  try{
   const context=await browser.newContext();
   await context.route('**/*',route=>new URL(route.request().url()).origin===f.origin?route.continue():route.abort());
   if(mode==='pdf')await context.route('**/api/company-materials/upload-ticket?*',async route=>{
    const response=await route.fetch(),data=await response.json();
    await route.fulfill({response,json:{...data,uploadUrl:'https://leadintel-api.edgars-7e7.workers.dev/company-material-upload'}});
   });
   if(mode==='pdf')await context.addInitScript(()=>{
    const nativeFetch=window.fetch.bind(window);
    window.fetch=(input,options)=>nativeFetch(input==='https://leadintel-api.edgars-7e7.workers.dev/company-material-upload'?'/company-material-upload':input,options);
   });
   await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);
   const page=await context.newPage(),errors=[];page.on('pageerror',err=>errors.push(err.message));
   await page.goto(f.origin+'/customer/');
   await page.waitForFunction(()=>window.LeadIntelServerBridge?.ready);await page.waitForLoadState('networkidle');
   assert.equal(await page.locator('#seller-name,#seller-description').count(),0);
   await page.locator('#delivery-setup').waitFor({state:'attached'});
   assert.equal(await page.locator('#project-brief-panel').evaluate(panel=>panel.previousElementSibling.contains(document.getElementById('pdf-input'))&&panel.nextElementSibling.id==='delivery-setup'),true);
   if(mode==='pdf'){
    assert.equal(await page.getByText('Choose PDFs for this workflow').count(),0);
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('leadintel_customer_v2_state')).documents?.length===2);
    await page.locator('.company-material-card').filter({hasText:'other.pdf'}).getByRole('button',{name:'Delete',exact:true}).click();
    await page.locator('[data-li-accept]').click();
    await page.waitForFunction(()=>!JSON.parse(localStorage.getItem('leadintel_customer_v2_state')).documents.some(doc=>doc.name==='other.pdf'));
    await page.locator('#pdf-input').setInputFiles(pdfPath);
    const replacement=page.locator('.company-material-card').filter({hasText:'mixed-native.pdf'});
    await replacement.waitFor();
    await f.runJobs();
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('leadintel_customer_v2_state')).documents.some(doc=>doc.name==='mixed-native.pdf'),null,{timeout:20000});
   }
   if(mode==='pdf'){
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.locator('#target-country').isVisible(),false);
    await page.locator('#add-country-toggle').focus();await page.keyboard.press('Enter');
    await page.locator('#target-country').selectOption('Sweden');await page.locator('#add-target-market').click();
    assert.equal(await page.locator('#target-country').isVisible(),false);
    await page.locator('#selected-target-markets').getByText('Sweden').waitFor();
    const order=await page.locator('#selected-target-markets').evaluate(el=>el.nextElementSibling.id);
    assert.equal(order,'more-target-countries');
   }else await page.locator('[data-target-market="Sweden"]').click();
   const setupBrief='Prefer manufacturers with 30–250 employees.';
   if(mode==='pdf'){
    await page.locator('#setup-project-brief').fill(setupBrief);
    await page.locator('#save-project-brief').click();
    const activeBrief=page.getByRole('button',{name:'Project brief active',exact:true});
    await activeBrief.waitFor();
    assert.equal(await activeBrief.isDisabled(),true);
    assert.equal((await f.getState()).payload.main.market.campaignRequirements,setupBrief);
    await page.reload();await page.waitForFunction(()=>window.LeadIntelServerBridge?.ready&&document.querySelector('#setup-project-brief').value);
    assert.equal(await page.locator('#setup-project-brief').inputValue(),setupBrief);
    await activeBrief.waitFor();
    // The shared button style transitions from white to the active green.
    await page.waitForFunction(()=>getComputedStyle(document.getElementById('save-project-brief')).backgroundColor==='rgb(13, 93, 79)');
    // A failed request must leave the draft editable without the active indicator.
    await page.locator('#setup-project-brief').fill('Revised project brief');
    await page.route('**/api/customer/state?*',route=>route.request().method()==='PUT'
      ?route.fulfill({status:503,contentType:'application/json',body:'{"error":"Temporary failure"}'})
      :route.continue());
    await page.locator('#save-project-brief').click();
    await page.getByText('Save incomplete. Your text is available to retry.',{exact:true}).waitFor();
    assert.equal(await activeBrief.count(),0);
    assert.equal(await page.locator('#save-project-brief').isEnabled(),true);
    await page.unroute('**/api/customer/state?*');
    await page.locator('#setup-project-brief').fill('');
    assert.equal(await page.getByRole('button',{name:'Save project brief',exact:true}).isEnabled(),true);
    await page.getByText('Unsaved changes',{exact:true}).first().waitFor();
    await page.locator('#save-project-brief').click();
    await page.getByText('Project brief cleared.',{exact:true}).waitFor();
    assert.equal(await activeBrief.count(),0);
    await page.locator('#setup-project-brief').fill(setupBrief);
    await page.locator('#save-project-brief').click();
    await activeBrief.waitFor();
    assert.equal(await page.locator('#more-target-countries').evaluate(el=>el.open),false);
   }
   if(mode==='pdf')await page.locator('#company-website').fill('unused.example');
   await page.locator('#to-questionnaire').click();
   await page.locator('#step-2.active').waitFor({timeout:10000});
   if(mode==='country only'){
    await page.locator('#research-summary').getByText('Enter your targeting answers below to build your profile.').waitFor();
    assert.equal(await page.locator('#company-website').inputValue(),'');
    assert.equal((await page.evaluate(()=>LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true}))).saved,true);
    await page.reload();await page.waitForFunction(()=>window.LeadIntelServerBridge?.ready);
    await page.locator('#step-2.active').waitFor({timeout:6500});
   }
   for(const [id,value] of Object.entries({priority_offers:'Custom steel assemblies and project fabrication',ideal_customer:'Swedish industrial equipment manufacturers',buyer_roles:'Procurement managers and engineering directors',exclusions:'Exclude residential and retail projects',buying_outcomes:'Reduce project lead time and installation delays',buying_triggers:'A confirmed factory expansion or new production line',value_proposition:'Single supplier for custom steel assemblies',differentiation:'Engineering and assembly under one roof',proof_points:'No approved proof yet',objections:'Technical scope and timing',delivery_approach:'Review drawings and agree on installation scope',meeting_value:'Review project requirements and capacity'})){
    await page.locator('[data-question="'+id+'"]').fill(value);
   }
   if(mode!=='description'){
    const readAnswers=()=>page.locator('#step-2 [data-question]').evaluateAll(fields=>Object.fromEntries(fields.map(field=>[field.dataset.question,field.value])));
    const completed=await readAnswers();
    assert.equal(Object.values(completed).filter(Boolean).length,12);
    await page.getByRole('button',{name:'Review your Profile'}).click();
    await page.locator('#step-3.active #profile-content').waitFor({timeout:6500});
    assert.equal(await page.evaluate(()=>LeadIntelTargeting.isConfirmed(JSON.parse(localStorage.getItem('leadintel_customer_v2_state')))),false);
    assert.equal(await page.evaluate(()=>LeadIntelPageQuality.require('profile','approve')),false);
    assert.equal(await page.evaluate(()=>LeadIntelPageQuality.require('profile','research')),false);
    assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('leadintel_customer_v2_state')).answers),completed);
    if(mode==='pdf'){
     const objective=page.locator('.intel-objective-review');
     const proposed=await objective.locator('blockquote').innerText();
     assert.ok(proposed.trim());
     await objective.locator('summary').click();
     const updated='Find distributors in Sweden for custom steel assemblies.';
     await objective.getByRole('textbox').fill(updated);
     await objective.getByRole('button',{name:'Save objective'}).click();
     await objective.waitFor({state:'detached'});
     const save=await page.evaluate(()=>LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true}));
     assert.equal(save.saved,true);await page.reload();await page.waitForFunction(()=>window.LeadIntelServerBridge?.ready);
     await page.locator('#step-3.active [data-intel-field="commercialObjective"]').getByText(updated,{exact:true}).waitFor();
     assert.equal(await objective.count(),0);
     assert.equal((await f.getState()).payload.main.workspaceGoals.successOutcome,updated);
    }

    await page.locator('#approve-profile').click();
    const review=page.locator('[data-li-confirm]');
    await review.waitFor({timeout:3500});
    assert.ok(await page.locator('#step-3.active').count());
    assert.match(await review.textContent(),/Swedish industrial equipment manufacturers/);
    await review.locator('[data-li-cancel]').click();
    assert.equal(await page.evaluate(()=>Boolean(JSON.parse(localStorage.getItem('leadintel_customer_v2_state')).approved)),false);
    await page.locator('#approve-profile').click();
    if(mode==='country only'){
     await page.evaluate(()=>{
      const save=LeadIntelServerBridge.saveNow;
      LeadIntelServerBridge.saveNow=(options)=>{
       if(!options?.explicitSave)return save.call(LeadIntelServerBridge,options);
       LeadIntelServerBridge.saveNow=save;
       return Promise.resolve({saved:false});
      };
     });
     await review.locator('[data-li-accept]').click();
     await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Workspace save was not confirmed'));
     assert.ok(await page.locator('#step-3.active').count());
     assert.equal(await page.locator('#continue-market-strategy').isDisabled(),true);
     await page.locator('#approve-profile').click();
    }
    await review.locator('[data-li-accept]').click();
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('leadintel_customer_v2_state')).approved);
    assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('leadintel_customer_v2_state')).answers),completed);
   }else{
    await page.locator('#confirm-targeting').click();
    await page.waitForFunction(()=>document.getElementById('targeting-confirmation-status').textContent.includes('Saved.'));
    await page.locator('#analyze-company').click();
    const skip=page.locator('[data-continue-without-enrichment]');if(await skip.isVisible())await skip.click();
    await page.locator('#step-3.active #profile-content').waitFor({timeout:6500});
    await page.locator('#approve-profile').click();
   }
   await page.waitForFunction(()=>!document.getElementById('continue-market-strategy').disabled);
   await page.locator('#continue-market-strategy').click();
   await page.locator('#step-4.active').waitFor();
   assert.equal(await page.locator('#campaign-requirements').count(),0);
   const toggles=page.locator('#signal-designer [data-signal-field="active"]');
   assert.equal(await page.locator('#signal-designer [data-signal-field="active"]:checked').count(),0);
   await toggles.first().check({force:true});
   await page.locator('#priority-buyer-role').fill('Procurement manager');
   await page.locator('#priority-buyer-role').blur();
   await page.locator('#activate-market-strategy').click();
   await page.locator('#strategy-handoff-dialog').waitFor({state:'visible'});
   if(mode==='pdf')assert.ok((await page.locator('#strategy-handoff-dialog').textContent()).includes(setupBrief));
   assert.match(await page.locator('#strategy-handoff-dialog').textContent(),/Procurement manager/);
   await page.locator('#confirm-strategy-handoff').click();
   await page.locator('#step-5.active').waitFor({timeout:10000});
   assert.equal(await page.locator('#companies-requirements,#companies-requirements-panel').count(),0);
   await page.evaluate(()=>LeadIntelCustomerNavigation.setStep(1));
   const brief=page.locator('#setup-project-brief');
   assert.equal(await brief.inputValue(),mode==='pdf'?setupBrief:'');
   const revised='Prefer fabricators with local assembly.\nExclude residential work.';
   await brief.fill(revised);
   await page.locator('#save-project-brief').click();
   await page.getByRole('button',{name:'Project brief active',exact:true}).waitFor();
   const result=await page.evaluate(()=>LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true}));
   assert.equal(result.saved,true);
   const saved=(await f.getState()).payload.main;
   assert.equal(saved.website,'');assert.equal(saved.sellerDescription,mode==='description'?description:'');
   if(mode==='description')assert.equal(saved.profile.companyName,'Fixture Fabrication');
   if(mode==='pdf')assert.deepEqual(saved.documents.map(doc=>doc.name).sort(),['catalogue.pdf','mixed-native.pdf']);
   assert.equal(saved.market.campaignRequirements,revised);assert.equal(saved.market.strategyApproved,false);assert.equal(saved.market.priorityBuyerRole,'Procurement manager');
   assert.equal(saved.sellerName,mode==='description'?'Fixture Fabrication':'');assert.deepEqual(saved.targetMarkets,['Sweden']);
   assert.ok(!f.calls.some(call=>call.path.includes('firecrawl/scrape')));assert.deepEqual(errors,[]);
  }finally{await browser.close();}
 }finally{await f.close();}
});

test('Setup activates two websites independently and carries both sources into Profile and a fresh browser',{timeout:90000},async t=>{
 const executablePath=process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium';
 let chromium;
 try{await access(executablePath);({chromium}=await loadPlaywright());}
 catch(error){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw error;t.skip('Browser dependencies unavailable');return;}
 const second='https://division.example/',sentence='The division provides industrial laser calibration for factory equipment.';
 const f=await step1Fixture({profileResearch:true,externalFetch:async url=>url.href===second?new Response('<title>Fixture Division</title><h1>Fixture Division</h1><p>'+sentence+'</p>',{headers:{'Content-Type':'text/html'}}):null});
 const browser=await chromium.launch({executablePath,args:['--no-sandbox']});
 try{
  await f.connectControlledAi();
  await f.connectControlledExtraction();
  async function open(){
   const context=await browser.newContext();
   await context.route('**/*',route=>new URL(route.request().url()).origin===f.origin?route.continue():route.abort());
   await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);
   const page=await context.newPage();await page.goto(f.origin+'/customer/');
   await page.waitForFunction(()=>window.LeadIntelServerBridge?.ready);
   return page;
  }
  const page=await open();
  await page.locator('#company-website').fill('seller.example');
  await page.locator('#activate-website').click();
  await page.locator('#website-activation-status[data-state="active"]').waitFor();
  await page.getByRole('button',{name:'Add a second website'}).click();
  await page.locator('#secondary-company-website').fill('division.example');
  await page.locator('#activate-secondary-website').click();
  await page.locator('#secondary-website-activation-status[data-state="active"]').waitFor();
  await page.locator('[data-target-market="Latvia"]').click();
  await page.locator('#to-questionnaire').click();
  await page.waitForFunction(()=>document.querySelector('#step-2')?.classList.contains('active'),null,{timeout:15000}).catch(async error=>{throw Error(await page.locator('#step1-error').textContent(),{cause:error});});
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('leadintel_customer_v2_state')).scrapedSources.some(row=>row.url==='https://division.example/'&&row.role==='supporting'),null,{timeout:10000}).catch(async error=>{const details=await page.evaluate(()=>{const state=JSON.parse(localStorage.getItem('leadintel_customer_v2_state'));return {meta:state.researchMeta?.error||state.researchMeta?.reason,active:state.secondaryWebsiteActivation,sources:state.scrapedSources.map(({url,role})=>[url,role]),status:document.getElementById('company-research-detail')?.textContent};});throw Error(JSON.stringify({details,calls:f.calls.slice(-9).map(({path,status})=>[path,status])}),{cause:error});});
  const persisted=await page.evaluate(()=>LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true}));
  assert.equal(persisted.saved,true);
  const saved=(await f.getState()).payload.main;
  assert.equal(saved.website,'https://seller.example/');
  assert.equal(saved.secondaryWebsiteActivation.url,second);
  assert.ok(saved.scrapedSources.some(source=>source.url===second&&source.text.includes(sentence)));
  assert.ok(f.aiRequests.some(request=>JSON.stringify(request.body).includes(sentence)),'Profile synthesis must receive the activated second source');
  const reopened=await open();
  await reopened.locator('[data-step-marker="1"]').click();
  await reopened.locator('#secondary-website-activation-status[data-state="active"]').waitFor();
  assert.equal(await reopened.locator('#secondary-company-website').inputValue(),'division.example');
 }finally{await browser.close();await f.close();}
});

test('Continue drafts from the active brief and both ready PDFs without a website or manual selection',{timeout:90000},async t=>{
 const executablePath=process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium';
 let chromium;
 try{await access(executablePath);({chromium}=await loadPlaywright());}
 catch(error){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw error;t.skip('Browser dependencies unavailable');return;}
 const prompts=[];
 const f=await step1Fixture({externalFetch:async(url,options)=>{
  if(url.hostname!=='generativelanguage.googleapis.com')return;
  prompts.push(JSON.parse(options.body));
  const fields={buyer_roles:{value:'Dealer principal and purchasing manager',confidence:'medium',draft_type:'hypothesis',source_ids:[],rationale:'Proposed buying roles for distributor review.'},exclusions:{value:'Exclude retail-only buyers',confidence:'medium',draft_type:'hypothesis',source_ids:[],rationale:'Proposed exclusion for review.'},delivery_approach:{value:'Adjustable shelf configurations',confidence:'medium',draft_type:'evidence',source_ids:['material:catalogue'],rationale:'Catalogue specification.'}};
  return Response.json({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({fields})}]}}],usageMetadata:{}});
 }}),browser=await chromium.launch({executablePath,args:['--no-sandbox']});
 try{
  await f.connectControlledAi();
  const brief='We manufacture custom display cabinets. We are looking for US distributors who buy in volume and resell.';
  for(const [id,passage] of [['catalogue','Modular display cabinets with adjustable shelves.'],['audit','The dealer study covers regional distribution networks.']]){
   f.DB.raw.prepare("INSERT INTO company_materials(id,workspace_id,filename,mime,kind,byte_size,digest,original_key,text_key,status) VALUES(?,?,?,'application/pdf','pdf',100,?,?,?,'Ready')").run(id,workspaceId,id+'.pdf',id,id,id+'-text');
   f.objects.set(id+'-text',JSON.stringify({sections:[{location:'Page 1',text:passage}]}));
  }
  const context=await browser.newContext();
  await context.route('**/*',route=>new URL(route.request().url()).origin===f.origin?route.continue():route.abort());
  await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);
  const page=await context.newPage();await page.goto(f.origin+'/customer/');
  await page.waitForFunction(()=>window.LeadIntelServerBridge?.ready);
  await page.getByText('catalogue.pdf',{exact:true}).waitFor();
  await page.locator('[data-target-market="United States"]').click();
  await page.locator('#setup-project-brief').fill(brief);
  await page.locator('#save-project-brief').click();await page.getByRole('button',{name:'Project brief active'}).waitFor();
  await page.locator('#to-questionnaire').click();
  await page.locator('#step-2.active').waitFor({timeout:12000});
  assert.match(await page.locator('[data-question="priority_offers"]').inputValue(),/display cabinets/i);
  assert.match(await page.locator('[data-question="ideal_customer"]').inputValue(),/US distributors/i);
  const requests=prompts.filter(body=>JSON.stringify(body).includes(brief));
  assert.equal(requests.length,1);
  for(const text of ['adjustable shelves','regional distribution networks'])assert.ok(JSON.stringify(requests[0]).includes(text));
  assert.ok(!f.calls.some(c=>c.path.includes('firecrawl')));
  await page.locator('[data-research-accept="priority_offers"]').click();
  await page.evaluate(()=>LeadIntelServerBridge.saveNow({explicitSave:true,saveIntent:true}));
  const saved=(await f.getState()).payload.main;
  assert.equal(saved.answerStatus.priority_offers,'accepted');assert.equal(saved.answerStatus.ideal_customer,'draft');
  assert.deepEqual(saved.researchMeta.fields.ideal_customer.sourceIds,['project-brief']);
  await page.reload();await page.waitForFunction(()=>window.LeadIntelServerBridge?.ready);
  await page.locator('#step-2.active').waitFor();
  assert.match(await page.locator('[data-question="ideal_customer"]').inputValue(),/US distributors/i);
  assert.equal(prompts.length,1);
  assert.equal(await page.locator('[data-question="buyer_roles"]').inputValue(),'Dealer principal and purchasing manager');
  assert.deepEqual(saved.researchMeta.fields.delivery_approach.sourceIds,['material:catalogue']);
  assert.equal(saved.researchMeta.fields.exclusions.origin,'hypothesis_draft');
  await page.locator('#back-to-sources').click();await page.locator('#to-questionnaire').click();
  await page.locator('#step-2.active').waitFor();assert.equal(prompts.length,1);
  const fields=page.locator('#step-2 [data-question]');
  for(const field of await fields.all()){
   if(!(await field.inputValue()).trim())await field.fill('Customer supplied requirements for this project');
  }
  await page.getByRole('button',{name:'Review your Profile'}).click();
  await page.locator('#step-3.active #approve-profile').click();
  const review=page.locator('[data-li-confirm]');
  assert.match(await review.textContent(),/Adjustable shelf configurations/i);
  await review.locator('[data-li-accept]').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('leadintel_customer_v2_state')).approved);
  await page.locator('#continue-market-strategy').click();await page.locator('#step-4.active').waitFor();
  assert.equal((await page.evaluate(()=>LeadIntelServerBridge.saveNow({explicitSave:true,saveIntent:true}))).saved,true);
  await page.reload();await page.waitForFunction(()=>window.LeadIntelServerBridge?.ready);
  const approved=(await f.getState()).payload.main;
  assert.equal(approved.approved,true);assert.equal(approved.answerStatus.delivery_approach,'accepted');
  assert.deepEqual(approved.researchMeta.fields.delivery_approach.sourceIds,['material:catalogue']);

 }finally{await browser.close();await f.close();}
});

for(const selection of ['empty','deleted'])test('Profile uses the live library after migrating a previously '+selection+' PDF selection',{timeout:60000},async t=>{
 const executablePath=process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium';
 let chromium;
 try{await access(executablePath);({chromium}=await loadPlaywright());}
 catch(error){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw error;t.skip('Browser dependencies unavailable');return;}
 const f=await step1Fixture(),browser=await chromium.launch({executablePath,args:['--no-sandbox']});
 try{
  const record=await f.getState();
  const brief='PROJECT: A European manufacturer (Riga, Latvia) of commercial display equipment. We are looking for US partners who buy in volume and resell: importers, distributors and specialist dealers.';
  Object.assign(record.payload.main,{step:2,targetMarkets:['United States'],materialSelectionReviewed:true,answers:{buyer_roles:'My reviewed purchasing role'},answerStatus:{buyer_roles:'accepted'},market:{campaignRequirements:brief}});
  if(selection==='deleted')record.payload.main.documents=[{id:'material:removed',materialId:'removed',managedMaterial:true,materialRevision:2,name:'Removed.pdf',status:'ready',text:'Obsolete product information.'}];
  await putCustomerState(f.env,{workspaceId,userId:'storage-owner',expectedVersion:record.version,payload:record.payload});
  f.DB.raw.prepare("INSERT INTO company_materials(id,workspace_id,filename,mime,kind,byte_size,digest,original_key,text_key,status) VALUES('other',?,'Current.pdf','application/pdf','pdf',100,'digest','original','restored-text','Ready')").run(workspaceId);
  f.objects.set('restored-text',JSON.stringify({sections:[{location:'Page 1',text:'Readable technical specifications.'}]}));
  const context=await browser.newContext();await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);
  await context.route('**/*',route=>new URL(route.request().url()).origin===f.origin?route.continue():route.abort());
  const page=await context.newPage();await page.goto(f.origin+'/customer/');
  await page.locator('#step-2.active').waitFor();const prepare=page.getByRole('button',{name:'Prepare answers from Setup'});await prepare.waitFor();
  assert.equal(await page.locator('[data-question="priority_offers"]').inputValue(),'');
  await prepare.click();
  await page.waitForFunction(()=>document.querySelector('[data-question="ideal_customer"]').value.includes('specialist dealers'));
  assert.match(await page.locator('[data-question="priority_offers"]').inputValue(),/commercial display equipment/);
  assert.equal(await page.locator('[data-question="buyer_roles"]').inputValue(),'My reviewed purchasing role');
  const state=await page.evaluate(()=>JSON.parse(localStorage.getItem('leadintel_customer_v2_state')));
  assert.equal(state.answerStatus.buyer_roles,'accepted');assert.deepEqual(state.documents.map(doc=>doc.name),['Current.pdf']);
  assert.deepEqual(state.researchMeta.fields.priority_offers.sourceIds,['project-brief']);
  assert.ok(!f.calls.some(call=>call.path.includes('firecrawl')));
 }finally{await browser.close();await f.close();}
});

test('Delete removes source-derived insights from working and saved flows and a stale tab can still save independent edits',async()=>{
 const f=await step1Fixture();
 try{
  const doc={id:'material:abc',materialId:'abc',managedMaterial:true,materialRevision:1,name:'retired.pdf',status:'ready',text:'Retired worksheet evidence'};
  f.DB.raw.prepare("INSERT INTO company_materials(id,workspace_id,filename,mime,kind,byte_size,digest,original_key,text_key,status) VALUES('abc',?,'retired.pdf','application/pdf','pdf',8,'hash','pdf','text','Ready')").run(workspaceId);
  f.objects.set('text','Retired worksheet evidence');f.objects.set('pdf','Retired original');
  const current=await f.getState(),payload=current.payload;
  const offer='Retired worksheet evidence',brief='Independently entered brief';
  Object.assign(payload.main,{documents:[doc],answers:{priority_offers:offer,buyer_roles:brief},answerStatus:{priority_offers:'accepted',buyer_roles:'user'},
   researchMeta:{fields:{priority_offers:{draftValue:offer,sourceIds:[doc.id]},buyer_roles:{origin:'user',sourceIds:[]}}},
   profile:{companyOverview:offer,evidenceSources:[{id:doc.id,excerpt:offer}]},approved:true,market:{campaignRequirements:brief,strategyApproved:true}});
  const saved=await putCustomerState(f.env,{workspaceId,userId:'storage-owner',expectedVersion:current.version,payload});
  const stale=structuredClone(payload),encoded=JSON.stringify(payload);
  f.DB.raw.prepare("INSERT INTO saved_flows(id,workspace_id,name,payload_json) VALUES('retired-source-flow',?,'Retained flow',?)").run(workspaceId,encoded);
  f.DB.raw.prepare("INSERT INTO saved_flow_versions(workspace_id,flow_id,version,name,payload_json,config_json,created_by) VALUES(?,'retired-source-flow',1,'Retained checkpoint',?,'{}','storage-owner')").run(workspaceId,encoded);
  const response=await fetch(f.origin+'/api/company-materials/abc?workspace_id='+workspaceId,{method:'DELETE',headers:{cookie:'leadintel_session='+sessionToken,'content-type':'application/json'},body:JSON.stringify({expectedRevision:1})});
  assert.equal(response.status,200,await response.text());
  for(const table of ['customer_workspace_state','saved_flows','saved_flow_versions']){
   const rows=f.DB.raw.prepare('SELECT payload_json FROM '+table+' WHERE workspace_id=?').all(workspaceId);
   assert.ok(rows.length);
   for(const row of rows){
    assert.doesNotMatch(row.payload_json,/Retired worksheet evidence|material:abc|retired\.pdf/);
    assert.match(row.payload_json,/Independently entered brief/);
   }
  }
  assert.ok(!f.objects.has('text')&&!f.objects.has('pdf'));
  stale.main.market.campaignRequirements='Updated by second tab';
  const retry=await putCustomerState(f.env,{workspaceId,userId:'storage-owner',expectedVersion:saved.state.version,payload:stale});
  assert.equal(retry.conflict,false);
  const restored=(await f.getState()).payload.main;
  assert.equal(restored.market.campaignRequirements,'Updated by second tab');
  assert.equal(restored.answers.buyer_roles,brief);assert.deepEqual(restored.documents,[]);
  assert.equal(restored.answers.priority_offers,undefined);assert.equal(restored.profile,null);
 }finally{await f.close();}
});
