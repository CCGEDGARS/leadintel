// A listed work address on the company's website domain (outside review of 26 Dec 2026, finding 2).
//
// Until now the server accepted such an address on its form alone: a two-word name, an address on the company's
// domain and any https page. Whether that page prints the address beside that person was the browser's word. The
// second mail domain already has a server proof (staff-mail-domain.js); this is the same idea for the first one.
//
// When the named page is on the company's own website the server reads its OWN copy of that page: the saved staff
// pages (company-staff-pages.js) and the pages this workspace's buyer searches read for the company in the last 60
// days. The address is accepted only when one of those copies prints it for this person, judged by the reader's own
// rules. With no copy of the page the address is refused and the buyer search is run again.
// A page on another website cannot be checked here: for it the form rule stands as before.
import '../../customer/discovery-engine.js';
import {savedStaffPages} from './company-staff-pages.js';
import {TASK_BODY_SQL} from './buyer-task-retention.js';

const D=globalThis.LeadIntelDiscovery;
const parse=value=>{try{return JSON.parse(value);}catch{return null;}};

// The page asked for is picked by its address BEFORE any limit: a company with hundreds of newer reads must not push
// the page that holds the proof out of sight. Only the bodies of that page are then loaded (the three newest).
async function readCopies(db,workspaceId,domain,url){
 const from=`FROM buyer_research_jobs j JOIN buyer_research_tasks t ON t.job_id=j.id WHERE j.workspace_id=? AND j.domain=? AND t.kind='read' AND t.status='complete' AND t.updated_at>=datetime('now','-60 days')`;
 const {results}=await db.prepare(`SELECT r.job_id,r.task_key,json_extract(r.result_json,'$.url') url FROM (SELECT t.job_id,t.task_key,t.updated_at,${TASK_BODY_SQL} result_json ${from}) r
  WHERE r.result_json IS NOT NULL AND json_valid(r.result_json) ORDER BY r.updated_at DESC`).bind(workspaceId,domain).all();
 const copies=[];
 for(const task of (results||[]).filter(row=>D.normalizeUrl(row.url)===url).slice(0,3)){
  const row=await db.prepare(`SELECT ${TASK_BODY_SQL} result_json ${from} AND t.job_id=? AND t.task_key=?`).bind(workspaceId,domain,task.job_id,task.task_key).first();
  const page=parse(row?.result_json);if(page&&page.sourceRead===true&&typeof page.markdown==='string')copies.push(page);
 }
 return copies;
}

// true: proven on the server's copy. false: the server holds no copy that prints it. null: not a page of the company.
export async function listedAddressProof(db,workspaceId,company,{email,name,url}={},now=Date.now()){
 const domain=company?.normalized_domain,page=D.normalizeUrl(url);
 if(!domain||!page||D.canonicalDomain(page)!==D.canonicalDomain(domain))return null;
 const saved=[...new Set((await savedStaffPages({DB:db},workspaceId,domain,now)).values())].filter(row=>D.normalizeUrl(row.url)===page);
 const copies=[...saved,...await readCopies(db,workspaceId,domain,page)];
 const address=String(email||'').trim().toLowerCase();
 const text=value=>String(value??'').replace(/\s+/g,' ').trim().toLowerCase();
 const candidate={company:company.company_name||domain,domain,website:'https://'+domain+'/',market:'',people:[],buyerDiscovery:{}};
 return copies.some(copy=>{
  const row={url:page,markdown:copy.markdown,sourceRead:true};
  // Named in the text beside the address, or the address on the person's own staff card (the card needs its title,
  // which only the reader knows, so the page is read again here).
  return D.sourcedBuyerEmails({name,publicName:name},domain,[row],candidate.company).some(found=>found.email===address)
   ||D.discoverCompanyContacts([row],candidate,[]).some(person=>text(person.publicName||person.name)===text(name)&&text(person.publicEmail)===address);
 });
}
