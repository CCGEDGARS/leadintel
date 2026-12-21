// Per-list diagnostics in the existing checkpoint. No network, cross-workspace
// reads, personal data or automatic policy changes. Read counts are attempts,
// not invented credits. External adjudication owns false positives and misses.
const fields=['queued','duplicateSources','duplicateCompanies','linkedReads','reads','wastedReads','exclusions','weakEvidence','wrongEvidence','kept'];
const blank=()=>Object.fromEntries(fields.map(k=>[k,0]));

export function scoutObservation(state,item,field){
 if(!item?.scoutReceiptId||!fields.includes(field))return;
 const receipt=state.scoutAudit?.receipts?.find(x=>x.id===item.scoutReceiptId);
 if(!receipt)return;
 const counts=receipt.outcomes??=blank();
 counts[field]++;
}
export function scoutGap(state,task,status,check){
 if(!task?.scoutReceiptId)return;
 const wrong=/identity|market|domain|country|wrong|mismatch|invalid|conflict|not_supported|contradict/.test(check);
 const excluded=/excluded|exclusion/.test(check);
 scoutObservation(state,task,excluded?'exclusions':wrong||status==='rejected'?'wrongEvidence':'weakEvidence');
 if(!task.page&&!task.candidate)scoutObservation(state,task,'wastedReads');
}
export function summarizeScout(state,target){
 const audit=state.scoutAudit;if(!audit)return;
 const attempts=audit.receipts.filter(r=>r.stage!=='recovery_read');
 const unknown=audit.receipts.filter(r=>r.billing!=='recorded').length+(state.scoutReasoningPending?.length||0);
 const total=blank();
 let unusedCredits=0,unusedMicros=0,empty=0;
 for(const receipt of attempts){
  const stats=receipt.outcomes??=blank();
  for(const key of fields)total[key]+=stats[key]||0;
  if(!receipt.usable)empty++;
  // "No retained match" is an opportunity for analysis, not a billing refund.
  if(!stats.kept&&receipt.billing==='recorded'){
   unusedCredits+=receipt.credits||0;unusedMicros+=receipt.micros||0;
  }
 }
 audit.summary={...total,unfilled:Math.max(0,target-state.results.length),unknown,
  searchAttempts:attempts.length,noUsableSources:empty,
  duplicateQueries:audit.skips.filter(x=>x.reason==='duplicate_query').length,
  excludedSearchRows:attempts.reduce((n,r)=>n+(r.excludedRows||0),0),
  duplicateSearchRows:attempts.reduce((n,r)=>n+(r.duplicateRows||0),0),
  searchCreditsWithoutMatch:unusedCredits,searchMicrosWithoutMatch:unusedMicros};
}

// Public progress is a bounded projection of actual search attempts. It
// contains no credential, raw provider payload, prompt or provider request ID.
export function scoutRouteProgress(state){
 const source=state.scoutAudit?.receipts;
 if(!Array.isArray(source))return {};
 const rows=source.filter(r=>r.stage==='scout_discovery'&&['openai','perplexity'].includes(r.provider)||
  r.stage==='firecrawl_recovery'&&r.provider==='firecrawl').slice(0,9);
 const missing={
  ...(state.scoutAudit.missingIndex?{scoutUnavailable:true}:{}),
  ...(state.failureCode==='search_exhausted'?{scoutExhausted:true}:{})
 };
 if(!rows.length)return missing;
 const count=n=>Number.isSafeInteger(n)&&n>=0?n:0;
 return {...missing,scoutRoute:rows.map(r=>({
  provider:r.provider,remaining:count(r.remaining),kept:count(r.outcomes?.kept),
  status:r.billing==='unknown'||r.billing==='reserved'&&state.failureCode==='scout_spend_unknown'?'unknown':r.billing!=='recorded'?'pending':
   ['succeeded','empty','failed'].includes(r.status)?r.status:'unknown',
  ...(r.billing==='recorded'&&Number.isSafeInteger(r.elapsedMs)&&r.elapsedMs>=0?
   {elapsedMs:r.elapsedMs,usable:count(r.usable),...(r.provider!=='firecrawl'&&Number.isSafeInteger(r.micros)&&r.micros>=0?{searchMicros:r.micros}:{})}:{}),
  ...(r.provider==='firecrawl'&&r.billing==='recorded'&&Number.isSafeInteger(r.credits)&&r.credits>=0?{credits:r.credits}:{})
 }))};
}
