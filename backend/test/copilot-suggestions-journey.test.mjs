import test from 'node:test';
import assert from 'node:assert/strict';
import {access} from 'node:fs/promises';
import {journeyFixture,loadPlaywright,workspaceId,sessionToken} from './step5-journey-fixture.mjs';
import app from '../src/app.js';

test('pilot owner sees one verified-fix notification after reload; other workspaces cannot fetch it',{timeout:60000},async t=>{
  const executablePath=process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium';
  try{await access(executablePath);await loadPlaywright();}catch(e){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw e;t.skip('Chromium unavailable');return;}
  const f=await journeyFixture(),{chromium}=await loadPlaywright();
  let browser,context;
  const sha='a'.repeat(40);
  Object.assign(f.env,{PLATFORM_ADMIN_EMAILS:'owner@example.test',SUGGESTIONS_PILOT_WORKSPACE_ID:workspaceId,SUGGESTIONS_PILOT_EMAIL:'owner@example.test',BACKEND_RELEASE_SHA:sha});
  try{
    browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
    context=await browser.newContext({viewport:{width:980,height:850}});
    await context.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort());
    await context.addInitScript(()=>{
      const original=window.fetch.bind(window);
      window.fetch=(input,init)=>{
        const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.origin);
        if(url.hostname==='leadintel-api.edgars-7e7.workers.dev')return original(url.pathname+url.search,init);
        return original(input,init);
      };
    });
    await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);
    const now=Date.now();
    const noop=async()=>{};
    async function tick(time){
      const waits=[];
      const jobs=Object.fromEntries(['runSavedFlows','runApprovedWorkflows','pollConversations','enrollConversationWorkflows','runConversationPlans','pollOutreachReplies','runOutreachAutomation','runDueMarketMonitoring','runDueSourceHealthChecks'].map(key=>[key,noop]));
      await app.scheduled({cron:'0 * * * *',scheduledTime:time},f.env,{waitUntil:promise=>waits.push(promise)},jobs);
      await Promise.all(waits);
    }
    f.DB.raw.prepare("INSERT INTO research_runs(id,workspace_id,idempotency_key,status,deadline_at) VALUES('fixture-suggestion',?,'isolated','running',?)").run(workspaceId,new Date(now-3600000).toISOString());
    await tick(now);
    const page=await context.newPage(),errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    const tab=page.getByRole('tab',{name:/Suggestions/}),card=page.locator('.leadintel-advice-card');
    const waitReady=()=>page.waitForFunction(()=>window.LeadIntelServerBridge?.ready&&document.querySelector('[data-copilot-badge]')?.getAttribute('title')?.includes('1 unread suggestion'));
    async function open(){await page.locator('#leadintel-copilot-entry').click();await tab.click();}
    await page.goto(f.origin+'/customer/');
    await waitReady();await open();
    assert.match(await card.innerText(),/Investigating.*Research has stalled/s);
    await card.getByRole('button',{name:'Mark as read'}).click();
    await page.waitForFunction(()=>!document.querySelector('[data-copilot-badge]').title.includes('unread suggestion'));
    assert.equal(await card.count(),1);
    await card.getByText('Record issue progress',{exact:true}).click();
    await card.getByRole('combobox',{name:'Issue status'}).selectOption('awaiting_verification');
    await card.getByRole('button',{name:'Save status'}).click();
    await card.getByText('Awaiting verification',{exact:true}).waitFor();
    f.DB.raw.exec("UPDATE research_runs SET status='completed' WHERE id='fixture-suggestion'");
    await tick(now+60000);
    // Reopen the inbox to read the new signal state without changing the card.
    await page.getByRole('tab',{name:'Ask',exact:true}).click();
    await Promise.all([page.waitForResponse(r=>r.url().includes('/api/copilot/suggestions')&&r.status()===200),tab.click()]);
    await card.locator('option[value=fixed]').waitFor({state:'attached'});
    await card.getByText('Record issue progress',{exact:true}).click();
    await card.locator('option[value=fixed]').waitFor({state:'attached'});
    await card.getByRole('combobox',{name:'Issue status'}).selectOption('fixed');
    await card.getByLabel('Release SHA').fill(sha);
    await card.getByLabel('Release proof run ID').fill('12345');
    await card.getByLabel('Affected workflow recheck').fill('Confirmed the fixture research run completed and remained complete after reopening.');
    await card.getByRole('button',{name:'Save status'}).click();
    await card.getByText('Fixed',{exact:true}).waitFor();
    await waitReady();
    await page.reload();await waitReady();await open();
    assert.equal(await card.count(),1);
    assert.match(await card.innerText(),/Fixed.*Confirmed the fixture research run/s);
    assert.equal(await card.getByRole('link',{name:'Release verification'}).getAttribute('href'),'https://github.com/CCGEDGARS/leadintel/actions/runs/12345');
    await card.getByRole('button',{name:'Mark as read'}).click();
    await page.waitForFunction(()=>!document.querySelector('[data-copilot-badge]').title.includes('unread suggestion'));
    await tick(now+120000);
    const mine=await page.request.get(f.origin+'/api/copilot/suggestions?workspace_id='+workspaceId);
    assert.equal((await mine.json()).unread,0);
    const other=await page.request.get(f.origin+'/api/copilot/suggestions?workspace_id=storage-w2');
    assert.equal(other.status(),404);
    assert.deepEqual(errors,[]);
    assert.deepEqual(f.providerCalls,[]);
    const ambientLanguageSources=new Set(['www.isof.se','svenska.se','en.bab.la','europa.eu']);
    assert.ok(f.externalCalls.every(call=>call.method==='GET'&&ambientLanguageSources.has(new URL(call.url).hostname)), 'no provider or other external work; fixture blocks unrelated page-boot language source reads');
  }finally{await context?.close();await browser?.close();await f.close();}
});
