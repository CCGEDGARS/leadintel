import {readBuyerCheckpoint} from './buyer-checkpoint.js';

const unknown = Object.freeze({value:null,status:'unknown'});
const valid = n=>Number.isSafeInteger(n) && n>=0;
const measured = value=>valid(value)?{value,status:'measured'}:unknown;
const estimated = value=>valid(value)?{value,status:'estimated'}:unknown;
const unavailable = error=>/no such table|no such column/i.test(String(error?.message));
const array = v=>Array.isArray(v)?v:[];
function unit(cost,outputs){
  if(cost.value===null || !outputs.value)return unknown;
  return {value:cost.value/outputs.value,status:cost.status==='estimated'||outputs.status==='estimated'?'estimated':'measured'};
}
function provider(rows,provider,scope,count){
  if(/^(?:anthropic|openai|gemini|perplexity|brave|apollo|hunter|treg|firecrawl|scrapling|browser|direct|register|grounded|ai_review|scout)$/.test(provider))
    rows.push({provider,scope,uses:measured(count)});
}

// Search receipts and fallback reads overlap for recovery_read. The list
// fallback meter already observes that trace. Never sum both projections.
function listCredits(state,providers){
  // Non-Scout lists have only the rolling operation log. Never mistake a
  // retained tail for a lifetime total or layer it on top of Scout's meters.
  if(!state.scoutAudit && !state.scoutFallback){
    const ops=array(state.receipts);
    const events=ops.flatMap(r=>array(r?.providers)).filter(e=>e?.provider==='firecrawl'&&e.sent===true);
    if(events.length)provider(providers,'firecrawl','Retained requests',events.length);
    const reported=events.filter(e=>valid(e.reportedCredits));
    const sum=reported.length?measured(reported.reduce((a,e)=>a+e.reportedCredits,0)):unknown;
    const complete=state.operations===ops.length && events.length===reported.length &&
      ops.every(r=>array(r?.providers).length<10);
    return {total:complete?sum:unknown,reported:sum};
  }
  const fallback=state.scoutFallback,seen=new Map();
  let total=0,reported=0,missing=false,approximate=false,seenCost=false,hasReported=false;
  for(const receipt of array(state.scoutAudit?.receipts)){
    if(receipt?.provider!=='firecrawl' || receipt.sent===false)continue;
    if(receipt.stage==='recovery_read' && fallback?.attempted>0)continue;
    const id=receipt.requestId||receipt.id;
    if(!id){missing=true;continue;}
    const signature=JSON.stringify([receipt.billing,receipt.credits]);
    if(seen.has(id)){if(seen.get(id)!==signature)return {total:unknown,reported:unknown};continue;}
    seen.set(id,signature);
    if(!valid(receipt.credits)||!['recorded','estimated'].includes(receipt.billing)){missing=true;continue;}
    seenCost=true;
    total+=receipt.credits;
    if(receipt.billing==='estimated')approximate=true;
    else {reported+=receipt.credits;hasReported=true;}
  }
  if(seen.size)provider(providers,'firecrawl','Scout receipts',seen.size);
  if(fallback){
    const {attempted,reportedCredits,unreportedAttempts}=fallback;
    provider(providers,'firecrawl','Fallback reads',attempted);
    if(!valid(attempted)||!valid(unreportedAttempts)||!valid(reportedCredits)||unreportedAttempts>attempted)missing=true;
    else {
      if(attempted>unreportedAttempts){reported+=reportedCredits;total+=reportedCredits;hasReported=seenCost=true;}
      if(unreportedAttempts)missing=true;
    }
  }
  return {total:missing||!seenCost?unknown:approximate?estimated(total):measured(total),
    reported:hasReported?measured(reported):unknown};
}

function listUsage(state,providers){
  const calls=new Map();
  for(const [key,data] of Object.entries(state.modelUse||{})){
    const name=key.split(':')[0];
    calls.set(name,(calls.get(name)??0)+(valid(data?.calls)?data.calls:NaN));
  }
  for(const [name,n] of calls)provider(providers,name,'Model calls',n);
  const searches=new Map();
  for(const entry of array(state.scoutAudit?.receipts)){
    if(entry?.provider && entry.provider!=='firecrawl' && entry.sent!==false)
      searches.set(entry.provider,(searches.get(entry.provider)||0)+1);
  }
  for(const [name,n] of searches)provider(providers,name,'Scout search receipts',n);
  const traces=new Map();
  for(const receipt of array(state.receipts)){
    for(const event of array(receipt?.providers)){
      if(!event?.provider||event.provider==='firecrawl'||event.status==='skipped')continue;
      traces.set(event.provider,(traces.get(event.provider)||0)+1);
    }
  }
  for(const [name,n] of traces)provider(providers,name,'Retained activity events',n);
}

// A job may resume in several windows. The persisted meter owns the
// requests, including failures. Do not add accountability events again.
async function buyerCredits(db,workspaceId,id,providers){
  const absent={total:unknown,reported:unknown};
  try{
    const rows=(await db.prepare(`SELECT reported,unreported_estimate,requests,unreported_requests
      FROM buyer_research_credits c JOIN buyer_research_jobs j ON j.id=c.job_id
      WHERE j.workspace_id=? AND j.id=?`).bind(workspaceId,id).all()).results;
    let requests=0,unpriced=0,reported=0,estimate=0,missing=false;
    for(const r of rows){
      if(![r.reported,r.requests,r.unreported_requests].every(valid)||r.unreported_requests>r.requests)return absent;
      requests+=r.requests;unpriced+=r.unreported_requests;reported+=r.reported;
      if(r.unreported_requests){
        // Old windows acquired a zero estimate during migration.
        if(!valid(r.unreported_estimate)||!r.unreported_estimate)missing=true;
        else estimate+=r.unreported_estimate;
      }
    }
    if(!requests)return absent;
    provider(providers,'firecrawl','Metered requests',requests);
    return {reported:requests>unpriced?measured(reported):unknown,
      total:missing?unknown:unpriced?estimated(reported+estimate):measured(reported)};
  }catch(error){if(!unavailable(error))throw error;return absent;}
}

function newBuyerIds(input,result){
  const ids=people=>{
    if(!Array.isArray(people)||people.some(p=>typeof p?.id!=='string'||!p.id.trim()))return null;
    return new Set(people.map(p=>p.id.trim()));
  };
  const initial=ids(input?.candidate?.people),saved=ids(result?.people);
  if(!initial||!saved)return unknown;
  return estimated([...saved].filter(id=>!initial.has(id)).length);
}

const sources={companies:'company_lists',buyers:'buyer_research_jobs'};
async function detail(db,workspaceId,item,missing){
  const {kind,id,status,created_at:createdAt}=item;
  const list=kind==='companies',fields=list?'state_json':'input_json,result_json';
  const record=await db.prepare('SELECT '+fields+' FROM '+sources[kind]+' WHERE workspace_id=? AND id=?')
    .bind(workspaceId,id).first();
  const providers=[];
  let ai=unknown,outputs=unknown,credits={reported:unknown,total:unknown};
  if(record && list){
    const state=JSON.parse(record.state_json);
    // The single ledger includes search fees and possibly unsettled ceilings.
    ai=estimated(state.reasoningSpend?.used);
    if(Array.isArray(state.results))outputs=measured(state.results.length);
    listUsage(state,providers);
    credits=listCredits(state,providers);
  }else if(record){
    const input=JSON.parse(record.input_json);
    ai=estimated(input.aiSpendMicros);
    credits=await buyerCredits(db,workspaceId,id,providers);
    let result;
    try{result=readBuyerCheckpoint(record.result_json,null);}catch{missing.add('buyer checkpoint');}
    outputs=newBuyerIds(input,result);
    for(const row of array(result?.publicResearch?.accountability?.tools)){
      if(row?.provider && row.provider!=='firecrawl' && row.attempted>0)
        provider(providers,row.provider,'Saved accountability attempts',row.attempted);
    }
  }
  return {kind,id,status,createdAt,providers,outputs,aiUsdMicros:ai,firecrawlReported:credits.reported,
    firecrawlCredits:credits.total,aiUsdMicrosPerOutput:unit(ai,outputs),
    firecrawlCreditsPerOutput:unit(credits.total,outputs),allInUsdMicrosPerOutput:unknown};
}

// Page by creation time, family and ID. Never materialize a workspace's
// checkpoints together. Keep the date scope separate from settled receipts.
export async function searchCosts(db,workspaceId,period,before=''){
  if(typeof before!=='string'||before.length>300)throw Object.assign(Error('Invalid search cursor'),{status:400});
  const candidates=[],missing=new Set();
  for(const [kind,table] of Object.entries(sources)){
    try{
      const cursor="datetime(created_at)||'|"+kind+"|'||id";
      const {results}=await db.prepare(`SELECT id,status,created_at,${cursor} AS sort_key FROM ${table}
        WHERE workspace_id=? AND datetime(created_at)>=datetime(?) AND datetime(created_at)<datetime(?)
        AND (?='' OR ${cursor}<?) ORDER BY sort_key DESC LIMIT 11`)
        .bind(workspaceId,period.start,period.end,before,before).all();
      for(const row of results)candidates.push({...row,kind});
    }catch(error){if(!unavailable(error))throw error;missing.add(kind);}
  }
  candidates.sort((a,b)=>a.sort_key>b.sort_key?-1:a.sort_key<b.sort_key?1:0);
  const rows=[];
  for(const item of candidates.slice(0,10))rows.push(await detail(db,workspaceId,item,missing));
  return {rows,unavailable:[...missing],next:candidates.length>10?candidates[9].sort_key:null};
}
