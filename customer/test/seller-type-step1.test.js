const test=require('node:test'),assert=require('node:assert/strict');
// Owner rule 23 Dec 2026: any setup tailored to a kind of customer starts in the first step. This runs the Step 1
// seller-type control in a signed-in browser with the real stylesheet: the proposal must stay invisible until a
// type is chosen, must change nothing until "Use this" is pressed, and the accepted route must be saved.
test('Step 1 seller type proposes a route that is used only after the user accepts it',{timeout:90000},async t=>{
  if(!process.execArgv.some(a=>a.includes('register-wasm-loader'))){t.skip('The required authenticated browser job runs this SQL test with the WASM loader.');return;}
  const {journeyFixture,loadPlaywright,sessionToken}=await import('../../backend/test/step5-journey-fixture.mjs');
  const {chromium}=await loadPlaywright(),f=await journeyFixture({durableJobs:true}),browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
  let context;
  try{
    context=await browser.newContext({viewport:{width:1440,height:1100}});
    await context.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort());
    await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(f.origin+'/customer/');
    await page.waitForFunction(()=>window.LeadIntelServerBridge?.ready&&window.LeadIntelDiscoveryUI&&typeof discovery!=='undefined'&&discovery,null,{timeout:25000});
    await page.waitForLoadState('networkidle');
    await page.locator('.steps [data-workflow-stage="1"] strong').click();
    const display=id=>page.evaluate(i=>getComputedStyle(document.getElementById(i)).display,id);
    const market=()=>page.evaluate(()=>{const market=JSON.parse(localStorage.getItem('leadintel_customer_v2_state')).market;return JSON.parse(JSON.stringify({sellerType:market.sellerType,salesRoute:market.salesRoute,partnerKinds:market.partnerKinds}));});
    await page.locator('#setup-seller-type').waitFor();
    assert.equal(await page.locator('#setup-seller-type').inputValue(),'');
    assert.equal(await display('sales-route-suggestion'),'none','no proposal before a seller type is chosen');
    assert.equal(await display('setup-partner-kinds'),'none');
    await page.locator('#setup-seller-type').selectOption('producer');
    await page.waitForFunction(()=>document.getElementById('sales-route-status').textContent==='Saved.');
    assert.notEqual(await display('sales-route-suggestion'),'none');
    assert.match(await page.locator('#sales-route-suggestion span').textContent(),/Suggestion: Both \(Importer or distributor, Wholesaler\)/);
    assert.deepEqual(await market(),{sellerType:'producer'},'choosing the type sets no route');
    assert.equal(await display('setup-partner-kinds'),'none');
    await page.locator('#use-sales-route-suggestion').click();
    await page.waitForFunction(()=>document.getElementById('sales-route-status').textContent==='Used for new research in this workflow.');
    assert.deepEqual(await market(),{sellerType:'producer',salesRoute:'both',partnerKinds:['distributor','wholesaler']});
    assert.equal(await display('sales-route-suggestion'),'none','the proposal leaves once a route is chosen');
    assert.equal(await display('setup-partner-kinds'),'grid');
    const saved=(await f.getState()).payload.main.market;
    assert.equal(saved.sellerType,'producer');assert.equal(saved.salesRoute,'both');assert.deepEqual(saved.partnerKinds,['distributor','wholesaler']);
    assert.deepEqual(errors,[]);
  }finally{await context?.close();await browser.close();await f.close();}
});
