import {PAGE_READER_VERSION} from './service-integrations.js';
import {TASK_BODY_SQL} from './buyer-task-retention.js';
import {scoutPublicCapture} from './scout-primary.js';
import {scoutScope} from './scout-discovery.js';
import {websiteIdentitySupport,websiteNameKey} from './website-contact-evidence.js';
import {websiteStaffCards,officialStaffRoster,restoreDirectHeadings} from './website-contact-staff.js';
// Step 2 owns these receipts. Step 4 reads them in place, without copying page
// bodies into a second storage allowance or counting them as new provider calls.
export async function savedFastResearch(env,workspaceId,candidate,now=Date.now()){
 const row=await env.DB.prepare(`SELECT j.id,j.status,j.deadline_at,j.state_json FROM website_contact_jobs j
 JOIN crm_companies c ON c.workspace_id=j.workspace_id AND c.id=j.company_id
 WHERE j.workspace_id=? AND c.normalized_domain=? AND c.deleted_at IS NULL AND c.lifecycle_status NOT IN ('suppressed','archived')
 AND json_extract(j.input_json,'$.domain')=c.normalized_domain AND json_extract(j.input_json,'$.company')=c.company_name
 AND c.company_name=? AND (?='' OR c.id=?) AND json_extract(j.input_json,'$.managementLimit')>0
 AND j.updated_at>=datetime('now','-30 days') ORDER BY j.rowid DESC LIMIT 1`).bind(workspaceId,candidate.domain,candidate.company,candidate.crmId||'',candidate.crmId||'').first();
 if(!row)return null;
 const state=JSON.parse(row.state_json),pages=new Map(),index=new Map();
 let directory;
 for(const t of state.tasks||[]){
  const age=now-Date.parse(t.checkedAt);
  if(t.archived||t.status!=='complete'||!(age>=0&&age<=30*86400000))continue;
  const value=t.result;
  if(t.kind==='read'&&value?.sourceRead&&value.markdown&&!value.archived&&globalThis.LeadIntelDiscovery.buyerSourceReadLocation(candidate,t.value,value)){
   const key=globalThis.LeadIntelCompanyDossier.url(t.value);
   if(key&&now-Date.parse(value.extractedAt)>=0&&now-Date.parse(value.extractedAt)<=30*86400000)pages.set(key,value);
  }else if(t.kind==='public_index'&&Array.isArray(value))index.set('Free public index | '+t.value,{hits:value});
  else if(t.kind==='apollo'&&t.value==='management-company-identities'&&Array.isArray(value?.people))directory=value;
 }
 // Only carry a saved name and current role. Channel values and mailbox status
 // use their own source checks in the buyer job.
 const staff=(state.people||[]).flatMap(person=>{
  if(websiteIdentitySupport(candidate,person).kind!=='official')return [];
  const page=pages.get(globalThis.LeadIntelCompanyDossier.url(person.publicNameUrl)),name=person.publicName||person.name;
  if(!page||!websiteNameKey(page.markdown).includes(websiteNameKey(name)))return [];
  return [{id:person.id,name,publicName:name,title:person.title,organization:candidate.company,publicNameUrl:person.publicNameUrl,identitySource:'public',identityStatus:'confirmed',companyContactSource:'official_staff'}];
 });
 return {jobId:row.id,pages,index,directory,staff,active:['queued','running'].includes(row.status)&&row.deadline_at>now};
}

// Company discovery may only know the domain yet. Reuse an exact official
// page from a still-current CRM company, then apply the list's own fit checks.
// Borrow a completed public buyer read only for an active, unchanged CRM
// identity. Never promote excerpts, redirects, stale pages or archived bodies.
async function previousBuyerPage(env,workspaceId,url,domain){
 const row=await env.DB.prepare(`SELECT ${TASK_BODY_SQL} result_json FROM crm_companies c
  JOIN buyer_research_jobs j ON j.workspace_id=c.workspace_id AND j.domain=c.normalized_domain
  JOIN buyer_research_tasks t ON t.job_id=j.id
  WHERE c.workspace_id=? AND c.normalized_domain=? AND c.deleted_at IS NULL
  AND c.lifecycle_status NOT IN ('suppressed','archived')
  AND j.status IN ('complete','needs_review')
  AND json_extract(j.input_json,'$.candidate.crmId')=c.id
  AND json_extract(j.input_json,'$.candidate.company')=c.company_name
  AND t.kind='read' AND t.request_value=? AND t.status='complete'
  AND t.updated_at>=datetime('now','-30 days')
  ORDER BY t.updated_at DESC LIMIT 1`).bind(workspaceId,domain,url).first();
 if(!row?.result_json)return null;
 let page;try{page=JSON.parse(row.result_json);}catch{return null;}
 const age=Date.now()-Date.parse(page?.extractedAt);
 if(!page?.sourceRead||page.archived||page.scoutHold||page.readerVersion!==PAGE_READER_VERSION||
    !(age>=0&&age<=30*86400000)||page.metadata?.source!=='direct-fallback'||
    page.url!==url||!scoutPublicCapture(page,url,{recovery:true}))return null;
 const {markdown,links,metadata,extractedAt,readerVersion}=page;
 return {data:{url,markdown,links,metadata,extractedAt,readerVersion,sourceRead:true},
  researchTrace:[{provider:'saved',operation:'extract',status:'reused',results:1}]};
}

export async function fastCompanyPage(env,workspaceId,url,domain,crmId='',company=''){
 const receipt=await env.DB.prepare(`SELECT json_extract(t.value,'$.result') AS page
  FROM crm_companies c JOIN website_contact_jobs j ON j.workspace_id=c.workspace_id AND j.company_id=c.id,
  json_each(j.state_json,'$.tasks') t
  WHERE c.workspace_id=? AND c.normalized_domain=? AND c.deleted_at IS NULL AND c.lifecycle_status NOT IN ('suppressed','archived')
  AND json_extract(j.input_json,'$.company')=c.company_name AND json_extract(j.input_json,'$.domain')=c.normalized_domain
  AND json_extract(j.input_json,'$.managementLimit')>0 AND json_extract(t.value,'$.kind')='read'
  AND json_extract(t.value,'$.status')='complete' AND NOT COALESCE(json_extract(t.value,'$.archived'),0)
  AND (?='' OR (c.id=? AND c.company_name=?)) AND json_extract(t.value,'$.value')=? AND datetime(json_extract(t.value,'$.checkedAt')) BETWEEN datetime('now','-30 days') AND datetime('now')
  ORDER BY j.rowid DESC LIMIT 1`).bind(workspaceId,domain,crmId,crmId,company,url).first();
 const scoped=env.SCOUT_DISCOVERY_V2==='on'&&scoutScope(env,workspaceId);
 if(receipt?.page){
  let page;
  try{page=JSON.parse(receipt.page);}catch{page=null;}
  const age=Date.now()-Date.parse(page?.extractedAt);
  if(age>=0&&age<=30*86400000&&page.sourceRead&&page.markdown&&!page.archived&&
     (!scoped||(!page.scoutHold&&(!page.readerVersion||page.readerVersion===PAGE_READER_VERSION)&&scoutPublicCapture(page,url))))
   return {data:page,researchTrace:[{provider:'saved',operation:'extract',status:'reused',results:1}]};
 }
 // An unusable Step 2 receipt must not hide a valid Step 5 read. The buyer
 // runner separately checks its own archive, identity and refresh rules.
 return !crmId&&scoped?previousBuyerPage(env,workspaceId,url,domain):null;
}

// Recover a failed standalone search from its own completed page reads and
// the selected company's recent website research, without dispatching a lookup.
export async function recoverOfficialBuyers(env,row,input,candidate){
 if(input.scope==='selected_buyers'||input.taskId||input.recheck||input.paidResearch||!input.fullResearch)return;
 const websiteRoster=input.decisionMakers&&['complete','needs_review'].includes(row.status)&&!candidate.buyerDiscovery?.officialStaffRoster?.length;
 if(!websiteRoster&&(candidate.people?.length||row.status!=='needs_review'))return;
 const D=globalThis.LeadIntelDiscovery;
 const saved=websiteRoster?null:await savedFastResearch(env,row.workspace_id,candidate);
 const reads=await env.DB.prepare(`SELECT t.request_value,${TASK_BODY_SQL} result_json FROM buyer_research_tasks t
 WHERE t.job_id=? AND t.kind='read' AND t.status='complete' AND (? OR t.updated_at>=datetime('now','-30 days'))
 ORDER BY t.updated_at DESC LIMIT 160`).bind(row.id,websiteRoster?1:0).all();
 const pages=new Map(saved?.pages||[]);
 for(const item of reads.results||[]){
  // A body whose archive copy has expired reads as NULL: nothing to recover from it.
  const page=item.result_json?JSON.parse(item.result_json):null;if(!page)continue;
  const age=Date.now()-Date.parse(page.extractedAt);
  if(page.sourceRead===true&&(websiteRoster||age>=0&&age<=30*86400000)&&D.canonicalDomain(page.url)===candidate.domain&&D.buyerSourceReadLocation(candidate,item.request_value,page)&&typeof page.markdown==='string')pages.set(page.url,restoreDirectHeadings(page));
 }
 if(websiteRoster){
  const roster=officialStaffRoster([...pages.values()],candidate);
  if(roster.length)candidate.buyerDiscovery={...candidate.buyerDiscovery,officialStaffRoster:roster};
  if(candidate.people?.length||row.status==='complete')return;
 }
 const staffPage=page=>/team|staff|people|management|leadership|contact|about|kontakt|ledelse|om-os|medarbejd/i.test(page.url);
 const official=[...pages.values()].filter(p=>D.canonicalDomain(p.url)===candidate.domain).sort((a,b)=>Number(staffPage(b))-Number(staffPage(a))).slice(0,10);
 const people=D.mergeBuyerPool(saved?.staff||[],[...D.discoverCompanyContacts(official,candidate),...official.flatMap(p=>websiteStaffCards(p,candidate))],input.profile);
 if(people.length)candidate.people=D.retainBuyerIdentities(people,input.profile,candidate).slice(0,10);
}
