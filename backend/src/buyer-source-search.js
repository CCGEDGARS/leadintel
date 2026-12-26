import {requestFirecrawl} from './firecrawl-request.js';
import {TASK_BODY_SQL} from './buyer-task-retention.js';
import {requestPerplexitySearch,PERPLEXITY_MAX_PEOPLE,PERPLEXITY_MAX_RESULTS} from './perplexity-request.js';
import {requireWorkspaceServiceCredential} from './service-integrations.js';
import {searchWorkspaceWeb} from './ai-routes.js';
import {readPublicProfilePeople,surnameOnly} from './public-profile-people.js';
import {profileSearchParts,peopleQueries,peopleRows,worksAtCompany,PEOPLE_MAX_RESULTS} from './linkedin-people-search.js';
const LINKEDIN_PROFILE_SEARCH=/\bsite:\s*(?:[a-z]{2,3}\.)?linkedin\.com\b/i;
// Public research only. This boundary never invokes paid contact reveal APIs.
// Owner decision, 26 Nov 2026: Perplexity searches, Firecrawl reads pages, the AI engine reasons. A workspace that
// connected its own Perplexity key is answered by Perplexity first; Firecrawl search and then grounded search stay the
// fallbacks as before, and a workspace without that key sends exactly what it sent before, with nothing reported about
// Perplexity. A Perplexity row carries the page's query-relevant text as a search excerpt. It is never a source read,
// so first-party contact evidence still requires reading the page itself.
const rowsWithSource=(rows,provider)=>{const values=rows.map(row=>({...row,buyerSource:provider,searchProvider:provider}));Object.defineProperty(values,'searchProviders',{value:[provider]});return values;};
// The short description keeps the length of an ordinary search snippet (readers check it for former/supplier
// wording near the company); the whole extract is the row's page text.
const perplexityRows=results=>results.filter(row=>/^https?:\/\//i.test(String(row?.url||''))).map(row=>{const text=String(row.snippet||'');return {url:row.url,title:String(row.title||''),description:text.slice(0,300),markdown:text,...(row.date?{publishedDate:row.date}:{}),...(row.last_updated?{lastUpdated:row.last_updated}:{}),evidenceKind:'search_excerpt'};});
// A search for one person: 'site:linkedin.com/in/ "Name" "Company"', or a first name only, with the titles it may have
// in brackets. A read profile costs 5 Firecrawl credits, a search 2. Asked to read its results, such a search paid for up
// to eight profiles, mostly namesakes at other firms and colleagues that the searches for the other people had read
// already: searches took 4,059 of the 4,807 credits that buyer searches used from 18 to 25 Dec 2026. The search now
// returns its rows unread and only these are read, each once per job: the person's rows that name the company and, when
// there is none, every row that names the company or carries the person's name.
// A company named after a family ("Vestby-Lund A/S") shares its first word with people of that name: a row whose person
// has it as a name must print the first two words of the company (live, 25 Dec 2026: 12 such strangers read in one job).
const foldText=value=>String(value||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/ø/g,'o').replace(/æ/g,'ae').replace(/ß/g,'ss').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const profileKey=value=>{try{const url=new URL(value);return /(?:^|\.)linkedin\.com$/i.test(url.hostname)&&/^\/in\/[^/]+/i.test(url.pathname)?decodeURIComponent(url.pathname.split('/')[2]).toLowerCase():'';}catch{return '';}};
export function namedProfileSearch(query){
 const text=String(query||''),phrases=[...text.split('(')[0].matchAll(/"([^"]+)"/g)].map(match=>match[1]);
 if(!/\bsite:linkedin\.com\/in\b/i.test(text)||phrases.length<2)return null;
 const name=foldText(phrases[0]).split(' '),company=foldText(phrases[1]).split(' ');
 const nameWords=row=>new Set(foldText(String(row.title||'').split(/\s[-–—|]\s|\|/)[0]+' '+profileKey(row.url)).split(' '));
 const person=row=>{const words=nameWords(row);return words.has(name[0])&&words.has(name.at(-1));};
 const employer=row=>{const wanted=nameWords(row).has(company[0])?company.slice(0,2).join(' '):company[0];return wanted.length>1&&` ${foldText(row.title+' '+row.description)} `.includes(` ${wanted} `);};
 return rows=>{
  const profiles=rows.filter(row=>profileKey(row?.url)&&!surnameOnly(row,phrases[1])),atCompany=profiles.filter(employer);
  return atCompany.some(person)?atCompany.filter(person):profiles.filter(row=>employer(row)||person(row));
 };
}
// The profiles this job's earlier searches have read: {profile address: page text}.
export async function savedProfileTexts(env,jobId){
 const {results}=await env.DB.prepare(`SELECT json_extract(r.value,'$.url') url,json_extract(r.value,'$.markdown') markdown FROM buyer_research_tasks t,json_each(${TASK_BODY_SQL},'$.rows') r WHERE t.job_id=? AND t.kind='search' AND t.status='complete' AND json_extract(r.value,'$.searchProvider')='firecrawl' AND json_extract(r.value,'$.url') LIKE '%linkedin.com/in/%' AND length(json_extract(r.value,'$.markdown'))>0`).bind(jobId).all();
 return new Map((results||[]).map(row=>[row.url,row.markdown]));
}
export function createBuyerSourceSearch(env,workspaceId,{guard=async()=>{},observe=()=>{},credential=requireWorkspaceServiceCredential,perplexityCredential=requireWorkspaceServiceCredential,grounded=searchWorkspaceWeb,fetchImpl=fetch,signal,scrapeResults=true,primaryTimeoutMs=25000,purpose='buyer_research',meter,beforeGrounded,afterGrounded,preferGrounded=false,countryOf=()=>undefined,savedProfiles}={}){
 const profiles=new Map(),peopleAnswers=new Map();let restored;
 let unavailable=false,connection,perplexityUnavailable=false,perplexity;
 return async function search(query,{limit=8,diversify=false,signal:requestSignal,websiteLookup=false}={}){
  const querySignal=requestSignal&&signal?AbortSignal.any([signal,requestSignal]):requestSignal||signal,check=async()=>{if(querySignal?.aborted)throw querySignal.reason||Error('Public source search canceled');await guard();};
  const place=countryOf(query);   // {code,name} of the country the search is about; nothing is sent when it is not known
  await check();let empty=false,primaryRows=[],primaryProvider='firecrawl',perplexityEmpty=false;
  // Answers with rows to return at once, or nothing when the search goes on (rows kept for a diversified merge, an
  // empty answer, a failure, or no key).
  const profile=profileSearchParts(query);
  const askPerplexity=async(people=null)=>{
   if(perplexityUnavailable)return;
   if(!perplexity)try{perplexity=await perplexityCredential(env,workspaceId,'perplexity');}catch{perplexityUnavailable=true;}
   await check();
   if(!perplexity)return;
   let httpStatus;
   try{
    const timeout=Math.min(10000,Math.max(1000,primaryTimeoutMs));
    const singleRole=people&&!people.name&&people.titles.length===1;
    const response=await requestPerplexitySearch(env,workspaceId,{credential:perplexity,...(people?{query:peopleQueries(people),searchType:'people',maxResults:singleRole?PERPLEXITY_MAX_PEOPLE:PEOPLE_MAX_RESULTS}:{query,maxResults:Math.min(limit,PERPLEXITY_MAX_RESULTS)}),...(place?{country:place.code}:{}),signal:querySignal?AbortSignal.any([querySignal,AbortSignal.timeout(timeout)]):AbortSignal.timeout(timeout),fetchImpl,purpose});
    await check();
    // A rejected or exhausted key is not asked again by this search owner; other failures fall back per query.
    if(!response.ok){httpStatus=response.status;if([401,402,403].includes(response.status))perplexityUnavailable=true;throw Error(`Perplexity search HTTP ${response.status}`);}
    const payload=await response.json();
    if(!Array.isArray(payload?.results))throw Error('Perplexity search returned an invalid result list');
    const found=perplexityRows(payload.results);
    const profiles=profile?peopleRows(singleRole?found.slice(0,PEOPLE_MAX_RESULTS):found,profile):[];
    // Keep the original result set and fallback decision. Only extend a
    // successful role search, never turning a late mention into a match.
    if(singleRole&&found.length>PEOPLE_MAX_RESULTS&&profiles.some(row=>worksAtCompany(row,profile.company))){
     const extended=peopleRows(found.slice(0,PERPLEXITY_MAX_PEOPLE),profile,PERPLEXITY_MAX_PEOPLE);
     const kept=new Set(profiles.map(row=>profileKey(row.url)));
     const extra=extended.filter(row=>!kept.has(profileKey(row.url))&&worksAtCompany(row,profile.company));
     profiles.push(...extra.slice(0,10));
    }
    const rows=profiles.length||people?profiles:found;
    await check();observe({provider:'perplexity',operation:'search',status:'succeeded',results:rows.length});
    if(rows.length&&!diversify)return rowsWithSource(rows,'perplexity');
    if(rows.length){primaryRows=rowsWithSource(rows,'perplexity');primaryProvider='perplexity';}else perplexityEmpty=true;
   }catch(error){await check();observe({provider:'perplexity',operation:'search',status:'failed',reason:String(error.message||'Perplexity search unavailable').slice(0,180),...(httpStatus?{httpStatus}:{})});}
  };
  let groundedEmpty;
  const observeGrounded=attempts=>{
   if(purpose!=='company_list')return;
   for(const a of attempts||[])observe({provider:a.provider,operation:'search',status:a.status==='failed'?'failed':'succeeded',results:a.resultCount,reason:a.reason});
  };
  // beforeGrounded may return a spend ticket; afterGrounded settles it with the attempts that actually ran.
  const askGrounded=async ticket=>{
   // Settled exactly once with the attempts that ran, whatever happens after the call.
   let ran,settled=false;const settle=async()=>{if(settled)return;settled=true;if(afterGrounded)await afterGrounded(ran||[],ticket);};
   try{
    const result=await grounded(env,workspaceId,query,{signal:querySignal,skipPerplexity:true,guard:check});ran=result?.attempts;await settle();await check();
    if(result.status!=='complete'||result.web_search===false||!Array.isArray(result.results))throw Error('Grounded public research unavailable');
    observeGrounded(result.attempts);
    if(purpose!=='company_list'||!result.attempts?.length)observe({provider:purpose==='company_list'&&result.provider?result.provider:'grounded',operation:'search',status:'succeeded',results:result.results.length});
    return rowsWithSource(result.results,purpose==='company_list'&&result.provider?result.provider:'grounded');
   }catch(error){
    if(!ran)ran=error.researchAttempts;await settle();await check();observeGrounded(error.researchAttempts);
    if(purpose!=='company_list'||!error.researchAttempts?.length)observe({provider:'grounded',operation:'search',status:'failed',reason:'Grounded public research unavailable'});
   }
  };
  const linkedInProfiles=LINKEDIN_PROFILE_SEARCH.test(String(query||'')),wantedProfiles=scrapeResults?namedProfileSearch(query):null;
  const readProfiles=async rows=>{
   restored??=Promise.resolve(savedProfiles?.()).then(saved=>{for(const [url,markdown] of saved||[])if(profileKey(url)&&!profiles.has(profileKey(url)))profiles.set(profileKey(url),Promise.resolve({markdown}));},error=>console.warn('Saved profiles unavailable; profiles are read again:',error?.message));
   await restored;
   const read=async url=>{
    const response=await requestFirecrawl(env,workspaceId,'scrape',{credential:connection,payload:{url,formats:['markdown']},signal:querySignal?AbortSignal.any([querySignal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000),fetchImpl,purpose,meter});
    if(!response.ok)throw Error(`Profile read HTTP ${response.status}`);
    const {data}=await response.json();
    return data?.markdown?{markdown:data.markdown,...(data.metadata?{metadata:data.metadata}:{})}:{};
   };
   const values=[...rows],wanted=new Set(wantedProfiles(rows)),queue=[...rows.keys()].filter(index=>wanted.has(rows[index])||profiles.has(profileKey(rows[index]?.url)));   // a known text costs nothing
   // A profile that cannot be read keeps its search excerpt, and the next search may try it again.
   await Promise.all(Array.from({length:4},async()=>{for(let index;(index=queue.shift())!==undefined;){
    const row=rows[index],key=profileKey(row.url);
    if(!profiles.has(key))profiles.set(key,read(row.url));
    try{values[index]={...row,...await profiles.get(key)};}
    catch(error){profiles.delete(key);if(error?.code==='CREDIT_LIMIT')throw error;await check();}
   }}));
   return values;
  };
  // An AI-first owner still sends LinkedIn profile searches to the people index and Firecrawl (below), not to the AI.
  // websiteLookup: a second try at one named company's own website, asked of Firecrawl's web index only. Live list
  // dfde3f97 (13 Dec 2026): Perplexity answered "NCC DANMARK A/S Denmark" with directory and news pages only, so
  // 28 listed companies (NCC, Elcon, BASE Entreprenør...) were never checked; Firecrawl's first hits for the same
  // names were ncc.com, elcon.dk and base-as.dk. It never falls through to an AI web search, so it spends nothing
  // from the list's AI budget.
  const groundedFirst=preferGrounded&&!linkedInProfiles&&!websiteLookup;
  if(groundedFirst){
   const ticket=beforeGrounded?await beforeGrounded():undefined;
   const answer=await askGrounded(ticket);
   if(answer?.length)return answer;
   if(answer)groundedEmpty=answer;
  }
  // LinkedIn profile searches go to Perplexity's people index first. Measured live on 25 Dec 2026, 69 searches at 16
  // Danish companies: 135 people at the company against 44 from Firecrawl, about 0.5 seconds a search against 3 to 6,
  // for $0.005. Firecrawl is asked when the index has nobody at the company; its answer is used when it has rows.
  let indexed;
  if(profile&&!diversify&&!websiteLookup){
   // A named search and its title variant can compile to the same people request.
   // Keep only successful results in this buyer job slice. A changed country,
   // person, company or provider query always gets its own request.
   const key=savedProfiles&&purpose==='buyer_research'&&profile.name.includes(' ')
    ?JSON.stringify([place?.code,profile.name,profile.company,peopleQueries(profile)]):'';
   if(key&&peopleAnswers.has(key)){
    observe({provider:'perplexity',operation:'search',status:'skipped',reason:'Same people request answered in this job'});
    return rowsWithSource(peopleAnswers.get(key),'perplexity');
   }
   indexed=await askPerplexity(profile);
   if(key&&peopleAnswers.size<16&&indexed?.some(row=>worksAtCompany(row,profile.company)))
    peopleAnswers.set(key,indexed.map(row=>({...row})));
   if(indexed?.some(row=>worksAtCompany(row,profile.company)))return indexed;
  }
  if(!linkedInProfiles&&!websiteLookup){const answer=await askPerplexity();if(answer)return answer;}
  if(!unavailable&&!primaryRows.length){
   if(!connection)try{connection=await credential(env,workspaceId,'firecrawl');}catch{unavailable=true;observe({provider:'firecrawl',operation:'search',status:'skipped',reason:'Workspace Firecrawl credential unavailable'});}
   await check();
   if(connection)try{
    const timeout=Math.min(diversify?12000:25000,Math.max(1000,primaryTimeoutMs));
    const response=await requestFirecrawl(env,workspaceId,'search',{credential:connection,payload:{query,limit,...(place?{country:place.code,location:place.name}:{}),...(scrapeResults&&!wantedProfiles?{scrapeOptions:{formats:['markdown']}}:{})},signal:querySignal?AbortSignal.any([querySignal,AbortSignal.timeout(timeout)]):AbortSignal.timeout(timeout),fetchImpl,purpose,meter});
    await check();
    if(!response.ok){if([401,402,403,409,429].includes(response.status))unavailable=true;throw Error(`Public search HTTP ${response.status}`);}
    const payload=await response.json();let rows=Array.isArray(payload.data)?payload.data:payload.data?.web||payload.web;
    if(payload.success===false||!Array.isArray(rows))throw Error('Public search returned an invalid result list');
    await check();observe({provider:'firecrawl',operation:'search',status:'succeeded',results:rows.length});
    if(wantedProfiles&&rows.length)rows=await readProfiles(rows);
    else for(const row of rows)if(row?.markdown&&profileKey(row.url)&&!profiles.has(profileKey(row.url)))profiles.set(profileKey(row.url),Promise.resolve({markdown:row.markdown}));
    if(rows.length&&!diversify)return rowsWithSource(rows,'firecrawl');primaryRows=rowsWithSource(rows,'firecrawl');empty=rows.length===0;
   }catch(error){if(error?.code==='CREDIT_LIMIT')throw error;await check();observe({provider:'firecrawl',operation:'search',status:'failed',reason:String(error.message||'Public search unavailable').slice(0,180)});}
  }
  // Nobody at the company anywhere: the index's namesakes, or its web index when the people index was empty or not asked.
  if(linkedInProfiles&&!primaryRows.length){
   const answer=indexed||(profile&&diversify?await askPerplexity(profile):undefined)||(primaryRows.length?undefined:await askPerplexity());
   if(answer)return answer;
  }
  await check();
  if(websiteLookup)return primaryRows.length?primaryRows:rowsWithSource([],'firecrawl');
  let secondaryTicket;
  if(!groundedFirst){
   if(beforeGrounded){
    try{secondaryTicket=await beforeGrounded();}catch(error){if(primaryRows.length)return primaryRows;throw error;}
    await check();
   }
   const secondary=await askGrounded(secondaryTicket);
   if(secondary){
    if(!primaryRows.length)return secondary;
    const combined=[...new Map([...secondary,...primaryRows].map(row=>[row.url,row])).values()].slice(0,limit);Object.defineProperty(combined,'searchProviders',{value:[primaryProvider,...secondary.searchProviders]});return combined;
   }
  }
  if(primaryRows.length)return primaryRows;
  if(empty)return rowsWithSource([],'firecrawl');
  if(perplexityEmpty)return rowsWithSource([],'perplexity');
  if(groundedEmpty)return groundedEmpty;
  throw Error('Public source search unavailable; resume unfinished checks after restoring a search provider.');
 };
}
// B3, 26 Nov 2026 (owner gate: LeadIntel itself must find the current people that a manual Perplexity search found):
// one public people query with up to 20 results and the target's country bias, answered with the workspace's own
// Perplexity key only. There is no fallback provider: this pass runs beside the shared search, it does not replace it.
// Rows are search excerpts, never source reads, so contact evidence still requires reading the page itself.
export async function searchPublicPeople(env,workspaceId,query,{credential,country,observe=()=>{},signal,fetchImpl=fetch,timeoutMs=15000}={}){
 const timeout=AbortSignal.timeout(timeoutMs),failed=reason=>observe({provider:'perplexity',operation:'search',status:'failed',reason:String(reason).slice(0,180)});
 let response;
 try{response=await requestPerplexitySearch(env,workspaceId,{credential,query,maxResults:PERPLEXITY_MAX_RESULTS,country,signal:signal?AbortSignal.any([signal,timeout]):timeout,fetchImpl,purpose:'buyer_research'});}
 catch(error){if(signal?.aborted)throw signal.reason||error;failed(error.message||'Perplexity people search unavailable');throw error;}
 if(!response.ok){observe({provider:'perplexity',operation:'search',status:'failed',reason:`Perplexity people search HTTP ${response.status}`,httpStatus:response.status});throw Error(`Perplexity people search HTTP ${response.status}`);}
 const payload=await response.json().catch(()=>null);
 if(!Array.isArray(payload?.results)){failed('Perplexity people search returned an invalid result list');throw Error('Perplexity people search returned an invalid result list');}
 const rows=rowsWithSource(perplexityRows(payload.results),'perplexity');
 observe({provider:'perplexity',operation:'search',status:'succeeded',results:rows.length});
 return rows;
}

// Owner check: the same profile searches answered with Firecrawl or as they are when it has no credits. Nothing is saved
// but the usage receipts, and no AI search is ever asked.
export async function linkedinProbe(env,workspaceId,{queries,without}={}){
 const results=[],list=(Array.isArray(queries)?queries:[]).map(value=>String(value??'').trim()).filter(profileSearchParts).slice(0,8);
 const refuse=async()=>{throw Error('Not used in this check');};
 for(const query of list){
  const trace=[],search=createBuyerSourceSearch(env,workspaceId,{purpose:'interactive_research',scrapeResults:false,grounded:refuse,observe:entry=>trace.push(entry),...(without==='firecrawl'?{credential:refuse}:without==='perplexity'?{perplexityCredential:refuse}:{})});
  let rows=[],error='';try{rows=await search(query);}catch(cause){error=String(cause.message||'').slice(0,180);}
  results.push({query,error,trace,people:readPublicProfilePeople(rows,{company:profileSearchParts(query).company}).people.map(({name,title})=>({name,title})),rows:rows.map(row=>({url:row.url,title:row.title,description:String(row.description||'').slice(0,300),text:String(row.markdown||'').slice(0,1500),provider:row.searchProvider}))});
 }
 return {results};
}
