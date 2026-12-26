// What one buyer search spends on AI, in millionths of a dollar, counted where the requests are sent, and the
// dollar stop its owner can set at the start (body.spendStopUsd, like a company list's). Coordinator's task of
// 26 Dec 2026: the owner approves a test by a dollar amount, so the server holds that amount.
//
// Every AI request of the job first reserves the most it usually costs. With a stop set, a request that could
// pass the amount is not sent: it waits for the requests in flight to report what they really cost, and when
// the amount still cannot hold it the job pauses exactly like the Firecrawl credit pause (code CREDIT_LIMIT).
// The count is kept in the job's input_json ($.aiSpendMicros), so it survives slices and a resume; a resume
// without a higher stop pauses again at the first AI request.
//
// Held, by the price lists read on 26 Dec 2026: tokens at the model's rate (company-list-spend.js), $0.01 for
// every web search OpenAI or Anthropic made inside a request, $0.005 for a Perplexity search. Not held here:
// Firecrawl credits (buyer-research-credits.js) and the paid Find email / Find phone clicks.
import {usageCostUsd,searchFeeMicros,searchCallFee,groundedSearchesMost} from './company-list-spend.js';

export const BUYER_AI_STOP_CODE='CREDIT_LIMIT';
export const BUYER_AI_STOP_MIN_USD=0.5;
export const BUYER_AI_STOP_MAX_USD=5;
// The most one request of a buyer search has used in the ten days before 26 Dec 2026 (audit_events, 356
// requests): 78,118 tokens in and 5,436 out for a web search, 14,825 in and 1,556 out for a reading or review.
const SEARCH_TOKENS=[100000,6000],TEXT_TOKENS=[30000,4000];
// A model the price table does not name (Perplexity's) is counted at this rate per million tokens, above its
// list price, so an unknown price is never counted as zero.
const UNPRICED=[3,15];
// One OpenAI request makes at most four searches here (ai-provider.js max_tool_calls), an Anthropic one fifteen.
const searchesMost=provider=>provider==='openai'?4:provider==='anthropic'?groundedSearchesMost:0;
const tokensUsd=(model,usage)=>usageCostUsd(model,usage)??((Number(usage?.input_tokens)||0)*UNPRICED[0]+(Number(usage?.output_tokens)||0)*UNPRICED[1])/1e6;
const micros=usd=>Math.ceil(usd*1e6-1e-6);

// The amount an owner may set, in dollars, or 0 for none. Anything else is refused by the caller.
export function buyerAiStopUsd(raw){
  const usd=Number(raw);
  return usd>=BUYER_AI_STOP_MIN_USD&&usd<=BUYER_AI_STOP_MAX_USD?Math.round(usd*100)/100:0;
}
export const isSearchTask=task=>/search|discovery/.test(String(task||''));
// The most a request is expected to cost before it is sent.
export function buyerAiWorstCase({provider,model,search=false}={}){
  const [input,output]=search?SEARCH_TOKENS:TEXT_TOKENS;
  return micros(tokensUsd(model,{input_tokens:input,output_tokens:output}))+(search?searchesMost(provider)*searchCallFee||searchFeeMicros():0);
}
// What an answered request cost.
export function buyerAiActual({model,search=false}={},result={}){
  return micros(tokensUsd(model,result?.usage||{}))+(search?searchFeeMicros(result?.search_calls):0);
}
export const buyerAiStopReason=(used,limit)=>`Research paused at the AI spending stop of $${(limit/1e6).toFixed(2)}: about $${(used/1e6).toFixed(2)} is spent and the next AI request could pass it. Saved checks and contacts are retained. Resume with a higher stop to continue.`;
// A provider that refused the request (an HTTP error answer) bills nothing; a request cut off on our side may
// still be billed, and is counted at half of what was reserved for it.
const refused=error=>/request failed \(\d{3}\)|returned \d{3}/i.test(String(error?.message||''));

// `used` is what earlier slices saved; `stopUsd` the owner's amount (0 = count only); `onStop` is told once.
export function createBuyerAiSpend(env,{jobId,workspaceId,used=0,stopUsd=0,onStop=null}={}){
  const limit=Math.round(buyerAiStopUsd(stopUsd)*1e6);
  let settled=Math.max(0,Math.floor(Number(used)||0)),held=0,pending=0,told=false;
  const waiting=[];
  const save=async delta=>{
    try{await env.DB.prepare("UPDATE buyer_research_jobs SET input_json=json_set(input_json,'$.aiSpendMicros',MAX(0,COALESCE(json_extract(input_json,'$.aiSpendMicros'),0)+?)) WHERE id=? AND workspace_id=?").bind(delta,jobId,workspaceId).run();return true;}
    catch{return false;}
  };
  // A count that could not be written waits here and goes in with the next one, or when the slice ends.
  const write=async(delta=0)=>{
    pending+=delta;if(!pending)return;
    const batch=pending;pending=0;
    if(!await save(batch))pending+=batch;
  };
  const wake=()=>{for(const next of waiting.splice(0))next();};
  const stop=()=>{
    const error=Object.assign(Error(buyerAiStopReason(settled+held,limit)),{code:BUYER_AI_STOP_CODE,aiSpendStop:true});
    if(!told){told=true;try{onStop?.(error);}catch{ /* The refusal itself is what stops the request. */ }}
    return error;
  };
  // Asked before a request is sent; resolves to the function that reports how the request ended.
  const reserve=async(worst,actual)=>{
    if(limit){
      while(settled+held+worst>limit){
        if(told||!held)throw stop();
        await new Promise(resolve=>waiting.push(resolve));
      }
    }
    held+=worst;
    // With a stop the reservation must be saved before the request goes out: a slice that dies, or a database
    // that refuses the write, can then never give the amount back to the next slice. Unsaved means not sent.
    // What is saved is never less than what was spent: a later correction that fails leaves the reservation.
    if(limit&&!await save(worst)){
      held-=worst;wake();
      throw Object.assign(Error('AI request not sent: its cost could not be saved under the spending stop.'),{code:'AI_SPEND_UNSAVED'});
    }
    let open=true;
    return async(result,error)=>{
      if(!open)return;open=false;
      const cost=error?(refused(error)?0:Math.ceil(worst/2)):Math.max(0,actual(result));
      held-=worst;settled+=cost;wake();
      await write(limit?cost-worst:cost);
    };
  };
  return {limit,
    get used(){return settled+held;},
    // A model request: `call` is {provider, model, search}.
    request(call){return reserve(buyerAiWorstCase(call),result=>buyerAiActual(call,result));},
    // A request with a fixed list price (a Perplexity search); a result of `false` says it was not answered.
    fixed(price){return reserve(price,result=>result===false?0:price);},
    // The end of a processing slice: one more attempt for whatever is still waiting.
    flush:()=>write()};
}
// One buyer search's environment: every AI request sent with it is counted by `meter`.
export const withBuyerAiSpend=(env,meter)=>({...env,BUYER_AI_SPEND:meter});
// Runs one model request under the job's count when the environment carries one.
export async function countedAiRequest(env,call,run){
  const meter=env?.BUYER_AI_SPEND;if(!meter)return run();
  const settle=await meter.request(call);
  let result;
  try{result=await run();}catch(error){await settle(null,error);throw error;}
  await settle(result);
  return result;
}
