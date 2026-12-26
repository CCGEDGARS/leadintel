const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
// The website scan looks Danish companies up in the CVR register (16 Dec 2026); tests answer it as 'not found' unless they set registerFacts.
const registerCall=options=>{try{return JSON.parse(options?.body||'{}').action==='register-facts';}catch{return false;}};
const registerReply=options=>({ok:true,json:async()=>({facts:globalThis.registerFacts?.(JSON.parse(options.body))||{status:'not_found',registry:'DK-CVR'}})});
const wait=()=>new Promise(r=>setTimeout(r,15));
test('approval return opens the real monitoring wrapper without starting a scan',async()=>{
 const w=runtime();await wait();let requests=0,opened=0;w.fetch=async()=>{requests++;throw Error('No research expected');};w.addEventListener('leadintel:monitoring-opened',()=>opened++);
 assert.equal(w.LeadIntelWebsiteScanUI.openMonitoring(),true);assert.equal(w.document.getElementById('website-scanning-workspace').hidden,false);assert.equal(w.document.getElementById('website-scanning-monitor').hidden,false);assert.equal(w.document.getElementById('monitoring-settings').hidden,false);assert.equal(requests,0);assert.equal(opened,1);w.close();
});
test('returning to monitoring announces visibility even when its settings were already open',async()=>{
 const w=runtime();await wait();let shown=0;w.addEventListener('leadintel:monitoring-opened',()=>shown++);
 w.document.querySelector('#website-scanning-open').click();w.document.querySelector('[data-scan-mode="monitor"]').click();
 w.document.querySelector('[data-scan-mode="find"]').click();w.document.querySelector('[data-scan-mode="monitor"]').click();
 assert.equal(shown,2);w.close();
});
function runtime(){const w=new JSDOM('<section id="step-2"><section data-reference-intelligence-card></section><section id="campaign-planning-host"><details id="event-campaign-panel"></details><details id="email-campaign-panel"></details></section><div class="stage-next-action"></div></section><section id="step-4"><section id="monitoring-panel"><div class="monitoring-card-head"><button id="toggle-monitoring-settings"></button><span id="monitoring-summary-status">Off</span></div><div id="monitoring-settings" hidden><button id="close-monitoring-settings"></button></div></section></section>',{url:'https://app.example',runScripts:'outside-only'}).window;w.LeadIntelWebsiteScanning=require('../website-scanning.js');w.LeadIntelWebsiteScanHandoff=require('../website-scanning-handoff.js');w.LeadIntelServerBridge={session:{authenticated:true,user:{id:'u'}},workspace:{id:'w'}};w.LeadIntelDialogs={confirm:async()=>true};w.document.querySelector('#toggle-monitoring-settings').onclick=()=>{w.document.querySelector('#monitoring-settings').hidden=false;};w.document.querySelector('#close-monitoring-settings').onclick=()=>{w.document.querySelector('#monitoring-settings').hidden=true;};w.fetch=async url=>({ok:true,json:async()=>url.includes('/websites/contacts')?{url:'https://list.example/top',rows:[{id:'alpha',name:'Alpha Tools',website:'https://alpha.example/',selected:true,sourceUrl:'https://list.example/top',quote:'Alpha Tools makes equipment for exporters.'}],notice:'Scanned the supplied page only.'}:{data:{markdown:'Alpha Tools makes equipment for exporters.',metadata:{title:'Alpha Tools'}}}});w.eval(fs.readFileSync(require.resolve('../website-scanning-ui.js'),'utf8').replace(/^import .*?;\s*/gm,''));w.document.dispatchEvent(new w.Event('DOMContentLoaded'));return w;}
test('card mounts below company intelligence, uses two modes and preserves monitoring controls',async()=>{const w=runtime();await wait();const d=w.document,card=d.querySelector('#website-scanning-card');assert.equal(d.querySelector('[data-reference-intelligence-card]').nextElementSibling,card);assert.equal(card.nextElementSibling.id,'campaign-planning-host');d.querySelector('#website-scanning-open').click();assert.equal(d.querySelector('#website-scanning-workspace').hidden,false);d.querySelector('[data-scan-mode="monitor"]').click();assert.equal(d.querySelector('#monitoring-panel').closest('#website-scanning-card'),card);assert.equal(d.querySelector('#monitoring-settings').hidden,false);d.querySelector('[data-scan-mode="find"]').click();assert.equal(d.querySelector('#website-scanning-results').hidden,false);w.close();});
test('scan persists grounded rows across remount; changing a checked website invalidates identity',async()=>{const w=runtime();await wait();const d=w.document;d.querySelector('#website-scanning-open').click();const input=d.querySelector('#website-scanning-url');input.value='https://list.example/top';input.dispatchEvent(new w.Event('input',{bubbles:true}));d.querySelector('[data-scan-action="scan"]').click();assert.equal(d.querySelector('[data-scan-action="scan"]').textContent,'Scanning website…');await wait();await wait();assert.match(d.querySelector('#website-scanning-status').textContent,/^Page scan complete\. 1 company found\./);assert.match(d.querySelector('#website-scanning-results').textContent,/Alpha Tools/);d.querySelector('[data-scan-action="save-scan"]').click();await wait();const state=JSON.parse(w.localStorage.getItem('leadintel_customer_v2_state'));assert.equal(state.websiteScans.items[0].rows.length,1);state.websiteScans.items[0].rows[0].identityStatus='verified';state.websiteScans.items[0].rows[0].identityUrl='https://alpha.example/';state.websiteScans.items[0].rows[0].deepPages=[{url:'https://alpha.example/services',text:'x'.repeat(300)}];state.websiteScans.items[0].rows[0].fitLinks=['https://alpha.example/services'];w.localStorage.setItem('leadintel_customer_v2_state',JSON.stringify(state));w.dispatchEvent(new w.CustomEvent('leadintel:workspace-changed'));await wait();d.querySelector('#website-scanning-open').click();const site=d.querySelector('[data-scan-website]');site.value='https://other.example';site.dispatchEvent(new w.Event('change',{bubbles:true}));const edited=JSON.parse(w.localStorage.getItem('leadintel_customer_v2_state')).websiteScans.items[0].rows[0];assert.equal(edited.identityStatus,'unchecked');assert.deepEqual(edited.deepPages,[],'identity edits drop deep fit evidence (Codex P2, 15 Dec 2026)');assert.deepEqual(edited.fitLinks,[]);w.close();});
test('background app normalization preserves saved scan results',()=>{const P=require('../profile-engine.js');const input={website:'https://seller.example',websiteScans:{version:1,activeId:'x',items:[{id:'x',rows:[]}]}};assert.deepEqual(P.normalizeSavedState(input).websiteScans,input.websiteScans);});
test('reference-card refresh preserves the approved scanner placement',async()=>{const w=runtime();await wait();const source=fs.readFileSync(require.resolve('../process-map.js'),'utf8');const start=source.indexOf('function ensureReferenceCustomerTool(){'),end=source.indexOf('function patchMarketLookalikeIsolation',start);w.eval(source.slice(start,end)+'\nensureReferenceCustomerTool();');const d=w.document;assert.equal(d.querySelector('[data-reference-intelligence-card]').nextElementSibling.id,'website-scanning-card');w.close();});
test('scan, website verification, CRM provenance and scan deletion work together without deleting companies',async()=>{
 const w=runtime(),saved=[],activities=[];w.LeadIntelServerBridge.saveCrmCompany=async body=>{saved.push(body);return {company:{id:'crm-alpha',lifecycle_status:'prospect'}};};w.LeadIntelServerBridge.recordCrmActivity=async(id,body)=>activities.push(body);
 const original=w.fetch;w.fetch=async(url,opts)=>url.includes('/scrape')&&JSON.parse(opts.body).url.includes('alpha.example')?{ok:true,json:async()=>({data:{metadata:{title:'Alpha Tools'},markdown:'Alpha Tools manufactures equipment for export companies.'}})}:original(url,opts);
 await wait();const d=w.document;d.querySelector('#website-scanning-open').click();const input=d.querySelector('#website-scanning-url');input.value='https://list.example/top';input.dispatchEvent(new w.Event('input',{bubbles:true}));d.querySelector('[data-scan-action="scan"]').click();await wait();await wait();d.querySelector('[data-scan-action="save-scan"]').click();await wait();d.querySelector('[data-scan-action="verify"]').click();await wait();await wait();assert.match(d.querySelector('#website-scanning-results').textContent,/Website checked/);d.querySelector('[data-scan-action="save"]').click();await wait();await wait();assert.equal(saved.length,1);assert.equal(activities[0].metadata.sourceUrl,'https://list.example/top');assert.match(d.querySelector('#website-scanning-status').textContent,/1 companies saved/);d.querySelector('[data-scan-action="delete"]').click();await wait();assert.equal(JSON.parse(w.localStorage.getItem('leadintel_customer_v2_state')).websiteScans.items.length,0);assert.equal(saved.length,1);w.close();
});
test('canceling a stalled scan releases controls and does not accept late results',async()=>{const w=runtime();await wait();let resolve;w.fetch=()=>new Promise(r=>{resolve=r;});const d=w.document;d.querySelector('#website-scanning-open').click();const input=d.querySelector('#website-scanning-url');input.value='https://list.example/top';input.dispatchEvent(new w.Event('input',{bubbles:true}));d.querySelector('[data-scan-action="scan"]').click();await wait();d.querySelector('[data-scan-action="cancel"]').click();await wait();assert.equal(d.querySelector('[data-scan-action="scan"]').disabled,false);assert.match(d.querySelector('#website-scanning-status').textContent,/canceled/);resolve({ok:true,json:async()=>({data:{markdown:'Late evidence'}})});await wait();assert.equal(w.LeadIntelWebsiteScanUI.active(),null);w.close();});
test('delete confirmation cannot remove a scan after switching workspaces',async()=>{const w=runtime();await wait();let confirm;w.LeadIntelDialogs.confirm=()=>new Promise(r=>confirm=r);w.localStorage.setItem('leadintel_customer_v2_state',JSON.stringify({websiteScans:{activeId:'a',items:[{id:'a',name:'Workspace A',url:'https://a.example',rows:[]}]}}));w.dispatchEvent(new w.CustomEvent('leadintel:workspace-changed'));w.document.querySelector('#website-scanning-open').click();w.document.querySelector('[data-scan-action="delete"]').click();w.LeadIntelServerBridge.workspace.id='w2';w.localStorage.setItem('leadintel_customer_v2_state',JSON.stringify({websiteScans:{activeId:'b',items:[{id:'b',name:'Workspace B',url:'https://b.example',rows:[]}]}}));w.dispatchEvent(new w.CustomEvent('leadintel:workspace-changed'));confirm(true);await wait();assert.equal(JSON.parse(w.localStorage.getItem('leadintel_customer_v2_state')).websiteScans.items[0].id,'b');w.close();});

// Exercise the real scan runner, CRM handoff and contact UI; only remote services are fixtures.
function contactJourney({verified=false,unresolved=false,stalled=false}={}){
 const w=runtime(),events=[];let release;
 const row={id:'scan-liljas',name:'Liljas Svets & Mekaniska AB',website:'https://www.liljassvets.se/',sourceUrl:'https://www.liljassvets.se/',quote:'Liljas Svets & Mekaniska AB erbjuder kompletta lösningar.',selected:true,identityStatus:verified?'verified':'unchecked',identityUrl:verified?'https://www.liljassvets.se/':''};
 w.localStorage.setItem('leadintel_customer_v2_state',JSON.stringify({websiteScans:{activeId:'scan',items:[{id:'scan',url:row.website,rows:[row]}]}}));
 w.LeadIntelWebsiteScanUI.refresh();
 w.LeadIntelServerBridge.saveCrmCompany=async body=>{events.push(['save',body]);return {company:{id:'crm-liljas',lifecycle_status:'prospect'}};};
 w.LeadIntelServerBridge.recordCrmActivity=async(id,body)=>{events.push(['activity',id,body]);return {ok:true};};
 const job={id:'contacts-liljas',companyId:'crm-liljas',company:row.name,domain:'liljassvets.se',status:'complete',revision:1,label:'Checked accessible sources',people:[],channels:[],routes:[],sources:[],gaps:[],coverage:{},counts:{discovered:0,checked:0,pending:0,reads:1}};
 const response=data=>({ok:true,json:async()=>data});
 w.fetch=async(url,options)=>{
  if(url.includes('/scrape')){events.push(['verify',JSON.parse(options.body).url]);if(stalled)await new Promise(r=>release=r);return response({data:{metadata:{title:unresolved?'Unrelated directory':row.name},markdown:unresolved?'No company evidence.':row.quote}});}
  if(url.includes('/api/websites/contacts')){if(options.method==='GET'){events.push(['get',url]);return response({job:null});}const body=JSON.parse(options.body);events.push(['research',body]);return response({job});}
  throw Error('Unexpected request '+url);
 };
 w.eval(fs.readFileSync(require.resolve('../website-contact-ui.js'),'utf8'));
  w.LeadIntelDiscoveryUI={openWebsiteBuyers(rows,host,current){assert.ok(current());events.push(['ranked',rows.map(r=>r.crmId)]);host.textContent=rows[0].name;host.hidden=false;}};
 return {w,events,release:()=>release?.()};
}
async function settled(w){for(let i=0;i<100;i++){await wait();if(!w.document.querySelector('[data-scan-action="buyers"]').disabled)return;}assert.fail('Find buyers did not settle');}

test('Find buyers verifies an unchecked company and hands the saved CRM identity to the inline ranked shortlist',async()=>{
 const {w,events}=contactJourney();try{
  await wait();w.document.querySelector('#website-scanning-open').click();w.document.querySelector('[data-scan-action="buyers"]').click();await settled(w);
  assert.deepEqual(events.map(e=>e[0]),['verify','save','activity','ranked']);
  assert.deepEqual(events.find(e=>e[0]==='ranked')[1],['crm-liljas']);
  assert.equal(events[2][2].metadata.identityUrl,'https://www.liljassvets.se/');
  assert.equal(w.document.querySelector('#website-buyer-results').hidden,false);
  assert.match(w.document.querySelector('#website-buyer-results').textContent,/Liljas Svets/);
  const saved=JSON.parse(w.localStorage.getItem('leadintel_customer_v2_state')).websiteScans.items[0].rows[0];
  assert.equal(saved.identityStatus,'verified');assert.equal(saved.crmId,'crm-liljas');
  w.LeadIntelWebsiteContacts.close();w.LeadIntelWebsiteScanUI.refresh();events.length=0;
  w.document.querySelector('[data-scan-action="buyers"]').click();await settled(w);
  assert.deepEqual(events.map(e=>e[0]),['save','activity','ranked']);
 }finally{w.LeadIntelWebsiteContacts.close();w.close();}
});
test('Find buyers preserves unresolved companies and explains why no CRM or research request can start',async()=>{
 const {w,events}=contactJourney({unresolved:true});try{
  await wait();w.document.querySelector('[data-scan-action="buyers"]').click();await settled(w);
  assert.deepEqual(events.map(e=>e[0]),['verify']);
  assert.equal(w.LeadIntelWebsiteScanUI.active().rows[0].identityStatus,'unresolved');
  assert.match(w.document.querySelector('#website-scanning-status').textContent,/contact research.*not started/i);
  assert.equal(w.document.querySelector('#website-contact-results'),null);
 }finally{w.close();}
});
test('canceling automatic verification prevents CRM save and research even if a late read succeeds',async()=>{
 const {w,events,release}=contactJourney({stalled:true});try{
  await wait();w.document.querySelector('[data-scan-action="buyers"]').click();await wait();
  assert.deepEqual(events.map(e=>e[0]),['verify']);
  w.document.querySelector('[data-scan-action="cancel"]').click();await settled(w);release();await wait();
  assert.equal(w.LeadIntelWebsiteScanUI.active().rows[0].identityStatus,'unchecked');assert.equal(events.length,1);
 }finally{release();w.close();}
});
test('switching workspace during automatic verification cannot save or start contact research',async()=>{
 const {w,events,release}=contactJourney({stalled:true});try{
  await wait();w.document.querySelector('[data-scan-action="buyers"]').click();await wait();
  assert.deepEqual(events.map(e=>e[0]),['verify']);
  w.LeadIntelServerBridge.workspace.id='other-workspace';w.localStorage.setItem('leadintel_customer_v2_state','{}');w.dispatchEvent(new w.CustomEvent('leadintel:workspace-changed'));
  release();await wait();assert.equal(events.length,1);assert.equal(w.LeadIntelWebsiteScanUI.active(),null);
 }finally{release();w.close();}
});
test('a failed CRM save after automatic verification keeps the checked scan retryable without starting research',async()=>{
 const {w,events}=contactJourney();try{
  w.LeadIntelServerBridge.saveCrmCompany=async()=>({ok:false,error:'CRM temporarily unavailable'});
  await wait();w.document.querySelector('[data-scan-action="buyers"]').click();await settled(w);
  assert.deepEqual(events.map(e=>e[0]),['verify']);assert.equal(w.LeadIntelWebsiteScanUI.active().rows[0].identityStatus,'verified');
  assert.match(w.document.querySelector('#website-scanning-status').textContent,/CRM temporarily unavailable/);
  assert.equal(w.document.querySelector('#website-contact-results'),null);
 }finally{w.close();}
});
test('a mixed selection retains completed checks and starts research after the unresolved row is deselected',async()=>{
 const {w,events}=contactJourney();try{
  await wait();const state=JSON.parse(w.localStorage.getItem('leadintel_customer_v2_state'));
  state.websiteScans.items[0].rows.push({...state.websiteScans.items[0].rows[0],id:'unresolved',name:'Other Company',website:'https://other.example/'});
  w.localStorage.setItem('leadintel_customer_v2_state',JSON.stringify(state));w.LeadIntelWebsiteScanUI.refresh();
  w.document.querySelector('[data-scan-action="buyers"]').click();await settled(w);
  assert.deepEqual(events.map(e=>e[0]),['verify','verify']);
  assert.deepEqual(Array.from(w.LeadIntelWebsiteScanUI.active().rows,r=>r.identityStatus),['verified','unresolved']);
  const checkbox=w.document.querySelector('[data-scan-selected="unresolved"]');checkbox.checked=false;checkbox.dispatchEvent(new w.Event('change',{bubbles:true}));events.length=0;
  w.document.querySelector('[data-scan-action="buyers"]').click();await settled(w);
  assert.deepEqual(events.map(e=>e[0]),['save','activity','ranked']);assert.equal(events[0][1].company_name,'Liljas Svets & Mekaniska AB');
 }finally{w.LeadIntelWebsiteContacts.close();w.close();}
});

test('website scan uses the saved brief and 12 answers, validates the quote, and reassesses after a project edit',async()=>{
 const w=runtime(),d=w.document,engine=require('../discovery-engine.js'),schema=require('../step2-brief-schema.js');
 const key='leadintel_customer_v2_state',ui=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');
 w.LeadIntelDiscovery=engine;w.LeadIntelStep2Brief=schema;w.LeadIntelTargeting=require('../targeting-policy.js');
 const profileFn=ui.slice(ui.indexOf('function companyQualificationProfile('),ui.indexOf('\n}',ui.indexOf('function companyQualificationProfile('))+2);
 w.LeadIntelDiscoveryUI={companyQualificationProfile:w.eval('(function(){const discoveryMarket=m=>m.market;const canonicalDomain=LeadIntelDiscovery.canonicalDomain;'+profileFn+';return companyQualificationProfile;})()')};
 const scoreFn=ui.slice(ui.indexOf('function companyFitScoreHtml('),ui.indexOf('function companyRankedCardHtml('));
 w.LeadIntelDiscoveryUI.companyFitScoreHtml=w.eval('(function(){const esc=String;'+scoreFn+';return companyFitScoreHtml;})()');
 const answers=Object.fromEntries(schema.FIELD_IDS.map(id=>[id,'Saved answer for '+id]));
 answers.priority_offers='Glass greenhouses';answers.ideal_customer='US greenhouse dealers';
 const main={profile:{companyName:'Seller'},targetMarkets:['United States'],answers,market:{campaignRequirements:'Prioritize greenhouse dealers.'}};
 w.localStorage.setItem(key,JSON.stringify(main));
 const profile=w.LeadIntelDiscoveryUI.companyQualificationProfile(main);
 for(const id of schema.FIELD_IDS){
   const changed=structuredClone(main);changed.answers[id]+=' updated';
   assert.notEqual(engine.fitProjectKey(profile),engine.fitProjectKey(w.LeadIntelDiscoveryUI.companyQualificationProfile(changed)),id);
 }
 const prompts=[],quote='Alpha Tools sells glass greenhouses through its US dealer network.';
 w.fetch=async(path,options)=>{
   if(registerCall(options))return registerReply(options);
   if(path.includes('/websites/contacts'))return {ok:true,json:async()=>({url:'https://alpha.example/',fastResearch:true,rows:[{id:'one',name:'Alpha Tools',website:'https://alpha.example/',identityUrl:'https://alpha.example/',identityStatus:'verified',officialText:quote,selected:true}]})};
   const body=JSON.parse(options.body);assert.equal(body.task,'buyer-fit');
   const seller=JSON.parse(body.prompt.split(' Seller: ')[1].split('. Companies: ')[0]);prompts.push(seller);
   const fit=seller.campaignRequirements.includes('dealers')?84:0;
   return {ok:true,json:async()=>({text:JSON.stringify({companies:[{domain:'alpha.example',fit,buyerRole:'Distributor',relationship:'buyer',offerId:'offer-0',reason:'Official catalogue lists a US dealer network for 6\" pipes. It could use "Tool rental. Tool sales." at its dealers. No public price is given.',openQuestion:'Does the dealer accept private-label units?',evidence:[{sourceId:'source-0',quoteId:'quote-0'}]}]})})};
 };
 await wait();d.querySelector('#website-scanning-open').click();
 const input=d.querySelector('#website-scanning-url');input.value='https://alpha.example';input.dispatchEvent(new w.Event('input',{bubbles:true}));
 d.querySelector('[data-scan-action="scan"]').click();await wait();await wait();
 d.querySelector('[data-scan-action="save-scan"]').click();await wait();
 const results=()=>d.querySelector('#website-scanning-results').textContent;
 assert.match(results(),/84\/100/);assert.match(results(),/private-label units/);assert.equal(prompts.length,1);
 assert.equal(d.querySelectorAll('.website-scan-table th')[2].textContent,'Company fit');
 assert.equal(d.querySelector('.website-scan-score-cell .company-row-score strong').textContent,'84/100');
 assert.equal(d.querySelector('.website-scan-score-cell .company-row-score').dataset.fitTone,'high');
 assert.equal(d.querySelector('.website-scan-score-cell .company-row-score small').textContent,'Current score');
 assert.equal(d.querySelector('.website-scan-fit-details').open,false);
 // Owner, 3 Dec 2026: the reason sits in the score cell, right under the score, not in the Review column.
 // Two sentences; a full stop inside the quoted offer ends none (seen live 26 Dec 2026: the reason stopped inside the offer's name).
 assert.equal(d.querySelector('.website-scan-score-cell .website-scan-fit-why').textContent,'Official catalogue lists a US dealer network for 6" pipes. It could use "Tool rental. Tool sales." at its dealers.');
 assert.equal(d.querySelector('.website-scan-company-row td:last-child .website-scan-fit-details'),null);
 assert.deepEqual(prompts[0].questionnaire,answers);
 let saved=JSON.parse(w.localStorage.getItem(key)),row=saved.websiteScans.items[0].rows[0];
 const candidate={...w.LeadIntelWebsiteScanning.fitCandidate(row),buyerFit:row.assessment.buyerFit};
 assert.equal(engine.assessCompanyQualification(candidate,profile).companyScore,84);
 const legacy=structuredClone(candidate);delete legacy.buyerFit.projectKey;
 assert.equal(engine.verifiedBuyerFit(legacy,profile)?.fit,84,'saved company selections stay accessible');
 assert.equal(engine.verifiedBuyerFit(legacy,profile,{freshResearch:true}),null,'new research must check the additional criteria');
 const changedAnswers={...profile,fitAnswers:{...profile.fitAnswers,proof:'New evidence about our offer'}};
 assert.equal(engine.verifiedBuyerFit(candidate,changedAnswers),null,'a scored company cannot retain a current score after an answer edit');
 w.LeadIntelWebsiteScanUI.refresh();assert.match(results(),/84\/100/);
 d.querySelector('[data-scan-action="assess"]').click();await wait();assert.equal(prompts.length,1);
 saved.market.campaignRequirements='Prioritize commercial installers.';w.localStorage.setItem(key,JSON.stringify(saved));w.dispatchEvent(new w.CustomEvent('leadintel:workspace-dirty'));
 assert.equal(d.querySelector('.website-scan-score-cell .website-scan-awaiting-score').textContent,'Awaiting score');assert.match(d.querySelector('.website-scan-score-cell').textContent,/Project criteria changed/);assert.doesNotMatch(results(),/84\/100/);
 d.querySelector('[data-scan-action="assess"]').click();await wait();assert.equal(d.querySelector('.website-scan-score-cell strong').textContent,'0/100');assert.equal(d.querySelector('.website-scan-score-cell .company-row-score').dataset.fitTone,'low');assert.equal(prompts.length,2);
 w.close();
});

test('a workspace sync conflict blocks Find buyers up front with visible guidance and no spend',async()=>{
 const w=runtime();await wait();let requests=0,saved=0,openedStatus=0;
 w.fetch=async()=>{requests++;throw Error('No verification requests are expected during a sync conflict');};
 w.LeadIntelServerBridge.saveCrmCompany=async()=>{saved++;return {company:{id:'crm-x'}};};
 w.LeadIntelServerBridge.conflict=true;
 const trigger=w.document.createElement('button');trigger.id='workspace-attention';trigger.onclick=()=>openedStatus++;w.document.body.append(trigger);
 w.localStorage.setItem('leadintel_customer_v2_state',JSON.stringify({websiteScans:{activeId:'scan',items:[{id:'scan',url:'https://www.liljassvets.se/',rows:[{id:'r1',name:'Liljas Svets',website:'https://www.liljassvets.se/',sourceUrl:'https://www.liljassvets.se/',quote:'Svets.',selected:true,identityStatus:'verified',identityUrl:'https://www.liljassvets.se/'}]}]}}));
 w.LeadIntelWebsiteScanUI.refresh();
 w.document.querySelector('#website-scanning-open').click();
 w.document.querySelector('[data-scan-action="buyers"]').click();await wait();
 assert.equal(requests,0);assert.equal(saved,0);assert.equal(openedStatus,1);
 assert.match(w.document.querySelector('#website-scanning-status').textContent,/sync conflict/i);
 assert.equal(w.document.querySelector('[data-scan-action="buyers"]').disabled,false);
 w.LeadIntelServerBridge.conflict=false;w.close();
});

// Owner, 10 Dec 2026: no silent eviction of saved scans, and reopening a scan
// restores every company with saved buyer research, ticked or not.
test('a new scan is a draft: nothing persists until Save scan',async()=>{
 const w=runtime();await wait();
 const d=w.document;d.querySelector('#website-scanning-open').click();
 const input=d.querySelector('#website-scanning-url');input.value='https://list.example/top';input.dispatchEvent(new w.Event('input',{bubbles:true}));
 d.querySelector('[data-scan-action="scan"]').click();await wait();await wait();await wait();
 assert.match(d.querySelector('#website-scanning-results').textContent,/Not saved\./);
 assert.equal(JSON.parse(w.localStorage.getItem('leadintel_customer_v2_state')||'{}').websiteScans,undefined,'a draft never touches saved state');
 d.querySelector('[data-scan-action="save-scan"]').click();await wait();
 const saved=JSON.parse(w.localStorage.getItem('leadintel_customer_v2_state')).websiteScans;
 assert.equal(saved.items.length,1,'Save scan persists it');
 assert.match(d.querySelector('#website-scanning-results').textContent,/Saved scan ✓/);
 w.close();
});
test('declining the cap confirm at Save scan keeps the draft and all five saved scans',async()=>{
 const w=runtime();await wait();
 const items=Array.from({length:5},(_,i)=>({id:'s'+i,name:'Scan '+i,url:'https://s'+i+'.example',rows:[]}));
 w.localStorage.setItem('leadintel_customer_v2_state',JSON.stringify({websiteScans:{activeId:'s0',items}}));
 w.dispatchEvent(new w.CustomEvent('leadintel:workspace-changed'));await wait();
 let asked=0;w.LeadIntelDialogs.confirm=async message=>{asked++;assert.match(message,/Scan 4/);assert.match(message,/buyer research are kept/);return false;};
 const d=w.document;d.querySelector('#website-scanning-open').click();
 const input=d.querySelector('#website-scanning-url');input.value='https://list.example/top';input.dispatchEvent(new w.Event('input',{bubbles:true}));
 d.querySelector('[data-scan-action="scan"]').click();await wait();await wait();await wait();
 assert.equal(asked,0,'scanning itself never asks');
 d.querySelector('[data-scan-action="save-scan"]').click();await wait();
 assert.equal(asked,1);
 assert.equal(JSON.parse(w.localStorage.getItem('leadintel_customer_v2_state')).websiteScans.items.length,5,'all saved scans kept');
 assert.match(d.querySelector('#website-scanning-status').textContent,/Scan not saved/);
 assert.match(d.querySelector('#website-scanning-results').textContent,/Not saved\./);
 w.close();
});
test('confirming the cap at Save scan keeps the five newest scans',async()=>{
 const w=runtime();await wait();
 const items=Array.from({length:5},(_,i)=>({id:'s'+i,name:'Scan '+i,url:'https://s'+i+'.example',rows:[]}));
 w.localStorage.setItem('leadintel_customer_v2_state',JSON.stringify({websiteScans:{activeId:'s0',items}}));
 w.dispatchEvent(new w.CustomEvent('leadintel:workspace-changed'));await wait();
 w.LeadIntelDialogs.confirm=async()=>true;
 const d=w.document;d.querySelector('#website-scanning-open').click();
 const input=d.querySelector('#website-scanning-url');input.value='https://list.example/top';input.dispatchEvent(new w.Event('input',{bubbles:true}));
 d.querySelector('[data-scan-action="scan"]').click();await wait();await wait();await wait();
 d.querySelector('[data-scan-action="save-scan"]').click();await wait();
 const saved=JSON.parse(w.localStorage.getItem('leadintel_customer_v2_state')).websiteScans;
 assert.equal(saved.items.length,5,'cap still holds');
 assert.equal(saved.items.some(v=>v.id==='s4'),false,'only the oldest scan was given up');
 assert.equal(saved.items.some(v=>v.id==='s0'),true);
 w.close();
});
test('reopening a scan restores buyer research for unticked companies too',async()=>{
 const w=runtime();await wait();
 const row=(id,selected)=>({id,name:id,website:'https://'+id+'.example/',sourceUrl:'https://list.example',quote:'q',selected,rankedBuyers:true,crmId:'crm-'+id,identityStatus:'verified',identityUrl:'https://'+id+'.example/'});
 w.localStorage.setItem('leadintel_customer_v2_state',JSON.stringify({websiteScans:{activeId:'scan',items:[{id:'scan',url:'https://list.example',scopedBuyers:true,rows:[row('alpha',true),row('beta',false)]}]}}));
 let captured=null;w.LeadIntelDiscoveryUI={openWebsiteBuyers:rows=>{captured=rows;}};
 w.dispatchEvent(new w.CustomEvent('leadintel:workspace-changed'));await wait();
 w.document.querySelector('#website-scanning-open').click();await wait();
 assert.ok(captured,'saved buyer research reopened');
 assert.equal([...captured].map(r=>r.id).sort().join(','),'alpha,beta','unticked beta is restored too');
 w.close();
});
function savedScanWorkspace(w,rows){
 w.localStorage.setItem('leadintel_customer_v2_state',JSON.stringify({websiteScans:{activeId:'scan',items:[{id:'scan',url:'https://list.example',scopedBuyers:true,rows}]}}));
 w.LeadIntelServerBridge.saveCrmCompany=async()=>({company:{id:'crm-alpha',lifecycle_status:'prospect'}});
 w.LeadIntelServerBridge.recordCrmActivity=async()=>({ok:true});
 const calls=[];
 w.LeadIntelDiscoveryUI={openWebsiteBuyers:(rows,host,current,options)=>{calls.push({rows:rows.map(r=>r.id).sort().join(','),options});},markWebsiteRunSaved:()=>{}};
 w.dispatchEvent(new w.CustomEvent('leadintel:workspace-changed'));
 return calls;
}
const alphaRow=extra=>({id:'alpha',name:'Alpha',website:'https://alpha.example/',sourceUrl:'https://list.example',quote:'q',selected:true,crmId:'crm-alpha',identityStatus:'verified',identityUrl:'https://alpha.example/',...extra});
test('Find buyers always starts a fresh search under a key no earlier run used',async()=>{
 const w=runtime();await wait();
 const calls=savedScanWorkspace(w,[alphaRow()]);await wait();
 const d=w.document;d.querySelector('#website-scanning-open').click();await wait();
 assert.equal(calls.length,0,'nothing restores: no run was ever saved');
 d.querySelector('[data-scan-action="buyers"]').click();await wait();await wait();
 assert.equal(calls.length,1);
 const first=calls[0].options.rowKeys.alpha;
 assert.notEqual(first,'scan','a fresh run never reuses the base key');
 assert.equal(calls[0].options.restoreOnly,false);
 assert.deepEqual(calls[0].options.unsavedRowIds,['alpha'],'the fresh run starts as an unsaved draft');
 d.querySelector('[data-scan-action="buyers"]').click();await wait();await wait();
 assert.equal(calls.length,2);
 assert.notEqual(calls[1].options.rowKeys.alpha,first,'every run gets its own key: no silent reuse');
 w.close();
});
test('Save buyer research persists that run; restore follows it and skips unsaved runs',async()=>{
 const w=runtime();await wait();
 const calls=savedScanWorkspace(w,[alphaRow()]);await wait();
 const d=w.document;d.querySelector('#website-scanning-open').click();await wait();
 d.querySelector('[data-scan-action="buyers"]').click();await wait();await wait();
 const key=calls[0].options.rowKeys.alpha;
 // Unsaved: reopening restores nothing.
 w.LeadIntelWebsiteScanUI.refresh();await wait();
 d.querySelector('#website-scanning-open').click();await wait();
 assert.equal(calls.length,1,'an unsaved run is not restored');
 // Run again and save this one; the Save button is rendered by discovery-ui inside the company article.
 d.querySelector('#website-scanning-open').click();
 d.querySelector('[data-scan-action="buyers"]').click();await wait();await wait();
 const key2=calls[calls.length-1].options.rowKeys.alpha;
 assert.notEqual(key2,key);
 const panel=d.getElementById('website-buyer-results');
 panel.innerHTML='<article data-buyer-company="alpha.example"><button type="button" data-scan-action="save-buyer-run">Save buyer research</button></article>';
 panel.querySelector('[data-scan-action="save-buyer-run"]').click();await wait();
 const savedRow=JSON.parse(w.localStorage.getItem('leadintel_customer_v2_state')).websiteScans.items[0].rows[0];
 assert.equal(savedRow.rankedBuyers,true);
 assert.equal(savedRow.buyersRunKey,key2,'the saved pointer is the run that was on screen');
 // Reopening now restores exactly the saved run.
 const before=calls.length;
 w.LeadIntelWebsiteScanUI.refresh();await wait();
 d.querySelector('#website-scanning-open').click();await wait();
 assert.equal(calls.length,before+1,'the saved run restores');
 assert.deepEqual({...calls[calls.length-1].options.rowKeys},{alpha:key2});
 assert.equal(calls[calls.length-1].options.restoreOnly,true);
 w.close();
});
test('the header Save buyers button saves the finished runs and never a failed start',async()=>{
 const w=runtime();await wait();
 // beta carries earlier saved research: a bulk save while its new run has no job must not overwrite it.
 const rows=[alphaRow(),alphaRow({id:'beta',name:'Beta',website:'https://beta.example/',crmId:'crm-beta',identityUrl:'https://beta.example/',rankedBuyers:true,buyersRunKey:'beta-old'})];
 const calls=savedScanWorkspace(w,rows);await wait();
 const savedIds=[];w.LeadIntelDiscoveryUI.markWebsiteRunSaved=id=>savedIds.push(id);
 w.LeadIntelServerBridge.saveCrmCompany=async company=>({company:{id:'crm-'+company.company_name.toLowerCase(),lifecycle_status:'prospect'}});
 const d=w.document;d.querySelector('#website-scanning-open').click();await wait();
 d.querySelector('[data-scan-action="buyers"]').click();await wait();await wait();
 const keys=calls[calls.length-1].options.rowKeys;
 const panel=d.getElementById('website-buyer-results');
 // Only alpha's job finished: discovery-ui lists it alone in data-run-rows.
 panel.innerHTML='<div class="planning-setup-head"><button type="button" data-scan-action="save-buyer-runs" data-run-rows="alpha">Save buyers</button></div>';
 panel.querySelector('[data-scan-action="save-buyer-runs"]').click();await wait();
 let saved=JSON.parse(w.localStorage.getItem('leadintel_customer_v2_state')).websiteScans.items[0].rows;
 assert.deepEqual(saved.map(r=>({id:r.id,key:r.buyersRunKey})),[{id:'alpha',key:keys.alpha},{id:'beta',key:'beta-old'}],'alpha saved; beta keeps its earlier saved run');
 assert.deepEqual(savedIds,['alpha']);
 // Once beta's run finishes it joins the list and saves too.
 panel.innerHTML='<div class="planning-setup-head"><button type="button" data-scan-action="save-buyer-runs" data-run-rows="alpha,beta">Save buyers</button></div>';
 panel.querySelector('[data-scan-action="save-buyer-runs"]').click();await wait();
 saved=JSON.parse(w.localStorage.getItem('leadintel_customer_v2_state')).websiteScans.items[0].rows;
 assert.deepEqual(saved.map(r=>({id:r.id,rankedBuyers:r.rankedBuyers,key:r.buyersRunKey})),[{id:'alpha',rankedBuyers:true,key:keys.alpha},{id:'beta',rankedBuyers:true,key:keys.beta}]);
 assert.deepEqual(savedIds,['alpha','beta']);
 w.close();
});

// Audit 13 Dec 2026 (finding 02): opening the oldest of five saved scans moved it to the front and marked the
// workspace edited; after a reorder under the dialog, Save named one scan and removed another.
function fiveSavedScans(w){
 const items=[5,4,3,2,1].map(n=>({id:'s'+n,name:'Scan '+n,url:'https://s'+n+'.example/',createdAt:new Date(Date.UTC(2026,11,n)).toISOString(),rows:[]}));
 w.localStorage.setItem('leadintel_customer_v2_state',JSON.stringify({websiteScans:{version:1,activeId:'s5',items}}));
 w.LeadIntelWebsiteScanUI.refresh();
}
const savedIds=w=>JSON.parse(w.localStorage.getItem('leadintel_customer_v2_state')).websiteScans.items.map(v=>v.id);
async function scanDraft(w){
 const d=w.document,input=d.querySelector('#website-scanning-url');input.value='https://list.example/top';input.dispatchEvent(new w.Event('input',{bubbles:true}));
 d.querySelector('[data-scan-action="scan"]').click();await wait();await wait();
 assert.ok(d.querySelector('[data-scan-action="save-scan"]'),'the new scan is an unsaved draft');
}
test('viewing a saved scan leaves the stored order alone and does not mark the workspace edited',async()=>{
 const w=runtime();await wait();fiveSavedScans(w);let dirty=0;w.addEventListener('leadintel:workspace-dirty',()=>dirty++);
 const before=w.localStorage.getItem('leadintel_customer_v2_state'),d=w.document;d.querySelector('#website-scanning-open').click();
 const select=d.querySelector('#website-scanning-history');select.value='s1';select.dispatchEvent(new w.Event('change',{bubbles:true}));await wait();
 assert.match(d.querySelector('#website-scanning-results').textContent,/s1\.example|Scan 1/);
 assert.equal(w.localStorage.getItem('leadintel_customer_v2_state'),before,'viewing changes nothing that is stored');
 assert.equal(dirty,0);w.close();
});
test('Save at the cap removes exactly the scan the dialog named, even if the collection is reordered meanwhile',async()=>{
 const w=runtime();await wait();fiveSavedScans(w);const d=w.document;d.querySelector('#website-scanning-open').click();
 let answer,question='';w.LeadIntelDialogs.confirm=text=>{question=text;return new Promise(r=>answer=r);};
 await scanDraft(w);d.querySelector('[data-scan-action="save-scan"]').click();await wait();
 assert.match(question,/"Scan 1"/,'the dialog names the oldest scan by save date');
 // Another tab reorders the saved scans while the dialog is open.
 const state=JSON.parse(w.localStorage.getItem('leadintel_customer_v2_state'));state.websiteScans.items.reverse();w.localStorage.setItem('leadintel_customer_v2_state',JSON.stringify(state));
 answer(true);await wait();
 const ids=savedIds(w);assert.equal(ids.length,5);assert.ok(!ids.includes('s1'),'the approved scan was removed');
 for(const id of ['s2','s3','s4','s5'])assert.ok(ids.includes(id),id+' must be kept');
 w.close();
});
test('Save at the cap writes nothing when the named scan disappeared under the dialog',async()=>{
 const w=runtime();await wait();fiveSavedScans(w);const d=w.document;d.querySelector('#website-scanning-open').click();
 let answer;w.LeadIntelDialogs.confirm=()=>new Promise(r=>answer=r);
 await scanDraft(w);d.querySelector('[data-scan-action="save-scan"]').click();await wait();
 const state=JSON.parse(w.localStorage.getItem('leadintel_customer_v2_state'));state.websiteScans.items=state.websiteScans.items.filter(v=>v.id!=='s1');state.websiteScans.items.push({id:'s6',name:'Scan 6',url:'https://s6.example/',createdAt:new Date().toISOString(),rows:[]});w.localStorage.setItem('leadintel_customer_v2_state',JSON.stringify(state));
 answer(true);await wait();
 assert.deepEqual(savedIds(w).sort(),['s2','s3','s4','s5','s6'],'no other scan is removed instead');
 assert.match(d.querySelector('#website-scanning-results').textContent,/Not saved: your saved scans changed/);
 assert.ok(d.querySelector('[data-scan-action="save-scan"]'),'the scan stays an unsaved draft that can be saved again');
 w.close();
});
test('opening a saved scan asks before discarding an unsaved scan',async()=>{
 const w=runtime();await wait();fiveSavedScans(w);const d=w.document;d.querySelector('#website-scanning-open').click();
 let asked=0;w.LeadIntelDialogs.confirm=async()=>{asked++;return false;};
 await scanDraft(w);const select=d.querySelector('#website-scanning-history');select.value='s3';select.dispatchEvent(new w.Event('change',{bubbles:true}));await wait();
 assert.equal(asked,1);assert.ok(d.querySelector('[data-scan-action="save-scan"]'),'Cancel keeps the unsaved scan open');
 w.close();
});

// Owner, 15 Dec 2026: the fit score is the key number. A thin first round (homepage only, or
// insufficient evidence) reads up to three more official pages and scores once more.
test('relevant official links keep operating pages, drop legal/media/foreign links, and deep pages feed the fit candidate',()=>{
 const S=require('../website-scanning.js');
 const links=['https://alpha.example/services/','https://alpha.example/projekter/','https://alpha.example/privacy/','https://alpha.example/karriere/','https://alpha.example/brochure.pdf','https://other.example/services/','https://alpha.example/services/'];
 assert.deepEqual(S.relevantOfficialLinks(links,'alpha.example'),['https://alpha.example/services','https://alpha.example/projekter']);
 // Accented localized paths arrive percent-encoded from URL.pathname and must still classify,
 // while the stored URL stays encoded for fetching (Codex P2, 15 Dec 2026).
 assert.deepEqual(S.relevantOfficialLinks(['https://alpha.example/tj%C3%A4nster/','https://alpha.example/l%C3%B8sninger/','https://alpha.example/tjänster/priser','https://alpha.example/%ZZbroken'],'alpha.example'),
   ['https://alpha.example/tj%C3%A4nster','https://alpha.example/l%C3%B8sninger','https://alpha.example/tj%C3%A4nster/priser']);
 const row={name:'Alpha Tools',website:'https://alpha.example/',identityStatus:'verified',identityUrl:'https://alpha.example/',officialText:'Alpha Tools.',deepPages:[{url:'https://alpha.example/services',text:'S'.repeat(220)}]};
 const candidate=S.fitCandidate(row);
 assert.equal(candidate.evidence.length,2);
 assert.equal(candidate.evidence[1].url,'https://alpha.example/services');
 const snap=S.normalizeSnapshot({rows:[{...row,id:'one',deepPages:[{url:'https://alpha.example/a',text:'x'.repeat(5000)},{url:'https://alpha.example/b',text:'short'},{url:'https://alpha.example/c',text:'y'.repeat(300)},{url:'https://alpha.example/d',text:'z'.repeat(300)},{url:'https://alpha.example/e',text:'w'.repeat(300)}],fitLinks:links}]});
 assert.equal(snap.rows[0].deepPages.length,3,'deep pages are capped at three and short reads dropped');
 assert.equal(snap.rows[0].fitLinks.length,6);
 // Storage review, 15 Dec 2026: a saved deep page keeps its URL and a fingerprint, never the text.
 const stored=JSON.parse(JSON.stringify(snap.rows[0].deepPages));
 assert.ok(stored.every(p=>p.text===undefined&&/^[0-9a-f]+-[0-9a-f]+-\d+$/.test(p.digest)),'no page text is persisted: '+JSON.stringify(stored).slice(0,200));
 assert.ok(JSON.stringify(stored).length<400,'three saved deep pages cost a few hundred bytes, not 10 KB');
 assert.equal(stored[0].digest.split('-')[2],'3500','the fingerprint covers the capped 3,500-character text');
 const restored={...row,deepPages:stored};
 assert.equal(S.fitCandidate(restored).evidence.find(e=>e.url==='https://alpha.example/a').text.length,3500,'the same session still scores on the page text kept in memory');
 assert.equal(S.deepTextMissing(restored),false);
 assert.equal(S.deepTextMissing({...row,deepPages:[{url:'https://alpha.example/zz',digest:'1-2-300'}]}),true,'a fingerprint with no text in memory needs a re-read');
});

test('a deepened score survives a reload with no stored page text, and a rescore re-reads the pages',async()=>{
 const h=deepFailureHarness({thin:true}),{w,d,key,aiCalls,reads}=h;
 // A thin homepage gives round one no readable evidence, so the only AI call is the deeper rescore.
 await wait();w.LeadIntelWebsiteScanUI.refresh();d.querySelector('#website-scanning-open').click();
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<80;i++)await wait();
 const saved=w.localStorage.getItem(key);
 const row=JSON.parse(saved).websiteScans.items[0].rows[0];
 assert.equal(row.assessment.buyerFit.fit,72,'the deeper pass scored the company');
 assert.equal(row.deepPages.length,1);
 assert.ok(!saved.includes('The services page describes steel contracting crews for Danish projects. '.repeat(6).trim()),'the full deep page body is not in the saved workspace (only the fit score\'s short cited quote)');
 w.close();
 // A fresh page load: a new module instance has no in-memory text, only the saved fingerprint.
 delete require.cache[require.resolve('../website-scanning.js')];
 const h2=deepFailureHarness({thin:true});
 h2.w.localStorage.setItem(key,saved);
 await wait();h2.w.LeadIntelWebsiteScanUI.refresh();h2.d.querySelector('#website-scanning-open').click();
 await wait();
 assert.equal(h2.d.querySelector('.website-scan-score-cell .company-row-score strong').textContent,'72/100','the saved deepened score still shows after the reload');
 h2.d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<40;i++)await wait();
 assert.equal(h2.aiCalls.length,0,'the cached deepened score is reused: no AI call');
 assert.equal(h2.reads.length,0,'and no page read');
 // A project change forces a rescore: the deep page is read again, never scored from a fingerprint.
 const state=JSON.parse(h2.w.localStorage.getItem(key));state.answers.priority_offers='Steel manufacturing';h2.w.localStorage.setItem(key,JSON.stringify(state));
 h2.onFirstAi=(win,prompt)=>{assert.match(prompt,/The services page describes steel contracting crews/,'the rescore prompt carries the re-read page text');return {ok:true,json:async()=>({text:JSON.stringify({companies:[{domain:'alpha.example',fit:75,buyerRole:'Contractor',relationship:'buyer',offerId:'offer-0',needStatus:'inferred',openQuestion:'q',reason:'The services page shows steel contracting crews that need steel manufacturing.',evidence:[{sourceId:'source-0',quoteId:'quote-0'}]}]})})};};
 h2.w.dispatchEvent(new h2.w.CustomEvent('leadintel:workspace-changed'));await wait();
 h2.d.querySelector('#website-scanning-open')?.click();await wait();
 h2.d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<80;i++)await wait();
 assert.ok(h2.reads.some(url=>url.endsWith('/services')),'the deep page is re-read for the rescore: '+JSON.stringify(h2.reads));
 assert.equal(JSON.parse(h2.w.localStorage.getItem(key)).websiteScans.items[0].rows[0].assessment.buyerFit.fit,75);
 h2.w.close();
});

// Owner, 15 Dec 2026 (Alberts' liljassvets.se scan): service pages named in the site's own
// language still reach the deeper check through the top-level menu, in the site's order.
test('menu pages in the site language fill the deeper-check links when no keyword path matches',()=>{
 const S=require('../website-scanning.js'),site='https://www.liljassvets.se/';
 const links=[site,site+'om-foretaget/',site+'maskintillverkning/',site+'processanlaggning/',site+'legotillverkning/',site+'smide/',site+'referenser/',site+'personal/',site+'kontakt/',site+'lediga-jobb/',site+'?s=',site+'#prev',site+'en/',site+'smide/detalj/','https://kriesi.at/'];
 assert.deepEqual(S.relevantOfficialLinks(links,'liljassvets.se'),['https://www.liljassvets.se/om-foretaget','https://www.liljassvets.se/referenser','https://www.liljassvets.se/maskintillverkning','https://www.liljassvets.se/processanlaggning','https://www.liljassvets.se/legotillverkning','https://www.liljassvets.se/smide']);
 assert.deepEqual(S.relevantOfficialLinks(['https://alpha.example/kontakt/','https://alpha.example/team/','https://alpha.example/privacy/','https://alpha.example/a/b/'],'alpha.example'),[],'people, contact, legal and nested pages are never menu fallbacks');
});

function scanFitRuntime(reply,{links=['https://alpha.example/privacy/']}={}){
 const w=runtime(),engine=require('../discovery-engine.js'),schema=require('../step2-brief-schema.js');
 const key='leadintel_customer_v2_state',ui=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');
 w.LeadIntelDiscovery=engine;w.LeadIntelStep2Brief=schema;w.LeadIntelTargeting=require('../targeting-policy.js');
 const profileFn=ui.slice(ui.indexOf('function companyQualificationProfile('),ui.indexOf('\n}',ui.indexOf('function companyQualificationProfile('))+2);
 w.LeadIntelDiscoveryUI={companyQualificationProfile:w.eval('(function(){const discoveryMarket=m=>m.market;const canonicalDomain=LeadIntelDiscovery.canonicalDomain;'+profileFn+';return companyQualificationProfile;})()')};
 const scoreFn=ui.slice(ui.indexOf('function companyFitScoreHtml('),ui.indexOf('function companyRankedCardHtml('));
 w.LeadIntelDiscoveryUI.companyFitScoreHtml=w.eval('(function(){const esc=String;'+scoreFn+';return companyFitScoreHtml;})()');
 const answers=Object.fromEntries(schema.FIELD_IDS.map(id=>[id,'Saved answer for '+id]));
 answers.priority_offers='Workforce and steel manufacturing';answers.ideal_customer='Steel manufacturing companies';
 w.localStorage.setItem(key,JSON.stringify({profile:{companyName:'Seller'},targetMarkets:['Denmark'],answers}));
 const homepage='Liljas Svets & Mekaniska AB erbjuder kompletta lösningar inom processanläggning och maskintillverkning för industri med allt från rörinstallationer, plattformar och komplettering av utrustning till maskinen. Vi på Liljas Svets & Mekaniska AB tillverkar legoserier med mellan 50-100 detaljer.';
 const calls={ai:0,reads:[],prompts:[]};
 w.fetch=async(path,options)=>{
   if(registerCall(options))return registerReply(options);
   if(path.includes('/websites/contacts'))return {ok:true,json:async()=>({url:'https://alpha.example/',fastResearch:true,rows:[{id:'one',name:'Liljas Svets',website:'https://alpha.example/',identityUrl:'https://alpha.example/',identityStatus:'verified',officialText:homepage,selected:true}]})};
   if(path.includes('/scrape')){calls.reads.push(JSON.parse(options.body).url);return {ok:true,json:async()=>({data:{metadata:{title:'Liljas Svets'},markdown:homepage,links}})};}
   const sent=JSON.parse(options.body);assert.equal(sent.task,'buyer-fit');calls.prompts.push(sent.prompt);
   return {ok:true,json:async()=>({text:JSON.stringify(reply(calls.ai++))})};
 };
 return {w,calls,key};
}
const insufficientReply={companies:[{domain:'alpha.example',fit:null,relationship:'unverified',evidenceStatus:'insufficient',offerId:null,reason:'It does not establish whether the company buys outside fabrication.',buyerRole:'',evidence:[]}]};
const scoredReply={companies:[{domain:'alpha.example',fit:66,relationship:'buyer',evidenceStatus:'sufficient',offerId:'offer-0',reason:'Series fabrication and plant work can use rented welders.',buyerRole:'Fabricator',needStatus:'inferred',openQuestion:'Do they hire crews for peaks?',evidence:[{sourceId:'source-0',quoteId:'quote-0'}]}]};
async function runScan(w){
 const d=w.document;await wait();d.querySelector('#website-scanning-open').click();
 const input=d.querySelector('#website-scanning-url');input.value='https://alpha.example';input.dispatchEvent(new w.Event('input',{bubbles:true}));
 d.querySelector('[data-scan-action="scan"]').click();
 for(let i=0;i<60&&!/finished|complete/i.test(d.querySelector('#website-scanning-status')?.textContent||'');i++)await wait();
 for(let i=0;i<10;i++)await wait();
 return d.querySelector('.website-scan-score-cell').textContent;
}
test('an insufficient answer on rich official evidence with nothing more to read is asked once more and its score shows',async()=>{
 const {w,calls}=scanFitRuntime(n=>n===0?insufficientReply:scoredReply);
 const cell=await runScan(w);
 assert.match(cell,/66\/100/,'the second answer scores the same evidence');
 assert.doesNotMatch(cell,/Awaiting score/);
 assert.equal(calls.ai,2,'exactly one extra fit check');
 assert.deepEqual(calls.reads,['https://alpha.example/'],'the homepage is read once for links and nothing else is bought');
 w.close();
});
test('a company that clearly buys nothing shows its low score and the reason, not "Awaiting score"',async()=>{
 const bakery={companies:[{domain:'alpha.example',fit:0,relationship:'unrelated',evidenceStatus:'sufficient',offerId:null,reason:'The company bakes bread for its own cafes. It shows no work that could use the offers.',buyerRole:'',needStatus:'inferred',openQuestion:'',relevantSignalUrls:[],evidence:[{sourceId:'source-0',quoteId:'quote-0'}]}]};
 const {w,calls}=scanFitRuntime(()=>bakery);
 const cell=await runScan(w);
 assert.match(calls.prompts[0],/Assess every confirmed offer on its own/);assert.match(calls.prompts[0],/needs a score for each/);
 assert.match(cell,/\b0\/100/);assert.match(cell,/bakes bread for its own cafes/);
 assert.doesNotMatch(cell,/Awaiting score|currently source/);
 assert.equal(calls.ai,1);
 w.close();
});
test('an answer that cannot be read is asked once more before the scan gives up on a score',async()=>{
 const {w,calls}=scanFitRuntime(n=>n===0?{companies:[{...scoredReply.companies[0],fit:null}]}:scoredReply);
 assert.match(await runScan(w),/66\/100/);
 assert.equal(calls.ai,2);
 w.close();
});
test('a second insufficient answer on the same evidence stands and is not asked a third time',async()=>{
 const {w,calls}=scanFitRuntime(()=>insufficientReply);
 const cell=await runScan(w);
 assert.match(cell,/Awaiting score/);assert.match(cell,/Insufficient operating evidence/);
 assert.equal(calls.ai,2);
 w.close();
});
test('a scored first answer is never asked again when no further page exists',async()=>{
 const {w,calls}=scanFitRuntime(()=>scoredReply);
 const cell=await runScan(w);
 assert.match(cell,/66\/100/);assert.equal(calls.ai,1,'only an insufficient answer earns a second ask');
 w.close();
});

test('a thin fit round reads more official pages automatically and rescores once on the new evidence',async()=>{
 const w=runtime(),d=w.document,engine=require('../discovery-engine.js'),schema=require('../step2-brief-schema.js');
 const key='leadintel_customer_v2_state',ui=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');
 w.LeadIntelDiscovery=engine;w.LeadIntelStep2Brief=schema;w.LeadIntelTargeting=require('../targeting-policy.js');
 const profileFn=ui.slice(ui.indexOf('function companyQualificationProfile('),ui.indexOf('\n}',ui.indexOf('function companyQualificationProfile('))+2);
 w.LeadIntelDiscoveryUI={companyQualificationProfile:w.eval('(function(){const discoveryMarket=m=>m.market;const canonicalDomain=LeadIntelDiscovery.canonicalDomain;'+profileFn+';return companyQualificationProfile;})()')};
 const scoreFn=ui.slice(ui.indexOf('function companyFitScoreHtml('),ui.indexOf('function companyRankedCardHtml('));
 w.LeadIntelDiscoveryUI.companyFitScoreHtml=w.eval('(function(){const esc=String;'+scoreFn+';return companyFitScoreHtml;})()');
 const answers=Object.fromEntries(schema.FIELD_IDS.map(id=>[id,'Saved answer for '+id]));
 answers.priority_offers='Workforce rental';answers.ideal_customer='Danish steel contractors';
 w.localStorage.setItem(key,JSON.stringify({profile:{companyName:'Seller'},targetMarkets:['Denmark'],answers,market:{campaignRequirements:'Prioritize steel contractors.'}}));
 const servicesText='Alpha Tools rents certified welders to Danish steel contractors for peak loads. '+'Our teams handle fabrication and on-site installation across Denmark. '.repeat(4);
 const aiCalls=[],reads=[];
 w.fetch=async(path,options)=>{
   if(registerCall(options))return registerReply(options);
   if(path.includes('/websites/contacts'))return {ok:true,json:async()=>({url:'https://alpha.example/',fastResearch:true,rows:[{id:'one',name:'Alpha Tools',website:'https://alpha.example/',identityUrl:'https://alpha.example/',identityStatus:'verified',officialText:'Alpha Tools.',selected:true}]})};
   if(path.includes('/scrape')){
     const url=JSON.parse(options.body).url;reads.push(url);
     if(url==='https://alpha.example/')return {ok:true,json:async()=>({data:{metadata:{title:'Alpha Tools'},markdown:'Alpha Tools.',links:['https://alpha.example/services/','https://alpha.example/privacy/']}})};
     return {ok:true,json:async()=>({data:{metadata:{title:'Services'},markdown:servicesText}})};
   }
   const body=JSON.parse(options.body);assert.equal(body.task,'buyer-fit');aiCalls.push(body.prompt);
   assert.match(body.prompt,/rents certified welders/,'the rescore must carry the deep page text');
   return {ok:true,json:async()=>({text:JSON.stringify({companies:[{domain:'alpha.example',fit:72,buyerRole:'Contractor',relationship:'buyer',offerId:'offer-0',needStatus:'inferred',openQuestion:'Do they rent crews for peaks?',reason:'The services page shows steel contracting that can absorb rented welders.',evidence:[{sourceId:'source-0',quoteId:'quote-0'}]}]})})};
 };
 await wait();d.querySelector('#website-scanning-open').click();
 const input=d.querySelector('#website-scanning-url');input.value='https://alpha.example';input.dispatchEvent(new w.Event('input',{bubbles:true}));
 d.querySelector('[data-scan-action="scan"]').click();
 for(let i=0;i<40&&!d.querySelector('.website-scan-score-cell strong');i++)await wait();
 const results=()=>d.querySelector('#website-scanning-results').textContent;
 assert.equal(d.querySelector('.website-scan-score-cell .company-row-score strong').textContent,'72/100');
 assert.equal(aiCalls.length,1,'round one had no sufficient source, so only the rescore called the AI');
 assert.deepEqual(reads,['https://alpha.example/','https://alpha.example/services'],'one link read, homepage reread only for links');
 assert.match(results(),/Deeper check · read 1 more official page/);
 d.querySelector('[data-scan-action="save-scan"]').click();await wait();
 const row=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows[0];
 assert.equal(row.deepPages.length,1);
 assert.equal(row.assessment.buyerFit.fit,72);
 d.querySelector('[data-scan-action="assess"]').click();await wait();await wait();
 assert.equal(aiCalls.length,1,'a settled deepened score is not re-bought on the next click');
 w.close();
});

test('a deep page that redirects off the company site is never stored as first-party evidence',async()=>{
 const S=require('../website-scanning.js');
 const runner=S.createRunner({scrape:async url=>url==='https://alpha.example/services'?{url:'https://tracker.example/landing',title:'Landing',text:'x'.repeat(400)}:{url,title:'Projects',text:'y'.repeat(400)},search:async()=>[]});
 const row={name:'Alpha Tools',website:'https://alpha.example/',identityStatus:'verified',identityUrl:'https://alpha.example/',fitLinks:['https://alpha.example/services','https://alpha.example/projekter']};
 assert.equal(await runner.deepen(row,{}),1,'only the page that stayed on the company domain is kept');
 assert.deepEqual(row.deepPages.map(p=>p.url),['https://alpha.example/projekter']);
});

test('each thin row is rescored right after its own deepen, so an interruption cannot hide earlier scores',async()=>{
 const w=runtime(),d=w.document,engine=require('../discovery-engine.js'),schema=require('../step2-brief-schema.js');
 const key='leadintel_customer_v2_state',ui=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');
 w.LeadIntelDiscovery=engine;w.LeadIntelStep2Brief=schema;w.LeadIntelTargeting=require('../targeting-policy.js');
 const profileFn=ui.slice(ui.indexOf('function companyQualificationProfile('),ui.indexOf('\n}',ui.indexOf('function companyQualificationProfile('))+2);
 w.LeadIntelDiscoveryUI={companyQualificationProfile:w.eval('(function(){const discoveryMarket=m=>m.market;const canonicalDomain=LeadIntelDiscovery.canonicalDomain;'+profileFn+';return companyQualificationProfile;})()')};
 const scoreFn=ui.slice(ui.indexOf('function companyFitScoreHtml('),ui.indexOf('function companyRankedCardHtml('));
 w.LeadIntelDiscoveryUI.companyFitScoreHtml=w.eval('(function(){const esc=String;'+scoreFn+';return companyFitScoreHtml;})()');
 const answers=Object.fromEntries(schema.FIELD_IDS.map(id=>[id,'Saved answer for '+id]));
 answers.priority_offers='Workforce rental';answers.ideal_customer='Danish steel contractors';
 w.localStorage.setItem(key,JSON.stringify({profile:{companyName:'Seller'},targetMarkets:['Denmark'],answers,market:{campaignRequirements:'Prioritize steel contractors.'}}));
 const page='The company rents certified welders to Danish steel contractors for peak loads. '.repeat(5);
 const events=[];
 // A SAVED scan (not a draft): persist() then replaces the snapshot with a normalized copy
 // after every checkpoint, which detached the later rows (Codex P2, 15 Dec 2026).
 const state=JSON.parse(w.localStorage.getItem(key));
 state.websiteScans={activeId:'scan-deep',items:[{id:'scan-deep',url:'https://list.example/',createdAt:new Date().toISOString(),scopedBuyers:true,rows:[
   {id:'a',name:'Alpha Tools',website:'https://alpha.example/',identityUrl:'https://alpha.example/',identityStatus:'verified',officialText:'Alpha Tools.',selected:true,sourceUrl:'https://list.example/',quote:'Alpha Tools'},
   {id:'b',name:'Beta Steel',website:'https://beta.example/',identityUrl:'https://beta.example/',identityStatus:'verified',officialText:'Beta Steel.',selected:true,sourceUrl:'https://list.example/',quote:'Beta Steel'}]}]};
 w.localStorage.setItem(key,JSON.stringify(state));
 w.fetch=async(path,options)=>{
   if(registerCall(options))return registerReply(options);
   if(path.includes('/scrape')){
     const url=JSON.parse(options.body).url,host=new w.URL(url).host;events.push('read:'+url);
     if(url==='https://alpha.example/'||url==='https://beta.example/')return {ok:true,json:async()=>({data:{metadata:{title:host},markdown:'Short.',links:['https://'+host+'/services/']}})};
     return {ok:true,json:async()=>({data:{metadata:{title:'Services'},markdown:page}})};
   }
   const body=JSON.parse(options.body);
   const domain=body.prompt.includes('alpha.example')?'alpha.example':'beta.example';events.push('ai:'+domain);
   return {ok:true,json:async()=>({text:JSON.stringify({companies:[{domain,fit:70,buyerRole:'Contractor',relationship:'buyer',offerId:'offer-0',needStatus:'inferred',openQuestion:'q','reason':'The services page shows absorbable rented welders.',evidence:[{sourceId:'source-0',quoteId:'quote-0'}]}]})})};
 };
 await wait();w.LeadIntelWebsiteScanUI.refresh();d.querySelector('#website-scanning-open').click();
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<60&&d.querySelectorAll('.website-scan-score-cell .company-row-score strong').length<2;i++)await wait();
 const cells=[...d.querySelectorAll('.website-scan-score-cell .company-row-score strong')].map(n=>n.textContent);
 assert.deepEqual(cells,['70/100','70/100'],'both saved rows show a current deepened score');
 const alphaAi=events.indexOf('ai:alpha.example'),betaRead=events.findIndex(e=>e.startsWith('read:https://beta.example/services'));
 assert.ok(alphaAi>=0&&betaRead>alphaAi,'Alpha must be rescored before Beta\'s deep pages are read: '+JSON.stringify(events));
 const savedRows=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows;
 assert.deepEqual(savedRows.map(r=>r.deepPages.length),[1,1],'deep pages of every row survive the saved-scan checkpoints');
 w.close();
});

// A deeper attempt that fails must not cost the valid round-one score, and its rollback must
// never touch a row of another workspace's scan that shares the same id (Codex P1+P2, 15 Dec 2026).
function deepFailureHarness(opts={}){
 const w=runtime(),d=w.document,engine=require('../discovery-engine.js'),schema=require('../step2-brief-schema.js');
 const key='leadintel_customer_v2_state',ui=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');
 w.LeadIntelDiscovery=engine;w.LeadIntelStep2Brief=schema;w.LeadIntelTargeting=require('../targeting-policy.js');
 const profileFn=ui.slice(ui.indexOf('function companyQualificationProfile('),ui.indexOf('\n}',ui.indexOf('function companyQualificationProfile('))+2);
 w.LeadIntelDiscoveryUI={companyQualificationProfile:w.eval('(function(){const discoveryMarket=m=>m.market;const canonicalDomain=LeadIntelDiscovery.canonicalDomain;'+profileFn+';return companyQualificationProfile;})()')};
 const scoreFn=ui.slice(ui.indexOf('function companyFitScoreHtml('),ui.indexOf('function companyRankedCardHtml('));
 w.LeadIntelDiscoveryUI.companyFitScoreHtml=w.eval('(function(){const esc=String;'+scoreFn+';return companyFitScoreHtml;})()');
 const answers=Object.fromEntries(schema.FIELD_IDS.map(id=>[id,'Saved answer for '+id]));
 answers.priority_offers='Workforce rental';answers.ideal_customer='Danish steel contractors';
 const base={profile:{companyName:'Seller'},targetMarkets:['Denmark'],answers,market:{campaignRequirements:'Prioritize steel contractors.'}};
 const official=name=>opts.thin?name+'.':name+' rents certified welders to Danish steel contractors for peak loads and handles on-site installation across Denmark.';
 const rows=[{id:'one',name:'Alpha Tools',website:'https://alpha.example/',identityUrl:'https://alpha.example/',identityStatus:'verified',officialText:official('Alpha Tools'),selected:true,sourceUrl:'https://list.example/',quote:'Alpha Tools'}];
 if(opts.secondRow)rows.push({id:'two',name:'Beta Steel',website:'https://beta.example/',identityUrl:'https://beta.example/',identityStatus:'verified',officialText:official('Beta Steel'),selected:true,sourceUrl:'https://list.example/',quote:'Beta Steel'});
 for(let i=0;i<(opts.extraRows||0);i++){const n=i+3,name='Steel'+n+' Tools';rows.push({id:'r'+n,name,website:'https://c'+n+'.example/',identityUrl:'https://c'+n+'.example/',identityStatus:'verified',officialText:official(name),selected:true,sourceUrl:'https://list.example/',quote:name});}
 const hosts=rows.map(r=>r.website.replace('https://','').replace('/',''));
 w.localStorage.setItem(key,JSON.stringify({...base,websiteScans:{activeId:'scan-one',items:[{id:'scan-one',url:'https://list.example/',createdAt:new Date().toISOString(),rows}]}}));
 const aiCalls=[],reads=[];
 const h={w,d,key,aiCalls,reads,base,hosts,failDeepReads:false,onSecondAi:()=>({ok:false,json:async()=>({error:'AI unavailable'})})};
 w.fetch=async(path,options)=>{
   if(registerCall(options))return registerReply(options);
   if(path.includes('/scrape')){
     const url=JSON.parse(options.body).url;reads.push(url);
     const host=new w.URL(url).host;
     if(url==='https://'+host+'/')return {ok:true,json:async()=>({data:{metadata:{title:host},markdown:official(host),links:opts.twoLinks?['https://'+host+'/services/','https://'+host+'/projekter/']:['https://'+host+'/services/']}})};
     if(h.failDeepReads||(h.failProjekter&&url.includes('/projekter')))throw new Error('503 Service Unavailable');
     // Simulates the 180s operation deadline firing mid-read: the controller aborts, then the
     // in-flight fetch rejects, so deepen throws through assert() before reporting onFailure.
     if(h.abortMidDeepRead&&url.includes('/services')){d.querySelector('[data-scan-action="cancel"]')?.click();throw new Error('The operation was aborted.');}
     return {ok:true,json:async()=>({data:{metadata:{title:'Services'},markdown:'The services page describes steel contracting crews for Danish projects. '.repeat(6)}})};
   }
   const body=JSON.parse(options.body);aiCalls.push(body.prompt);
   if(aiCalls.length>1)return h.onSecondAi(w,body.prompt);
   if(h.onFirstAi)return h.onFirstAi(w,body.prompt);
   const companies=hosts.filter(domain=>body.prompt.includes(domain)).map(domain=>({domain,fit:72,buyerRole:'Contractor',relationship:'buyer',offerId:'offer-0',needStatus:'inferred',openQuestion:'q',reason:'The official text shows steel contracting that can absorb rented welders.',evidence:[{sourceId:'source-0',quoteId:'quote-0'}]}));
   return {ok:true,json:async()=>({text:JSON.stringify({companies})})};
 };
 return h;
}

test('a failed deeper call keeps the valid round-one score instead of replacing it with unavailable',async()=>{
 const {w,d,key,aiCalls}=deepFailureHarness();
 await wait();w.LeadIntelWebsiteScanUI.refresh();d.querySelector('#website-scanning-open').click();
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<60&&aiCalls.length<2;i++)await wait();
 for(let i=0;i<20;i++)await wait();
 assert.equal(aiCalls.length,2,'round one scored, then the deeper rescore was attempted once');
 assert.equal(d.querySelector('.website-scan-score-cell .company-row-score strong').textContent,'72/100','the round-one score survives the failed deeper call');
 const row=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows[0];
 assert.equal(row.assessment.buyerFit.fit,72,'the saved assessment is the round-one score, not a failure issue');
 assert.deepEqual(row.deepPages,[],'failed deep evidence is rolled back so the saved evidence key still matches');
 assert.match(row.assessment.deepIssue,/AI unavailable/,'the failure is kept on the row, not discarded');
 assert.match(d.querySelector('#website-scanning-results').textContent,/Deeper research failed/,'the failure is named next to the score');
 w.close();
});

test('an explicit fit check retries a failed deeper attempt and the retry can raise the score',async()=>{
 const h=deepFailureHarness(),{w,d,key,aiCalls}=h;
 await wait();w.LeadIntelWebsiteScanUI.refresh();d.querySelector('#website-scanning-open').click();
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<60&&aiCalls.length<2;i++)await wait();
 for(let i=0;i<20;i++)await wait();
 assert.equal(aiCalls.length,2,'the first deeper attempt failed once');
 assert.match(JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows[0].assessment.deepIssue||'',/AI unavailable/);
 h.onSecondAi=()=>({ok:true,json:async()=>({text:JSON.stringify({companies:[{domain:'alpha.example',fit:78,buyerRole:'Contractor',relationship:'buyer',offerId:'offer-0',needStatus:'inferred',openQuestion:'q',reason:'The services page shows steel contracting crews that can absorb rented welders.',evidence:[{sourceId:'source-0',quoteId:'quote-0'}]}]})})});
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<60&&aiCalls.length<3;i++)await wait();
 for(let i=0;i<20;i++)await wait();
 assert.equal(aiCalls.length,3,'the explicit retry made exactly one more provider call');
 assert.equal(d.querySelector('.website-scan-score-cell .company-row-score strong').textContent,'78/100','the retried deeper score replaces the round-one score');
 const row=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows[0];
 assert.equal(row.assessment.buyerFit.fit,78);
 assert.equal(row.assessment.deepIssue,undefined,'a successful retry clears the failure marker');
 assert.equal(row.deepPages.length,1,'the retried deep evidence is stored');
 w.close();
});

test('a deeper-call rollback never touches a same-id row of another workspace scan',async()=>{
 const h=deepFailureHarness(),{w,d,key,aiCalls}=h;
 h.onSecondAi=win=>{
   win.LeadIntelServerBridge.workspace.id='w2';
   const next=JSON.parse(JSON.stringify(h.base));
   next.websiteScans={activeId:'scan-two',items:[{id:'scan-two',url:'https://w2.example/',createdAt:new Date().toISOString(),rows:[{id:'one',name:'Omega Steel',website:'https://omega.example/',identityUrl:'https://omega.example/',identityStatus:'verified',officialText:'Omega Steel fabricates heavy structures for industrial clients across Denmark.',selected:true,deepPages:[{url:'https://omega.example/own',text:'W'.repeat(250)}],fitLinks:['https://omega.example/own']}]}]};
   win.localStorage.setItem(key,JSON.stringify(next));
   win.dispatchEvent(new win.CustomEvent('leadintel:workspace-changed'));
   return {ok:false,json:async()=>({error:'AI unavailable'})};
 };
 await wait();w.LeadIntelWebsiteScanUI.refresh();d.querySelector('#website-scanning-open').click();
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<60&&aiCalls.length<2;i++)await wait();
 for(let i=0;i<20;i++)await wait();
 const row=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows[0];
 assert.equal(row.name,'Omega Steel','the switched workspace scan is what remains stored');
 assert.deepEqual(row.deepPages.map(p=>p.url),['https://omega.example/own'],'the other workspace row keeps its own deep evidence untouched');
 assert.equal(row.assessment,undefined,'no assessment of the old run leaks into the other workspace row');
 w.close();
});

test('failed deeper page reads are stamped on the row and an explicit fit check retries them',async()=>{
 const h=deepFailureHarness(),{w,d,key,aiCalls}=h;
 h.failDeepReads=true;
 await wait();w.LeadIntelWebsiteScanUI.refresh();d.querySelector('#website-scanning-open').click();
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<60&&!aiCalls.length;i++)await wait();
 for(let i=0;i<30;i++)await wait();
 assert.equal(aiCalls.length,1,'only round one called the AI; no deep page could be read');
 let row=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows[0];
 assert.equal(row.assessment.buyerFit.fit,72,'the round-one score stands');
 assert.match(row.assessment.deepIssue||'',/503/,'the failed page read is stamped on the row');
 h.failDeepReads=false;
 h.onSecondAi=()=>({ok:true,json:async()=>({text:JSON.stringify({companies:[{domain:'alpha.example',fit:78,buyerRole:'Contractor',relationship:'buyer',offerId:'offer-0',needStatus:'inferred',openQuestion:'q',reason:'The services page shows steel contracting crews that can absorb rented welders.',evidence:[{sourceId:'source-0',quoteId:'quote-0'}]}]})})});
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<60&&aiCalls.length<2;i++)await wait();
 for(let i=0;i<20;i++)await wait();
 assert.equal(aiCalls.length,2,'the retry re-read the pages and made one more provider call');
 row=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows[0];
 assert.equal(row.assessment.buyerFit.fit,78,'the retried deeper score replaces the round-one score');
 assert.equal(row.assessment.deepIssue,undefined);
 assert.equal(row.deepPages.length,1);
 w.close();
});

test('a deselected company with a failed deeper attempt is not retried from another row\'s fit check',async()=>{
 const h=deepFailureHarness({secondRow:true,thin:true}),{w,d,key,aiCalls,reads}=h;
 h.failDeepReads=true;
 await wait();w.LeadIntelWebsiteScanUI.refresh();d.querySelector('#website-scanning-open').click();
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<80;i++)await wait();
 const stamped=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows;
 assert.match(stamped[0].assessment.deepIssue||'',/503/);
 assert.match(stamped[1].assessment.deepIssue||'',/503/);
 d.querySelector('[data-scan-selected="two"]').click();
 await wait();
 h.failDeepReads=false;reads.length=0;
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<80;i++)await wait();
 assert.ok(!reads.some(url=>url.includes('beta.example')),'the deselected company gets no page reads: '+JSON.stringify(reads));
 assert.ok(aiCalls.every(prompt=>!prompt.includes('beta.example')),'the deselected company is never re-assessed');
 const rows=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows;
 assert.equal(rows[0].assessment.buyerFit.fit,72,'the selected company got its deeper score');
 assert.equal(rows[0].deepPages.length,1);
 assert.match(rows[1].assessment.deepIssue||'',/503/,'the deselected company keeps its failed state untouched');
 assert.deepEqual(rows[1].deepPages,[]);
 w.close();
});

test('a failed deeper attempt is named on a row that has no score yet',async()=>{
 const h=deepFailureHarness({thin:true}),{w,d,key}=h;
 h.failDeepReads=true;
 await wait();w.LeadIntelWebsiteScanUI.refresh();d.querySelector('#website-scanning-open').click();
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<80;i++)await wait();
 const row=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows[0];
 assert.match(row.assessment.deepIssue||'',/503/);
 assert.equal(row.assessment.buyerFit,null,'no score exists for the insufficient round-one row');
 const text=d.querySelector('#website-scanning-results').textContent;
 assert.match(text,/Deeper research failed · 503/,'the awaiting-score cell names the failed deeper attempt');
 assert.match(text,/retries the deeper read/,'the retry guidance is shown');
 w.close();
});

test('a deepened row whose page text was dropped is re-read even when round one no longer looks thin',async()=>{
 const scored=fit=>(win,prompt)=>({ok:true,json:async()=>({text:JSON.stringify({companies:[{domain:'alpha.example',fit,buyerRole:'Contractor',relationship:'buyer',offerId:'offer-0',needStatus:'inferred',openQuestion:'q',reason:'The official pages show steel contracting crews that can absorb rented welders.',evidence:[{sourceId:'source-0',quoteId:'quote-0'}]}]})})});
 const h=deepFailureHarness(),{w,d,key}=h;
 h.onSecondAi=scored(78);
 await wait();w.LeadIntelWebsiteScanUI.refresh();d.querySelector('#website-scanning-open').click();
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<80;i++)await wait();
 const state=JSON.parse(w.localStorage.getItem(key)),row=state.websiteScans.items[0].rows[0];
 assert.equal(row.assessment.buyerFit.fit,78);assert.equal(row.deepPages.length,1);
 w.close();
 // After the reload the row also carries an official brief page, so round one has two evidence
 // URLs and the ordinary thin predicate would not deepen it again.
 row.brief={version:'v',checkedAt:'',status:'complete',fields:{whatTheyDo:{text:'Rents welders.',quote:'Alpha Tools rents certified welders to Danish steel contractors for peak loads.',url:'https://alpha.example/about',evidenceKind:'official_page'}}};
 delete require.cache[require.resolve('../website-scanning.js')];
 const h2=deepFailureHarness();
 h2.w.localStorage.setItem(key,JSON.stringify(state));
 h2.onFirstAi=scored(70);h2.onSecondAi=scored(80);
 await wait();h2.w.LeadIntelWebsiteScanUI.refresh();h2.d.querySelector('#website-scanning-open').click();await wait();
 h2.d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<80;i++)await wait();
 assert.ok(h2.reads.some(url=>url.endsWith('/services')),'the dropped deep page is read again: '+JSON.stringify(h2.reads));
 const after=JSON.parse(h2.w.localStorage.getItem(key)).websiteScans.items[0].rows[0];
 assert.equal(after.deepPages.length,1,'the deep evidence is restored, not silently replaced by a shallower score');
 assert.equal(after.assessment.buyerFit.fit,80,'the final score is the deeper rescore');
 h2.w.close();
});

test('Companies research reuses a deepened scan fit through the fingerprint-aware key',async()=>{
 const h=deepFailureHarness(),{w,d,key}=h;
 h.onSecondAi=()=>({ok:true,json:async()=>({text:JSON.stringify({companies:[{domain:'alpha.example',fit:78,buyerRole:'Contractor',relationship:'buyer',offerId:'offer-0',needStatus:'inferred',openQuestion:'q',reason:'The services page shows steel contracting crews that can absorb rented welders.',evidence:[{sourceId:'source-0',quoteId:'quote-0'}]}]})})});
 await wait();w.LeadIntelWebsiteScanUI.refresh();d.querySelector('#website-scanning-open').click();
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<80;i++)await wait();
 const main=JSON.parse(w.localStorage.getItem(key)),row=main.websiteScans.items[0].rows[0];
 assert.equal(row.deepPages.length,1);assert.match(row.assessment.evidenceKey,/\|deep:/);
 const S=w.LeadIntelWebsiteScanning,engine=w.LeadIntelDiscovery,profile=w.LeadIntelDiscoveryUI.companyQualificationProfile(main);
 const reused=S.reusableScanFit(row,{company:'Alpha Tools',domain:'alpha.example',evidence:[]},engine,profile);
 assert.equal(reused.buyerFit?.fit,78,'the deepened scan score is reused, not re-checked with another AI call');
 assert.equal(reused.evidence.length,2,'the scan evidence, deep page included, travels with it');
 const extra=S.reusableScanFit(row,{company:'Alpha Tools',domain:'alpha.example',evidence:[{url:'https://alpha.example/about',title:'About',text:'Alpha Tools wins a new contract for a Danish bridge project this spring and hires crews.',sourceRead:true,evidenceKind:'source_excerpt'}]},engine,profile);
 assert.equal(extra.buyerFit,undefined,'different first-party Companies evidence still forces a fresh check');
 w.close();
});

test('an interrupted preliminary assessment still marks its already-scored thin rows for deeper research',async()=>{
 // Five rows = two batches of four and one. The second batch call cancels the operation, so the
 // first four rows keep valid homepage-only scores while the whole assessment rejects.
 const h=deepFailureHarness({secondRow:true,extraRows:3}),{w,d,key,aiCalls,reads,hosts}=h;
 const scoredFor=(prompt,fit)=>({ok:true,json:async()=>({text:JSON.stringify({companies:hosts.filter(domain=>prompt.includes(domain)).map(domain=>({domain,fit,buyerRole:'Contractor',relationship:'buyer',offerId:'offer-0',needStatus:'inferred',openQuestion:'q',reason:'The official text shows steel contracting that can absorb rented welders.',evidence:[{sourceId:'source-0',quoteId:'quote-0'}]}))})})});
 let cancelSecondBatch=true;
 h.onSecondAi=(win,prompt)=>{
   // The batches run concurrently: hold this one until the first batch has saved its scores,
   // then cancel, as a real deadline would land while a slower batch is still in flight.
   if(cancelSecondBatch){cancelSecondBatch=false;return (async()=>{for(let i=0;i<40&&!JSON.parse(win.localStorage.getItem(key)).websiteScans.items[0].rows.some(r=>r.assessment?.buyerFit);i++)await wait();d.querySelector('[data-scan-action="cancel"]')?.click();throw new Error('The operation was aborted.');})();}
   return scoredFor(prompt,78);
 };
 await wait();w.LeadIntelWebsiteScanUI.refresh();d.querySelector('#website-scanning-open').click();
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<100;i++)await wait();
 let rows=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows;
 const scored=rows.filter(r=>r.assessment?.buyerFit?.fit===72);
 assert.ok(scored.length>=1,'at least one preliminary batch saved scores before the interruption');
 for(const row of scored)assert.match(row.assessment.deepIssue||'',/interrupted/i,'scored thin row '+row.id+' is marked for deeper research');
 assert.ok(!reads.some(url=>url.includes('/services')),'no deep page was read during the interrupted run');
 reads.length=0;
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<200;i++)await wait();
 for(const row of scored){const host=hosts[rows.indexOf(row)];assert.ok(reads.some(url=>url.includes(host+'/services')),'the next fit check deepens '+host+': '+JSON.stringify(reads));}
 rows=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows;
 for(const row of rows.filter(r=>scored.some(s=>s.id===r.id)))assert.equal(row.assessment.deepIssue,undefined,'the marker clears after the deeper rescore on '+row.id);
 w.close();
});

test('an interruption on one row leaves every unvisited thin row retriable on the next fit check',async()=>{
 const h=deepFailureHarness({secondRow:true}),{w,d,key,aiCalls,reads}=h;
 h.abortMidDeepRead=true;
 await wait();w.LeadIntelWebsiteScanUI.refresh();d.querySelector('#website-scanning-open').click();
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<80;i++)await wait();
 let rows=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows;
 assert.equal(rows[0].assessment.buyerFit.fit,72,'the interrupted row keeps its round-one score');
 assert.match(rows[0].assessment.deepIssue||'',/canceled|interrupted/i,'the interrupted row is stamped');
 assert.equal(rows[1].assessment.buyerFit.fit,72,'the unvisited row keeps its round-one score');
 assert.match(rows[1].assessment.deepIssue||'',/interrupted/i,'the unvisited thin row is stamped retriable too');
 h.abortMidDeepRead=false;reads.length=0;
 h.onSecondAi=(win,prompt)=>({ok:true,json:async()=>({text:JSON.stringify({companies:['alpha.example','beta.example'].filter(domain=>prompt.includes(domain)).map(domain=>({domain,fit:78,buyerRole:'Contractor',relationship:'buyer',offerId:'offer-0',needStatus:'inferred',openQuestion:'q',reason:'The services page shows steel contracting crews that can absorb rented welders.',evidence:[{sourceId:'source-0',quoteId:'quote-0'}]}))})})});
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<120;i++)await wait();
 assert.ok(reads.some(url=>url.includes('beta.example/services')),'the next fit check finishes the unvisited row\'s deeper read: '+JSON.stringify(reads));
 rows=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows;
 assert.equal(rows[0].assessment.buyerFit.fit,78,'the interrupted row is rescored');
 assert.equal(rows[1].assessment.buyerFit.fit,78,'the unvisited row is deepened and rescored');
 assert.equal(rows[0].assessment.deepIssue,undefined);
 assert.equal(rows[1].assessment.deepIssue,undefined);
 assert.equal(rows[1].deepPages.length,1,'the unvisited row\'s deep evidence is stored');
 w.close();
});

test('an unscored partial deeper failure survives the next check\'s reassessment and retries the page',async()=>{
 const h=deepFailureHarness({thin:true,twoLinks:true}),{w,d,key,aiCalls,reads}=h;
 h.failProjekter=true;
 // The rescore on the one readable page completes but stays unscored, so the row keeps its
 // deep page AND re-enters pending on the next click (buyerFit is still null).
 const insufficient=()=>({ok:true,json:async()=>({text:JSON.stringify({companies:[{domain:'alpha.example',fit:null,offerId:null,relationship:'unverified',evidenceStatus:'insufficient',reason:'Operating evidence too thin.',evidence:[]}]})})});
 h.onFirstAi=insufficient;h.onSecondAi=insufficient;
 await wait();w.LeadIntelWebsiteScanUI.refresh();d.querySelector('#website-scanning-open').click();
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<80;i++)await wait();
 let row=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows[0];
 assert.equal(row.assessment.buyerFit,null,'the rescore on the readable page stayed unscored');
 assert.equal(row.deepPages.length,1,'the successful read is kept');
 assert.match(row.assessment.deepIssue||'',/503/,'the failed page is stamped');
 h.failProjekter=false;reads.length=0;
 const scored=fit=>({ok:true,json:async()=>({text:JSON.stringify({companies:[{domain:'alpha.example',fit,buyerRole:'Contractor',relationship:'buyer',offerId:'offer-0',needStatus:'inferred',openQuestion:'q',reason:'The projects page shows steel contracting crews that can absorb rented welders.',evidence:[{sourceId:'source-0',quoteId:'quote-0'}]}]})})});
 h.onSecondAi=()=>scored(80);
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<80;i++)await wait();
 assert.ok(reads.some(url=>url.includes('/projekter')),'the next fit check still retries the failed page after the reassessment: '+JSON.stringify(reads));
 row=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows[0];
 assert.equal(row.deepPages.length,2,'the recovered page joins the deep evidence');
 assert.equal(row.assessment.buyerFit.fit,80,'the final score covers both deep pages');
 assert.equal(row.assessment.deepIssue,undefined,'the settled failure marker is cleared');
 w.close();
});

test('a deadline that interrupts the deeper read keeps the score retriable on the next fit check',async()=>{
 const h=deepFailureHarness(),{w,d,key,aiCalls,reads}=h;
 h.abortMidDeepRead=true;
 await wait();w.LeadIntelWebsiteScanUI.refresh();d.querySelector('#website-scanning-open').click();
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<80;i++)await wait();
 assert.equal(aiCalls.length,1,'the interrupted run scored round one only');
 let row=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows[0];
 assert.equal(row.assessment.buyerFit.fit,72,'the round-one score survives the interrupted deeper read');
 assert.match(row.assessment.deepIssue||'',/canceled|interrupted/i,'the interrupted attempt is stamped on the row');
 assert.ok(!row.deepPages?.length,'no partial deep evidence is kept past the interruption');
 h.abortMidDeepRead=false;reads.length=0;
 h.onSecondAi=()=>({ok:true,json:async()=>({text:JSON.stringify({companies:[{domain:'alpha.example',fit:78,buyerRole:'Contractor',relationship:'buyer',offerId:'offer-0',needStatus:'inferred',openQuestion:'q',reason:'The services page shows steel contracting crews that can absorb rented welders.',evidence:[{sourceId:'source-0',quoteId:'quote-0'}]}]})})});
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<60&&aiCalls.length<2;i++)await wait();
 for(let i=0;i<20;i++)await wait();
 assert.ok(reads.some(url=>url.includes('/services')),'the next explicit fit check retries the interrupted page read: '+JSON.stringify(reads));
 assert.equal(aiCalls.length,2,'the retry rescored once');
 row=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows[0];
 assert.equal(row.assessment.buyerFit.fit,78,'the retried deeper score replaces the round-one score');
 assert.equal(row.assessment.deepIssue,undefined,'a successful retry clears the interruption marker');
 assert.equal(row.deepPages.length,1);
 w.close();
});

test('a partial deeper read keeps the new score, names the unread page and retries only it',async()=>{
 const h=deepFailureHarness({twoLinks:true}),{w,d,key,aiCalls,reads}=h;
 h.failProjekter=true;
 h.onSecondAi=()=>({ok:true,json:async()=>({text:JSON.stringify({companies:[{domain:'alpha.example',fit:78,buyerRole:'Contractor',relationship:'buyer',offerId:'offer-0',needStatus:'inferred',openQuestion:'q',reason:'The services page shows steel contracting crews that can absorb rented welders.',evidence:[{sourceId:'source-0',quoteId:'quote-0'}]}]})})});
 await wait();w.LeadIntelWebsiteScanUI.refresh();d.querySelector('#website-scanning-open').click();
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<60&&aiCalls.length<2;i++)await wait();
 for(let i=0;i<20;i++)await wait();
 assert.equal(aiCalls.length,2,'round one plus one deeper rescore on the page that could be read');
 let row=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows[0];
 assert.equal(row.assessment.buyerFit.fit,78,'the score from the readable deep page is kept');
 assert.equal(row.deepPages.length,1,'the successful read is stored');
 assert.match(row.assessment.deepIssue||'',/503/,'the failed page is stamped as a partial failure');
 assert.match(d.querySelector('#website-scanning-results').textContent,/Deeper research failed/);
 h.failProjekter=false;reads.length=0;
 h.onSecondAi=()=>({ok:true,json:async()=>({text:JSON.stringify({companies:[{domain:'alpha.example',fit:80,buyerRole:'Contractor',relationship:'buyer',offerId:'offer-0',needStatus:'inferred',openQuestion:'q',reason:'The projects page shows steel contracting crews that can absorb rented welders.',evidence:[{sourceId:'source-0',quoteId:'quote-0'}]}]})})});
 d.querySelector('[data-scan-action="assess"]').click();
 for(let i=0;i<60&&aiCalls.length<3;i++)await wait();
 for(let i=0;i<20;i++)await wait();
 assert.ok(reads.some(url=>url.includes('/projekter')),'the retry reads the page that failed');
 assert.ok(!reads.some(url=>url.endsWith('/services')),'the already-read page is not fetched again: '+JSON.stringify(reads));
 row=JSON.parse(w.localStorage.getItem(key)).websiteScans.items[0].rows[0];
 assert.equal(row.assessment.buyerFit.fit,80,'the rescore covers the recovered page');
 assert.equal(row.deepPages.length,2,'both deep pages are stored after the retry');
 assert.equal(row.assessment.deepIssue,undefined,'the partial-failure marker is cleared');
 w.close();
});
test('fit panel shows each size figure once with its source, names each rule, and the Source evidence column shows the scored quote (Nordisk Staal, 16 Dec 2026)',async()=>{
 const w=runtime(),d=w.document,engine=require('../discovery-engine.js'),schema=require('../step2-brief-schema.js');
 const key='leadintel_customer_v2_state',ui=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');
 w.LeadIntelDiscovery=engine;w.LeadIntelStep2Brief=schema;w.LeadIntelTargeting=require('../targeting-policy.js');
 const profileFn=ui.slice(ui.indexOf('function companyQualificationProfile('),ui.indexOf('\n}',ui.indexOf('function companyQualificationProfile('))+2);
 w.LeadIntelDiscoveryUI={companyQualificationProfile:w.eval('(function(){const discoveryMarket=m=>m.market;const canonicalDomain=LeadIntelDiscovery.canonicalDomain;'+profileFn+';return companyQualificationProfile;})()')};
 const scoreFn=ui.slice(ui.indexOf('function companyFitScoreHtml('),ui.indexOf('function companyRankedCardHtml('));
 w.LeadIntelDiscoveryUI.companyFitScoreHtml=w.eval('(function(){const esc=String;'+scoreFn+';return companyFitScoreHtml;})()');
 const answers=Object.fromEntries(schema.FIELD_IDS.map(id=>[id,'Saved answer for '+id]));
 answers.priority_offers='Workforce rental and steel manufacturing';
 answers.ideal_customer='Second priority: Metalworking companies. For these second-priority companies: mid-size, more than 30 and less than 250 employees, more than 3 million and less than 150 million turnover.';
 answers.exclusions='Companies with less than 30 employees. Companies with less than 3 million turnover.';
 w.localStorage.setItem(key,JSON.stringify({profile:{companyName:'Seller'},targetMarkets:['Denmark'],answers}));
 const quote='Nordisk Staal designs, builds and installs custom steel structures of all kinds.';
 const text=quote+' Today, Nordisk Staal has grown and there are approximately 50-55 employees.';
 w.fetch=async(path,options)=>{
   if(registerCall(options))return registerReply(options);
   if(path.includes('/websites/contacts'))return {ok:true,json:async()=>({url:'https://nordisk-staal.dk/en/',fastResearch:true,rows:[{id:'one',name:'Nordisk Staal',website:'https://nordisk-staal.dk/en/',identityUrl:'https://nordisk-staal.dk/en/',identityStatus:'verified',officialText:text,quote:'Nordisk Staal - Experts in tailor-made steel structures',sourceUrl:'https://nordisk-staal.dk/en/',selected:true}]})};
   return {ok:true,json:async()=>({text:JSON.stringify({companies:[{domain:'nordisk-staal.dk',fit:65,buyerRole:'Production Manager',relationship:'buyer',needStatus:'inferred',offerId:'offer-0',reason:'Adjacent steel fabricator that could rent skilled workforce for peak projects.',openQuestion:'Do you hire in welders at peak load?',evidence:[{sourceId:'source-0',quote}]}]})})};
 };
 await wait();d.querySelector('#website-scanning-open').click();
 const input=d.querySelector('#website-scanning-url');input.value='https://nordisk-staal.dk/en/';input.dispatchEvent(new w.Event('input',{bubbles:true}));
 d.querySelector('[data-scan-action="scan"]').click();await wait();await wait();
 const facts=[...d.querySelectorAll('.website-scan-fact')];
 assert.deepEqual(facts.map(f=>f.dataset.fact),['Headcount','Turnover'],'each figure appears once');
 assert.match(facts[0].textContent,/approximately 50-55 employees/);
 assert.deepEqual([...facts[0].querySelectorAll('li')].map(li=>li.textContent),['Reference only · more than 30 and fewer than 250 preferred for second-priority companies · Matches project brief','Reference only · fewer than 30 avoided · Matches project brief']);
 assert.match(facts[1].textContent,/not published on the checked pages/);
 assert.doesNotMatch(d.querySelector('#website-scanning-results').textContent,/only for|Headcount · Unknown/);
 const basis=d.querySelector('.website-scan-company-row td:nth-child(4) .website-scan-fit-basis');
 assert.ok(basis,'the Source evidence column shows the scored quote');
 assert.equal(basis.querySelector('blockquote').textContent,quote);
});

test('every Danish company in a scan is looked up in CVR before its fit check; the register count wins and a failed lookup is shown, never skipped (16 Dec 2026)',async()=>{
 const lookups=[];
 globalThis.registerFacts=body=>{lookups.push(body);return lookups.length===1?{status:'found',registry:'DK-CVR',country:'DK',id:'26119715',name:'NORDISK STAAL A/S',active:true,statusLabel:'NORMAL',industry:{code:'251100',label:'Fremstilling af metalkonstruktioner'},employees:{count:52},founded:'2003-04-01',source:{name:'CVR',url:'https://apicvr.dk/api/v1/26119715',checkedAt:'2026-12-16T05:00:00.000Z'}}:{status:'unavailable',registry:'DK-CVR'};};
 try{
 const w=runtime(),d=w.document,engine=require('../discovery-engine.js'),schema=require('../step2-brief-schema.js');
 const key='leadintel_customer_v2_state',ui=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');
 w.LeadIntelDiscovery=engine;w.LeadIntelStep2Brief=schema;w.LeadIntelTargeting=require('../targeting-policy.js');
 const profileFn=ui.slice(ui.indexOf('function companyQualificationProfile('),ui.indexOf('\n}',ui.indexOf('function companyQualificationProfile('))+2);
 w.LeadIntelDiscoveryUI={companyQualificationProfile:w.eval('(function(){const discoveryMarket=m=>m.market;const canonicalDomain=LeadIntelDiscovery.canonicalDomain;'+profileFn+';return companyQualificationProfile;})()')};
 const scoreFn=ui.slice(ui.indexOf('function companyFitScoreHtml('),ui.indexOf('function companyRankedCardHtml('));
 w.LeadIntelDiscoveryUI.companyFitScoreHtml=w.eval('(function(){const esc=String;'+scoreFn+';return companyFitScoreHtml;})()');
 const answers=Object.fromEntries(schema.FIELD_IDS.map(id=>[id,'Saved answer for '+id]));
 answers.priority_offers='Workforce rental and steel manufacturing';
 answers.ideal_customer='Second priority: Metalworking companies. For these second-priority companies: mid-size, more than 30 and less than 250 employees, more than 3 million and less than 150 million turnover.';
 answers.exclusions='Companies with less than 30 employees. Companies with less than 3 million turnover.';
 w.localStorage.setItem(key,JSON.stringify({profile:{companyName:'Seller'},targetMarkets:['Denmark'],answers}));
 const quote='Nordisk Staal designs, builds and installs custom steel structures of all kinds.';
 const text=quote+' Today, Nordisk Staal has grown and there are approximately 50-55 employees.';
 w.fetch=async(path,options)=>{
   if(registerCall(options))return registerReply(options);
   if(path.includes('/websites/contacts'))return {ok:true,json:async()=>({url:'https://nordisk-staal.dk/en/',fastResearch:true,rows:[{id:'one',name:'Nordisk Staal',website:'https://nordisk-staal.dk/en/',identityUrl:'https://nordisk-staal.dk/en/',identityStatus:'verified',officialText:text,quote:'Nordisk Staal - Experts in tailor-made steel structures',sourceUrl:'https://nordisk-staal.dk/en/',selected:true}]})};
   return {ok:true,json:async()=>({text:JSON.stringify({companies:[{domain:'nordisk-staal.dk',fit:65,buyerRole:'Production Manager',relationship:'buyer',needStatus:'inferred',offerId:'offer-0',reason:'Adjacent steel fabricator that could rent skilled workforce for peak projects.',openQuestion:'Do you hire in welders at peak load?',evidence:[{sourceId:'source-0',quote}]}]})})};
 };
 await wait();d.querySelector('#website-scanning-open').click();
 const input=d.querySelector('#website-scanning-url');input.value='https://nordisk-staal.dk/en/';input.dispatchEvent(new w.Event('input',{bubbles:true}));
 d.querySelector('[data-scan-action="scan"]').click();await wait();await wait();
 assert.equal(lookups.length,1);assert.equal(lookups[0].market,'Denmark');assert.equal(lookups[0].company,'Nordisk Staal');assert.match(lookups[0].pages[0].text,/50-55 employees/);
 const line=d.querySelector('.website-scan-register');
 assert.equal(line.dataset.registerStatus,'found');
 assert.match(line.textContent,/CVR 26119715 · NORDISK STAAL A\/S · active · 52 employees · industry 251100/);
 assert.equal(line.querySelector('a').getAttribute('href'),'https://datacvr.virk.dk/enhed/virksomhed/26119715');
 const head=d.querySelector('.website-scan-fact[data-fact="Headcount"]');
 assert.match(head.textContent,/CVR register · 52 employees/,'the register count is the headcount source');
 }finally{delete globalThis.registerFacts;}
});
test('a CVR lookup that fails is shown beside the score as failed, and the site headcount still counts (16 Dec 2026)',async()=>{
 const lookups=[];
 globalThis.registerFacts=body=>{lookups.push(body);return lookups.length===99?{status:'found',registry:'DK-CVR',country:'DK',id:'26119715',name:'NORDISK STAAL A/S',active:true,statusLabel:'NORMAL',industry:{code:'251100',label:'Fremstilling af metalkonstruktioner'},employees:{count:52},founded:'2003-04-01',source:{name:'CVR',url:'https://apicvr.dk/api/v1/26119715',checkedAt:'2026-12-16T05:00:00.000Z'}}:{status:'unavailable',registry:'DK-CVR'};};
 try{
 const w=runtime(),d=w.document,engine=require('../discovery-engine.js'),schema=require('../step2-brief-schema.js');
 const key='leadintel_customer_v2_state',ui=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');
 w.LeadIntelDiscovery=engine;w.LeadIntelStep2Brief=schema;w.LeadIntelTargeting=require('../targeting-policy.js');
 const profileFn=ui.slice(ui.indexOf('function companyQualificationProfile('),ui.indexOf('\n}',ui.indexOf('function companyQualificationProfile('))+2);
 w.LeadIntelDiscoveryUI={companyQualificationProfile:w.eval('(function(){const discoveryMarket=m=>m.market;const canonicalDomain=LeadIntelDiscovery.canonicalDomain;'+profileFn+';return companyQualificationProfile;})()')};
 const scoreFn=ui.slice(ui.indexOf('function companyFitScoreHtml('),ui.indexOf('function companyRankedCardHtml('));
 w.LeadIntelDiscoveryUI.companyFitScoreHtml=w.eval('(function(){const esc=String;'+scoreFn+';return companyFitScoreHtml;})()');
 const answers=Object.fromEntries(schema.FIELD_IDS.map(id=>[id,'Saved answer for '+id]));
 answers.priority_offers='Workforce rental and steel manufacturing';
 answers.ideal_customer='Second priority: Metalworking companies. For these second-priority companies: mid-size, more than 30 and less than 250 employees, more than 3 million and less than 150 million turnover.';
 answers.exclusions='Companies with less than 30 employees. Companies with less than 3 million turnover.';
 w.localStorage.setItem(key,JSON.stringify({profile:{companyName:'Seller'},targetMarkets:['Denmark'],answers}));
 const quote='Nordisk Staal designs, builds and installs custom steel structures of all kinds.';
 const text=quote+' Today, Nordisk Staal has grown and there are approximately 50-55 employees.';
 w.fetch=async(path,options)=>{
   if(registerCall(options))return registerReply(options);
   if(path.includes('/websites/contacts'))return {ok:true,json:async()=>({url:'https://nordisk-staal.dk/en/',fastResearch:true,rows:[{id:'one',name:'Nordisk Staal',website:'https://nordisk-staal.dk/en/',identityUrl:'https://nordisk-staal.dk/en/',identityStatus:'verified',officialText:text,quote:'Nordisk Staal - Experts in tailor-made steel structures',sourceUrl:'https://nordisk-staal.dk/en/',selected:true}]})};
   return {ok:true,json:async()=>({text:JSON.stringify({companies:[{domain:'nordisk-staal.dk',fit:65,buyerRole:'Production Manager',relationship:'buyer',needStatus:'inferred',offerId:'offer-0',reason:'Adjacent steel fabricator that could rent skilled workforce for peak projects.',openQuestion:'Do you hire in welders at peak load?',evidence:[{sourceId:'source-0',quote}]}]})})};
 };
 await wait();d.querySelector('#website-scanning-open').click();
 const input=d.querySelector('#website-scanning-url');input.value='https://nordisk-staal.dk/en/';input.dispatchEvent(new w.Event('input',{bubbles:true}));
 d.querySelector('[data-scan-action="scan"]').click();await wait();await wait();
 assert.equal(lookups.length,1);assert.equal(lookups[0].market,'Denmark');assert.equal(lookups[0].company,'Nordisk Staal');assert.match(lookups[0].pages[0].text,/50-55 employees/);
 const line=d.querySelector('.website-scan-register');
 assert.equal(line.dataset.registerStatus,'unavailable');
 assert.match(line.textContent,/CVR register check failed · the register could not be reached\. Check company fit retries it\./);
 assert.match(d.querySelector('.website-scan-fact[data-fact="Headcount"]').textContent,/approximately 50-55 employees/);
 d.querySelector('[data-scan-action="save-scan"]').click();await wait();
 const saved=JSON.parse(w.localStorage.getItem('leadintel_customer_v2_state')).websiteScans.items[0].rows[0];
 assert.equal(saved.register.status,'unavailable','the failure is kept, so the next fit check retries it');
 }finally{delete globalThis.registerFacts;}
});
test('the CVR register step follows the scanned company\'s own country, not the seller\'s target markets (Codex P2)',()=>{
 const S=require('../website-scanning.js'),dk=['Denmark'];
 assert.equal(S.registerMarket({website:'https://nordisk-staal.dk/'},[]),'Denmark');
 assert.equal(S.registerIdentityRequired({website:'https://nordisk-staal.dk/'}),false);
 for(const site of ['https://www.liljassvets.se/','https://stal.no/','https://firma.de/','https://ercon.lv/'])assert.equal(S.registerMarket({website:site},dk),'',site);
 assert.equal(S.registerMarket({website:'https://acme-steel.com/'},dk),'Denmark');
 assert.equal(S.registerIdentityRequired({website:'https://acme-steel.com/'}),true);
 assert.equal(S.registerMarket({website:'https://acme-steel.com/'},['Norway']),'');
});

const publicRow={id:'one',name:'Nordvik Toys',website:'https://alpha.example/',identityUrl:'https://alpha.example/',identityStatus:'verified',officialText:'',selected:true,siteReading:'refused',
 publicEvidence:[{url:'https://trade.example/nordvik',title:'Nordvik Toys',text:'Nordvik Toys (www.alpha.example) designs wooden toys for children and sells them through its own shops.'}]};
test('a website that refuses reading is scored on public sources, says so, and is not read again',async()=>{
 const toys={companies:[{domain:'alpha.example',fit:3,relationship:'unrelated',evidenceStatus:'sufficient',offerId:null,reason:'The company designs wooden toys. It has no steel work or site crews that could use the offers.',buyerRole:'Not a buyer',needStatus:'inferred',openQuestion:'',relevantSignalUrls:[],evidence:[{sourceId:'source-0',quoteId:'quote-0'}]}]};
 const {w,calls}=scanFitRuntime(()=>toys);
 const plain=w.fetch;w.fetch=async(path,options)=>path.includes('/websites/contacts')&&!registerCall(options)?{ok:true,json:async()=>({url:'https://alpha.example/',fastResearch:true,rows:[publicRow]})}:plain(path,options);
 const cell=await runScan(w);
 assert.match(cell,/\b3\/100/);assert.match(cell,/designs wooden toys/);assert.match(cell,/does not allow automatic reading/);assert.match(cell,/Public source/);
 assert.doesNotMatch(cell,/Company source/);
 assert.match(calls.prompts[0],/designs wooden toys for children/);assert.match(calls.prompts[0],/salesperson in plain words/);
 assert.match(calls.prompts[0],/one that any company with staff, buildings, production or growing sales could have, there is no match/);
 assert.deepEqual(calls.reads,[],'the site that refused us is left alone');
 assert.equal(w.document.querySelector('[data-scan-action="buyers"]').disabled,false,'Find buyers is offered at any score');
 w.close();
});
test('public sources count only for a scanned website, never for a company of another search',()=>{
 const engine=require('../discovery-engine.js'),S=require('../website-scanning.js');
 const [row]=S.normalizeSnapshot({url:'https://alpha.example/',rows:[publicRow]}).rows;
 assert.equal(row.siteReading,'refused');assert.equal(row.publicEvidence.length,1);
 const candidate=S.fitCandidate(row);
 assert.match(engine.buyerFitPrompt([candidate],{}),/designs wooden toys for children/);
 assert.doesNotMatch(engine.buyerFitPrompt([{...candidate,publicEvidence:undefined}],{}),/designs wooden toys for children/);
});

test('a refused website without any public source still offers Find buyers and says why no score is shown',async()=>{
 const {w,calls}=scanFitRuntime(()=>assert.fail('nothing to score'));
 const plain=w.fetch;w.fetch=async(path,options)=>path.includes('/websites/contacts')&&!registerCall(options)?{ok:true,json:async()=>({url:'https://alpha.example/',fastResearch:true,rows:[{...publicRow,publicEvidence:[]}]})}:plain(path,options);
 const cell=await runScan(w);
 assert.match(cell,/no public source/i);assert.deepEqual(calls.reads,[]);
 assert.equal(w.document.querySelector('[data-scan-action="buyers"]').disabled,false);
 w.close();
});
