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
function groundedHomepage(page){
 if(looksLikeDirectory(page))return null;
 const candidates=page.title.split(/\s+[–—-]\s+|[|]/).map(s=>s.trim());
 for(const name of candidates){
  if(/^(?:home|homepage|welcome|front page|forside|startseite)$/i.test(name)||name.includes('.')||name.length<2||name.length>100||!S.assessIdentity({name},page).verified)continue;
  const brand=brandFromSlogan(name,S.domain(page.url)),named=line=>line.toLowerCase().includes(brand.toLowerCase());
  const lines=page.text.split('\n').map(readableLine).filter(s=>named(s)&&s.length<=700);
  // The line is shown to the customer as the description: a sentence first, then any longer line, then the bare name.
  const line=lines.find(s=>s.length>=brand.length+25&&!s.includes('](')&&/\s\S+\s\S+\s.*[.!?]$/.test(s))||lines.find(s=>s.length>=brand.length+25)||lines[0];
  if(line)return {pageType:'company',companies:[{name:brand,quote:line,website:page.url}]};
 }
 return null;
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
   if(!(key===site||key.startsWith(site)||site.startsWith(key)&&key.length>=4||lead.length>=3&&key.includes(lead)))continue;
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

async function identifyWebsite(request,env,scope,{url,domain,fresh}){
 const {guard,workspaceId}=scope;
 const known=await findCrmCompanyByDomain(env.DB,workspaceId,domain);
 // Only a prior scan of this exact company page can establish its type without a new read.
 const cached=!fresh&&await fastCompanyPage(env,workspaceId,url,domain);
 let metered=true;
 try{await allowFullResearch(env,workspaceId);}catch(error){if(error.code!=='FULL_RESEARCH_DISABLED')throw error;metered=false;}
 await guard();
 const signal=AbortSignal.any([request.signal,AbortSignal.timeout(50000)]);
 // Scout reads first. A refused URL or capture (sign-in, token, another
 // domain, restricted text) stays refused. Any other Scout failure (timeout,
 // provider or reader error) falls back to the ordinary scanner for the same URL.
 let scout=websiteScout(env,{...scope,fresh},url,metered),scoutFallback='';
 let raw;
 try{
  if(scout){
   try{raw=await scout.read(url,{signal,cached,purpose:'website_scan'});}
   catch(error){
    if(error.code==='SCOUT_SOURCE_REFUSED')throw contactError('Use a readable public company page on the same website.',422,error.code);
    if(error.status===499||signal.aborted||error.code?.startsWith('CONTACT_'))throw error;
    scout=null;scoutFallback='failed';
   }
  }
  if(!scout)raw=cached||(metered?await readPublicBuyerPage(env,workspaceId,url,{signal,purpose:'website_scan'}):await fetchDirectPublicPage(url,{signal}));
 }
 catch(error){
  if(error.code?.startsWith('CONTACT_')||error.status===499)throw error;
  throw contactError(metered?'The website could not be read. Check the URL or try its official homepage.':'Direct reading failed. Metered web extraction is disabled in Search strategy.',error.status||502);}
 await guard();
 const data=raw.data,actual=S.safeUrl(data.url||data.metadata?.sourceURL||url);
 if(!actual||S.domain(actual)!==domain)throw contactError('The site redirected to another domain. Review its official URL before scanning.');
 const page={url:actual,title:String(data.title||data.metadata?.title||''),text:String(data.markdown||''),links:data.links||[]};
 if(page.text.trim().length<40)throw contactError('The page returned too little readable content to identify a company.',422);
 let extracted=groundedHomepage(page);
 if(!extracted){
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
 }
 const rows=S.parseExtraction(extracted,page);
 const single=!looksLikeDirectory(page)&&extracted.pageType==='company'&&rows.length===1&&S.domain(rows[0].website)===domain&&S.assessIdentity(rows[0],page).verified;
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
 if(known&&!renameKnown&&!S.assessIdentity({name:known.company_name},page).verified)throw contactError('This domain is saved under '+known.company_name+'. Review the company identity in CRM.');
 await guard();
 const company=(!renameKnown&&known)||(await upsertCrmCompany(env.DB,scope,{company_name:row.name,website:actual,domain,source:'website_scan'})).company;
 if(['suppressed','archived'].includes(company.lifecycle_status))throw contactError('Review the company’s CRM status before starting contact research.');
 Object.assign(row,{officialText:page.text.slice(0,4500),name:company.company_name,crmId:company.id,website:actual,identityUrl:actual,identityEvidence:page.title,identityStatus:'verified'});
 // Step 2 summary: business, model, size, HQ and ownership, each quoted from a checked source. Best effort: a
 // failed brief never blocks the verified company or Find buyers.
 const ai=metered?await productionProvider(env,workspaceId).catch(()=>null):null;
 row.brief=await buildCompanyBrief(env,workspaceId,{company:{name:company.company_name,domain},homepage:{url:actual,text:page.text,links:page.links},metered,ai,signal,scout}).catch(()=>null);
 // The short description under the company name is the checked summary line with its own source, not the first page line.
 const what=row.brief?.fields?.whatTheyDo;
 if(what?.text&&S.safeUrl(what.url))Object.assign(row,{description:what.text.slice(0,400),descriptionQuote:what.quote||what.text,descriptionSourceUrl:what.url});
 if(scout&&row.brief)row.brief.receipts.unshift(
  {provider:'scout',operation:'publisher_check',status:'succeeded',results:1},
  {provider:raw.scout.reader,operation:'extract',status:raw.scout.reader==='saved'?'reused':'succeeded',results:1}
 );
 await guard();
 return {...evidence,url,rows,fastResearch:true,notice,fitAllowed:Boolean(ai)};
}
