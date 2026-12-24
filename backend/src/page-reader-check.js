// Daily self-check of LeadIntel's own page readers.
//
// Why it exists (24 Dec 2026): the backup reader had answered 0 of 24 tries in eight company lists and nobody knew,
// and the browser reader is only asked when Firecrawl fails, so neither proves itself in ordinary use before
// Firecrawl's plan ends on 3 Jan 2027. Once a day each reader opens a page of our own site. No other site is asked.
import {fetchWithBrowser} from './browser-reader.js';
import {fetchWithScrapling,scraplingConfigured} from './scrapling.js';
import {recordPlatformError} from './owner-errors.js';

const SITE='https://leadintel.ccgroup.lv';
// This sentence stands on the sign-in page only. The app's address sends a visitor who is not signed in there by
// script, so a browser that ends on the sign-in page with this sentence ran the script and reported the right address.
const SENTENCE='LeadIntel is available by invitation';
export const READER_CHECK_TRIES=3;
const browserOn=env=>typeof env?.BROWSER?.quickAction==='function'&&Boolean(String(env?.BROWSER_READER_PURPOSES||'').trim());
const unexpected=()=>Object.assign(new Error('The reader returned another page'),{code:'UNEXPECTED_PAGE'});

const CHECKS={
  browser:{on:browserOn,async run(env){
    const page=await fetchWithBrowser(env,SITE+'/customer/',{timeoutMs:15000});
    if(new URL(page.url).origin!==SITE||new URL(page.url).pathname.startsWith('/customer')||!page.html.includes(SENTENCE))throw unexpected();
  }},
  // 35 s: long enough for the sleeping service to start, which a page read in a list cannot wait for.
  scrapling:{on:scraplingConfigured,async run(env){
    const page=await fetchWithScrapling(env,SITE+'/',{timeoutMs:35000});
    if(!String(page?.data?.markdown||'').includes(SENTENCE))throw unexpected();
  }}
};

// Called every hour; does nothing for a reader that passed today or failed three times today. The third failure is
// written to the owner's error log, so one slow moment raises no alarm.
export async function runPageReaderChecks(env,{now=Date.now()}={}){
  const day=new Date(now).toISOString().slice(0,10),results={};
  await Promise.all(Object.entries(CHECKS).map(async([reader,check])=>{
    if(!check.on(env)){results[reader]='off';return;}
    const claim=await env.DB.prepare(`INSERT INTO page_reader_checks(day,reader,tries) VALUES(?,?,1)
      ON CONFLICT(day,reader) DO UPDATE SET tries=tries+1,checked_at=CURRENT_TIMESTAMP WHERE ok=0 AND tries<?`).bind(day,reader,READER_CHECK_TRIES).run();
    if(!claim?.meta?.changes){results[reader]='done';return;}
    const started=Date.now();let ok=1,code='';
    try{await check.run(env);}catch(cause){ok=0;code=[cause?.code||cause?.name||'FAILED',cause?.detail].filter(Boolean).join(' ').slice(0,100);}
    await env.DB.prepare('UPDATE page_reader_checks SET ok=?,code=?,ms=? WHERE day=? AND reader=?').bind(ok,code,Date.now()-started,day,reader).run();
    results[reader]=ok?'passed':'failed';
    if(ok)return;
    const row=await env.DB.prepare('SELECT tries FROM page_reader_checks WHERE day=? AND reader=?').bind(day,reader).first();
    if(row?.tries===READER_CHECK_TRIES)await recordPlatformError(env,{source:'scheduler',category:'page_reader',errorCode:'reader_check_failed',
      message:`The ${reader==='browser'?'browser':'backup'} page reader failed its daily check ${READER_CHECK_TRIES} times today (${code}).`,route:reader});
  }));
  return {status:'completed',...results};
}
