import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {recordMarketMap} from '../src/company-market-map.js';
import {runStaffPages} from '../src/company-staff-pages.js';
import {upsertCrmCompany,upsertCrmContacts} from '../src/crm.js';
import {listedAddressProof} from '../src/listed-address-proof.js';
import ContactPolicy from '../../customer/contact-confirmation-policy.js';

// Outside review of 26 Dec 2026, finding 2: a listed address on the website domain was accepted on the browser's
// word (a two-word name, the company's domain, any https page). The server now proves it on its own copy of the
// named company page. The companies, people, addresses and numbers are invented.
const DAY=864e5,filler='Vi bygger haller i hele landet og har egne montører og smede. ',none=async()=>'';
const card=(name,title,address)=>`### ${name}\n\n${title}\n\nTlf: [+45 11 22 33 44](tel:+4511223344)\n\nMail: [${address}](mailto:${address})`;
const sites={'egen.example':[card('Carl Holmegaard','Salgschef','caho@egen.example'),card('Dorte Sandholt','Indkøbschef','dosa@egen.example')],'laest.example':[]};
const reader=async url=>{const u=new URL(url),cards=sites[u.hostname],path=u.pathname.replace(/\/$/,'');if(!cards?.length||!['','/medarbejdere'].includes(path))throw Object.assign(new Error('HTTP 404'),{status:404});
 const actual='https://'+u.hostname+(path||'/'),markdown=path?`# Medarbejdere\n\n${cards.join('\n\n')}\n\n${filler}`:`# Firma\n${filler}\n[Medarbejdere](https://${u.hostname}/medarbejdere)`;
 return {data:{url:actual,markdown,links:path?[]:['https://'+u.hostname+'/medarbejdere'],metadata:{sourceURL:actual,source:'direct-fallback'}}};};
const ctx={workspaceId,userId:'u1',role:'owner'};
const listed=(name,address,url)=>({external_person_id:'p-'+address,name,work_email:address,email_status:'public_listed',source:'public_listing',public_email_url:url});

test('a listed website-domain address is saved only when the server\'s own copy of the company page prints it for that person',async t=>{
 const f=await buyerJobsFixture(t),now=Date.now(),page='https://egen.example/medarbejdere';
 await recordMarketMap(f.env,workspaceId,'l1',{name:'L',markets:['Denmark'],profiles:[{id:'icp-core'}]},{seen:[],reviews:[],results:Object.keys(sites).map(domain=>({domain,company:domain,score:85,checkedAt:new Date(now-DAY).toISOString()}))});
 f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json,updated_at) VALUES('l1',?,?,'x','complete','{}','{}',datetime('now'))").run(workspaceId,f.users.owner.id);
 const company=async domain=>(await upsertCrmCompany(f.env.DB,ctx,{company:{company_name:domain,domain}})).company;
 const egen=await company('egen.example'),laest=await company('laest.example');
 // The form is right (name, company domain, https page of the company), but the server holds no copy of the page.
 await assert.rejects(upsertCrmContacts(f.env.DB,ctx,egen.id,[listed('Carl Holmegaard','caho@egen.example',page)]),{code:'CRM_LISTED_EMAIL_UNPROVEN'});
 await runStaffPages(f.env,{now,robots:none,readFree:reader});
 const [carl]=await upsertCrmContacts(f.env.DB,ctx,egen.id,[listed('Carl Holmegaard','caho@egen.example',page)]);
 assert.equal(carl.email_status,'public_listed');assert.equal(ContactPolicy.accepted(carl,egen.normalized_domain),true);
 // An address in the company's usual form that the page does not print, another person's address, and a company
 // page the server never read: each passed the form rule before.
 await assert.rejects(upsertCrmContacts(f.env.DB,ctx,egen.id,[listed('Carl Holmegaard','carl.holmegaard@egen.example',page)]),{code:'CRM_LISTED_EMAIL_UNPROVEN'});
 await assert.rejects(upsertCrmContacts(f.env.DB,ctx,egen.id,[listed('Dorte Sandholt','caho@egen.example',page)]),{code:'CRM_LISTED_EMAIL_UNPROVEN'});
 await assert.rejects(upsertCrmContacts(f.env.DB,ctx,egen.id,[listed('Dorte Sandholt','dosa@egen.example','https://egen.example/kontakt')]),{code:'CRM_LISTED_EMAIL_UNPROVEN'});
 assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM crm_contacts WHERE company_id=?").get(egen.id).n,1);
 // A page this workspace's buyer search read for the company is a copy too.
 const read='https://laest.example/om-os',body=`# Om os\n\n${filler}\n\nIndkøb: Lone Vestergaard, lone.vestergaard@laest.example`;
 await assert.rejects(upsertCrmContacts(f.env.DB,ctx,laest.id,[listed('Lone Vestergaard','lone.vestergaard@laest.example',read)]),{code:'CRM_LISTED_EMAIL_UNPROVEN'});
 f.DB.raw.prepare("INSERT INTO buyer_research_jobs(id,workspace_id,requested_by,session_hash,domain,context_key,input_json,result_json,status) VALUES('j1',?,?,'x','laest.example','k','{}','{}','complete')").run(workspaceId,f.users.owner.id);
 f.DB.raw.prepare("INSERT INTO buyer_research_tasks(job_id,task_key,kind,phase,request_value,status,attempts,result_json) VALUES('j1','om','read','official',?,'complete',1,?)").run(read,JSON.stringify({url:read,markdown:body,sourceRead:true,extractedAt:new Date(now).toISOString()}));
 // Hundreds of newer reads of other pages of the company do not hide the page that holds the proof.
 const other=f.DB.raw.prepare("INSERT INTO buyer_research_tasks(job_id,task_key,kind,phase,request_value,status,attempts,result_json,updated_at) VALUES('j1',?,'read','official',?,'complete',1,?,datetime('now','+1 minute'))");
 for(let n=0;n<230;n++){const u='https://laest.example/projekt-'+n;other.run('p'+n,u,JSON.stringify({url:u,markdown:'# Projekt\n\n'+filler,sourceRead:true,extractedAt:new Date(now).toISOString()}));}
 const [lone]=await upsertCrmContacts(f.env.DB,ctx,laest.id,[listed('Lone Vestergaard','lone.vestergaard@laest.example',read)]);
 assert.equal(ContactPolicy.accepted(lone,laest.normalized_domain),true);
 await assert.rejects(upsertCrmContacts(f.env.DB,ctx,laest.id,[listed('Lone Vestergaard','lv@laest.example',read)]),{code:'CRM_LISTED_EMAIL_UNPROVEN'});
 // A page on another website cannot be checked here: the form rule stands for it, as before.
 assert.equal(await listedAddressProof(f.env.DB,workspaceId,egen,{email:'dosa@egen.example',name:'Dorte Sandholt',url:'https://register.example/egen'}),null);
});
