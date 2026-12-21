import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {runPrivatePilot} from './scout-v011/private-runner.mjs';
const require=createRequire(import.meta.url);
const scanner=require('../../customer/website-scanning.js');
const engine=require('../../customer/discovery-engine.js');

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const rows=(v,limit)=>Array.isArray(v)&&v.length<=limit?v:null;
const token=v=>typeof v==='string'&&/^[\w.-]{1,100}$/.test(v);
const asCount=(v,max=10)=>Number.isInteger(v)&&v>=0&&v<=max?v:null;
const asFit=v=>Number.isInteger(v)&&v>=0&&v<=100?v:null;
const states=new Set(['qualified','not_qualified','unknown']);
const reasons=new Set(['missing_company_evidence','wrong_company','wrong_subsidiary','wrong_current_role','wrong_contact_attribution','missed_public_route','unread_source']);
const expected=new Set(['hold','recover_evidence','retain_baseline','confirm_direct','confirm_shared']);
const scoped=(a,b)=>a?.workspaceId===b?.workspaceId&&a?.runId===b?.runId;
function safeScope(s){
 if(!token(s?.workspaceId)||!token(s?.runId))throw Error('One valid workspace and run scope is required.');
 return {workspaceId:s.workspaceId,runId:s.runId};
}
function exactScope(own,value){
 if(!scoped(own,value?.scope))throw Error('All rows, profiles, source captures and model replies must match the run scope.');
}
function day(s){
 const t=Date.parse(s+'T00:00:00Z');
 return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s;
}
function asBaseline(b){
 return {decision:states.has(b?.decision)?b.decision:'unknown',companyFit:asFit(b?.companyFit),
  candidates:asCount(b?.people),directWork:asCount(b?.directWork),sharedRoutes:asCount(b?.sharedRoutes)};
}
function capture(p){
 if(typeof p?.url!=='string'||p.url.length>1800||typeof p?.text!=='string'||p.text.length>100000)
  throw Error('A source capture must contain a bounded URL and source body.');
 return p;
}
function beforeRun(pack){
 const own=safeScope(pack?.scope);
 if(!day(pack.asOf))throw Error('Use an exact capture as-of date.');
 const profiles=rows(pack.profiles,10), companies=rows(pack.rows,24);
 if(!profiles?.length||!companies?.length)throw Error('A replay needs 1–10 profiles and 1–24 companies.');
 const profileMap=new Map(), seenIDs=new Set();
 for(const p of profiles){
  exactScope(own,p);
  if(!token(p.key)||profileMap.has(p.key)||typeof p.data?.priorityOffers!=='string'||!p.data?.idealCustomer)
   throw Error('A replay requires a unique existing fit profile for each profile key.');
  profileMap.set(p.key,p.data);
 }
 for(const r of companies){
  exactScope(own,r);
  if(!token(r.id)||seenIDs.has(r.id)||!profileMap.has(r.profileKey)||!rows(r.companyPages,30)||!rows(r.buyerPages,50)||
    !rows(r.fields,20)?.length||!rows(r.seedUrls,30)?.length||!rows(r.rolePlan,16))throw Error('Malformed scoped company replay.');
  seenIDs.add(r.id);
  for(const p of [...r.companyPages,...r.buyerPages]){exactScope(own,p);capture(p);}
  if(r.fitReply){
   exactScope(own,r.fitReply);
   if(!['simulation','captured_replay'].includes(r.fitReply.origin)||!r.fitReply.json||
      JSON.stringify(r.fitReply.json).length>60000)throw Error('An existing scoped scoring reply or a simulation is required.');
  }
 }
 return {own,profileMap,companies};
}
function receiptKey(own,v){return hash([own.workspaceId,own.runId,'scout-v0.11',v]);}
function createReport(own,asOf,cases){
 const core={status:'offline_replay',scoutVersion:'0.11',asOf,cases,providerCalls:0};
 return {...core,reportKey:receiptKey(own,core)};
}

// An operator-only runner. No network or storage adapters are available here.
// Test replies are inputs, not evidence that an AI provider ran or a new grade improved.
export async function runShadow(pack,{enabled=false}={}){
 if(enabled!==true)return {status:'off',providerCalls:0};
 const {own,profileMap,companies}=beforeRun(pack),cases=[];
 for(const r of companies){
  const flags=new Set(),baseline=asBaseline(r.baseline);
  const known=(r.companyPages||[]).filter(p=>p.sourceRead===true);
  const readMap=new Map(known.map(p=>[p.url,p]));
  const buyerPages=(r.buyerPages||[]).filter(p=>{
   if(p.entityScope==='group'||p.entityScope==='unknown'){
    flags.add('group_roster_held');return false;
   }
   return p.sourceRead===true;
  });
  const result=await runPrivatePilot({
   row:r.scan,profile:profileMap.get(r.profileKey),rolePlan:r.rolePlan,seedBuyerPages:buyerPages,maxBuyerSearches:0,
   scoutInput:{company:r.company,asOf:pack.asOf,fields:r.fields,seedUrls:r.seedUrls,maxReads:8,maxSearches:0,locale:r.locale}
  },{
   scanner,engine,companyRead:async url=>readMap.get(url)??null,
   generate:r.fitReply?async()=>JSON.stringify(r.fitReply.json):undefined,
   isQualified:fit=>r.companyGate==='qualified'&&fit.assessment?.relationship==='buyer'
  });
  const fit=result.fit?.assessment??null;
  if(!fit)flags.add('company_fit_unresolved');
  if(result.scout?.gaps?.length)flags.add('scout_evidence_gap');
  if(result.scout?.failures?.length)flags.add('read_failed');
  if(fit&&baseline.companyFit!==null&&fit.fit!==baseline.companyFit)flags.add('fit_diff_review');
  const people=result.buyers?.people, buyer=people?{candidates:people.length,directWork:people.filter(p=>p.workEmail).length,
   sharedRoutes:result.buyers.sharedRoutes.length,conflicts:result.buyers.conflicts.length,publicClues:result.buyers.leads.length}:null;
  if(buyer&&baseline.directWork!==null&&buyer.directWork!==baseline.directWork)flags.add('contact_diff_review');
  cases.push({caseKey:receiptKey(own,['case',r.id]), fixtureKey:hash([own.workspaceId,'scout-reviewed-case',r.id]), evidenceKey:receiptKey(own,[r.id,profileMap.get(r.profileKey),
    r.company,r.scan,r.fields,r.rolePlan,r.companyGate,r.fitReply,baseline,r.companyPages,r.buyerPages]),
   baseline,scoutFit:fit?.fit??null,scoreBasis:fit?r.fitReply.origin:null,fitReceiptCount:result.fit?.receipts.length??0,
   buyerStatus:result.buyerStatus,buyer,flags:[...flags]});
 }
 return createReport(own,pack.asOf,cases);
}

// Correction receipts have no free-text, names, email, URLs, source bodies or
// authority to change runtime rules. A reviewer turns these into curated cases.
export function reviewedRegressions(scope,report,corrections){
 const own=safeScope(scope);
 const entries=rows(corrections,100);
 const cases=rows(report?.cases,24);
 if(!entries||!cases||!day(report.asOf)||report.reportKey!==createReport(own,report.asOf,cases).reportKey)return [];
 const out=new Map();
 for(const c of entries){
  if(!c||!scoped(own,c.scope)||c.approved!==true||c.reportKey!==report.reportKey||
     !reasons.has(c.reason)||!expected.has(c.expected)||!cases.some(v=>v.caseKey===c.caseKey&&v.evidenceKey===c.evidenceKey))continue;
  const key=c.caseKey+':'+c.evidenceKey+':'+c.reason;
  const approvedCase=cases.find(v=>v.caseKey===c.caseKey);
  const item={fixtureKey:approvedCase.fixtureKey,caseKey:c.caseKey,evidenceKey:c.evidenceKey,reason:c.reason,expected:c.expected,scoutVersion:'0.11'};
  if(out.has(key)&&out.get(key)?.expected!==c.expected){out.set(key,null);continue;}
  if(!out.has(key))out.set(key,item);
 }
 return [...out.values()].filter(Boolean);
}


// Re-run the same reviewed fixture on a later capture in its original workspace.
// An absent case or an inconclusive output is never a successful regression.
export function evaluateReviewedRegressions(scope,report,fixtures){
 const own=safeScope(scope), cases=rows(report?.cases,24), entries=rows(fixtures,100);
 if(!cases||!entries||!day(report.asOf)||report.reportKey!==createReport(own,report.asOf,cases).reportKey)
  throw Error('A replay report from the current scope is required.');
 const checked=[];
 for(const test of entries){
  if(!test||!reasons.has(test.reason)||!expected.has(test.expected))continue;
  const outcome=cases.find(r=>r.fixtureKey===test.fixtureKey);
  let pass=null;
  if(outcome){
   const b=outcome.buyer,base=outcome.baseline;
   if(test.expected==='hold')pass=test.reason==='wrong_company'?outcome.scoutFit===null&&b===null:
    test.reason==='wrong_subsidiary'?Boolean(b&&b.directWork===0&&outcome.flags.includes('group_roster_held')):
    Boolean(b&&b.directWork===0&&(b.conflicts>0||b.candidates===0));
   if(test.expected==='recover_evidence')pass=outcome.fitReceiptCount>0&&outcome.scoutFit!==null;
   if(test.expected==='retain_baseline')pass=base.companyFit!==null&&base.directWork!==null&&
    outcome.scoutFit===base.companyFit&&b?.directWork>=base.directWork;
   if(test.expected==='confirm_direct')pass=(b?.directWork??0)>0;
   if(test.expected==='confirm_shared')pass=(b?.sharedRoutes??0)>0;
  }
  checked.push({fixtureKey:test.fixtureKey,reason:test.reason,outcome:outcome?(pass?'pass':'fail'):'unmatched'});
 }
 return {passed:checked.filter(x=>x.outcome==='pass').length,failed:checked.filter(x=>x.outcome==='fail').length,
  unmatched:checked.filter(x=>x.outcome==='unmatched').length,checked};
}
