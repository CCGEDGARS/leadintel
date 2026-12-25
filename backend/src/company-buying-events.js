// Who is buying now (Scout program, task 1; owner, 24 Dec 2026). A company's fit says whom to call, a dated event says
// when. On that day 10 of the 162 kept Danish companies had any saved buying signal, while the EU's public award notices
// named 24 of them as contract winners in six months. The award notices are official, free and need no login or AI.
//
// The companies come from the workspace's own market map, so nothing here is tied to a trade: TED is asked about those
// companies by register number and by name, not about an industry. Contract awards are read only when one of the buying
// signals chosen in the profile is about contracts, tenders or projects. A notice counts only when the winner is the
// company itself: the same register number, or the same full name in the same country where no number can be compared.
import '../../customer/evidence-policy.js';
import '../../customer/company-lists.js';
import {getCustomerState} from './customer-state.js';
import {countryDomain,keptCompanies} from './company-market-map.js';
import {ownPageEvents} from './company-own-pages.js';
import {tedPage} from './public-contract-winners.js';

const TED_SEARCH='https://api.ted.europa.eu/v3/notices/search';
const FIELDS=['publication-number','publication-date','notice-title','buyer-name','winner-name','winner-identifier','winner-country','total-value','total-value-cur','framework-agreement-lot'];
const TIMEOUT_MS=8000,PER_REQUEST=50,PAGE=250,MAX_COMPANIES=300,DAY=864e5;
export const EVENT_DAYS=180;
// A complete answer is asked again after a day, an incomplete one or one for another set of companies after ten minutes.
const FRESH_MS=DAY,RETRY_MS=10*60e3,RUN_MS=60e3,RUN_REST_MS=10e3; // nobody waits for the hourly run, so it gives the site a longer rest
// Countries whose public buyers and winners appear in TED, as the codes TED prints.
const TED_COUNTRY={at:'AUT',be:'BEL',bg:'BGR',hr:'HRV',cy:'CYP',cz:'CZE',dk:'DNK',ee:'EST',fi:'FIN',fr:'FRA',de:'DEU',gr:'GRC',hu:'HUN',ie:'IRL',it:'ITA',lv:'LVA',lt:'LTU',lu:'LUX',mt:'MLT',nl:'NLD',pl:'POL',pt:'PRT',ro:'ROU',sk:'SVK',si:'SVN',es:'ESP',se:'SWE',no:'NOR',is:'ISL',li:'LIE',ch:'CHE'};
const LEGAL_FORMS=new Set('a/s aps i/s k/s p/s ivs as asa ab abp hb kb oy oyj ky gmbh mbh ag kg kgaa ohg gbr ug se bv nv vof sa sas sarl srl spa sl sia uab ou oü ltd limited llc plc inc sp zoo spzoo sro as. aktieselskab anpartsselskab aktiebolag aktiengesellschaft osakeyhtiö co'.split(' '));
const PRINTED_FORMS=new Set([...LEGAL_FORMS].map(form=>form.replace(/[./]/g,'')));
const sql=(env,q,...v)=>env.DB.prepare(q).bind(...v);
const parse=(v,f=null)=>{try{return JSON.parse(v);}catch{return f;}};
const clean=(v,max=200)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,max);
const flat=v=>v==null?[]:Array.isArray(v)?v.flatMap(flat):typeof v==='object'?Object.values(v).flatMap(flat):[clean(v,300)].filter(Boolean);
const text=v=>clean(v&&typeof v==='object'&&!Array.isArray(v)?flat(v.eng??Object.values(v)[0])[0]:flat(v)[0],300);

// "ARKIL A/S", "Arkil" and "Arkil Aktieselskab" are one name; "Arkil Fundering A/S" is another company.
export function nameKey(name){
 const words=clean(name).toLowerCase().normalize('NFC').replace(/\(.*?\)/g,' ').split(/[\s,]+/).map(w=>w.replace(/\.$/,'')).filter(Boolean);
 while(words.length>1&&(LEGAL_FORMS.has(words.at(-1).replace(/\./g,''))||words.at(-1)==='&'))words.pop();
 return words.join('').replace(/[^\p{L}\p{N}]+/gu,'');
}
// The legal forms a name prints, one word per form: a KG and a GmbH of the same name are two companies.
const FORM_WORDS={aktieselskab:'as',anpartsselskab:'aps',aktiebolag:'ab',aktiengesellschaft:'ag',osakeyhtiö:'oy',limited:'ltd',mbh:'gmbh',spzoo:'zoo',asa:'as',abp:'ab',oyj:'oy'};
function legalForms(name){
 const words=clean(name).toLowerCase().normalize('NFC').replace(/\(.*?\)/g,' ').split(/[\s,]+/).map(w=>w.replace(/[./]/g,'')).filter(Boolean),forms=new Set();
 while(words.length>1&&(LEGAL_FORMS.has(words.at(-1))||PRINTED_FORMS.has(words.at(-1))||words.at(-1)==='&')){const word=words.pop();if(word!=='&'&&word!=='co')forms.add(FORM_WORDS[word]||word);}
 return forms;
}
// A name of up to four letters belongs to many companies ("SAM KG" and "SAM GmbH"), so there the form must be the same too.
export function sameCompanyName(ours,theirs){
 const key=nameKey(ours);if(!key||key!==nameKey(theirs))return false;
 const a=legalForms(ours),b=legalForms(theirs);
 return a.size&&b.size?[...a].some(form=>b.has(form)):key.length>4;
}
const registerId=register=>{const id=String(register||'').split(':').slice(1).join(':').replace(/[\s.-]/g,'').toUpperCase();return /^[A-Z0-9]{6,15}$/.test(id)&&/\d{5}/.test(id)?id:'';};
const plainId=(value,country)=>{const id=String(value||'').replace(/[^A-Za-z0-9]/g,'').toUpperCase();return country&&id.startsWith(country)?id.slice(country.length):id;};
const searchName=name=>clean(name).replace(/["\\()~*?]+/g,' ').replace(/\s+/g,' ').trim();

export function awardQuery(companies,{country,alpha3,since}){
 const ids=[...new Set(companies.map(c=>registerId(c.register)).filter(Boolean))],names=[...new Set(companies.filter(c=>!registerId(c.register)&&nameKey(c.company).length>=3).map(c=>searchName(c.company).split(' ')).map(words=>{while(words.length>1&&(words.at(-1)==='&'||LEGAL_FORMS.has(words.at(-1).toLowerCase().replace(/\.$/,''))))words.pop();return words.join(' ');}))];
 const who=[...(ids.length?['winner-identifier IN ('+ids.flatMap(id=>[id,country+id]).join(' ')+')']:[]),
  // By name only winners of the country count, so only those are asked for: a short name alone fills a page of answers.
  ...(names.length?['(('+names.map(name=>'winner-name~("'+name+'")').join(' OR ')+') AND winner-country='+alpha3+')']:[])];
 return who.length?'('+who.join(' OR ')+') AND form-type=result AND publication-date>='+since.replace(/-/g,''):'';
}
// The events a page of notices holds for these companies. Pure.
export function awardEvents(notices,companies,{country,alpha3}){
 const byId=new Map(),byName=new Map(),events=new Map();
 for(const c of companies){const id=registerId(c.register);if(id)byId.set(id,[...(byId.get(id)||[]),c]);else{const key=nameKey(c.company);if(key.length>=3)byName.set(key,[...(byName.get(key)||[]),c]);}}
 for(const n of notices||[]){
  const number=clean(n?.['publication-number'],40),date=clean(n?.['publication-date'],30).slice(0,10);
  if(!/^\d+-\d{4}$/.test(number)||!/^\d{4}-\d\d-\d\d$/.test(date))continue;
  const winners=[...new Map(flat(n['winner-name']).map(name=>[nameKey(name),name])).entries()].filter(([key])=>key),countries=flat(n['winner-country']);
  const hits=new Map();
  for(const id of flat(n['winner-identifier']))for(const c of byId.get(plainId(id,country))||[])hits.set(c.domain,'register');
  // The notice does not say which winner is from where, so a name counts only when every winner is from the country.
  if(countries.length&&countries.every(code=>code===alpha3))for(const name of flat(n['winner-name']))for(const c of byName.get(nameKey(name))||[])if(!hits.has(c.domain)&&sameCompanyName(c.company,name))hits.set(c.domain,'name');
  if(!hits.size)continue;
  const value=Number(flat(n['total-value'])[0]),framework=flat(n['framework-agreement-lot']).some(v=>v!=='none');
  const event={kind:'contract_award',date,title:text(n['notice-title']),buyer:text(n['buyer-name']),winners:Math.max(1,winners.length),url:'https://ted.europa.eu/en/notice/-/detail/'+number,
   ...(value>0?{value,currency:clean(flat(n['total-value-cur'])[0],3)}:{}),...(framework?{framework:true}:{})};
  for(const [domain,match] of hits)events.set(domain,[...(events.get(domain)||[]),{...event,match}]);
 }
 // One purchase is published again for every new round: the newest notice of the same buyer and title stands for all.
 const out={};
 for(const [domain,list] of events){const seen=new Set();out[domain]=list.sort((a,b)=>b.date.localeCompare(a.date)).filter(e=>{const key=e.buyer+'|'+e.title;if(seen.has(key))return false;seen.add(key);return true;}).slice(0,3);}
 return out;
}
const wait=ms=>new Promise(done=>setTimeout(done,ms));
async function readAwards(companies,{market,now,fetch,url=TED_SEARCH,pause=wait,rest=1500}){
 const country=countryDomain(market).toUpperCase(),alpha3=TED_COUNTRY[country.toLowerCase()];
 if(!alpha3)return {status:'unsupported',events:{}};
 const since=new Date(now-EVENT_DAYS*DAY).toISOString().slice(0,10),parts=[];
 for(let i=0;i<companies.length;i+=PER_REQUEST){const query=awardQuery(companies.slice(i,i+PER_REQUEST),{country,alpha3,since});if(query)parts.push(query);}
 let failed=0,cut=false,problem='';const notices=new Map();
 // One request after the other: of three sent at the same moment the site refused one to three, others each time (live,
 // 24 Dec 2026). A refused one is asked again after the wait the site names, and what is still missing once more at the end.
 const ask=async(query,last)=>{
  try{
   const payload=await tedPage({query:query+' SORT BY publication-number DESC',fields:FIELDS,limit:PAGE,page:1,paginationMode:'PAGE_NUMBER'},{fetch,url,signal:AbortSignal.timeout(TIMEOUT_MS),pause});
   if(Number(payload.totalNoticeCount)>payload.notices.length)cut=true;
   for(const n of payload.notices)notices.set(String(n?.['publication-number']),n);
   return true;
  }catch(error){problem=clean(error?.message||error,240);if(last){failed++;console.warn('[buying-events] TED not read',problem);}return false;}
 };
 let silent=true;const again=[];
 // Two silent requests in a row and no answer yet: nobody is kept waiting for the rest.
 for(const query of parts)if(silent&&again.length>1||!await ask(query))again.push(query);else silent=false;
 if(again.length)await pause(rest);
 // When nothing was answered the site is down: one more try is enough to know.
 for(const query of again){if(silent&&failed){failed++;continue;}if(await ask(query,true))silent=false;}
 return {status:parts.length&&failed===parts.length?'unreachable':failed||cut?'partial':'checked',events:awardEvents([...notices.values()],companies,{country,alpha3}),...(failed?{problem}:cut?{problem:'more notices than one page'}:{})};
}
// Another number when the matching changes: saved answers are then asked for again when the page is opened.
const MATCHING='2:';
const hash=v=>{let h=2166136261;for(const ch of v)h=Math.imul(h^ch.codePointAt(0),16777619)>>>0;return h.toString(36);};
async function savedAwards(env,workspaceId,market,companies,options){
 const now=options.now,key=MATCHING+hash(companies.map(c=>c.domain+c.register+c.company).sort().join('|'));
 const saved=parse((await sql(env,'SELECT row_json FROM company_buying_events WHERE workspace_id=? AND market=?',workspaceId,market).first())?.row_json);
 const old=saved?.status==='not_selected'?null:saved,age=old?now-Date.parse(old.triedAt||old.checkedAt):Infinity;
 if(old&&age<(old.status==='checked'&&old.key===key?FRESH_MS:RETRY_MS))return old;
 const found=await readAwards(companies,{market,...options});
 if(found.status==='unsupported')return found;
 // An unanswered check never replaces what an earlier one found; the page says how old that is.
 // It is written down with the reason: the first live run (25 Dec 2026) got no answer and left no trace of why.
 const at=new Date(now).toISOString(),problem=found.problem?{problem:found.problem}:{};
 const row=found.status==='unreachable'?{...(old||{events:{}}),status:'unreachable',triedAt:at,...problem}:{status:found.status,checkedAt:at,key,events:found.events,...problem};
 try{await sql(env,`INSERT INTO company_buying_events(workspace_id,market,row_json) VALUES(?,?,?)
  ON CONFLICT(workspace_id,market) DO UPDATE SET row_json=excluded.row_json,updated_at=CURRENT_TIMESTAMP`,workspaceId,market,JSON.stringify(row)).run();}
 catch(error){console.warn('[buying-events] not saved',clean(error?.message||error,200));return {...row,saved:false};}
 return row;
}

// Every hour: the award notices of kept companies are asked for again once a day (an incomplete answer every hour), so
// it is ready before anyone opens the page. Only workspaces that built or opened a list in the last 45 days, and only where a signal of the
// profile is about contracts; the others get a note, so their profile is read once a day and not every hour.
export async function runBuyingEvents(env,{now=Date.now(),fetch=globalThis.fetch,url,limit=20,pause}={}){
 const at=new Date(now).toISOString(),started=Date.now(),count={};
 const due=(await sql(env,`SELECT DISTINCT m.workspace_id,m.market FROM company_market_map m LEFT JOIN company_buying_events b ON b.workspace_id=m.workspace_id AND b.market=m.market
  WHERE m.state='graded' AND m.score>=80 AND (b.updated_at IS NULL OR datetime(b.updated_at)<=datetime(?1,'-1 day') OR json_extract(b.row_json,'$.status') IN ('partial','unreachable')) AND EXISTS(SELECT 1 FROM company_lists l WHERE l.workspace_id=m.workspace_id AND l.updated_at>=datetime(?1,'-45 days'))
  ORDER BY b.updated_at IS NOT NULL,b.updated_at,m.workspace_id,m.market`,at).all()).results||[],covered=due.filter(d=>TED_COUNTRY[countryDomain(d.market)]).slice(0,limit),signals=new Map();
 for(const {workspace_id:workspaceId,market} of covered){
  if(Date.now()-started>RUN_MS)break;
  let status='failed';
  try{
   if(!signals.has(workspaceId))signals.set(workspaceId,globalThis.LeadIntelCompanyLists.options((await getCustomerState(env,workspaceId)).payload?.main||{}).signals||[]);
   if(wantsContracts(signals.get(workspaceId))){const row=await savedAwards(env,workspaceId,market,await keptCompanies(env,workspaceId,market,{limit:MAX_COMPANIES}),{now,fetch,url,pause,rest:RUN_REST_MS});status=row.saved===false?'failed':row.status;}
   else{status='not_selected';await sql(env,`INSERT INTO company_buying_events(workspace_id,market,row_json,updated_at) VALUES(?,?,?,?)
    ON CONFLICT(workspace_id,market) DO UPDATE SET updated_at=excluded.updated_at`,workspaceId,market,JSON.stringify({status,checkedAt:at,events:{}}),at).run();}
  }catch(error){console.warn('[buying-events] hourly check',clean(error?.message||error,200));}
  count[status]=(count[status]||0)+1;
 }
 return {status:count.partial||count.unreachable?'partial':'completed',due:covered.length,...count};
}

// Saved list signals carry dates as the pages printed them ("20. november 2026", "09.12.2026", "01-12-2026").
export const eventDate=value=>globalThis.LeadIntelEvidencePolicy.parseDate(String(value||'').replace(/\b(\d{1,2})-(\d{1,2})-((?:19|20)\d{2})\b/,'$1.$2.$3'));
const ABOUT_CONTRACTS=/tender|procurement|contract|project|award|iepirk|закуп|тендер/i;
export const wantsContracts=signals=>(signals||[]).some(s=>ABOUT_CONTRACTS.test(`${s?.name||''} ${[s?.keywords].flat().join(' ')}`));
// The strength (1 to 10) the customer gave the signal a contract win answers to: the strongest one about contracts or
// tenders, or, when none is, the strongest one about projects.
const ABOUT_AWARDS=/tender|procurement|contract|award|iepirk|закуп|тендер/i;
export function contractStrength(signals){
 const about=(signals||[]).filter(s=>wantsContracts([s])),named=about.filter(s=>ABOUT_AWARDS.test(`${s?.name||''} ${[s?.keywords].flat().join(' ')}`));
 return Math.max(0,...(named.length?named:about).map(s=>Number(s.weight)||10));
}
const freshness=days=>days<=30?1:days<=90?.8:.5;
// What one event is worth: the strength set for its signal, how fresh it is, and how sure the fact is. A public award and
// a line on the company's own page are facts; an event the AI read has the grade it gave; a place on a framework is no
// order yet. No kind of event is worth more than another by itself (owner, 25 Dec 2026): the settings decide that.
const worth=(e,now)=>(Number(e.weight)||10)/10*freshness(Math.max(0,(now-Date.parse(e.date))/DAY))*(e.kind==='contract_award'?(e.framework?.6:1):Math.min(100,e.strength||0)/100);
// A company is as hot as its strongest event; a second kind of event adds to it.
export function heat(events,now){
 const best={};
 for(const e of events)best[e.kind]=Math.max(best[e.kind]||0,worth(e,now));
 const [first=0,...rest]=Object.values(best).sort((a,b)=>b-a);
 return Math.round(100*(first+.3*rest.reduce((a,b)=>a+b,0)));
}

// The ten kept companies whose dated events weigh most by the strengths in the profile, each with its fact and source.
export async function buyingNow(env,workspaceId,market,{minimumScore=80,signals=[],now=Date.now(),fetch=globalThis.fetch,url}={}){
 const key=clean(market,90).toLowerCase(),companies=await keptCompanies(env,workspaceId,key,{minimumScore,limit:MAX_COMPANIES});
 const contracts=!companies.length?{status:'no_companies'}:wantsContracts(signals)?await savedAwards(env,workspaceId,key,companies,{now,fetch,url}):{status:'not_selected'};
 const wanted=new Map(signals.map(s=>[String(s.id),s])),won=contractStrength(signals),events=new Map(companies.map(c=>[c.domain,(contracts.events?.[c.domain]||[]).map(e=>({...e,weight:won}))]));
 const signalled=companies.filter(c=>c.signals.some(s=>wanted.has(s.id))).slice(0,90);
 if(signalled.length){
  const saved=await sql(env,`SELECT domain,json_extract(result_json,'$.signalMatches') matches FROM company_list_evidence WHERE workspace_id=? AND domain IN (${signalled.map(()=>'?').join(',')})`,workspaceId,...signalled.map(c=>c.domain)).all();
  for(const r of saved.results||[])for(const m of parse(r.matches,[])||[]){
   const id=String(m?.signalId||m?.id||''),date=eventDate(m?.date),quote=clean(m?.quote,300),link=/^https:\/\//i.test(m?.url||'')?String(m.url).slice(0,400):'',list=events.get(r.domain);
   if(!list||!wanted.has(id)||!date||!quote||!link||list.some(e=>e.quote===quote))continue;
   list.push({kind:'signal:'+id,name:clean(m.name||wanted.get(id).name,120),date,quote,url:link,strength:Number(m.score)||0,weight:Number(wanted.get(id).weight)||10});
  }
 }
 // What the companies say on their own job and news pages, read once a week by the hourly run.
 const pages=companies.length?(await sql(env,`SELECT domain,row_json FROM company_own_pages WHERE workspace_id=? AND domain IN (SELECT value FROM json_each(?))`,workspaceId,JSON.stringify(companies.map(c=>c.domain))).all()).results||[]:[];
 const names=new Map(companies.map(c=>[c.domain,c.company]));
 for(const p of pages){const list=events.get(p.domain);for(const e of ownPageEvents(parse(p.row_json),signals,names.get(p.domain)))if(!list.some(old=>old.quote===e.quote))list.push(e);}
 const from=new Date(now-EVENT_DAYS*DAY).toISOString().slice(0,10),today=new Date(now).toISOString().slice(0,10),rows=[],taken=new Set();
 for(const c of companies){
  const list=events.get(c.domain).filter(e=>e.date>=from&&e.date<=today).sort((a,b)=>worth(b,now)-worth(a,now)||b.date.localeCompare(a.date));
  if(!list.length)continue;
  // One company under two web addresses is called once.
  const same=nameKey(c.company)+'|'+list[0].url;if(taken.has(same))continue;taken.add(same);
  rows.push({domain:c.domain,company:c.company||c.domain,score:c.score,heat:heat(list,now),events:list.slice(0,3).map(({strength,...e})=>e)});
 }
 rows.sort((a,b)=>b.heat-a.heat||b.events[0].date.localeCompare(a.events[0].date)||b.score-a.score||a.domain.localeCompare(b.domain));
 return {market:key,days:EVENT_DAYS,kept:companies.length,withEvent:rows.length,pagesChecked:pages.length,contracts:{status:contracts.status,...(contracts.checkedAt?{checkedAt:contracts.checkedAt}:{})},companies:rows.slice(0,10)};
}
