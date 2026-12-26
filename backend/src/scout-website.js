// A supplied URL needs publisher evidence, not a second paid search for its name.
import {scoutScope} from './scout-discovery.js';
import {scoutPublisher,scoutIndexSource,scoutPublicCapture,scoutFallbackOutcome,scoutGapLink} from './scout-primary.js';
import {fetchDirectPublicPage,readCompanyPage,readPublicBuyerPage} from './service-integrations.js';
import {fastCompanyPage} from './fast-research-evidence.js';
import {contactError} from './website-contact-store.js';

const host=url=>new URL(url).hostname.replace(/^www\./,'');
// The first reading is enough from 600 characters on; the second one is kept whenever it says more than the first.
const fullerPage=()=>{let first=-1;return page=>{const length=String(page?.markdown||'').trim().length;if(first>=0)return length>first;first=length;return length>=600;};};
const refused=()=>contactError('Use a readable public company page on the same website.',422,'SCOUT_SOURCE_REFUSED');

export function websiteScout(env,{workspaceId,guard,fresh},url,metered){
 if(env.SCOUT_WEBSITE_SCAN!=='on'||!scoutScope(env,workspaceId))return null;
 // Legacy HTTP and directory scans remain listing inputs, never Scout publisher proof.
 if(!url.startsWith('https:')||scoutIndexSource(url))return null;
 if(!scoutPublisher(url))throw refused();
 const allowed=next=>scoutPublisher(next)&&host(next)===host(url);
 const read=async(requested,{signal,cached,purpose='website_contacts',directOnly=false})=>{
  if(!allowed(requested))throw refused();
  await guard();
  signal.throwIfAborted();
  if(!fresh&&requested!==url&&env.SCOUT_DISCOVERY_V2==='on')
   cached=await fastCompanyPage(env,workspaceId,requested,host(requested));
  const raw=cached&&scoutPublicCapture(cached.data,requested)?cached:
   metered&&!directOnly?await (purpose==='website_scan'?readCompanyPage:readPublicBuyerPage)(env,workspaceId,requested,{signal,purpose,respectPublisherRefusal:true,
    // A front page of one or two lines is usually built by script: it is opened once more by a reader that runs scripts.
    ...(purpose==='website_scan'?{totalTimeoutMs:25000,enough:fullerPage()}:{totalTimeoutMs:12000})}):
    await fetchDirectPublicPage(requested,{signal:AbortSignal.any([signal,AbortSignal.timeout(10000)]),allowRedirect:allowed});
  signal.throwIfAborted();
  await guard();
  const trace=raw.researchTrace||[];
  const reader=trace.find(item=>['succeeded','reused'].includes(item.status))?.provider||'direct';
  if(!raw?.data||!scoutPublicCapture(raw.data,requested,{recovery:reader==='firecrawl'}))throw refused();
  const p=raw.data;
  const actual=p.metadata?.finalURL||p.metadata?.finalUrl||p.finalURL||p.finalUrl||p.metadata?.url||p.url||p.metadata?.sourceURL||p.sourceURL;
  return {...raw,data:{...p,url:actual},scout:{reader,fallback:scoutFallbackOutcome(trace)}};
 };
 return {read,allowed,v2:env.SCOUT_DISCOVERY_V2==='on'};
}

export function scoutBriefPages(homepage,standard,allowed,v2=false){
 const links=[];
 for(const raw of homepage.links||[]){
  let link;
  try{link=new URL(raw?.url||raw,homepage.url);}catch{continue;}
  if(!allowed(link.href))continue;
  link.hash='';link.search='';
  if(!/\.(?:pdf|jpe?g|png|gif|svg|zip)$/i.test(link.pathname))links.push(link.href);
 }
 const pages=new Set(standard.filter(u=>allowed(u)&&links.includes(u)&&u!==homepage.url));
 // Fill empty slots with evidence for the brief's operations and address fields.
 if(v2&&pages.size<3){
  // Local staff and purchasing links can use an empty slot, direct only.
  const extra=links.find(u=>u!==homepage.url&&!pages.has(u)&&
   /(?:^|\/)(?:kontakta|kontakt|inkop|inköp|medarbetare|ledning|personal|leverantorer|procurement|our-people|yhteystiedot|mitarbeiter|ansatte)(?:[_.\/-]|$)/iu.test(new URL(u).pathname));
  if(extra)pages.add(extra);
 }
 for(const gap of ['manufacturing','headquarters']){
  if(pages.size>=3)break;
  const next=scoutGapLink(homepage.url,[gap],links.filter(u=>!pages.has(u)));
  if(next)pages.add(next);
 }
 return [...pages].slice(0,3);
}
