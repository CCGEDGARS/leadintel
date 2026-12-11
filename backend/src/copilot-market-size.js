// Market size for Ask LeadIntel (owner ask, 11 Dec 2026): the assistant must know
// the same official count the Companies form shows ("Market size: ~N active
// companies…"), so it can answer market-size questions from workspace data
// instead of a web search.
//
// Basis, in order: the industries ticked on the open Companies form (sent with
// the screen context), else the market and industries of the workspace's latest
// company list. The count itself comes from market-size.js (Statistics Denmark,
// free). A slow or unreachable source answers 'unavailable' within a short budget
// so a chat turn never waits on it, and never yields an invented figure.
import {marketSizeEstimate,marketSizeDivisions} from './market-size.js';
import {registryMarket} from './company-registry.js';

const CACHE_TTL_MS=12*60*60*1000;
const TURN_BUDGET_MS=4000;
const cache=new Map();

const clean=(value,max=90)=>String(value??'').replace(/\s+/g,' ').trim().slice(0,max);
const parse=value=>{try{const parsed=JSON.parse(value);return parsed&&typeof parsed==='object'?parsed:{};}catch{return {};}};
const MEANING='Statistics-office count of active enterprises in the selected industry divisions, all company sizes. It is the market denominator, not a count of qualified buyers; Strategy profiles, exclusions and evidence narrow it.';

function pickMarket(markets){
 const list=(Array.isArray(markets)?markets:[]).map(value=>clean(value)).filter(Boolean);
 return list.find(value=>registryMarket(value))||list[0]||'';
}

async function latestList(env,workspaceId){
 try{
  return await env.DB.prepare(`SELECT id,status,created_at,input_json,json_extract(state_json,'$.registerEstimate') AS register_estimate,COALESCE(json_extract(state_json,'$.resultCount'),json_array_length(state_json,'$.results')) AS found FROM company_lists WHERE workspace_id=? ORDER BY created_at DESC LIMIT 1`).bind(workspaceId).first();
 }catch{return null;}
}

async function estimate(market,divisions,fetch){
 const key=market.toLowerCase()+'|'+divisions.join(',');
 const hit=cache.get(key);
 if(hit&&hit.until>Date.now())return hit.value;
 let value;
 try{value=await marketSizeEstimate({market,industries:divisions},{fetch,signal:AbortSignal.timeout(TURN_BUDGET_MS)});}
 catch{value={status:'unavailable'};}
 if(['found','unsupported','no_industries'].includes(value?.status))cache.set(key,{value,until:Date.now()+CACHE_TTL_MS});
 return value||{status:'unavailable'};
}

export function resetCopilotMarketSizeCache(){cache.clear();}

export async function copilotMarketSize(env,workspaceId,{selection,markets=[],fetch=globalThis.fetch}={}){
 const formIndustries=marketSizeDivisions(selection?.industries);
 let basis=null,list=null;
 if(selection?.market&&formIndustries.length)basis={from:'companies_form',market:clean(selection.market),industries:formIndustries};
 else{
  list=await latestList(env,workspaceId);
  const criteria=list?parse(list.input_json):{};
  const industries=marketSizeDivisions(criteria.target?.industries);
  const market=pickMarket(criteria.markets);
  if(list&&market&&industries.length)basis={from:'latest_company_list',market,industries,listStatus:clean(list.status,40),listCreatedAt:clean(list.created_at,40)};
 }
 if(!basis){
  const market=selection?.market?clean(selection.market):pickMarket(markets);
  return {status:'not_selected',market,meaning:MEANING,note:'No target industries are chosen yet. The count appears once industries are ticked on the Companies form or a company list with industries exists.'};
 }
 const result=await estimate(basis.market,basis.industries,fetch);
 const out={status:clean(result.status,40)||'unavailable',basis,meaning:MEANING};
 if(result.status==='found'){
  Object.assign(out,{total:result.total,year:result.year,industries:(result.industries||[]).map(row=>({code:row.code,count:row.count})),
   ...(result.partial?{partial:true,missing:result.missing,coverage:'Floor only: the listed divisions have no official count, so the true market is larger.'}:{}),
   source:result.source});
 }else if(result.status==='unsupported')out.note='No official statistics source is connected for '+basis.market+' yet (Denmark only). Do not present any figure as the official count.';
 else if(result.status==='unavailable')out.note='The official count could not be reached this turn. Say so; never estimate it from memory.';
 if(basis.from==='latest_company_list'&&list){
  const found=Number(list.found);
  if(Number.isFinite(found)&&found>=0)out.latestListCompanies=found;
  const register=parse(list.register_estimate);
  if(Number.isFinite(Number(register.total)))out.registerQueryMatch={total:Number(register.total),query:clean(register.query,200),meaning:'Active CVR companies matching one free-text register query for this list; narrower than the market size.'};
 }
 return out;
}
