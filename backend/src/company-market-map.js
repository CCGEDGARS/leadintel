// The market map: one row per company site per workspace and country, built from what company lists
// already saw, graded and refused. A list is a view of one run; the map is what the workspace knows.
// Workspace data only: a row is written under the workspace that ran the list and read only by it.
const sql=(env,q,...v)=>env.DB.prepare(q).bind(...v);
const parse=(v,f={})=>{try{return JSON.parse(v);}catch{return f;}};
const host=value=>{try{return new URL(/^https?:\/\//i.test(String(value))?String(value):'https://'+value).hostname.replace(/^www\./,'').toLowerCase();}catch{return '';}};
const RANK={seen:0,read:1,graded:3,refused:2};
// A refusal that says "the proof was not in the right form" or "the page could not be read" is worth one more try
// when the code that reads or checks improves. A refusal about the company itself (closed, wrong kind, duplicate) is not.
const RETRY=/(?:_page_not_read|_quote_not_on_page|_not_in_quote|_label_missing|_quote_too_short)$|^(?:identity_not_named|company_or_website_missing|unreadable_page)/;
const UNREAD=/no readable evidence|could not be read|unreadable/i;
export const retryWorthy=review=>review?.check?RETRY.test(review.check):UNREAD.test(String(review?.reason||''));
export const profileKey=criteria=>(criteria?.profiles||[]).map(p=>p?.id).filter(Boolean).sort().join('+');

// The rows one list contributes. Pure: the same list always gives the same rows.
// A list that covers several countries gives none, since its compact results do not say which country each company is in.
export function marketMapRows(listId,criteria,state){
 const markets=(criteria?.markets||[]).map(m=>String(m||'').trim().toLowerCase()).filter(Boolean);
 if(markets.length!==1||criteria?.kind==='search_snapshot')return [];
 const market=markets[0],profiles=profileKey(criteria),rows=new Map();
 const put=(domain,row)=>{if(!domain)return;const old=rows.get(domain);if(!old||RANK[row.state]>RANK[old.state]||(RANK[row.state]===RANK[old.state]&&String(row.at||'')>=String(old.at||'')))rows.set(domain,{...row,domain,market});};
 for(const url of state?.seen||[])put(host(url),{state:'seen',at:''});
 for(const review of state?.reviews||[]){
  if(!review?.url||review.status==='resolved'||review.check==='reused_list_page'||review.check==='listed_companies')continue;
  put(host(review.url),{state:'refused',at:review.at||'',company:String(review.company||'').slice(0,160),check:String(review.check||'').slice(0,60),retry:retryWorthy(review),profiles,listId});
 }
 for(const result of state?.results||[]){
  const domain=result?.domain||host(result?.website);if(!domain)continue;
  const register=result.registerKey||(result.register?.id?`${result.register.registry||''}:${result.register.id}`:'')||(result.target?.register?.id?`${result.target.register.registry||''}:${result.target.register.id}`:'');
  put(domain,{state:'graded',at:result.checkedAt||'',score:Number.isFinite(Number(result.score))?Math.round(Number(result.score)):null,company:String(result.company||'').slice(0,160),...(register?{register}:{}),profiles,listId});
 }
 return [...rows.values()];
}

// Which row stands when two lists know the same company. A keep stands over a "try again" refusal, whenever it came.
// A refusal about the company itself that is newer than the keep replaces it. Otherwise the further state wins, then the newer.
export function strongerRow(old,next){
 if(!old)return next;
 const hard=row=>row.state==='refused'&&!row.retry,newer=String(next.at||'')>=String(old.at||'');
 if(old.state==='graded'&&hard(next))return newer?next:old;
 if(next.state==='graded'&&hard(old))return newer?next:old;
 if(RANK[next.state]!==RANK[old.state])return RANK[next.state]>RANK[old.state]?next:old;
 return newer?next:old;
}

const stored=row=>{const {domain,market,state,score,...rest}=row;return JSON.stringify(rest);};
const restore=r=>({...parse(r.row_json),domain:r.domain,market:r.market,state:r.state,score:r.score});

// Writes one list's rows into the workspace's map. Never throws: the map is a by-product, and a full store or a
// missing table must not fail the list that was just finished. Returns how many rows changed.
export async function recordMarketMap(env,workspaceId,listId,criteria,state){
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
  for(const row of rows){
   const old=known.get(row.domain),best=strongerRow(old,row);
   if(old&&best===old)continue;
   const first=old?.first||row.at||new Date().toISOString();
   writes.push([workspaceId,market,row.domain,row.state,row.score??null,stored({...row,first})]);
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

// Fills the map from the lists a workspace already holds, oldest first, a few at a time so no single read is large.
// Runs once per workspace: after it, every finished list writes its own rows.
export async function backfillMarketMap(env,workspaceId,{page=4,limit=60}={}){
 try{
  const done=await sql(env,'SELECT 1 one FROM company_market_map WHERE workspace_id=? LIMIT 1',workspaceId).first();
  if(done)return {lists:0,rows:0,skipped:true};
  let lists=0,rows=0;
  for(let offset=0;offset<limit;offset+=page){
   const batch=await sql(env,'SELECT id,input_json,state_json FROM company_lists WHERE workspace_id=? ORDER BY created_at ASC,id ASC LIMIT ? OFFSET ?',workspaceId,page,offset).all();
   const found=batch.results||[];
   for(const r of found){lists++;rows+=await recordMarketMap(env,workspaceId,r.id,parse(r.input_json),parse(r.state_json));}
   if(found.length<page)break;
  }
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
