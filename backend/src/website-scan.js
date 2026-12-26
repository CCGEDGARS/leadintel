import {websiteScout} from './scout-website.js';
import S from '../../customer/website-scanning.js';
import {fetchDirectPublicPage,readPublicBuyerPage} from './service-integrations.js';
import {productionProvider,bulkTierModel} from './copilot-service.js';
import {allowFullResearch} from './research-strategy.js';
import {contactRequestGuard} from './contact-operation-authority.js';
import {sha256} from './security.js';
import {findCrmCompanyByDomain,upsertCrmCompany} from './crm.js';
import {contactError,contactSql} from './website-contact-store.js';
import {fastCompanyPage} from './fast-research-evidence.js';
import {buildCompanyBrief} from './website-company-brief.js';
import {searchCompanyPublicly} from './website-public-evidence.js';

function looksLikeDirectory(page){
 return /\b(?:directory|rankings?|member list|companies listed|top \d+ companies)\b/i.test(page.title+' '+page.text.slice(0,1200));
}
// A menu entry reads "[Docking for vessels](https://…)" in the page text; the customer saw that markup as the company's
// description (live scan, 26 Dec 2026). A line that is only a link, heading or list mark gives its words. A sentence
// with a link inside keeps its markup, since the quote must stand in the page, and is chosen last.
function readableLine(line){
 return line.trim().replace(/^(?:[#>*+-]+\s+)+/,'').replace(/^!?\[([^\]]*)\]\([^)]*\)$/,'$1').replace(/^\*\*([^*]+)\*\*$/,'$1').trim();
}
// A title part that is a slogan around the brand ("Acme: Custom Print On Demand", "Welcome to ACME Global") became the
// company name, and every later people search used it. The words that spell the site's own domain are the name then.
// A plain name stays whole ("Acme Steel", "Acme & Sons A/S").
export function brandFromSlogan(name,domain){
 const compact=s=>s.toLowerCase().replace(/ß/g,'ss').replace(/ø/g,'o').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');
 const labels=String(domain||'').toLowerCase().replace(/^www\./,'').split('.'),site=compact(labels.at(-2)?.length>3||labels.length<3?labels.at(-2)||'':labels[0]);
 const words=name.split(/\s+/);
 if(site.length<3||new RegExp('(?:^|\\s)'+LEGAL_SUFFIX+'$','u').test(name))return name;
 for(let from=0;from<words.length;from++)for(let to=from+1;to<=Math.min(words.length,from+5);to++){
  const run=words.slice(from,to).join(' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,'');
  if(compact(run)!==site)continue;
  const before=words.slice(0,from),slogan=/[:·•!?,]/.test(name.replace(run,''))||words.length>5||before.some(w=>/^\p{Ll}/u.test(w)&&!/^(?:van|von|de|der|den|af|av|the|and|og|und)$/.test(w));
  return slogan?run:name;
 }
 return name;
}
// Which company a front page belongs to. Every rule needs the name printed on the page itself, and the surest comes first:
// a part of the title that fits the address, the legal name that fits the address, a legal name in the title, the words that
// spell the address, and the one legal name the page prints. On 700 saved front pages the first rule alone named two of
// three sites, and a customer who scanned one of the others read "No companies found" (live, 26 Dec 2026).
const PAGE_WORD=/^(?:home|homepage|home ?page|welcome|front ?page|index|forside|forsiden|hjem|start|startseite|startsida|hem|sākums|kontakt|contact|om os|about(?: us)?|über uns)$/i;
export function homepageName(page){
 if(looksLikeDirectory(page))return '';
 page={...page,url:new URL('/',page.url).href};
 const host=S.domain(page.url),fold=v=>String(v).toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim(),text=' '+fold(page.text)+' ',printed=name=>fold(name).length>1&&text.includes(' '+fold(name)+' ');
 const parts=String(page.title||'').split(S.TITLE_PARTS).map(s=>s.trim().replace(/^(?:velkommen til|welcome to|willkommen bei|välkommen till)\s+/i,'').replace(/[.,;!\s]+$/,'')).filter(s=>s.length>1&&s.length<=100&&!PAGE_WORD.test(s));
 const own=part=>host.replace(/[^a-z0-9.]/g,'').startsWith(part.toLowerCase().replace(/[^a-z0-9]/g,'')+'.')?0:1;
 const legal=legalCompanyName(page.text,host);
 for(const part of [...parts].sort((a,b)=>own(a)-own(b)))if(!/\.\p{L}{2,}$/u.test(part)&&S.assessIdentity({name:part},page).verified){
  const brand=shortBrand(brandFromSlogan(part,host),host,page.text);
  return legal&&brand===S.readableHost(host)?legal:brand;
 }
 if(legal)return legal;
 const names=legalNames(page.text),suffixed=new RegExp('(?:^|\\s)'+LEGAL_SUFFIX+'$','u');
 for(const part of parts)if(suffixed.test(part)&&part.split(/\s+/).length<=7&&printed(part))return part;
 // "EGIL RASMUSSEN KØBENHAVN" for er-kbh.dk and "Græs" for græs.dk: a title part, or up to five words of it, in the address.
 for(const part of parts){
  const words=part.split(/\s+/);
  for(let size=Math.min(5,words.length);size;size--)for(let from=0;from+size<=words.length;from++){
   const run=words.slice(from,from+size).join(' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,'');
   if(/^\p{Lu}|^\d/u.test(run)&&!PAGE_WORD.test(run)&&S.spellsDomain(run,host)&&printed(run))return run;
  }
 }
 // A company with a legal form that is not in the address ("Søren O Stål & Montage ApS" at staalogmontage.dk) is the owner
 // when its name stands with its own contact or register details, or shares a word with the title. A company that a news
 // line mentions is not: an authority's front page got the name of a firm it had fined.
 const ranked=[...names].sort((a,b)=>b[1]-a[1]),lead=ranked[0];
 if(lead&&(ranked.length===1||lead[1]>=2*ranked[1][1])){
  const plain=String(page.text).replace(/\s+/g,' '),title=' '+fold(page.title)+' ';
  const details=/\b(?:CVR|SE-nr|HRB|HRA|USt|VAT|Org\.? ?nr|Reg\.? ?nr|Tlf|Telefon|Tel|Phone|E-?mail)\b|@|\b(?:D-|DK-)?\d{4,5} \p{Lu}\p{Ll}/u;
  let at=-1,beside=false;while(!beside&&(at=plain.indexOf(lead[0],at+1))>=0)beside=details.test(plain.slice(at+lead[0].length,at+lead[0].length+140));
  if(beside||fold(lead[0]).split(' ').some(w=>w.length>4&&title.includes(' '+w+' ')))return lead[0];
 }
 return '';
}
// "Titan is your reliable partner in steel constructions" at titan-wind.com is Titan: of a sentence, the word that begins
// the address stays. "Hallenbau für Industrie" at jb-hallenbau.de names a trade: the page's own words for the address count, then the address.
function shortBrand(name,host,text){
 const words=name.split(/\s+/);
 if(words.length<4||new RegExp('(?:^|\\s)'+LEGAL_SUFFIX+'$','u').test(name)||!/\s(?:is|are|er|ist|sind|has|have|har|your|our|din|dit|jeres|vores|ihr|ihre|unser|unsere|til|für|for|from|fra|in|i|ab|at)\s/i.test(name))return name;
 const compact=v=>v.toLowerCase().replace(/ß/g,'ss').replace(/ø/g,'o').replace(/æ/g,'ae').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');
 const label=compact(S.readableHost(host).split('.').at(-2)||''),bare=w=>w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,'');
 const first=words.map(bare).find(w=>w.length>3&&/\p{Lu}|^\d/u.test(w)&&label.startsWith(compact(w)));
 if(first)return first;
 const said=String(text).slice(0,20000).split(/\s+/);
 for(let from=0;from<said.length;from++)for(let size=1;size<5;size++){const run=bare(said.slice(from,from+size).join(' '));if(/^[\p{Lu}\d]/u.test(run)&&!run.includes('.')&&compact(run)===label)return run;}
 return S.readableHost(host);
}
function legalNames(text){
 const counts=new Map(),plain=String(text||'').slice(0,40000).replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/\*\*/g,' ').replace(/[ \t]+/g,' ');
 for(const match of plain.matchAll(new RegExp(String.raw`((?:[\p{Lu}0-9][\p{L}0-9&.'’-]*[ \t]+(?:(?:&|og|und|and)[ \t]+)?){1,5})(${LEGAL_SUFFIX})(?=[\s,.;)\]*|]|$)`,'gu'))){
  const words=match[1].trim().split(/\s+/),cut=words.findLastIndex(w=>/[.:;!?]$/.test(w)&&w.replace(/[^\p{L}]/gu,'').length>3),name=[...words.slice(cut+1),match[2]].join(' ').replace(/^(?:Copyright|©|Firma|Die|Der|The|Hos|Bei|Velkommen til)\s+/i,'').replace(/^(?:19|20)\d\d\s+/,'');
  if(name.length>match[2].length+2)counts.set(name,(counts.get(name)||0)+1);
 }
 return counts;
}
function groundedHomepage(page){
 const name=homepageName(page);
 if(!name)return null;
 const named=line=>line.toLowerCase().includes(name.toLowerCase());
 const lines=page.text.split('\n').map(readableLine).filter(s=>named(s)&&s.length<=700);
 // The line is shown to the customer as the description: a sentence first, then any longer line, then the bare name.
 const line=lines.find(s=>s.length>=name.length+25&&!s.includes('](')&&/\s\S+\s\S+\s.*[.!?]$/.test(s))||lines.find(s=>s.length>=name.length+25)||lines[0];
 return {pageType:'company',identity:name,companies:[{name,quote:line||name,website:page.url}]};
}

// A homepage title is often a slogan ("Industriebau & Stahlbau vom Profi", lg-industriebau.de) or a name with a
// tagline ("Holtkamp Stahlkonstruktionen: Stahlbau, Hallenbau und Spezialbau"); both became the CRM company name
// on 22 Dec 2026 and every later name search (Apollo, LinkedIn) used it. The legal name the page itself publishes
// ("Holtkamp Stahlkonstruktionen GmbH") is preferred when its words match the site's own domain.
const LEGAL_SUFFIX=String.raw`(?:GmbH\s*&\s*Co\.\s*KG|GmbH|gGmbH|AG|SE|KGaA|KG|OHG|UG(?:\s*\(haftungsbeschränkt\))?|A\/S|ApS|AB|ASA|AS|Oy|Oyj|Ltd\.?|Limited|SIA|UAB|OÜ|B\.V\.|N\.V\.|S\.A\.|Sp\. z o\.o\.)`;
export function legalCompanyName(text,domain){
 const label=String(domain||'').toLowerCase().replace(/^www\./,'').split('.')[0];
 const compact=s=>s.toLowerCase().replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue').replace(/ß/g,'ss').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
 // The domain's first word is its distinguishing name ("mueller" in mueller-stahlbau.de); a shared trade word
 // ("stahlbau") would admit a partner such as "Schmidt Stahlbau GmbH" named on the same page (Codex, PR 1384).
 const site=compact(label),lead=compact(label.split('-')[0]);
 if(!site)return '';
 // A name stays on one line: navigation above it ("Home\nKontakt\nHoltkamp …") is not part of it (Codex, PR 1384).
 const pattern=new RegExp(String.raw`((?:[\p{Lu}0-9][\p{L}0-9&.'’-]*-?[ \t]+){1,5})(${LEGAL_SUFFIX})(?=[\s,.;)\]*]|$)`,'gu');
 const plain=String(text||'').slice(0,40000).replace(/\[([^\]]+)\]\([^)]*\)/g,'$1').replace(/\*\*/g,' ').replace(/(\p{Ll})-\s+(\p{Ll})/gu,'$1$2').replace(/[ \t]+/g,' ');
 const counts=new Map();
 for(const match of plain.matchAll(pattern)){
  let words=match[1].trim().split(/\s+/);
  // A sentence ends before the name: "… und Montage. LG Industriebauservice GmbH". A short abbreviation ("Ed.") does not end one.
  const cut=words.findLastIndex(w=>/[.:;!?]$/.test(w)&&w.replace(/[^\p{L}]/gu,'').length>3);
  if(cut>=0)words=words.slice(cut+1);
  // Drop leading words until the rest matches the domain ("Seit 1974 bietet die Holtkamp …" keeps "Holtkamp …").
  for(let i=0;i<words.length;i++){
   const base=words.slice(i).join(' ');
   if(base.length<2||/^\d/.test(words[i])||/^(?:Die|Der|Das|The|Copyright|Alle|All|Von|By|Firma)$/i.test(words[i]))continue;
   const key=compact(base);
   if(!(key===site||key.startsWith(site)||site.startsWith(key)&&key.length>=4||lead.length>=3&&key.includes(lead)||S.spellsDomain(base+' '+match[2],domain)))continue;
   const name=(base+' '+match[2]).replace(/\s+/g,' ').trim();
   counts.set(name,(counts.get(name)||0)+1);break;
  }
 }
 return [...counts].sort((a,b)=>b[1]-a[1]||a[0].length-b[0].length)[0]?.[0]||'';
}

export async function scanWebsite(request,env,context,body){
 const url=S.safeUrl(body.url),domain=S.domain(url);
 if(!url)throw contactError('Enter a public website URL.',400);
 const guard=await contactRequestGuard(request,env,context);
 const scope={...context,guard,writeAuthority:guard.writeAuthority};
 const scanId=body.scanId;
 if(scanId!==undefined&&(typeof scanId!=='string'||!(/^[a-zA-Z0-9-]{1,100}$/).test(scanId)))throw contactError('Invalid scan ID.',400);
 const key=await sha256(scanId?JSON.stringify([url,scanId]):url),token=crypto.randomUUID(),now=Date.now();
 await guard();
 await contactSql(env,'DELETE FROM website_scan_requests WHERE expires_at<=?',now).run();
 const claim=await contactSql(env,'INSERT INTO website_scan_requests(workspace_id,url_hash,token,expires_at) VALUES(?,?,?,?) ON CONFLICT DO NOTHING',scope.workspaceId,key,token,now+120000).run();
 if(!claim.meta.changes){
  const other=await contactSql(env,'SELECT result_json FROM website_scan_requests WHERE workspace_id=? AND url_hash=?',scope.workspaceId,key).first();
  if(!other?.result_json)return {pending:true};
  const result=JSON.parse(other.result_json);
  if(result.fastResearch){
   const company=await findCrmCompanyByDomain(env.DB,scope.workspaceId,domain);
   if(!company||company.id!==result.rows[0].crmId||company.company_name!==result.rows[0].name)throw contactError('Company identity changed. Review the saved website.');
  }
  await guard();return result;
 }
 try{
  const scan=await identifyWebsite(request,env,scope,{url,domain,fresh:Boolean(scanId)});
  await guard();
  await contactSql(env,'UPDATE website_scan_requests SET result_json=?,expires_at=? WHERE workspace_id=? AND url_hash=? AND token=?',JSON.stringify(scan),Date.now()+120000,scope.workspaceId,key,token).run();
  return scan;
 }catch(error){
  await contactSql(env,'DELETE FROM website_scan_requests WHERE workspace_id=? AND url_hash=? AND token=?',scope.workspaceId,key,token).run();
  throw error;
 }
}

// The company of a front page as a result row. The person asked for this address, so when neither the page nor the AI names
// its company, the address itself stands as the name: it is true, the score and the buyer search work from the domain, and
// the scan never ends with an empty table for a readable company site.
function siteRow(name,page){
 const line=page.text.split('\n').map(readableLine).find(s=>s.length>=40&&s.length<=700&&/[.!?]$/.test(s)&&!s.includes(']('))||'',quote=page.text.includes(name)?name:line;
 return {id:'scan-0-'+S.domain(page.url).replace(/[^a-z0-9]+/g,'-').slice(0,70),name,website:page.url,sourceUrl:page.url,quote:line||quote,description:line.slice(0,400),descriptionQuote:line,descriptionSourceUrl:page.url,person:'',fit:'unknown',fitReason:'',identityStatus:'unchecked',identityEvidence:'',selected:true};
}
const THIN_PAGE=600;
const REFUSED_BY_SITE=[401,403,429,451];
// "Official Brandor® Shop US" is a shop's title in a search result; the words that spell the address are the company.
function brandInTitle(name,host){
 const words=name.replace(/[®™©]/g,'').split(/\s+/).filter(Boolean);
 if(!/\b(?:official|shop|store|online|website|webshop)\b/i.test(name))return name;
 for(let size=1;size<words.length;size++)for(let from=0;from+size<=words.length;from++){const run=words.slice(from,from+size).join(' ');if(S.spellsDomain(run,host))return run;}
 return name;
}
// A sentence that says what the company is, before any sentence that only names it.
function aboutSentence(evidence,name){
 const brand=name.toLowerCase(),said=evidence.flatMap(e=>(e.text.match(/[^.!?\n]{30,350}[.!?]/g)||[]).map(text=>({url:e.url,text:text.replace(/\s+/g,' ').trim()}))).filter(s=>s.text.toLowerCase().includes(brand)&&!/[\[\]|#]|\bcookie|\bprivacy|(?: - .*){3}/i.test(s.text));
 return said.find(s=>/\s(?:is|are|er|ist|är|makes?|designs?|produces?|manufactures?|operates?|provides?|sells?|offers?)\s/i.test(s.text))||said[0]||{url:evidence[0].url,text:''};
}
const FRONT_PAGE=/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/?|(?:index|default|forside|home|start|startseite)(?:\.\w+)?\/?)?$/i;
// A page inside a company's own site (its contact, about or product page) belongs to the company, which its front page names.
const INNER_PAGE=/(?:^|[\/_.-])(?:kontakt|contact|about|om-os|om|om-oss|ueber-uns|uber-uns|unternehmen|company|firma|profil|profile|team|medarbejdere|staff|people|ydelser|services?|leistungen|products?|produkter|produkte|references?|referencer|referenzen|cases|projekter|projects|news|nyheder|career|karriere|job|impressum)(?:$|[\/_.-])/i;
async function identifyWebsite(request,env,scope,{url,domain,fresh,moves=0}){
 const {guard,workspaceId}=scope;
 const known=await findCrmCompanyByDomain(env.DB,workspaceId,domain);
 // Only a prior scan of this exact company page can establish its type without a new read.
 const cached=!fresh&&await fastCompanyPage(env,workspaceId,url,domain);
 let metered=true;
 try{await allowFullResearch(env,workspaceId);}catch(error){if(error.code!=='FULL_RESEARCH_DISABLED')throw error;metered=false;}
 await guard();
 const signal=AbortSignal.any([request.signal,AbortSignal.timeout(50000)]);
 // "firm.dk" that sends its readers to "firm.com" is the same company at its main address, so that address is scanned. A
 // front page that sends them to a differently named site says so, with the address to scan instead.
 const movedSite=async()=>{
  if(!FRONT_PAGE.test(new URL(url).pathname)||moves>0)return null;
  const page=await fetchDirectPublicPage(url,{signal}).catch(()=>null),next=S.safeUrl(page?.data?.metadata?.url),to=S.domain(next),label=d=>d.split('.').at(-2);
  await guard();
  if(!to||to===domain)return null;
  if(label(to)!==label(domain))throw contactError('This address sends visitors to '+to+'. Scan that address instead.',422,'CONTACT_SITE_MOVED');
  return identifyWebsite(request,env,scope,{url:next,domain:to,fresh,moves:1});
 };
 // Any website the user picks gets a result (owner, 26 Dec 2026). A site that refuses automatic reading, or that no reader
 // can open, is described by what public sources say about its address. A site that refuses exists, so its
 // company can always be researched further. An address that no reader opens and nobody writes about is usually mistyped.
 let searched;
 const publicEvidence=()=>searched||=metered?searchCompanyPublicly(env,workspaceId,domain,{signal}):Promise.resolve({evidence:[],searched:false});
 const unreadSite=async reason=>{
  const {evidence,searched:answered}=await publicEvidence();await guard();
  if(!evidence.length&&reason!=='refused')return null;
  const site=new URL('/',url).href,own=evidence.find(e=>S.domain(e.url)===domain&&FRONT_PAGE.test(new URL(e.url).pathname));
  const kept=known&&(known.source==='website_scan'?brandInTitle(known.company_name,domain):known.company_name);
  const name=kept||own&&brandInTitle(homepageName({url:site,title:own.title,text:own.title+'\n'+own.text}),domain)||S.readableHost(domain);
  const company=known&&kept===known.company_name?known:(await upsertCrmCompany(env.DB,scope,{company_name:name,website:site,domain,source:'website_scan'})).company;
  if(['suppressed','archived'].includes(company.lifecycle_status))throw contactError('Review the company’s CRM status before starting contact research.');
  const about=evidence.length?aboutSentence(evidence,name):{url:site,text:''},ai=await productionProvider(env,workspaceId).catch(()=>null);
  await guard();
  const row={...siteRow(company.company_name,{url:site,text:about.text}),quote:about.text||evidence[0]?.title||company.company_name,sourceUrl:about.url,description:about.text.slice(0,400),descriptionQuote:about.text,descriptionSourceUrl:about.url,
   crmId:company.id,identityUrl:site,identityStatus:'verified',identityEvidence:'The website address you entered.',siteReading:reason,publicEvidence:evidence};
  return {url,rows:[row],fastResearch:true,fitAllowed:Boolean(ai),notice:!evidence.length?'This website does not allow automatic reading, and '+(answered?'no other public source describes the company at this address.':'the public search did not answer. Scan again in a minute, or check Integrations.')+' Without a source there is no score; Find buyers can still search.':reason==='refused'?'This website does not allow automatic reading. The result rests on what other public sources say about the company.':'This website could not be read. The result rests on what other public sources say about the company.'};
 };
 // Scout reads first. A refused URL or capture (sign-in, token, another
 // domain, restricted text) stays refused. Any other Scout failure (timeout,
 // provider or reader error) falls back to the ordinary scanner for the same URL.
 let scout=websiteScout(env,{...scope,fresh},url,metered),scoutFallback='';
 let raw;
 try{
  if(scout){
   try{raw=await scout.read(url,{signal,cached,purpose:'website_scan'});}
   catch(error){
    if(error.code==='SCOUT_SOURCE_REFUSED'){const moved=await movedSite();if(moved)return moved;}
    // The site itself said no to automatic reading. It is not asked again in any other way; what others publish about
    // the company answers instead.
    if(error.code==='SCOUT_SOURCE_REFUSED'&&REFUSED_BY_SITE.includes(error.status)){const known=await unreadSite('refused');if(known)return known;}
    if(error.code==='SCOUT_SOURCE_REFUSED')throw contactError('Use a readable public company page on the same website.',422,error.code);
    if(error.status===499||signal.aborted||error.code?.startsWith('CONTACT_'))throw error;
    scout=null;scoutFallback='failed';
   }
  }
  if(!scout)raw=cached||(metered?await readPublicBuyerPage(env,workspaceId,url,{signal,purpose:'website_scan'}):await fetchDirectPublicPage(url,{signal}));
 }
 catch(error){
  if(error.code?.startsWith('CONTACT_')||error.status===499)throw error;
  const known=await unreadSite(REFUSED_BY_SITE.includes(error.status)?'refused':'unreadable');if(known)return known;
  throw contactError(metered?'No website could be read at this address, and '+((await publicEvidence()).searched?'no public source describes it. Check the address.':'the public search did not answer. Check the address, or scan again in a minute.'):'Direct reading failed. Metered web extraction is disabled in Search strategy.',error.status||502);}
 await guard();
 const data=raw.data,actual=S.safeUrl(data.url||data.metadata?.sourceURL||url);
 if(actual&&S.domain(actual)!==domain){const moved=await movedSite();if(moved)return moved;}
 if(!actual||S.domain(actual)!==domain)throw contactError('The site redirected to another domain. Review its official URL before scanning.');
 const page={url:actual,title:String(data.title||data.metadata?.title||''),text:String(data.markdown||''),links:data.links||[]};
 if(page.text.trim().length<40){const known=await unreadSite('unreadable');if(known)return known;}
 if(page.text.trim().length<40)throw contactError('The page returned too little readable content to identify a company.',422);
 // The address asked for decides too: a front page may send its readers on to "/dk/velkommen".
 const path=new URL(actual).pathname,front=FRONT_PAGE.test(path)||FRONT_PAGE.test(new URL(url).pathname);
 const fromFront=async()=>({...await identifyWebsite(request,env,scope,{url:new URL('/',actual).href,domain,fresh}),url});
 if(!front&&INNER_PAGE.test(path)&&!looksLikeDirectory(page))return fromFront();
 let extracted=front?groundedHomepage(page):null;
 if(!extracted)try{
  await guard();await allowFullResearch(env,workspaceId);
  const ai=await productionProvider(env,workspaceId);
  if(!ai)throw contactError('Connect an AI engine to extract companies from this page, or enter the company homepage.',422);
  // Page extraction is copy-work: the provider's small tier reads it (owner cost
  // decision, 4 Dec 2026). Outcome guarantee (owner, 5 Dec 2026): an unusable
  // small-tier answer retries once on the selected model, so routing never
  // costs a scan result.
  const routed=bulkTierModel(ai);
  const result=await ai.generate({...S.buildPrompt(page,null,S.MAX_COMPANIES),maxOutputTokens:10000,signal,...routed});
  try{extracted=S.parseScanResponse(result.text||result.output_text);}
  catch(cause){
   if(!routed.model)throw cause;
   const retry=await ai.generate({...S.buildPrompt(page,null,S.MAX_COMPANIES),maxOutputTokens:10000,signal});
   extracted=S.parseScanResponse(retry.text||retry.output_text);
  }
 }catch(error){
  // A readable front page needs no AI to be scanned: without an answer the address names the company.
  if(!front||looksLikeDirectory(page)||signal.aborted||error.code?.startsWith('CONTACT_')||[401,403].includes(error.status))throw error;
  extracted={pageType:'company',companies:[]};
 }
 let rows=S.parseExtraction(extracted,page);
 if(!front&&!looksLikeDirectory(page)&&rows.length<2&&(!rows.length||extracted.pageType==='company'))return fromFront();
 let single=front&&Boolean(extracted.identity);
 if(front&&!single&&rows.length<2&&(!rows.length||extracted.pageType==='company')){
  const name=rows[0]?.name||S.readableHost(domain);
  rows=[{...siteRow(name,page),...(rows[0]?{quote:rows[0].quote,description:rows[0].description,descriptionQuote:rows[0].descriptionQuote}:{})}];single=true;
 }else if(single&&!rows.length)rows=[siteRow(extracted.identity,page)];
 if(single)rows[0].website=page.url;
 const notice=(scout?'Scout · '+(raw.scout.reader==='firecrawl'?'Firecrawl · ':''):scoutFallback?'Standard reader · ':'')+S.scanCoverage(page,rows);
 const evidence=scout?{scout:raw.scout}:scoutFallback?{scoutFallback}:{};
 if(!single){await guard();return {...evidence,url,rows,notice,fitAllowed:metered};}
 const row=rows[0];
 const legal=legalCompanyName(page.text,domain);
 // A name taken from the page title gives way to the legal name the same page publishes. A CRM record that an
 // earlier scan named after this title is renamed the same way; a name someone typed or saved elsewhere is kept.
 const titled=name=>Boolean(name)&&page.title.toLowerCase().includes(String(name).toLowerCase())&&!/\b(?:GmbH|AG|A\/S|ApS|AB|AS|Ltd|SIA|Oy)\b/.test(name);
 if(legal&&titled(row.name))row.name=legal;
 const renameKnown=known&&legal&&known.source==='website_scan'&&titled(known.company_name)&&known.company_name!==legal;
 // One address is one company: a record someone saved for this domain keeps its name. It used to stop the scan with
 // "saved under another name", also when only the spelling differed.
 await guard();
 const company=(!renameKnown&&known)||(await upsertCrmCompany(env.DB,scope,{company_name:row.name,website:actual,domain,source:'website_scan'})).company;
 if(['suppressed','archived'].includes(company.lifecycle_status))throw contactError('Review the company’s CRM status before starting contact research.');
 Object.assign(row,{officialText:S.leadingText(page.text,4500),name:company.company_name,crmId:company.id,website:actual,identityUrl:actual,identityEvidence:page.title,identityStatus:'verified'});
 // Step 2 summary: business, model, size, HQ and ownership, each quoted from a checked source. Best effort: a
 // failed brief never blocks the verified company or Find buyers.
 const ai=metered?await productionProvider(env,workspaceId).catch(()=>null):null;
 row.brief=await buildCompanyBrief(env,workspaceId,{company:{name:company.company_name,domain},homepage:{url:actual,text:page.text,links:page.links},metered,ai,signal,scout}).catch(()=>null);
 // The short description under the company name is the checked summary line with its own source, not the first page line.
 const what=row.brief?.fields?.whatTheyDo;
 if(what?.text&&S.safeUrl(what.url))Object.assign(row,{description:what.text.slice(0,400),descriptionQuote:what.quote||what.text,descriptionSourceUrl:what.url});
 // A front page of one or two lines (a country chooser, a page built by script) carries too little to score the company.
 if(page.text.trim().length<THIN_PAGE){const {evidence}=await publicEvidence();if(evidence.length)row.publicEvidence=evidence;}
 if(scout&&row.brief)row.brief.receipts.unshift(
  {provider:'scout',operation:'publisher_check',status:'succeeded',results:1},
  {provider:raw.scout.reader,operation:'extract',status:raw.scout.reader==='saved'?'reused':'succeeded',results:1}
 );
 await guard();
 return {...evidence,url,rows,fastResearch:true,notice,fitAllowed:Boolean(ai)};
}
