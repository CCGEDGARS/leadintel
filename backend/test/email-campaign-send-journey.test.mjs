import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {step7Fixture} from './step7-journey-fixture.mjs';
import {loadPlaywright,sessionToken} from './step5-journey-fixture.mjs';

// Owner request 6 Dec 2026: from the list of saved buyers, send a tailored email to all of them at once and to each one individually.
// Real sessions, migrations and CRM; only the Gmail provider is controlled. No real mail leaves the fixture.
test('saved buyers become a campaign: one tailored email each, sent to all at once or one by one, never twice',{timeout:180000},async t=>{
 let chromium;try{({chromium}=await loadPlaywright());await fs.access(process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium');}catch(error){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw error;t.skip('Chromium unavailable');return;}
 const dir=process.env.LEADINTEL_CAMPAIGN_ARTIFACT_DIR||'/tmp/leadintel-campaign-send-journey';await fs.mkdir(dir,{recursive:true});
 const browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']}),errors=[];let f,page;
 const ui=()=>page.evaluate(()=>LeadIntelEmailCampaignUI.active());
 const accept=async pattern=>{const dialog=page.locator('[data-li-confirm]');await dialog.waitFor();if(pattern)assert.match(await page.locator('#li-confirm-message').textContent(),pattern);await dialog.locator('[data-li-accept]').click();};
 try{
  f=await step7Fixture({activated:true});
  const context=await browser.newContext({viewport:{width:1440,height:1100}});await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);await context.route('**/*',route=>new URL(route.request().url()).origin===f.origin?route.continue():route.abort());
  page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',error=>errors.push(error.message));
  await page.goto(f.origin+'/customer/');await page.waitForFunction(()=>window.LeadIntelServerBridge?.ready&&LeadIntelServerBridge.session?.authenticated&&window.LeadIntelEmailCampaignUI,null,{timeout:25000});await page.waitForLoadState('networkidle');
  const [alice,robert]=['alice','robert'].map(id=>f.contacts.find(c=>c.external_person_id===id));

  // 1. Buyers: the saved buyer list offers one campaign for all of them.
  await page.evaluate(()=>LeadIntelCustomerNavigation.openModule(5));await page.locator('#continue-company-buyers').click();
  const entry=page.locator('#email-campaign-buyers-entry');await entry.waitFor();assert.match(await entry.textContent(),/Email all 2 saved buyers at 1 company/);
  for(const width of [1440,390]){await page.setViewportSize({width,height:1000});await entry.scrollIntoViewIfNeeded();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'buyers entry fits '+width);await entry.screenshot({path:path.join(dir,'buyers-entry-'+width+'.png')});}
  await page.setViewportSize({width:1440,height:1100});
  await entry.locator('[data-campaign-action="buyers-campaign"]').click();await page.waitForFunction(()=>document.querySelector('#step-6.active'));
  await page.waitForFunction(()=>LeadIntelEmailCampaignUI.active()?.members.length===2);assert.deepEqual((await ui()).members.map(m=>m.contactId).sort(),[alice.id,robert.id].sort());

  // 2. Writer: one template; Prepare saves it and tailors a separate email per person.
  const prepare=page.locator('#email-campaign-messages [data-campaign-action="prepare"]');assert.equal(await prepare.isDisabled(),true,'an empty template cannot be prepared');
  await page.locator('#email-campaign-messages [data-campaign-field="subject"]').fill('{{buyerCompany}} production flow');
  await page.locator('#email-campaign-messages [data-campaign-field="body"]').fill('Hi {{firstName}},\n\nWe help manufacturers like {{buyerCompany}} simplify production flow. Would a short call next week be useful?\n\nBest regards,\n{{sender}}');
  assert.equal(await prepare.isDisabled(),false,'typing the template enables Prepare without a separate Save');assert.match(await prepare.textContent(),/all 2 recipients/);
  await prepare.click();await page.waitForFunction(()=>LeadIntelEmailCampaignUI.active()?.members.every(m=>m.draft));
  const drafts=(await ui()).members;assert.match(drafts.find(m=>m.contactId===alice.id).draft.message,/^Hi Alice,/);assert.match(drafts.find(m=>m.contactId===robert.id).draft.message,/^Hi Robert,/);
  await page.screenshot({path:path.join(dir,'writer-prepared.png'),fullPage:true});

  // 3. Approve one person from their own card (no page-level checkbox), then all the rest.
  await page.locator('[data-member="'+robert.id+'"] > summary').click();await page.locator('[data-member="'+robert.id+'"] [data-campaign-action="approve"]').click();
  await page.waitForFunction(id=>LeadIntelEmailCampaignUI.active()?.members.find(m=>m.contactId===id)?.approvedAt,robert.id);
  const approveAll=page.locator('#email-campaign-messages [data-campaign-action="approve-all"]');assert.match(await approveAll.textContent(),/Approve the prepared draft/);
  await page.locator('[data-campaign-reviewed]').check();await approveAll.click();await page.waitForFunction(()=>LeadIntelEmailCampaignUI.active()?.members.every(m=>m.approvedAt));
  assert.equal(f.providerRequests.length,0,'approval never sends');
  await page.locator('#email-campaign-messages [data-campaign-action="delivery"]').click();await page.waitForFunction(()=>document.querySelector('#step-7.active'));
  const delivery=page.locator('#email-campaign-delivery');await delivery.waitFor({state:'visible'});assert.match(await delivery.locator('.ec-delivery-summary').textContent(),/2 emails ready to send/);
  for(const width of [1440,390]){await page.setViewportSize({width,height:1000});await delivery.scrollIntoViewIfNeeded();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'delivery fits '+width);await delivery.screenshot({path:path.join(dir,'delivery-ready-'+width+'.png')});}
  await page.setViewportSize({width:1440,height:1100});

  // 4. One by one: Robert first. Declining sends nothing; the confirmation names the exact recipient.
  const robertSend=delivery.locator('[data-delivery-member="'+robert.id+'"] [data-campaign-action="send"]'),aliceSend=delivery.locator('[data-delivery-member="'+alice.id+'"] [data-campaign-action="send"]');
  await robertSend.click();await page.locator('[data-li-confirm] [data-li-cancel]').click();await page.waitForFunction(()=>/Nothing was sent/.test(document.querySelector('#email-campaign-delivery [role=status]').textContent));assert.equal(f.providerRequests.length,0);
  await robertSend.click();await accept(/Send the approved email to Robert Lund \(robert@forge\.example\) now from Gmail/);
  await page.waitForFunction(id=>LeadIntelEmailCampaignUI.active()?.members.find(m=>m.contactId===id)?.sentAt,robert.id);
  assert.equal(f.providerRequests.length,1);assert.match(f.providerRequests[0].mime,/To: robert@forge\.example/);assert.match(f.providerRequests[0].textBody||f.providerRequests[0].mime,/Hi Robert/);
  // Regression: the answer used to be read inside the delivery lease, so the page said "in progress" and locked every other Send until a manual refresh.
  assert.equal((await ui()).deliveryRecovery,null);assert.doesNotMatch(await delivery.textContent(),/delivery is in progress/);
  assert.equal(await robertSend.isDisabled(),true);assert.equal((await robertSend.textContent()).trim(),'Sent');assert.equal(await aliceSend.isDisabled(),false,'the next person can be sent without a refresh');
  await delivery.screenshot({path:path.join(dir,'delivery-after-one.png')});

  // 5. Send all: the remaining approved email goes out; the one already sent is not repeated.
  const sendAll=delivery.locator('[data-campaign-action="send-all"]');assert.match(await sendAll.textContent(),/Send the approved email now/);
  await sendAll.click();await accept(/Send 1 approved email now from Gmail/);
  await page.waitForFunction(()=>LeadIntelEmailCampaignUI.active()?.members.every(m=>m.sentAt));
  assert.equal(f.providerRequests.length,2);assert.match(f.providerRequests[1].mime,/To: alice@forge\.example/);assert.match(f.providerRequests[1].textBody||f.providerRequests[1].mime,/Hi Alice/);
  assert.match(await delivery.locator('.ec-delivery-summary').textContent(),/0 emails ready to send · 2 sent/);assert.equal(await sendAll.isDisabled(),true);assert.match(await sendAll.textContent(),/All approved emails sent/);
  await delivery.locator('[data-campaign-action="reload"]').click();await page.waitForTimeout(800);
  assert.equal(f.providerRequests.length,2,'refreshing never repeats a submission');assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM gmail_messages').get().n,2);assert.equal(errors.length,0,errors.join('\n'));
  await delivery.screenshot({path:path.join(dir,'delivery-final.png')});
 }catch(error){if(page&&!page.isClosed()){await page.screenshot({path:path.join(dir,'failure.png'),fullPage:true}).catch(()=>{});}throw error;}
 finally{await browser.close();await f?.close();}
});
