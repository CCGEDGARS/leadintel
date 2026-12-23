const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{JSDOM}=require('jsdom');
const M=require('../market-engine.js'),I=require('../strategy-integrity.js');
// First case: a law firm that watches court pages, and other clients that watch public procurement. The existing
// monitor stays the only thing that watches, and (owner, 23 Dec 2026 18:20 UTC) the only place pages are typed.
const court='https://at.gov.lv/lv/tiesvediba/tiesas-sezu-kalendars';

test('only known kinds and public https pages are kept, at most 20 per kind',()=>{
  assert.deepEqual(M.signalSourcesSetting({}),{});
  assert.deepEqual(M.signalSourcesSetting({signalSources:[{kind:'court',urls:[]}]}),{});
  assert.deepEqual(M.signalSourcesSetting({signalSources:[{kind:'court',urls:'at.gov.lv/lv/tiesvediba/tiesas-sezu-kalendars\nhttp://plain.example.lv\njavascript:alert(1)\nhttps://user:secret@court.example.lv\nhttps://a b.lv\nlocalhost'},{kind:'rumours',urls:[court]},{kind:'court',urls:['https://second.example.lv']}]}),{signalSources:[{kind:'court',urls:[court]}]});
  const many=Array.from({length:30},(_,i)=>'https://tenders.example.lv/'+i);
  assert.equal(M.signalSourcesSetting({signalSources:[{kind:'procurement',urls:many}]}).signalSources[0].urls.length,20);
  assert.deepEqual(Object.keys(M.SIGNAL_SOURCE_KINDS),['court','procurement','hiring','custom']);
});

test('the pages survive a reload and change neither research nor the Strategy approval',()=>{
  const saved=M.normalizeMarketState({signalSources:[{kind:'court',urls:[court]},{kind:'procurement',urls:['https://eformsb.pvs.iub.gov.lv/show/1']}]});
  assert.deepEqual(saved.signalSources.map(item=>item.kind),['court','procurement']);
  assert.equal('signalSources' in M.normalizeMarketState({}),false);
  assert.equal('signalSources' in M.effectiveTargetingProfile({idealCustomer:'Factories'},saved),false);
  const state=()=>({website:'https://seller.example',targetMarkets:['Latvia'],answers:{},profile:{companyName:'Seller',priorityOffers:'Legal services',idealCustomer:'Companies',decisionMakers:'Head of Legal',targetMarkets:'Latvia'},market:{icps:[],signals:[]}});
  const watched=state();watched.market.signalSources=saved.signalSources;
  assert.equal(I.signature(watched),I.signature(state()));
});

// Owner decisions 23 Dec 2026: 18:15 UTC the control sits inside Profile question 6, not as an extra box in Setup;
// 18:20 UTC public pages are asked in one place only (Monitor websites), so question 6 holds no page box of its own.
test('question 6 offers a one-tap way into Monitor websites and no second page box',()=>{
  const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
  const at=html.indexOf('data-question="buying_triggers"'),card=html.slice(html.lastIndexOf('<article class="question-card',at),html.indexOf('</article>',at));
  const setup=html.slice(html.indexOf('id="step-1"'),html.indexOf('id="step-2"'));
  for(const id of ['setup-signal-kind','open-signal-monitor']){assert.ok(card.includes('id="'+id+'"'),id);assert.ok(!setup.includes('id="'+id+'"'),id+' left Setup');}
  for(const id of ['setup-signal-fields','setup-signal-pages','save-signal-pages','signal-pages-status'])assert.ok(!html.includes('id="'+id+'"'),id+' is gone');
  assert.equal((card.match(/<textarea/g)||[]).length,1,'the only text box in the card is the answer itself');
  for(const value of ['court','procurement','hiring','custom'])assert.ok(card.includes('<option value="'+value+'"'),value);
  const open=app.slice(app.indexOf('function openSignalMonitor'),app.indexOf('function syncInputsFromState'));
  assert.match(open,/LeadIntelMonitoringManager\?\.open\(\{purpose:kind,pages:saved\?\.urls\|\|\[\]\}\)/);
  for(const word of ['strategyApproved','saveState','state.market.','state.answers'])assert.ok(!open.includes(word),'opening the monitor setup changes nothing: '+word);
  assert.ok(!app.includes('saveSignalSources'));
});

const tick=()=>new Promise(resolve=>setTimeout(resolve,15));
function manager(role='owner',monitors=[]){
  const dom=new JSDOM('<button id="monitoring-manage">Manage monitors</button>',{url:'https://leadintel.example/customer/',runScripts:'outside-only'}),w=dom.window,requests=[];
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};w.HTMLDialogElement.prototype.close=function(){this.open=false;};w.LeadIntelDialogs={confirm:async()=>true};
  for(const file of ['../monitoring-model.js','../monitoring-manager.js'])w.eval(fs.readFileSync(require.resolve(file),'utf8'));
  const api=async(route,opts={})=>{requests.push({route,opts});const body=opts.body?JSON.parse(opts.body):{};if(route.endsWith('/categories'))return {categories:[]};if(route.endsWith('/monitors')&&opts.method==='POST')return {monitor:{...body,id:'MN-1',revision:1}};if(route.includes('/runs'))return {runs:[]};if(route.endsWith('/monitors'))return {monitors,role,strategyCurrent:true};return {monitor:{...body,revision:2}};};
  w.LeadIntelMonitoringManager.configure({api,capture:()=>'one',current:scope=>scope==='one',legacy:()=>{},templates:()=>[]});
  return {dom,w,d:w.document,requests};
}

test('court pages from Setup open a paused review-only monitor draft and nothing is saved or run',async()=>{
  const f=manager();
  try{
    await f.w.LeadIntelMonitoringManager.open({purpose:'court',pages:[court]});await tick();
    assert.equal(f.d.querySelector('[name="customSources"]').value,court);
    assert.equal(f.d.querySelector('[name="purpose"]').value,'court');
    assert.equal(f.d.querySelector('[name="readMode"]').value,'page');
    assert.equal(f.d.querySelector('[name="messageMode"]').value,'alerts');
    assert.equal(f.d.querySelector('[name="nextAction"]').value,'case_review');
    assert.equal(f.requests.filter(r=>r.opts.method&&r.opts.method!=='GET').length,0);
    f.d.querySelector('[data-mm="save"]').click();await tick();
    const body=JSON.parse(f.requests.find(r=>r.route.endsWith('/monitors')&&r.opts.method==='POST').opts.body);
    assert.equal(body.enabled,false);assert.equal(body.workflow.purpose,'court');assert.equal(body.workflow.messageMode,'alerts');assert.equal(body.workflow.radar,undefined);assert.deepEqual(body.customSources,[court]);
  }finally{f.dom.window.close();}
});

test('procurement pages from Setup open a page-read draft with bid review',async()=>{
  const f=manager();
  try{
    await f.w.LeadIntelMonitoringManager.open({purpose:'procurement',pages:['https://eformsb.pvs.iub.gov.lv/show/1']});await tick();
    assert.equal(f.d.querySelector('[name="purpose"]').value,'procurement');
    assert.equal(f.d.querySelector('[name="readMode"]').value,'page');
    assert.equal(f.d.querySelector('[name="nextAction"]').value,'bid_review');
  }finally{f.dom.window.close();}
});

test('an existing monitor for the same pages is opened instead of a second one, and a viewer gets no draft',async()=>{
  const existing={id:'MN-9',name:'Court cases',enabled:true,frequency:'daily',researchDepth:'quick',minimumScore:70,customSources:[court],workflow:{version:1,purpose:'court',readMode:'page',queryTerms:[],excludeTerms:[],nextAction:'case_review',messageMode:'alerts',templateId:'',dailyLimit:5},revision:3};
  const f=manager('owner',[existing]);
  try{await f.w.LeadIntelMonitoringManager.open({purpose:'court',pages:[court]});await tick();assert.equal(f.d.querySelector('h2').textContent,'Edit monitor');}finally{f.dom.window.close();}
  const viewer=manager('viewer');
  try{await viewer.w.LeadIntelMonitoringManager.open({purpose:'court',pages:[court]});await tick();assert.equal(viewer.d.querySelector('[name="customSources"]'),null);}finally{viewer.dom.window.close();}
});

test('opening the monitor window from its own button still shows the list',async()=>{
  const f=manager();
  try{f.d.querySelector('#monitoring-manage').click();await tick();assert.equal(f.d.querySelector('[name="customSources"]'),null);assert.ok(f.d.querySelector('[data-mm="add"]'));}finally{f.dom.window.close();}
});

test('a kind chosen in question 6 opens an empty paused draft, or the monitor of that kind that already exists',async()=>{
  const f=manager();
  try{
    await f.w.LeadIntelMonitoringManager.open({purpose:'court',pages:[]});await tick();
    assert.equal(f.d.querySelector('[name="purpose"]').value,'court');
    assert.equal(f.d.querySelector('[name="customSources"]').value,'');
    assert.equal(f.d.querySelector('[name="messageMode"]').value,'alerts');
    assert.match(f.d.querySelector('[data-mm-notice]').textContent,/Add the page addresses/);
    assert.equal(f.requests.filter(r=>r.opts.method&&r.opts.method!=='GET').length,0);
  }finally{f.dom.window.close();}
  const g=manager('owner',[{id:'MN-9',name:'Court cases',enabled:true,frequency:'daily',researchDepth:'quick',minimumScore:70,customSources:[court],workflow:{version:1,purpose:'court',readMode:'page',queryTerms:[],excludeTerms:[],nextAction:'case_review',messageMode:'alerts',templateId:'',dailyLimit:5},revision:3}]);
  try{
    await g.w.LeadIntelMonitoringManager.open({purpose:'court',pages:[]});await tick();
    assert.equal(g.d.querySelector('h2').textContent,'Edit monitor');
    assert.match(g.d.querySelector('[data-mm-notice]').textContent,/already have a monitor of this kind/);
  }finally{g.dom.window.close();}
});

test('an archived monitor of the kind is never reopened from question 6',async()=>{
  const f=manager('owner',[{id:'MN-8',name:'Old court list',archived:true,enabled:false,frequency:'daily',researchDepth:'quick',minimumScore:70,customSources:[court],workflow:{version:1,purpose:'court',readMode:'page',queryTerms:[],excludeTerms:[],nextAction:'case_review',messageMode:'alerts',templateId:'',dailyLimit:5},revision:3}]);
  try{
    await f.w.LeadIntelMonitoringManager.open({purpose:'court',pages:[]});await tick();
    assert.equal(f.d.querySelector('h2').textContent,'Add monitor');
    assert.equal(f.d.querySelector('[name="customSources"]').value,'');
  }finally{f.dom.window.close();}
});
