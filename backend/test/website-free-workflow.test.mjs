import test from 'node:test';
import assert from 'node:assert/strict';
import {access} from 'node:fs/promises';
import {step1Fixture} from './step1-journey-fixture.mjs';
import {sessionToken,workspaceId,loadPlaywright} from './step5-journey-fixture.mjs';

for(const mode of ['description','pdf'])test('website-free '+mode+' setup builds a profile from the selected sources',{timeout:90000},async t=>{
 const executablePath=process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium';
 try{await access(executablePath);}catch(error){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw error;t.skip('Chromium unavailable');return;}
 const f=await step1Fixture(),{chromium}=await loadPlaywright();
 try{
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
   await page.locator('#seller-name').fill('Fixture Fabrication');await page.locator('#seller-name').blur();
   const description='We fabricate custom steel assemblies for industrial equipment manufacturers.';
   if(mode==='description')await page.locator('#seller-description').fill(description);
   else{
    await page.locator('#review-profile-pdfs').click();
    await page.getByLabel('catalogue.pdf · version 1').check({timeout:6500});
    await page.getByRole('button',{name:'Apply PDF selection'}).click();
    await page.getByText('Selected PDFs: catalogue.pdf',{exact:true}).waitFor();
   }
   await page.locator('[data-target-market="Sweden"]').click();
   await page.locator('#to-questionnaire').click();
   await page.locator('#step-2.active').waitFor({timeout:10000});
   for(const [id,value] of Object.entries({priority_offers:'Custom steel assemblies and project fabrication',ideal_customer:'Swedish industrial equipment manufacturers',buyer_roles:'Procurement managers and engineering directors',exclusions:'Exclude residential and retail projects',buying_outcomes:'Reduce project lead time and installation delays',buying_triggers:'A confirmed factory expansion or new production line'})){
    await page.locator('[data-question="'+id+'"]').fill(value);
   }
   await page.locator('#confirm-targeting').click();
   await page.waitForFunction(()=>document.getElementById('targeting-confirmation-status').textContent.includes('Saved.'));
   await page.locator('#analyze-company').click();
   const skip=page.locator('[data-continue-without-enrichment]');if(await skip.isVisible())await skip.click();
   await page.locator('#step-3.active #profile-content').waitFor({timeout:6500});
   const result=await page.evaluate(()=>LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true}));
   assert.equal(result.saved,true);
   const saved=(await f.getState()).payload.main;
   assert.equal(saved.website,'');assert.equal(saved.sellerDescription,mode==='description'?description:'');
   assert.equal(saved.profile.companyName,'Fixture Fabrication');
   if(mode==='pdf')assert.deepEqual(saved.documents.map(doc=>doc.id),['material:catalogue']);
   assert.equal(saved.sellerName,'Fixture Fabrication');assert.deepEqual(saved.targetMarkets,['Sweden']);
   assert.ok(!f.calls.some(call=>call.path.includes('firecrawl/scrape')));assert.deepEqual(errors,[]);
  }finally{await browser.close();}
 }finally{await f.close();}
});
