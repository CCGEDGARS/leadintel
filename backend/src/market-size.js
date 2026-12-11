// Official market size for the selected market: how many active companies the
// country's statistics office counts in the chosen industry divisions. Shown at
// the top of the Companies step before any list is built (owner ask, 11 Dec
// 2026), whatever research depth was used — the count is free and deterministic.
//
// Markets are added one adapter at a time, like the business register in
// company-registry.js. Denmark reads Statistics Denmark's free StatBank API
// (table GF12, general enterprise statistics by detailed DB07 industry): no
// key, no registration, JSON over GET. The table counts real active firms for
// a statistical year, so the figure carries its year and is always approximate.
// An unreachable or unexpected answer degrades to 'unavailable' — never to an
// invented number.
import {registryMarket} from './company-registry.js';

const DK_STATBANK='https://api.statbank.dk/v1';
const REQUEST_TIMEOUT_MS=8000;
const MAX_DIVISIONS=40; // LeadIntelTargetCriteria.MAX_INDUSTRIES

export function marketSizeDivisions(input){
 const seen=new Set();
 for(const value of Array.isArray(input)?input:String(input??'').split(',')){
  const code=String(value??'').trim();
  if(/^\d{2}$/.test(code))seen.add(code);
 }
 return [...seen].sort().slice(0,MAX_DIVISIONS);
}

async function denmark(divisions,{fetch,signal,baseUrl=DK_STATBANK}){
 const outcome=status=>({status,registry:'DST-GF12',country:'DK'});
 // One request for every selected division: StatBank value selection accepts
 // prefix wildcards (verified live, 11 Dec 2026: 78* returns 78000 and its
 // 6-digit children, and the children sum exactly to the grouping total).
 const url=baseUrl+'/data/GF12/JSONSTAT?lang=en&BRANCHEDB0710TIL127='+encodeURIComponent(divisions.map(code=>code+'*').join(','))+'&Tid=*';
 let response;
 try{
  const timeout=AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const combined=signal?AbortSignal.any([signal,timeout]):timeout;
  // A fetch that ignores its abort signal still cannot hold the caller past the deadline.
  response=await Promise.race([fetch(url,{headers:{Accept:'application/json','User-Agent':'LeadIntel market size'},signal:combined}),
   new Promise((_,reject)=>{if(combined.aborted)reject(combined.reason);combined.addEventListener('abort',()=>reject(combined.reason),{once:true});})]);
 }catch(cause){if(signal?.aborted)throw signal.reason;return outcome('unavailable');}
 if(!response.ok)return outcome('unavailable');
 let payload;try{payload=await response.json();}catch{return outcome('unavailable');}
 const dataset=payload?.dataset,dimension=dataset?.dimension;
 const order=Array.isArray(dimension?.id)?dimension.id:[],sizes=Array.isArray(dataset?.size)?dataset.size:dimension?.size;
 const industry=dimension?.BRANCHEDB0710TIL127?.category,time=dimension?.Tid?.category,values=dataset?.value;
 if(!industry?.index||!time?.index||!Array.isArray(values)||!Array.isArray(sizes)||order.length!==sizes.length)return outcome('unavailable');
 // The value array is laid out in dimension order; find each dimension's stride.
 const strides=new Map();
 for(let axis=0,stride=values.length;axis<order.length;axis++){
  if(!Number.isInteger(sizes[axis])||sizes[axis]<1||stride%sizes[axis])return outcome('unavailable');
  stride/=sizes[axis];strides.set(order[axis],{stride,size:sizes[axis]});
 }
 if(!strides.has('BRANCHEDB0710TIL127')||!strides.has('Tid'))return outcome('unavailable');
 const years=Object.entries(time.index).filter(([label])=>/^\d{4}$/.test(label)).map(([label,position])=>({year:Number(label),position}));
 if(!years.length)return outcome('unavailable');
 const latest=years.reduce((best,row)=>row.year>best.year?row:best);
 const cell=(industryPosition,timePosition)=>{
  const at=industryPosition*strides.get('BRANCHEDB0710TIL127').stride+timePosition*strides.get('Tid').stride;
  const value=values[at];
  return Number.isFinite(value)&&value>=0?value:null;
 };
 const codes=Object.entries(industry.index).map(([code,position])=>({code:String(code),position}));
 const perDivision=[];
 for(const division of divisions){
  const members=codes.filter(row=>row.code.startsWith(division));
  // Detailed 6-digit activities partition a division; where a division only
  // publishes grouping rows, the shortest codes are its partition instead.
  const detailed=members.filter(row=>/^\d{6}$/.test(row.code));
  const shortest=members.length?Math.min(...members.map(row=>row.code.length)):0;
  const rows=detailed.length?detailed:members.filter(row=>row.code.length===shortest);
  let sum=0,counted=false;
  for(const row of rows){const value=cell(row.position,latest.position);if(value!==null){sum+=value;counted=true;}}
  if(counted)perDivision.push({code:division,count:sum});
 }
 if(!perDivision.length)return outcome('unavailable');
 // A selected division the table cannot answer makes the total a floor, not the
 // market: the answer says which divisions are missing so no caller can present
 // a partial sum as full coverage (Codex P2, PR #1243).
 const missing=divisions.filter(code=>!perDivision.some(row=>row.code===code));
 return {status:'found',registry:'DST-GF12',country:'DK',year:latest.year,total:perDivision.reduce((sum,row)=>sum+row.count,0),industries:perDivision,
  ...(missing.length?{partial:true,missing}:{}),
  source:{name:'Statistics Denmark, general enterprise statistics (GF12)',url:'https://www.statbank.dk/GF12'}};
}

export async function marketSizeEstimate({market,industries}={},{fetch=globalThis.fetch,signal,baseUrl}={}){
 if(registryMarket(market)!=='DK')return {status:'unsupported'};
 const divisions=marketSizeDivisions(industries);
 if(!divisions.length)return {status:'no_industries',registry:'DST-GF12',country:'DK'};
 return denmark(divisions,{fetch,signal,baseUrl});
}
