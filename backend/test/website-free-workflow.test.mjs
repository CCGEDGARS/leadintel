import test from 'node:test';
import assert from 'node:assert/strict';
import {access} from 'node:fs/promises';
import {putCustomerState} from '../src/customer-state.js';
import {step1Fixture} from './step1-journey-fixture.mjs';
import {sessionToken,workspaceId,loadPlaywright} from './step5-journey-fixture.mjs';

for(const mode of ['description','pdf'])test('website-free '+mode+' setup carries its editable campaign brief into Companies',{timeout:90000},async t=>{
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
   f.DB.raw.prepare("INSERT INTO company_materials(id,workspace_id,filename,mime,kind,byte_size,digest,original_key,text_key,status) VALUES(?,?,?,'application/pdf','pdf',100,?,?,?,'Ready')").run(id,workspaceId,id+'.pdf',id,id,id+'-text');
   f.objects.set(id+'-text',JSON.stringify({sections:[{location:'Page 1',text:id+' describes a custom industrial assembly service for equipment manufacturers.'}]}));
  }
  const browser=await chromium.launch({executablePath,args:['--no-sandbox']});
  try{
   const context=await browser.newContext();
   await context.route('**/*',route=>new URL(route.request().url()).origin===f.origin?route.continue():route.abort());
   await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);
   const page=await context.newPage(),errors=[];page.on('pageerror',err=>errors.push(err.message));
   await page.goto(f.origin+'/customer/');
   await page.waitForFunction(()=>window.LeadIntelServerBridge?.ready);await page.waitForLoadState('networkidle');
   assert.equal(await page.locator('#seller-name,#seller-description').count(),0);
   await page.locator('#delivery-setup').waitFor({state:'attached'});
   assert.equal(await page.locator('#project-brief-panel').evaluate(panel=>panel.previousElementSibling.contains(document.getElementById('pdf-input'))&&panel.nextElementSibling.id==='delivery-setup'),true);
   if(mode==='pdf'){
    await page.locator('#review-profile-pdfs').click();
    await page.getByLabel('catalogue.pdf · version 1').check({timeout:6500});
    await page.getByRole('button',{name:'Apply PDF selection'}).click();
    await page.getByText('Selected PDFs: catalogue.pdf',{exact:true}).waitFor();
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
   await page.locator('#to-questionnaire').click();
   await page.locator('#step-2.active').waitFor({timeout:10000});
   for(const [id,value] of Object.entries({priority_offers:'Custom steel assemblies and project fabrication',ideal_customer:'Swedish industrial equipment manufacturers',buyer_roles:'Procurement managers and engineering directors',exclusions:'Exclude residential and retail projects',buying_outcomes:'Reduce project lead time and installation delays',buying_triggers:'A confirmed factory expansion or new production line',value_proposition:'Single supplier for custom steel assemblies',differentiation:'Engineering and assembly under one roof',proof_points:'No approved proof yet',objections:'Technical scope and timing',delivery_approach:'Review drawings and agree on installation scope',meeting_value:'Review project requirements and capacity'})){
    await page.locator('[data-question="'+id+'"]').fill(value);
   }
   await page.locator('#confirm-targeting').click();
   await page.waitForFunction(()=>document.getElementById('targeting-confirmation-status').textContent.includes('Saved.'));
   await page.locator('#analyze-company').click();
   const skip=page.locator('[data-continue-without-enrichment]');if(await skip.isVisible())await skip.click();
   await page.locator('#step-3.active #profile-content').waitFor({timeout:6500});
   await page.locator('#approve-profile').click();
   await page.waitForFunction(()=>!document.getElementById('continue-market-strategy').disabled);
   await page.locator('#continue-market-strategy').click();
   await page.locator('#step-4.active').waitFor();
   const brief='Prefer fabricators with local assembly.\nExclude residential work.';
   assert.equal(await page.locator('#campaign-requirements').inputValue(),mode==='pdf'?setupBrief:'');
   await page.locator('#campaign-requirements').fill(brief);
   await page.locator('#campaign-requirements').blur();
   await page.locator('#priority-buyer-role').fill('Procurement manager');
   await page.locator('#priority-buyer-role').blur();
   await page.locator('#activate-market-strategy').click();
   await page.locator('#strategy-handoff-dialog').waitFor({state:'visible'});
   assert.match(await page.locator('#strategy-handoff-dialog').textContent(),/Exclude residential work/);
   assert.match(await page.locator('#strategy-handoff-dialog').textContent(),/Procurement manager/);
   await page.locator('#confirm-strategy-handoff').click();
   await page.locator('#step-5.active').waitFor({timeout:10000});
   await page.locator('#companies-requirements-panel > summary').click();
   assert.equal(await page.locator('#companies-requirements').inputValue(),brief);
   const revised=brief+'\nPrefer local procurement leads.';
   await page.locator('#companies-requirements').fill(revised);
   await page.locator('#companies-requirements').blur();
   const result=await page.evaluate(()=>LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true}));
   assert.equal(result.saved,true);
   const saved=(await f.getState()).payload.main;
   assert.equal(saved.website,'');assert.equal(saved.sellerDescription,mode==='description'?description:'');
   if(mode==='description')assert.equal(saved.profile.companyName,'Fixture Fabrication');
   if(mode==='pdf')assert.deepEqual(saved.documents.map(doc=>doc.id),['material:catalogue']);
   assert.equal(saved.market.campaignRequirements,revised);assert.equal(saved.market.strategyApproved,false);assert.equal(saved.market.priorityBuyerRole,'Procurement manager');
   assert.equal(saved.sellerName,mode==='description'?'Fixture Fabrication':'');assert.deepEqual(saved.targetMarkets,['Sweden']);
   assert.ok(!f.calls.some(call=>call.path.includes('firecrawl/scrape')));assert.deepEqual(errors,[]);
  }finally{await browser.close();}
 }finally{await f.close();}
});
