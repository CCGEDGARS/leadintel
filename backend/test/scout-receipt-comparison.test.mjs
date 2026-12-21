import test from 'node:test';
import assert from 'node:assert/strict';
import {compareNative} from '../../scripts/scout-shadow/receipt-comparison.mjs';

const model='gpt-6.1-sol',workspaceId='isolated',q='local manufacturers',fingerprint='1'.repeat(64);
function make(scout){
 const provider=scout?'openai':'firecrawl';
 const ai={model,tools:1,maxToolCalls:1,toolIds:['tool-1'],requestId:'offline-1',usage:{input_tokens:100,output_tokens:20}};
 const tool={id:'tool-1',status:'completed'};
 const r={version:1,index:'auto',summary:{unknown:0},receipts:[{provider,query:q,operation:2,requestId:ai.requestId,
  toolIds:ai.toolIds,tools:1,model,billing:'recorded',status:'succeeded',stage:'scout_discovery',inputTokens:100,outputTokens:20}]};
 const audit=scout?{id:'a',provider,action:'ai.specialist_completed',metadata:{responseId:ai.requestId,task:'scout_company_discovery',model,input_tokens:100,output_tokens:20,cacheWrite:0,tools:[tool],status:'completed'}}:
  {id:'f',action:'service.firecrawl_request',metadata:{id:'f',sent:true,kind:'search',httpStatus:200,reportedCredits:2,fingerprint,purpose:'company_list',outcome:'succeeded'}};
 return {revision:'3'.repeat(40),tree:'4'.repeat(40),caseDigest:'5'.repeat(64),brief:'producer',offer:'machinery',exclusions:'distributor',
  list:{status:'complete'},settings:{budget:32},spentOps:4,issues:[],counts:{additional_contact_attempts:0,outreach_automation_queue:0,gmail_messages:0},
  effective:{native:true,mode:scout?'scout_first':'off',workspaceId,scope:workspaceId,index:'auto',reviewer:{provider:'openai',model},
   services:['firecrawl'],keys:'fixture',execution:'offline',paidContacts:false,outreach:false,lanes:1,primary:null},
  state:{...(scout?{scoutFirstQueries:[{query:q}],scoutAudit:r}:{}),receipts:[{operation:'search',target:q,id:2,
    providers:[{provider,operation:'search',status:'succeeded',results:1}]}]},
  transport:[{n:1,phase:'companies',operation:'search',provider,fixtureKey:true,query:q,status:200,...scout?ai:{fingerprint,credits:2}}],providerAudit:[audit]};
}
test('A joined pair records both first successful indexes but cannot turn a simulation into a live test',()=>{
 const pair=compareNative(make(false),make(true));
 assert.deepEqual(pair.issues,[]);
 assert.equal(pair.comparable,false);assert.equal(pair.offlineComparable,true);
 assert.equal(pair.ordinary.first.receiptId,'f');assert.equal(pair.scout.first.requestId,'offline-1');
 assert.equal(pair.ordinary.credits,2);assert.equal(pair.scout.requests,1);assert.equal(pair.scout.tools,1);
});
for(const [name,mutate] of [
 ['forced common search',(_,b)=>{b.effective.native=false;}],
 ['missing alternate',(_,b)=>{b.state.scoutAudit.missingIndex=true;}],
 ['unrecorded charge',(_,b)=>{b.state.scoutAudit.receipts[0].billing='unknown';}],
 ['detached tool ID',(_,b)=>{b.providerAudit[0].metadata.tools[0].id='other';}],
 ['second tool',(_,b)=>{b.transport[0].tools=2;}],
 ['missing usage',(_,b)=>{delete b.transport[0].usage;}],
 ['different budget',a=>{a.settings.budget++;}],
 ['different input',a=>{a.brief='changed';}],
 ['wrong workspace',(_,b)=>{b.effective.scope='elsewhere';}],
 ['unknown Firecrawl credits',a=>{a.providerAudit[0].metadata.reportedCredits=null;}],
 ['failed audit insert',a=>{a.providerAudit=[];}],
 ['different request digest',a=>{a.providerAudit[0].metadata.fingerprint='9'.repeat(64);}],
 ['silent duplicate',a=>{a.transport.push({...a.transport[0]});}],
 ['unconfirmed spend',(_,b)=>{b.state.scoutReasoningPending=[3];}],
 ['edited execution label',(a,b)=>{for(const r of [a,b])Object.assign(r.effective,{execution:'live',keys:'dedicated-staging'});}]
]){
 test(name+' cannot be called comparable',()=>{
  const a=make(false),b=make(true);mutate(a,b);
  const c=compareNative(a,b);assert.ok(c.issues.length);assert.equal(c.comparable,false);assert.equal(c.offlineComparable,false);
 });
}
test('Common first index, missing indexes and malformed evidence fail closed',()=>{
 const a=make(false),b=make(false);
 const pair=compareNative(a,b);
 assert.ok(pair.issues.includes('same_first_index'));assert.equal(pair.comparable,false);assert.equal(pair.offlineComparable,false);
 for(const partial of [{},null,undefined])assert.equal(compareNative(partial,b).comparable,false);
});

import {createHash} from 'node:crypto';
import {batchProposal,lastKnownGood,testProposal,verifyHistory} from '../../scripts/scout-shadow/learning.mjs';
const sealed=JSON.stringify({fixtures:['one','two','three'].map(id=>({
 id,market:'Norway',target:1,maxReads:1,rows:[{url:'https://a.example/nyheter/item',proof:false},{url:'https://b.example/company',proof:true}]
}))});
const seal=createHash('sha256').update(sealed).digest('hex');
function cases(){
 return Array.from({length:10},(_,i)=>{
  const ordinary=make(false),scout=make(true);
  for(const arm of [ordinary,scout]){
   arm.caseId=i+1;arm.caseDigest=createHash('sha256').update('case-'+i).digest('hex');arm.settings.markets=['Norway'];
  }
  scout.results=[{match:true,wrong:0,completed:true,attribution:true,expected:'unknown'}];
  scout.excluded=[];scout.falsePositives=[];
  const a=scout.state.scoutAudit;
  a.receipts[0].id='receipt-'+i;a.tactic=lastKnownGood;
  a.summary={unknown:0,reads:2,wastedReads:1,weakEvidence:0,wrongEvidence:0,exclusions:1,duplicateQueries:0,duplicateSearchRows:0,duplicateSources:0,searchCreditsWithoutMatch:0,searchMicrosWithoutMatch:0,unfilled:0,searchAttempts:1};
  return {ordinary,scout};
 });
}
test('A proposal requires ten distinct matched cases with chronological, complete receipts',()=>{
 for(const mutate of [rows=>rows.pop(),rows=>rows.reverse(),rows=>rows[3]=rows[2],rows=>rows[2].scout.state.scoutAudit.receipts[0].id='receipt-1',
  rows=>rows[1].scout.state.scoutAudit.summary.unknown++,rows=>rows[0].scout.revision='8'.repeat(40),rows=>rows[7].ordinary.providerAudit=[]]){
  const batch=cases();mutate(batch);assert.throws(()=>batchProposal(batch,seal));
 }
});
test('Only development observations select a permutation and an unseen set tests it without releasing it',()=>{
 const rows=cases(),original=structuredClone(rows);
 rows[9].scout.state.scoutAudit.summary.wastedReads=999;
 const bundle=batchProposal(rows,seal);
 assert.equal(bundle.history[0].detail.development.wastedReads,7);
 assert.equal(bundle.plan.kind,'source_order');assert.equal(bundle.plan.development,batchProposal(original,seal).plan.development);
 assert.ok(verifyHistory(bundle.history));assert.equal(bundle.plan.promoted,false);
 const trial=testProposal(bundle,sealed);
 assert.deepEqual(trial.delta,[1,1,1]);assert.equal(trial.recommendation,'separate_review_required');
 assert.equal(trial.history.at(-1).action,'sandbox_rollback');assert.equal(trial.active,lastKnownGood);
 assert.ok(verifyHistory(trial.history));assert.equal(trial.promoted,false);
 assert.throws(()=>testProposal(bundle,sealed+' '));
 const tampered=structuredClone(bundle);tampered.plan.budget=999999;
 assert.throws(()=>testProposal(tampered,sealed));
 assert.throws(()=>{trial.history[1].detail.promoted=true;});
 const altered=structuredClone(trial.history);altered[1].detail.promoted=true;
 assert.equal(verifyHistory(altered),false);
});
test('An unsafe attachment vetoes a proposal. A clean run without a source-order problem changes nothing.',()=>{
 const batch=cases();batch[8].scout.results[0].wrong=1;
 assert.equal(batchProposal(batch,seal).plan.candidate,null);
 const clean=cases();
 for(const x of clean)Object.assign(x.scout.state.scoutAudit.summary,{wastedReads:0,exclusions:0});
 assert.equal(batchProposal(clean,seal).plan.candidate,null);
});
