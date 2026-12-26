// Revenue, gross profit, result, equity and staff from the annual accounts Danish companies file (Edgars, 26 Dec 2026).
//
// The Danish Business Authority offers filed accounts free of charge to other systems, commercial use included:
// https://datacvr.virk.dk/artikel/system-til-system-adgang-til-regnskabsdata ("Vilkår for brug af danske offentlige
// data"). Its server for the files carries a robots.txt that turns robots away, so the owner was asked and decided:
// read them one company at a time, and keep what was read so that no file is asked for twice.
//
// Every hour a few kept Danish companies are read, one after the other, never inside a search. The service is asked
// which accounts a register number has filed and the latest file is opened. No AI, no paid reader. A refusal (401, 403)
// stops the reading for a month. A figure is kept only when the file gives one value for the whole company in the
// reporting year; two different values, or none, leave it out.
const DAY=864e5,RUN_MS=2e5,CALL_MS=15000,MAX_CHARS=12e6;
export const ACCOUNTS_PER_HOUR=10;
const INDEX='http://distribution.virk.dk/offentliggoerelser/_search',FILES='regnskaber.virk.dk';
const HEADERS={'User-Agent':'LeadIntel/1.0 (+https://leadintel.ccgroup.lv)'};
const sql=(env,q,...v)=>env.DB.prepare(q).bind(...v);
const parse=(v,f=null)=>{try{return JSON.parse(v);}catch{return f;}};
const iso=ms=>new Date(ms).toISOString();
const day=v=>/^\d{4}-\d{2}-\d{2}/.test(String(v||''))?String(v).slice(0,10):'';
const fileUrl=v=>{try{const u=new URL(v);return u.hostname===FILES&&/^https?:$/.test(u.protocol)&&u.href.length<=300?u.href:'';}catch{return '';}};

const FIGURES={revenue:['Revenue'],gross:['GrossProfitLoss','GrossResult'],result:['ProfitLoss'],equity:['Equity'],staff:['AverageNumberOfEmployees']};
const attribute=(text,name)=>text.match(new RegExp('(?:^|\\s)'+name+'\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')'))?.slice(1).find(v=>v!==undefined)||'';

// The figures of the reporting year and the year before it, from one XBRL file. A file can also hold much older years
// (one of 2025 holds 2000 to 2002) and the parts of a figure (equity by class): neither is the company's figure.
export function readAccounts(xml,{cvr,from,to}){
 const text=String(xml||''),contexts=new Map(),units=new Map(),values=new Map();
 for(const [,attributes,body] of text.matchAll(/<(?:[\w.-]+:)?context\b([^>]*)>([\s\S]*?)<\/(?:[\w.-]+:)?context>/g)){
  if(/<(?:[\w.-]+:)?(?:explicit|typed)Member\b/.test(body))continue;
  const date=name=>body.match(new RegExp('<(?:[\\w.-]+:)?'+name+'>\\s*(\\d{4}-\\d{2}-\\d{2})'))?.[1]||'';
  contexts.set(attribute(attributes,'id'),{start:date('startDate'),end:date('endDate')||date('instant')});
 }
 for(const [,attributes,body] of text.matchAll(/<(?:[\w.-]+:)?unit\b([^>]*)>([\s\S]*?)<\/(?:[\w.-]+:)?unit>/g))units.set(attribute(attributes,'id'),body.match(/measure>\s*iso4217:([A-Z]{3})\s*</)?.[1]||'');
 const facts=[...text.matchAll(/<(?:[\w.-]+:)?([A-Z]\w+)\b([^<>]*)>\s*([^<>]*?)\s*<\//g)];
 // The file must be this company's own: its register number stands in it.
 if(!facts.some(([,tag,,value])=>tag==='IdentificationNumberCvrOfReportingEntity'&&value===cvr))return null;
 const before=iso(Date.parse(from)-DAY).slice(0,10);
 const figure=tag=>Object.keys(FIGURES).find(name=>FIGURES[name].includes(tag));
 // The year before is one period: the longest one the figures use that ends the day before this year starts, at most the
 // eighteen months the law allows. A quarter that ends on the same day is another period.
 const earlier=facts.filter(([,tag])=>figure(tag)).map(([,,attributes])=>contexts.get(attribute(attributes,'contextRef')))
  .filter(c=>c?.start&&c.end===before&&Date.parse(before)-Date.parse(c.start)<=550*DAY).map(c=>c.start).sort()[0]||'';
 for(const [,tag,attributes,value] of facts){
  const key=figure(tag),context=key&&contexts.get(attribute(attributes,'contextRef'));
  if(!context||!/^-?\d+(?:\.\d+)?$/.test(value))continue;
  const year=context.end===to&&(!context.start||context.start===from)?'now':context.end===before&&(!context.start||context.start===earlier)?'before':'';
  const currency=key==='staff'?'':units.get(attribute(attributes,'unitRef'));
  if(!year||key!=='staff'&&!currency)continue;
  const at=year+' '+key,found=values.get(at)||new Map();
  found.set(currency+' '+Number(value),{value:Number(value),currency});values.set(at,found);
 }
 const year=(name,start,end)=>{
  const row={from:start,to:end};
  for(const key of Object.keys(FIGURES)){
   const found=[...(values.get(name+' '+key)?.values()||[])];
   if(found.length!==1||key==='staff'&&found[0].value<0)continue;
   row[key]=found[0].value;if(found[0].currency){if(row.currency&&row.currency!==found[0].currency)return null;row.currency=found[0].currency;}
  }
  return Object.keys(FIGURES).some(key=>key in row)?row:null;
 };
 return [year('now',from,to),year('before',earlier,before)].filter(Boolean);
}

async function call(fetcher,url,accept){
 const response=await fetcher(url,{headers:{...HEADERS,Accept:accept},signal:AbortSignal.timeout(CALL_MS)});
 if(!response.ok)throw Object.assign(new Error('HTTP '+response.status),{status:response.status});
 const text=await response.text();
 if(text.length>MAX_CHARS)throw new Error('file too large');
 return text;
}

// One company. "none" means that the service answered and holds no accounts for the number: sole traders file none.
export async function companyAccounts(cvr,{fetcher=(...a)=>fetch(...a),now=Date.now(),old=null}={}){
 const answer=parse(await call(fetcher,INDEX+'?q=cvrNummer:'+cvr+'&size=5&sort=offentliggoerelsesTidspunkt:desc','application/json'));
 if(!Array.isArray(answer?.hits?.hits))throw new Error('unexpected answer');
 // The latest year first; accounts filed again for the same year replace the earlier ones.
 const filed=answer.hits.hits.map(hit=>hit?._source||{}).filter(s=>String(s.cvrNummer)===cvr&&s.offentliggoerelsestype==='regnskab').map(s=>({
  from:day(s.regnskab?.regnskabsperiode?.startDato),to:day(s.regnskab?.regnskabsperiode?.slutDato),filedAt:day(s.offentliggoerelsesTidspunkt),stamp:String(s.offentliggoerelsesTidspunkt||''),
  files:(s.dokumenter||[]).filter(d=>d?.dokumentType==='AARSRAPPORT').map(d=>({type:String(d.dokumentMimeType||'').toLowerCase(),url:fileUrl(d.dokumentUrl)})).filter(d=>d.url)}))
  .filter(s=>s.from&&s.to&&s.files.length).sort((a,b)=>b.to.localeCompare(a.to)||b.stamp.localeCompare(a.stamp));
 const at=iso(now),latest=filed[0];
 if(!latest)return {status:answer.hits.hits.length?'unread':'none',at};
 const of=type=>latest.files.find(f=>f.type.includes(type))?.url||'',data=latest.files.find(f=>/^(?:application|text)\/xml\b/.test(f.type))?.url||'';
 const source={url:of('pdf')||of('xhtml')||data,filedAt:latest.filedAt};
 if(!data)return {status:'file_only',at,to:latest.to,source};
 if(old?.data===data){const {failure,failedAt,refusedUntil,...kept}=old;return {...kept,at};}
 const years=readAccounts(await call(fetcher,data,'application/xml'),{cvr,from:latest.from,to:latest.to});
 return years?.length?{status:'read',at,years,source,data}:{status:'unread',at,to:latest.to,source,data};
}
// Accounts come once a year. A company that has just filed is asked again eleven months later.
function nextAt(row,now){
 const filed=Date.parse(row.source?.filedAt||'');
 return iso(Math.max(now+(row.status==='unread'?90:60)*DAY,row.status==='none'?now+180*DAY:Number.isFinite(filed)?filed+335*DAY:0));
}

export async function runCompanyAccounts(env,{now=Date.now(),limit=ACCOUNTS_PER_HOUR,fetcher}={}){
 const at=iso(now),started=Date.now(),count={};
 const save=(cvr,row,next)=>sql(env,`INSERT INTO company_accounts(cvr,next_at,row_json) VALUES(?,?,?)
  ON CONFLICT(cvr) DO UPDATE SET next_at=excluded.next_at,row_json=excluded.row_json,updated_at=CURRENT_TIMESTAMP`,cvr,next,JSON.stringify(row)).run();
 if(await sql(env,"SELECT 1 FROM company_accounts WHERE json_extract(row_json,'$.refusedUntil')>? LIMIT 1",at).first())return {status:'completed',refused:'waiting'};
 const due=(await sql(env,`SELECT substr(json_extract(m.row_json,'$.register'),8) cvr,MAX(m.score) score,a.row_json old FROM company_market_map m
   LEFT JOIN company_accounts a ON a.cvr=substr(json_extract(m.row_json,'$.register'),8)
  WHERE m.state='graded' AND json_extract(m.row_json,'$.register') GLOB 'DK-CVR:[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' AND (a.next_at IS NULL OR a.next_at<=?)
   AND EXISTS(SELECT 1 FROM company_lists l WHERE l.workspace_id=m.workspace_id AND l.updated_at>=datetime(?,'-45 days'))
  GROUP BY 1 ORDER BY a.next_at IS NOT NULL,score DESC,cvr LIMIT ?`,at,at,limit).all()).results||[];
 let silent=0;
 for(const item of due){
  if(Date.now()-started>RUN_MS)break;
  const old=parse(item.old);
  try{
   const row=await companyAccounts(item.cvr,{now,old,...(fetcher?{fetcher}:{})});
   await save(item.cvr,row,nextAt(row,now));count[row.status]=(count[row.status]||0)+1;silent=0;
  }catch(error){
   const refused=[401,403].includes(error?.status),failure=String(error?.message||error).slice(0,120);
   count.unanswered=(count.unanswered||0)+1;console.warn('[company-accounts]',failure);
   // What was read before stays; the reason stands beside it. A refusal is an answer: nobody is asked for a month.
   const {refusedUntil,...kept}=old||{status:'unanswered'};
   await save(item.cvr,{...kept,failure,failedAt:at,...(refused?{refusedUntil:iso(now+30*DAY)}:{})},iso(now+(refused?30:1)*DAY)).catch(()=>{});
   if(refused){count.refused=1;break;}
   // Two companies in a row without an answer: the service is down or busy, so it is left alone until the next hour.
   if(++silent===2)break;
  }
 }
 const stored=(await sql(env,'SELECT COUNT(*) n FROM company_accounts').first())?.n;
 return {status:count.unanswered?'partial':'completed',due:due.length,...count,stored};
}

// The accounts of the companies on show, by website. Read only; a company never asked for has no entry.
export async function accountsOf(env,workspaceId,domains){
 const found=new Map();if(!domains.length)return found;
 try{
  const rows=(await sql(env,`SELECT m.domain,a.cvr,a.row_json FROM company_market_map m JOIN company_accounts a ON 'DK-CVR:'||a.cvr=json_extract(m.row_json,'$.register')
   WHERE m.workspace_id=? AND m.domain IN (SELECT value FROM json_each(?))`,workspaceId,JSON.stringify(domains)).all()).results||[];
  for(const row of rows){
   const saved=parse(row.row_json,{}),url=fileUrl(saved.source?.url);
   if(saved.status==='none')found.set(row.domain,{cvr:row.cvr,none:true,readAt:saved.at});
   else if(saved.status==='file_only'&&url)found.set(row.domain,{cvr:row.cvr,years:[],to:saved.to,url,filedAt:saved.source.filedAt,readAt:saved.at});
   else if(saved.status==='read'&&url)found.set(row.domain,{cvr:row.cvr,years:saved.years,url,filedAt:saved.source.filedAt,readAt:saved.at});
  }
 }catch(error){console.warn('[company-accounts] not shown',String(error?.message||error).slice(0,160));}
 return found;
}
