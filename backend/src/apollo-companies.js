// Companies from the customer's own Apollo account, as sites a list may read (owner, 25 Dec 2026: "what about apollo
// free it must also be there"). Apollo's REST company search costs one credit a page; the lookup used here costs none
// and is offered by Apollo's own server for assistants (docs.apollo.io, "server-side authentication", read 25 Dec 2026):
// POST https://mcp.apollo.io/mcp, Streamable HTTP, X-Api-Key with a master key, every plan. It gives a name and a website.
//
// Apollo only says where to look. A site goes into the workspace's map as found and not read, is sorted by likeness to
// the companies kept before, and passes every check of the list when it is read: of 97 Danish sites tried on 24 Dec
// 2026 about one in four was the right kind. Nothing but the free lookup is ever called: when Apollo stops naming it
// free, the source stops with that reason.
import {apolloCapabilities,resolveWorkspaceServiceCredential} from './service-integrations.js';

export const APOLLO_LOOKUP_URL='https://mcp.apollo.io/mcp';
export const APOLLO_LOOKUP_TOOL='apollo_organizations_lookup';
export const APOLLO_PAGES_PER_RUN=5;
const PER_PAGE=100,LAST_PAGE=100,WAIT_MS=20000;
const host=v=>{try{return new URL(/^https?:\/\//i.test(v)?v:'https://'+v).hostname.replace(/^www\./,'').toLowerCase();}catch{return '';}};
const clean=(v,max=200)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,max);
// The industry divisions a list is made for (NACE) in the codes Apollo files companies under (NAICS; a shorter code is
// wider). Public administration, households and international bodies are no companies to sell to by industry.
const NAICS={'01':'111 112 115','02':'113','03':'114','05':'2121','06':'211','07':'2122','08':'2123','09':'213','10':'311','11':'3121','12':'3122','13':'313 314','14':'315','15':'316','16':'321','17':'322','18':'323','19':'324','20':'325','21':'3254','22':'326','23':'327','24':'331','25':'332','26':'334','27':'335','28':'333','29':'3361 3362 3363','30':'3364 3365 3366 3369','31':'337','32':'339','33':'8113','35':'2211 2212','36':'22131','37':'22132','38':'562','39':'56291','41':'236','42':'237','43':'238','45':'441 8111','46':'423 424 425','47':'44 45','49':'482 484 485 486','50':'483','51':'481','52':'488 493','53':'491 492','55':'721','56':'722','58':'511 513','59':'512','60':'515 516','61':'517','62':'5415','63':'518 519','64':'522 525','65':'5241','66':'523 5242','68':'531','69':'5411 5412','70':'5416 551','71':'5413','72':'5417','73':'5418 54191','74':'5414 5419','75':'54194','77':'532','78':'5613','79':'5615','80':'5616','81':'5617','82':'5611 5614 5619','85':'611','86':'621 622','87':'623','88':'624','90':'711','91':'712','92':'7132','93':'713','94':'813','95':'8112 8114','96':'812'};

const refused=status=>[401,403].includes(status);
const failure=(status,problem)=>Object.assign(new Error(problem),{outcome:status});
// One answer of the server: plain JSON, or a stream of events of which the one with our id is the answer.
async function answer(response,id){
 const text=await response.text();
 const bodies=/text\/event-stream/i.test(response.headers.get('content-type')||'')?text.split(/\r?\n\r?\n/).map(event=>event.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5)).join('\n')):[text];
 for(const body of bodies){let value;try{value=JSON.parse(body);}catch{continue;}for(const one of [value].flat())if(one?.id===id)return one;}
 return null;
}
function session(apiKey,fetchImpl){
 let last=0,sessionId='';
 return async(method,params,{notice=false}={})=>{
  const id=notice?undefined:++last;let response;
  try{response=await fetchImpl(APOLLO_LOOKUP_URL,{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream','x-api-key':apiKey,...(sessionId?{'mcp-session-id':sessionId,'mcp-protocol-version':'2025-06-18'}:{})},body:JSON.stringify({jsonrpc:'2.0',...(id?{id}:{}),method,...(params?{params}:{})}),signal:AbortSignal.timeout(WAIT_MS)});}
  catch{throw failure('unreachable','Apollo did not answer.');}
  if(!response.ok)throw failure(refused(response.status)?'not_allowed':'unreachable',refused(response.status)?`Apollo refused this key (${response.status}). The free company lookup needs a master key.`:`Apollo answered with an error (${response.status}).`);
  sessionId=response.headers.get('mcp-session-id')||sessionId;
  if(notice){await response.body?.cancel?.();return null;}
  const said=await answer(response,id);
  if(!said||said.error)throw failure('unreachable','Apollo answered with an error'+(said?.error?.message?': '+clean(said.error.message):'.'));
  return said.result;
 };
}
// Which pages come next: every chosen industry and every trade word in turn, the least read one first, a word before an
// industry. `next` keeps the page each stands at; 0 says that Apollo has no more of it. A word stands under "w:word".
export function nextPages(industries,next={},count=APOLLO_PAGES_PER_RUN,words=[]){
 const subjects=[...[...new Set((words||[]).map(word=>clean(word,60).toLowerCase()).filter(Boolean))].map(word=>({key:'w:'+word,word})),...[...new Set(industries||[])].filter(code=>NAICS[code]).map(code=>({key:code,code}))];
 const at=new Map(subjects.map((subject,order)=>[subject.key,{...subject,order,page:next[subject.key]??1}])),pages=[];
 while(pages.length<count){
  const subject=[...at.values()].filter(s=>s.page>0&&s.page<=LAST_PAGE).sort((a,b)=>a.page-b.page||a.order-b.order)[0];if(!subject)break;
  pages.push({...(subject.word?{word:subject.word}:{code:subject.code}),page:subject.page++});
 }
 return pages;
}
// The sites of the next pages: {status, sites, next, problem?}. checked: every page answered; partial: some did;
// unreachable, not_allowed (the key), not_free (Apollo changed the lookup), not_connected and off (the customer's own
// settings) give no sites. Never throws, and what was read before a failure is kept.
//
// `words` are the trade words this workspace's own kept companies carry in their names (company-site-kinds.js). Asked
// by industry code alone, Apollo's first pages are the country's largest makers of anything in the division: of 31
// German sites it brought on 25 Dec 2026, 21 scored unlike the kept companies and 2 like them. Asked for the word the
// kept ones are named by, about 50 of the first 60 were the right trade (26 Dec 2026, read by hand).
export async function apolloCompanySites(env,workspaceId,criteria,{next={},count=APOLLO_PAGES_PER_RUN,words=[],wordsOnly=false,fetch:fetchImpl=fetch}={}){
 const market=clean(criteria?.markets?.[0],90),pages=criteria?.markets?.length===1?nextPages(wordsOnly?[]:criteria.target?.industries,next,count,words):[],sites=new Set(),stand={...next};
 const done=(status,problem)=>({status,sites:[...sites],next:stand,...(problem?{problem}:{})});
 if(!market||!pages.length)return done('not_run');
 const {apiKey}=await resolveWorkspaceServiceCredential(env,workspaceId,'apollo');
 if(!apiKey)return done('not_connected');
 if(!(await apolloCapabilities(env,workspaceId)).discovery)return done('off');
 let read=0;
 try{
  const call=session(apiKey,fetchImpl);
  await call('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'company-research',version:'1'}});
  await call('notifications/initialized',undefined,{notice:true});
  let tool,cursor;
  do{const listed=await call('tools/list',cursor?{cursor}:{});tool=(listed?.tools||[]).find(t=>t?.name===APOLLO_LOOKUP_TOOL);cursor=listed?.nextCursor;}while(!tool&&cursor);
  if(!/credit cost:\W*free\b/i.test(tool?.description||''))return done('not_free',tool?'Apollo no longer calls this lookup free.':'Apollo no longer offers this lookup.');
  for(const {word,code,page} of pages){
   const key=word?'w:'+word:code;
   if(stand[key]===0)continue;
   const result=await call('tools/call',{name:APOLLO_LOOKUP_TOOL,arguments:{organization_locations:[market],...(word?{q_organization_keyword_tags:[word]}:{organization_naics_codes:NAICS[code].split(' ')}),display_mode:'fuzzy_select_mode',page,per_page:PER_PAGE}});
   const text=(result?.content||[]).map(c=>c?.text||'').join('\n');let body=result?.structuredContent;if(!Array.isArray(body?.organizations))try{body=JSON.parse(text);}catch{body=null;}
   if(result?.isError||!Array.isArray(body?.organizations)){const key=/ACCESS_DENIED|master (?:api )?key|unauthori[sz]ed|forbidden|\b40[13]\b/i.test(text);throw failure(key?'not_allowed':'unreachable','Apollo: '+(clean(text)||'no companies in the answer'));}
   for(const o of body.organizations){const site=host(o?.domain||o?.website_url||'');if(site.includes('.'))sites.add(site);}
   stand[key]=body.organizations.length?page+1:0;read++;
  }
  return done('checked');
 }catch(error){return done(read?'partial':error.outcome||'unreachable',clean(error.outcome?error.message:'Apollo could not be read.',240));}
}
