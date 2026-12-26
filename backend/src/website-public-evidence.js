// What public sources say about the company at one website address, for a website that cannot be read (Step 2 website scan).
// Only a search provider is asked: the website itself is not visited here, so a site that refuses automatic reading is
// left alone. A result counts when it stands on that website or prints its address; a namesake's page does neither.
import {requireWorkspaceServiceCredential} from './service-integrations.js';
import {requestPerplexitySearch} from './perplexity-request.js';
import {requestFirecrawl} from './firecrawl-request.js';

const clean=value=>String(value??'').replace(/[ \t]+/g,' ').trim();
const hostOf=url=>{try{return new URL(url).hostname.replace(/^www\./,'').toLowerCase();}catch{return '';}};

export function aboutThisSite(rows,domain){
 const printed=new RegExp('(?:^|[^a-z0-9.-])(?:www\\.)?'+domain.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?![a-z0-9-]|\\.[a-z0-9])','i');
 const seen=new Set(),out=[];
 for(const row of rows){
  const url=String(row?.url||''),host=hostOf(url),title=clean(row?.title).slice(0,200),text=clean(row?.text).slice(0,2500);
  if(!/^https?:/.test(url)||seen.has(url)||text.length<40)continue;
  const own=host===domain||host.endsWith('.'+domain);
  if(!own&&!printed.test(title+' '+text))continue;
  seen.add(url);out.push({url,title,text,own});
 }
 return out.sort((a,b)=>Number(b.own)-Number(a.own)).slice(0,4).map(({url,title,text})=>({url,title,text}));
}

// `searched` is false when no provider could answer (no key, a refused key, no credit, a timeout): nothing is then known
// about the company, which is not the same as nobody writing about it.
export async function searchCompanyPublicly(env,workspaceId,domain,{signal,services={}}={}){
 const query=domain+' company: what it does, products and services',limited=()=>AbortSignal.any([signal,AbortSignal.timeout(10000)]);
 const access=async provider=>{try{return await (services.credential||requireWorkspaceServiceCredential)(env,workspaceId,provider);}catch{return null;}};
 const providers=[
  ['perplexity',async credential=>{const response=await (services.perplexity||requestPerplexitySearch)(env,workspaceId,{credential,query,maxResults:8,signal:limited(),purpose:'website_contacts'});
   const payload=await response.json();if(!response.ok||!Array.isArray(payload.results))throw Error('Public search failed');return payload.results.map(row=>({url:row.url,title:row.title,text:row.snippet}));}],
  ['firecrawl',async credential=>{const response=await (services.firecrawl||requestFirecrawl)(env,workspaceId,'search',{credential,payload:{query,limit:8},signal:limited(),purpose:'website_contacts'});
   const payload=await response.json(),rows=payload.data?.web||payload.data;if(!response.ok||!Array.isArray(rows))throw Error('Public search failed');return rows.map(row=>({url:row.url,title:row.title,text:row.description||row.snippet}));}]
 ];
 let searched=false;
 for(const [provider,search] of providers){
  if(signal?.aborted)break;
  const credential=await access(provider);if(!credential)continue;
  try{const found=aboutThisSite(await search(credential),domain);searched=true;if(found.length)return {evidence:found,searched};}catch{}
 }
 return {evidence:[],searched};
}
