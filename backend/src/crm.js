import EvidencePolicy from '../../customer/evidence-policy.js';
import ContactPolicy from '../../customer/contact-confirmation-policy.js';
import Crm from '../../customer/crm-engine.js';
const uuid=()=>crypto.randomUUID();
const now=()=>new Date().toISOString();

export const CRM_LIFECYCLES=Object.freeze(['prospect','customer','archived','suppressed']);
export const CRM_PIPELINE_STAGES=Object.freeze(['Discovered','Qualified','Ready for Outreach','Contacted','Replied','Meeting','Proposal','Won','Lost']);
const TERMINAL_STAGES=new Set(['Won','Lost']);

function crmError(code,message,status=400){const error=new Error(message);error.code=code;error.status=status;return error;}
function clean(value,max=1000){return String(value??'').replace(/\s+/g,' ').trim().slice(0,max);}
function safeJson(value,fallback){try{return JSON.parse(value);}catch{return fallback;}}
function jsonString(value,fallback){try{return JSON.stringify(value??fallback);}catch{return JSON.stringify(fallback);}}
function validActivityId(value){return /^[A-Za-z0-9._:-]{8,128}$/.test(String(value||''));}
function isContactUniqueConstraint(error){const message=String(error?.message||'');return message.includes('UNIQUE constraint failed: crm_contacts.')&&/normalized_email|external_person_id/.test(message);}
function safeUrl(value){const raw=clean(value,2000);if(!raw)return '';try{const candidate=/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)?raw:`https://${raw}`;const url=new URL(candidate);return ['http:','https:'].includes(url.protocol)?url.href:'';}catch{return '';}}

export function normalizeDomain(value){const raw=clean(value,2000);if(!raw||/\s/.test(raw))return '';try{const candidate=/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)?raw:`https://${raw}`;const url=new URL(candidate);let host=String(url.hostname||'').toLowerCase().replace(/\.$/,'').replace(/^www\./,'');if(!host||host==='localhost'||!host.includes('.'))return '';return EvidencePolicy.companyDomain(host).slice(0,253);}catch{return '';}}
export function normalizeEmail(value){const email=clean(value,320).toLowerCase();if(!email||/\s/.test(email)||!(/^[^@]+@[^@]+\.[^@]+$/.test(email)))return '';return email;}
export function validateLifecycle(value){const lifecycle=clean(value,32);if(!CRM_LIFECYCLES.includes(lifecycle))throw crmError('CRM_INVALID_LIFECYCLE',`Invalid CRM lifecycle: ${lifecycle||'(empty)'}`);return lifecycle;}
export function normalizePipelineStage(value,{allowNull=true}={}){if(value===null||value===undefined||value===''){if(allowNull)return null;throw crmError('CRM_INVALID_PIPELINE_STAGE','Pipeline stage is required');}const stage=clean(value,64)==='Contact Found'?'Qualified':clean(value,64);if(!CRM_PIPELINE_STAGES.includes(stage))throw crmError('CRM_INVALID_PIPELINE_STAGE',`Invalid CRM pipeline stage: ${stage}`);return stage;}
export function nextPipelineStage(current,requested){const next=normalizePipelineStage(requested,{allowNull:false});const existing=normalizePipelineStage(current);if(!existing)return next;if(TERMINAL_STAGES.has(existing))return existing;return CRM_PIPELINE_STAGES.indexOf(next)>=CRM_PIPELINE_STAGES.indexOf(existing)?next:existing;}
export function canRestoreSuppressed(role){return clean(role,32).toLowerCase()==='owner';}

async function companyRow(db,workspaceId,id){return db.prepare(`SELECT * FROM crm_companies WHERE id=? AND workspace_id=? AND deleted_at IS NULL`).bind(id,workspaceId).first();}
export async function findCrmCompanyByDomain(db,workspaceId,value){const domain=normalizeDomain(value);if(!domain)return null;const aliases=[domain,...['www','media','investors','investor','newsroom','news','press','ir','en','sv','se','fi','de','fr','lv','lt','ee','pl','es','it'].map(prefix=>`${prefix}.${domain}`).filter(alias=>EvidencePolicy.companyDomain(alias)===domain)];return db.prepare(`SELECT * FROM crm_companies WHERE workspace_id=? AND normalized_domain IN (${aliases.map(()=>'?').join(',')}) AND deleted_at IS NULL ORDER BY CASE WHEN lifecycle_status='suppressed' THEN 0 WHEN normalized_domain=? THEN 1 ELSE 2 END, id LIMIT 1`).bind(workspaceId,...aliases,domain).first();}
async function companyByDomain(db,workspaceId,domain){return findCrmCompanyByDomain(db,workspaceId,domain);}
function parseIntelligence(row){if(!row)return null;return {...row,matched_signals:safeJson(row.matched_signals_json,[]),evidence:safeJson(row.evidence_json,[]),score_breakdown:safeJson(row.score_breakdown_json,{}),research_snapshot:safeJson(row.research_snapshot_json,{})};}
function parseActivity(row){return {...row,metadata:safeJson(row.metadata_json,{})};}
// Paid lookup receipts are immutable commercial history. Project them on reads
// independently of the replaceable public-research snapshot and timeline page.
async function retainedContactData(db,workspaceId,companyId,domain){
  const {results=[]}=await db.prepare(`WITH ranked AS (
    SELECT metadata_json,occurred_at,created_at,id,
      ROW_NUMBER() OVER (PARTITION BY json_extract(metadata_json,'$.contact_data.personId') ORDER BY occurred_at DESC,created_at DESC,id DESC) AS latest,
      ROW_NUMBER() OVER (PARTITION BY json_extract(metadata_json,'$.contact_data.personId') ORDER BY CASE WHEN json_extract(metadata_json,'$.contact_data.profile.status')='provider_reported' THEN 0 ELSE 1 END,occurred_at DESC,created_at DESC,id DESC) AS profile_rank,
      ROW_NUMBER() OVER (PARTITION BY json_extract(metadata_json,'$.contact_data.personId') ORDER BY CASE WHEN json_extract(metadata_json,'$.contact_data.phone.status')='provider_listed' THEN 0 ELSE 1 END,occurred_at DESC,created_at DESC,id DESC) AS phone_rank
    FROM crm_activities WHERE workspace_id=? AND company_id=? AND activity_type='contact.enriched' AND json_valid(metadata_json) AND json_extract(metadata_json,'$.contact_data.version')=1
      AND NOT EXISTS (SELECT 1 FROM crm_contacts ct WHERE ct.workspace_id=crm_activities.workspace_id AND ct.company_id=crm_activities.company_id AND ct.external_person_id=CAST(json_extract(crm_activities.metadata_json,'$.contact_data.personId') AS TEXT) AND ct.archived_at IS NOT NULL)
  ), profile_fields AS (
    SELECT ranked.id,ROW_NUMBER() OVER (PARTITION BY json_extract(metadata_json,'$.contact_data.personId'),field.key ORDER BY occurred_at DESC,created_at DESC,ranked.id DESC) AS field_rank
    FROM ranked,json_each(ranked.metadata_json,'$.contact_data.profile') field
    WHERE json_extract(metadata_json,'$.contact_data.profile.status')='provider_reported'
      AND field.key IN ('title','company','linkedinUrl','city','country','seniority','source','checkedAt') AND field.type='text' AND length(trim(field.value))>0
  ) SELECT * FROM ranked WHERE latest=1 OR profile_rank=1 OR phone_rank=1 OR id IN (SELECT id FROM profile_fields WHERE field_rank=1) ORDER BY occurred_at,created_at,id`).bind(workspaceId,companyId).all();
  const people=new Map();
  for(const row of results){
    const data=safeJson(row.metadata_json,{}).contact_data;
    if(!data?.personId||normalizeDomain(data.domain)!==domain)continue;
    const saved=people.get(String(data.personId));
    const prior=saved?.identityName&&data.identityName&&clean(saved.identityName).toLowerCase()!==clean(data.identityName).toLowerCase()?null:saved;
    // A later inconclusive result must not erase an earlier returned field.
    const profile={...(prior?.profile||{}),...(data.profile?.status==='provider_reported'?Object.fromEntries(Object.entries(data.profile).filter(([,v])=>v!==''&&v!==null&&v!==undefined)):prior?.profile?.status==='provider_reported'?{}:data.profile||{})};
    const phone=data.phone?.number?data.phone:prior?.phone?.number?prior.phone:data.phone;
    people.set(String(data.personId),{...prior,...data,profile,phone,lastAttempt:{status:data.status,checkedAt:data.checkedAt,profile:data.profile?.status,phone:data.lastAttempt?.phone||data.phone?.status,phoneReason:data.lastAttempt?.phoneReason||data.phone?.reason||''},status:profile.status==='provider_reported'||phone?.number||prior?.status==='updated'?'updated':data.status});
  }
  return [...people.values()];
}
function contactDataMatches(data,person){
  const id=person.external_person_id||person.id;
  const profile=person.publicLinkedinUrl||person.linkedin_url;
  const normalized=value=>String(value||'').replace(/^https?:\/\/(?:[a-z]+\.)?linkedin.com\//,'linkedin.com/').replace(/\/$/,'');
  return String(data.personId)===String(id)&&(!data.identityName||clean(data.identityName).toLowerCase()===clean(person.publicName||person.name).toLowerCase())&&(!data.identityLinkedinUrl||!profile||normalized(data.identityLinkedinUrl)===normalized(profile));
}
function parseActivityCursor(value){if(!value)return null;try{const cursor=JSON.parse(String(value));if(!cursor||typeof cursor!=='object'||Array.isArray(cursor)||!clean(cursor.occurred_at,64)||!clean(cursor.created_at,64)||!validActivityId(cursor.id))throw new Error('Invalid cursor');return {occurred_at:clean(cursor.occurred_at,64),created_at:clean(cursor.created_at,64),id:String(cursor.id)};}catch{throw crmError('CRM_ACTIVITY_CURSOR_INVALID','Invalid CRM activity cursor');}}

function activityValues(context,activity={}){const workspaceId=clean(context?.workspaceId,160);const companyId=clean(activity.companyId||activity.company_id,160);if(!workspaceId||!companyId)throw crmError('CRM_ACTIVITY_INVALID','Workspace and company are required');const type=clean(activity.type||activity.activity_type,80);if(!type)throw crmError('CRM_ACTIVITY_INVALID','Activity type is required');return [validActivityId(activity.id)?String(activity.id):uuid(),workspaceId,companyId,clean(activity.contactId||activity.contact_id,160)||null,type,clean(activity.channel,40)||null,clean(activity.direction,40)||null,clean(activity.subject,500)||null,clean(activity.summary,4000)||null,jsonString(activity.metadata,{}),clean(activity.occurredAt||activity.occurred_at,64)||now(),now(),clean(context?.userId,160)||null];}
// Delay preparation until after the last internal read and fresh workflow check.
// Automatic writes carry the same run/source predicates inside their SQL commit;
// ordinary CRM callers retain their existing statements and transaction behavior.
function crmWrite(_db,sql){return {bind:(...args)=>({crmSql:sql,crmArgs:args})};}
function prepareCrmWrite(db,statement,authority){
  if(!statement.crmSql){if(authority)throw crmError('CRM_WRITE_GUARD_REQUIRED','Automatic CRM write needs current workflow authority',409);return statement;}
  let sql=statement.crmSql,args=statement.crmArgs;
  if(authority){
    if(/\bVALUES\s*\([^()]*\)/i.test(sql))sql=sql.replace(/\bVALUES\s*\(([^()]*)\)/i,(_match,values)=>`SELECT ${values} WHERE (${authority.sql})`);
    else if(/\bWHERE\b/i.test(sql))sql+=` AND (${authority.sql})`;
    else throw crmError('CRM_WRITE_GUARD_REQUIRED','Automatic CRM write needs a guarded statement',409);
    args=[...args,...authority.args];
  }
  return db.prepare(sql).bind(...args);
}
async function executeCrmWrites(db,context,statements,primaryStatementIndex=0){
  let result;for(let attempt=0;attempt<3;attempt++){
    await context?.guard?.();const authority=context?.writeAuthority?.();
    const assertions=context?.messageAssertions||[];try{result=(await db.batch([...assertions,...statements.map(statement=>prepareCrmWrite(db,statement,authority))])).slice(assertions.length);}catch(cause){await context?.guard?.();if(assertions.length&&/malformed JSON/i.test(String(cause.message)))throw crmError('CRM_SCRIPT_CONTEXT_CHANGED','Message context changed. Your draft is preserved; reload and review.',409);throw cause;}
    if(!authority||Number(result?.[primaryStatementIndex]?.meta?.changes||0)>0)return result;
    // Refresh only the local write after a benign source save. A revoked or
    // materially changed workflow throws here; provider work is never replayed.
    await context?.guard?.();
  }
  return result;
}
export async function writeCrmRecord(db,context,sql,args=[]){return (await executeCrmWrites(db,context,[crmWrite(db,sql).bind(...args)]))[0];}
function activityInsertStatement(db,values,guardSql='',guardArgs=[]){const columns='id,workspace_id,company_id,contact_id,activity_type,channel,direction,subject,summary,metadata_json,occurred_at,created_at,actor_user_id';const placeholders=values.map(()=>'?').join(',');const sql=guardSql?`INSERT OR IGNORE INTO crm_activities(${columns}) SELECT ${placeholders} WHERE ${guardSql}`:`INSERT OR IGNORE INTO crm_activities(${columns}) VALUES(${placeholders})`;return crmWrite(db,sql).bind(...values,...guardArgs);}
async function writeWithActivity(db,context,activity,statements=[],primaryStatementIndex=0){const values=activityValues(context,activity);const [id,workspaceId,companyId,contactId]=values;const company=await companyRow(db,workspaceId,companyId);if(!company)throw crmError('CRM_COMPANY_NOT_FOUND','CRM company not found',404);let validContactId=contactId;if(validContactId){const contact=await db.prepare(`SELECT id FROM crm_contacts WHERE id=? AND workspace_id=? AND company_id=? AND archived_at IS NULL`).bind(validContactId,workspaceId,companyId).first();if(!contact)values[3]=null;}const result=await executeCrmWrites(db,context,[...statements,activityInsertStatement(db,values,activity.onlyIfChanged?'changes()>0':'')],primaryStatementIndex);const activityResult=result?.at?.(-1);return {id,inserted:Number(activityResult?.meta?.changes||0)>0,...(activity.onlyIfChanged?{changed:Number(result?.[primaryStatementIndex]?.meta?.changes||0)>0}:{})};}
function guardedActivityStatement(db,context,activity,guardSql,guardArgs=[]){const values=activityValues(context,activity);return activityInsertStatement(db,values,guardSql,guardArgs);}

export async function appendCrmActivity(db,context,activity={}){return writeWithActivity(db,context,activity);}

async function findContactIdentity(db,workspaceId,companyId,{email,source,externalId}){
  const byEmail=email?await db.prepare(`SELECT * FROM crm_contacts WHERE workspace_id=? AND normalized_email=?`).bind(workspaceId,email).first():null;
  const byExternal=externalId?await db.prepare(`SELECT * FROM crm_contacts WHERE workspace_id=? AND company_id=? AND source=? AND external_person_id=?`).bind(workspaceId,companyId,source,externalId).first():null;
  if(byEmail&&byExternal&&byEmail.id!==byExternal.id)throw crmError('CRM_CONTACT_CONFLICT','The email and external identity belong to different contacts',409);
  const existing=byEmail||byExternal;
  if(existing&&existing.company_id!==companyId)throw crmError('CRM_CONTACT_CONFLICT','This contact email is already attached to another company',409);
  if(existing?.archived_at)throw crmError('CRM_CONTACT_ARCHIVED','This contact is archived and cannot be silently reactivated',409);
  return existing;
}

async function provenStaffDomain(db,workspaceId,company,listing){
  if(!ContactPolicy.staffDomainSource(listing.email,listing.name,listing.url,company.normalized_domain))return false;
  const {staffDomainProof}=await import('./staff-mail-domain.js');
  return staffDomainProof(db,workspaceId,company,listing);
}
async function provenListedAddress(db,workspaceId,company,listing){
  const {listedAddressProof}=await import('./listed-address-proof.js');
  return listedAddressProof(db,workspaceId,company,listing);
}
// The mark names the proven address, so a row whose address changes later is no longer accepted.
async function markStaffDomain(db,context,workspaceId,contactId,email){
  const stamp=now();
  await executeCrmWrites(db,context,[crmWrite(db,`UPDATE crm_contacts SET verification_provider=?,verified_at=?,updated_at=? WHERE id=? AND workspace_id=? AND normalized_email=? AND email_status='public_listed' AND source='public_listing' AND archived_at IS NULL`).bind(ContactPolicy.staffDomainMark(email),stamp,stamp,contactId,workspaceId,email)]);
}

export async function upsertCrmContacts(db,context,companyId,contacts=[]){
  const workspaceId=clean(context?.workspaceId,160);
  const company=await companyRow(db,workspaceId,companyId);
  if(!company)throw crmError('CRM_COMPANY_NOT_FOUND','CRM company not found',404);
  const saved=[];
  for(const input of (Array.isArray(contacts)?contacts:[]).slice(0,50)){
    const email=normalizeEmail(input?.work_email||input?.email);
    const source=clean(input?.source,80)||'manual';
    const externalId=clean(input?.external_person_id||input?.id,180)||null;
    const identity={email,source,externalId};
    const name=clean(input?.name,180)||null;
    const title=clean(input?.title,180)||null;
    const workEmail=email?clean(input?.work_email||input?.email,320):null;
    const emailStatus=input?.email_status==='public_confirmed'?'public_unverified':clean(input?.email_status,64)||null;
    const linkedin=clean(input?.linkedin_url,1000)||null;
    const publicNameUrl=clean(input?.public_name_url,2000)||null;
    const publicEmailUrl=clean(input?.public_email_url,2000)||null;
    const publicLinkedinUrl=clean(input?.public_linkedin_url,2000)||null;
    // An address on the staff's own second mail domain: the server proves it on its saved copy of the staff page
    // (staff-mail-domain.js) and then marks the row for exactly this address.
    let staffDomain=false;
    if(emailStatus==='public_listed'&&(source!=='public_listing'||!ContactPolicy.listedSource(email,name,publicEmailUrl,company.normalized_domain)&&!(staffDomain=await provenStaffDomain(db,workspaceId,company,{email,name,url:publicEmailUrl}))))throw crmError('CRM_LISTED_EMAIL_INVALID','A listed company email needs the exact buyer name, company domain and public source. An address on another mail domain is accepted only when two staff cards on the saved company staff page show that domain.',400);
    // An address on the website domain named on the company's own page: the server's own copy of that page must
    // print it for this person (listed-address-proof.js). The browser's word alone is not enough.
    if(emailStatus==='public_listed'&&!staffDomain&&await provenListedAddress(db,workspaceId,company,{email,name,url:publicEmailUrl})===false)throw crmError('CRM_LISTED_EMAIL_UNPROVEN','LeadIntel holds no copy of this company page that shows the address beside this person. Run Find buyers again and then approve the address.',409);
    let existing=await findContactIdentity(db,workspaceId,companyId,identity);
    // The buyer of such a company is already saved without an address (no address stands on the website domain).
    // The proven staff address completes that one row; a second row for the same person would leave the page
    // holding the empty one and refuse the handoff.
    if(!existing&&staffDomain&&externalId){
      const rows=(await db.prepare(`SELECT * FROM crm_contacts WHERE workspace_id=? AND company_id=? AND external_person_id=? AND normalized_email IS NULL AND archived_at IS NULL`).bind(workspaceId,companyId,externalId).all()).results||[];
      if(rows.length===1&&clean(rows[0].name).toLowerCase()===clean(name).toLowerCase())existing=rows[0];
    }
    if(!existing){
      const id=uuid();
      const stamp=now();
      const insert=crmWrite(db,`INSERT OR IGNORE INTO crm_contacts(id,workspace_id,company_id,name,title,work_email,normalized_email,external_person_id,email_status,linkedin_url,source,public_name_url,public_email_url,public_linkedin_url,created_at,updated_at,archived_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)`).bind(id,workspaceId,companyId,name,title,workEmail,email||null,externalId,emailStatus,linkedin,source,publicNameUrl,publicEmailUrl,publicLinkedinUrl,stamp,stamp);
      const event=guardedActivityStatement(db,context,{companyId,contactId:id,type:'contact.added',summary:name||email||'Contact added',metadata:{source}},`EXISTS (SELECT 1 FROM crm_contacts WHERE id=? AND workspace_id=? AND company_id=?)`,[id,workspaceId,companyId]);
      const result=await executeCrmWrites(db,context,[insert,event]);
      const inserted=Number(result?.[0]?.meta?.changes||0)>0;
      if(inserted){
        if(staffDomain)await markStaffDomain(db,context,workspaceId,id,email);
        saved.push(await db.prepare(`SELECT * FROM crm_contacts WHERE id=? AND workspace_id=?`).bind(id,workspaceId).first());
        continue;
      }
      existing=await findContactIdentity(db,workspaceId,companyId,identity);
      if(!existing)throw crmError('CRM_CONTACT_SAVE_CONFLICT','Contact changed while it was being saved',409);
    }
    const stamp=now();
    if(emailStatus==='public_listed'&&['invalid','undeliverable','bounced','rejected','suppressed'].includes(String(existing.email_status||'').toLowerCase()))throw crmError('CRM_EMAIL_REJECTED','This email was rejected or marked invalid. Review it before proceeding.',409);
    const text=value=>clean(value).toLowerCase(),profile=value=>text(value).replace(/^https?:\/\/(?:[a-z0-9-]+\.)*linkedin\.com/i,'https://linkedin.com').replace(/\/$/,'');
    if(emailStatus==='public_listed'&&((name&&existing.name&&text(name)!==text(existing.name))||(externalId&&existing.external_person_id&&externalId!==existing.external_person_id)||new Set([linkedin,publicLinkedinUrl,existing.linkedin_url,existing.public_linkedin_url].filter(Boolean).map(profile)).size>1))throw crmError('CRM_LISTED_IDENTITY_CHANGED','The saved person differs from this listing. Review the exact buyer before proceeding.',409);
    const verified=['verified','public_confirmed','public_listed'].includes(String(existing.email_status||'').toLowerCase())&&(emailStatus==='public_unverified'||emailStatus==='public_listed'&&ContactPolicy.accepted(existing,company.normalized_domain))||['invalid','undeliverable','bounced','rejected','suppressed'].includes(String(existing.email_status||'').toLowerCase())&&emailStatus==='public_unverified';
    const resetProof=emailStatus==='public_listed'&&!verified?',verification_provider=NULL,verified_at=NULL':'';
    const guardFields=['name','title','normalized_email','work_email','external_person_id','email_status','source','public_name_url','public_email_url','linkedin_url','public_linkedin_url','verification_provider','verified_at','updated_at','archived_at'].filter(field=>Object.hasOwn(existing,field));
    const contactGuard=guardFields.map(field=>` AND ${field} IS ?`).join('');
    const update=crmWrite(db,`UPDATE crm_contacts SET name=?,title=?,work_email=?,normalized_email=?,external_person_id=?,email_status=?,linkedin_url=?,source=?,public_name_url=?,public_email_url=?,public_linkedin_url=?,updated_at=?${resetProof} WHERE id=? AND workspace_id=?${contactGuard}`).bind(verified?existing.name:name||existing.name,title||existing.title,verified?existing.work_email:workEmail||existing.work_email,verified?existing.normalized_email:email||existing.normalized_email,verified?existing.external_person_id:externalId||existing.external_person_id,verified?existing.email_status:emailStatus||existing.email_status,verified?existing.linkedin_url:linkedin||existing.linkedin_url,verified?existing.source:source||existing.source,verified?existing.public_name_url:publicNameUrl||existing.public_name_url,verified?existing.public_email_url:publicEmailUrl||existing.public_email_url,verified?existing.public_linkedin_url:publicLinkedinUrl||existing.public_linkedin_url,stamp,existing.id,workspaceId,...guardFields.map(field=>existing[field]??null));
    try{
      const written=await writeWithActivity(db,context,{companyId,contactId:existing.id,type:'contact.updated',summary:name||email||'Contact updated',metadata:{source},onlyIfChanged:true},[update]);
      if(!written.changed)throw crmError('CRM_CONTACT_SAVE_CONFLICT','Contact evidence changed while saving. Refresh and review this exact buyer.',409);
    }catch(error){
      if(isContactUniqueConstraint(error))throw crmError('CRM_CONTACT_CONFLICT','This contact email or external identity already exists',409);
      throw error;
    }
    if(staffDomain)await markStaffDomain(db,context,workspaceId,existing.id,email);
    saved.push(await db.prepare(`SELECT * FROM crm_contacts WHERE id=? AND workspace_id=?`).bind(existing.id,workspaceId).first());
  }
  return saved;
}

export async function upsertCrmIntelligence(db,context,companyId,intelligence={}, {companyOnly=false}={}){
  const workspaceId=clean(context?.workspaceId,160),stamp=now();
  const snapshot=companyOnly?Crm.companyResearchPatch(intelligence.research_snapshot):intelligence.research_snapshot;
  const fields=[jsonString(intelligence.matched_signals,[]),jsonString(intelligence.evidence,[]),clean(intelligence.opportunity_hypothesis,4000)||null,jsonString(intelligence.score_breakdown,{}),clean(intelligence.confidence,40)||null,jsonString(snapshot,{})];
  // Capture the actual previous row inside the same transaction as replacement.
  // This is immutable history, never a fallback approval for current research.
  const archive=crmWrite(db,`INSERT INTO crm_activities(id,workspace_id,company_id,contact_id,activity_type,channel,direction,subject,summary,metadata_json,occurred_at,created_at,actor_user_id)
    SELECT ?,workspace_id,company_id,NULL,'intelligence.snapshot',NULL,NULL,NULL,'Previous commercial intelligence retained',
      json_object('version',1,'intelligence',json_object('matched_signals',json(matched_signals_json),'evidence',json(evidence_json),'opportunity_hypothesis',opportunity_hypothesis,'score_breakdown',json(score_breakdown_json),'confidence',confidence,'research_snapshot',json(research_snapshot_json),'intelligence_updated_at',intelligence_updated_at)),
      intelligence_updated_at,?,? FROM crm_intelligence WHERE company_id=? AND workspace_id=?
      AND NOT (matched_signals_json IS ? AND evidence_json IS ? AND opportunity_hypothesis IS ? AND score_breakdown_json IS ? AND confidence IS ? AND research_snapshot_json IS ${companyOnly?'json_patch(research_snapshot_json,?)':'?'})`)
    .bind(uuid(),stamp,clean(context?.userId,160)||null,companyId,workspaceId,...fields);
  // Patch against the current row inside SQLite, so a newer Buyer commit can
  // never be replaced by a Companies card's older or empty local copy.
  const upsert=crmWrite(db,`INSERT INTO crm_intelligence(company_id,workspace_id,matched_signals_json,evidence_json,opportunity_hypothesis,score_breakdown_json,confidence,research_snapshot_json,intelligence_updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(company_id) DO UPDATE SET workspace_id=excluded.workspace_id,matched_signals_json=excluded.matched_signals_json,evidence_json=excluded.evidence_json,opportunity_hypothesis=excluded.opportunity_hypothesis,score_breakdown_json=excluded.score_breakdown_json,confidence=excluded.confidence,research_snapshot_json=${companyOnly?'json_patch(crm_intelligence.research_snapshot_json,excluded.research_snapshot_json)':'excluded.research_snapshot_json'},intelligence_updated_at=excluded.intelligence_updated_at`)
    .bind(companyId,workspaceId,...fields,stamp);
  await writeWithActivity(db,context,{companyId,type:'intelligence.updated',summary:'Commercial intelligence updated',metadata:{confidence:fields[4]}},[archive,upsert],1);
  return parseIntelligence(await db.prepare(`SELECT * FROM crm_intelligence WHERE company_id=? AND workspace_id=?`).bind(companyId,workspaceId).first());
}

export async function getCrmCompany(db,context,companyId){
  const workspaceId=clean(context?.workspaceId,160),company=await companyRow(db,workspaceId,companyId);
  if(!company)throw crmError('CRM_COMPANY_NOT_FOUND','CRM company not found',404);
  const {results:contacts=[]}=await db.prepare(`SELECT * FROM crm_contacts WHERE workspace_id=? AND company_id=? AND archived_at IS NULL ORDER BY updated_at DESC`).bind(workspaceId,companyId).all();
  // Public research and paid enrichment can retain separate source records for
  // one external identity. Existing hydrators select the first matching record.
  const domain=normalizeDomain(company.normalized_domain||company.website);
  contacts.sort((a,b)=>Number(ContactPolicy.accepted(b,domain))-Number(ContactPolicy.accepted(a,domain)));
  const intelligence=parseIntelligence(await db.prepare(`SELECT * FROM crm_intelligence WHERE workspace_id=? AND company_id=?`).bind(workspaceId,companyId).first());
  const contactData=await retainedContactData(db,workspaceId,companyId,normalizeDomain(company.normalized_domain||company.website));
  if(intelligence)intelligence.contactData=contactData;
  for(const person of intelligence?.research_snapshot?.buyerResearch?.buyers||[]){
    const data=contactData.find(d=>contactDataMatches(d,person));if(data)person.contactData=data;
  }
  for(const contact of contacts){const data=contactData.find(d=>contactDataMatches(d,contact));if(data)contact.contact_data=data;}
  // A public-source identity can have a different ID from its exact Apollo match.
  if(contacts.some(c=>c.phone_number||String(c.phone_status).toLowerCase()==='pending')){
    let aliases=[];
    try{aliases=(await db.prepare('SELECT a.person_id,a.identity_json,a.apollo_id,r.contact_id FROM buyer_phone_aliases a LEFT JOIN buyer_phone_lookups f ON f.workspace_id=a.workspace_id AND f.company_id=a.company_id AND f.apollo_id=a.apollo_id LEFT JOIN crm_enrichment_requests r ON r.id=f.request_id AND r.workspace_id=a.workspace_id AND r.company_id=a.company_id WHERE a.workspace_id=? AND a.company_id=?').bind(workspaceId,companyId).all()).results||[];}catch(error){if(!/no such table/i.test(String(error.message)))throw error;}
    for(const c of contacts)c.phone_identity_aliases=aliases.filter(a=>a.contact_id===c.id||a.apollo_id===c.external_person_id).map(a=>({id:a.person_id,identity:a.identity_json}));
  }
  let phoneRequests=[];
  try{phoneRequests=(await db.prepare("SELECT id,contact_id,person_provider_id,status,credits_used,created_at,updated_at FROM crm_enrichment_requests WHERE workspace_id=? AND company_id=? AND provider='apollo' AND phone_requested=1 ORDER BY created_at DESC,rowid DESC LIMIT 50").bind(workspaceId,companyId).all()).results||[];}catch(error){if(!/no such table/i.test(String(error.message)))throw error;}
  const trace=intelligence?.research_snapshot?.buyerResearch?.discovery?.phoneEnrichment;
  if(trace){const current=phoneRequests.find(row=>row.contact_id===trace.contactId);if(current){const contact=contacts.find(row=>row.id===trace.contactId);trace.status=contact?.phone_number&&['verified','provider_listed'].includes(String(contact.phone_status).toLowerCase())?'available':['processing','pending_phone'].includes(current.status)?'pending':current.status==='failed'?'failed':'unavailable';trace.checkedAt=current.updated_at;trace.events=[...(trace.events||[]).filter(row=>row.provider!=='apollo'),{provider:'apollo',status:trace.status==='available'?'available':trace.status==='pending'?'requested':trace.status==='failed'?'failed':'not_found',reason:current.status,requestId:current.id,checkedAt:current.updated_at}];}}
  const history=await listCrmActivities(db,context,companyId,{limit:40});
  return {company,contacts,intelligence,contactData,phoneRequests,activities:history.activities,activity_next_cursor:history.next_cursor};
}

// Recipient verification must not load the company's full intelligence,
// enrichment ledger or unrelated script snapshots.
export async function getCrmRecipient(db,context,companyId,selection={}){
  const workspaceId=clean(context?.workspaceId,160),personId=clean(selection.personId,160),contactId=clean(selection.contactId,160),channel=clean(selection.channel,20);
  if(!personId||!['email','linkedin'].includes(channel))throw crmError('CRM_RECIPIENT_REQUIRED','A buyer identity and email or LinkedIn channel are required',400);
  const company=await companyRow(db,workspaceId,companyId);if(!company)throw crmError('CRM_COMPANY_NOT_FOUND','CRM company not found',404);
  const {results:contacts=[]}=await db.prepare(`SELECT * FROM crm_contacts WHERE workspace_id=? AND company_id=? AND archived_at IS NULL AND ${contactId?'id=?':'external_person_id=?'} ORDER BY updated_at DESC LIMIT 10`).bind(workspaceId,companyId,contactId||personId).all();
  const domain=normalizeDomain(company.normalized_domain||company.website);contacts.sort((a,b)=>Number(ContactPolicy.accepted(b,domain))-Number(ContactPolicy.accepted(a,domain)));
  const history=await listCrmActivities(db,context,companyId,{limit:5,personId,channel});
  return {recipient_view:true,company,contacts,activities:history.activities,activity_next_cursor:history.next_cursor};
}

export async function listCrmActivities(db,context,companyId,filters={}){
  const workspaceId=clean(context?.workspaceId,160),company=await companyRow(db,workspaceId,companyId);if(!company)throw crmError('CRM_COMPANY_NOT_FOUND','CRM company not found',404);
  const limit=Math.max(1,Math.min(100,Number(filters.limit)||40)),cursor=parseActivityCursor(filters.cursor),clauses=['workspace_id=?','company_id=?'],args=[workspaceId,companyId];
  if(filters.personId){
    const personId=clean(filters.personId,160),channel=clean(filters.channel,20);if(!personId||!['email','linkedin'].includes(channel))throw crmError('CRM_RECIPIENT_REQUIRED','A buyer identity and email or LinkedIn channel are required',400);
    clauses.push("CAST(CASE WHEN json_valid(metadata_json) THEN json_extract(metadata_json,'$.script_package.item.selectedPersonId') END AS TEXT)=?","CASE WHEN json_valid(metadata_json) THEN COALESCE(NULLIF(json_extract(metadata_json,'$.script_package.item.channel'),''),'email') END=?");args.push(personId,channel);
  }
  if(cursor){clauses.push(`(occurred_at<? OR (occurred_at=? AND created_at<?) OR (occurred_at=? AND created_at=? AND id<?))`);args.push(cursor.occurred_at,cursor.occurred_at,cursor.created_at,cursor.occurred_at,cursor.created_at,cursor.id);}
  args.push(limit+1);const {results=[]}=await db.prepare(`SELECT * FROM crm_activities WHERE ${clauses.join(' AND ')} ORDER BY occurred_at DESC,created_at DESC,id DESC LIMIT ?`).bind(...args).all();
  const hasMore=results.length>limit,activities=results.slice(0,limit),last=activities.at(-1);return {activities:activities.map(parseActivity),next_cursor:hasMore&&last?JSON.stringify({occurred_at:last.occurred_at,created_at:last.created_at,id:last.id}):null};
}

export async function listCrmCompanies(db,context,filters={}){const workspaceId=clean(context?.workspaceId,160);const clauses=[`c.workspace_id=?`,`c.deleted_at IS NULL`];const args=[workspaceId];const lifecycle=clean(filters.lifecycle,32);if(lifecycle&&lifecycle!=='all'){validateLifecycle(lifecycle);clauses.push(`c.lifecycle_status=?`);args.push(lifecycle);}const pipeline=clean(filters.pipeline_stage||filters.pipelineStage,64);if(pipeline==='active'){clauses.push(`c.pipeline_stage IS NOT NULL`);}else if(pipeline){clauses.push(`c.pipeline_stage=?`);args.push(normalizePipelineStage(pipeline,{allowNull:false}));}const q=clean(filters.q,200);if(q){clauses.push(`(c.company_name LIKE ? COLLATE NOCASE OR c.normalized_domain LIKE ? COLLATE NOCASE OR EXISTS (SELECT 1 FROM crm_contacts ct WHERE ct.workspace_id=c.workspace_id AND ct.company_id=c.id AND ct.archived_at IS NULL AND (ct.name LIKE ? COLLATE NOCASE OR ct.normalized_email LIKE ? COLLATE NOCASE)))`);const needle=`%${q}%`;args.push(needle,needle,needle,needle);}const limit=Math.max(1,Math.min(100,Number(filters.limit)||50));const offset=Math.max(0,Number(filters.cursor)||0);const sql=`SELECT c.*,(SELECT i.matched_signals_json FROM crm_intelligence i WHERE i.company_id=c.id AND i.workspace_id=c.workspace_id) AS matched_signals_json,(SELECT COUNT(*) FROM crm_contacts ct WHERE ct.company_id=c.id AND ct.workspace_id=c.workspace_id AND ct.archived_at IS NULL) AS contact_count,(SELECT MAX(a.occurred_at) FROM crm_activities a WHERE a.company_id=c.id AND a.workspace_id=c.workspace_id) AS last_activity_at FROM crm_companies c WHERE ${clauses.join(' AND ')} ORDER BY c.updated_at DESC,c.company_name ASC LIMIT ? OFFSET ?`;args.push(limit+1,offset);const {results=[]}=await db.prepare(sql).bind(...args).all();const hasMore=results.length>limit;return {companies:results.slice(0,limit),next_cursor:hasMore?String(offset+limit):null};}

export async function upsertCrmCompany(db,context,input={}){
  const workspaceId=clean(context?.workspaceId,160);
  if(!workspaceId)throw crmError('CRM_WORKSPACE_REQUIRED','Workspace is required');
  const companyOnly=input.intelligence_scope==='company';
  if(input.intelligence_scope!==undefined&&!companyOnly)throw crmError('CRM_INTELLIGENCE_SCOPE_INVALID','Unsupported intelligence save scope');
  const companyInput=input.company&&typeof input.company==='object'?input.company:input;
  const domain=normalizeDomain(companyInput.domain||companyInput.website);
  const requestedId=clean(companyInput.crmId||(input.company&&typeof input.company==='object'?companyInput.id:''),160);
  const identified=requestedId?await companyRow(db,workspaceId,requestedId):null;
  if(requestedId&&!identified)throw crmError('CRM_COMPANY_NOT_FOUND','CRM company not found',404);
  if(identified&&domain&&normalizeDomain(identified.normalized_domain||identified.website)!==domain)throw crmError('CRM_COMPANY_IDENTITY_CONFLICT','The saved company domain cannot change implicitly',409);
  if(domain&&normalizeDomain(companyInput.website)&&normalizeDomain(companyInput.website)!==domain)throw crmError('CRM_COMPANY_IDENTITY_CONFLICT','The website belongs to a different company domain',409);
  let name=clean(companyInput.company_name||companyInput.company||companyInput.name,180);
  if(!name&&domain)name=domain;
  if(!name)throw crmError('CRM_COMPANY_NAME_REQUIRED','Company name is required');
  const requestedStage=companyInput.pipeline_stage!==undefined||companyInput.pipelineStage!==undefined?normalizePipelineStage(companyInput.pipeline_stage??companyInput.pipelineStage):null;
  const requestedLifecycle=companyInput.lifecycle_status?validateLifecycle(companyInput.lifecycle_status):'prospect';
  const website=(normalizeDomain(companyInput.website)?safeUrl(companyInput.website):null)||(domain?`https://${domain}/`:null);
  const score=Number.isFinite(Number(companyInput.opportunity_score??companyInput.score?.total))?Math.max(0,Math.min(100,Math.round(Number(companyInput.opportunity_score??companyInput.score?.total)))):null;
  const confidence=clean(companyInput.confidence,40)||null;
  const source=clean(companyInput.source,80)||'manual';
  const stamp=now();
  let existing=identified||(domain?await companyByDomain(db,workspaceId,domain):null);
  let created=false;
  let id;

  const updateExisting=async(record)=>{
    const lifecycle=record.lifecycle_status;
    if(requestedStage&&lifecycle==='suppressed')throw crmError('CRM_COMPANY_SUPPRESSED','Suppressed companies must be restored before adding them to pipeline',409);
    if(requestedStage&&lifecycle==='archived')throw crmError('CRM_COMPANY_ARCHIVED','Archived companies must be restored before adding them to pipeline',409);
    const stage=['archived','suppressed'].includes(lifecycle)?null:(requestedStage?nextPipelineStage(record.pipeline_stage,requestedStage):record.pipeline_stage);
    const update=crmWrite(db,`UPDATE crm_companies SET company_name=?,website=?,country=?,industry=?,pipeline_stage=?,opportunity_score=?,confidence=?,source=?,last_seen_at=?,updated_at=? WHERE id=? AND workspace_id=?`).bind(name,website||record.website,clean(companyInput.country,120)||record.country,clean(companyInput.industry,180)||record.industry,stage,score??record.opportunity_score,confidence||record.confidence,source||record.source,stamp,stamp,record.id,workspaceId);
    await writeWithActivity(db,context,{companyId:record.id,type:'company.saved',summary:'Company record updated',metadata:{created:false,source,domain}},[update]);
    return record.id;
  };

  if(existing){
    id=await updateExisting(existing);
  }else{
    if(requestedStage&&requestedLifecycle==='suppressed')throw crmError('CRM_COMPANY_SUPPRESSED','Suppressed companies must be restored before adding them to pipeline',409);
    if(requestedStage&&requestedLifecycle==='archived')throw crmError('CRM_COMPANY_ARCHIVED','Archived companies must be restored before adding them to pipeline',409);
    id=uuid();
    const insert=crmWrite(db,`INSERT OR IGNORE INTO crm_companies(id,workspace_id,normalized_domain,company_name,website,country,industry,lifecycle_status,pipeline_stage,opportunity_score,confidence,source,first_seen_at,last_seen_at,created_at,updated_at,archived_at,suppressed_at,customer_since,deleted_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,NULL,NULL,NULL)`).bind(id,workspaceId,domain||null,name,website||null,clean(companyInput.country,120)||null,clean(companyInput.industry,180)||null,requestedLifecycle,requestedStage,score,confidence,source,stamp,stamp,stamp,stamp);
    const activity=guardedActivityStatement(db,context,{companyId:id,type:'company.saved',summary:'Company saved to CRM',metadata:{created:true,source,domain}},`EXISTS (SELECT 1 FROM crm_companies WHERE id=? AND workspace_id=?)`,[id,workspaceId]);
    await executeCrmWrites(db,context,[insert,activity]);
    const inserted=await db.prepare(`SELECT id FROM crm_companies WHERE id=? AND workspace_id=? AND deleted_at IS NULL`).bind(id,workspaceId).first();
    if(inserted){
      created=true;
    }else{
      existing=domain?await companyByDomain(db,workspaceId,domain):null;
      if(!existing)throw crmError('CRM_COMPANY_SAVE_CONFLICT','Company changed while it was being saved',409);
      id=await updateExisting(existing);
    }
  }

  if(input.intelligence&&typeof input.intelligence==='object')await upsertCrmIntelligence(db,context,id,input.intelligence,{companyOnly});
  if(!companyOnly&&Array.isArray(input.contacts)&&input.contacts.length)await upsertCrmContacts(db,context,id,input.contacts);
  return {created,company:(await getCrmCompany(db,context,id)).company};
}

async function transition(db,context,companyId,{lifecycle,pipelineStage,archivedAt,suppressedAt,customerSince,type,summary}){const workspaceId=clean(context?.workspaceId,160);const company=await companyRow(db,workspaceId,companyId);if(!company)throw crmError('CRM_COMPANY_NOT_FOUND','CRM company not found',404);if(company.lifecycle_status==='suppressed'&&lifecycle&&lifecycle!=='suppressed'){if(type!=='company.restored')throw crmError('CRM_COMPANY_SUPPRESSED','Restore the suppressed company explicitly before changing its lifecycle',409);if(!canRestoreSuppressed(context?.role))throw crmError('CRM_OWNER_REQUIRED','Only the workspace owner can restore a suppressed company',403);}const stamp=now();const update=db.prepare(`UPDATE crm_companies SET lifecycle_status=?,pipeline_stage=?,archived_at=?,suppressed_at=?,customer_since=?,updated_at=? WHERE id=? AND workspace_id=?`).bind(lifecycle??company.lifecycle_status,pipelineStage===undefined?company.pipeline_stage:pipelineStage,archivedAt===undefined?company.archived_at:archivedAt,suppressedAt===undefined?company.suppressed_at:suppressedAt,customerSince===undefined?company.customer_since:customerSince,stamp,companyId,workspaceId);if(type)await writeWithActivity(db,context,{companyId,type,summary,metadata:{from_lifecycle:company.lifecycle_status,from_pipeline:company.pipeline_stage}},[update]);else await db.batch([update]);return (await getCrmCompany(db,context,companyId)).company;}

export async function setCrmPipelineStage(db,context,companyId,stage){const workspaceId=clean(context?.workspaceId,160);const company=await companyRow(db,workspaceId,companyId);if(!company)throw crmError('CRM_COMPANY_NOT_FOUND','CRM company not found',404);if(company.lifecycle_status==='suppressed')throw crmError('CRM_COMPANY_SUPPRESSED','Suppressed companies must be restored before adding them to pipeline',409);if(company.lifecycle_status==='archived')throw crmError('CRM_COMPANY_ARCHIVED','Archived companies must be restored before adding them to pipeline',409);const normalized=nextPipelineStage(company.pipeline_stage,stage);if(normalized===company.pipeline_stage)return company;return transition(db,context,companyId,{pipelineStage:normalized,type:company.pipeline_stage?'pipeline.stage_changed':'pipeline.added',summary:`Pipeline stage: ${normalized}`});}
export async function removeCrmFromPipeline(db,context,companyId){return transition(db,context,companyId,{pipelineStage:null,type:'pipeline.removed',summary:'Removed from active pipeline; CRM history preserved'});}
export async function archiveCrmCompany(db,context,companyId){return transition(db,context,companyId,{lifecycle:'archived',pipelineStage:null,archivedAt:now(),suppressedAt:null,type:'company.archived',summary:'Company archived'});}
export async function restoreCrmCompany(db,context,companyId){const workspaceId=clean(context?.workspaceId,160);const company=await companyRow(db,workspaceId,companyId);if(!company)throw crmError('CRM_COMPANY_NOT_FOUND','CRM company not found',404);if(company.lifecycle_status==='suppressed'&&!canRestoreSuppressed(context?.role))throw crmError('CRM_OWNER_REQUIRED','Only the workspace owner can restore a suppressed company',403);return transition(db,context,companyId,{lifecycle:'prospect',pipelineStage:null,archivedAt:null,suppressedAt:null,type:'company.restored',summary:'Company restored'});}
export async function suppressCrmCompany(db,context,companyId){return transition(db,context,companyId,{lifecycle:'suppressed',pipelineStage:null,archivedAt:null,suppressedAt:now(),type:'company.suppressed',summary:'Company suppressed from rediscovery and outreach'});}
export async function markCrmCustomer(db,context,companyId){return transition(db,context,companyId,{lifecycle:'customer',customerSince:now(),type:'company.customer_marked',summary:'Company marked as customer'});}
export async function updateCrmCompany(db,context,companyId,patch={}){const workspaceId=clean(context?.workspaceId,160);const existing=await companyRow(db,workspaceId,companyId);if(!existing)throw crmError('CRM_COMPANY_NOT_FOUND','CRM company not found',404);const name=clean(patch.company_name||patch.company||existing.company_name,180)||existing.company_name;const website=patch.website===undefined?existing.website:(safeUrl(patch.website)||null);if(website&&normalizeDomain(existing.normalized_domain||existing.website)&&normalizeDomain(website)!==normalizeDomain(existing.normalized_domain||existing.website))throw crmError('CRM_COMPANY_IDENTITY_CONFLICT','The website belongs to a different company domain',409);const update=db.prepare(`UPDATE crm_companies SET company_name=?,website=?,country=?,industry=?,opportunity_score=?,confidence=?,updated_at=? WHERE id=? AND workspace_id=?`).bind(name,website,patch.country===undefined?existing.country:clean(patch.country,120)||null,patch.industry===undefined?existing.industry:clean(patch.industry,180)||null,patch.opportunity_score===undefined?existing.opportunity_score:Math.max(0,Math.min(100,Math.round(Number(patch.opportunity_score)||0))),patch.confidence===undefined?existing.confidence:clean(patch.confidence,40)||null,now(),companyId,workspaceId);await writeWithActivity(db,context,{companyId,type:'company.updated',summary:'Company details updated'},[update]);return (await getCrmCompany(db,context,companyId)).company;}
export async function patchCrmContact(db,context,contactId,patch={}){const workspaceId=clean(context?.workspaceId,160);const existing=await db.prepare(`SELECT * FROM crm_contacts WHERE id=? AND workspace_id=? AND archived_at IS NULL`).bind(contactId,workspaceId).first();if(!existing)throw crmError('CRM_CONTACT_NOT_FOUND','CRM contact not found',404);const email=patch.work_email===undefined?existing.normalized_email:normalizeEmail(patch.work_email);if(patch.work_email!==undefined&&patch.work_email&&!email)throw crmError('CRM_CONTACT_EMAIL_INVALID','Invalid work email');if(email&&email!==existing.normalized_email){const conflict=await db.prepare(`SELECT id FROM crm_contacts WHERE workspace_id=? AND normalized_email=? AND id<>?`).bind(workspaceId,email,contactId).first();if(conflict)throw crmError('CRM_CONTACT_CONFLICT','This contact email already exists',409);}const emailChanged=(email||null)!==(existing.normalized_email||null);const requestedStatus=clean(patch.email_status,64)||null;const confirmedStatus=['verified','public_confirmed'].includes(String(requestedStatus||'').toLowerCase());const emailStatus=emailChanged?'public_unverified':patch.email_status===undefined||confirmedStatus?existing.email_status:requestedStatus;const update=db.prepare(`UPDATE crm_contacts SET name=?,title=?,work_email=?,normalized_email=?,email_status=?,linkedin_url=?,verification_provider=?,verified_at=?,updated_at=? WHERE id=? AND workspace_id=?`).bind(patch.name===undefined?existing.name:clean(patch.name,180)||null,patch.title===undefined?existing.title:clean(patch.title,180)||null,patch.work_email===undefined?existing.work_email:(email?clean(patch.work_email,320):null),email||null,emailStatus,patch.linkedin_url===undefined?existing.linkedin_url:clean(patch.linkedin_url,1000)||null,emailChanged?null:existing.verification_provider||null,emailChanged?null:existing.verified_at||null,now(),contactId,workspaceId);try{await writeWithActivity(db,context,{companyId:existing.company_id,contactId,type:'contact.updated',summary:'Contact updated'},[update]);}catch(error){if(isContactUniqueConstraint(error))throw crmError('CRM_CONTACT_CONFLICT','This contact email already exists',409);throw error;}return db.prepare(`SELECT * FROM crm_contacts WHERE id=? AND workspace_id=?`).bind(contactId,workspaceId).first();}
export async function archiveCrmContact(db,context,contactId){const workspaceId=clean(context?.workspaceId,160);const existing=await db.prepare(`SELECT * FROM crm_contacts WHERE id=? AND workspace_id=? AND archived_at IS NULL`).bind(contactId,workspaceId).first();if(!existing)throw crmError('CRM_CONTACT_NOT_FOUND','CRM contact not found',404);const stamp=now();const update=db.prepare(`UPDATE crm_contacts SET archived_at=?,updated_at=? WHERE id=? AND workspace_id=?`).bind(stamp,stamp,contactId,workspaceId);await writeWithActivity(db,context,{companyId:existing.company_id,contactId,type:'contact.archived',summary:'Contact archived'},[update]);return {ok:true};}
export async function deleteCrmCompany(db,context,companyId){const workspaceId=clean(context?.workspaceId,160);const company=await companyRow(db,workspaceId,companyId);if(!company)throw crmError('CRM_COMPANY_NOT_FOUND','CRM company not found',404);await db.prepare(`DELETE FROM crm_companies WHERE id=? AND workspace_id=?`).bind(companyId,workspaceId).run();return {ok:true,id:companyId};}
