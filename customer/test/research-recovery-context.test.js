const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const Market=require('../market-engine.js'),Conditions=require('../market-conditions-engine.js'),Integrity=require('../strategy-integrity.js');
const app=fs.readFileSync(require.resolve('../app.js'),'utf8');
function fn(name,next){return app.slice(app.indexOf('function '+name+'('),app.indexOf(next,app.indexOf('function '+name+'(')));}
function opportunityRecovery(){
 const state={website:'https://seller.example',profile:{companyName:'Seller',priorityOffers:'Clinical software',targetMarkets:'Finland'},market:{icps:[{id:'core',active:true},{id:'icp-opportunity-led',type:'opportunity-led',active:false,description:'Evidence-backed opportunities'}],signals:[{id:'expansion',name:'Clinic expansion',keywords:'new clinic',active:true,weight:5}],researchResults:[{url:'https://source.example/clinic',text:'A new clinic opens.'}],opportunities:[{active:true,evidence:[{url:'https://source.example/clinic'}]}],researchStatus:'complete',researchExecution:{runId:'completed-run',status:'complete',completedAt:1794201278178},researchHistory:[{id:'completed-run',sourceCount:1,status:'complete'}],researchQuality:{passed:true}}};
 const ctx={state,LeadIntelStrategyIntegrity:Integrity,LeadIntelCompanyBrain:{unrelatedSignals:()=>[]}};vm.createContext(ctx);vm.runInContext(fn('strategyIntegrity','function captureStrategyContext')+fn('researchContextFingerprint','function returnToProfileResearch'),ctx);state.market.researchContextFingerprint=ctx.researchContextFingerprint();state.market.icps[1].active=true;state.market.researchContextStale=true;return {state,ctx};
}
test('research fingerprints ignore object property order while retaining material edits',()=>{
 const {state,ctx}=opportunityRecovery();
 state.answers={priority_offers:'Clinical software',buyer_roles:'Operations Director'};
 state.workspaceGoals={successOutcome:'Find opportunities',measurement:'Qualified buyers'};
 const before=ctx.researchContextFingerprint(),legacy=Integrity.researchFingerprint(state,true),strategy=Integrity.signature(state);
 state.answers={buyer_roles:'Operations Director',priority_offers:'Clinical software'};
 state.workspaceGoals={measurement:'Qualified buyers',successOutcome:'Find opportunities'};
 assert.equal(Integrity.signature(state),strategy);
 assert.equal(ctx.researchContextFingerprint(),before);
 assert.notEqual(Integrity.researchFingerprint(state,true),legacy,'the old digest was order-sensitive');
 state.answers.priority_offers='Payroll software';assert.notEqual(ctx.researchContextFingerprint(),before);
});
test('only an exactly reproduced legacy research digest migrates without new provider calls',()=>{
 const {state,ctx}=opportunityRecovery(),evidence=JSON.stringify(state.market.researchResults);
 state.market.researchContextFingerprint=Integrity.researchFingerprint(state,true);
 state.market.strategyApproved=false;
 assert.equal(ctx.syncResearchContextStale(),false);
 assert.equal(state.market.researchContextFingerprint,ctx.researchContextFingerprint());
 assert.match(state.market.researchContextFingerprint,/:research:v2:/);
 assert.equal(state.market.strategyApproved,false);
 assert.equal(JSON.stringify(state.market.researchResults),evidence);
 state.answers={a:'one',b:'two'};state.market.researchContextFingerprint=ctx.researchContextFingerprint();
 const saved=JSON.parse(JSON.stringify(state));saved.answers={b:'two',a:'one'};Object.assign(state,saved);
 assert.equal(ctx.syncResearchContextStale(),false,'canonical digests survive rehydration property order changes');
});
test('an unmatched legacy digest remains stale even when current Strategy inputs are valid',()=>{
 const {state,ctx}=opportunityRecovery();state.answers={a:'one',b:'two'};
 const original=Integrity.researchFingerprint(state,true);state.market.researchContextFingerprint=original;
 state.answers={b:'two',a:'one'};
 assert.equal(ctx.syncResearchContextStale(),true);
 assert.equal(state.market.researchContextFingerprint,original,'do not bless an unreproduced historical preimage');
});
test('completed Opportunity-led recovery also requires exact matching of the legacy original scope',()=>{
 const {state,ctx}=opportunityRecovery();state.market.icps[1].active=false;
 state.market.researchContextFingerprint=Integrity.researchFingerprint(state,true);
 state.market.icps[1].active=true;
 assert.equal(ctx.syncResearchContextStale(),false);
 assert.equal(state.market.researchContextFingerprint,ctx.researchContextFingerprint());
});
test('completed research is reusable when its only input mismatch is enabling the evidence-backed Opportunity-led profile',()=>{
 const {state,ctx}=opportunityRecovery(),evidence=JSON.stringify(state.market.researchResults);assert.equal(ctx.syncResearchContextStale(),false);assert.equal(state.market.researchContextFingerprint,ctx.researchContextFingerprint());assert.equal(state.market.icps[1].active,true);assert.equal(JSON.stringify(state.market.researchResults),evidence);assert.notEqual(state.market.strategyApproved,true,'Research compatibility does not approve Strategy');assert.equal(ctx.syncResearchContextStale(),false);
});
for(const change of ['market','offer','signal','icp','forced','incomplete','quality','no-evidence','history'])test('Opportunity-led recovery cannot clear a genuine research hold: '+change,()=>{
 const {state,ctx}=opportunityRecovery(),stored=state.market.researchContextFingerprint;
 if(change==='market')state.profile.targetMarkets='Sweden';if(change==='offer')state.profile.priorityOffers='Payroll software';if(change==='signal')state.market.signals[0].weight=9;if(change==='icp')state.market.icps[1].description='Changed buyer scope';if(change==='forced')state.market.researchContextFingerprint='stale:website-reactivated';if(change==='incomplete')state.market.researchExecution.status='running';if(change==='quality')state.market.researchQuality.passed=false;if(change==='no-evidence')state.market.opportunities=[];if(change==='history')state.market.researchHistory=[];
 const expected=state.market.researchContextFingerprint;assert.equal(ctx.syncResearchContextStale(),true);assert.equal(state.market.researchContextFingerprint,expected);assert.notEqual(stored,ctx.researchContextFingerprint());
});
test('signal ID subsets do not falsely mark a researched workspace stale; actual changes do',()=>{
 const state={website:'https://seller.example',profile:{companyName:'Seller',priorityOffers:'Metal fabrication',targetMarkets:'Sweden',recommendedSignals:[{id:'a',name:'Project'},{id:'b',name:'Expansion'}]},market:{icps:[{active:true}],signals:[{id:'a',name:'Project',active:true}],researchResults:[{url:'https://source.example'}],opportunities:[{}]}};
 const ctx={state,LeadIntelStrategyIntegrity:Integrity,LeadIntelMarket:{normalizeSignals:(_,saved)=>saved,localizeGeneratedState:x=>x},LeadIntelCompanyBrain:{unrelatedSignals:()=>[]},contentLanguage:()=> 'en',saveState:()=>{}};
 vm.createContext(ctx);vm.runInContext(fn('strategyIntegrity','function captureStrategyContext')+fn('researchContextFingerprint','function returnToProfileResearch')+fn('ensureMarketStrategySeeded','async function openModule'),ctx);
 vm.runInContext('state.market.researchContextFingerprint=researchContextFingerprint();ensureMarketStrategySeeded();',ctx);assert.notEqual(state.market.researchContextStale,true);
 state.profile.companyName='Another name';vm.runInContext('ensureMarketStrategySeeded();',ctx);assert.equal(state.market.researchContextStale,true,'seller identity is material research input');
 state.profile.companyName='Seller';vm.runInContext('ensureMarketStrategySeeded();',ctx);assert.equal(state.market.researchContextStale,false);
 state.profile.targetMarkets='Finland';vm.runInContext('ensureMarketStrategySeeded();',ctx);assert.equal(state.market.researchContextStale,true);
});
test('research timer, phase, exact context and retry state survive normalize/reload',()=>{
 const input={researchStartedAt:12345,researchPhase:'extracting',researchContextFingerprint:'{"offers":"custom  fabrication"}',openAiRetryProgress:{startedAt:12345,attempt:2,total:4,completed:1}};
 const next=Market.normalizeMarketState(JSON.parse(JSON.stringify(Market.normalizeMarketState(input))));for(const key of Object.keys(input))assert.deepEqual(next[key],input[key]);
});
test('source classification reflects source URLs rather than a news query label',()=>{
 const x=Conditions.assessEvidence([{url:'https://maker.example/products',title:'Products',researchCategory:'news'},{url:'https://maker.example/news/new-plant',title:'Plant'},{url:'https://maker.example/careers/welder',title:'Welder'}]);assert.deepEqual(new Set(x.sourceClasses),new Set(['industry','media','jobs']));
});
test('storage budget preserves independent domains and source classes',()=>{
 const sources=Array.from({length:25},(_,i)=>({url:'https://maker.example/product/'+i,title:'Part '+i,text:'Different '+i+' '+('specification '.repeat(100))}));sources.push({url:'https://journal.example/news/project',title:'Independent news',text:'Evidence '.repeat(60)});
 const selected=Conditions.selectDiverseEvidence(sources,20);assert.ok(selected.some(x=>x.url.includes('journal.example')));assert.ok(selected.length<=20);
});
test('quick research performs bounded diversification follow-up for homogeneous sources',()=>{
 const plan=Conditions.buildAdaptivePlan({mode:'quick',market:'Sweden',offer:'Metal fabrication',results:[{url:'https://one.example/a',title:'One'},{url:'https://two.example/b',title:'Two'}]});assert.equal(plan.queries.length,2);assert.ok(plan.gaps.includes('source diversity'));assert.ok(plan.queries.every(x=>x.query.includes('Sweden Metal fabrication')));
});
test('timeout retry actually recovers and stops after two attempts',async()=>{
 const source=fs.readFileSync(require.resolve('../market-research-provider-resilience.js'),'utf8');const api=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));let calls=0;assert.equal(await api.withOpenAiRetry(async()=>{if(++calls===1)throw new Error('OpenAI search timed out');return 'recovered';},{sleep:async()=>{}}),'recovered');assert.equal(calls,2);
});
test('outdated research repair navigates directly to Profile research',()=>{
 let closed=0,opened=0;const ctx={closeStrategyHandoff:()=>closed++,window:{LeadIntelProfileMarket:{open:()=>opened++}}};vm.runInNewContext(fn('returnToProfileResearch','function researchProfile')+'returnToProfileResearch();',ctx);assert.equal(closed,1);assert.equal(opened,1);
});
test('source diversification derives queries from each workspace offer and market',()=>{
 for(const [offer,market] of [['Legal services','Latvia'],['Office furniture','Finland'],['Metal fabrication','Sweden']]){
 const plan=Conditions.buildAdaptivePlan({mode:'quick',offer,market,results:[{url:'https://one.example',title:'One'},{url:'https://two.example',title:'Two'}]});assert.ok(plan.queries.every(x=>x.query.includes(offer)&&x.query.includes(market)));assert.ok(plan.queries.every(x=>!x.query.includes('Ercon')));
 }
});
test('a research context that changes and then changes back clears the stale latch',()=>{
 const state={website:'https://seller.example',profile:{companyName:'Seller',priorityOffers:'Metal fabrication',targetMarkets:'Sweden',recommendedSignals:[{id:'a',name:'Project'}]},market:{icps:[{active:true}],signals:[{id:'a',name:'Project',active:true}],researchResults:[{url:'https://source.example'}],opportunities:[{}],strategyApproved:true,strategyApprovedAt:'2026-10-24T00:00:00.000Z'}};
 const ctx={state,LeadIntelStrategyIntegrity:Integrity,LeadIntelMarket:{normalizeSignals:(_,saved)=>saved,localizeGeneratedState:x=>x},LeadIntelCompanyBrain:{unrelatedSignals:()=>[]},contentLanguage:()=> 'en',saveState:()=>{}};
 vm.createContext(ctx);vm.runInContext(fn('strategyIntegrity','function captureStrategyContext')+fn('researchContextFingerprint','function returnToProfileResearch')+fn('ensureMarketStrategySeeded','async function openModule'),ctx);
 vm.runInContext('state.market.researchContextFingerprint=researchContextFingerprint();',ctx);
 state.profile.targetMarkets='Finland';vm.runInContext('ensureMarketStrategySeeded();',ctx);assert.equal(state.market.researchContextStale,true);assert.equal(state.market.strategyApproved,false);
 state.profile.targetMarkets='Sweden';vm.runInContext('ensureMarketStrategySeeded();',ctx);assert.equal(state.market.researchContextStale,false);
 // A flag latched by an older build heals on the next seeding when the saved context still matches.
 state.market.researchContextStale=true;vm.runInContext('ensureMarketStrategySeeded();',ctx);assert.equal(state.market.researchContextStale,false);
});
test('a forced stale marker survives seeding until a new run rewrites the fingerprint',()=>{
 const state={website:'https://seller.example',profile:{companyName:'Seller',priorityOffers:'Metal fabrication',targetMarkets:'Sweden',recommendedSignals:[{id:'a',name:'Project'}]},market:{icps:[{active:true}],signals:[{id:'a',name:'Project',active:true}],researchResults:[{url:'https://source.example'}],opportunities:[{}],researchContextStale:true,researchContextFingerprint:'stale:website-reactivated'}};
 const ctx={state,LeadIntelStrategyIntegrity:Integrity,LeadIntelMarket:{normalizeSignals:(_,saved)=>saved,localizeGeneratedState:x=>x},LeadIntelCompanyBrain:{unrelatedSignals:()=>[]},contentLanguage:()=> 'en',saveState:()=>{}};
 vm.createContext(ctx);vm.runInContext(fn('strategyIntegrity','function captureStrategyContext')+fn('researchContextFingerprint','function returnToProfileResearch')+fn('ensureMarketStrategySeeded','async function openModule')+'ensureMarketStrategySeeded();',ctx);
 assert.equal(state.market.researchContextStale,true);
 state.market.researchResults=[];vm.runInContext('ensureMarketStrategySeeded();',ctx);assert.equal(state.market.researchContextStale,false,'no saved research means nothing can be stale');
});
test('retained previous research keeps the fingerprint of the run it came from and the handoff gate compares live',()=>{
 assert.match(app,/fingerprint:state\.market\.researchContextFingerprint/);
 assert.match(app,/state\.market\.researchContextFingerprint=previous\.fingerprint\|\|"stale:rerun-failed"/);
 assert.match(fn('strategyHandoffModel','function renderStrategyHandoff'),/^function strategyHandoffModel\(\)\{\s*syncResearchContextStale\(\);/);
});

test('a run with no new evidence restores the uncovered-signal record with the prior fingerprint',()=>{
 // The fingerprint was already advanced when the added signal was accepted, so a
 // cancelled or failed rerun must not permanently clear researchSignalGaps.
 assert.match(app,/signalGaps:\[\.\.\.\(state\.market\.researchSignalGaps\|\|\[\]\)\]/);
 assert.match(app,/researchContextStale=true;state\.market\.researchSignalGaps=previous\.signalGaps;/);
});

test('preexisting digests from the two reviewed-answer spellings survive reference migration only for the original targeting',()=>{
 const {state,ctx}=opportunityRecovery();
 state.approved=true;state.market.strategyApproved=true;
 state.answers={priority_offers:'Clinical software',ideal_customer:'Clinics',buyer_roles:'Manager',exclusions:'Retailers'};
 state.answerStatus=Object.fromEntries(Object.keys(state.answers).map(id=>[id,'accepted']));
 state.referenceCustomerPortfolio={lists:[]};
 const sortKeys=(_key,value)=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])):value;
 const original=Integrity.material(state);
 const oldStrategy=Integrity.VERSION+':'+Integrity.digest(JSON.stringify(original,sortKeys));
 state.market.strategyApproval={version:1,signature:oldStrategy,approvedAt:'2026-11-18'};
 delete original.opportunities;delete original.evidence;
 state.market.researchContextFingerprint=Integrity.VERSION+':research:v2:'+Integrity.digest(JSON.stringify(original,sortKeys));
 state.answerStatus=Object.fromEntries(Object.keys(state.answers).map(id=>[id,'user']));
 delete state.referenceCustomerPortfolio;
 assert.equal(Integrity.status(state).current,true,'a stale latch from an older client cannot overrule the matching researched inputs');
 assert.equal(Integrity.status(state).signature,oldStrategy);
 assert.equal(ctx.syncResearchContextStale(),false);
 assert.equal(state.market.researchContextFingerprint,Integrity.researchFingerprint(state));
 state.answerStatus.buyer_roles='draft';
 assert.equal(Integrity.status(state).current,false,'reviewed and draft inputs remain distinct');
 assert.equal(Integrity.status(state).code,'research_stale');
 state.answerStatus.buyer_roles='user';
 state.market.signals[0].weight+=1;
 assert.equal(ctx.syncResearchContextStale(),true);
 assert.equal(Integrity.status(state).code,'research_stale');
 assert.equal(Integrity.approval(state),null);
});

test('a legacy hold without a reproducible fingerprint keeps its evidence and an actionable recovery',()=>{
 const {state,ctx}=opportunityRecovery();state.approved=true;
 state.market.researchContextFingerprint='';state.market.researchContextStale=true;state.market.strategyApproved=false;
 assert.equal(ctx.syncResearchContextStale(),true);
 assert.equal(Integrity.status(state).code,'research_stale');
 assert.equal(Integrity.status(state).recovery,'strategy','the user can review the available research choices in Strategy');
 state.approved=false;assert.equal(Integrity.status(state).recovery,'profile');
 state.approved=true;state.market.researchResults=[];
 assert.equal(ctx.syncResearchContextStale(),false);
 assert.equal(Integrity.status(state).recovery,'strategy');
});

test('reseeding a researched Strategy after a reference update preserves the saved signal subset through real normalization',()=>{
 const profile={companyName:'Clinic supplier',priorityOffers:'Clinical software',targetMarkets:'Finland',recommendedSignals:[{id:'expansion',name:'Expansion'},{id:'project',name:'Project'}]};
 const market=Market.normalizeMarketState({icps:Market.buildIcpCandidates(profile),signals:[{id:'historical',name:'Reviewed investment',active:true,weight:8}],opportunities:[{id:'opportunity',evidence:[{url:'https://clinic.example/project'}]}],researchResults:[{url:'https://clinic.example/project'}],strategyApproved:true});
 const state={website:'https://supplier.example',profile,market,approved:true};
 state.market.researchContextFingerprint=Integrity.researchFingerprint(state);
 state.market.strategyApproval=Integrity.approval(state);
 const ctx={state,LeadIntelMarket:Market,LeadIntelStrategyIntegrity:Integrity,contentLanguage:()=> 'en',saveState:()=>{}};
 vm.createContext(ctx);
 vm.runInContext(fn('strategyIntegrity','function captureStrategyContext')+fn('researchContextFingerprint','function returnToProfileResearch')+fn('ensureMarketStrategySeeded','async function openModule')+'ensureMarketStrategySeeded();',ctx);
 assert.deepEqual(state.market.signals.map(signal=>signal.id),['historical']);
 const reopened=JSON.parse(JSON.stringify(state));
 assert.equal(Integrity.researchContext(reopened).stale,false);
 assert.equal(Integrity.status(reopened).current,true);
 state.market.signals=[];state.market.deletedSignalIds=['historical'];
 vm.runInContext('ensureMarketStrategySeeded();',ctx);
 assert.deepEqual(state.market.signals,[],'removing every saved signal must not activate a new recommendation');
 assert.equal(Integrity.status(state).current,false);
});

test('opening the reference library migrates a single active published model without invalidating its research or Strategy',()=>{
 const Portfolio=require('../reference-customer-portfolio.js'),Ref=require('../reference-customers.js');
 const rows=[{id:'r1',companyName:'Clinical practice',website:'https://practice.example',status:'ready',reviewed:true}];
 const dna={version:3,calibrationVersion:2,active:true,activeCount:1,fingerprint:'published-1',dimensions:[{key:'industry',values:['Healthcare'],weight:1}]};
 const model={active:true,fingerprint:'published-1',dna,activeCount:1,activeRows:rows,updatedAt:'2026-11-12'};
 const original=opportunityRecovery().state;
 original.approved=true;original.market.strategyApproved=true;original.market.researchContextStale=false;
 original.referenceCustomers=Ref.normalizeReferenceState({rows,dna,publishedModel:model,activated:true,activeIds:['r1'],fingerprint:'published-1'});
 original.market.researchContextFingerprint=Integrity.researchFingerprint(original);
 original.market.strategyApproval=Integrity.approval(original,'2026-11-13');
 assert.equal(Integrity.status(original).current,true);

 const migrated=JSON.parse(JSON.stringify(Portfolio.migrateLegacy(original)));
 const [active]=migrated.referenceCustomerPortfolio.lists;
 assert.equal(active.active,true);
 assert.deepEqual(active.reference.publishedModel,original.referenceCustomers.publishedModel);
 assert.equal(Integrity.researchContext(migrated).stale,false);
 assert.equal(Integrity.status(migrated).signature,original.market.strategyApproval.signature);
 assert.equal(Integrity.status(migrated).current,true);

 function verifyHold(change){
  const updated=structuredClone(migrated);change(updated);
  assert.equal(Integrity.researchContext(updated).stale,true);
  assert.equal(Integrity.status(updated).current,false);
 }
 verifyHold(s=>{s.referenceCustomerPortfolio.lists[0].reference.publishedModel.dna.dimensions[0].values=['Logistics'];});
 verifyHold(s=>{s.referenceCustomerPortfolio.lists[0].active=false;});
 verifyHold(s=>{s.referenceCustomerPortfolio.lists.push({...structuredClone(active),id:'second-active-list'});});
 verifyHold(s=>{s.market.signals[0].weight+=1;});
 migrated.market.researchContextFingerprint=Integrity.researchContext(migrated).fingerprint;
 migrated.referenceCustomerPortfolio.lists[0].id='replacement-list';
 assert.equal(Integrity.researchContext(migrated).stale,true,'a research digest that already named a list still requires that list');
});
