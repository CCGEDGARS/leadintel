// The market map: one row per company site per workspace and country, built from what company lists
// already saw, graded and refused. A list is a view of one run; the map is what the workspace knows.
// Workspace data only: a row is written under the workspace that ran the list and read only by it.
import {marketNames} from './search-places.js';
import {printedManagers} from './company-staff-pages.js';
import {accountsOf} from './company-accounts.js';
const sql=(env,q,...v)=>env.DB.prepare(q).bind(...v);
const parse=(v,f={})=>{try{return JSON.parse(v);}catch{return f;}};
const host=value=>{try{return new URL(/^https?:\/\//i.test(String(value))?String(value):'https://'+value).hostname.replace(/^www\./,'').toLowerCase();}catch{return '';}};
export const OFFERED=500;
const RANK={seen:0,read:1,graded:3,refused:2};
// A refusal that says "the proof was not in the right form" or "the page could not be read" is worth one more try
// when the code that reads or checks improves. A refusal about the company itself (closed, wrong kind, duplicate) is not.
// The register named a company that is held already, in the same list or by an earlier one, under another web address.
const SECOND_ADDRESS=['same_register_entry','known_register_entry'];
const RETRY=/(?:_page_not_read|_quote_not_on_page|_not_in_quote|_label_missing|_quote_too_short|_contact_only)$|^(?:identity_not_named|company_or_website_missing|unreadable_page|register_unavailable)/;
// The last words: refused because the register gave no entry, saved without a check until 24 Dec 2026 (its outage that day).
const UNREAD=/no readable evidence|could not be read|unreadable|Industry not checked without a register entry/i;
const UNDER=/^Reviewed score (\d{1,3}) is below the required (\d{1,3})\./;
export const retryWorthy=review=>review?.check?RETRY.test(review.check):UNREAD.test(String(review?.reason||''));
// The way a company's grade is settled. 2 since 24 Dec 2026: a company in a group the profile names, doing its work, is at
// 80 (customer/company-lists.js namedSegment). Grades from before carry no number and are measured once more.
export const GRADE_RULE=2;
// The customer definitions a grade was given for: the same profile with another text is another question.
const definitionKey=criteria=>{let h=2166136261;for(const ch of (criteria?.profiles||[]).map(p=>String(p?.id||'')+'='+String(p?.description||'').replace(/\s+/g,' ').trim()).sort().join('|'))h=Math.imul(h^ch.codePointAt(0),16777619)>>>0;return h.toString(36);};
const sameProfiles=(criteria,row)=>{const wanted=new Set((criteria?.profiles||[]).map(p=>p?.id).filter(Boolean)),ids=String(row.profiles||'').split('+').filter(Boolean);return wanted.size?ids.some(id=>wanted.has(id)):!ids.length;};
export const profileKey=criteria=>(criteria?.profiles||[]).map(p=>p?.id).filter(Boolean).sort().join('+');

// The signals a kept company was graded with: compact results carry `signals`, full ones `signalMatches`. Id and
// strength only, for the order of the ranked view; the quotes are read from the saved evidence.
const signalsOf=result=>{const all=(result.signals||(result.signalMatches||[]).map(m=>({id:m?.signalId,score:m?.score}))).filter(m=>m?.id).slice(0,6).map(m=>({id:String(m.id).slice(0,120),score:Number(m.score)||0}));return all.length?{signals:all}:{};};
// The rows one list contributes. Pure: the same list always gives the same rows.
// A list that covers several countries gives none, since its compact results do not say which country each company is in.
export function marketMapRows(listId,criteria,state){
 const markets=(criteria?.markets||[]).map(m=>String(m||'').trim().toLowerCase()).filter(Boolean);
 if(markets.length!==1||criteria?.kind==='search_snapshot')return [];
 const market=markets[0],profiles=profileKey(criteria),definition=definitionKey(criteria),rows=new Map();
 // A kept company carries no time of its own in a list's compact results. Without one every refusal that was "about
 // the company itself" counted as newer than the keep, in whatever list it stood: on 24 Dec 2026 the map showed 53
 // kept companies where the lists held 72, Nordstern (kept by eight lists) among the refused. A keep is as new as its list's last check.
 const listAt=(state?.reviews||[]).reduce((max,r)=>String(r?.at||'')>max?String(r.at):max,String(state?.slice?.at||''));
 const rank=row=>RANK[row.state]-(row.below?0.5:0);
 const asked=new Set(state?.regrade||[]);
 const put=(domain,row)=>{if(!domain)return;if(asked.has(domain)&&row.state==='refused')row={...row,regraded:row.at||listAt};const old=rows.get(domain);if(!old||rank(row)>rank(old)||(rank(row)===rank(old)&&String(row.at||'')>=String(old.at||'')))rows.set(domain,{...row,domain,market});};
 for(const url of state?.seen||[])put(host(url),{state:'seen',at:''});
 for(const review of state?.reviews||[]){
  // A second web address of a company already held is settled: no later list reads it as a site nobody looked at.
  if(review?.url&&SECOND_ADDRESS.includes(review.check)){put(host(review.url),{state:'refused',at:review.at||'',company:String(review.company||'').slice(0,160),check:review.check,retry:false,profiles,listId});continue;}
  if(!review?.url||review.status==='resolved'||review.check==='reused_list_page'||review.check==='listed_companies')continue;
  // Asked again and stopped before the answer: nothing was decided about the company. A paused list wrote Trio Stål and
  // Ravnsgaard, both graded 78 before, down as refused (24 Dec 2026). A finished recheck adds a review of its own.
  if(review.check==='optional_event_grade')continue;
  // A company that passed every proof check and the review, and was graded under the list's minimum, was only
  // written down as rejected: 230 times in the Danish lists by 24 Dec 2026 (LPM Production 78, VL Staal 78,
  // Munck 79). It is a checked company with a score, and the ranked view shows it after those at the minimum.
  // `below` holds the minimum it was measured against. Its quote and buying signals come with the refusal (`proof`);
  // refusals written before that was kept have none, and the view says so.
  const under=!review.check&&review.status==='rejected'&&UNDER.exec(String(review.reason||''));
  if(under&&Number(under[1])<=100){put(host(review.url),{state:'graded',at:review.at||'',score:Number(under[1]),below:Number(under[2]),company:String(review.company||'').slice(0,160),...(review.proof?.fit?.quote?{fit:review.proof.fit}:{}),...(review.proof?.signals?.length?{signals:review.proof.signals}:{}),...(review.proof?.rule?{rule:review.proof.rule,definition}:{}),profiles,listId});continue;}
  put(host(review.url),{state:'refused',at:review.at||'',company:String(review.company||'').slice(0,160),check:String(review.check||'').slice(0,60),retry:retryWorthy(review),...(review.backupReader==='no_credits'?{noCredits:true}:{}),...(review.status==='needs_evidence'?{undecided:true}:{}),profiles,listId});
 }
 for(const result of state?.results||[]){
  const domain=result?.domain||host(result?.website);if(!domain)continue;
  const register=result.registerKey||(result.register?.id?`${result.register.registry||''}:${result.register.id}`:'')||(result.target?.register?.id?`${result.target.register.registry||''}:${result.target.register.id}`:'');
  put(domain,{state:'graded',at:result.checkedAt||listAt,score:Number.isFinite(Number(result.score))?Math.round(Number(result.score)):null,company:String(result.company||'').slice(0,160),...(register?{register}:{}),...signalsOf(result),profiles,listId});
 }
 return [...rows.values()];
}

// Which row stands when two lists know the same company. A keep stands over a "try again" refusal, whenever it came.
// A refusal about the company itself that is newer than the keep replaces it. Otherwise the further state wins, then the newer.
export function strongerRow(old,next){
 if(!old)return next;
 const hard=row=>row.state==='refused'&&!row.retry,newer=String(next.at||'')>=String(old.at||'');
 // A kept company stands over a later grade under some list's minimum: the keep has its proof, the other has none.
 if(old.state==='graded'&&next.state==='graded'&&Boolean(old.below)!==Boolean(next.below))return old.below?next:old;
 if(old.state==='graded'&&hard(next))return newer?next:old;
 if(next.state==='graded'&&hard(old))return newer?next:old;
 if(RANK[next.state]!==RANK[old.state])return RANK[next.state]>RANK[old.state]?next:old;
 return newer?next:old;
}

const stored=row=>{const {domain,market,state,score,...rest}=row;return JSON.stringify(rest);};
const restore=r=>({...parse(r.row_json),domain:r.domain,market:r.market,state:r.state,score:r.score});

// Writes one list's rows into the workspace's map. Never throws: the map is a by-product, and a full store or a
// missing table must not fail the list that was just finished. Returns how many rows changed.
export async function recordMarketMap(env,workspaceId,listId,criteria,state,{history=false}={}){
 try{
  const rows=marketMapRows(listId,criteria,state);if(!workspaceId||!rows.length)return 0;
  const market=rows[0].market,known=new Map();
  for(let i=0;i<rows.length;i+=80){
   const part=rows.slice(i,i+80).map(r=>r.domain);
   const found=await sql(env,`SELECT market,domain,state,score,row_json FROM company_market_map WHERE workspace_id=? AND market=? AND domain IN (${part.map(()=>'?').join(',')})`,workspaceId,market,...part).all();
   for(const r of found.results||[])known.set(r.domain,restore(r));
  }
  // Rows go in multi-row statements of 16 (D1 allows 100 bound values a statement), so a list with 200 sites costs a handful of round trips.
  const writes=[];
  for(const found of rows){
   // A company read again for its grade alone has its proof already. An answer that asks for more evidence decides nothing,
   // so the grade stays; only a real rejection or a newer grade replaces it.
   const {undecided,...row}=found,old=known.get(row.domain),best=old?.below&&row.regraded&&undecided?old:strongerRow(old,row);
   if(old&&best===old&&!(row.regraded&&old.below&&!old.regraded))continue;
   // Read again for its grade and not graded: the old grade stays, and no later list pays for the same answer.
   if(old&&best===old){const {domain,market:_,state,score,...rest}=old;writes.push([workspaceId,market,domain,state,score??null,JSON.stringify({...rest,regraded:row.regraded})]);continue;}
   const first=old?.first||row.at||new Date().toISOString();
   // The free re-read of a kept company's proof stays with it when a list repeats the keep.
   const recheck=old?.recheck&&old.state==='graded'&&row.state==='graded'?{recheck:old.recheck}:{};
   // A refused company that was given its second try keeps the mark, so no later list tries it a third time.
   // A company that a later list found by itself and refused again has had its second try too: the earlier refusal
   // is the first. Not while the map is filled from old lists: those refusals came from older readers and checks,
   // and the companies behind them are still owed their second try.
   const again=!history&&old?.state==='refused'&&row.state==='refused'&&old.listId&&row.listId&&old.listId!==row.listId&&String(row.at||'')>String(old.at||'')&&old.at;
   // A page left unread because the backup reader was out of credits was not tried: it keeps its second try, once. A
   // second such refusal counts, or a site only that reader opens would come back in every list after the plan ends.
   const retried=row.state!=='refused'||row.noCredits&&!old?.noCredits?{}:old?.retried?{retried:old.retried}:again?{retried:old.at}:{};
   // Who first gave the site (Apollo, the search engine, an offered list) stays with it through every later state. On
   // 26 Dec 2026 a paid list rewrote 60 such rows without it, judged or not, and the kept companies could no longer be
   // counted per source.
   const source={...(old?.offered?{offered:old.offered}:{}),...(old?.via?{via:old.via}:{})};
   writes.push([workspaceId,market,row.domain,row.state,row.score??null,stored({...row,...recheck,...retried,...source,first})]);
  }
  for(let i=0;i<writes.length;i+=16){
   const part=writes.slice(i,i+16);
   await sql(env,`INSERT INTO company_market_map(workspace_id,market,domain,state,score,row_json) VALUES ${part.map(()=>'(?,?,?,?,?,?)').join(',')}
    ON CONFLICT(workspace_id,market,domain) DO UPDATE SET state=excluded.state,score=excluded.score,row_json=excluded.row_json,updated_at=CURRENT_TIMESTAMP`,...part.flat()).run();
  }
  return writes.length;
 }catch(error){
  console.warn('[market-map] not recorded',String(error?.message||error).slice(0,200));
  return 0;
 }
}

// Companies kept by lists without size or industry targets were written without their register entry until 24 Dec 2026.
// Their saved proof holds it. Runs once per workspace (version 5). Only an entry that is the company's own is used.
async function fillRegisters(env,workspaceId){
 if(await sql(env,"SELECT 1 one FROM company_market_map WHERE workspace_id=? AND json_extract(row_json,'$.v')>=5 LIMIT 1",workspaceId).first())return;
 const own=`SELECT CASE WHEN json_extract(e.result_json,'$.target.register.id') IS NOT NULL THEN json_extract(e.result_json,'$.target.register.registry')||':'||json_extract(e.result_json,'$.target.register.id')
   ELSE json_extract(e.result_json,'$.register.registry')||':'||json_extract(e.result_json,'$.register.id') END
  FROM company_list_evidence e WHERE e.workspace_id=company_market_map.workspace_id AND e.domain=company_market_map.domain
   AND (json_extract(e.result_json,'$.target.register.id') IS NOT NULL OR (json_extract(e.result_json,'$.register.id') IS NOT NULL AND json_extract(e.result_json,'$.register.ownerConfirmed')=1))
  ORDER BY json_extract(e.result_json,'$.checkedAt') DESC LIMIT 1`;
 await sql(env,`UPDATE company_market_map SET row_json=json_set(row_json,'$.register',(${own})) WHERE workspace_id=? AND state='graded' AND COALESCE(json_extract(row_json,'$.register'),'')='' AND (${own}) IS NOT NULL`,workspaceId).run();
 await sql(env,"UPDATE company_market_map SET row_json=json_set(row_json,'$.v',5) WHERE rowid=(SELECT rowid FROM company_market_map WHERE workspace_id=? AND json_extract(row_json,'$.v')>=4 ORDER BY domain LIMIT 1)",workspaceId).run();
}

// Fills the map from the lists a workspace already holds, oldest first, a few at a time so no single read is large.
// Runs once per workspace: after it, every finished list writes its own rows.
export async function backfillMarketMap(env,workspaceId,{page=4,limit=60}={}){
 try{
  // Version 2 (24 Dec 2026): maps filled before kept companies carried their list's time are filled once more.
  // Version 3 (24 Dec 2026): once more, for the companies graded under a list's minimum.
  // Version 4 (24 Dec 2026): once more, for the companies refused while the business register was silent.
  const done=await sql(env,"SELECT 1 one FROM company_market_map WHERE workspace_id=? AND json_extract(row_json,'$.v')>=4 LIMIT 1",workspaceId).first();
  if(done){await fillRegisters(env,workspaceId);return {lists:0,rows:0,skipped:true};}
  let lists=0,rows=0;
  for(let offset=0;offset<limit;offset+=page){
   const batch=await sql(env,'SELECT id,input_json,state_json FROM company_lists WHERE workspace_id=? ORDER BY created_at ASC,id ASC LIMIT ? OFFSET ?',workspaceId,page,offset).all();
   const found=batch.results||[];
   for(const r of found){lists++;rows+=await recordMarketMap(env,workspaceId,r.id,parse(r.input_json),parse(r.state_json),{history:true});}
   if(found.length<page)break;
  }
  await sql(env,"UPDATE company_market_map SET row_json=json_set(row_json,'$.v',4) WHERE rowid=(SELECT rowid FROM company_market_map WHERE workspace_id=? ORDER BY domain LIMIT 1)",workspaceId).run();
  await fillRegisters(env,workspaceId);
  return {lists,rows,skipped:false};
 }catch(error){
  console.warn('[market-map] backfill failed',String(error?.message||error).slice(0,200));
  return {lists:0,rows:0,skipped:true};
 }
}

export async function marketMapSummary(env,workspaceId,market){
 const found=await sql(env,'SELECT state,COUNT(*) n FROM company_market_map WHERE workspace_id=? AND market=? GROUP BY state',workspaceId,String(market||'').trim().toLowerCase()).all();
 const out={seen:0,read:0,graded:0,refused:0};for(const r of found.results||[])out[r.state]=r.n;return out;
}

// Proof gets old. A kept company's quotes were true on the day its page was read; before an old keep is shown
// again its proof page is read once more by the direct reader (no AI, no paid reader) and the register is asked
// whether the company still exists. A quote is never changed or replaced here: it is on the page today or it is not.
// A page that refuses or cannot be opened is not read another way; the row then says its proof was not re-read.
const proofUrl=value=>{try{const u=new URL(String(value));return /^https?:$/.test(u.protocol)?u.href:'';}catch{return '';}};
export function proofParts(evidence){
 const parts=[];
 const add=(part,e)=>{const url=proofUrl(e?.url),quote=String(e?.quote||'').trim();if(url&&quote)parts.push({part,url,quote});};
 add('identity',evidence?.identity);add('location',evidence?.locationEvidence);add('commercial',evidence?.commercialFit);
 for(const [i,m] of (Array.isArray(evidence?.profileMatches)?evidence.profileMatches:[]).entries())add('profile '+(m?.profileId||i+1),m?.evidence||m);
 return parts;
}
export async function recheckProof(evidence,{read,registry,contains,market='',now=()=>new Date().toISOString()}){
 const parts=proofParts(evidence),pages=new Map(),unread=[];
 for(const url of [...new Set(parts.map(p=>p.url))].slice(0,4)){
  try{const raw=await read(url),p=raw?.data||raw||{},text=String(p.markdown||p.description||p.text||'');if(text.trim().length<40)throw new Error('empty');pages.set(url,text);}
  catch{unread.push(url);}
 }
 const checked=parts.filter(p=>pages.has(p.url)),missing=checked.filter(p=>!contains(pages.get(p.url),p.quote)).map(p=>p.part);
 let facts=null;
 try{facts=await registry({market,company:evidence?.company,website:evidence?.website,pages:[...pages].map(([url,text])=>({url,text}))});}catch{facts={status:'unavailable'};}
 const closed=facts?.status==='found'&&facts.active===false&&facts.ownerConfirmed===true;
 const register=closed?'closed':facts?.status==='found'?(facts.ownerConfirmed===true?'active':'found_unconfirmed'):['not_found','ambiguous'].includes(facts?.status)?facts.status:'unavailable';
 const verdict=closed?'closed':!parts.length?'no_proof':missing.length?'changed':checked.length<parts.length?'unread':'proven';
 return {at:now(),verdict,quotes:parts.length,held:checked.length-missing.length,missing,unread:unread.length,register,...(closed?{registerLabel:String(facts.statusLabel||'not active').slice(0,80)}:{})};
}
// Rechecks the kept companies of one country whose proof was never re-read or was re-read longest ago, a few at a
// time. A company the register reports closed leaves the kept set; a company whose page changed keeps its row and
// says so, so a list can grade it again instead of showing old proof as current.
export async function recheckMarketMap(env,workspaceId,market,{limit=3,before='',read,registry,contains,now}={}){
 const key=String(market||'').trim().toLowerCase(),max=Math.max(1,Math.min(5,Number(limit)||3));
 const due=await sql(env,`SELECT domain,state,score,row_json FROM company_market_map WHERE workspace_id=? AND market=? AND state='graded' AND json_extract(row_json,'$.below') IS NULL
  ${before?"AND COALESCE(json_extract(row_json,'$.recheck.at'),json_extract(row_json,'$.at'),'')<?":''} ORDER BY COALESCE(json_extract(row_json,'$.recheck.at'),${before?"json_extract(row_json,'$.at'),":''}'') ASC,domain ASC LIMIT ?`,workspaceId,key,...(before?[before]:[]),max).all();
 const out=[];
 for(const r of due.results||[]){
  const row=restore(r);
  const saved=await sql(env,`SELECT result_json FROM company_list_evidence WHERE workspace_id=? AND domain=? ORDER BY json_extract(result_json,'$.checkedAt') DESC LIMIT 1`,workspaceId,r.domain).first();
  const evidence=parse(saved?.result_json,null);
  const recheck=evidence?await recheckProof(evidence,{read,registry,contains,market:key,now}):{at:(now||(()=>new Date().toISOString()))(),verdict:'no_proof',quotes:0,held:0,missing:[],unread:0,register:'unavailable'};
  const next=recheck.verdict==='closed'?{...row,state:'refused',score:null,check:'register_inactive',retry:false,was:{state:'graded',score:row.score},at:recheck.at,recheck}:{...row,recheck};
  await sql(env,`UPDATE company_market_map SET state=?,score=?,row_json=?,updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND market=? AND domain=?`,next.state,next.score??null,stored(next),workspaceId,key,r.domain).run();
  out.push({domain:r.domain,company:row.company||'',score:row.score??null,proofAt:evidence?.checkedAt||row.at||'',...recheck});
 }
 return out;
}

// Lists before 24 Dec 2026 kept a company again under a second web address (three in the Danish map: MT Højgaard Danmark,
// Per Aarsleff, Aarsleff Rail). Rows with one register entry and one company name are shown and counted once, the
// proven and higher score first. A name of its own keeps a row apart: the number can be the parent company's.
const ONE_ROW_PER_COMPANY=`(SELECT * FROM (SELECT *,ROW_NUMBER() OVER (PARTITION BY state,CASE WHEN state='graded' AND COALESCE(json_extract(row_json,'$.register'),'')<>'' THEN json_extract(row_json,'$.register')||' '||COALESCE(json_extract(row_json,'$.company'),'') ELSE domain END
  ORDER BY (json_extract(row_json,'$.below') IS NULL) DESC,COALESCE(score,0) DESC,domain ASC) copy FROM company_market_map WHERE workspace_id=?1 AND market=?3) WHERE copy=1)`;

// The kept companies of one country at or above a score, best first: who to look for dated buying events about.
export async function keptCompanies(env,workspaceId,market,{minimumScore=80,limit=300}={}){
 const min=[60,70,80].includes(Number(minimumScore))?Number(minimumScore):80;
 const found=await sql(env,`SELECT domain,score,json_extract(row_json,'$.company') company,json_extract(row_json,'$.register') register,json_extract(row_json,'$.signals') signals
  FROM ${ONE_ROW_PER_COMPANY} WHERE state='graded' AND score>=?2 ORDER BY score DESC,domain ASC LIMIT ?4`,workspaceId,min,String(market||'').trim().toLowerCase(),limit).all();
 return (found.results||[]).map(r=>({domain:r.domain,score:r.score,company:r.company||'',register:r.register||'',signals:parse(r.signals,[])||[]}));
}

// The ranked view the owner asked for (23 Dec 2026): companies at or above the chosen score first, then the rest by
// score, ten at a time. Read only, and nothing is graded for it: each row says when its proof was read, what the
// last free recheck found, and whether its score was given under another profile set than the one asked about,
// since a score belongs to the profiles it was graded with.
export async function marketMapPage(env,workspaceId,market,{minimumScore=80,offset=0,profiles='',signals=[],strengths=null}={}){
 const key=String(market||'').trim().toLowerCase(),min=[60,70,80].includes(Number(minimumScore))?Number(minimumScore):80,from=Math.max(0,Math.min(100000,Math.trunc(Number(offset))||0));
 const totals=await sql(env,`SELECT SUM(state='graded' AND score>=?2) AS atOrAbove,SUM(state='graded' AND (score<?2 OR score IS NULL)) AS below,
  SUM(state='refused' AND json_extract(row_json,'$.retry')=1) AS retry,SUM(state='refused' AND COALESCE(json_extract(row_json,'$.retry'),0)=0) AS refused,SUM(state IN ('seen','read')) AS unchecked
  FROM ${ONE_ROW_PER_COMPANY}`,workspaceId,min,key).first();
 // Below the chosen score the companies with the selected buying signals come first, the strongest first (owner, 23 Dec
 // 2026: "then all the others with lower score based on selected triggers"). At or above it the score alone decides.
 const wanted=[...new Set((Array.isArray(signals)?signals:[]).map(v=>String(v||'').trim().slice(0,120)).filter(Boolean))].slice(0,20);
 // Each signal counts with the strength set for it in the profile. A signal that is switched off there has none and is not shown.
 const strength=id=>{const n=Number(strengths?.[id]);return n>=1&&n<=10?n:1;};
 const found=await sql(env,`SELECT domain,market,state,score,row_json FROM ${ONE_ROW_PER_COMPANY} AS one WHERE state='graded'
  ORDER BY (COALESCE(score,0)>=?2) DESC,CASE WHEN COALESCE(score,0)>=?2 THEN 0 ELSE ${wanted.length?`(SELECT COALESCE(SUM(json_extract(s.value,'$.score')*CASE json_extract(s.value,'$.id') ${wanted.map((id,i)=>'WHEN ?'+(i+5)+' THEN '+strength(id)).join(' ')} END),0) FROM json_each(one.row_json,'$.signals') s WHERE json_extract(s.value,'$.id') IN (${wanted.map((_,i)=>'?'+(i+5)).join(',')}))`:'0'} END DESC,
  COALESCE(score,0) DESC,domain ASC LIMIT 10 OFFSET ?4`,workspaceId,min,key,from,...wanted).all();
 const rows=new Map();
 const companies=(found.results||[]).map(r=>{const row=restore(r);rows.set(row.domain,row);return {domain:row.domain,company:row.company||row.domain,score:row.score??null,meetsScore:Number(row.score)>=min,
  proofAt:row.at||'',listId:row.listId||'',...(row.below?{proofKept:Boolean(row.fit),measuredAgainst:row.below}:{}),...(row.register?{register:row.register}:{}),
  recheck:row.recheck?{at:row.recheck.at,verdict:row.recheck.verdict,register:row.recheck.register}:null,
  ...(profiles&&row.profiles&&row.profiles!==profiles?{otherProfiles:true}:{})};});
 // Why each company is on the list, in its own words (owner, 24 Dec 2026: "a clear reason to contact each firm, with its
 // source"). Taken from the proof saved when the company was graded: the quote that carried the fit, the page it stands
 // on, and the strongest dated buying signal if one was found. Nothing is written or guessed here.
 const text=(v,max)=>String(v||'').replace(/\s+/g,' ').trim().slice(0,max),link=v=>/^https:\/\//i.test(String(v||''))?String(v).slice(0,400):'';
 if(companies.length){
  const saved=await sql(env,`SELECT domain,list_id,result_json FROM company_list_evidence WHERE workspace_id=? AND domain IN (${companies.map(()=>'?').join(',')})`,workspaceId,...companies.map(c=>c.domain)).all();
  const by=new Map();
  for(const r of saved.results||[]){const e=parse(r.result_json,null);if(!e)continue;const old=by.get(r.domain),own=companies.find(c=>c.domain===r.domain)?.listId===r.list_id;
   if(!old||own||(!old.own&&String(e.checkedAt||'')>String(old.e.checkedAt||'')))by.set(r.domain,{e,own});}
  for(const c of companies){
   // A company under its list's minimum has no evidence of its own; what was kept stands on its map row.
   const row=rows.get(c.domain),e=row?.below?{commercialFit:row.fit,signalMatches:row.signals}:by.get(c.domain)?.e;if(!e)continue;
   const fit=e.commercialFit||{};
   if(text(fit.quote)&&link(fit.url))c.why={quote:text(fit.quote,300),url:link(fit.url),note:text(fit.reason,300)};
   const signal=(e.signalMatches||[]).filter(m=>text(m?.quote)&&link(m?.url)&&(!strengths||Object.hasOwn(strengths,m.signalId||m.id)))
    .sort((a,b)=>wanted.includes(b.signalId||b.id)-wanted.includes(a.signalId||a.id)||(Number(b.score)||0)*strength(b.signalId||b.id)-(Number(a.score)||0)*strength(a.signalId||a.id))[0];
   if(signal)c.signal={name:text(signal.name,120),quote:text(signal.quote,300),url:link(signal.url),date:text(signal.date,20)};
  }
 }
 const managers=await printedManagers(env,workspaceId,companies.map(c=>c.domain));
 for(const c of companies)if(managers.has(c.domain))c.managers=managers.get(c.domain);
 const accounts=await accountsOf(env,workspaceId,companies.map(c=>c.domain));
 for(const c of companies)if(accounts.has(c.domain))c.accounts=accounts.get(c.domain);
 const n=v=>Number(v)||0,graded=n(totals?.atOrAbove)+n(totals?.below);
 return {market:key,minimumScore:min,offset:from,next:from+companies.length<graded?from+companies.length:null,
  totals:{atOrAbove:n(totals?.atOrAbove),below:n(totals?.below),retry:n(totals?.retry),refused:n(totals?.refused),unchecked:n(totals?.unchecked)},companies};
}

// Second chances (owner, 24 Dec 2026: "more proven companies, not fixes"). On that day the Danish map held 418 refused
// companies whose refusal was about the proof or the page, not about the company: most were read on 12 and 13 December,
// before the reader and the proof checks were repaired, and every new list searched the web again instead of going
// back to them. A new list for one country now starts with those companies, at no search cost. Each gets one second
// try: it is marked here, and the mark stays with the row whatever the second answer is. The order is explained below. `ownSite` says which addresses can be a company's own site (the caller's rule).
// The country's own domain ending, from its English name ("Denmark" -> "dk"). Unknown names give ''.
let regionNames;
export function countryDomain(market){
 try{
  regionNames||=new Intl.DisplayNames(['en'],{type:'region'});
  const want=String(market||'').trim().toLowerCase();
  for(let a=65;a<=90;a++)for(let b=65;b<=90;b++){const code=String.fromCharCode(a,b);const name=regionNames.of(code);if(name&&name!==code&&name.toLowerCase()===want){const now=Intl.getCanonicalLocales('und-'+code)[0].slice(4);return now==='GB'?'uk':now.toLowerCase();}}
 }catch{}
 return '';
}
// How long a company that was refused again on its second try is left alone. After that the readers and checks have
// usually changed, so it may be tried once more.
const REST_DAYS=30;
const restFrom=now=>new Date(new Date(now).getTime()-REST_DAYS*864e5).toISOString();
// What a new list reads before it searches, from what earlier lists of the workspace already paid to find:
// (1) companies refused over the proof or an unread page, (2) sites a search found that no list ever read, because
// the list was full first. A company handed out here and refused again is not handed out, or read, for 30 days
// (see restingRefusals). One that was handed out but never reached stays in line for the next list.
// The words the companies already kept have in their names ("stål", "maskinfabrik"; for a law firm "advokat"), as an
// address writes them. Measured 24 Dec 2026 on the two Danish lists of that day (30 kept for $2.66, then 17 for $3.37):
// 49 sites refused as "no company named" were read a second time and one became a company; the rest were job boards,
// portals, lead databases and town councils. 275 such sites were still waiting and would have filled the next list.
// Among them the addresses that carry such a word are the real companies (rgstaalbyg, kssmedeogmontage). The words come
// from the workspace's own kept companies, so nothing here is tied to a trade.
const COMMON_WORDS=new Set(['group','gruppen','gruppe','holding','company','nordic','nordisk','scandinavia','skandinavien','international','solutions','partner','partners','service','services']);
const spellings=text=>{const low=String(text||'').toLowerCase().normalize('NFC').replace(/å/g,'aa').replace(/æ/g,'ae').replace(/ß/g,'ss');
 return [...new Set([low.replace(/[øö]/g,'oe').replace(/ä/g,'ae').replace(/ü/g,'ue'),low.replace(/[øö]/g,'o').replace(/ä/g,'a').replace(/ü/g,'u')])];};
export function companyWords(names,market){
 const own=new Set(marketNames(market).flatMap(spellings)),joined=[],tokens=new Set();
 for(const name of new Set(names))for(const text of spellings(name)){
  const parts=text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);joined.push([name,parts.join('')]);
  for(const part of parts)if(part.length>=4&&/^\p{L}+$/u.test(part)&&!own.has(part)&&!COMMON_WORDS.has(part))for(let end=Math.min(6,part.length);end<=part.length;end++)tokens.add(part.slice(0,end));
 }
 // A stem counts too: advokater, advokatfirma and advokatkontor share one.
 const shared=[...tokens].filter(word=>new Set(joined.filter(([,text])=>text.includes(word)).map(([name])=>name)).size>=3);
 return shared.filter(word=>!shared.some(other=>other!==word&&word.includes(other)));
}
// Whether an address is made of a name that a page listing companies printed: `names` as company-list-research.js keeps
// them, one word without legal form ("maxboegl", "porrdeutschland"). The address may carry words of its own after a
// hyphen ("koester-bau") and both sides may carry the country or a filler ("porr-group"). Three letters say too little.
export function listedNameCheck(names,market){
 const fillers=[...COMMON_WORDS,...marketNames(market).flatMap(spellings).map(word=>word.replace(/[^a-z0-9]/g,''))].filter(word=>word.length>3);
 const bare=text=>{const end=fillers.find(word=>text.endsWith(word)&&text.length-word.length>3);return end?text.slice(0,-end.length):text;};
 const known=new Set((names||[]).flatMap(name=>[String(name),bare(String(name))]).filter(name=>name.length>3));
 return domain=>{
  const labels=String(domain).split('.'),label=labels.at(-2)||'';
  const parts=(label.length<4&&labels.length>2?labels.at(-3):label).split('-');
  return parts.some((_,i)=>{const text=parts.slice(0,i+1).join('');return known.has(text)||known.has(bare(text));});
 };
}
// The page a company was graded on, from the list that graded it. A second look that starts at the home page may not see
// the work the grade was given for: on 24 Dec 2026 Rasmus Friis (graded on its references page) and LPM Production (on an
// article about two new halls) came back without a grade. The newest page with the same score is taken.
async function gradedPages(env,workspaceId,rows){
 const pages=new Map(),wanted=new Map(rows.map(r=>[r.domain,r.score])),ids=[...new Set(rows.map(r=>parse(r.row_json).listId).filter(Boolean))].slice(0,40);
 if(!ids.length)return pages;
 try{
  const found=await sql(env,`SELECT json_extract(v.value,'$.url') url,json_extract(v.value,'$.reason') reason FROM company_lists l,json_each(l.state_json,'$.reviews') v
   WHERE l.workspace_id=? AND l.id IN (${ids.map(()=>'?').join(',')}) AND json_extract(v.value,'$.status')='rejected' AND json_extract(v.value,'$.reason') LIKE 'Reviewed score %' ORDER BY json_extract(v.value,'$.at')`,workspaceId,...ids).all();
  for(const {url,reason} of found.results||[]){const domain=host(url),score=Number(UNDER.exec(String(reason||''))?.[1]);if(wanted.get(domain)===score)pages.set(domain,String(url));}
 }catch{/* the home page is still a start */}
 return pages;
}
// Companies that passed every proof check and were graded under the minimum. Those at 70 to 79 from before GRADE_RULE 2
// are the best stock a list has: on 24 Dec 2026 the Danish map held 46 of them, and two were read and paid for again
// by the very next list, found by its own search. They are measured once more, the highest first. So is a company
// whose old grade already meets the lower minimum a list asks for. The mark `regraded` comes from the list that did read
// the company (state.regrade, marketMapRows), so one that was stopped before its turn is offered again.
export async function gradedAgain(env,workspaceId,criteria,{limit=60,ownSite=()=>true}={}){
 try{
  const markets=(criteria?.markets||[]).map(m=>String(m||'').trim().toLowerCase()).filter(Boolean),min=Number(criteria?.minimumScore)||0;
  if(!workspaceId||markets.length!==1||!min)return [];
  const found=await sql(env,`SELECT domain,score,row_json FROM company_market_map WHERE workspace_id=? AND market=? AND state='graded' AND json_extract(row_json,'$.below') IS NOT NULL
    AND json_extract(row_json,'$.regraded') IS NULL AND score>=? ORDER BY score DESC,domain LIMIT 200`,workspaceId,markets[0],Math.min(70,min)).all();
  const chosen=(found.results||[]).filter(r=>{const row=parse(r.row_json),url='https://'+r.domain+'/';return sameProfiles(criteria,row)&&(r.score>=min||(row.rule||0)<GRADE_RULE)&&host(url)===r.domain&&ownSite(url);}).slice(0,limit);
  const pages=await gradedPages(env,workspaceId,chosen);
  return chosen.map(r=>{const page=pages.get(r.domain);return page&&ownSite(page)?page:'https://'+r.domain+'/';});
 }catch{return [];}
}
export async function retryCandidates(env,workspaceId,criteria,{limit=100,ownSite=()=>true,listedNames=[],now=new Date().toISOString()}={}){
 try{
  const markets=(criteria?.markets||[]).map(m=>String(m||'').trim().toLowerCase()).filter(Boolean);
  if(!workspaceId||markets.length!==1||!(limit>0))return [];
  const found=await sql(env,`SELECT domain,state,row_json FROM company_market_map WHERE workspace_id=? AND market=? AND (state='seen' OR (state='refused' AND json_extract(row_json,'$.retry')=1
    AND (json_extract(row_json,'$.retried') IS NULL OR coalesce(json_extract(row_json,'$.at'),'')<=json_extract(row_json,'$.retried') OR coalesce(json_extract(row_json,'$.at'),'')<?
     OR coalesce(json_extract(row_json,'$.opened'),'')>coalesce(json_extract(row_json,'$.at'),''))))
   ORDER BY domain LIMIT 1500`,workspaceId,markets[0],restFrom(now)).all();
  // Order, measured on the Danish map (24 Dec 2026): of 416 refused rows 54 named a company; the rest and the 99
  // never-read sites are a mix of real companies and portals, job boards and news pages. A company named in its
  // refusal goes first. Then never-read sites and unnamed refusals take turns, each with a plain address before a
  // sub-address (job., karriere., career. hosts are seldom a company's own pages), the country's own domain ending
  // before others, then the newest.
  const tld=countryDomain(markets[0]);
  const key=r=>{const row=parse(r.row_json);return {r,named:r.state==='refused'&&(row.company||listed(r))?0:1,k:[r.domain.split('.').length>2?1:0,tld&&r.domain.endsWith('.'+tld)?0:1,String(row.at||'')]};};
  const order=(x,y)=>x.k[0]-y.k[0]||x.k[1]-y.k[1]||(x.k[2]<y.k[2]?1:x.k[2]>y.k[2]?-1:0)||(x.r.domain<y.r.domain?-1:1);
  const kept=await sql(env,`SELECT json_extract(row_json,'$.company') company FROM company_market_map WHERE workspace_id=? AND market=? AND state='graded' ORDER BY domain LIMIT 2000`,workspaceId,markets[0]).all();
  const words=companyWords((kept.results||[]).map(r=>r.company).filter(Boolean),markets[0]);
  // A page that lists companies by name says the same of an address: this is a company. On 24 Dec 2026 the check answered
  // without a name on zueblin.de, koester-bau.de, max-boegl.de and porr-group.com, four of the largest German builders.
  // The answer was repaired the same evening, yet the next list left them alone, because "zueblin" is no trade word.
  const printed=listedNameCheck(listedNames,markets[0]),listed=r=>r.state==='refused'&&printed(r.domain);
  // Until enough companies are kept to show such words, every refused site has its second try as before.
  const worth=r=>{const row=parse(r.row_json);return !words.length||r.state!=='refused'||Boolean(row.company)||row.check!=='company_or_website_missing'||words.some(word=>r.domain.replace(/-/g,'').includes(word))||listed(r);};
  const all=(found.results||[]).filter(worth).map(key),named=all.filter(x=>!x.named).sort(order);
  const unread=all.filter(x=>x.r.state==='seen').sort(order),unnamed=all.filter(x=>x.named&&x.r.state==='refused').sort(order),turns=[];
  for(let i=0;i<Math.max(unread.length,unnamed.length);i++){if(unread[i])turns.push(unread[i]);if(unnamed[i])turns.push(unnamed[i]);}
  const chosen=[];
  for(const {r} of [...named,...turns]){
   const url='https://'+r.domain+'/';
   if(chosen.length<limit&&host(url)===r.domain&&ownSite(url))chosen.push({domain:r.domain,url,refused:r.state==='refused'});
  }
  const marked=chosen.filter(c=>c.refused);
  for(let i=0;i<marked.length;i+=40){
   const part=marked.slice(i,i+40).map(c=>c.domain);
   await sql(env,`UPDATE company_market_map SET row_json=json_set(row_json,'$.retried',?) WHERE workspace_id=? AND market=? AND domain IN (${part.map(()=>'?').join(',')})`,now,workspaceId,markets[0],...part).run();
  }
  return chosen.map(c=>c.url);
 }catch{return [];}
}
// The companies the workspace's lists already hold for a country, read from the map. The start of a list looked for
// them in its newest twenty lists only (company-lists.js priorListKnowledge): on 24 Dec 2026, with 33 lists in the
// workspace, a "new companies only" Danish list returned AGJ and Skanda again, kept by lists of 26 Nov and 4 Dec.
// The map holds every list. Same rule as there: a company counts when the list that kept it used one of the
// profiles asked for now. A company shown under the score asked then (below) is not held by any list.
async function keptRows(env,workspaceId,criteria){
 const markets=(criteria?.markets||[]).map(m=>String(m||'').trim().toLowerCase()).filter(Boolean);
 if(!workspaceId||markets.length!==1)return [];
 const wanted=new Set((criteria?.profiles||[]).map(p=>p?.id).filter(Boolean));
 const found=await sql(env,`SELECT domain,state,json_extract(row_json,'$.profiles') profiles,json_extract(row_json,'$.register') register FROM company_market_map WHERE workspace_id=? AND market=?
   AND ((state='graded' AND json_extract(row_json,'$.below') IS NULL) OR (state='refused' AND json_extract(row_json,'$.check') IN (${SECOND_ADDRESS.map(()=>'?').join(',')}))) ORDER BY domain LIMIT 2000`,workspaceId,markets[0],...SECOND_ADDRESS).all();
 return (found.results||[]).filter(r=>{const ids=String(r.profiles||'').split('+').filter(Boolean);return wanted.size?ids.some(id=>wanted.has(id)):!ids.length;});
}
// Second web addresses of kept companies are part of it, so they are not read again either.
export async function keptDomains(env,workspaceId,criteria){
 try{return (await keptRows(env,workspaceId,criteria)).map(r=>r.domain);}catch{return [];}
}
// The same companies by their register entry ("DK-CVR:37542784"), which stays the same whatever web address a search
// finds them under. A company the register did not name has none.
export async function keptRegisters(env,workspaceId,criteria){
 try{return [...new Set((await keptRows(env,workspaceId,criteria)).filter(r=>r.state==='graded').map(r=>String(r.register||'')).filter(key=>/^[^:]+:.+/.test(key)))];}catch{return [];}
}
// Which of these sites a list of the workspace has met, in any state and for any country.
// `metDomains` says how the met ones ended: true for a kept company, false for one read and refused for what it is, null
// for one not judged (never read, unreadable, only a proof missing, or graded for another customer definition).
const JUDGED=new Set(['excluded','commercial_not_supported','company_or_website_missing']);
export async function metDomains(env,workspaceId,domains,criteria){
 const met=new Map();
 for(let i=0;i<domains.length;i+=90){
  const part=domains.slice(i,i+90),found=await sql(env,`SELECT domain,state,row_json FROM company_market_map WHERE workspace_id=? AND domain IN (${part.map(()=>'?').join(',')})`,workspaceId,...part).all();
  for(const r of found.results||[]){
   const row=parse(r.row_json),kept=r.state==='graded'&&row.below==null,was=!sameProfiles(criteria,row)?null:kept?true:r.state==='graded'||r.state==='refused'&&JUDGED.has(row.check)?false:null;
   if(!met.has(r.domain)||was===true||was===false&&met.get(r.domain)===null)met.set(r.domain,was);
  }
 }
 return met;
}
// Sites a search or a person found that no list has read yet.
export async function unreadSites(env,workspaceId,criteria){
 const markets=(criteria?.markets||[]).map(m=>String(m||'').trim().toLowerCase()).filter(Boolean);
 if(!workspaceId||markets.length!==1)return [];
 return ((await sql(env,"SELECT domain FROM company_market_map WHERE workspace_id=? AND market=? AND state='seen' ORDER BY updated_at DESC,domain LIMIT 1500",workspaceId,markets[0]).all()).results||[]).map(r=>r.domain);
}
// Sites brought from outside a list: a search made elsewhere, a member directory, a person's own notes. They stand in
// the map as found and not read, so the next list reads the likest of them first and checks each like any other. A site
// the map knows stays as it is: nothing given here can change what a list has proved or refused.
export async function offerSites(env,workspaceId,market,urls,{ownSite=()=>true,via='',now=new Date().toISOString()}={}){
 const place=String(market||'').trim().toLowerCase(),given=[...new Set((Array.isArray(urls)?urls:[]).slice(0,OFFERED).map(host).filter(d=>d.includes('.')))],own=given.filter(d=>ownSite('https://'+d+'/'));
 let added=0;
 for(let i=0;i<own.length;i+=20){
  const part=own.slice(i,i+20),row=JSON.stringify({at:'',first:now,offered:now,...(via?{via}:{})});
  const done=await sql(env,`INSERT OR IGNORE INTO company_market_map(workspace_id,market,domain,state,score,row_json) VALUES ${part.map(()=>"(?,?,?,'seen',NULL,?)").join(',')} RETURNING domain`,...part.flatMap(d=>[workspaceId,place,d,row])).all();
  // Counted by the rows themselves: D1's own count of changes includes what the storage triggers wrote.
  added+=(done?.results||[]).length;
 }
 return {added,known:own.length-added,notCompanies:given.length-own.length};
}
// Sites a list could not open, and that nothing has opened since. On 25 Dec 2026 the map of one workspace held 62 such
// rows; about 23 of the 41 that looked like companies opened that day, after the reader had learned a site's other
// addresses, yet 52 rested for a month because their second try had failed as well. The hourly sorting
// (company-site-kinds.js) reads them for free and says here which ones open now and look like the kept companies:
// only those get one more try from the next list, and the others rest as before.
export async function closedSites(env,workspaceId,market){
 const found=await sql(env,`SELECT domain FROM company_market_map WHERE workspace_id=? AND market=? AND state='refused' AND json_extract(row_json,'$.check')='unreadable_page'
   AND coalesce(json_extract(row_json,'$.opened'),'')<=coalesce(json_extract(row_json,'$.at'),'') ORDER BY domain LIMIT 500`,workspaceId,String(market||'').trim().toLowerCase()).all();
 return (found.results||[]).map(r=>r.domain);
}
export async function markOpened(env,workspaceId,market,domains,now=new Date().toISOString()){
 for(let i=0;i<domains.length;i+=40){
  const part=domains.slice(i,i+40);
  await sql(env,`UPDATE company_market_map SET row_json=json_set(row_json,'$.opened',?) WHERE workspace_id=? AND market=? AND state='refused' AND json_extract(row_json,'$.check')='unreadable_page' AND domain IN (${part.map(()=>'?').join(',')})`,now,workspaceId,String(market||'').trim().toLowerCase(),...part).run();
 }
 return domains.length;
}
// Companies that had their second try and were refused again since: a new list does not read them for 30 days.
// On 24 Dec 2026 a paid Danish list spent 85 of its 149 checks on 32 sites that earlier lists had already refused.
export async function restingRefusals(env,workspaceId,criteria,{now=new Date().toISOString()}={}){
 try{
  const markets=(criteria?.markets||[]).map(m=>String(m||'').trim().toLowerCase()).filter(Boolean);
  if(!workspaceId||markets.length!==1)return [];
  const found=await sql(env,`SELECT domain FROM company_market_map WHERE workspace_id=? AND market=? AND state='refused' AND json_extract(row_json,'$.retried') IS NOT NULL
    AND coalesce(json_extract(row_json,'$.at'),'')>json_extract(row_json,'$.retried') AND coalesce(json_extract(row_json,'$.at'),'')>=?
    AND coalesce(json_extract(row_json,'$.opened'),'')<=coalesce(json_extract(row_json,'$.at'),'') ORDER BY domain LIMIT 2000`,workspaceId,markets[0],restFrom(now)).all();
  // A company graded under this minimum for the same customer definition, by the present rule, is not paid for again.
  const under=!Number(criteria?.minimumScore)?{}:await sql(env,`SELECT domain,row_json FROM company_market_map WHERE workspace_id=? AND market=? AND state='graded' AND json_extract(row_json,'$.below') IS NOT NULL
    AND score<? AND json_extract(row_json,'$.rule')=? AND json_extract(row_json,'$.definition')=? AND coalesce(json_extract(row_json,'$.at'),'')>=? ORDER BY domain LIMIT 2000`,workspaceId,markets[0],Number(criteria.minimumScore),GRADE_RULE,definitionKey(criteria),restFrom(now)).all();
  return [...(found.results||[]),...(under.results||[]).filter(r=>sameProfiles(criteria,parse(r.row_json)))].map(r=>r.domain);
 }catch{return [];}
}
