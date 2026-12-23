// Government sources for market research (owner, 22 Dec 2026: "at least 3 government sites for each search";
// refined 20:31 UTC: the three sites run in MARKET RESEARCH, once per market, saved with their date and reused by
// later searches; regular searches keep only the quick per-company register check). Nobody applies for register
// access, so only sources that answer without an application are used, each one request, read-only.
//
// Each source answers one of three states, so a source that could not be reached is shown, never passed silently:
//   checked      the site answered and the figure is its own
//   no_record    the site answered and holds nothing for this market and scope
//   unreachable  no usable answer (network, timeout, unexpected shape); no figure is invented
//
// The three run side by side, each under its own short deadline, so market research waits for the slowest one at
// most (owner, 20:28 UTC: "make sure it won't impact speed").
//
// Denmark:
//   1. Statistics Denmark StatBank (GF12): active enterprises in the selected industry divisions. Free, no key.
//   2. CVR (datacvr.virk.dk search): active companies the business register finds for the offer's trade word.
//   3. TED (EU public procurement, api.ted.europa.eu): public contract notices with a Danish buyer in the offer's
//      CPV divisions over the last 12 months. The Search API is public and needs no authentication.
import {registryMarket,discoverRegisterCompanies,searchRegisterByName} from './company-registry.js';
import {marketSizeEstimate} from './market-size.js';

const TED_SEARCH='https://api.ted.europa.eu/v3/notices/search';
const REQUEST_TIMEOUT_MS=8000;
const clean=(value,limit=200)=>String(value??'').replace(/\s+/g,' ').trim().slice(0,limit);
const isoDay=time=>new Date(time).toISOString().slice(0,10);

// CPV divisions (2 digits) a market's public buyers use for the offer. The caller passes them; only well-formed
// divisions are kept and expanded to the 8-digit division code TED indexes.
export function cpvDivisions(input){
 const seen=new Set();
 for(const value of Array.isArray(input)?input:String(input??'').split(',')){
  const code=String(value??'').trim();
  if(/^\d{2}$/.test(code)&&code!=='00')seen.add(code);
 }
 return [...seen].sort().slice(0,8);
}

async function bounded(fetch,url,init,signal){
 const timeout=AbortSignal.timeout(REQUEST_TIMEOUT_MS),combined=signal?AbortSignal.any([signal,timeout]):timeout;
 return Promise.race([fetch(url,{...init,signal:combined}),
  new Promise((_,reject)=>{if(combined.aborted)reject(combined.reason);combined.addEventListener('abort',()=>reject(combined.reason),{once:true});})]);
}

export async function tedNotices({country='DNK',cpv,now=Date.now()}={},{fetch=globalThis.fetch,signal,url=TED_SEARCH}={}){
 const divisions=cpvDivisions(cpv);
 const base={id:'ted',name:'TED, EU public procurement notices',url:'https://ted.europa.eu/'};
 if(!divisions.length)return {...base,status:'not_run',summary:'No procurement categories (CPV) were given for this offer.'};
 const since=isoDay(now-365*864e5).replace(/-/g,'');
 const query=`buyer-country=${country} AND classification-cpv IN (${divisions.map(code=>code+'000000').join(' ')}) AND publication-date>=${since}`;
 let response;
 try{response=await bounded(fetch,url,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json','User-Agent':'LeadIntel market research'},
  body:JSON.stringify({query,fields:['publication-number','publication-date','notice-title','buyer-name'],limit:5,page:1,paginationMode:'PAGE_NUMBER'})},signal);}
 catch(cause){if(signal?.aborted)throw signal.reason;return {...base,status:'unreachable',summary:'TED did not answer in time.'};}
 if(!response.ok)return {...base,status:'unreachable',summary:'TED answered HTTP '+response.status+'.'};
 let payload;try{payload=await response.json();}catch{return {...base,status:'unreachable',summary:'TED returned no readable answer.'};}
 const total=Number(payload?.totalNoticeCount);
 if(!Number.isFinite(total)||total<0||!Array.isArray(payload?.notices))return {...base,status:'unreachable',summary:'TED returned an unexpected answer.'};
 const text=value=>clean(typeof value==='string'?value:Array.isArray(value)?value[0]:value&&typeof value==='object'?(value.eng??value.dan??Object.values(value)[0]):'',200);
 const examples=payload.notices.slice(0,5).map(notice=>({id:clean(notice?.['publication-number'],40),date:clean(notice?.['publication-date'],20).slice(0,10),title:text(notice?.['notice-title']),buyer:text(notice?.['buyer-name'])})).filter(row=>row.id);
 const scope='CPV '+divisions.join(', ')+', last 12 months';
 return total?{...base,status:'checked',count:total,scope,summary:total+' public contract notice'+(total===1?'':'s')+' from Danish buyers ('+scope+').',examples}
  :{...base,status:'no_record',count:0,scope,summary:'No public contract notices from Danish buyers ('+scope+').'};
}

async function statistics(market,industries,options){
 const base={id:'statbank',name:'Statistics Denmark (StatBank GF12)',url:'https://www.statbank.dk/GF12'};
 let found;try{found=await marketSizeEstimate({market,industries},options);}catch(cause){if(options.signal?.aborted)throw cause;found={status:'unavailable'};}
 if(found.status==='found')return {...base,status:'checked',count:found.total,year:found.year,scope:'industries '+found.industries.map(row=>row.code).join(', '),
  ...(found.partial?{partial:true,missing:found.missing}:{}),summary:found.total+' active enterprises in '+found.year+(found.partial?' (some industries have no published figure)':'')+'.'};
 if(found.status==='no_industries')return {...base,status:'not_run',summary:'No industry divisions were given.'};
 return {...base,status:'unreachable',summary:'StatBank did not give a usable answer.'};
}

async function register(market,keyword,options){
 const base={id:'cvr',name:'CVR, the Danish business register',url:'https://datacvr.virk.dk/'};
 const term=clean(keyword,80);
 if(!term)return {...base,status:'not_run',summary:'No trade word was given.'};
 let found;try{found=await discoverRegisterCompanies({market,text:term,size:10},options);}catch(cause){if(options.signal?.aborted)throw cause;found={status:'unavailable'};}
 if(found.status==='found')return {...base,status:'checked',count:found.total,scope:'active companies matching "'+term+'"',summary:found.total+' active companies match "'+term+'".',
  examples:found.rows.slice(0,5).map(row=>({id:row.cvr,title:row.name}))};
 if(found.status==='zero_results')return {...base,status:'no_record',count:0,scope:'active companies matching "'+term+'"',summary:'No active company matches "'+term+'".'};
 // The register refuses our server: CVR is read through apicvr.dk instead and labelled so (coordinator decision,
 // 23 Dec 2026). Its search matches names only, so the count is a lower bound, said as such.
 const direct=found?.reason?' ('+String(found.reason).slice(0,60)+')':'';
 let mirror;try{mirror=await searchRegisterByName({market,text:term},options);}catch(cause){if(options.signal?.aborted)throw cause;mirror={status:'unavailable'};}
 const viaBase={...base,name:'CVR, the Danish business register (via apicvr.dk)',url:'https://apicvr.dk/',via:'apicvr.dk',directStatus:'unreachable'+direct,...(mirror.checkedAt?{checkedAt:mirror.checkedAt}:{})};
 const scope='active companies with "'+term+'" in their name (apicvr.dk name search'+(mirror.lowerBound?', first 100 matches':'')+')';
 if(mirror.status==='found')return {...viaBase,status:'checked',count:mirror.total,lowerBound:mirror.lowerBound===true,scope,
  summary:(mirror.lowerBound?'At least ':'')+mirror.total+' active companies have "'+term+'" in their name (CVR via apicvr.dk; the register itself refused us'+direct+').',
  examples:mirror.rows.slice(0,5).map(row=>({id:row.cvr,title:row.name}))};
 if(mirror.status==='zero_results')return {...viaBase,status:'no_record',count:0,scope,summary:'No active company has "'+term+'" in its name (CVR via apicvr.dk).'};
 return {...base,status:'unreachable',summary:'The register did not give a usable answer'+direct+', and apicvr.dk did not either'+(mirror?.reason?' ('+String(mirror.reason).slice(0,60)+')':'')+'.'};
}

export async function governmentSources({market,industries,keyword,cpv}={},{fetch=globalThis.fetch,signal,now=Date.now(),urls={}}={}){
 const country=registryMarket(market);
 const checkedAt=new Date(now).toISOString();
 if(country!=='DK')return {status:'unsupported',market:clean(market,90),checkedAt,sources:[]};
 const sources=await Promise.all([
  statistics(market,industries,{fetch,signal,baseUrl:urls.statbank}),
  register(market,keyword,{fetch,signal,now,...(urls.cvr?{url:urls.cvr}:{})}),
  tedNotices({country:'DNK',cpv,now},{fetch,signal,...(urls.ted?{url:urls.ted}:{})})
 ]);
 const reached=sources.filter(source=>['checked','no_record'].includes(source.status)).length;
 return {status:reached===sources.length?'complete':reached?'partial':'unreachable',market:'Denmark',country,checkedAt,sources};
}
