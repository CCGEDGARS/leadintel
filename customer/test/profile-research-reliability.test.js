const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const engine=require('../company-research-engine.js');
const ui=fs.readFileSync(require.resolve('../company-research-ui.js'),'utf8').replace(/^import .*?;\s*/gm,'')+'\nglobalThis.hooks={hydrateMaterialEvidence,runCompanyResearch,runAiSynthesis,renderResearchReview,scrapeSource,retainAcceptedEvidence};';
const STATE='leadintel_customer_v2_state',META='leadintel_customer_v2_research_meta_v1';
function runtime({fetchImpl,prior=false}={}){
 const dom=new JSDOM('<div id="research-summary"></div>');const saved=new Map(),calls=[],events=[],actions=new Map(),tasks=new Map(),timers=[];
 const state={website:'https://sample.example/',targetMarkets:['Germany'],additionalLinks:[],documents:[],answers:{...Object.fromEntries(engine.QUESTION_IDS.map(id=>[id,''])),priority_offers:'Confirmed inventory software',proof_points:prior?'Original named project proof':''},answerStatus:{priority_offers:'user'},profile:prior?{companyName:'Approved company'}:null,approved:prior,market:prior?{strategy:'Keep strategy'}:{},step:2,scrapedSources:prior?[{type:'website',url:'https://sample.example/old-proof',title:'Old proof',text:'Original named project proof',role:'primary',status:'ready'}]:[]};
 saved.set(STATE,JSON.stringify(state));if(prior)saved.set(META,JSON.stringify({website:state.website,generatedAt:'2026-10-01',mode:'ai',provider:'OpenAI',sourceCount:1,fields:{proof_points:{origin:'evidence_draft',reviewed:true,draftValue:'Original named project proof',sourceIds:['S1'],confidence:'high'}}}));
 const bridge={session:{authenticated:true},workspace:{id:'w1'},saveNow:async()=>({ok:true})};
 const window={LeadIntelMaterialEvidence:require('../company-material-evidence.js'),LeadIntelCompanyResearch:engine,LeadIntelServerBridge:bridge,LeadIntelFirstPartyResearch:{selectInternalLinks:()=>[]},LeadIntelTaskCentre:{start(task){tasks.set(task.id,{...task,status:'running'});},registerActions(id,value){actions.set(id,value);},update(){},get:id=>tasks.get(id),complete(id){tasks.get(id).status='complete';},fail(id){tasks.get(id).status='failed';}},addEventListener(){},removeEventListener(){},dispatchEvent(event){events.push(event);}};
 const context={window,document:dom.window.document,localStorage:{getItem:key=>saved.get(key)||null,setItem:(key,value)=>saved.set(key,String(value))},URL,URLSearchParams,AbortController,CustomEvent:class{constructor(type,options){this.type=type;this.detail=options?.detail;}},setTimeout(fn,ms){timers.push({fn,ms});return timers.length;},clearTimeout(){},console,fetch:async(url,options)=>{calls.push({url,options});if(fetchImpl){const result=await fetchImpl(url,options);if(result)return result;}if(url.includes('/api/ai/generate'))return response({provider:'gemini',model:'fixture',text:JSON.stringify({fields:{ideal_customer:{value:'Warehouse operators',confidence:'medium',source_ids:['S1']}}})});if(url.includes('scrape'))return response({data:{markdown:'We provide inventory software for warehouse operators.',metadata:{title:'Sample Software',sourceURL:'https://sample.example/'}}});return response({data:[]});}};
 vm.runInNewContext(ui,context);return {context,saved,calls,events,actions,tasks,timers,hooks:context.hooks,state:()=>JSON.parse(saved.get(STATE)),meta:()=>JSON.parse(saved.get(META)||'{}'),close:()=>dom.window.close()};
}
function response(payload,status=200){return {ok:status>=200&&status<300,status,json:async()=>payload};}
async function flush(){for(let i=0;i<120;i++)await Promise.resolve();}

test('canceling after extraction preserves previous profile, answers and source citations',async()=>{
 const r=runtime({prior:true,fetchImpl:async url=>url.includes('/api/ai/generate')?new Promise(()=>{}):null});const before=r.saved.get(STATE);const pending=r.hooks.runCompanyResearch({rerun:true});await flush();assert.ok(r.calls.some(call=>call.url.includes('/api/ai/generate')));const [id,action]=[...r.actions][0];r.tasks.get(id).status='canceled';action.cancel();await pending;
 const {researchMeta,...retained}=r.state();assert.deepEqual(retained,JSON.parse(before));assert.equal(researchMeta.lastFailure,r.meta().lastFailure);assert.equal(r.meta().fields.proof_points.sourceIds[0],'S1');assert.equal(r.tasks.get(id).status,'canceled');r.close();
});

test('foreign redirects cannot masquerade as extracted evidence from the company domain',async()=>{
 const r=runtime({fetchImpl:async url=>url.includes('scrape')?response({data:{markdown:'Unrelated company content',metadata:{title:'Different company',sourceURL:'https://unrelated.example/'}}}):null});await r.hooks.runCompanyResearch();assert.equal(r.state().scrapedSources.length,0);assert.equal(r.meta().mode,'failed');assert.equal(r.calls.filter(call=>call.url.includes('/api/ai/generate')).length,0);r.close();
});

test('unknown provider identities are not reported as an OpenAI execution',async()=>{
 const r=runtime({fetchImpl:async url=>url.includes('/api/ai/generate')?response({text:JSON.stringify({fields:{ideal_customer:{value:'Warehouse operators',confidence:'medium',source_ids:['S1']}}})}):null});await r.hooks.runCompanyResearch();assert.notEqual(r.meta().provider,'OpenAI');r.close();
});

test('accepted citations continue pointing at their original source after a successful refresh',async()=>{
 const r=runtime({prior:true});const state=r.state();state.answers.proof_points='Original named project proof';state.answerStatus.proof_points='accepted';r.saved.set(STATE,JSON.stringify(state));await r.hooks.runCompanyResearch({rerun:true});const field=r.meta().fields.proof_points;const source=r.state().scrapedSources[Number(field.sourceIds[0].slice(1))-1];assert.equal(r.state().answers.proof_points,'Original named project proof');assert.equal(source.url,'https://sample.example/old-proof');assert.equal(source.text,'Original named project proof');r.close();
});

test('a changed workspace during bridge initialization cannot send old evidence to its AI provider',async()=>{
 const r=runtime({prior:true});r.context.window.LeadIntelServerBridge.session=null;const pending=r.hooks.runAiSynthesis();await flush();r.context.window.LeadIntelServerBridge.workspace={id:'w2'};r.context.window.LeadIntelServerBridge.session={authenticated:true};r.timers.find(timer=>timer.ms===1800).fn();await pending;assert.equal(r.calls.length,0);r.close();
});

test('AI parser rejects fabricated factual proof without usable citations and confines hypotheses',()=>{
 const parsed=engine.parseAiDraft(JSON.stringify({fields:{proof_points:{value:'ISO 9001 certified',confidence:'high',source_ids:['S99']},priority_offers:{value:'Invented consulting',confidence:'high',draft_type:'hypothesis',source_ids:[]},ideal_customer:{value:'Warehouse operators',confidence:'high',draft_type:'hypothesis',source_ids:['S1']}}}),['S1']);assert.equal(parsed.proof_points,undefined);assert.equal(parsed.priority_offers,undefined);assert.equal(parsed.ideal_customer.confidence,'medium');assert.deepEqual(parsed.ideal_customer.sourceIds,[]);
});

test('malformed AI citation arrays fail closed without discarding other valid fields',()=>{
 const parsed=engine.parseAiDraft(JSON.stringify({fields:{proof_points:{value:'Certified',confidence:'high',sourceIds:'S1'},ideal_customer:{value:'Warehouse operators',confidence:'medium',source_ids:['S1']}}}),['S1']);assert.equal(parsed.proof_points,undefined);assert.equal(parsed.ideal_customer.value,'Warehouse operators');
});

test('research records executed searches with zero results separately from failed extraction',async()=>{
 const r=runtime({fetchImpl:async(url,options)=>{if(url.includes('search')){const query=JSON.parse(options.body).query;if(query.includes('quality'))return response({error:'Unavailable'},503);return response({data:[]});}return null;}});await r.hooks.runCompanyResearch();const execution=r.meta().execution;assert.ok(execution);assert.ok(execution.receipts.some(row=>row.operation==='search'&&row.status==='empty'&&row.resultCount===0));assert.ok(execution.receipts.some(row=>row.operation==='search'&&row.status==='failed'));assert.ok(execution.receipts.some(row=>row.operation==='extract'&&row.status==='succeeded'));assert.equal(execution.status,'partial');assert.equal(execution.receipts.filter(row=>row.provider==='Scrapling'||row.provider==='Apollo').length,0);r.close();
});

test('research reports a cloud save failure while retaining the usable local evidence',async()=>{
 const r=runtime();r.context.window.LeadIntelServerBridge.saveNow=async()=>({saved:false,conflict:true});await r.hooks.runCompanyResearch();assert.ok(r.state().scrapedSources.length);assert.equal(r.meta().persistence,'local-only');assert.equal([...r.tasks.values()][0].status,'failed');r.close();
});

for(const change of ['website','profile','approval','workspace','account'])test(`late research after ${change} change neither starts follow-up providers nor changes evidence`,async()=>{
 let finish;const r=runtime({fetchImpl:async url=>url.includes('scrape')?new Promise(resolve=>{finish=()=>resolve(response({data:{markdown:'We provide inventory software.',metadata:{title:'Sample Software'}}}));}):null});const pending=r.hooks.runCompanyResearch();await flush();const state=r.state();if(change==='website')state.website='https://new.example/';if(change==='profile')state.profile={companyName:'User edited'};if(change==='approval')state.approved=true;if(change==='workspace')r.context.window.LeadIntelServerBridge.workspace={id:'w2'};if(change==='account')r.saved.set('leadintel_account_context_v1','new account');r.saved.set(STATE,JSON.stringify(state));finish();await pending;assert.equal(r.calls.length,1);assert.deepEqual(r.state(),state);r.close();
});

test('saved optional links remain research inputs when their Setup textarea is not mounted',async()=>{const r=runtime();const state=r.state();state.additionalLinks=['https://sample.example/catalog'];r.saved.set(STATE,JSON.stringify(state));await r.hooks.runCompanyResearch();assert.ok(r.calls.some(call=>call.url.includes('scrape')&&JSON.parse(call.options.body).url==='https://sample.example/catalog'));assert.deepEqual(r.state().additionalLinks,['https://sample.example/catalog']);r.close();});

test('failed AI refresh preserves the previously approved profile and its original evidence',async()=>{const r=runtime({prior:true,fetchImpl:async url=>url.includes('/api/ai/generate')?response({error:'Provider unavailable'},503):null});const before=r.saved.get(STATE);await r.hooks.runCompanyResearch({rerun:true});const {researchMeta,...retained}=r.state();assert.deepEqual(retained,JSON.parse(before));assert.equal(researchMeta.lastFailure,r.meta().lastFailure);assert.match(r.meta().lastFailure,/Provider unavailable/);r.close();});

test('the research UI refuses a tentative website that differs from the activated workspace website',async()=>{const r=runtime();const input=r.context.document.createElement('input');input.id='company-website';input.value='https://tentative.example/';r.context.document.body.append(input);await r.hooks.runCompanyResearch();assert.equal(r.calls.length,0);assert.equal(r.state().website,'https://sample.example/');r.close();});

test('AI cannot cite a source excluded from the bounded synthesis prompt',async()=>{const r=runtime({prior:true,fetchImpl:async url=>url.includes('/api/ai/generate')?response({provider:'gemini',text:JSON.stringify({fields:{ideal_customer:{value:'Unsupported market assertion',confidence:'high',source_ids:['S13']}}})}):null});const state=r.state();state.scrapedSources=Array.from({length:13},(_,index)=>({url:'https://sample.example/page-'+index,type:'website',text:'Company identity',role:'primary'}));r.saved.set(STATE,JSON.stringify(state));assert.equal(await r.hooks.runAiSynthesis(),false);assert.equal(r.state().answers.ideal_customer,'');r.close();});

test('a customer answer differing from its old draft is preserved even if review metadata is stale',()=>{const merged=engine.mergeDraft({priority_offers:'Customer changed offer'},{priority_offers:{value:'New AI offer',confidence:'high',sourceIds:['S1']}},{priority_offers:{origin:'evidence_draft',reviewed:false,draftValue:'Old AI offer',sourceIds:['S1']}});assert.equal(merged.answers.priority_offers,'Customer changed offer');assert.equal(merged.meta.priority_offers.origin,'user');assert.deepEqual(merged.meta.priority_offers.sourceIds,[]);});

test('executed fallback receipts remain visible without attributing extraction to the failed provider',async()=>{const r=runtime({fetchImpl:async url=>url.includes('scrape')?response({researchTrace:[{provider:'firecrawl',operation:'extract',status:'failed',httpStatus:429,results:0},{provider:'direct',operation:'extract',status:'succeeded',results:1}],data:{markdown:'We provide inventory software.',metadata:{title:'Sample Software',source:'direct-fallback',url:'https://sample.example/'}}}):null});await r.hooks.runCompanyResearch();const row=r.meta().execution.receipts.find(row=>row.operation==='extract');assert.equal(row.provider,'direct');assert.equal(row.trace[0].status,'failed');assert.equal(row.trace[0].provider,'firecrawl');r.hooks.renderResearchReview();assert.match(r.context.document.getElementById('research-summary').textContent,/Research execution/);r.close();});

test('individual field citations never render executable URLs from old saved evidence',()=>{const r=runtime({prior:true});const state=r.state();state.scrapedSources[0].url='javascript:alert(1)';r.saved.set(STATE,JSON.stringify(state));const field=r.context.document.createElement('textarea');field.dataset.question='proof_points';field.value='Original named project proof';r.context.document.body.append(field);const meta=r.context.document.createElement('div');meta.dataset.researchMeta='proof_points';r.context.document.body.append(meta);r.hooks.renderResearchReview();assert.equal(meta.querySelector('a[href^="javascript:"]'),null);assert.match(meta.textContent,/Old proof/);r.close();});

test('refresh reserves retained citations within the source and character envelope',()=>{const r=runtime({prior:true});const state=r.state();state.scrapedSources=Array.from({length:3},(_,i)=>({url:'https://sample.example/old-proof-'+i,text:'p'.repeat(30000)}));state.answers.proof_points='Preserved proof';const sources=Array.from({length:25},(_,i)=>({id:'S'+(i+1),url:'https://sample.example/fresh-'+i,text:'n'.repeat(4000),role:'primary'}));const merged={answers:{proof_points:'Preserved proof',ideal_customer:'New fit'},meta:{proof_points:{sourceIds:['S1','S2','S3']},ideal_customer:{sourceIds:['S1']}}};const result=r.hooks.retainAcceptedEvidence(sources,state,{proof_points:{origin:'evidence_draft',reviewed:true}},merged);assert.ok(result.length<=25);assert.ok(result.reduce((total,source)=>total+source.text.length,0)<=100000);const citation=merged.meta.proof_points.sourceIds[0];assert.equal(result.find(source=>source.id===citation).url,'https://sample.example/old-proof-0');assert.ok(result.some(source=>source.id==='S1'));r.close();});

test('refresh fails safely instead of dropping required website evidence to make room for retained citations',()=>{const r=runtime({prior:true});const state=r.state();state.scrapedSources=Array.from({length:25},(_,i)=>({url:'https://sample.example/old-'+i,text:'Old proof '+i}));state.answers.proof_points='Accepted proof';const merged={answers:{proof_points:'Accepted proof'},meta:{proof_points:{sourceIds:Array.from({length:25},(_,i)=>'S'+(i+1))}}};assert.throws(()=>r.hooks.retainAcceptedEvidence([{id:'S1',type:'website',role:'primary',url:'https://sample.example/',text:'Current company identity'}],state,{proof_points:{origin:'evidence_draft',reviewed:true}},merged),/research limit/);r.close();});

function canonicalRuntime(){const scope={URL,Date,console};vm.createContext(scope);for(const file of ['step2-brief-schema.js','profile-engine.js','company-brain.js','canonical-intelligence.js','canonical-profile-runtime.js'])vm.runInContext('(function(){'+fs.readFileSync(require.resolve('../'+file),'utf8')+'\n})()',scope);return scope;}
for(const [label,documents,wantId] of [
 ['explicit document ID',[{id:'brochure-42',name:'Certificate.pdf',text:'Certification ABC is explicitly evidenced.'}],'brochure-42'],
 ['original unfiltered document index',[{name:'Unreadable.pdf',text:''},{name:'Certificate.pdf',text:'Certification ABC is explicitly evidenced.'}],'D2'],
 ['fallback collision with an explicit ID',[{id:'D2',name:'Unreadable.pdf',text:''},{name:'Certificate.pdf',text:'Certification ABC is explicitly evidenced.'}],'D3']
])test(`document citation survives actual synthesis, canonical build and reload with ${label}`,async()=>{
 let suppliedId;const r=runtime({prior:true,fetchImpl:async(url,options)=>{if(!url.includes('/api/ai/generate'))return null;const prompt=JSON.parse(options.body).prompt;suppliedId=prompt.match(/\[([^\]]+)\] PDF Certificate\.pdf/)[1];return response({provider:'gemini',text:JSON.stringify({fields:{differentiation:{value:'Certification ABC',confidence:'high',source_ids:[suppliedId],rationale:'Certificate confirms ABC.'}}})});}});
 const state=r.state();state.documents=documents;r.saved.set(STATE,JSON.stringify(state));assert.equal(await r.hooks.runAiSynthesis(),true);
 const result=r.state(),meta=r.meta();result.answerStatus.differentiation='accepted';meta.fields.differentiation.reviewed=true;result.researchMeta=meta;
 const canonical=canonicalRuntime();result.profile=canonical.LeadIntelProfile.buildCompanyIntelligenceProfile(result);const restored=canonical.LeadIntelProfile.normalizeSavedState(JSON.parse(JSON.stringify(result)));
 assert.equal(suppliedId,wantId);assert.deepEqual(Array.from(restored.profile.canonical.fields.differentiation.sourceIds),[wantId]);assert.equal(restored.profile.canonical.fields.differentiation.provenance,'document');assert.equal(restored.profile.canonical.fields.differentiation.status,'first_party_evidence');assert.ok(restored.profile.evidenceSources.some(source=>source.id===wantId));
 const field=r.context.document.createElement('textarea');field.dataset.question='differentiation';field.value='Certification ABC';r.context.document.body.append(field);const detail=r.context.document.createElement('div');detail.dataset.researchMeta='differentiation';r.context.document.body.append(detail);r.hooks.renderResearchReview();assert.match(detail.textContent,/Certificate.pdf/);r.close();
});

test('accepted arbitrary web source IDs retain their exact extracts through refresh and canonical reload',async()=>{
 const r=runtime({prior:true});const state=r.state();state.scrapedSources[0].id='official-proof';state.scrapedSources[0].extracted=true;state.answers.differentiation=state.answers.proof_points;r.saved.set(STATE,JSON.stringify(state));const meta=r.meta();meta.fields.proof_points.sourceIds=['official-proof'];meta.fields.differentiation={...meta.fields.proof_points};r.saved.set(META,JSON.stringify(meta));await r.hooks.runCompanyResearch({rerun:true});const result=r.state(),latestMeta=r.meta();const retainedId=latestMeta.fields.proof_points.sourceIds[0];const source=result.scrapedSources.find(source=>source.id===retainedId);assert.ok(source,'accepted citation must resolve after replacement source IDs are assigned');assert.equal(source.url,'https://sample.example/old-proof');assert.equal(source.text,'Original named project proof');result.researchMeta=latestMeta;const canonical=canonicalRuntime();result.profile=canonical.LeadIntelProfile.buildCompanyIntelligenceProfile(result);const restored=canonical.LeadIntelProfile.normalizeSavedState(JSON.parse(JSON.stringify(result)));assert.equal(restored.profile.canonical.fields.differentiation.provenance,'website');assert.equal(restored.profile.canonical.fields.differentiation.status,'first_party_evidence');assert.ok(restored.profile.evidenceSources.some(source=>source.id===retainedId&&source.url==='https://sample.example/old-proof'));r.close();
});

test('Ready uploaded material enters AI profile preparation with source IDs and source text',async()=>{
 const r=runtime();r.context.window.LeadIntelCompanyMaterials={profileDocuments:async()=>[{id:'material:one',name:'brochure.pdf',materialId:'one',materialRevision:2,managedMaterial:true,status:'ready',text:'page:1\nConfirmed precision assembly and documented installation.'}]};
 await r.hooks.runCompanyResearch();
 const request=r.calls.find(c=>c.url.includes('/api/ai/generate'));assert.ok(request);const body=JSON.parse(request.options.body);
 assert.match(body.prompt,/Confirmed precision assembly/);assert.match(body.prompt,/material:one/);
 assert.equal(r.state().documents[0].materialRevision,2);r.close();
});
test('material changed during AI preparation cannot publish an outdated draft',async()=>{
 const r=runtime();let reads=0;r.context.window.LeadIntelCompanyMaterials={profileDocuments:async()=>++reads===1?[{id:'material:one',name:'brochure.pdf',materialId:'one',materialRevision:2,managedMaterial:true,status:'ready',text:'Confirmed precision assembly.'}]:[]};
 await r.hooks.runCompanyResearch();assert.notEqual(r.meta().mode,'ai');assert.match(r.meta().error||r.meta().lastFailure,/material.*changed/i);r.close();
});


test('all fifteen uploaded materials preserve five older document sources during profile preparation',async()=>{
 const r=runtime();const state=r.state();state.documents=Array.from({length:5},(_,i)=>({id:'D'+(i+1),name:'legacy'+i+'.pdf',text:'Preserved historical document '+i,status:'ready'}));r.saved.set(STATE,JSON.stringify(state));
 const materials=Array.from({length:15},(_,i)=>({id:'material:'+i,name:'new'+i+'.png',materialId:String(i),materialRevision:1,status:'ready',text:'Source image '+i}));r.context.window.LeadIntelCompanyMaterials={profileDocuments:async()=>materials};
 await r.hooks.runCompanyResearch();assert.equal(r.state().documents.length,20);assert.equal(r.state().documents[0].id,'D1');assert.equal(r.state().documents[19].id,'material:14');r.close();
});

function marketWithSavedWork(){return {strategyApproved:true,strategyApprovedAt:'2026-10-01',researchStatus:'partial',lastResearchAt:'2026-10-01',researchResults:[{url:'https://market.example/expansion',title:'Factory expansion',text:'Retained public evidence'}],researchReports:[{id:'report-1',sources:[{url:'https://market.example/expansion'}]}],signals:[{id:'custom-investment',name:'Investment',active:false}],icps:[{id:'custom-icp',type:'lookalike',active:true}],deletedSignalIds:['unused-signal'],researchExecution:{runId:'retained-market-run',status:'partial'},researchProfileLink:{sourceCount:1},opportunities:[{id:'opportunity-1',active:false,evidence:[{url:'https://market.example/expansion'}]}]};}
for(const action of ['runCompanyResearch','runAiSynthesis'])test(`${action} retains market evidence, reports and selections while changed drafts require review`,async()=>{
 const r=runtime({prior:true}),before=r.state();before.market=marketWithSavedWork();before.referenceCustomerPortfolio={lists:[{id:'reference-1',active:true}]};r.saved.set(STATE,JSON.stringify(before));
 await r.hooks[action]({rerun:true});const result=r.state();
 assert.deepEqual(result.profile,before.profile);assert.equal(result.approved,false);assert.equal(result.market.strategyApproved,false);assert.equal(result.market.researchContextStale,true);
 for(const key of ['researchResults','researchReports','researchStatus','lastResearchAt','signals','icps','deletedSignalIds','researchExecution','researchProfileLink','opportunities'])assert.deepEqual(result.market[key],before.market[key],key);
 assert.deepEqual(result.referenceCustomerPortfolio,before.referenceCustomerPortfolio);assert.deepEqual(result.researchMeta,r.meta());assert.equal(result.researchMeta.mode,'ai');assert.ok(result.researchMeta.execution.receipts.length);
 if(action==='runAiSynthesis')assert.ok(r.calls.every(call=>call.url.includes('/api/ai/generate')),'synthesis uses saved evidence without Firecrawl');r.close();
});
test('AI preparation with unchanged confirmed answers preserves the signed Strategy and its research through reopen',async()=>{
 const r=runtime({prior:true}),before=r.state(),integrity=require('../strategy-integrity.js');
 before.market=marketWithSavedWork();
 for(const id of engine.QUESTION_IDS){
  if(!before.answers[id])before.answers[id]='User confirmed '+id;
  before.answerStatus[id]='user';
 }
 before.profile.priorityOffers=before.answers.priority_offers;
 before.market.signals[0].active=true;
 before.market.researchContextFingerprint=integrity.researchFingerprint(before);
 before.market.strategyApproval=integrity.approval(before,'2026-11-01');
 assert.equal(integrity.status(before).current,true);
 r.saved.set(STATE,JSON.stringify(before));
 await r.hooks.runAiSynthesis();const result=r.state();
 assert.equal(result.approved,true);assert.deepEqual(result.market,before.market);assert.deepEqual(result.answers,before.answers);assert.deepEqual(result.profile,before.profile);
 assert.equal(result.answerStatus.proof_points,'accepted','reviewed evidence uses the seller research spelling after synthesis');
 assert.equal(integrity.researchContext(result).stale,false);assert.equal(integrity.status(result).current,true);
 assert.equal(integrity.status(result).signature,before.market.strategyApproval.signature);
 r.close();
});
test('completed legacy profile without research receipts offers optional refresh, never an initial start',()=>{
 const r=runtime({prior:true});r.saved.delete(META);r.hooks.renderResearchReview();const summary=r.context.document.getElementById('research-summary');assert.match(summary.textContent,/Saved company profile available/);assert.match(summary.textContent,/receipts.*unavailable/);assert.doesNotMatch(summary.textContent,/Start company research|Research has not run/);assert.equal(r.calls.length,0);r.close();
});
test('workspace research receipts survive normalization and render without the browser cache',async()=>{
 const r=runtime();await r.hooks.runCompanyResearch();const before=r.state(),Profile=require('../profile-engine.js');const restored=Profile.normalizeSavedState(JSON.parse(JSON.stringify(before)));assert.deepEqual(restored.researchMeta,before.researchMeta);r.saved.set(STATE,JSON.stringify(restored));r.saved.delete(META);r.hooks.renderResearchReview();assert.match(r.context.document.getElementById('research-summary').textContent,/AI profile drafts ready|Research saved/);assert.match(r.context.document.getElementById('research-summary').textContent,/Research execution/);r.close();
});
test('research history from another seller and explicitly cleared history cannot return via normalization',()=>{
 const Profile=require('../profile-engine.js');const old={website:'https://old.example/',generatedAt:'2026-10-01',fields:{}};assert.deepEqual(Profile.normalizeSavedState({website:'https://new.example/',researchMeta:old}).researchMeta,{});
 const r=runtime({prior:true}),state=r.state();state.researchMeta={};r.saved.set(STATE,JSON.stringify(state));r.hooks.renderResearchReview();assert.match(r.context.document.getElementById('research-summary').textContent,/Saved company profile available/);assert.doesNotMatch(r.context.document.getElementById('research-summary').textContent,/AI profile drafts ready/);r.close();
});

for(const action of ['runCompanyResearch','runAiSynthesis'])test(`${action} respects saved answer acceptance even when older research metadata still calls it a draft`,async()=>{
 const r=runtime({prior:true}),state=r.state(),meta=r.meta();state.answers.ideal_customer='Previously approved customer segment';state.answerStatus.ideal_customer='user';meta.fields.ideal_customer={origin:'hypothesis_draft',reviewed:false,draftValue:state.answers.ideal_customer,sourceIds:['S1']};r.saved.set(STATE,JSON.stringify(state));r.saved.set(META,JSON.stringify(meta));
 await r.hooks[action]({rerun:true});const result=r.state();assert.equal(result.answers.ideal_customer,state.answers.ideal_customer);assert.equal(result.researchMeta.fields.ideal_customer.reviewed,true);const sourceId=result.researchMeta.fields.ideal_customer.sourceIds[0];assert.equal(result.scrapedSources.find((row,index)=>(row.id||`S${index+1}`)===sourceId).text,'Original named project proof');r.close();
});

test('reopening the app with an unchanged long uploaded material writes nothing and marks nothing unsaved',async()=>{
 const r=runtime();const budget=require('../state-budget.js');r.context.window.LeadIntelStateBudget=budget;
 let writes=0;const set=r.context.localStorage.setItem;r.context.localStorage.setItem=(key,value)=>{if(key===STATE){writes++;value=budget.compactMainStorageValue(value);}return set(key,value);};
 const dirty=[];r.context.window.dispatchEvent=event=>{if(event.type==='leadintel:workspace-dirty')dirty.push(event);};
 const text='page:1\n'+'Steel workforce rental and installation. '.repeat(330);assert.ok(text.length>12000);
 r.context.window.LeadIntelCompanyMaterials={profileDocuments:async()=>[{id:'material:one',name:'brochure.pdf',materialId:'one',materialRevision:2,managedMaterial:true,status:'ready',text,coverage:null,partial:false}]};
 await r.hooks.hydrateMaterialEvidence();assert.equal(writes,1,'first sight of the material is stored once');assert.equal(r.state().documents[0].text.length,12000);
 dirty.length=0;
 for(let load=0;load<3;load++)await r.hooks.hydrateMaterialEvidence();
 assert.equal(writes,1,'an unchanged material must not rewrite the stored workspace on every load');assert.equal(dirty.length,0);r.close();
});
