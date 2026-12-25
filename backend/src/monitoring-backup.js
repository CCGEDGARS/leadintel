import {requestPerplexitySearch} from './perplexity-request.js';
import {readPublicBuyerPage,requireWorkspaceServiceCredential} from './service-integrations.js';

// The second tools of market monitoring, used when Firecrawl has no key, no credits or gives no answer. Pages are read
// by LeadIntel's own readers (free). Searches go to the workspace's own Perplexity key at list price; there is no AI
// web search here, because a schedule must not start AI spending that nobody approved.
const READERS=3;

// One public page, without Firecrawl. A site that refuses the read is not sent to another reader.
export async function readPageWithoutFirecrawl(env,workspaceId,url,{signal,purpose='market_monitoring',timeoutMs=20000}={}){
 const {data}=await readPublicBuyerPage(env,workspaceId,url,{signal,purpose,totalTimeoutMs:timeoutMs,stopOnRefusal:true,skipFirecrawl:true});
 return {url,title:data.metadata?.title||'',description:data.metadata?.description||'',markdown:data.markdown||'',metadata:data.metadata||{}};
}

// A result belongs to a watched website when it stands on that host or below it, and inside the watched section.
function onWebsite(url,website){
 try{
  const page=new URL(url),own=new URL(website),host=value=>value.hostname.toLowerCase().replace(/^www\./,''),section=own.pathname.replace(/\/+$/,'');
  return (host(page)===host(own)||host(page).endsWith('.'+host(own)))&&(!section||page.pathname===section||page.pathname.startsWith(section+'/'));
 }catch{return false;}
}

// The answer of one planned search, in the row form of a Firecrawl search. For a watched website only its own pages
// count, and when the search has none the watched page itself is read, which also works without a Perplexity key.
// Returns null when no second tool could answer. A page that cannot be read keeps its search text and stays unread.
export async function searchWithoutFirecrawl(env,workspaceId,query,{limit=5,signal,credential=requireWorkspaceServiceCredential}={}){
 // A source from Intelligence Sources is named only by the "site:" that opens its search.
 const named=query.customSource?'':String(query.query||'').match(/^site:([^\s()]+)/i)?.[1],website=query.customSource||(named?'https://'+named:''),tools=[];let rows=null,key;
 try{key=await credential(env,workspaceId,'perplexity');}catch{}
 if(key)try{
  const response=await requestPerplexitySearch(env,workspaceId,{credential:key,query:query.query,maxResults:limit,domains:website?[new URL(website).hostname.replace(/^www\./,'')]:undefined,signal,purpose:'market_monitoring'});
  const payload=response.ok?await response.json():null;
  if(Array.isArray(payload?.results)){
   rows=payload.results.filter(row=>/^https?:\/\//i.test(String(row?.url||''))&&(!website||onWebsite(row.url,website))).slice(0,limit)
    .map(row=>({url:row.url,title:String(row.title||''),description:String(row.snippet||''),...(row.date?{publishedDate:row.date}:{})}));
   tools.push('perplexity');
  }
 }catch{signal?.throwIfAborted();}
 if(website&&!rows?.length)rows=[{url:website,title:'',description:''}];
 if(!rows)return null;
 if(!query.searchOnly){
  const queue=[...rows.keys()];
  await Promise.all(Array.from({length:READERS},async()=>{for(let index;(index=queue.shift())!==undefined;){
   const row=rows[index];
   try{const page=await readPageWithoutFirecrawl(env,workspaceId,row.url,{signal,timeoutMs:9000});rows[index]={...row,title:row.title||page.title,description:row.description||page.description,markdown:page.markdown};}
   catch{signal?.throwIfAborted();}
  }}));
  if(rows.some(row=>row.markdown))tools.push('own_reader');
 }
 // The watched page itself was the only row and could not be read: nothing was found out.
 const found=rows.filter(row=>row.markdown||row.description||row.title);
 return found.length||tools.includes('perplexity')&&!website?{rows:found,tools}:null;
}
