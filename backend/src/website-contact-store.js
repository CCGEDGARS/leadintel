import {apolloCapabilities,resolveWorkspaceServiceCredential} from './service-integrations.js';
import {websiteLinkedInReviewCurrent,websiteLinkedInQueries,WEBSITE_LINKEDIN_REVIEW_VERSION} from './website-linkedin-review.js';
import {managementLimit,managementShortlist,MANAGEMENT_RESEARCH_VERSION} from './website-management.js';
import {cookieValue,sha256} from './security.js';
import {normalizeDomain} from './crm.js';
import {websiteContactIdentity,websiteIdentitySupport,websiteNameKey,websiteProfileKey,websitePaidReadiness} from './website-contact-evidence.js';
import {reconcileWebsiteContactIdentities,WEBSITE_IDENTITY_REVIEW_VERSION} from './website-contact-identity.js';

export const contactSql=(env,sql,...args)=>env.DB.prepare(sql).bind(...args);
export const contactParse=(value,fallback={})=>{try{return JSON.parse(value)}catch{return fallback}};
export const contactError=(message,status=409,code='WEBSITE_CONTACT_CHANGED')=>Object.assign(Error(message),{status,code});
export const contactActive=status=>['queued','running'].includes(status);
export const WEBSITE_CONTACT_PASS_MS=5*60000;
// This scope deliberately does not mention the seller Profile, markets or fit.
// Exact role, session and company identity are checked inside every result write.
export const contactCompanyAuthority=`EXISTS(SELECT 1 FROM crm_companies c WHERE c.workspace_id=website_contact_jobs.workspace_id AND c.id=website_contact_jobs.company_id AND c.deleted_at IS NULL AND c.lifecycle_status NOT IN ('suppressed','archived') AND c.company_name=json_extract(website_contact_jobs.input_json,'$.company') AND c.normalized_domain=json_extract(website_contact_jobs.input_json,'$.domain'))`;
export const contactAuthority=`EXISTS(SELECT 1 FROM workspace_members m JOIN sessions s ON s.user_id=m.user_id WHERE m.workspace_id=website_contact_jobs.workspace_id AND m.user_id=website_contact_jobs.requested_by AND m.role=website_contact_jobs.requested_role AND m.role IN ('owner','researcher','sales') AND s.token_hash=website_contact_jobs.session_hash AND s.expires_at>datetime('now')) AND ${contactCompanyAuthority}`;

export async function websiteContactAccess(request,env,workspaceId){
 const token=cookieValue(request,'leadintel_session'),hash=token?await sha256(token):'';
 const user=hash?await contactSql(env,"SELECT s.user_id,m.role FROM sessions s JOIN workspace_members m ON m.user_id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now') AND m.workspace_id=?",hash,workspaceId).first():null;
 if(!user)throw contactError('Sign in to this workspace before researching contacts.',401);
 if(!['owner','researcher','sales'].includes(user.role))throw contactError('This workspace role cannot research contacts.',403);
 return {workspaceId,userId:user.user_id,role:user.role,sessionHash:hash};
}
export async function readWebsiteContacts(env,workspaceId,{id,companyId}={}){
 return id?contactSql(env,'SELECT * FROM website_contact_jobs WHERE workspace_id=? AND id=?',workspaceId,id).first():contactSql(env,'SELECT * FROM website_contact_jobs WHERE workspace_id=? AND company_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1',workspaceId,companyId||'').first();
}
export function publicWebsiteContacts(row){
 if(!row)return null;
 const input=contactParse(row.input_json),state=contactParse(row.state_json),tasks=state.tasks||[],people=input.managementLimit?managementShortlist(state.people||[],input.managementLimit,input.buyerRoles):(state.people||[]).filter(websiteContactIdentity),excluded=(state.people||[]).length-people.length;
 return {id:row.id,companyId:row.company_id,company:input.company,domain:input.domain,status:row.status,revision:row.revision,phase:state.phase||'discovery',identityReviewVersion:state.identityReviewVersion||0,linkedinReviewVersion:state.linkedinReviewVersion||0,stopReason:state.stopReason||(row.status==='incomplete'&&/paused after 30 minutes/i.test(state.label||'')?'time_limit':''),performance:state.performance||{},passBudgetMs:state.passBudgetMs||30*60000,managementLimit:input.managementLimit||null,label:excluded&&!input.managementLimit?'Publication results were excluded from professional identities. Saved sources are retained; continue public research.':state.label||'Public contact research queued',description:state.description||'',descriptionSourceUrl:state.descriptionSourceUrl||'',people:people.map(p=>({...p,identitySupport:websiteIdentitySupport(input,p),paidReadiness:websitePaidReadiness(input,p,row.status),linkedinCheck:{coverageComplete:websiteLinkedInReviewCurrent(input,p),status:p.linkedinReview?.matchStatus==='conflict'?'conflict':websiteLinkedInReviewCurrent(input,p)?p.linkedinReview.matchStatus:p.linkedinReview?'incomplete':'not_checked'}})),channels:state.channels||[],routes:state.routes||[],sources:tasks.filter(t=>t.kind==='read'&&t.status==='complete').map(t=>t.result).map(({markdown,links,...source})=>source),tools:state.tools||[],gaps:state.gaps||[],sourceIssues:tasks.filter(t=>t.status==='failed'&&t.attempts>0).slice(-50).map(t=>({kind:t.kind,value:t.value,reason:t.reason||'Source check incomplete',attempts:t.attempts||0})),coverage:{...state.coverage,excludedIndexedResults:excluded+(state.excludedIdentities||[]).length},counts:{discovered:people.length,checked:people.filter(p=>p.freeResearchStatus==='complete').length,review:people.filter(p=>p.freeResearchStatus==='needs_review').length,pending:people.filter(p=>!p.freeResearchStatus).length,reads:tasks.filter(t=>t.kind==='read'&&t.status==='complete').length,completed:tasks.filter(t=>t.status==='complete').length,planned:tasks.length},paidContacts:false,canResume:['incomplete','canceled'].includes(row.status),updatedAt:row.updated_at};
}
export async function websiteContactView(env,row){
 const view=publicWebsiteContacts(row);if(!view)return null;
 const company=await contactSql(env,'SELECT company_name,normalized_domain,lifecycle_status FROM crm_companies WHERE workspace_id=? AND id=? AND deleted_at IS NULL',row.workspace_id,row.company_id).first();
 if(!company||company.company_name!==view.company||company.normalized_domain!==view.domain||['suppressed','archived'].includes(company.lifecycle_status)){view.researchBlocked=true;view.canResume=false;view.label='The company identity or CRM status changed. Review the company before continuing research.';}
 const {results=[]}=await contactSql(env,'SELECT external_person_id,name,title,linkedin_url,work_email,email_status,phone_number,phone_status,source,verification_provider,verified_at,public_email_url FROM crm_contacts WHERE workspace_id=? AND company_id=? AND archived_at IS NULL LIMIT 500',row.workspace_id,row.company_id).all();
 for(const person of view.people){
  const bound=c=>websiteNameKey(c.name)===websiteNameKey(person.publicName||person.name)&&(!c.linkedin_url||!person.publicLinkedinUrl&&!person.linkedin_url||websiteProfileKey(c.linkedin_url)===websiteProfileKey(person.publicLinkedinUrl||person.linkedin_url));
  const primary=results.filter(c=>String(c.external_person_id)===String(person.id)&&bound(c)),aliases=new Set((person.identitySourceIds||[]).map(String)),found=primary.length?primary:results.filter(c=>aliases.has(String(c.external_person_id))&&bound(c));
  if(found.length===1){
   person.savedContact={...found[0]};
   person.savedContactRoleDiffers=String(found[0].title||'').trim().toLowerCase()!==String(person.title||'').trim().toLowerCase();
   const phones=results.filter(c=>aliases.has(String(c.external_person_id))&&bound(c)&&['verified','provider_listed','pending'].includes(String(c.phone_status).toLowerCase()));
   if(primary.length===1&&!person.savedContact.phone_number&&phones.length===1){
    person.savedContact.phone_number=phones[0].phone_number;
    person.savedContact.phone_status=phones[0].phone_status;
   }
  }
 }
 return view;
}
function missingManagementPass(state){
 return !state.managementResearchVersion||state.managementResearchVersion===1&&!state.managementDirectoryDone;
}
async function newlyAvailableDirectory(env,workspaceId,state){
 const last=state.tools?.findLast(t=>t.provider==='apollo'&&t.operation==='identity_search');
 return last?.status==='skipped'&&(await apolloCapabilities(env,workspaceId)).discovery&&(await resolveWorkspaceServiceCredential(env,workspaceId,'apollo')).configured;
}
export async function startWebsiteContacts(env,context,body,seedPage,scanTrace=[]){
 const company=await contactSql(env,"SELECT * FROM crm_companies WHERE workspace_id=? AND id=? AND deleted_at IS NULL AND lifecycle_status NOT IN ('suppressed','archived')",context.workspaceId,String(body.companyId||'')).first();
 if(!company||!normalizeDomain(company.normalized_domain))throw contactError('Save and check the company website before researching contacts.');
 const limit=body.action==='shortlist'?managementLimit(body.managementLimit??10):null;
 const roles=limit?String(body.buyerRoles||'').slice(0,500):'';
 const old=await readWebsiteContacts(env,context.workspaceId,{companyId:company.id});
 const previousInput=old&&contactParse(old.input_json);
 if(old&&previousInput.company===company.company_name&&previousInput.domain===company.normalized_domain&&(!limit||previousInput.managementLimit===limit&&previousInput.buyerRoles===roles)){
  const saved=contactParse(old.state_json);
  if(limit&&['complete','incomplete'].includes(old.status)&&saved.stopReason==='sources_checked'&&(missingManagementPass(saved)||await newlyAvailableDirectory(env,context.workspaceId,saved))){
   return commandWebsiteContacts(env,context,{action:'resume',jobId:old.id,revision:old.revision,upgradeManagement:true,withoutFirecrawl:body.withoutFirecrawl,paidSearch:body.paidSearch});
  }
  return old;
 }
 if(old&&contactActive(old.status)){if(old.requested_by!==context.userId&&context.role!=='owner')throw contactError('Another user is researching this company.');const canceled=await contactSql(env,`UPDATE website_contact_jobs SET status='canceled',lease_token=NULL,lease_until=0,revision=revision+1 WHERE id=? AND workspace_id=? AND revision=? AND EXISTS(SELECT 1 FROM sessions s JOIN workspace_members m ON m.user_id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now') AND m.workspace_id=? AND m.user_id=? AND m.role=?)`,old.id,context.workspaceId,old.revision,context.sessionHash,context.workspaceId,context.userId,context.role).run();if(!canceled.meta.changes)throw contactError('The previous research changed. Refresh its saved progress.');}
 if(limit&&await contactSql(env,`SELECT id FROM buyer_research_jobs WHERE workspace_id=? AND domain=? AND status IN ('queued','running')
  AND json_extract(input_json,'$.fullResearch')=1 AND json_extract(input_json,'$.candidate.company')=?`,context.workspaceId,company.normalized_domain,company.company_name).first()){
  throw contactError('Full research is already running for this company. Open its progress in Buyers.');
 }
 const id=crypto.randomUUID(),input={company:company.company_name,domain:company.normalized_domain,website:'https://'+company.normalized_domain+'/',purpose:'website_contacts',paidResearch:false,...(limit?{managementLimit:limit,buyerRoles:roles}:{})};
 const state={phase:'discovery',label:'Read company website and find management first',people:[],sources:[],tasks:[],tools:[],gaps:[],discoveryStep:0,batchLimit:10,freeRevision:1,passStartedAt:Date.now(),passBudgetMs:WEBSITE_CONTACT_PASS_MS,coverage:{peopleLimit:300,sourceLimit:40,apolloPageLimit:4,exhaustive:false}};
 if(body.withoutFirecrawl===true)state.withoutFirecrawl=true;
 if(body.paidSearch===true&&context.role==='owner')state.paidSearch=true;
 if(limit){
  state.coverage.peopleLimit=limit;
  if(old&&contactParse(old.input_json).domain===input.domain&&contactParse(old.input_json).company===input.company){
   const previous=contactParse(old.state_json);
   state.tasks=(previous.tasks||[]).filter(t=>t.status==='complete'&&!t.archived&&Date.now()-Date.parse(t.checkedAt||t.result?.extractedAt)<30*86400000);
   state.people=managementShortlist(previous.people||[],limit,roles);
  }
 }
 if(seedPage&&limit){
  input.website=seedPage.url;
  state.tools.push(...scanTrace.map(entry=>({...entry,at:new Date().toISOString()})));
  if(!state.tasks.some(t=>t.kind==='read'&&t.value===seedPage.url))state.tasks.push({kind:'read',value:seedPage.url,status:'complete',attempts:1,checkedAt:seedPage.extractedAt,result:seedPage});
 }
 const result=await contactSql(env,`INSERT INTO website_contact_jobs(id,workspace_id,company_id,requested_by,requested_role,session_hash,input_json,state_json,deadline_at) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM sessions s JOIN workspace_members m ON m.user_id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now') AND m.workspace_id=? AND m.user_id=? AND m.role=?) AND EXISTS(SELECT 1 FROM crm_companies c WHERE c.id=? AND c.workspace_id=? AND c.company_name=? AND c.normalized_domain=? AND c.deleted_at IS NULL AND c.lifecycle_status NOT IN ('suppressed','archived')) ON CONFLICT DO NOTHING`,id,context.workspaceId,company.id,context.userId,context.role,context.sessionHash,JSON.stringify(input),JSON.stringify(state),Date.now()+WEBSITE_CONTACT_PASS_MS,context.sessionHash,context.workspaceId,context.userId,context.role,company.id,context.workspaceId,input.company,input.domain).run();
 if(!result.meta.changes){
  const concurrent=await contactSql(env,`SELECT * FROM website_contact_jobs WHERE workspace_id=? AND company_id=? AND status IN ('queued','running') AND ${contactCompanyAuthority}
   AND EXISTS(SELECT 1 FROM sessions s JOIN workspace_members m ON m.user_id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now') AND m.workspace_id=? AND m.user_id=? AND m.role=?)`,context.workspaceId,company.id,context.sessionHash,context.workspaceId,context.userId,context.role).first();
  const other=concurrent&&contactParse(concurrent.input_json);
  if(other&&other.company===input.company&&other.domain===input.domain&&other.managementLimit===input.managementLimit&&other.buyerRoles===input.buyerRoles)return concurrent;
  throw contactError('The company or workspace authority changed.');
 }
 return readWebsiteContacts(env,context.workspaceId,{id});
}
export async function commandWebsiteContacts(env,context,body){
 const row=await readWebsiteContacts(env,context.workspaceId,{id:body.jobId});
 if(!row)throw contactError('Saved contact research was not found.',404);
 if(row.requested_by!==context.userId&&context.role!=='owner')throw contactError('Only the requester or workspace owner can continue this research.',403);
 if(body.action==='cancel'){
  if(!contactActive(row.status))return row;
  // Stop grants no new work. Do not let normal source checkpoints invalidate
  // it, and never replace the latest saved state with the browser's snapshot.
  const stopped=await contactSql(env,`UPDATE website_contact_jobs SET status='canceled',revision=revision+1,lease_token=NULL,lease_until=0,updated_at=CURRENT_TIMESTAMP WHERE id=? AND workspace_id=? AND status IN ('queued','running') AND (requested_by=? OR ?='owner') AND EXISTS(SELECT 1 FROM sessions s JOIN workspace_members m ON m.user_id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now') AND m.workspace_id=? AND m.user_id=? AND m.role=?)`,row.id,context.workspaceId,context.userId,context.role,context.sessionHash,context.workspaceId,context.userId,context.role).run();
  if(!stopped.meta.changes){const current=await readWebsiteContacts(env,context.workspaceId,{id:row.id});if(current&&!contactActive(current.status))return current;throw contactError('Research authority changed before Stop could be saved.');}
  return readWebsiteContacts(env,context.workspaceId,{id:row.id});
 }
 // A wake only accelerates already-authorized work. It never extends a pass,
 // retries exhausted sources, changes authority or restarts a stopped job.
 if(body.action==='wake')return row;
 if(body.action==='check-linkedin'&&(contactActive(row.status)||contactParse(row.state_json).linkedinReviewVersion===WEBSITE_LINKEDIN_REVIEW_VERSION))return row;
 if(body.action==='review-identities'&&(contactActive(row.status)||contactParse(row.state_json).identityReviewVersion===WEBSITE_IDENTITY_REVIEW_VERSION))return row;
 if(row.revision!==body.revision)throw contactError('Research progress changed. Refresh its saved results.');
 const state=contactParse(row.state_json);
 if(body.action==='review-identities'){
  reconcileWebsiteContactIdentities(state,contactParse(row.input_json));state.freeRevision=(state.freeRevision||1)+1;
  const saved=await contactSql(env,`UPDATE website_contact_jobs SET state_json=?,status=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND workspace_id=? AND revision=? AND status NOT IN ('queued','running') AND ${contactCompanyAuthority} AND EXISTS(SELECT 1 FROM sessions s JOIN workspace_members m ON m.user_id=s.user_id WHERE s.token_hash=? AND s.expires_at>datetime('now') AND m.workspace_id=? AND m.user_id=? AND m.role=?)`,fitWebsiteContactState(state),row.status==='complete'&&state.people.some(p=>!p.freeResearchStatus)?'incomplete':row.status,row.id,context.workspaceId,row.revision,context.sessionHash,context.workspaceId,context.userId,context.role).run();
  if(!saved.meta.changes){const latest=await readWebsiteContacts(env,context.workspaceId,{id:row.id});if(contactParse(latest?.state_json).identityReviewVersion===WEBSITE_IDENTITY_REVIEW_VERSION)return latest;throw contactError('Saved identity evidence or workspace authority changed.');}
  return readWebsiteContacts(env,context.workspaceId,{id:row.id});
 }
 // The owner's proof of this scan as it runs once the Firecrawl plan has ended: kept on the saved scan, so every
 // later slice of this pass runs without it too. It can only lower what is spent.
 if(body.withoutFirecrawl===true)state.withoutFirecrawl=true;else delete state.withoutFirecrawl;
 // The paid search for managers when the free index refuses us: asked for per pass by the workspace owner only,
 // because it is the one switch here that can raise what a scan costs (at most 30 searches, $0.15).
 if(body.paidSearch===true&&context.role==='owner')state.paidSearch=true;else delete state.paidSearch;
 // A focused pass owns one person, never the company discovery queue.
 const focused=body.action==='check-identity'||body.action==='resume'&&body.refreshIdentities===true&&Boolean(body.personId);
 if(focused){
  if(contactActive(row.status))throw contactError('Public research is running. Wait for its saved results before checking one identity.');
  const selected=(state.people||[]).filter(p=>String(p.id)===String(body.personId||''));
  if(selected.length!==1||!websiteContactIdentity(selected[0]))throw contactError('Choose one current contact to check.',404);
  const person=selected[0],input=contactParse(row.input_json),queries=new Set([...websiteLinkedInQueries(input,person),...(person.linkedinReview?.queries||[]).map(q=>q.query)]);
  const previous=(state.tasks||[]).filter(t=>['search','public_index'].includes(t.kind)&&queries.has(t.value)&&!t.archived);
  state.identitySearchHistory=[...(state.identitySearchHistory||[]),...previous.map(t=>({query:t.value,checkedAt:t.checkedAt,result:t.result}))].slice(-30);
  for(const task of previous){task.archived=true;task.attempts=0;}
  person.identityCheck={version:1,status:'queued',startedAt:new Date().toISOString()};
  state.personCheck={personId:String(person.id)};
  state.freeRevision=(state.freeRevision||1)+1;state.passStartedAt=Date.now();state.passBudgetMs=2*60000;state.operationLimit=(state.tasks||[]).length+6;delete state.stopReason;
  state.label='Checking identity · '+(person.publicName||person.name);
 }else{
 delete state.personCheck;
 const linkedinUpgrade=body.action==='check-linkedin';
 if(linkedinUpgrade&&row.status==='canceled')return row;
 if(body.personId&&!(state.people||[]).some(p=>String(p.id)===String(body.personId)))throw contactError('The selected contact changed.',404);
 const managementUpgrade=body.upgradeManagement===true&&Boolean(contactParse(row.input_json).managementLimit)&&state.stopReason==='sources_checked'&&(missingManagementPass(state)||await newlyAvailableDirectory(env,context.workspaceId,state));
 if(!['incomplete','canceled'].includes(row.status)&&!(row.status==='complete'&&(body.refreshIdentities===true||linkedinUpgrade||managementUpgrade)))return row;
 const directoryOnly=managementUpgrade&&Boolean(state.managementResearchVersion);
 if(directoryOnly)delete state.managementDirectoryDone;
 if(managementUpgrade)state.managementResearchVersion=MANAGEMENT_RESEARCH_VERSION;
 if(linkedinUpgrade){state.linkedinReviewVersion=WEBSITE_LINKEDIN_REVIEW_VERSION;for(const person of state.people||[])if(!websiteLinkedInReviewCurrent(contactParse(row.input_json),person)){delete person.freeResearchStatus;if(person.contactResearch?.checks?.linkedin)person.contactResearch.checks.linkedin.profileMatchVersion=0;}}
 if(body.refreshIdentities===true){
  const input=contactParse(row.input_json),D=globalThis.LeadIntelDiscovery,queries=new Set();
  for(const person of (state.people||[]).filter(p=>!body.personId||String(p.id)===String(body.personId))){for(const query of [...websiteLinkedInQueries(input,person),...(person.linkedinReview?.queries||[]).map(q=>q.query)])queries.add(query);delete person.linkedinReview;for(const query of D.buyerResearchQueryPlan({company:input.company,domain:input.domain},person).linkedin)queries.add(query);if(person.contactResearch?.checks?.linkedin)person.contactResearch.checks.linkedin.profileMatchVersion=0;delete person.freeResearchStatus;}
  const previous=(state.tasks||[]).filter(t=>['search','public_index'].includes(t.kind)&&queries.has(t.value)&&!t.archived);
  state.identitySearchHistory=[...(state.identitySearchHistory||[]),...previous.map(t=>({query:t.value,checkedAt:t.checkedAt,result:t.result}))].slice(-30);
  for(const task of previous){task.archived=true;task.attempts=0;}
 }
 state.operationLimit=(state.tasks||[]).length+600;
 state.batchLimit=linkedinUpgrade||body.refreshIdentities===true?Math.min(300,(state.people||[]).length):Math.min(300,(state.people||[]).filter(p=>p.freeResearchStatus).length+10);
 state.freeRevision=(state.freeRevision||1)+1;state.passStartedAt=Date.now();state.passBudgetMs=WEBSITE_CONTACT_PASS_MS;
 delete state.stopReason;
 if(!directoryOnly){
  for(const task of state.tasks||[])if(task.status==='failed'){task.attempts=0;task.status='pending';}
  for(const person of state.people||[])if(person.freeResearchStatus==='needs_review')delete person.freeResearchStatus;
  if(contactParse(row.input_json).managementLimit){delete state.managementIndexUnavailable;delete state.managementDirectoryDone;state.gaps=[];state.managementDiscoveryDone=false;}
 }
 state.label='Continuing unfinished public contact checks';
 }
 const result=await contactSql(env,`UPDATE website_contact_jobs SET status=?,state_json=?,requested_by=?,requested_role=?,session_hash=?,deadline_at=?,revision=revision+1,lease_token=NULL,lease_until=0,updated_at=CURRENT_TIMESTAMP WHERE id=? AND workspace_id=? AND revision=? AND EXISTS(SELECT 1 FROM workspace_members m JOIN sessions s ON s.user_id=m.user_id WHERE m.workspace_id=? AND m.user_id=? AND m.role=? AND s.token_hash=? AND s.expires_at>datetime('now')) AND EXISTS(SELECT 1 FROM crm_companies c WHERE c.id=website_contact_jobs.company_id AND c.workspace_id=website_contact_jobs.workspace_id AND c.company_name=json_extract(input_json,'$.company') AND c.normalized_domain=json_extract(input_json,'$.domain') AND c.deleted_at IS NULL AND c.lifecycle_status NOT IN ('suppressed','archived'))`,'queued',fitWebsiteContactState(state),context.userId,context.role,context.sessionHash,Date.now()+state.passBudgetMs,row.id,context.workspaceId,row.revision,context.workspaceId,context.userId,context.role,context.sessionHash).run();
 if(!result.meta.changes)throw contactError('The company or research authority changed.');
 return readWebsiteContacts(env,context.workspaceId,{id:row.id});
}

// D1 stores at most 2 MB in one value. Measured 11 Dec 2026: one Ercon row reached 1.59 MB (242 tasks, 1.29 MB of
// it response bodies), and the rotation below keeps up to 60 read bodies of up to 60,000 characters each, so a long
// run could outgrow the limit and fail its save. Every write goes through this budget: the oldest response bodies are
// archived first (URL, title and counts stay as receipts; an archived body is read again if it is ever needed).
export const WEBSITE_CONTACT_STATE_BUDGET=1500000;
const utf8=new TextEncoder(),byteLength=text=>utf8.encode(text).length;
export function archiveWebsiteContactBody(task,state,{keepLinks=false}={}){
 if(task.kind==='read'){const {markdown,links,...receipt}=task.result||{};task.result={...receipt,...(keepLinks&&links?{links}:{}),archived:true};}
 else{const rows=Array.isArray(task.result)?task.result:[];task.resultCount=rows.length;task.result=rows.map(({url,title})=>({url,title}));}
 task.archived=true;task.attempts=0;(state.coverage||={}).rotatedBodies=true;
}
// Page bodies go first (they are the bulk); a read keeps its discovered links, so pages not yet visited stay planned.
// Search results are archived only when every page body is already archived. The running size counts the whole task
// (archive markers included), so the loop never stops early on an undercount.
export function fitWebsiteContactState(state,budget=WEBSITE_CONTACT_STATE_BUDGET){
 let json=JSON.stringify(state);
 if(byteLength(json)<=budget)return json;
 (state.coverage||={}).rotatedBodies=true;
 let size=byteLength(JSON.stringify(state));
 const eligible=kind=>(state.tasks||[]).filter(t=>t.status==='complete'&&!t.archived&&t.kind===kind);
 for(const task of [...eligible('read'),...eligible('search')]){
  if(size<=budget)break;
  const before=byteLength(JSON.stringify(task));archiveWebsiteContactBody(task,state,{keepLinks:true});size-=before-byteLength(JSON.stringify(task));
 }
 json=JSON.stringify(state);
 if(byteLength(json)>budget)throw Object.assign(Error('Saved research for this company is too large to store. Completed contacts are kept.'),{code:'STATE_TOO_LARGE'});
 return json;
}
