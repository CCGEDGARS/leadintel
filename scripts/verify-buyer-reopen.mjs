import assert from 'node:assert/strict';
import {journeyFixture,loadPlaywright,workspaceId,sessionToken} from '../backend/test/step5-journey-fixture.mjs';
import {putCustomerState} from '../backend/src/customer-state.js';

// A signed-in, read-only reopen. Hold actual empty GET responses while the
// buyer panel mounts. Then let them settle at different times like a slow CRM.
export async function verifyBuyerReopen(){
 const f=await journeyFixture();
 let browser;
 try{
  const {payload,version}=await f.getState();
  const seed=payload.discovery.selectedProspects[0];
  const count=10;
  payload.main.savedNotes='Archived material. '.repeat(24000);
  for(let i=1;i<count;i++){
   const domain='workshop'+i+'.example',company='Workshop '+i;
   const people=Array.from({length:10},(_,k)=>({id:i+'-'+k,name:'Person '+String.fromCharCode(65+k)+'son',title:'Head of Procurement',organization:company,kept:true,identityStatus:'verified',nameVerification:'verified'}));
   payload.discovery.selectedProspects.push({domain,company,people,buyerRoles:seed.buyerRoles,buyerSearchMode:'user_selected_target',qualified:true,
    evidence:[{url:'https://'+domain+'/team',text:'Published team directory. '.repeat(300)}]});
  }
  await putCustomerState(f.env,{workspaceId,userId:'storage-owner',expectedVersion:version,payload});
  const {chromium}=await loadPlaywright();
  browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
  const context=await browser.newContext();
  await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);
  const page=await context.newPage(),errors=[],pending=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.text().startsWith('LeadIntel startup: companies render'))console.log(m.text());});
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.origin!==f.origin)return route.abort();
   if(url.pathname==='/api/buyers/research'&&route.request().method()==='GET'){
    const response=await route.fetch();
    pending.push({url,release:()=>route.fulfill({response})});
    return;
   }
   await route.continue();
  });
  await page.addInitScript(()=>{
   window.timings={};
   document.addEventListener('DOMContentLoaded',()=>{
    for(const name of ['renderAll','mainState','loadMeta','saveMeta','saveDiscovery','fingerprint','discoveryOperationContext','renderPipeline','renderStatus','renderCandidates','renderSearchPreferences','renderSelectedProspects','readyBuyerCount','verifiedBuyerEmail','qualificationAssessment','renderSelectedEmailBuyer','syncStrategyFingerprint','renderTargetList','refreshResearchBriefViews']){
     const original=window[name];
     if(!original)continue;
     window[name]=function(...args){
      const metric=window.timings[name]??={calls:0,ms:0};metric.calls++;
      if(name==='renderAll'||name==='saveDiscovery')console.info('Reopen trace',name,new Error().stack.split('\n').slice(2,5).map(x=>x.trim().split(' (')[0].split('?')[0]).join('/'));
      const started=performance.now();
      try{return original.apply(this,args);}finally{metric.ms+=Math.round((performance.now()-started)*10)/10;}
     };
    }
   },{once:true});
  });
  page.on('console',m=>{if(m.text().startsWith('Reopen trace'))console.log(m.text());});
  await page.goto(f.origin+'/customer/?startup_trace=1',{waitUntil:'domcontentloaded'});
  const card=page.locator('[data-buyer-company-expanded="true"]').first();
  await card.waitFor({timeout:30000});
  const until=Date.now()+5000;
  while(pending.length<count&&Date.now()<until)await new Promise(r=>setTimeout(r,50));
  console.log('Reopen setup',JSON.stringify({pending:pending.length,errors,timings:await page.evaluate(()=>window.timings)}));
  await page.evaluate(()=>{window.originalBuyer=document.querySelector('[data-buyer-company-expanded="true"]');window.timings={};});
  const start=f.calls.length;
  for(let n=0;n<3;n++){
   await Promise.all(pending.filter((p,i)=>i%3===n).map(p=>p.release()));
   await page.waitForTimeout(420);
  }
  await page.evaluate(()=>{for(let n=0;n<3;n++)window.dispatchEvent(new CustomEvent('leadintel:server-synced'));});
  await page.waitForTimeout(500);
  const metrics=await page.evaluate(()=>({timings:window.timings,retained:window.originalBuyer.isConnected}));
  const writes=f.calls.slice(start).filter(x=>x.method==='PUT'&&x.path==='/api/customer/state').length;
  console.log('Reopen result',JSON.stringify({metrics,writes,errors}));
  assert.deepEqual(errors,[]);
  assert.equal(f.providerCalls.length,0);
  assert.equal(f.externalCalls.length,0);
  assert.equal(pending.length,count);
  assert.equal((await f.getState()).payload.discovery.selectedProspects.length,count);
 }finally{await browser?.close();await f.close();}
}
