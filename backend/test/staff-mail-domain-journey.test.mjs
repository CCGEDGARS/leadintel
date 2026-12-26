import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import {step7Fixture} from './step7-journey-fixture.mjs';
import {encryptSecret,importAesKey} from '../src/oauth.js';
import {loadPlaywright,sessionToken} from './step5-journey-fixture.mjs';
import {recordMarketMap} from '../src/company-market-map.js';
import {runStaffPages} from '../src/company-staff-pages.js';
const require=createRequire(import.meta.url),D=require('../../customer/discovery-engine.js'),Market={...require('../../customer/market-engine.js')},Lookalike=require('../../customer/lookalike-discovery.js'),Profile=require('../../customer/profile-engine.js'),Strategy=require('../../customer/strategy-integrity.js');
// Edgars, 26 Dec 2026: a staff address on the company's second mail domain may be written to "when two cards prove
// it". This walks the real page: Buyers, the contact save, Messages and the unsent Delivery, after a fresh reopen.
// The company, the people, the addresses and the numbers are invented.
const reviewedDraft={subject:'Robert — staff page address review',message:'Hello Robert,\n\nThis is our reviewed message for your team.\n\nWould you be open to a 20-minute Zoom call?\nhttps://calendly.com/fixture/intro\n\nBest regards,\nRobin Lane'};
const teamUrl='https://forge.example/team',address='robert@forge-post.example',filler='We build steel halls across the country with our own fitters and welders. ';
const card=(name,title,local)=>`### ${name}\n\n${title}\n\nPhone: [+46 70 111 22 33](tel:+46701112233)\n\nMail: [${local}@forge-post.example](mailto:${local}@forge-post.example)`;
const teamPage=`# Team\n\n${[card('Robert Lund','Head of Procurement','robert'),card('Alice Berg','Managing Director','alice'),card('Nils Holt','Production Manager','nils')].join('\n\n')}\n\n${filler}`;
const reader=async url=>{const u=new URL(url),path=u.pathname.replace(/\/$/,'');if(u.hostname!=='forge.example'||!['','/team'].includes(path))throw Object.assign(new Error('HTTP 404'),{status:404});
 const actual='https://forge.example'+(path||'/');return {data:{url:actual,markdown:path?teamPage:`# Forge Industries\n${filler}\n[Team](${teamUrl})`,links:path?[]:[teamUrl],metadata:{sourceURL:actual,source:'direct-fallback'}}};};

test('a staff address on the proven second mail domain travels through Buyers, the contact save, approval and unsent Delivery',{timeout:120000},async t=>{
 let chromium;try{({chromium}=await loadPlaywright());await fs.access(process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium');}catch(error){if(process.env.LEADINTEL_REQUIRE_BROWSER==='true')throw error;t.skip('Chromium unavailable; required in buyer evidence CI.');return;}
 const f=await step7Fixture({activated:true,connected:false,additionalFetch:async(input,options={})=>{if(new URL(typeof input==='string'?input:input.url).hostname!=='api.openai.com')return;const body=JSON.parse(options.body),data=JSON.parse(body.input||'{}');return Response.json({output_text:JSON.stringify(body.tools?{results:[]}:data.sources||data),...(body.tools?{output:[{type:'web_search_call',status:'completed',action:{sources:[]}}]}:{}),usage:{input_tokens:10,output_tokens:20}});}}),browser=await chromium.launch({executablePath:process.env.LEADINTEL_CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']}),errors=[];let page;
 try{
  const saved=await f.getState(),candidate=saved.payload.discovery.selectedProspects[0],person=candidate.people.find(p=>p.id==='robert'),workspaceId=f.DB.raw.prepare("SELECT workspace_id w FROM crm_contacts WHERE external_person_id='robert'").get().w,now=Date.now();
  f.DB.raw.prepare('INSERT INTO workspace_ai_integrations(workspace_id,provider,encrypted_api_key,key_hint,model,active) VALUES(?,?,?,?,?,1)').run(workspaceId,'openai',await encryptSecret('listing-fixture-key',await importAesKey(f.env.OAUTH_TOKEN_ENCRYPTION_KEY)),'fixture','gpt-6.1-sol');
  // The server keeps its own copy of the staff page; the proof is read from that copy, never from the browser.
  f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json,updated_at) VALUES('staff-l1',?,(SELECT user_id FROM workspace_members WHERE workspace_id=? LIMIT 1),'x','complete','{}','{}',datetime('now'))").run(workspaceId,workspaceId);
  await recordMarketMap(f.env,workspaceId,'staff-l1',{name:'L',markets:[candidate.market||'Sweden'],profiles:[{id:'icp-core'}]},{seen:[],reviews:[],results:[{domain:'forge.example',company:candidate.company,score:85,checkedAt:new Date(now-864e5).toISOString()}]});
  assert.equal((await runStaffPages(f.env,{now,robots:async()=>'',readFree:reader})).read,1);
  require('../../customer/opportunity-led-icp.js').install(Market);
  const main=saved.payload.main,generated=main.profile.recommendedSignals?.length?main.profile.recommendedSignals:globalThis.LeadIntelCompanyBrain?.recommendSignals?.({profile:main.profile,answers:main.answers})||Profile.recommendedSignalsForProfile(main.profile)||[];
  main.profile.recommendedSignals=generated;main.market.signals=Market.normalizeSignals(generated,main.market.signals,main.market.deletedSignalIds);
  if(!main.market.opportunities.length)main.market.opportunities=Market.buildMarketOpportunities(main.profile,main.market.icps,main.market.signals,[],'en');
  main.market=Market.localizeGeneratedState(main.market,main.profile,'en');main.market.icps=Lookalike.syncReferenceLookalikeIcp(main.market.icps,main.profile,null,'en');main.market.strategyApproved=true;main.market.strategyApproval=Strategy.approval(main);
  // The buyer as the staff reader leaves him: no address on the website domain, the card's own address as a listing.
  const inventory=JSON.parse(JSON.stringify(D.officialCompanyContactInventory([{url:teamUrl,markdown:teamPage,sourceRead:true,metadata:{sourceURL:teamUrl},extractedAt:new Date(now).toISOString()}],candidate))),staff=inventory.contacts,own=staff.find(row=>row.name==='Robert Lund');
  assert.equal(staff.length,3);assert.equal(D.staffMailDomain(candidate,staff),'forge-post.example');
  for(const key of ['publicEmail','publicEmailUrl','publicEmailEvidence','publicEmailSourceCheck','email','emailStatus'])delete person[key];
  Object.assign(person,{title:own.title,companyChannels:own.companyChannels,emailResearch:{status:'partial',searches:4,failed:1}});
  candidate.buyerDiscovery={...(candidate.buyerDiscovery||{}),officialContactInventory:inventory};
  // The fixture's earlier life with a website-domain address (the pipeline copy and an approved draft) is removed:
  // a company whose staff write from another domain never had one.
  for(const row of saved.payload.discovery.pipeline||[])if(row.domain===candidate.domain)Object.assign(row,{people:JSON.parse(JSON.stringify(candidate.people)),buyerDiscovery:JSON.parse(JSON.stringify(candidate.buyerDiscovery))});
  saved.payload.outreach.items=[];
  f.DB.raw.prepare("UPDATE crm_contacts SET work_email=NULL,normalized_email=NULL,email_status=NULL,verification_provider=NULL,verified_at=NULL,public_email_url=NULL WHERE external_person_id='robert'").run();
  saved.payload.main.step=5;Object.assign(saved.payload.meta.discovery,{activeJourneyStage:5,visibleStep:5,activeBuyerCompanyDomain:candidate.domain});delete saved.payload.meta.discovery.scriptBuyer;
  await f.replace(saved.payload,saved.version);
  async function open(){const context=await browser.newContext({viewport:{width:1440,height:1100}});await context.route('**/*',route=>new URL(route.request().url()).origin===f.origin?route.continue():route.abort());await context.addCookies([{name:'leadintel_session',value:sessionToken,url:f.origin}]);const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));await page.goto(f.origin+'/customer/');await page.waitForFunction(()=>window.LeadIntelServerBridge?.ready);return page;}
  page=await open();await page.locator('[data-workflow-stage="5"] strong').click();await page.locator('#step-5.active').waitFor();
  const proceed=page.locator('[data-keep-buyer][data-person-id="robert"]');await proceed.waitFor();
  await proceed.click();await page.waitForFunction(()=>JSON.parse(localStorage.getItem('leadintel_customer_v2_discovery_meta')||'{}').selectedEmailBuyer?.personId==='robert');
  const contact=f.DB.raw.prepare("SELECT * FROM crm_contacts WHERE external_person_id='robert' AND archived_at IS NULL").get();
  assert.equal(contact.work_email,address);assert.equal(contact.email_status,'public_listed');assert.equal(contact.source,'public_listing');assert.equal(contact.public_email_url,teamUrl);assert.equal(contact.verification_provider,'staff-page:'+address);assert.ok(contact.verified_at);
  await page.locator('#step-6.active').waitFor();await page.waitForFunction(()=>document.getElementById('message-recipient')?.textContent==='Robert Lund');
  assert.equal(await page.evaluate(()=>LeadIntelWorkspacePersistence.saveWorkspace()),true);
  await page.context().close();page=await open();await page.locator('#step-6.active').waitFor();await page.waitForFunction(()=>document.getElementById('message-recipient')?.textContent==='Robert Lund');
  await page.locator('[data-writing-style="professional"]').click();
  await page.waitForFunction(()=>document.getElementById('outreach-email-body')?.value?.trim()&&document.getElementById('mw-edit-message')?.disabled===false&&document.getElementById('mw-preparing-editor')?.hidden,null,{timeout:25000});
  await page.locator('#mw-edit-message').click();await page.locator('#outreach-email-subject').fill(reviewedDraft.subject);await page.locator('#outreach-email-body-rich').fill(reviewedDraft.message);await page.locator('#mw-save-message').click();await page.waitForFunction(()=>document.getElementById('mw-draft-badge')?.textContent==='Saved');
  assert.equal(await page.evaluate(()=>{const item=JSON.parse(localStorage.getItem('leadintel_customer_v2_outreach')||'{}').items.find(i=>i.selectedPersonId==='robert');return item.approved===false&&LeadIntelOutreach.buildApprovedSendPayload(item)===null;}),true,'the saved address and a working draft still need message approval');
  await page.locator('#mw-add-flow').click();await page.locator('#step-7.active').waitFor();await page.waitForFunction(value=>document.getElementById('delivery-recipient')?.value===value,address);
  assert.equal(await page.locator('#delivery-preview-subject').textContent(),reviewedDraft.subject);
  assert.equal(await page.evaluate(()=>LeadIntelWorkspacePersistence.saveWorkspace()),true);await page.context().close();page=await open();await page.locator('[data-workflow-stage="7"] strong').click();await page.locator('#step-7.active').waitFor();await page.waitForFunction(value=>document.getElementById('delivery-recipient')?.value===value,address);
  for(const table of ['gmail_messages','crm_enrichment_requests','outreach_automation_queue'])assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM '+table).get().n,0);assert.equal(f.providerRequests.length,0);assert.deepEqual(errors,[]);
  t.diagnostic(JSON.stringify({staffDomainAddressAccepted:true,serverProofFromSavedPage:true,messageApprovalRequired:true,exactRecipient:true,unsentDelivery:true,freshBrowserReopen:true,paidLookups:0,outboundMessages:0}));
 }catch(error){if(page&&!page.isClosed())t.diagnostic(JSON.stringify({active:await page.locator('.step-view.active').getAttribute('id').catch(()=>''),toast:await page.locator('#toast').textContent().catch(()=>''),card:(await page.locator('[data-person-id="robert"]').first().locator('..').locator('..').textContent().catch(()=>'')).slice(0,400),contact:f.DB.raw.prepare("SELECT work_email,email_status,source,verification_provider,public_email_url FROM crm_contacts WHERE external_person_id='robert'").all(),errors}));throw error;}
 finally{await browser.close();await f.close();}
});
