import {lookupFirecrawlEmails,saveLiveEmail,importEmailEvidence} from './firecrawl-buyer-email.js';
import {startBuyerPhone,phoneIdentity} from './buyer-phone-lookup.js';
import {findTregWorkEmail,mergeTregContactData,tregLookupAccounting} from './treg-contact-research.js';
import {findHunterWorkEmail} from './hunter-contact-research.js';
import '../../customer/discovery-engine.js';
import '../../customer/contact-confirmation-policy.js';
import '../../customer/additional-contact-policy.js';
import {getCrmCompany,writeCrmRecord} from './crm.js';
import {enrichCrmContact} from './crm-routes.js';
import {confirmPublicWorkEmail} from './public-email-confirmation.js';
import {withWorkspaceServiceCredentials,resolveWorkspaceServiceCredential} from './service-integrations.js';
import {sha256,cookieValue} from './security.js';
import {APOLLO_PEOPLE_SEARCH_URL} from './enrichment.js';
import {loadConfirmationLevel} from './contact-confirmation-policy.js';
import {contactRequestGuard} from './contact-operation-authority.js';
import {buyerContactOptions} from './buyer-contact-context.js';
const D=globalThis.LeadIntelDiscovery,P=globalThis.LeadIntelAdditionalContactPolicy,C=globalThis.LeadIntelContactPolicy;
const json=(value,status=200,cors={})=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...cors}});
const fail=(message,status=409,code='ADDITIONAL_CONTACT_HOLD')=>Object.assign(new Error(message),{status,code});
// Interrupted Treg phases may already be billed. Keep their reservation until
// the same idempotent lookup settles; only proven pre-dispatch holds release it.
const budgetAttempt="(status!='retryable' OR (provider IN ('treg','firecrawl') AND COALESCE(json_extract(result_json,'$.provider_started'),1)!=0))";
export async function readAdditionalContactPolicy(env,workspaceId){
  const row=await env.DB.prepare('SELECT * FROM additional_contact_policies WHERE workspace_id=?').bind(workspaceId).first();
  return {enabled:row?.enabled===1,phoneEnabled:row?.phone_enabled===1,dailyLimit:row?.daily_limit??3,monthlyLimit:row?.monthly_limit??30,maxPerCompany:row?.max_per_company??2,automaticBuyerLimit:P.automaticLimit(row?.automatic_buyer_limit),provider:row?.provider||'treg',updatedAt:row?.updated_at||null};
}
export async function saveAdditionalContactPolicy(env,context,input){
  if(context.role!=='owner')throw fail('Only the workspace owner can approve additional services',403);
  if(input?.phoneEnabled!==undefined&&typeof input.phoneEnabled!=='boolean')throw fail('Choose a valid phone permission',400);
  if(typeof input?.enabled!=='boolean'||!Number.isInteger(input.dailyLimit)||input.dailyLimit<1||input.dailyLimit>50||!Number.isInteger(input.monthlyLimit)||input.monthlyLimit<input.dailyLimit||input.monthlyLimit>1000||(!Number.isInteger(input.maxPerCompany)||input.maxPerCompany<1||input.maxPerCompany>10))throw fail('Choose valid daily/monthly limits and one to ten buyers per company',400);
  if(input.automaticBuyerLimit!==undefined&&(!Number.isInteger(input.automaticBuyerLimit)||input.automaticBuyerLimit<1||input.automaticBuyerLimit>4))throw fail('Choose one to four automatic paid contacts',400);
  const provider=input.provider||'apollo';if(!['apollo','treg','firecrawl'].includes(provider))throw fail('Unsupported paid research provider',400);
  const previous=await readAdditionalContactPolicy(env,context.workspaceId),phoneEnabled=input.phoneEnabled??(previous.provider===provider&&previous.phoneEnabled);
  if(provider==='firecrawl'&&(phoneEnabled||input.enabled&&!(await resolveWorkspaceServiceCredential(env,context.workspaceId,'firecrawl')).configured))throw fail('Connect Firecrawl for manual work email lookups.',409,'ADDITIONAL_CONTACT_PROVIDER_REQUIRED');
  if(provider==='treg'&&(input.enabled||phoneEnabled)&&!(await resolveWorkspaceServiceCredential(env,context.workspaceId,'treg')).configured)throw fail('Connect your Treg team token in Settings before activation.',409,'ADDITIONAL_CONTACT_PROVIDER_REQUIRED');
  await env.DB.prepare(`INSERT INTO additional_contact_policies(workspace_id,enabled,daily_limit,monthly_limit,max_per_company,approved_by,provider,phone_enabled,automatic_buyer_limit) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(workspace_id) DO UPDATE SET enabled=excluded.enabled,daily_limit=excluded.daily_limit,monthly_limit=excluded.monthly_limit,max_per_company=excluded.max_per_company,approved_by=excluded.approved_by,provider=excluded.provider,phone_enabled=excluded.phone_enabled,automatic_buyer_limit=excluded.automatic_buyer_limit,updated_at=CURRENT_TIMESTAMP`).bind(context.workspaceId,Number(input.enabled),input.dailyLimit,input.monthlyLimit,input.maxPerCompany,context.userId,provider,Number(phoneEnabled),input.automaticBuyerLimit??previous.automaticBuyerLimit).run();
  return readAdditionalContactPolicy(env,context.workspaceId);
}
async function reservationHold(env,context,companyId,personId,month,enforceCompany=true){
  const policy=await readAdditionalContactPolicy(env,context.workspaceId);
  const counts=await env.DB.prepare(`SELECT
    SUM(CASE WHEN created_at>=date('now') THEN 1 ELSE 0 END) AS daily,
    SUM(CASE WHEN month=? THEN 1 ELSE 0 END) AS monthly,
    COUNT(DISTINCT CASE WHEN company_id=? AND month=? AND person_id!=? AND COALESCE(json_extract(result_json,'$.automatic'),1)!=0 THEN person_id END) AS company
    FROM additional_contact_attempts WHERE workspace_id=? AND ${budgetAttempt}`).bind(month,companyId,month,String(personId),context.workspaceId).first();
  for(const [scope,limit] of [['daily',policy.dailyLimit],['monthly',policy.monthlyLimit],['company',policy.automaticBuyerLimit]]){
    if(scope==='company'&&!enforceCompany)continue;
    const used=Number(counts?.[scope])||0;
    if(used>=limit)return fail(`LeadIntel ${scope} lookup limit reached (${used}/${limit}). No provider lookup was started. ${scope==='daily'?'Wait until the next UTC day or ask the owner to review Setup limits.':scope==='monthly'?'Wait until next month or ask the owner to review Setup limits.':'The selected automatic buyer limit has been reached. Use a manual contact action for another buyer.'}`,429,'ADDITIONAL_CONTACT_'+scope.toUpperCase()+'_LIMIT');
  }
  return fail('Research permission changed or reservation could not be acquired. No provider lookup was started. Reload Setup before retrying.',409,'ADDITIONAL_CONTACT_RESERVATION_HOLD');
}
function fromSnapshot(detail){
  const s=detail.intelligence?.research_snapshot||{},r=s.buyerResearch||{};
  return {company:detail.company.company_name,domain:detail.company.normalized_domain,market:s.market,fitDescription:s.fitDescription,buyerRoles:s.buyerRoles,buyerRolesChanged:s.buyerRolesChanged,evidence:detail.intelligence?.evidence||[],lifecycle_status:detail.company.lifecycle_status,qualification:s.qualification,needsRecheck:s.companyResearch?.needsRecheck===true,buyerFit:s.buyerFit,publicResearch:r.publicResearch,buyerDiscovery:r.discovery,people:r.buyers||[]};
}
function reuseAttempt(attempt,detail,person,confirmationLevel){
  const result=JSON.parse(attempt.result_json||'{}');
  if(result.contact){
    const current=detail.contacts?.find(c=>c.id===result.contact.id&&String(c.external_person_id)===String(person.id)&&String(c.name).trim().toLowerCase()===String(person.publicName||person.name).trim().toLowerCase()&&C.accepted(c,detail.company.normalized_domain,confirmationLevel));
    if(!current)return {cached:true,request:{status:'needs_review'},reason:'The previous contact is no longer active or confirmed. Review it in CRM.'};
    return {...result,contact:current,cached:true,request:{status:attempt.status}};
  }
  return {...result,cached:true,request:{status:attempt.status}};
}
async function resolvePerson(env,candidate,person,phone=false){
  if(!String(person.id).startsWith('public-')&&!String(person.id).startsWith('person-'))return person;
  const response=await fetch(APOLLO_PEOPLE_SEARCH_URL,{method:'POST',headers:{'Content-Type':'application/json','X-Api-Key':env.APOLLO_API_KEY},body:JSON.stringify(D.buildApolloPeopleSearchPayload(candidate,{decisionMakers:person.title})),signal:AbortSignal.timeout(25000)});
  if(!response.ok)throw fail('Apollo identity search is unavailable',502);
  const people=D.normalizeApolloPeople(await response.json()),name=String(person.publicName||person.name).toLowerCase().trim();
  const profile=D.normalizeLinkedInUrl(person.publicLinkedinUrl||person.linkedin_url);
  const matches=phone?people.filter(p=>String(p.name).trim().toLowerCase()===name&&String(p.organization).trim().toLowerCase()===String(person.organization||candidate.company).trim().toLowerCase()&&(profile?D.normalizeLinkedInUrl(p.linkedin_url)===profile:String(p.title).trim().toLowerCase()===String(person.title).trim().toLowerCase())):people.filter(p=>profile&&D.normalizeLinkedInUrl(p.linkedin_url)===profile||String(p.name).toLowerCase().trim()===name);
  if(matches.length!==1)throw fail('No unique provider identity matched this qualified buyer',409,'ADDITIONAL_CONTACT_NO_APOLLO_IDENTITY');
  return {...person,id:matches[0].id};
}
function requireAutomaticReview(candidate,person){
  const review=D.safeBuyerAiReview(candidate.publicResearch?.aiReview),checked=Date.parse(review?.checkedAt||''),affects=row=>!row.person_id||String(row.person_id)===String(person.id);
  if(!review||review.status!=='complete'||review.inputSignature!==D.buyerReviewSignature(candidate)||!Number.isFinite(checked)||checked>Date.now()+300000||Date.now()-checked>30*86400000||!review.reviewedPersonIds.includes(String(person.id))||[...review.findings,...review.conflicts].some(affects))throw fail('Recheck this buyer with Buyer Agent before automatic paid research; its AI evidence review is incomplete or stale.',409,'ADDITIONAL_CONTACT_REVIEW_REQUIRED');
}
export async function lookupAdditionalEmail(env,context,companyId,input={},deps={}){
  const workEmailSearch=deps.workEmailSearch===true&&input.email_lookup===true&&input.phone_approved!==true&&input.provider==='treg';
  const checkCancelled=()=>{if(deps.signal?.aborted)throw fail('Contact research was cancelled. No further provider lookup was started.',499,'ADDITIONAL_CONTACT_CANCELLED');};
  const parentGuard=async()=>{checkCancelled();await deps.guard?.();checkCancelled();};
  parentGuard.writeAuthority=context.writeAuthority||deps.guard?.writeAuthority;
  context={...context,guard:parentGuard,writeAuthority:parentGuard.writeAuthority,...(deps.researchScope?{contactResearchScope:deps.researchScope}: {})};
  checkCancelled();
  if(!['owner','researcher','sales'].includes(context.role))throw fail('Workspace role is not permitted',403);
  const providerName=input.provider||'apollo';
  if(providerName==='firecrawl'&&(input.approved!==true||input.automatic===true||input.max_credits!==10||input.phone_approved||input.data_lookup||input.email_lookup===false))throw fail('Approve up to 10 Firecrawl credits for this buyer’s work email.',403);
  if(!['apollo','hunter','treg','firecrawl'].includes(providerName))throw fail('Unknown email provider',400);
  if(providerName==='hunter'&&(input.hunter_approved!==true||input.automatic===true))throw fail('Hunter requires its own manual approval for finding and verification',403,'ADDITIONAL_CONTACT_APPROVAL_REQUIRED');
  const dataLookup=input.data_lookup===true,includePhone=input.phone_approved===true,includeEmail=input.email_lookup!==false;
  if((dataLookup||includePhone)&&(providerName!=='treg'||includePhone&&!dataLookup||input.automatic!==true&&input.approved!==true))throw fail('Data research requires explicit approval',403,'ADDITIONAL_CONTACT_APPROVAL_REQUIRED');
  const policy=await readAdditionalContactPolicy(env,context.workspaceId);
  if(providerName==='firecrawl'&&!policy.enabled)throw fail('Activate paid email lookups before approving Firecrawl.',403);
  // Owner spec 2 Dec 2026: Treg is the approved fallback after Apollo. A clicked, approved e-mail or phone lookup may use it
  // even when Apollo is the saved provider; automatic research still follows the saved provider only.
  const tregFallback=Boolean(deps.tregFallback||deps.phoneFallbackIdentity),manualEmailFallback=input.approved===true&&input.automatic!==true&&includeEmail&&!includePhone;
  if(providerName==='treg'&&!(input.phone_sequence===true&&policy.provider==='apollo')&&!tregFallback&&(policy.provider!=='treg'&&!manualEmailFallback||includeEmail&&!policy.enabled||includePhone&&!policy.phoneEnabled||!includeEmail&&!includePhone))throw fail('The requested paid email or phone search is off. Activate it in Setup.',403,'ADDITIONAL_CONTACT_APPROVAL_REQUIRED');
  if(input.automatic===true?(providerName!=='treg'&&(!policy.enabled||policy.provider!==providerName)):input.approved!==true)throw fail('Paid contact research requires explicit approval',403,'ADDITIONAL_CONTACT_APPROVAL_REQUIRED');
  const detail=await (deps.getCompany||getCrmCompany)(env.DB,context,companyId),candidate=deps.researchScope?await deps.researchScope.candidate(detail):fromSnapshot(detail);
  const selectedId=String(input.person_id??'').trim(),identities=selectedId?candidate.people.filter(p=>String(p.id)===selectedId):[];
  if(identities.length!==1)throw fail('The saved buyer needs one unique nonempty identity. Refresh the company research before contact lookup.',409,'ADDITIONAL_CONTACT_IDENTITY_REQUIRED');
  const person=identities[0];
  if(deps.phoneFallbackIdentity&&phoneIdentity(person)!==deps.phoneFallbackIdentity)throw fail('Buyer identity changed before phone lookup.');
  const contactOptions=buyerContactOptions(candidate,context,detail);
  const readiness=deps.researchScope?await deps.researchScope.readiness(candidate,person):P.readiness(candidate,person,{workEmailSearch,automatic:input.automatic===true,provider:providerName,contactOptions});if(!readiness.eligible)throw fail(readiness.reason,409,readiness.code);
  if(deps.phoneFallbackIdentity&&D.confirmedBuyerPhone(candidate,person,D.buyerPhoneContact(detail,person)||{},{workspaceId:context.workspaceId,companyId}))return {cached:true,request:{status:'already_confirmed',credits_used:0}};
  if(input.phone_sequence===true){
    if(!includePhone||includeEmail||input.approved!==true||input.automatic===true)throw fail('Approve this buyer phone lookup.',403);
    const contact=D.buyerPhoneContact(detail,person);
    if(D.confirmedBuyerPhone(candidate,person,contact||{},{workspaceId:context.workspaceId,companyId}))return {cached:true,contact,request:{status:'already_confirmed',credits_used:0}};
    // Owner spec 2 Dec 2026: Apollo first; when Apollo has no record of this person, TREG searches by name and domain.
    let resolved=null;
    if(env.APOLLO_API_KEY){try{resolved=await (deps.resolvePhoneIdentity||resolvePerson)(env,candidate,person,true);}catch(error){if(error.code!=='ADDITIONAL_CONTACT_NO_APOLLO_IDENTITY')throw error;}}
    if(resolved)return startBuyerPhone(env,context,companyId,person,resolved.id,{guard:parentGuard,signal:deps.signal});
    if(!(await (deps.credential||resolveWorkspaceServiceCredential)(env,context.workspaceId,'treg')).configured)throw fail(env.APOLLO_API_KEY?'Apollo has no record of this person, and Treg is not connected for the fallback.':'Connect Apollo or Treg before starting a phone lookup.');
    const fallback=await lookupAdditionalEmail(env,context,companyId,{...input,phone_sequence:false,provider:'treg',data_lookup:true,phone_approved:true,email_lookup:false},{...deps,tregFallback:true});
    return {...fallback,fallback:{from:'apollo',to:'treg',reason:'Apollo has no record of this person.'}};
  }
  const confirmationLevel=await loadConfirmationLevel(env,context.workspaceId);
  let existing=detail.contacts?.filter(c=>String(c.external_person_id)===String(person.id)&&String(c.name).trim().toLowerCase()===String(person.publicName||person.name).trim().toLowerCase()).find(c=>C.accepted(c,candidate.domain,confirmationLevel));
  const canonicalTitle=value=>{const title=String(value||'').trim().toLowerCase(),name=String(person.publicName||person.name).trim().toLowerCase();return title.startsWith(name)?title.slice(name.length).replace(/^[\s—–:|-]+/,'').trim():title;};
  const canonicalMatch=c=>String(c.id)===String(input.contact_id)&&String(c.name).trim().toLowerCase()===String(person.publicName||person.name).trim().toLowerCase()&&canonicalTitle(c.title)===canonicalTitle(person.title)&&(!c.linkedin_url||!D.normalizeLinkedInUrl(person.publicLinkedinUrl||person.linkedin_url)||D.normalizeLinkedInUrl(c.linkedin_url)===D.normalizeLinkedInUrl(person.publicLinkedinUrl||person.linkedin_url))&&C.accepted(c,candidate.domain,confirmationLevel);
  if(input.contact_id){
    const canonical=includePhone&&!includeEmail&&detail.contacts?.find(canonicalMatch);
    if(!canonical)throw fail('The saved contact no longer matches this researched buyer identity.');
    existing=canonical;
  }
  if(existing&&!dataLookup)return {contact:existing,cached:true,request:{status:'already_confirmed',credits_used:0}};
  if(input.automatic===true){
    if(providerName==='treg'){
      requireAutomaticReview(candidate,person);
    }
    const targetEmail=providerName==='treg'?policy.enabled&&input.automatic_email!==false:true,targetPhone=providerName==='treg'&&policy.phoneEnabled&&input.automatic_phone!==false;
    const targets=P.targets(candidate,{workEmailSearch,automaticBuyerLimit:Math.min(policy.automaticBuyerLimit,P.automaticLimit(input.automatic_buyer_limit??policy.automaticBuyerLimit)),provider:providerName,contactOptions,confirmedEmail:p=>{
      const contacts=(detail.contacts||[]).filter(c=>String(c.external_person_id)===String(p.id)&&String(c.name).trim().toLowerCase()===String(p.publicName||p.name).trim().toLowerCase());
      return (!targetEmail||D.acceptedOfficialBuyerEmail(candidate,p)||contacts.some(c=>C.accepted(c,candidate.domain,confirmationLevel)))&&(!targetPhone||D.confirmedBuyerPhone(candidate,p,contacts[0]||{},{workspaceId:context.workspaceId,companyId}));
    }});
    if(!targets.some(p=>String(p.id)===String(person.id)))throw fail('Only the strongest missing-email buyers are approved for automatic lookup');
  }
  checkCancelled();
  // An official published address must finish its no-reveal confirmation before buying data.
  if(!(providerName==='treg'&&!includeEmail&&D.acceptedOfficialBuyerEmail(candidate,person))&&person.publicEmail&&person.publicEmailUrl&&C.publicSource(person.publicEmail,person.publicName||person.name,person.publicEmailUrl,candidate.domain)){
    try{
      const contact=await (deps.confirmPublic||confirmPublicWorkEmail)(env,context,companyId,{name:person.publicName||person.name,title:person.title,person_id:person.id,email:person.publicEmail,source_url:person.publicEmailUrl});
      if(C.accepted(contact,candidate.domain,confirmationLevel))existing=contact;
      if(existing&&!dataLookup)return {contact,cached:true,request:{status:'public_confirmed',credits_used:0}};
    }catch(error){if(error.code!=='PUBLIC_EMAIL_NOT_ATTRIBUTED')throw error;}
  }
  const provider=await env.DB.prepare('SELECT metadata_json FROM workspace_service_integrations WHERE workspace_id=? AND provider=?').bind(context.workspaceId,providerName).first();
  let capabilities={};try{capabilities=JSON.parse(provider?.metadata_json||'{}');}catch{}
  if(['treg','firecrawl'].includes(providerName)?!(await (deps.credential||resolveWorkspaceServiceCredential)(env,context.workspaceId,providerName)).configured:providerName==='apollo'?(!env.APOLLO_API_KEY||capabilities.email_enrichment_enabled!==true):capabilities.additional_verification_enabled!==true)throw fail('Connect and enable the selected email provider in Settings',409,'ADDITIONAL_CONTACT_PROVIDER_REQUIRED');
  const month=new Date().toISOString().slice(0,7),args=[context.workspaceId,companyId,String(person.id),month,providerName];
  const identityInput=(company,buyer)=>JSON.stringify([company.company,company.domain,String(buyer.id),buyer.publicName||buyer.name,buyer.title,buyer.organization,D.normalizeLinkedInUrl(buyer.publicLinkedinUrl||buyer.linkedin_url)]);
  const originalIdentity=identityInput(candidate,person),lookupIdentity=await sha256(originalIdentity);
  let cached=await env.DB.prepare('SELECT status,result_json FROM additional_contact_attempts WHERE workspace_id=? AND company_id=? AND person_id=? AND month=? AND provider=?').bind(...args).first();
  if(cached){
    const retained=JSON.parse(cached.result_json||'{}');
    const unspent=cached.status==='retryable'&&retained.provider_started===false;
    if(!unspent&&retained.lookup_identity!==lookupIdentity)throw fail('The saved lookup belongs to an earlier or unbound buyer identity. Review its retained receipt before further paid research.',409,'ADDITIONAL_CONTACT_IDENTITY_CHANGED');
    if(cached.status==='retryable'&&(['treg','firecrawl'].includes(providerName)?unspent:input.automatic!==true&&input.approved===true)){
      await env.DB.prepare("DELETE FROM additional_contact_attempts WHERE workspace_id=? AND company_id=? AND person_id=? AND month=? AND provider=? AND status='retryable' AND (?!='treg' OR json_extract(result_json,'$.provider_started')=0)").bind(...args,providerName).run();
      cached=null;
    }
    else if(!(providerName==='treg'&&(['processing','retryable'].includes(cached.status)||dataLookup)))return reuseAttempt(cached,detail,person,confirmationLevel);
  }
  const enforceCompany=input.automatic===true;
  // A single SQLite statement reserves all three limits and the identity key atomically.
  const resuming=providerName==='treg'&&cached&&(['processing','retryable'].includes(cached.status)||dataLookup);
  await parentGuard();
  const reserved=resuming?{meta:{changes:1}}:await env.DB.prepare(`INSERT OR IGNORE INTO additional_contact_attempts(workspace_id,company_id,person_id,month,provider,result_json) SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM additional_contact_attempts WHERE workspace_id=? AND ${budgetAttempt} AND created_at>=date('now'))<COALESCE((SELECT daily_limit FROM additional_contact_policies WHERE workspace_id=?),3) AND (SELECT COUNT(*) FROM additional_contact_attempts WHERE workspace_id=? AND ${budgetAttempt} AND month=?)<COALESCE((SELECT monthly_limit FROM additional_contact_policies WHERE workspace_id=?),30) AND (?=0 OR (SELECT COUNT(DISTINCT person_id) FROM additional_contact_attempts WHERE workspace_id=? AND company_id=? AND ${budgetAttempt} AND month=? AND person_id!=? AND COALESCE(json_extract(result_json,'$.automatic'),1)!=0)<MIN(COALESCE((SELECT automatic_buyer_limit FROM additional_contact_policies WHERE workspace_id=?),1),?)) AND (?=0 OR EXISTS(SELECT 1 FROM additional_contact_policies WHERE workspace_id=? AND ((?=0 OR enabled=1) AND (?=0 OR phone_enabled=1))))`).bind(...args,JSON.stringify({lookup_identity:lookupIdentity,provider_started:false,automatic:input.automatic===true}),context.workspaceId,context.workspaceId,context.workspaceId,month,context.workspaceId,Number(enforceCompany),context.workspaceId,companyId,month,String(person.id),context.workspaceId,P.automaticLimit(input.automatic_buyer_limit??policy.automaticBuyerLimit),Number(input.automatic===true),context.workspaceId,Number(providerName!=='treg'||includeEmail),Number(providerName==='treg'&&includePhone)).run();
  if(!reserved?.meta?.changes){const duplicate=await env.DB.prepare('SELECT status,result_json FROM additional_contact_attempts WHERE workspace_id=? AND company_id=? AND person_id=? AND month=? AND provider=?').bind(...args).first();if(duplicate)return reuseAttempt(duplicate,detail,person,confirmationLevel);throw await reservationHold(env,context,companyId,person.id,month,enforceCompany);}
  // An existing manual reservation may later need an enabled automatic channel.
  // Claim its automatic allowance atomically; manual records do not consume it.
  if(input.automatic===true){
    const claimed=await env.DB.prepare(`UPDATE additional_contact_attempts SET result_json=json_set(result_json,'$.automatic',json('true')) WHERE workspace_id=? AND company_id=? AND person_id=? AND month=? AND provider=? AND (SELECT COUNT(DISTINCT other.person_id) FROM additional_contact_attempts other WHERE other.workspace_id=? AND other.company_id=? AND other.month=? AND other.person_id!=? AND ${budgetAttempt} AND COALESCE(json_extract(other.result_json,'$.automatic'),1)!=0)<MIN(COALESCE((SELECT automatic_buyer_limit FROM additional_contact_policies WHERE workspace_id=?),1),?)`).bind(...args,context.workspaceId,companyId,month,String(person.id),context.workspaceId,P.automaticLimit(input.automatic_buyer_limit??policy.automaticBuyerLimit)).run();
    if(!claimed.meta?.changes)throw await reservationHold(env,context,companyId,person.id,month,true);
  }
  let providerStarted=false;
  const guard=async({phase}={})=>{
    await parentGuard();
    const fresh=await (deps.getCompany||getCrmCompany)(env.DB,context,companyId),active=deps.researchScope?await deps.researchScope.candidate(fresh):fromSnapshot(fresh);
    const matching=active.people.filter(p=>String(p.id)===String(person.id)),selected=matching.length===1&&identityInput(active,matching[0])===originalIdentity?matching[0]:null;
    if(['suppressed','archived'].includes(fresh.company.lifecycle_status)||active.domain!==candidate.domain||active.company!==candidate.company||!selected)throw fail('Workspace company or buyer changed; reload the saved research.');
    const currentContactOptions=buyerContactOptions(active,context,fresh);
    const currentReadiness=deps.researchScope?await deps.researchScope.readiness(active,selected):P.readiness(active,selected,{workEmailSearch,automatic:input.automatic===true,provider:providerName,contactOptions:currentContactOptions});if(!currentReadiness.eligible)throw fail(currentReadiness.reason,409,currentReadiness.code);
    if(input.automatic===true){const currentPolicy=await readAdditionalContactPolicy(env,context.workspaceId),limit=Math.min(currentPolicy.automaticBuyerLimit,P.automaticLimit(input.automatic_buyer_limit??policy.automaticBuyerLimit));if(!P.targets(active,{workEmailSearch,provider:providerName,automaticBuyerLimit:limit,contactOptions:currentContactOptions}).some(p=>String(p.id)===String(person.id)))throw fail('Automatic buyer selection changed. Review the saved research before continuing.',409,'ADDITIONAL_CONTACT_APPROVAL_REQUIRED');}
    if(input.contact_id&&!fresh.contacts?.some(canonicalMatch))throw fail('The saved contact changed; reload before phone research.');
    if(providerName!=='treg'&&input.automatic===true){
      const current=await readAdditionalContactPolicy(env,context.workspaceId);
      if(!current.enabled||current.provider!==providerName)throw fail('Paid contact research requires explicit approval',403,'ADDITIONAL_CONTACT_APPROVAL_REQUIRED');
    }
    if(providerName==='firecrawl'&&!(await readAdditionalContactPolicy(env,context.workspaceId)).enabled)throw fail('Paid email lookup permission changed.',403);
    if(providerName==='hunter'){
      const row=await env.DB.prepare("SELECT metadata_json FROM workspace_service_integrations WHERE workspace_id=? AND provider='hunter'").bind(context.workspaceId).first();let metadata={};try{metadata=JSON.parse(row?.metadata_json||'{}');}catch{}
      if(metadata.additional_verification_enabled!==true)throw fail('Hunter verification permission changed. Review the saved attempt before retrying.',403,'ADDITIONAL_CONTACT_APPROVAL_REQUIRED');
    }
    if(providerName==='treg'){
      if(input.automatic===true)requireAutomaticReview(active,selected);
      const current=await readAdditionalContactPolicy(env,context.workspaceId);
      if(current.provider!=='treg'&&!tregFallback&&!manualEmailFallback||!tregFallback&&(phase==='phone'?!current.phoneEnabled:phase?includeEmail&&!current.enabled:includeEmail&&!current.enabled||includePhone&&!current.phoneEnabled)||tregFallback&&includeEmail&&!current.enabled)throw fail('Paid search was deactivated.');
    }
    await parentGuard();
  };
  guard.writeAuthority=parentGuard.writeAuthority?()=>{
    const prior=parentGuard.writeAuthority(),predicates=[prior.sql],values=[...prior.args];
    predicates.push("EXISTS(SELECT 1 FROM crm_companies WHERE id=? AND workspace_id=? AND normalized_domain=? AND company_name=? AND lifecycle_status NOT IN ('suppressed','archived'))");values.push(companyId,context.workspaceId,candidate.domain,candidate.company);
    if(!deps.researchScope){predicates.push("EXISTS(SELECT 1 FROM crm_intelligence i,json_each(i.research_snapshot_json,'$.buyerResearch.buyers') p WHERE i.company_id=? AND i.workspace_id=? AND (SELECT COUNT(*) FROM json_each(i.research_snapshot_json,'$.buyerResearch.buyers') p2 WHERE CAST(json_extract(p2.value,'$.id') AS TEXT)=?)=1 AND CAST(json_extract(p.value,'$.id') AS TEXT)=? AND COALESCE(NULLIF(json_extract(p.value,'$.publicName'),''),json_extract(p.value,'$.name'),'')=? AND COALESCE(json_extract(p.value,'$.title'),'')=? AND COALESCE(json_extract(p.value,'$.organization'),'')=? AND COALESCE(NULLIF(json_extract(p.value,'$.publicLinkedinUrl'),''),json_extract(p.value,'$.linkedin_url'),'')=?)");values.push(companyId,context.workspaceId,String(person.id),String(person.id),person.publicName||person.name||'',person.title||'',typeof person.organization==='object'?JSON.stringify(person.organization):person.organization||'',person.publicLinkedinUrl||person.linkedin_url||'');}
    if(providerName==='treg'||input.automatic===true){predicates.push('EXISTS(SELECT 1 FROM additional_contact_policies WHERE workspace_id=? AND provider=? AND (?=0 OR enabled=1) AND (?=0 OR phone_enabled=1))');values.push(context.workspaceId,providerName,Number(providerName!=='treg'||includeEmail),Number(providerName==='treg'&&includePhone));}
    if(providerName==='firecrawl'){predicates.push('EXISTS(SELECT 1 FROM additional_contact_policies WHERE workspace_id=? AND enabled=1)');values.push(context.workspaceId);}
    if(providerName==='hunter'){predicates.push("EXISTS(SELECT 1 FROM workspace_service_integrations WHERE workspace_id=? AND provider='hunter' AND json_extract(metadata_json,'$.additional_verification_enabled')=1)");values.push(context.workspaceId);}
    return {sql:predicates.map(s=>'('+s+')').join(' AND '),args:values};
  }:undefined;
  context={...context,guard,writeAuthority:guard.writeAuthority};
  const onDispatch=async()=>{
    const marked=await env.DB.prepare("UPDATE additional_contact_attempts SET result_json=json_set(result_json,'$.provider_started',json('true')),updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND company_id=? AND person_id=? AND month=? AND provider=? AND json_extract(result_json,'$.lookup_identity')=?").bind(...args,lookupIdentity).run();
    if(!marked?.meta?.changes)throw fail('The saved lookup reservation changed before dispatch.',409,'ADDITIONAL_CONTACT_RESERVATION_HOLD');
    providerStarted=true;
  };
  // Independent channels share a reservation, not permission to replace a
  // sibling's completed evidence or submitted-charge history.
  const retainTregAttempt=async({result,error,status})=>{
    for(let retry=0;retry<5;retry++){
      const current=await env.DB.prepare('SELECT status,result_json FROM additional_contact_attempts WHERE workspace_id=? AND company_id=? AND person_id=? AND month=? AND provider=?').bind(...args).first();
      const prior=JSON.parse(current?.result_json||'{}');
      if(!current||prior.lookup_identity!==lookupIdentity)throw fail('The saved lookup reservation changed.',409,'ADDITIONAL_CONTACT_RESERVATION_HOLD');
      const retained={...prior,...(result||{}),lookup_identity:lookupIdentity,provider_started:prior.provider_started===true||providerStarted||Boolean(resuming)};
      if(result){
        delete retained.error;delete retained.code;
        if(result.contact&&prior.contact&&String(result.contact.external_person_id)===String(prior.contact.external_person_id)&&String(result.contact.name).trim().toLowerCase()===String(prior.contact.name).trim().toLowerCase())retained.contact={...prior.contact,...Object.fromEntries(Object.entries(result.contact).filter(([,value])=>value!==null&&value!==''&&value!==undefined))};
        if(result.contactData)retained.contactData=mergeTregContactData(prior.contactData,result.contactData,{includeEmail,includePhone});
        if(retained.contact&&retained.contactData?.phone?.status==='provider_listed'&&retained.contactData.phone.number&&String(retained.contact.phone_status||'').toLowerCase()!=='verified')retained.contact={...retained.contact,phone_number:retained.contactData.phone.number,phone_status:'provider_listed'};
      }else{retained.error=error.message;retained.code=error.code;}
      const accounting=await tregLookupAccounting(env,context,candidate,person,companyId,month,retained.contactData||retained.research||{});
      retained.research={...(retained.research||{}),...accounting};
      if(retained.contactData)Object.assign(retained.contactData,accounting);
      const updated=await env.DB.prepare('UPDATE additional_contact_attempts SET status=?,result_json=?,updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND company_id=? AND person_id=? AND month=? AND provider=? AND result_json=?').bind(error&&current.status==='verified'?'verified':status,JSON.stringify(retained),...args,current.result_json).run();
      if(updated?.meta?.changes)return retained;
    }
    throw fail('The saved lookup is still being reconciled. Retry it without starting a new purchase.',409,'ADDITIONAL_CONTACT_RESERVATION_HOLD');
  };
  try{
    if(providerName==='treg'){
      await guard();
      const result=await (deps.findTreg||findTregWorkEmail)(env,context,candidate,person,companyId,{attemptKey:month,guard,onDispatch,signal:deps.signal,dataLookup,includePhone,includeEmail,existingContact:existing||null,allowAuthReconnect:input.automatic!==true&&input.approved===true});
      const retained=await retainTregAttempt({result,status:result.contact&&C.accepted(result.contact,candidate.domain,confirmationLevel)?'verified':result.request?.status==='processing'?'processing':'not_found'});
      return {...result,...(retained.contact?{contact:retained.contact}:{}),...(retained.contactData?{contactData:retained.contactData}:{}),research:retained.research};
    }
    if(providerName==='firecrawl'){
      await guard();
      const requestId=crypto.randomUUID();
      const [found]=await (deps.lookupFirecrawl||lookupFirecrawlEmails)(env,context.workspaceId,candidate.domain,[person.publicName||person.name],{maxCredits:10,signal:deps.signal,guard:async()=>{await guard();await onDispatch();},requestId});
      await guard();
      const result=await saveLiveEmail(env,context,candidate,person,companyId,{...found,checkedAt:found.checkedAt||new Date().toISOString()});
      const status=result.contact?'verified':found.status;
      await env.DB.prepare('UPDATE additional_contact_attempts SET status=?,result_json=?,updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND company_id=? AND person_id=? AND month=? AND provider=?').bind(status,JSON.stringify({...result,lookup_identity:lookupIdentity,provider_started:providerStarted}),...args).run();
      return result;
    }
    if(providerName==='hunter'){
      await guard();
      const result=await (deps.findHunter||findHunterWorkEmail)(env,context,candidate,person,companyId,{guard,onDispatch});
      await env.DB.prepare('UPDATE additional_contact_attempts SET status=?,result_json=?,updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND company_id=? AND person_id=? AND month=? AND provider=?').bind(result.contact?'verified':'not_found',JSON.stringify({...result,lookup_identity:lookupIdentity,provider_started:providerStarted||Boolean(resuming),automatic:input.automatic===true}),...args).run();return result;
    }
    const resolved=await (deps.resolvePerson||((p)=>deps.researchScope?.resolvePerson?deps.researchScope.resolvePerson(env,p):resolvePerson(env,candidate,p)))(person);
    const request=new Request('https://leadintel.internal/enrich',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({person_id:resolved.id,name:person.publicName||person.name,title:person.title,allow_personal_email:false,phone_lookup:false}),...(deps.signal?{signal:deps.signal}:{})});
    await guard();providerStarted=true;
    const response=await (deps.enrich||enrichCrmContact)(request,env,{}, {context,guard},companyId),result=await response.json();
    if(!response.ok)throw fail(result.error||'Additional services are unavailable',response.status,result.code);
    if(result.contact&&(!C.accepted(result.contact,candidate.domain,'provider_verified')||String(result.contact.name).trim().toLowerCase()!==String(person.publicName||person.name).trim().toLowerCase()))throw fail('Provider result did not confirm this exact buyer and company email');
    if(result.contact?.id&&String(resolved.id)!==String(person.id)){
      await writeCrmRecord(env.DB,{...context,guard,writeAuthority:context.writeAuthority||deps.guard?.writeAuthority},'UPDATE crm_contacts SET external_person_id=? WHERE id=? AND workspace_id=?',[String(person.id),result.contact.id,context.workspaceId]);
      result.contact.external_person_id=String(person.id);
    }
    const status=result.contact?'verified':'not_found';
    result.research={provider:'apollo',status,checkedAt:new Date().toISOString()};
    await env.DB.prepare('UPDATE additional_contact_attempts SET status=?,result_json=?,updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND company_id=? AND person_id=? AND month=? AND provider=?').bind(status,JSON.stringify({...result,lookup_identity:lookupIdentity,provider_started:providerStarted||Boolean(resuming),automatic:input.automatic===true}),...args).run();return result;
  }catch(error){
    const retryable=error.code==='TREG_RETRY_SAME_LOOKUP'||providerName==='treg'&&['TIME_BUDGET','LEASE_EXPIRED'].includes(error.code)||!providerStarted||['CRM_APOLLO_CREDIT_LIMIT','CRM_APOLLO_CAPABILITY_DISABLED','CRM_ENRICHMENT_POLICY_MISSING','CRM_APOLLO_NOT_CONFIGURED'].includes(error.code);
    if(providerName==='treg'){await retainTregAttempt({error,status:retryable?'retryable':'needs_review'});throw error;}
    await env.DB.prepare("UPDATE additional_contact_attempts SET status=?,result_json=json_set(?,'$.provider_started',json(CASE WHEN COALESCE(json_extract(result_json,'$.provider_started'),1)=1 OR ?=1 THEN 'true' ELSE 'false' END)),updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND company_id=? AND person_id=? AND month=? AND provider=?").bind(retryable?'retryable':'needs_review',JSON.stringify({error:error.message,code:error.code,lookup_identity:lookupIdentity,automatic:input.automatic===true}),Number(providerStarted||Boolean(resuming)),...args).run();throw error;
  }
}
export async function handleAdditionalContactRoute(request,env,cors={}){
  const url=new URL(request.url);if(!url.pathname.startsWith('/api/additional-contact-services/'))return null;
  try{
    const workspaceId=url.searchParams.get('workspace_id');if(!workspaceId)throw fail('workspace_id is required',400);
    const token=cookieValue(request,'leadintel_session'),hash=token?await sha256(token):'';
    const user=hash?await env.DB.prepare("SELECT user_id FROM sessions WHERE token_hash=? AND expires_at>datetime('now')").bind(hash).first():null;
    if(!user)throw fail('Authentication required',401);
    const member=await env.DB.prepare('SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=?').bind(workspaceId,user.user_id).first();if(!member)throw fail('Workspace access denied',403);
    const context={workspaceId,userId:user.user_id,role:member.role,sessionHash:hash};
    if(url.pathname.endsWith('/policy')){
      if(request.method==='GET')return json({policy:await readAdditionalContactPolicy(env,workspaceId),role:member.role},200,cors);
      if(request.method==='PUT')return json({policy:await saveAdditionalContactPolicy(env,context,await request.json())},200,cors);
    }
    if(url.pathname.endsWith('/email-evidence')&&request.method==='POST'){
      const guard=await contactRequestGuard(request,env,context);
      return json({records:await importEmailEvidence(env,{...context,guard,writeAuthority:guard.writeAuthority},await request.json())},200,cors);
    }
    if(url.pathname.endsWith('/email')&&request.method==='POST'){
      const guard=await contactRequestGuard(request,env,context);
      const input=await request.json(),runtime=await withWorkspaceServiceCredentials(request,env);await guard();
      return json(await lookupAdditionalEmail(runtime,{...context,writeAuthority:guard.writeAuthority},String(input.company_id||''),input,{signal:request.signal,guard}),200,cors);
    }
    throw fail('Method not allowed',405);
  }catch(error){return json({error:error.message,code:error.code||'ADDITIONAL_CONTACT_HOLD'},error.status||500,cors);}
}
