import {FULL_SLICE_MS} from './buyer-research-runner.js';

// Find buyers jobs of every workspace share this minute. One lane works two jobs one after the other, so ten
// jobs waited about five minutes between turns (measured 23 Dec 2026: 1.5 minutes of work in a 30-minute run).
// Two lanes side by side double the turns in the same wall time. Each lane claims its own job under a lease and
// reserves its statements from the shared invocation budget, so a lane that finds no room simply does nothing.
const BUYER_RESEARCH_LANES=2;
// A search works in turns, and a turn used to end just after a minute trigger that had found the search busy and left.
// The search then stood still until the next trigger: 4 of 13.5 minutes for Zacho-Lind (25 Dec 2026, scheduler
// receipts). When an earlier turn is still at work as the trigger comes, a lane without a job now stays and takes the
// search over when that turn ends. Each trigger is its own invocation, so the new turn has its own statement allowance.
// A lane stops waiting before the next trigger, and when little of this invocation's allowance is left.
const BUYER_HANDOVER_WAIT_MS=54000,BUYER_HANDOVER_POLL_MS=4000,BUYER_HANDOVER_STATEMENTS=400;
async function buyerTurnExpected(env,condition,...values){
  try{return Boolean(await env.DB.prepare(`SELECT 1 expected FROM buyer_research_jobs WHERE ${condition} LIMIT 1`).bind(...values).first());}
  catch{return false;}
}
export async function runBuyerResearchLanes(jobs,env,now,{clock=Date.now,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
  const started=clock(),handover=buyerTurnExpected(env,"status='running' AND lease_until>? OR status='queued' AND next_at>? AND next_at<=?",now,now,now+BUYER_HANDOVER_WAIT_MS);
  const lane=async options=>{
    let done=await jobs.runBuyerResearchJobs(env,{now,...options});
    if(!await handover)return done;
    while(!done?.length&&clock()-started+BUYER_HANDOVER_POLL_MS<=BUYER_HANDOVER_WAIT_MS){
      if(env.bookInvocationBudget&&!env.bookInvocationBudget.hasRoom(BUYER_HANDOVER_STATEMENTS)||!await buyerTurnExpected(env,"status IN ('queued','running') AND next_at<=?",clock()+BUYER_HANDOVER_WAIT_MS))break;
      await sleep(BUYER_HANDOVER_POLL_MS);
      done=await jobs.runBuyerResearchJobs(env,{...options,now:clock(),recover:false});
    }
    return done;
  };
  // The question whether an earlier turn is at work must be answered before this trigger's own lanes take a job.
  await handover;
  const settled=await Promise.allSettled(Array.from({length:BUYER_RESEARCH_LANES},(_,index)=>lane({fullWindowMs:FULL_SLICE_MS,...(index?{recover:false}:{})})));
  const failed=settled.find(lane=>lane.status==='rejected');
  if(failed&&settled.every(lane=>lane.status==='rejected'))throw failed.reason;
  return settled.flatMap(lane=>lane.status==='fulfilled'?lane.value||[]:[{status:'failed'}]);
}
