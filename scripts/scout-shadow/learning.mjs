// Offline, read-only proposal gate. No Worker or scheduled job imports this
// module. It cannot change a production setting, an approval or a budget.
import {createHash} from 'node:crypto';
import {rankScoutSources,scoutPublisher} from '../../backend/src/scout-primary.js';
import {compareNative} from './receipt-comparison.mjs';
const hash=value=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
const check=(condition,message)=>{if(!condition)throw Error(message);};
const whole=n=>Number.isSafeInteger(n)&&n>=0;
const validHash=s=>/^[a-f0-9]{64}$/.test(s);
export const lastKnownGood='local-first-v1';
const proposed='product-path-v2';
const supported=new Set(['Norway','Sweden','Denmark','Germany','Netherlands','Finland']);
const previous='0'.repeat(64);
const audit=(events,action,detail)=>{
 const event={step:events.length+1,previous:events.at(-1)?.hash||previous,action,detail};
 return [...events,{...event,hash:hash(event)}];
};
export function verifyHistory(events){
 if(!events?.length)return false;
 return events.every(({hash:receipt,...event},i)=>event.step===i+1&&event.previous===(events[i-1]?.hash||previous)&&receipt===hash(event));
}
const stats=['reads','wastedReads','weakEvidence','wrongEvidence','exclusions','duplicateQueries','duplicateSearchRows',
 'duplicateSources','searchCreditsWithoutMatch','searchMicrosWithoutMatch','unfilled','searchAttempts','unknown'];
function observation(pair,index){
 const {ordinary,scout,attestation}=pair;
 const compared=compareNative(ordinary,scout,attestation);
 check(compared.offlineComparable||compared.comparable,'No joined independent receipts');
 check(scout.caseId===index+1&&scout.caseId===ordinary.caseId,'Cases must be ordered as frozen');
 check(scout.state.scoutAudit.tactic===lastKnownGood,'Unrecognized tactic');
 const summary=scout.state.scoutAudit.summary;
 check(stats.every(k=>whole(summary[k]))&&summary.unknown===0,'Incomplete spend or outcome record');
 check(scout.results?.length>0&&scout.results.every(r=>typeof r.match==='boolean'&&whole(r.wrong)&&typeof r.completed==='boolean'&&
  typeof r.attribution==='boolean')&&Array.isArray(scout.falsePositives)&&Array.isArray(scout.excluded),'Adjudication incomplete');
 const jobs=Object.values(scout.peopleByDomain||{});
 const counts=Object.fromEntries(stats.map(k=>[k,summary[k]]));
 const requests=scout.state.scoutAudit.receipts.map(r=>({receipt:r.id,stage:r.stage,provider:r.provider,request:r.requestId,
  operation:r.operation,query:r.query?hash(r.query):null,results:r.results,usable:r.usable,status:r.status,
  attempts:r.outcomes,credits:r.credits||0,micros:r.micros||0}));
 const outcomes={
  ...counts,confirmedMisses:scout.results.filter(r=>!r.match).length,
  excludedAccepted:scout.excluded.filter(x=>x.wronglyAccepted).length,
  falsePositives:scout.falsePositives.length,
  wrongContacts:scout.results.reduce((n,r)=>n+r.wrong,0),
  contactHolds:jobs.reduce((n,b)=>n+b.job.diagnostics.filter(d=>/^scout_(?:employer_conflict|work_contact_unconfirmed|role_or_employer_unconfirmed)$/.test(d.code)).length,0),
  incompleteBuyers:scout.results.filter(r=>r.match&&!r.completed).length,
  missingExpectedChannels:scout.results.filter(r=>r.expected!=='unknown'&&!r.correctContact).length
 };
 return {caseId:scout.caseId,digest:scout.caseDigest,revision:scout.revision,baseline:ordinary.revision,
  mode:compared.comparable?'live':'offline',markets:scout.settings.markets,workspace:scout.effective.workspaceId,
  split:index<7?'development':'holdout',requests,outcomes};
}
export function batchProposal(pairs,seal){
 check(Array.isArray(pairs)&&pairs.length===10&&validHash(seal),'Ten comparable cases and a sealed evaluation set are required');
 return propose(pairs.map(observation),seal);
}
function propose(rows,seal){
 for(const key of ['mode','revision','baseline','workspace'])check(new Set(rows.map(r=>r[key])).size===1,'Mixed evidence batch');
 check(new Set(rows.map(r=>r.digest)).size===10,'Repeated case');
 const ids=rows.flatMap(r=>r.requests.map(x=>x.receipt));
 check(ids.every(Boolean)&&new Set(ids).size===ids.length,'Reused search receipt');
 // The three locked assignments count toward observation coverage only.
 // Neither their query strings nor their outcomes choose the next tactic.
 const dev=rows.filter(r=>r.split==='development');
 const markets=[...new Set(dev.flatMap(r=>r.markets))].sort();
 check(markets.length&&markets.every(m=>supported.has(m)),'Unreviewed tactic scope');
 const totals=dev.reduce((acc,r)=>{
  for(const [key,n] of Object.entries(r.outcomes))acc[key]=(acc[key]||0)+n;
  return acc;
 },{});
 const unsafe=rows.some(r=>r.outcomes.wrongContacts||r.outcomes.excludedAccepted||r.outcomes.falsePositives||r.outcomes.incompleteBuyers);
 const worthwhile=totals.wastedReads+totals.weakEvidence+totals.exclusions>0;
 const plan=Object.freeze({
  version:1,kind:'source_order',mode:rows[0].mode,workspace:rows[0].workspace,markets,
  revision:rows[0].revision,batch:hash(rows),development:hash(dev),seal,lastKnownGood,
  candidate:!unsafe&&worthwhile?proposed:null,active:lastKnownGood,
  reason:unsafe?'Hold for an evidence or completion failure':worthwhile?'Prefer technical pages over news when competing for limited first-party reads':'No measured source-order problem',
  promoted:false
 });
 const history=audit(audit([],'batch',{digest:plan.batch,rows:rows.length,development:totals}),'proposal',plan);
 return {rows,plan,history};
}
function ordered(hits,task,tactic){
 const base=rankScoutSources(hits.filter(h=>scoutPublisher(h.url)),task);
 if(tactic===lastKnownGood)return base;
 check(tactic===proposed,'Unreviewed tactic');
 // Pure permutation. Keep the existing publisher diversity boundary, make
 // no network requests and never examine the answer field.
 const priority=hit=>/\/(?:nyheter|nyheder|news|blog|aktuelt|press)(?:\/|$)/i.test(new URL(hit.url).pathname)?1:0;
 const first=[],more=[],seen=new Set();
 for(const hit of base){
  const key=new URL(hit.url).hostname.replace(/^www\./,'');
  (seen.has(key)?more:first).push(hit);seen.add(key);
 }
 return [...first.sort((a,b)=>priority(a)-priority(b)),...more];
}
export function testProposal(batch,untouched){
 const {plan,history,rows}=batch;
 check(plan.candidate===proposed&&history.length===2&&verifyHistory(history)&&hash(history[1].detail)===hash(plan)&&
  plan.batch===hash(rows)&&hash(propose(rows,plan.seal).plan)===hash(plan),'Modified or missing proposal');
 check(hash(untouched)===plan.seal,'Different holdout set');
 const data=JSON.parse(untouched),ids=new Set();
 check(data.fixtures?.length>=3,'Insufficient holdouts');
 const results=data.fixtures.map(f=>{
  check(f.id&&!ids.has(f.id)&&plan.markets.includes(f.market)&&whole(f.target)&&f.target>0&&
   whole(f.maxReads)&&f.maxReads>=f.target&&Array.isArray(f.rows)&&
   f.rows.every(x=>typeof x.proof==='boolean')&&new Set(f.rows.map(x=>x.url)).size===f.rows.length,'Invalid holdout');
  ids.add(f.id);
  const hits=f.rows.map(({url})=>({url})),truth=new Set(f.rows.filter(x=>x.proof).map(x=>x.url));
  const score=tactic=>{
   const order=ordered(hits,{market:f.market,query:'production',topic:'equipment'},tactic);
   const read=order.slice(0,f.maxReads).map(x=>x.url);
   const verified=new Set(read.filter(u=>truth.has(u)).map(u=>new URL(u).hostname));
   return {read,verified:Math.min(f.target,verified.size)};
  };
  return {id:f.id,market:f.market,allowance:f.maxReads,old:score(lastKnownGood),next:score(proposed)};
 });
 const delta=results.map(r=>r.next.verified-r.old.verified);
 const recommendation=delta.every(n=>n>=0)&&delta.some(n=>n>0)?'separate_review_required':'retain_last_known_good';
 const tested=audit(history,'untouched_order_test',{seal:plan.seal,results,recommendation});
 const dryRun=audit(tested,'sandbox_trial',{workspace:plan.workspace,tactic:plan.candidate});
 const reverted=audit(dryRun,'sandbox_rollback',{workspace:plan.workspace,tactic:plan.lastKnownGood});
 return {results,delta,recommendation,promoted:false,active:lastKnownGood,history:reverted};
}
