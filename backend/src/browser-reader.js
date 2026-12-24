// LeadIntel's own browser page reader: Cloudflare Browser Run, called through the Worker's browser binding.
//
// Why it exists (measured 24 Dec 2026 on eight company lists): pages built by script come back empty from the direct
// reader and from the Scrapling fallback (neither runs JavaScript); Firecrawl was the only reader that opened them,
// and its plan ends on 3 Jan 2027.
//
// Two rules are built in, not configured:
// 1. It never gets past a site that refuses automated readers. Browser Run identifies itself as a bot on every request
//    (headers the caller cannot change), and the caller does not send a refused site here at all.
// 2. It cannot cause a charge. Time is reserved in D1 before a page opens and the reader stops for the day at its
//    allowance: at most 9 minutes a UTC day, which is inside Workers Free (10 minutes a day) and, over 31 days,
//    4 hours 39 minutes of the 10 hours a month Workers Paid includes. A setting can lower the allowance, never raise it.
export const BROWSER_DAY_LIMIT_MS=9*60*1000;
const PAGE_LIMIT_MS=20000,MIN_PAGE_MS=3000,MAX_HTML_CHARS=2_000_000;
const purposes=env=>String(env?.BROWSER_READER_PURPOSES||'').split(',').map(value=>value.trim()).filter(Boolean);
export const browserDayLimit=env=>{const set=Number(env?.BROWSER_READER_DAY_MS);return Number.isFinite(set)&&set>=0?Math.min(BROWSER_DAY_LIMIT_MS,Math.floor(set)):BROWSER_DAY_LIMIT_MS;};
export function browserReaderConfigured(env,purpose=''){
  return typeof env?.BROWSER?.quickAction==='function'&&Boolean(env?.DB)&&purposes(env).includes(purpose);
}
// The service returns the page's HTML without saying which address it ended on or what the site answered. This script,
// run in the page after it has loaded, writes both into the HTML. Without them a script redirect to another site would
// be saved as the first company's own page, and a refusal the browser met would pass as content. A page whose own
// rules stop the script is not used.
const MARK='leadintel-read';
const MARK_SCRIPT=`(()=>{document.querySelectorAll('meta[name="${MARK}"]').forEach(node=>node.remove());const mark=document.createElement('meta');mark.setAttribute('name','${MARK}');mark.setAttribute('content',encodeURIComponent(JSON.stringify({url:location.href,status:performance.getEntriesByType('navigation')[0]?.responseStatus||0})));document.documentElement.prepend(mark);})()`;
const readMark=html=>{try{return JSON.parse(decodeURIComponent(html.match(new RegExp(`<meta name="${MARK}" content="([^"]+)"`))?.[1]||''));}catch{return null;}};
// The browser's own error name (net::ERR_CERT_COMMON_NAME_INVALID) or the service's error number; never its free text,
// which can carry the page address.
const serviceError=body=>{const name=body.match(/net::(ERR_[A-Z0-9_]{3,60})/)?.[1];if(name)return name;
  try{const code=JSON.parse(body)?.errors?.[0]?.code;return Number.isSafeInteger(Number(code))&&code!==''&&code!=null?`error ${Number(code)}`:'';}catch{return '';}};
const failure=(message,extra)=>Object.assign(new Error(message),extra);
const day=now=>new Date(now).toISOString().slice(0,10);

// Returns the rendered HTML of one public page and the address it ended on. Throws with failureKind 'allowance' when today's browser time is used.
export async function fetchWithBrowser(env,url,{signal,timeoutMs=PAGE_LIMIT_MS,now=Date.now()}={}){
  const budget=Math.min(PAGE_LIMIT_MS,Math.floor(Number(timeoutMs)||0));
  if(budget<MIN_PAGE_MS)throw failure('Not enough time left for the browser reader',{failureKind:'timeout',code:'BROWSER_READER_NO_TIME'});
  const limit=browserDayLimit(env),today=day(now);
  // The whole page budget is reserved first, in one statement, so parallel lists cannot overrun the day together.
  const reserved=await env.DB.prepare(`INSERT INTO browser_reader_usage(day,ms,reads) VALUES(?,?,1)
    ON CONFLICT(day) DO UPDATE SET ms=ms+excluded.ms,reads=reads+1,updated_at=CURRENT_TIMESTAMP WHERE ms+excluded.ms<=?`).bind(today,budget,limit).run();
  if(budget>limit||!reserved?.meta?.changes){
    if(budget>limit&&reserved?.meta?.changes)await env.DB.prepare('UPDATE browser_reader_usage SET ms=max(0,ms-?),reads=max(0,reads-1) WHERE day=?').bind(budget,today).run();
    throw failure('Browser reader daily allowance used',{failureKind:'allowance',code:'BROWSER_READER_ALLOWANCE_USED'});
  }
  const started=Date.now();let used=null;
  try{
    const call=env.BROWSER.quickAction('content',{url,gotoOptions:{waitUntil:'networkidle2',timeout:Math.max(1000,budget-1500)},
      // A page that never goes quiet (chat, tracking) is returned as it stands when the load time ends, not failed.
      bestAttempt:true,rejectResourceTypes:['image','media','font'],addScriptTag:[{content:MARK_SCRIPT}]});
    const response=await (signal?Promise.race([call,new Promise((_,reject)=>{
      if(signal.aborted)reject(signal.reason||failure('Browser read canceled',{name:'AbortError'}));
      else signal.addEventListener('abort',()=>reject(signal.reason||failure('Browser read canceled',{name:'AbortError'})),{once:true});
    })]):call);
    const reported=Number(response.headers?.get?.('X-Browser-Ms-Used'));
    if(Number.isFinite(reported)&&reported>=0)used=Math.min(budget,Math.ceil(reported));
    // The status of Cloudflare's service, not of the website: it is kept apart from httpStatus, which callers read as the site's answer.
    // Which error it was is kept: list f30b5a94 (24 Dec 2026) saved six browser failures that could not be told apart,
    // a site whose certificate is broken or a request the service does not accept.
    if(!response.ok){const detail=serviceError(await response.text().catch(()=>''));
      throw failure('Browser reader HTTP failure',{serviceStatus:response.status,failureKind:'http',code:'BROWSER_READER_HTTP',detail:`${response.status}${detail?' '+detail:''}`});}
    const payload=await response.json(),html=typeof payload?.result==='string'?payload.result:'';
    if(payload?.success===false||!html)throw failure('Browser reader returned no page',{failureKind:'blocked_content',code:'BROWSER_READER_EMPTY'});
    const mark=readMark(html);
    // An address that is not a web page is the browser's own error page (chrome-error://), whose text is no evidence.
    if(!/^https?:\/\//.test(mark?.url||''))throw failure('Browser reader could not confirm the page address',{failureKind:'blocked_content',code:'BROWSER_READER_UNCONFIRMED'});
    // This status is the website's own answer, so callers see it as one.
    if(mark.status>=400)throw failure('Website answered HTTP '+mark.status,{status:mark.status,failureKind:'http',code:'BROWSER_READER_SITE_STATUS',publisher:true});
    return {html:html.slice(0,MAX_HTML_CHARS),url:mark.url,browserMs:used??Math.min(budget,Date.now()-started)};
  }finally{
    // Give back what was reserved and not used. Without a reported figure the wall time counts; a read cut off by the
    // caller keeps its whole reservation, because the browser may run on to its own time limit.
    const spent=used??(signal?.aborted?budget:Math.min(budget,Date.now()-started));
    if(spent<budget)await env.DB.prepare('UPDATE browser_reader_usage SET ms=max(0,ms-?) WHERE day=?').bind(budget-spent,today).run().catch(()=>{});
  }
}
