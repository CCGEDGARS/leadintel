const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const engine=fs.readFileSync(require.resolve('../page-quality.js'),'utf8'),ui=fs.readFileSync(require.resolve('../page-quality-ui.js'),'utf8');
function harness(loadEngine=true){
 const dom=new JSDOM('<head></head><body><section id="journey-stage-guide"></section><section class="step-view active" id="step-1" data-step="1"></section><section id="step-2"></section><section id="step-4"></section><button id="to-questionnaire">Continue</button><button id="approve-profile">Approve</button><button id="mw-add-flow">Flow</button><div id="toast"></div><button id="confirm-targeting"></button></body>',{url:'https://leadintel.example/customer/',runScripts:'outside-only'}),w=dom.window;
 let missing=[];w.LeadIntelServerBridge={ready:true,session:{authenticated:true},workspace:{id:'w1'},conflict:false};w.LeadIntelStep2Brief={confirmationMissing:()=>missing};w.LeadIntelTargeting={isConfirmed:()=>true};w.LeadIntelWebsiteActivation={isCurrentWebsiteActive:()=>true};w.LeadIntelPageProcedures={strategyBlockers:()=>[]};w.LeadIntelCustomerNavigation={setStep(){}};
 const main={website:'https://seller.example',targetMarkets:['Sweden'],answers:{priority_offers:'Confirmed offer'},profile:{companyName:'Seller'},approved:true,market:{icps:[{active:true}],signals:[{active:true}]}};w.localStorage.setItem('leadintel_customer_v2_state',JSON.stringify(main));if(loadEngine)w.eval(engine);w.eval(ui);
 return {w,dom,main,get api(){return w.LeadIntelPageQuality;},set missing(value){missing=value;},close(){w.close();}};
}
test('the compact status uses one expandable set of actual checks and never duplicates on refresh',()=>{
 const h=harness();h.api.refresh('setup');const panel=h.w.document.querySelector('[data-page-quality]');assert.match(panel.textContent,/Page check: Ready/);assert.equal(panel.open,false);assert.equal(panel.querySelectorAll('li').length,h.api.getReport('setup').checks.length);
 for(let i=0;i<5;i++)h.api.refresh('setup');assert.equal(h.w.document.querySelectorAll('[data-page-quality]').length,1);assert.equal(panel.querySelector('[data-quality-resolve]').hidden,true);h.close();
});
test('Messages quality status remains visible when the general journey guidance is hidden',async()=>{
 const h=harness(),d=h.w.document;d.getElementById('journey-stage-guide').hidden=true;
 const messages=d.createElement('section');messages.id='step-6';messages.dataset.step='6';messages.className='step-view active';messages.innerHTML='<div id="message-studio"></div>';d.querySelector('.step-view.active').classList.remove('active');d.body.append(messages);
 h.api.register('messages',{read:()=>({loaded:true,checks:[h.api.check('subjects','All subjects prepared',false,'3/5 subjects ready.',{actions:[]})]})});await h.api.open('messages');
 const panel=messages.querySelector('[data-page-quality]');assert.ok(panel);assert.equal(panel.closest('[hidden]'),null);assert.match(panel.textContent,/3\/5 subjects ready/);
 h.close();
});
test('missing confirmations block an actual approval click and give the next required action',()=>{
 const h=harness();h.missing=['proof_points'];let approvals=0;const button=h.w.document.getElementById('approve-profile');button.addEventListener('click',()=>approvals++);button.click();assert.equal(approvals,0);assert.match(h.w.document.getElementById('toast').textContent,/Review and confirm/);
 h.missing=[];button.click();assert.equal(approvals,1);h.w.LeadIntelServerBridge.conflict=true;button.click();assert.equal(approvals,1);h.close();
});
test('a supplied draft can be reviewed on Profile while final approval still requires confirmation',()=>{
 const h=harness();h.main.answers.proof_points='Catalogue supplied by customer';h.missing=['proof_points'];
 h.w.localStorage.setItem('leadintel_customer_v2_state',JSON.stringify(h.main));
 assert.equal(h.api.require('profile','review-approval'),true);
 assert.equal(h.api.require('profile','approve'),false);
 delete h.main.answers.proof_points;h.w.localStorage.setItem('leadintel_customer_v2_state',JSON.stringify(h.main));
 assert.equal(h.api.require('profile','review-approval'),false);
 assert.equal(h.api.getReport('profile').checks.find(row=>row.id==='profile-confirmed').target.selector,'[data-question="proof_points"]');h.close();
});
test('current action checks block stale enabled Flow controls without rewriting a saved message',()=>{
 const h=harness();let saved=true,flows=0;const original='My exact saved message';h.api.register('messages',{read:()=>({loaded:true,inputs:{original},checks:[h.api.check('save','Saved',saved,'Save this message first.',{actions:['flow']})]})});h.w.document.getElementById('mw-add-flow').addEventListener('click',()=>flows++);
 h.w.document.getElementById('mw-add-flow').click();assert.equal(flows,1);saved=false;h.w.document.getElementById('mw-add-flow').click();assert.equal(flows,1);assert.equal(original,'My exact saved message');h.close();
});
test('invalid cached JSON and missing module adapters fail closed instead of showing Ready',()=>{
 const h=harness();h.w.localStorage.setItem('leadintel_customer_v2_state','broken');assert.equal(h.api.require('profile','approve'),false);assert.equal(h.api.getReport('profile').state,'blocked');assert.equal(h.api.require('delivery','send'),false);h.close();
});
test('opening and refreshing never issue research, saves or sends',async()=>{
 const h=harness();let requests=0;h.w.fetch=()=>{requests++;throw Error('unexpected API');};await h.api.open('profile');await h.api.open('strategy');h.api.refresh('setup');assert.equal(requests,0);assert.equal(JSON.parse(h.w.localStorage.getItem('leadintel_customer_v2_state')).answers.priority_offers,'Confirmed offer');h.close();
});

test('Setup continuation uses the actual button and requires website activation',()=>{
 const h=harness();let advances=0;h.w.document.getElementById('to-questionnaire').addEventListener('click',()=>advances++);h.w.LeadIntelWebsiteActivation.isCurrentWebsiteActive=()=>false;h.w.document.getElementById('to-questionnaire').click();assert.equal(advances,0);assert.match(h.w.document.getElementById('toast').textContent,/Activate/);h.w.LeadIntelWebsiteActivation.isCurrentWebsiteActive=()=>true;h.w.document.getElementById('to-questionnaire').click();assert.equal(advances,1);h.close();
});
test('workspace loading completion retries the current page procedure without authorizing a send',async()=>{
 const h=harness();h.w.document.querySelector('.step-view.active').dataset.step='6';let preparations=0;h.api.register('messages',{read:()=>({loaded:true,checks:[h.api.check('approval','Approved',false,'Approve first.',{actions:['send']})]}),prepare(){preparations++;}});h.w.LeadIntelServerBridge.ready=false;await h.api.open('messages');assert.equal(preparations,0);h.w.LeadIntelServerBridge.ready=true;h.w.dispatchEvent(new h.w.CustomEvent('leadintel:server-ready'));await Promise.resolve();await Promise.resolve();assert.equal(preparations,1);assert.equal(h.api.require('messages','send'),false);h.close();
});

test('a failed readiness engine load blocks critical clicks while leaving editing available',()=>{
 const h=harness(false);let approvals=0,edits=0;h.w.document.getElementById('approve-profile').addEventListener('click',()=>approvals++);const edit=h.w.document.createElement('button');edit.id='mw-edit-message';edit.addEventListener('click',()=>edits++);h.w.document.body.appendChild(edit);h.w.document.getElementById('approve-profile').click();edit.click();assert.equal(approvals,0);assert.equal(edits,1);assert.match(h.w.document.querySelector('[data-page-quality]').textContent,/Blocked.*could not load/);h.close();
});

test('reviewing buyer quality opens collapsed research ancestors before focusing the check',async()=>{
 const h=harness(),d=h.w.document;d.querySelector('.step-view.active').dataset.step='5';h.w.localStorage.setItem('leadintel_customer_v2_discovery_meta',JSON.stringify({activeJourneyStage:5}));
 const research=d.createElement('details');research.className='buyer-research-details';research.innerHTML='<summary>Research details</summary><section class="buyer-quality-supervisor" tabindex="-1">Needs attention</section>';d.body.append(research);
 h.api.register('buyers',{read:()=>({loaded:true,checks:[h.api.check('buyer-quality','Buyer quality',false,'Review buyer quality.',{target:{step:5,selector:'.buyer-quality-supervisor'}})]})});await h.api.open('buyers');
 d.querySelector('[data-quality-resolve]').click();assert.equal(research.open,true);assert.equal(d.activeElement,d.querySelector('.buyer-quality-supervisor'));h.close();
});

test('a newly raised sync conflict refreshes page checks and recovery opens visible Workspace status',async()=>{
 const h=harness();try{
 let opened=0;h.w.LeadIntelAttention={open(){opened++;}};h.api.refresh('setup');assert.equal(h.api.getReport('setup').state,'ready');
 h.w.LeadIntelServerBridge.conflict=true;h.w.dispatchEvent(new h.w.Event('leadintel:server-conflict'));await Promise.resolve();await Promise.resolve();
 const panel=h.w.document.querySelector('[data-page-quality]');assert.equal(panel.dataset.state,'blocked');panel.querySelector('[data-quality-resolve]').click();assert.equal(opened,1);
 h.w.LeadIntelServerBridge.conflict=false;h.w.dispatchEvent(new h.w.Event('leadintel:server-synced'));await Promise.resolve();assert.equal(panel.dataset.state,'ready');
 }finally{h.close();}
});

test('Messages recipient review opens Buyers focus rather than the Companies view',async()=>{
 const h=harness();try{
 const d=h.w.document;d.querySelector('.step-view.active').dataset.step='6';let opened=null,genericNavigation=0;
 h.w.LeadIntelDiscoveryUI={open(value){opened=value;}};h.w.LeadIntelCustomerNavigation.setStep=()=>genericNavigation++;
 h.api.register('messages',{read:()=>({loaded:true,checks:[h.api.check('recipient','Recipient reviewed',false,'Review the selected recipient.',{state:'blocked',target:{step:5,focus:'buyers',id:'discovery-buyers-guide'}})]})});
 await h.api.open('messages');d.querySelector('[data-quality-resolve]').click();
 assert.equal(opened?.focus,'buyers');assert.equal(genericNavigation,0);
 }finally{h.close();}
});

test('unresolved Strategy conflicts permit opening review while blocking final approval',()=>{
 const h=harness(),d=h.w.document;try{
  h.w.LeadIntelPageProcedures.strategyBlockers=()=>['The selected buyer roles conflict with the approved offer.'];
  const review=d.createElement('button');review.id='activate-market-strategy';review.textContent='Review Strategy';
  const confirm=d.createElement('button');confirm.id='confirm-strategy-handoff';confirm.textContent='Approve';d.body.append(review,confirm);
  let reviews=0,approvals=0;review.addEventListener('click',()=>reviews++);confirm.addEventListener('click',()=>approvals++);
  review.click();assert.equal(reviews,1,'opening review must reach the Strategy handoff');
  confirm.click();assert.equal(approvals,0,'opening review cannot authorize stale Strategy or start research');
  assert.equal(h.api.require('strategy','advance'),false);
 }finally{h.close();}
});

test('the Strategy page check routes outdated market research to the Strategy handoff and allows explicit approval',async()=>{
 const h=harness();try{
  const d=h.w.document,opened=[];d.querySelector('.step-view.active').dataset.step='4';
  h.main.answers={priority_offers:'Offer',ideal_customer:'Manufacturer',buyer_roles:'Director',exclusions:'None'};
  h.main.targetingConfirmation=require('../targeting-policy.js').confirm(h.main);
  h.main.market.researchResults=[{url:'https://evidence.example',text:'Prior market evidence'}];
  h.w.localStorage.setItem('leadintel_customer_v2_state',JSON.stringify(h.main));
  h.w.LeadIntelPageProcedures.strategyBlockers=()=>[];
  h.w.LeadIntelStrategyIntegrity={status:()=>({current:false,recovery:'strategy',code:'research_stale',reason:'Review Strategy to use the current Profile.'})};
  h.w.LeadIntelJourneyProgress=require('../journey-progress.js');h.w.LeadIntelJourney={reviewMiniStep:(stage,item)=>opened.push([stage,item])};
  await h.api.open('strategy');
  assert.equal(h.api.require('strategy','advance'),true);
  assert.match(d.querySelector('[data-quality-message]').textContent,/Review Strategy/);
  d.querySelector('[data-quality-resolve]').click();assert.deepEqual(opened,[[3,'strategy']]);
 }finally{h.close();}
});
