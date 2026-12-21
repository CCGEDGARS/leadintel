// Read-only gate. Never selects a search engine or dispatches work.
// Evidence is joined at the native HTTP boundary, durable Companies list
// and per-workspace provider audit. Simulations stay separate from live runs.
import {createHash} from 'node:crypto';
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const positive=n=>integer(n)&&n>0;
const sha=v=>/^[a-f0-9]{40}$/.test(v);
const hash=v=>/^[a-f0-9]{64}$/.test(v);
const query=value=>String(value||'').normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ');
const companyCalls=report=>report.transport.filter(t=>t.phase==='companies'&&t.operation!=='credit_balance');
function validate(report,scout,attestation){
 const errors=new Set(),searches=[],used=new Set();
 const bad=reason=>errors.add(reason);
 const {state:s,effective:e,providerAudit:a}=report;
 const audit=s.scoutAudit,live=e.execution==='live';
 if(!sha(report.revision)||!sha(report.tree)||report.dirty||report.error||report.issues.length||!hash(report.caseDigest))bad('source_or_run_invalid');
 if(!e.native||!e.workspaceId||e.paidContacts!==false||e.outreach!==false||!e.reviewer?.model||!e.services.includes('firecrawl'))bad('setup_incomplete');
 if(!['complete','incomplete'].includes(report.list.status)||report.spentOps>report.settings.budget||!integer(report.spentOps))bad('unfinished_or_over_budget');
 if(report.counts.additional_contact_attempts!==0||report.counts.outreach_automation_queue!==0||report.counts.gmail_messages!==0)bad('prohibited_action');
 if(scout){
  if(e.mode!=='scout_first'||e.scope!==e.workspaceId||!['auto','openai','perplexity'].includes(e.index)||
   !s.scoutFirstQueries?.length||!audit||audit.missingIndex||audit.index!==e.index)bad('alternate_not_configured');
  if(audit?.stop||audit?.summary?.unknown!==0||audit.receipts.some(r=>r.billing!=='recorded')||s.scoutReasoningPending?.length)bad('unresolved_reservation');
 }else if(!['off','absent'].includes(e.mode)||audit||s.scoutFirstQueries||s.receipts.some(r=>r.scout||r.provider==='scout'))bad('ordinary_path_changed');
 if(live){
  // Supplied by an external verifier after re-reading the one-use ledger.
  // A report's own booleans or a mock request ID are never live proof.
  if(e.keys!=='dedicated-staging'||e.lanes!==1||!attestation||!hash(attestation.digest)||
     attestation.revision!==report.revision||attestation.workspaceId!==e.workspaceId||
     attestation.arm!==(scout?'scout':'ordinary')||attestation.caseDigest!==report.caseDigest||
     attestation.verified!==true||attestation.unknown!==0||attestation.settled!==true||
     attestation.transportDigest!==digest(companyCalls(report)))bad('live_ledger_unverified');
 }else if(e.execution!=='offline'||e.keys!=='fixture')bad('execution_mode_unknown');
 let micros=0,credits=0,tools=0,requests=0;
 const modelReceipts=s.receipts.flatMap(r=>r.model?[
  ...(r.bulkInput?[{model:'gpt-6-luna',input:r.bulkInput,output:r.bulkOutput}]:[]),
  {model:r.model,input:r.input,output:r.output}
 ]:[]);
 const events=s.receipts.filter(r=>r.operation==='search').flatMap(r=>(r.providers||[]).filter(p=>p.operation==='search'&&p.status!=='skipped').map(p=>({...p,query:r.target,id:r.id,stage:r.scout?.stage})));
 const calls=companyCalls(report);
 for(const t of calls){
  if(t.provider==='direct')continue;
  if(live?(t.fixtureKey!==false||t.requestId?.startsWith('offline-')):t.fixtureKey!==true)bad('credential_provenance');
  const web=t.operation==='search',fire=t.provider==='firecrawl',perp=t.provider==='perplexity',open=t.provider==='openai';
  if(![200,400,401,403,404].includes(t.status))bad('failed_or_ambiguous_dispatch');
  if(!fire&&!perp&&!open){bad('unexpected_provider');continue;}
  let requestId=t.requestId,event=null;
  if(fire||perp){
   const kind=web?'search':'scrape';
   const source=a.filter(x=>x.action===(fire?'service.firecrawl_request':'service.perplexity_search')&&
    x.metadata.purpose==='company_list'&&x.metadata.fingerprint===t.fingerprint&&x.metadata.sent&&
    (perp||x.metadata.kind===kind)&&!used.has(x.id));
   event=source[0];
   const m=event?.metadata;
   if(!hash(t.fingerprint)||!m||!m.id||m.id!==event.id||m.httpStatus!==t.status||
     (t.status===200)!==(m.outcome==='succeeded')||!['succeeded','failed','rejected_key'].includes(m.outcome)||
     fire&&(!integer(m.reportedCredits)||m.reportedCredits!==t.credits)||
     perp&&(!web||!integer(m.listPriceUsdMicros)))bad('unverified_index_receipt');
   if(event){used.add(event.id);requestId=event.id;}
   if(fire&&integer(t.credits))credits+=t.credits;
   if(perp&&integer(m?.listPriceUsdMicros))micros+=m.listPriceUsdMicros;
  }
  if(open){
   const u=t.usage;
   if(!positive(u?.input_tokens)||!integer(u.output_tokens)||!t.model||!requestId||used.has(requestId))bad('missing_or_duplicate_usage');
   used.add(requestId);requests++;
   if(web){
    const hits=a.filter(x=>x.action==='ai.specialist_completed'&&x.provider==='openai'&&
     x.metadata.task==='scout_company_discovery'&&x.metadata.responseId===requestId);
    event=hits[0];const m=event?.metadata;
    if(hits.length!==1||!m||!event.id||used.has(event.id)||m.model!==t.model||m.input_tokens!==u?.input_tokens||
     m.output_tokens!==u?.output_tokens||!integer(m.cacheWrite)||m.cacheWrite>m.input_tokens||
     t.maxToolCalls!==1||t.tools!==1||m.tools?.length!==1||!t.toolIds?.[0]||
     m.tools[0].id!==t.toolIds[0]||m.tools[0].status!=='completed'||m.status!=='completed')bad('unverified_web_receipt');
    if(event)used.add(event.id);
    tools+=t.tools||0;
   }else{
    const index=modelReceipts.findIndex(x=>x.model===t.model&&x.input===u?.input_tokens&&x.output===u?.output_tokens);
    if(index<0)bad('unverified_model_receipt');else modelReceipts.splice(index,1);
   }
   const prices={'gpt-6.1-sol':[2,10],'gpt-6-luna':[.1,.5],'gpt-6.3-astra':[8,40]}[t.model];
   if(prices&&positive(u?.input_tokens)&&integer(u.output_tokens)&&u.input_tokens<=272000){
    const cache=u.input_tokens_details?.cache_write_tokens??u.input_tokens;
    if(!integer(cache)||cache>u.input_tokens)bad('invalid_cache_usage');
    micros+=Math.ceil((u.input_tokens+.25*cache)*prices[0]+u.output_tokens*prices[1]+(t.tools||0)*10000);
   }else bad('unpriced_model');
  }
  if(!web)continue;
  const op=events.shift(),key=query(t.query);
  if(!op||!key||op.provider!==t.provider||query(op.query)!==key)bad('search_event_mismatch');
  const receipt=scout?audit?.receipts.find(r=>r.operation===op?.id&&r.provider===t.provider&&r.requestId===requestId):null;
  if(scout&&(!receipt||receipt.billing!=='recorded'||receipt.query!==key||
     open&&(receipt.model!==t.model||receipt.tools!==t.tools||receipt.inputTokens!==t.usage?.input_tokens||
       receipt.outputTokens!==t.usage?.output_tokens||receipt.toolIds?.[0]!==t.toolIds?.[0])||
     fire&&(receipt.stage!=='firecrawl_recovery'||receipt.credits!==t.credits)))bad('scout_receipt_mismatch');
  const success=!!event&&op?.status==='succeeded'&&t.status===200&&(!receipt||receipt.status==='succeeded'||receipt.status==='empty');
  searches.push({provider:t.provider,operation:op?.id,queryDigest:digest(key),receiptId:event?.id,requestId,
   model:t.model,toolIds:t.toolIds,stage:receipt?.stage||'ordinary',results:op?.results,success});
 }
 if(events.length||modelReceipts.length||a.some(x=>(x.metadata?.purpose==='company_list'&&x.metadata.sent||
   x.metadata?.task==='scout_company_discovery')&&!used.has(x.id)))bad('unmatched_audit');
 const first=searches.find(r=>r.success);
 if(!first)bad('missing_successful_search');
 if(scout&&(first?.stage!=='scout_discovery'||!['openai','perplexity'].includes(first?.provider)))bad('alternate_did_not_answer');
 if(!scout&&first?.provider!=='firecrawl')bad('ordinary_index_unexpected');
 return {execution:e.execution,first,searches,issues:[...errors],credits,requests,tools,estimatedUpperMicros:micros};
}
export function compareNative(ordinary,scout,verified={}){
 try{
  const a=validate(ordinary,false,verified.ordinary),b=validate(scout,true,verified.scout),issues=[...a.issues,...b.issues];
  if(a.execution!==b.execution)issues.push('different_execution_modes');
  if(a.first?.provider===b.first?.provider)issues.push('same_first_index');
  const contract=report=>digest([report.caseDigest,report.brief,report.exclusions,report.offer,report.settings,
   report.effective.workspaceId,report.effective.lanes,report.effective.primary,report.effective.reviewer]);
  if(contract(ordinary)!==contract(scout))issues.push('different_brief_or_settings');
  if(a.execution==='live'&&(!verified.ordinary?.runId||verified.ordinary.runId!==verified.scout?.runId||
    !hash(verified.ordinary?.budgetDigest)||verified.ordinary.budgetDigest!==verified.scout?.budgetDigest))issues.push('different_or_missing_one_shot');
  return {version:1,caseDigest:scout.caseDigest,ordinary:a,scout:b,issues:[...new Set(issues)],
   comparable:!issues.length&&a.execution==='live',offlineComparable:!issues.length&&a.execution==='offline'};
 }catch{return {version:1,comparable:false,offlineComparable:false,issues:['malformed_or_missing_audit']};}
}
