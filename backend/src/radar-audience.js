import ContactPolicy from '../../customer/contact-confirmation-policy.js';
import {findCrmCompanyByDomain,normalizeDomain} from './crm.js';

// List-wide trigger rule (Radar audience 'crm'). A finding on a watched page
// goes to the confirmed buyer of the CRM company that owns that page's domain.
// Nothing is guessed: no CRM company, no confirmed work email on the company's
// own domain, a suppressed company or a suppressed address all mean no recipient.
export async function crmRecipient(env,workspaceId,sourceUrl){
 const domain=normalizeDomain(sourceUrl);
 if(!domain)return {gap:'The page has no company domain.'};
 const company=await findCrmCompanyByDomain(env.DB,workspaceId,domain);
 if(!company||normalizeDomain(company.normalized_domain||company.website)!==domain)return {gap:'No CRM company owns '+domain+'. Save the company first.'};
 if(['suppressed','archived'].includes(company.lifecycle_status))return {gap:company.company_name+' is '+company.lifecycle_status+' in CRM.'};
 const [{results:contacts=[]},policy]=await Promise.all([
  env.DB.prepare('SELECT * FROM crm_contacts WHERE workspace_id=? AND company_id=? AND archived_at IS NULL ORDER BY id').bind(workspaceId,company.id).all(),
  env.DB.prepare('SELECT config_json FROM approved_workflows WHERE workspace_id=?').bind(workspaceId).first()
 ]);
 let level='provider_verified';try{level=ContactPolicy.level(JSON.parse(policy?.config_json||'{}').buyers?.confirmationLevel);}catch{}
 for(const contact of contacts){
  const email=String(contact.normalized_email||'').toLowerCase();
  if(!email.endsWith('@'+domain)||!ContactPolicy.accepted(contact,domain,level))continue;
  const blocked=await env.DB.prepare('SELECT 1 FROM outreach_contact_suppression WHERE workspace_id=? AND email=?').bind(workspaceId,email).first();
  if(blocked)continue;
  return {domain,company,contact,recipient:email};
 }
 return {gap:'No confirmed work email for '+company.company_name+' in CRM. Confirm a buyer in Buyers first.'};
}
