const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../app.js'),'utf8'),Engine=require('../market-engine.js'),Integrity=require('../strategy-integrity.js');
function extract(name){const m=new RegExp('^(?:async )?function '+name+'\\(','m').exec(source);if(!m)return '';const rest=source.slice(m.index),next=/\n(?:async )?function \w+\(/.exec(rest);return next?rest.slice(0,next.index):rest;}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function runtime({fetchImpl,timeout=1000}={}){
 const state={approved:true,website:'https://seller.example',profile:{priorityOffers:'Clinical software',targetMarkets:'Finland'},market:Engine.normalizeMarketState({icps:[{id:'core',active:true,targetMarkets:'Finland'}],signals:[{id:'growth',name:'Expansion',keywords:'hospital expansion',weight:8,active:true}],researchSourceTypes:['news'],researchResults:[{url:'https://old.example/evidence',title:'Accepted evidence',text:'Saved source'}]})};
 const buttons=new Map(),calls=[],saved=[],bridge={ready:true,session:{authenticated:true,user:{id:'u1'}},workspace:{id:'w1'}},w={LeadIntelServerBridge:bridge,LeadIntelStrategyIntegrity:Integrity,LeadIntelAccountCache:{current:()=>true}},c={state,window:w,LeadIntelMarket:{...Engine,researchRuntimePolicy:()=>({requestTimeoutMs:timeout,openAiTimeoutMs:timeout,overallTimeoutMs:timeout,concurrency:2}),buildResearchPlan:()=>[{id:'one',query:'hospital expansion Finland',sourceType:'news'}]},LeadIntelProfile:{expandTargetMarkets:x=>[x]},LeadIntelStrategyIntegrity:Integrity,TextEncoder,AbortController,URL,Date,JSON,Promise,setTimeout,clearTimeout,setInterval,clearInterval,console,activeMarketResearchRun:null,researchElapsedTimer:null,openAiCountdownTimer:null,researchReportUi:{capture(){}},LEADINTEL_API:'https://api.example',FIRECRAWL_PROXY:'https://proxy.example',STORAGE_KEY:'state',MARKET_RESEARCH_RESUME_KEY:'resume',sessionStorage:{removeItem(){},setItem(){}},localStorage:{getItem:()=>null},$:id=>{if(!buttons.has(id))buttons.set(id,{value:'quick',disabled:false,textContent:''});return buttons.get(id);},contentLanguage:()=> 'en',ensureMarketStrategySeeded(){},readMarketEdits(){},readResearchSettings(){},closeResearchPreview(){},renderMarketStrategy(){},renderResearchStatus(){},showToast(){},saveState(){saved.push(JSON.parse(JSON.stringify(state)));},cleanOpenAiResearchQuery:x=>x,withOpenAiRetry:async operation=>operation(1),fetch:async(...args)=>{calls.push(args);const response=fetchImpl?await fetchImpl(...args):Response.json({results:[]});if(String(args[0]).includes('/api/ai/web-search')&&response?.ok){const payload=await response.json();return Response.json({...payload,provider:payload.provider||'openai',attempts:payload.attempts||[{provider:'openai',status:payload.results?.length?'complete':'zero_results',startedAt:Date.now(),completedAt:Date.now(),resultCount:payload.results?.length||0}]});}return response;}};
 c.globalThis=c;Object.assign(c,{LeadIntelMarketCustomerEstimate:require('../market-customer-estimate.js'),LeadIntelResearchReport:require("../research-report.js"),LeadIntelMarketConditions:{...require('../market-conditions-engine.js'),buildAdaptivePlan:()=>({queries:[]}),selectDiverseEvidence:x=>x,buildQualityGate:()=>({passed:true})},LeadIntelResearchVerification:{}});vm.createContext(c);
 for(const name of ['governmentSourceScope','governmentSourcesRequest','governmentSourcesLine','marketReportOutcome','profileApprovalContext','profileApprovalCurrent','strategyIntegrity','captureStrategyContext','strategyContextCurrent','assertStrategyContext','researchContextFingerprint','researchProfile','normalizeResearchMode','researchModeUi','waitForMarketServerBridge','ensureMarketResearchWorkspace','marketResearchAbortError','marketResearchScopeCurrent','assertMarketResearchRun','beginMarketResearchRun','finishMarketResearchRun','marketResearchRequest','recordMarketResearchReceipt','mergeRetainedResearchEvidence','searchOpenAiWeb','customerSizingScope','extractedSizingSearchRows','searchSizingEvidence','searchMarket','searchCustomSource','researchExtractionTimeoutMs','extractResearchPages','verifyResearchEvidence','applyReviewedMarketOutcome','retryEvidenceReview','runMarketResearch','stopOpenAiCountdown','startOpenAiCountdown','retryOpenAiDiscovery']){const code=extract(name);if(code)vm.runInContext(code,c);}
 return {c,state,bridge,calls,saved,run:(mode='quick')=>c.runMarketResearch(mode)};
}
test('research fingerprint covers input weights and source settings but ignores its own evidence',()=>{const r=runtime(),before=r.c.researchContextFingerprint();r.state.market.signals[0].weight=2;assert.notEqual(r.c.researchContextFingerprint(),before);const current=r.c.researchContextFingerprint();r.state.market.researchResults.push({url:'https://new.example'});r.state.market.opportunities.push({id:'new'});assert.equal(r.c.researchContextFingerprint(),current);r.state.market.researchInstructions='Focus on hospitals';assert.notEqual(r.c.researchContextFingerprint(),current);});
test('duplicate research clicks share one active run and keep accepted citations',async()=>{let release;const gate=new Promise(resolve=>release=resolve),r=runtime({fetchImpl:async()=>{await gate;return new Response(JSON.stringify({results:[]}));}});const a=r.run(),b=r.run();await tick();assert.equal(r.calls.length,2);release();await Promise.all([a,b]);assert.ok(r.state.market.researchResults.some(x=>x.url==='https://old.example/evidence'));assert.equal(r.state.market.researchExecution.receipts.filter(x=>x.stage==='discovery'&&x.provider!=='ai').length,2);assert.ok(r.state.market.researchExecution.receipts.filter(x=>x.stage==='discovery'&&x.provider!=='ai').every(x=>x.status==='zero_results'));});
for(const readyProvider of ['firecrawl','openai'])test(readyProvider+' evidence is saved while the other provider is pending and survives the overall deadline',async()=>{
 let deadline;const r=runtime({timeout:60000,fetchImpl:async url=>{
  const provider=url.includes('web-search')?'openai':'firecrawl';if(provider!==readyProvider)return new Promise(()=>{});
  return Response.json({results:[{url:'https://manufacturer.example/expansion',title:'Factory expansion',text:'A manufacturer expands its production facility.'}]});
 }});r.state.market.researchResults=[];
 r.c.setTimeout=(callback)=>{deadline??=callback;return callback;};r.c.clearTimeout=()=>{};
 const pending=r.run('deep');await tick();await tick();
 const savedBeforeDeadline=r.saved.some(s=>s.market.researchResults.some(row=>row.url==='https://manufacturer.example/expansion'));
 deadline();await pending;
 assert.equal(savedBeforeDeadline,true,'The successful provider must publish before its peer settles');
 assert.equal(r.state.market.researchResults.length,1);assert.equal(r.state.market.researchStatus,'partial');assert.ok(r.state.market.lastResearchAt);
 assert.equal(r.state.market.researchSourceStatus[readyProvider],'complete');assert.ok(r.state.market.researchErrors.some(row=>/overall time limit/i.test(row.message)));
 assert.equal(Engine.normalizeMarketState(JSON.parse(JSON.stringify(r.state.market))).researchResults.length,1);
});
test('an empty interrupted run records its stop reason instead of only a Gemini cleanup message',async()=>{
 let deadline;const r=runtime({timeout:60000,fetchImpl:()=>new Promise(()=>{})});r.state.market.researchResults=[];
 r.c.setTimeout=callback=>{deadline??=callback;return callback;};r.c.clearTimeout=()=>{};
 const pending=r.run('deep');await tick();deadline();await pending;
 assert.equal(r.state.market.researchStatus,'error');assert.equal(r.state.market.researchResults.length,0);
 assert.match(r.state.market.researchErrors[0].message,/overall time limit/);assert.match(r.state.market.researchVerification.reason,/Verification not started:.*overall time limit/);assert.match(Engine.normalizeMarketState(r.state.market).researchExecution.stopReason,/overall time limit/);
 assert.ok(r.saved.at(-1).market.researchErrors.some(e=>/overall time limit/.test(e.message)));
});

for(const mode of ['quick','deep','intelligence'])test(`${mode} interrupted evidence still reaches opportunities and the saved report`,async()=>{
 let deadline,report;const r=runtime({timeout:60000,fetchImpl:async url=>url.includes('web-search')?new Promise(()=>{}):Response.json({results:[{url:'https://hospital.example/news/expansion',title:'Finland hospital expansion',text:'A hospital in Finland announces a new clinical software investment and hospital expansion.',date:new Date().toISOString(),dateSource:'published'}]})});
 r.c.LeadIntelMarket.buildResearchPlan=()=>[{id:'one',market:'Finland',query:'hospital expansion Finland',sourceType:'news'}];
 r.state.market.researchResults=[];r.c.researchReportUi.capture=()=>{report=structuredClone(r.state.market);};
 r.c.setTimeout=callback=>{deadline??=callback;return callback;};r.c.clearTimeout=()=>{};
 const pending=r.run(mode);await tick();await tick();deadline();await pending;
 assert.equal(r.state.market.researchStatus,'partial');assert.equal(r.state.market.researchResults.length,1);
 assert.ok(r.state.market.opportunities.some(o=>o.evidence.some(e=>e.url==='https://hospital.example/news/expansion')),'acquired evidence must reach the downstream opportunity context: '+JSON.stringify({results:r.state.market.researchResults,opportunities:r.state.market.opportunities,errors:r.state.market.researchErrors}));
 assert.ok(report.opportunities.some(o=>o.evidence.length),'saved report must contain the derived opportunities');
 assert.equal(r.state.market.researchSourceStatus.gemini,'idle');assert.equal(r.state.market.researchVerification.status,mode==='quick'?'idle':'unavailable');
 assert.ok(r.state.market.opportunities.every(o=>o.confidence!=='High'),'unverified evidence cannot gain high confidence');
});

test('partial verification retains rejected sources for audit but excludes them from downstream conditions and quality',async()=>{
 const r=runtime({timeout:2000,fetchImpl:async url=>{
  if(url.includes('research-verification'))return Response.json({status:'partial',verdicts:[{evidence_id:'evidence-1',relevance:'reject',commercial_fit:'weak',contradiction:true}]});
  if(url.includes('scrape'))return Response.json({data:{markdown:'Finland hospital expansion for clinical software is contradicted by this controlled source.'}});
  return Response.json({results:[{url:'https://hospital.example/news',title:'Finland hospital expansion',text:'Finland hospital expansion for clinical software',date:new Date().toISOString(),dateSource:'published'}]});
 }});
 r.c.LeadIntelMarket.buildResearchPlan=()=>[{id:'one',market:'Finland',query:'hospital expansion Finland',sourceType:'news',researchCategory:'commercial'}];
 r.c.LeadIntelResearchVerification=require('../market-research-verification.js');r.c.LeadIntelMarketConditions=require('../market-conditions-engine.js');r.state.market.researchResults=[];
 await r.run('deep');
 assert.equal(r.state.market.researchResults[0].verification.relevance,'reject');
 assert.ok(r.state.market.opportunities.every(o=>o.evidence.length===0));
 assert.equal(r.state.market.marketConditions.demand.evidence.length,0);
 assert.equal(r.state.market.researchQuality.sourceCount,0);
});
test('each completed page extraction is retained when a sibling read reaches the deadline',async()=>{
 let deadline;const r=runtime({timeout:60000,fetchImpl:async(url,options)=>{
  if(url.includes('web-search'))return Response.json({results:[]});
  if(url.includes('scrape'))return JSON.parse(options.body).url.includes('first.example')?Response.json({data:{markdown:'Exact completed first-page evidence'}}):new Promise(()=>{});
  return Response.json({results:['first','second'].map(name=>({url:'https://'+name+'.example/news',title:name+' expansion',text:'Announced factory expansion summary '.repeat(10)}))});
 }});r.state.market.researchResults=[];r.c.setTimeout=callback=>{deadline??=callback;return callback;};r.c.clearTimeout=()=>{};
 const pending=r.run();for(let i=0;i<12&&!r.saved.some(s=>s.market.researchResults.some(row=>row.extractedAt));i++)await tick();
 const savedPage=r.saved.some(s=>s.market.researchResults.some(row=>row.extractedAt&&row.text==='Exact completed first-page evidence'));deadline();await pending;
 assert.equal(savedPage,true);assert.ok(r.state.market.researchResults.find(row=>row.url.includes('first.example')).extractedAt);assert.equal(r.state.market.researchStatus,'partial');
});
test('late provider callbacks cannot mutate or save after workspace change',async()=>{let release;const gate=new Promise(resolve=>release=resolve),r=runtime({fetchImpl:async()=>{await gate;return new Response(JSON.stringify({results:[{url:'https://late.example',title:'Late'}]}));}});const run=r.run();await tick();r.bridge.workspace={id:'w2'};r.state.market={...Engine.normalizeMarketState({}),sentinel:'new workspace'};const before=JSON.stringify(r.state.market),saves=r.saved.length;release();await run;await tick();assert.equal(JSON.stringify(r.state.market),before);assert.equal(r.saved.length,saves);});
test('hard run deadline settles ignored-abort providers and retains partial execution outcomes',{timeout:5000},async()=>{
 let entered;const started=new Promise(resolve=>entered=resolve),r=runtime({timeout:60000,fetchImpl:()=>{if(r.calls.length===2)entered();return new Promise(()=>{});}}),timers=new Map();let next=0,deadline;
 // Expire the real run timer after both providers enter. A 30ms wall clock
 // could expire during setup under suite load, before any research existed.
 r.c.setTimeout=(callback,delay)=>{const id=++next;timers.set(id,callback);if(!deadline){deadline={callback,delay};}return id;};r.c.clearTimeout=id=>timers.delete(id);
 const run=r.run();await started;assert.equal(deadline.delay,60000);assert.equal(r.calls.length,2);deadline.callback();await run;
 assert.notEqual(r.state.market.researchStatus,'running');assert.ok(r.state.market.researchResults.some(x=>x.url==='https://old.example/evidence'));assert.equal(r.state.market.researchExecution.status,'cancelled');assert.ok(r.state.market.researchExecution.receipts.every(x=>!['running','planned'].includes(x.status)));
});
for(const change of ['user','profile','signal weight','sources'])test(`pending discovery is isolated after ${change} changes`,async()=>{let release;const gate=new Promise(resolve=>release=resolve),r=runtime({fetchImpl:async()=>{await gate;return new Response(JSON.stringify({results:[{url:'https://late.example',title:'Late'}]}));}});const pending=r.run();await tick();if(change==='user')r.bridge.session.user={id:'u2'};if(change==='profile')r.state.profile.priorityOffers='Steel';if(change==='signal weight')r.state.market.signals[0].weight=1;if(change==='sources')r.state.market.researchSourceTypes=['jobs'];const before=JSON.stringify(r.state.market),saves=r.saved.length;release();await pending;assert.equal(JSON.stringify(r.state.market),before);assert.equal(r.saved.length,saves);});
test('OpenAI bridge wait rechecks workspace before the request is sent',async()=>{const r=runtime();let release;r.c.waitForMarketServerBridge=()=>new Promise(resolve=>release=resolve);const pending=r.c.searchOpenAiWeb({query:'Finland hospital'},5,new AbortController().signal);r.bridge.workspace={id:'w2'};release(r.bridge);await assert.rejects(pending,/changed/);assert.equal(r.calls.length,0);});
test('explicit task cancellation settles an unresponsive fetch without relabeling planned checks as executed',async()=>{const r=runtime({fetchImpl:()=>new Promise(()=>{})});let actions;r.c.window.LeadIntelTaskCentre={start(){},registerActions(id,value){actions=value;},fail(){}};r.state.market.researchCustomSources=['https://custom.example'];const pending=r.run('deep');await tick();assert.ok(actions.cancel);actions.cancel();await pending;assert.equal(r.state.market.researchExecution.status,'cancelled');assert.ok(r.state.market.researchExecution.receipts.some(x=>x.stage==='custom_source'&&x.status==='not_run'));assert.ok(r.state.market.researchExecution.receipts.some(x=>x.stage==='verification'&&x.status==='not_run'));assert.equal(r.state.market.researchProgress.completed,0);});
for(const mode of ['quick','deep','intelligence'])test(`${mode} actually executes within its total search budget with iterative follow-up inputs`,async()=>{
 const r=runtime({timeout:2000,fetchImpl:async(url,options)=>{const body=JSON.parse(options.body);if(url.includes('scrape'))return new Response(JSON.stringify({data:{markdown:'Hospital expansion clinical software investment in Finland 2026 official announcement'}}));return new Response(JSON.stringify({results:[{url:'https://source'+encodeURIComponent(body.query).slice(-18)+'.example/evidence',title:'Hospital expansion Finland 2026',description:'Hospital clinical software investment in Finland 2026',text:'Official Hospital clinical software expansion Finland in 2026'}]}));}});
 r.c.LeadIntelMarket.buildResearchPlan=Engine.buildResearchPlan;r.c.LeadIntelMarketConditions={...require('../market-conditions-engine.js'),buildQualityGate:()=>({passed:true})};let passes=[];const adaptive=r.c.LeadIntelMarketConditions.buildAdaptivePlan;r.c.LeadIntelMarketConditions.buildAdaptivePlan=input=>{passes.push(input);return adaptive(input);};r.c.LeadIntelResearchVerification={buildVerificationPayload:()=>({}),applyVerification:rows=>({results:rows,verification:{status:'complete'}})};await r.run(mode);
 const executed=r.state.market.researchExecution.receipts.filter(x=>x.stage==='discovery'&&x.provider!=='ai');assert.ok(executed.length>0);assert.ok(r.state.market.researchQueries.length<=Engine.RESEARCH_MODES[mode].maxQueries);assert.equal(executed.length,r.state.market.researchQueries.length*2);assert.equal(new Set(r.state.market.researchQueries.map(x=>x.query)).size,r.state.market.researchQueries.length);assert.ok(r.state.market.researchResults.some(x=>x.url==='https://old.example/evidence'));if(mode==='quick')assert.equal(passes.length,0);else{assert.ok(passes.length>=1);assert.ok(passes.every(x=>x.sourceTypes[0]==='news'&&x.signals.length&&x.previousQueries.length&&x.remainingQueries<=2));}
});
test('OpenAI-only recovery keeps accepted evidence and uses the same guarded scope',async()=>{const r=runtime();r.state.market.researchQueries=[{id:'old-query',query:'Finland hospital'}];r.state.market.researchErrors=[{provider:'OpenAI',query:'Finland hospital',message:'Unavailable'}];await r.c.retryOpenAiDiscovery();assert.ok(r.calls.length);assert.ok(r.calls.every(([url])=>url.includes('/ai/web-search')));assert.ok(r.state.market.researchResults.some(x=>x.url==='https://old.example/evidence'));assert.ok(r.state.market.researchExecution.receipts.every(x=>['ai','openai'].includes(x.provider)));assert.equal(r.state.market.openAiRetryProgress,undefined);});
test('late retry callbacks do not save or render into another account',async()=>{let release;const gate=new Promise(resolve=>release=resolve),r=runtime({fetchImpl:async()=>{await gate;return new Response(JSON.stringify({results:[]}));}});r.state.market.researchQueries=[{query:'Finland hospital'}];const pending=r.c.retryOpenAiDiscovery();await tick();r.bridge.session.user={id:'another'};const before=JSON.stringify(r.state.market),saves=r.saved.length;release();await pending;assert.equal(JSON.stringify(r.state.market),before);assert.equal(r.saved.length,saves);});
for(const phase of ['extraction','verification'])test(`late ${phase} completion cannot mutate, save or progress into changed Strategy`,async()=>{
 let release;const r=runtime({timeout:2000,fetchImpl:async(url)=>{if((phase==='extraction'&&url.includes('scrape'))||(phase==='verification'&&url.includes('research-verification')))return new Promise(resolve=>release=resolve);if(url.includes('scrape'))return new Response(JSON.stringify({data:{markdown:'Official hospital expansion clinical software Finland 2026'}}));return new Response(JSON.stringify({results:[{url:'https://hospital.example/news/expansion',title:'Hospital expansion 2026',text:'Official hospital expansion clinical software Finland 2026'}]}));}});
 r.c.LeadIntelResearchVerification={buildVerificationPayload:()=>({}),applyVerification:rows=>({results:rows,verification:{status:'complete'}})};const pending=r.run('deep');for(let i=0;i<40&&!release;i++)await tick();assert.ok(release,`${phase} actually started`);r.state.market.signals[0].weight=1;const before=JSON.stringify(r.state.market),saves=r.saved.length;release(new Response(JSON.stringify(phase==='extraction'?{data:{markdown:'Late extraction'}}:{status:'complete'})));await pending;await tick();assert.equal(JSON.stringify(r.state.market),before);assert.equal(r.saved.length,saves);
});
test('a partial rerun retains accepted old citations plus new evidence and honest provider outcomes',async()=>{const r=runtime({fetchImpl:async url=>{if(url.includes('web-search'))return new Response(JSON.stringify({error:'No connected AI research provider',code:'AI_SEARCH_PROVIDER_NOT_CONNECTED'}),{status:409});if(url.includes('scrape'))return new Response(JSON.stringify({error:'Unavailable'}),{status:503});return new Response(JSON.stringify({results:[{url:'https://new.example/event',title:'Finland hospital expansion',text:'Clinical software hospital expansion in Finland'}]}));}});await r.run();assert.equal(r.state.market.researchStatus,'partial');assert.ok(r.state.market.researchResults.some(x=>x.url==='https://old.example/evidence'));assert.ok(r.state.market.researchResults.some(x=>x.url==='https://new.example/event'));const receipts=r.state.market.researchExecution.receipts;assert.ok(receipts.some(x=>x.provider==='ai'&&x.status==='unavailable'));assert.ok(receipts.some(x=>x.stage==='extraction'&&x.status==='failed'));assert.ok(!receipts.some(x=>x.query==='https://old.example/evidence'));});
test('storage failure releases the research lease and reports unsaved in-memory evidence',async()=>{const r=runtime(),notices=[];r.c.saveState=()=>{throw Error('Storage quota');};r.c.showToast=message=>notices.push(message);await r.run();assert.equal(r.c.activeMarketResearchRun,null);assert.equal(r.state.market.researchExecution.status,'failed');assert.ok(r.state.market.researchResults.some(x=>x.url==='https://old.example/evidence'));assert.ok(notices.some(x=>x.includes('Workspace save did not complete')));});
test('render-time market localization preserves research ownership through real normalized object replacement',async()=>{
 const r=runtime();let replacements=0;r.c.renderMarketStrategy=()=>{const before=r.state.market;r.state.market=Engine.localizeGeneratedState(before,r.state.profile,'en');assert.notEqual(r.state.market,before);replacements++;};await r.run();assert.ok(replacements>=2);assert.equal(r.calls.filter(([url])=>url.includes('web-search')||url.includes('firecrawl-search')).length,2);assert.notEqual(r.state.market.researchStatus,'running');assert.ok(r.state.market.researchExecution.receipts.some(item=>item.stage==='discovery'&&item.status==='zero_results'));
});
test('custom URL-only research preserves explicit empty categories and performs bounded direct reads',async()=>{
 const r=runtime({timeout:2000,fetchImpl:async url=>{assert.ok(url.endsWith('/firecrawl-scrape'));return new Response(JSON.stringify({data:{markdown:'Hospital clinical software expansion Finland official announcement'}}));}});
 r.state.market.researchSourceTypes=[];r.state.market.researchSourceTypesCustomized=true;r.c.LeadIntelMarket.buildResearchPlan=Engine.buildResearchPlan;
 r.c.$('research-custom-sources').value=Array.from({length:24},(_,i)=>`https://hospital.example/announcement-${i}`).concat(['https://hospital.example/announcement-0','javascript:alert(1)']).join('\n');r.c.$('research-instructions').value='';r.c.document={querySelectorAll:()=>[]};vm.runInContext(extract('readResearchSettings'),r.c);await r.run();
 assert.equal(r.state.market.researchQueries.length,0);assert.equal(r.state.market.researchSourceTypes.length,0);assert.equal(r.calls.length,20);assert.equal(r.state.market.researchSourceStatus.openai,'idle');assert.equal(r.state.market.researchExecution.receipts.filter(item=>item.stage==='custom_source').length,20);assert.equal(r.state.market.researchExecution.receipts.filter(item=>item.stage==='discovery').length,0);assert.ok(r.state.market.researchResults.some(item=>item.url==='https://old.example/evidence'));
});
test('an unauthenticated research request retains its selected resume mode without spending provider requests',async()=>{const r=runtime(),session=new Map();let signIns=0;r.bridge.session={authenticated:false};r.bridge.workspace=null;r.bridge.signIn=()=>signIns++;r.c.sessionStorage={setItem:(key,value)=>session.set(key,value),getItem:key=>session.get(key)||null,removeItem:key=>session.delete(key)};await r.run('deep');assert.equal(signIns,1);assert.equal(session.get('resume'),'deep');assert.equal(r.calls.length,0);assert.notEqual(r.state.market.researchStatus,'running');assert.equal(r.c.activeMarketResearchRun,null);assert.ok(r.state.market.researchResults.some(item=>item.url==='https://old.example/evidence'));});
test('an explicit false persistence result cannot produce a successful research report',async()=>{const r=runtime(),notices=[];let reports=0;r.c.saveState=()=>false;r.c.showToast=message=>notices.push(message);r.c.researchReportUi={capture(){reports++;}};await r.run();assert.equal(r.c.activeMarketResearchRun,null);assert.equal(r.state.market.researchExecution.status,'failed');assert.equal(reports,0);assert.equal(r.calls.length,0);assert.ok(notices.some(message=>message.includes('Workspace save did not complete')));});
test('a local synchronization conflict stops research without finally replacing the conflicted current state',async()=>{const r=runtime();let conflictedState;r.c.saveState=()=>{r.c.window.__leadIntelLocalStrategyConflict=true;conflictedState=JSON.stringify(r.state.market);return false;};await r.run();assert.equal(r.c.activeMarketResearchRun,null);assert.equal(r.calls.length,0);assert.equal(JSON.stringify(r.state.market),conflictedState);});
test('research waits for its optional report decision and checks workspace ownership before completion',async()=>{
 const r=runtime();let release,entered,settled=false;const started=new Promise(resolve=>entered=resolve),gate=new Promise(resolve=>release=resolve);
 r.c.researchReportUi.capture=()=>{entered();return gate;};
 const pending=r.run().then(()=>settled=true);await started;assert.equal(settled,false);assert.ok(r.c.activeMarketResearchRun);
 r.bridge.workspace={id:'w2'};const before=JSON.stringify(r.state.market),saves=r.saved.length;
 release();await pending;assert.equal(r.c.activeMarketResearchRun,null);assert.equal(JSON.stringify(r.state.market),before);assert.equal(r.saved.length,saves);
});

test('retrying evidence review sends only unchecked saved passages to the reviewer',async()=>{
 const r=runtime({fetchImpl:async(url,options)=>{
  assert.ok(url.includes('/ai/research-verification'));const body=JSON.parse(options.body);
  assert.deepEqual(body.evidence.map(row=>row.url),['https://new.example/team']);
  return Response.json({provider:'perplexity',status:'complete',verdicts:[{evidence_id:'evidence-1',relevance:'moderate',commercial_fit:'moderate'}]});
 }});
 const market=r.state.market;market.researchMode='deep';market.researchVerification={status:'partial',provider:'perplexity'};
 market.researchResults=[{url:'https://old.example/team',verification:{provider:'gemini',relevance:'strong'}},{url:'https://new.example/team'}];
 market.researchContextFingerprint=r.c.researchContextFingerprint();
 market.researchExecution={receipts:[{stage:'discovery',provider:'anthropic',status:'complete'}]};
 r.c.LeadIntelResearchVerification=require('../market-research-verification.js');
 await r.c.retryEvidenceReview({});
 assert.equal(r.calls.length,1);assert.equal(market.researchResults[0].verification.provider,'gemini');
 assert.equal(market.researchResults[1].verification.provider,'perplexity');assert.equal(market.researchVerification.coverage.reviewed,2);
 assert.deepEqual(market.researchExecution.receipts.map(row=>row.provider),['anthropic','perplexity']);
});
test('government checks that finished before a deadline stay in the interrupted run (Codex P2 on #1393)',{timeout:5000},async()=>{
 let entered;const started=new Promise(resolve=>entered=resolve),r=runtime({timeout:60000,fetchImpl:()=>{if(r.calls.length===2)entered();return new Promise(()=>{});}}),timers=new Map();let next=0,deadline;
 r.c.LEADINTEL_API='https://api.example';r.c.URLSearchParams=URLSearchParams;r.c.AbortSignal=AbortSignal;
 r.c.window.fetch=async()=>({ok:true,json:async()=>({governmentSources:{market:'Finland',checkedAt:'2026-12-22T21:00:00Z',status:'unsupported',sources:[]}})});
 r.c.setTimeout=(callback,delay)=>{const id=++next;timers.set(id,callback);if(!deadline){deadline={callback,delay};}return id;};r.c.clearTimeout=id=>timers.delete(id);
 const run=r.run();await started;await tick();deadline.callback();await run;
 assert.equal(r.state.market.researchExecution.status,'cancelled');
 assert.deepEqual(JSON.parse(JSON.stringify((r.state.market.governmentSources||[]).map(row=>[row.market,row.checkedAt]))),[['Finland','2026-12-22T21:00:00Z']]);
});
test('cancelling research is not held up by a slow government check (Codex P2 on #1393)',{timeout:5000},async()=>{
 const r=runtime({fetchImpl:async()=>new Response(JSON.stringify({results:[]}))});
 r.c.LEADINTEL_API='https://api.example';r.c.URLSearchParams=URLSearchParams;r.c.AbortSignal=AbortSignal;
 let asked;const pending=new Promise(resolve=>asked=resolve);
 r.c.window.fetch=()=>{asked();return new Promise(()=>{});};
 const run=r.run();await pending;for(let i=0;i<20;i++)await tick();
 r.c.activeMarketResearchRun?.controller.abort();
 await run;
 assert.notEqual(r.state.market.researchStatus,'running');
});
