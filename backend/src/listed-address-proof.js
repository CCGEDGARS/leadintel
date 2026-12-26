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

async function readCopies(db,workspaceId,domain,url){
 const {results}=await db.prepare(`SELECT r.result_json FROM (SELECT t.updated_at,${TASK_BODY_SQL} result_json FROM buyer_research_jobs j JOIN buyer_research_tasks t ON t.job_id=j.id
  WHERE j.workspace_id=? AND j.domain=? AND t.kind='read' AND t.status='complete' AND t.updated_at>=datetime('now','-60 days')) r
  WHERE r.result_json IS NOT NULL ORDER BY r.updated_at DESC LIMIT 200`).bind(workspaceId,domain).all();
 return (results||[]).map(row=>parse(row.result_json)).filter(page=>page&&page.sourceRead===true&&typeof page.markdown==='string'&&D.normalizeUrl(page.url)===url);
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
