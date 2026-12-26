// Business-register facts for a researched company: registration, status,
// industry code and employee count from the national register of the selected
// market. Facts feed LeadIntelTargetCriteria.evaluate; a register that cannot
// answer is reported as "unavailable" and never as "not found".
//
// Markets are added one adapter at a time. Denmark reads the Central Business
// Register (CVR) through a public JSON API; revenue is not part of CVR base data.

const MARKETS=new Map([['denmark','DK'],['danmark','DK'],['dk','DK']]);
const DK_BASE='https://apicvr.dk/api/v1';
const DK_LEGAL_FORM=/^(?:a\/s|aps|i\/s|k\/s|p\/s|ivs|a\.?m\.?b\.?a\.?|s\.?m\.?b\.?a\.?|f\.?m\.?b\.?a\.?)$/i;
const DK_NUMBER=/\bCVR(?:[\s.\-]*(?:nr|nummer|no|number))?[\s.:\-]*(?:DK[\s\-]?)?((?:\d\s?){8})(?!\d)/gi;
const MAX_PRINTED_NUMBERS=3; // plus one name search: at most four requests per company
const REQUEST_TIMEOUT_MS=8000;

export function registryMarket(market){return MARKETS.get(String(market??'').trim().toLowerCase())||'';}

const host=value=>String(value??'').trim().toLowerCase().replace(/^[a-z]+:\/\//,'').replace(/^www\./,'').split(/[/?#]/)[0];
const emailHost=value=>{const text=String(value??'').trim().toLowerCase(),at=text.lastIndexOf('@');return at>=0?text.slice(at+1):'';};
const withoutLegalForm=name=>String(name??'').split(/\s+/).filter(word=>word&&!DK_LEGAL_FORM.test(word)).join(' ');
// "T.C. Stål" and "TC Stål" are one name: dots between single initials join them.
const joinInitials=name=>name.replace(/(?<![\p{L}\p{N}])(\p{L})\.(?=\p{L}\.)/gu,'$1');
const comparable=name=>joinInitials(withoutLegalForm(name)).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const isActive=entity=>['NORMAL','AKTIV'].includes(String(entity.status??'').toUpperCase())&&!entity.enddate&&entity.bankrupt!==true;

function printedNumbers(pages,domain){
 const numbers=new Set();
 for(const page of pages||[]){
  const pageHost=host(page?.url);
  if(!domain||pageHost!==domain&&!pageHost.endsWith('.'+domain))continue;
  for(const match of String(page.text||'').matchAll(DK_NUMBER))numbers.add(match[1].replace(/\s/g,''));
 }
 return [...numbers];
}

// How the lookup settled on an entity; read by the management lookup, which needs a stricter match than facts do.
const SETTLED_BY=new WeakMap();
// Mutates, never copies: SETTLED_BY is keyed by the result object.
const confirm=(result,owned)=>{result.ownerConfirmed=Boolean(owned);return result;};
const settle=(entity,now,basis)=>{const result=facts(entity,now);SETTLED_BY.set(result,basis);return result;};
function facts(entity,now){
 const id=String(entity.vat);
 return {status:'found',registry:'DK-CVR',country:'DK',id,name:String(entity.name||''),city:String(entity.city||''),active:isActive(entity),statusLabel:String(entity.status||''),
  industry:entity.industrycode?{code:String(entity.industrycode),label:String(entity.industrydesc||'')}:null,
  employees:Number.isFinite(entity.employees)?{count:entity.employees}:null,revenue:null,
  marketingProtected:typeof entity.protected==='boolean'?entity.protected:null,
  founded:/^\d{4}-\d{2}-\d{2}/.test(String(entity.startdate||''))?String(entity.startdate).slice(0,10):'',
  source:{name:'CVR (Danish Central Business Register) via apicvr.dk',url:DK_BASE+'/'+id,checkedAt:new Date(now).toISOString()}};
}

async function denmark({company,website,pages},{fetch,signal,now,baseUrl=DK_BASE}){
 const outcome=status=>({status,registry:'DK-CVR',country:'DK'});
 const unavailable=Symbol('unavailable');
 const get=async path=>{
  if(signal?.aborted)throw signal.reason;
  const timeout=AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  let response;
  try{response=await fetch(baseUrl+path,{headers:{Accept:'application/json','User-Agent':'LeadIntel company facts'},signal:signal?AbortSignal.any([signal,timeout]):timeout});}
  catch(cause){if(signal?.aborted)throw signal.reason;return unavailable;}
  if(response.status===404)return null;
  if(!response.ok)return unavailable;
  try{return await response.json();}catch{return unavailable;}
 };

 const domain=host(website);
 const byNumber=[];
 for(const number of printedNumbers(pages,domain).slice(0,MAX_PRINTED_NUMBERS)){
  const entity=await get('/'+number);
  if(entity===unavailable)return outcome('unavailable');
  if(entity&&entity.vat)byNumber.push(entity);
 }
 const wanted=comparable(company);
 // A printed number can be a web agency's or a parent's (Codex P2 on #1391): it names the company itself only when the
 // register's legal name or registered website matches. Only then may a closed entry remove a prospect.
 const owns=entity=>Boolean(wanted)&&comparable(entity.name)===wanted||Boolean(domain)&&host(entity.website)===domain;
 if(byNumber.length===1)return confirm(settle(byNumber[0],now,'number'),owns(byNumber[0]));
 if(byNumber.length>1){
  const named=byNumber.filter(entity=>comparable(entity.name)===wanted);
  return named.length===1?confirm(settle(named[0],now,'number'),true):outcome('ambiguous');
 }

 const term=withoutLegalForm(company).replace(/\//g,' ').replace(/\s+/g,' ').trim();
 if(!term||!wanted)return outcome('not_found');
 const found=await get('/search/company/'+encodeURIComponent(term));
 if(found===unavailable||found!==null&&!Array.isArray(found))return outcome('unavailable');
 const entities=(found||[]).filter(entity=>entity&&entity.vat);
 const active=entities.filter(isActive);
 // The legal name decides first. A shared e-mail domain alone is weak: staff
 // associations and subsidiaries register addresses on the parent's domain, so
 // it counts only for an entity that reports employees.
 const onDomain=entity=>Boolean(domain)&&(host(entity.website)===domain||Number.isFinite(entity.employees)&&emailHost(entity.email)===domain);
 const sameName=active.filter(entity=>comparable(entity.name)===wanted);
 if(sameName.length===1)return confirm(settle(sameName[0],now,onDomain(sameName[0])?'name+domain':'name'),onDomain(sameName[0]));
 if(sameName.length>1){
  const located=sameName.filter(onDomain);
  if(located.length===1)return confirm(settle(located[0],now,'name+domain'),true);
  const staffed=sameName.filter(entity=>Number.isFinite(entity.employees));
  return staffed.length===1?facts(staffed[0],now):outcome('ambiguous');
 }
 const sameDomain=active.filter(onDomain);
 // Its registered website is the company's own claim to the site; a shared e-mail domain is not (Codex P2 on #1391).
 if(sameDomain.length===1)return confirm(facts(sameDomain[0],now),Boolean(domain)&&host(sameDomain[0].website)===domain);
 // A group or brand name has no legal entity of its own. Its staffed members
 // are named "<name> …"; the largest one is a lower bound of the group's size.
 const members=active.filter(entity=>Number.isFinite(entity.employees)&&comparable(entity.name).startsWith(wanted+' '));
 if(members.length){
  const largest=members.reduce((a,b)=>b.employees>a.employees?b:a);
  return {...facts(largest,now),employees:{min:largest.employees,max:null},group:{members:members.length,basis:'largest active entity whose legal name starts with the company name'}};
 }
 // "Not found" excludes a company in register-only mode, so it is reserved for
 // a register that holds no entity carrying the name. Group members, longer
 // legal names and closed predecessors leave the match open instead.
 const carriesName=entity=>(' '+comparable(entity.name)+' ').includes(' '+wanted+' ');
 return entities.some(carriesName)?outcome('ambiguous'):outcome('not_found');
}

// Register-first discovery (owner cost decision, 4 Dec 2026; built 5 Dec): ask
// the Danish register itself for active companies before paid web searching.
// Contract measured 22 Dec 2026 from the public datacvr.virk.dk search page (its own browser calls): POST
// /gateway/soeg/fritekst with {fritekstCommand:{soegOrd,enhedstype,virksomhedsstatus,...}} answers
// {enheder:[{cvr,senesteNavn,status,enhedstype,...}],virksomhedTotal,...}. Status values 'aktiv' (sole
// traders) and 'normal' (companies) together are the register's active firms (1,858 for "entreprenør" on
// 22 Dec vs 5,018 in all statuses). The page returns 10 rows. The earlier soegVirksomhed path was a guess
// that never answered, so register-first discovery and the market-research CVR count were silently off
// until then. The parser stays tolerant: ANY unexpected shape degrades to 'unavailable', never wrong data.
const DK_DISCOVERY_URL='https://datacvr.virk.dk/gateway/soeg/fritekst';
const DK_ACTIVE_STATUSES=['aktiv','normal'];
function discoveryBody(term){
 return JSON.stringify({fritekstCommand:{enhedstype:'virksomhed',soegOrd:term,antalAnsatte:[],branchekode:'',kommune:[],ophoersdatoFra:'',ophoersdatoTil:'',
  personrolle:[],region:[],sortering:'',startdatoFra:'',startdatoTil:'',virksomhedsform:[],virksomhedsmarkering:[],virksomhedsstatus:DK_ACTIVE_STATUSES}});
}
// The search page sets a session cookie before its first search. A refused search gets one retry with the
// cookie the register's own front page hands out; nothing else is sent.
async function registerSessionCookie(url,fetch,signal){
 try{
  const response=await fetch(new URL('/',url).href,{headers:{Accept:'text/html','User-Agent':'LeadIntel register discovery'},redirect:'follow',signal});
  const raw=typeof response.headers.getSetCookie==='function'?response.headers.getSetCookie():[response.headers.get('set-cookie')||''];
  return raw.flatMap(line=>String(line||'').split(/,(?=\s*[A-Za-z0-9_-]+=)/)).map(line=>line.split(';')[0].trim()).filter(pair=>/^[A-Za-z0-9_-]+=/.test(pair)).join('; ');
 }catch(cause){if(signal?.aborted)throw cause;return '';}
}
export async function discoverRegisterCompanies({market,text,size=30}={},{fetch=globalThis.fetch,signal,url=DK_DISCOVERY_URL}={}){
 if(registryMarket(market)!=='DK')return {status:'unsupported'};
 const term=String(text||'').replace(/["\n]/g,' ').replace(/\s+/g,' ').trim().slice(0,200);
 if(!term)return {status:'zero_results',registry:'DK-CVR'};
 let response;
 try{
  const timeout=AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const bounded=signal?AbortSignal.any([signal,timeout]):timeout;
  const search=cookie=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/plain, */*','User-Agent':'LeadIntel register discovery',
   Origin:new URL(url).origin,Referer:new URL('/soegeresultater',url).href,'X-Requested-With':'XMLHttpRequest',...(cookie?{Cookie:cookie}:{})},body:discoveryBody(term),signal:bounded});
  response=await search('');
  if([401,403,419].includes(response.status)){const cookie=await registerSessionCookie(url,fetch,bounded);if(cookie)response=await search(cookie);}
 }catch(cause){if(signal?.aborted)throw signal.reason;return {status:'unavailable',registry:'DK-CVR',reason:cause?.name==='TimeoutError'?'no answer in time':'connection failed'};}
 // The reason travels with the outcome so a refusal is named on screen, never guessed (22 Dec 2026: the live register
 // still refused the Worker after the contract fix, and nothing said how).
 if(!response.ok)return {status:'unavailable',registry:'DK-CVR',reason:'HTTP '+response.status};
 let payload;try{payload=await response.json();}catch{return {status:'unavailable',registry:'DK-CVR',reason:'not JSON ('+String(response.headers.get('content-type')||'no type').split(';')[0].slice(0,40)+')'};}
 const list=[payload?.enheder,payload?.enhedsliste,payload?.hits,payload?.virksomheder,payload?.soegeresultater,Array.isArray(payload)?payload:null].find(Array.isArray);
 if(!list)return {status:'unavailable',registry:'DK-CVR',reason:'unexpected answer'};
 // The register's own total is the "approximate picture of the niche" the owner asked for on 3 Dec 2026.
 const totalRaw=[payload?.virksomhedTotal,payload?.antalResultater,payload?.total,payload?.totalHits,payload?.hitsTotal,payload?.antal].map(Number).find(n=>Number.isFinite(n)&&n>=0);
 const rows=[],seen=new Set();
 for(const item of list.slice(0,60)){
  // Production units, people and closed firms are not companies to approach.
  if(item?.enhedstype&&String(item.enhedstype).toLowerCase()!=='virksomhed')continue;
  if(item?.status&&!DK_ACTIVE_STATUSES.includes(String(item.status).trim().toLowerCase()))continue;
  const name=String(item?.senesteNavn||item?.virksomhedsnavn||item?.navn||item?.name||'').replace(/\s+/g,' ').trim().slice(0,180);
  const cvr=String(item?.cvr||item?.cvrnummer||item?.cvrNummer||'').replace(/\D/g,'');
  if(!name||!/^\d{8}$/.test(cvr)||seen.has(cvr))continue;
  seen.add(cvr);
  const website=(()=>{const raw=String(item?.hjemmeside||item?.website||'').trim();if(!raw)return '';try{const u=new URL(/^https?:/i.test(raw)?raw:'https://'+raw);return u.protocol==='https:'||u.protocol==='http:'?u.href:'';}catch{return '';}})();
  rows.push({name,cvr,...(website?{website}:{})});
 }
 const total=Number.isFinite(totalRaw)?Math.max(totalRaw,rows.length):rows.length;
 return rows.length?{status:'found',registry:'DK-CVR',rows:rows.slice(0,Math.max(1,Math.min(50,size))),total}:{status:'zero_results',registry:'DK-CVR',total:Number.isFinite(totalRaw)?totalRaw:0};
}
// The register's own search refuses our cloud server (HTTP 403 from datacvr.virk.dk to the Worker, measured live on
// 23 Dec 2026 after the contract fix and the cookie retry). Market research then reads CVR through apicvr.dk, the
// third-party mirror the company facts already use; the block itself is never worked around. apicvr.dk searches
// company NAMES only and returns at most 100 matches, so its count is a lower bound of the active firms whose name
// carries the word, never the register's total for the trade.
const DK_NAME_SEARCH_CAP=100;
export async function searchRegisterByName({market,text}={},{fetch=globalThis.fetch,signal,now=Date.now(),baseUrl=DK_BASE}={}){
 if(registryMarket(market)!=='DK')return {status:'unsupported'};
 const term=String(text||'').replace(/[\/"\n]/g,' ').replace(/\s+/g,' ').trim().slice(0,120);
 const via={via:'apicvr.dk',url:'https://apicvr.dk/',checkedAt:new Date(now).toISOString()};
 if(!term)return {status:'zero_results',registry:'DK-CVR',...via};
 let response;
 try{
  const timeout=AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  response=await fetch(baseUrl+'/search/company/'+encodeURIComponent(term),{headers:{Accept:'application/json','User-Agent':'LeadIntel market research'},signal:signal?AbortSignal.any([signal,timeout]):timeout});
 }catch(cause){if(signal?.aborted)throw signal.reason;return {status:'unavailable',registry:'DK-CVR',...via,reason:cause?.name==='TimeoutError'?'no answer in time':'connection failed'};}
 if(response.status===404)return {status:'zero_results',registry:'DK-CVR',...via,total:0};
 if(!response.ok)return {status:'unavailable',registry:'DK-CVR',...via,reason:'HTTP '+response.status};
 let list;try{list=await response.json();}catch{return {status:'unavailable',registry:'DK-CVR',...via,reason:'not JSON'};}
 if(!Array.isArray(list))return {status:'unavailable',registry:'DK-CVR',...via,reason:'unexpected answer'};
 const rows=[],seen=new Set();
 for(const entity of list){
  const cvr=String(entity?.vat??'').replace(/\D/g,''),name=String(entity?.name||'').replace(/\s+/g,' ').trim().slice(0,180);
  if(!/^\d{8}$/.test(cvr)||!name||seen.has(cvr)||!isActive(entity))continue;
  seen.add(cvr);rows.push({name,cvr});
 }
 const capped=list.length>=DK_NAME_SEARCH_CAP;
 return rows.length?{status:'found',registry:'DK-CVR',...via,rows,total:rows.length,lowerBound:capped,matchedOn:'name'}:{status:'zero_results',registry:'DK-CVR',...via,total:0,lowerBound:capped,matchedOn:'name'};
}
// How a found entity was tied to the company: 'number' (a CVR number printed on its own pages), 'name+domain'
// (its legal name plus the register's website or e-mail on the company's domain), 'name' (legal name only),
// or '' (a domain-only or group match). A company whose country is not established needs one of the first two.
export function registerMatchBasis(found){return found&&typeof found==='object'?SETTLED_BY.get(found)||'':'';}
export async function lookupCompanyFacts(input={},{fetch=globalThis.fetch,signal,now=Date.now(),baseUrl}={}){
 if(registryMarket(input.market)!=='DK')return {status:'unsupported'};
 return denmark(input,{fetch,signal,now,baseUrl});
}

// Registered executive management (CVR "direktion") of the company the facts lookup settled on. The name
// search returns the list empty, so the single-company record is read. Only natural persons with a known
// role, and only name, role and start date: the register also publishes directors' addresses, which are
// not taken. A group member standing in for a group name is not the company, so it reports nobody.
//
// Naming a person needs a stricter match than company facts. The entity must have been settled by a number
// printed on the company's own pages, by the one active entity with the same legal name, or by that name plus
// the company's domain; its legal name must equal the company name (a printed number can belong to a web
// agency or a parent, a shared domain to a holding company); and a registered website on another domain
// with no e-mail on the company's domain contradicts the match. Anything else is "ambiguous": nobody.
// A company under the register's advertising protection is "protected": nobody either.
const DK_MANAGEMENT_ROLES=new Map([['DIREKTØR','Direktør'],['ADM. DIR.','Administrerende direktør']]);
const DK_BOARD_ROLES=new Map([['FORMAND','Bestyrelsesformand'],['BESTYRELSESFORMAND','Bestyrelsesformand'],['BESTYRELSESMEDLEM','Bestyrelsesmedlem']]);
const NOT_A_PERSON=/(?:^|\s)(?:aps|a\/s|i\/s|k\/s|p\/s|ivs|holding|fonden|fond|boet|ukendt)(?:\s|$)|[\d|#\[\]()<>]/i;
export async function lookupCompanyManagement(input={},{fetch=globalThis.fetch,signal,now=Date.now(),baseUrl=DK_BASE}={}){
 const found=await lookupCompanyFacts(input,{fetch,signal,now,baseUrl});
 if(found.status!=='found')return {status:found.status};
 if(found.group||!['number','name','name+domain'].includes(SETTLED_BY.get(found)))return {status:'ambiguous'};
 if(signal?.aborted)throw signal.reason;
 let record;
 try{
  const timeout=AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const response=await fetch(baseUrl+'/'+found.id,{headers:{Accept:'application/json','User-Agent':'LeadIntel company facts'},signal:signal?AbortSignal.any([signal,timeout]):timeout});
  if(!response.ok)return {status:'unavailable'};
  record=await response.json();
 }catch(cause){if(signal?.aborted)throw signal.reason;return {status:'unavailable'};}
 if(!record||String(record.vat)!==found.id)return {status:'unavailable'};
 const domain=host(input.website),registered=host(record.website);
 if(!comparable(input.company)||comparable(record.name)!==comparable(input.company)||domain&&registered&&registered!==domain&&emailHost(record.email)!==domain)return {status:'ambiguous'};
 // Advertising protection ("reklamebeskyttelse"): the register's data on such a company "ikke må benyttes af
 // private juridiske enheder med henblik på direkte markedsføring". Buyers research exists for outreach, so
 // the register names nobody for a protected company; how the rule applies to a given product is a legal
 // question that code must not settle the permissive way.
 if(record.protected===true)return {status:'protected'};
 const registeredPeople=(rows,roles)=>(Array.isArray(rows)?rows:[]).slice(0,20)
  .filter(person=>person&&person.type==='PERSON'&&typeof person.name==='string'&&person.name.trim()&&!NOT_A_PERSON.test(person.name.trim().replace(/\s+/g,' ')))
  .map(person=>({name:person.name.trim().replace(/\s+/g,' '),role:roles.get(String(person.role??'').trim().toUpperCase())||'',since:/^\d{4}-\d{2}-\d{2}$/.test(person.startdate||'')?person.startdate:''}))
  .filter(person=>person.role);
 const management=[...registeredPeople(record.direktion,DK_MANAGEMENT_ROLES),...registeredPeople(record.bestyrelse,DK_BOARD_ROLES)].slice(0,8);
 // The company's own registered city (never a director's address) lets a public people search tell a short or
 // common company name from namesakes elsewhere.
 const city=String(record.city??record.cityname??'').trim().replace(/\s+/g,' ').slice(0,80);
 return {status:'found',registry:found.registry,country:found.country,id:found.id,name:found.name,active:found.active,management,source:found.source,...(city?{city}:{})};
}

// The register answer as the read source the Buyers engine understands (its register path reads
// "role | name" lines under the company heading). Register text is data: characters that carry meaning in
// that format are removed. The second heading keeps a company name such as "Transformer Service" from being
// read by the engine as a "former" section.
export function registerManagementPage(company,answer={}){
 const cell=(value,limit)=>String(value??'').replace(/[|#\[\]()<>\r\n]+/g,' ').replace(/\s+/g,' ').trim().slice(0,limit);
 const people=(Array.isArray(answer.management)?answer.management:[]).map(person=>({name:cell(person?.name,120),role:cell(person?.role,60),since:/^\d{4}-\d{2}-\d{2}$/.test(person?.since||'')?person.since:''})).filter(person=>person.name&&person.role).slice(0,8);
 return {people:people.length,markdown:['# '+cell(company,180),'','Business register: '+cell(answer.source?.name||answer.registry||'register',120)+', registration '+cell(answer.id,40)+(answer.name?' · '+cell(answer.name,180):''),'','## Registered management','',...people.map(person=>person.role+' | '+person.name+(person.since?' (since '+person.since+')':''))].join('\n')};
}
