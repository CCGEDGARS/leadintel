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
  // Wait for real CRM hydration and any initial autosave before measuring
  // late reads. Observe the existing render trace without replacing renderers.
  await page.addInitScript(()=>{
   window.reopen={ready:false,dirty:0};
   window.addEventListener('leadintel:crm-refreshed',()=>window.reopen.ready=true);
   window.addEventListener('leadintel:workspace-dirty',()=>window.reopen.dirty++);
  });
  const durations=[];
  page.on('console',message=>{
   const trace=/^LeadIntel startup: companies render (\d+) ms/.exec(message.text());
   if(trace)durations.push(Number(trace[1]));
  });
  await page.goto(f.origin+'/customer/?startup_trace=1',{waitUntil:'domcontentloaded'});
  const card=page.locator('[data-buyer-company-expanded="true"]').first();
  await card.waitFor({timeout:30000});
  await page.waitForFunction(()=>window.reopen.ready);
  const until=Date.now()+5000;
  while(pending.length<count&&Date.now()<until)await new Promise(r=>setTimeout(r,50));
  assert.equal(pending.length,count);
  assert.equal(new Set(pending.map(p=>p.url.searchParams.get('domain'))).size,count);
  // Cross the normal 2.2 s workspace debounce and let the initial jobs settle.
  await page.waitForTimeout(3200);
  assert.ok(durations.length>0,'render trace must be enabled');
  const before=durations.length,initial=await f.getState(),start=f.calls.length;
  const original=await card.elementHandle();
  const dirty=await page.evaluate(()=>window.reopen.dirty);
  for(let n=0;n<3;n++){
   const group=pending.filter((p,i)=>i%3===n);
   await Promise.all(group.map(p=>p.release()));
   await page.waitForFunction(domains=>discovery.selectedProspects.every(row=>
    !domains.includes(row.domain)||!window.LeadIntelBuyerResearchJobs.isObserving(row)
   ),group.map(p=>p.url.searchParams.get('domain')));
   // Each group must settle outside the 250 ms redraw window.
   await page.waitForTimeout(420);
  }
  await page.evaluate(()=>{for(let n=0;n<3;n++)window.dispatchEvent(new CustomEvent('leadintel:server-synced'));});
  await page.waitForTimeout(2500);
  const current=await f.getState();
  const result={
   companies:count,initialRenderMs:durations.slice(0,before),lateRenderMs:durations.slice(before),
   retained:await original.evaluate(node=>node.isConnected),
   dirtyEvents:await page.evaluate(()=>window.reopen.dirty)-dirty,
   writes:f.calls.slice(start).filter(x=>x.method==='PUT'&&x.path==='/api/customer/state').length,
   blockedOrSimulatedHosts:[...new Set(f.externalCalls.map(x=>new URL(x.url).hostname))]
  };
  console.log('Reopen result',JSON.stringify(result));
  assert.deepEqual(errors,[]);
  assert.equal(f.providerCalls.length,0);
  // Only the two Swedish language reference hosts intercepted at startup
  // are expected here. The fixture blocks both without sending a request.
  assert.deepEqual(result.blockedOrSimulatedHosts.filter(host=>!['www.isof.se','svenska.se'].includes(host)),[]);
  assert.equal(f.calls.filter(x=>x.path.startsWith('/api/buyers/research')&&x.method!=='GET').length,0);
  assert.deepEqual(result.lateRenderMs,[]);
  assert.equal(result.retained,true);
  assert.equal(result.dirtyEvents,0);
  assert.equal(result.writes,0);
  assert.equal(current.version,initial.version);
  assert.equal(current.payload.discovery.selectedProspects.length,count);
  assert.deepEqual(current.payload.discovery.selectedProspects,initial.payload.discovery.selectedProspects);
  assert.equal(current.payload.discovery.selectedProspects[0].people[0].id,seed.people[0].id);
 }finally{await browser?.close();await f.close();}
}
