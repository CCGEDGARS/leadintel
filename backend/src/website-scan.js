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
function groundedHomepage(page){
 if(looksLikeDirectory(page))return null;
 const candidates=page.title.split(/\s+[–—-]\s+|[|]/).map(s=>s.trim());
 for(const name of candidates){
  if(/^(?:home|homepage|welcome|front page|forside|startseite)$/i.test(name)||name.includes('.')||name.length<2||name.length>100||!S.assessIdentity({name},page).verified)continue;
  const lines=page.text.split('\n').map(s=>s.trim()).filter(s=>s.toLowerCase().includes(name.toLowerCase())&&s.length<=700);
  const line=lines.find(s=>s.length>=name.length+25)||lines[0];
  if(line)return {pageType:'company',companies:[{name,quote:line.trim(),website:page.url}]};
 }
 return null;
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
 if(known&&!S.assessIdentity({name:known.company_name},page).verified)throw contactError('This domain is saved under '+known.company_name+'. Review the company identity in CRM.');
 await guard();
 const company=known||(await upsertCrmCompany(env.DB,scope,{company_name:row.name,website:actual,domain,source:'website_scan'})).company;
 if(['suppressed','archived'].includes(company.lifecycle_status))throw contactError('Review the company’s CRM status before starting contact research.');
 Object.assign(row,{officialText:page.text.slice(0,4500),name:company.company_name,crmId:company.id,website:actual,identityUrl:actual,identityEvidence:page.title,identityStatus:'verified'});
 // Step 2 summary: business, model, size, HQ and ownership, each quoted from a checked source. Best effort: a
 // failed brief never blocks the verified company or Find buyers.
 const ai=metered?await productionProvider(env,workspaceId).catch(()=>null):null;
 row.brief=await buildCompanyBrief(env,workspaceId,{company:{name:company.company_name,domain},homepage:{url:actual,text:page.text,links:page.links},metered,ai,signal,scout}).catch(()=>null);
 if(scout&&row.brief)row.brief.receipts.unshift(
  {provider:'scout',operation:'publisher_check',status:'succeeded',results:1},
  {provider:raw.scout.reader,operation:'extract',status:raw.scout.reader==='saved'?'reused':'succeeded',results:1}
 );
 await guard();
 return {...evidence,url,rows,fastResearch:true,notice,fitAllowed:Boolean(ai)};
}
