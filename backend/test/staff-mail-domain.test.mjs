import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {recordMarketMap} from '../src/company-market-map.js';
import {runStaffPages} from '../src/company-staff-pages.js';
import {upsertCrmCompany,upsertCrmContacts} from '../src/crm.js';
import {staffDomainProof} from '../src/staff-mail-domain.js';
import ContactPolicy from '../../customer/contact-confirmation-policy.js';

// Edgars, 26 Dec 2026: a staff address on the company's second mail domain may be written to "when two cards prove
// it". The server proves it on its own saved copy of the staff page; the browser's word is not enough.
// The companies, people, addresses and numbers are invented.
const DAY=864e5,filler='Vi bygger haller i hele landet og har egne montører og smede. ',none=async()=>'';
const card=(name,title,address)=>`### ${name}\n\n${title}\n\nTlf: [+45 11 22 33 44](tel:+4511223344)\n\nMail: [${address}](mailto:${address})`;
const sites={
 'hal.example':[card('Mette Hallager','Indkøbschef','meha@hal-post.example'),card('Jens Hallager','Direktør','jeha@hal-post.example'),card('Rikke Lindeskov','Projektleder','rili@hal-post.example')],
 // One office mailbox printed on two people's cards (review of 26 Dec 2026): it proves no domain and is nobody's own.
 'kontor.example':[card('Hanne Vestermark','Indkøbschef','kontoret@kontor-post.example'),card('Poul Vestermark','Direktør','kontoret@kontor-post.example')],
 'delt.example':[card('Lone Brandholm','Indkøbschef','vaerksted@delt-post.example'),card('Niels Brandholm','Projektleder','vaerksted@delt-post.example'),card('Aksel Tofthave','Direktør','akto@delt-post.example'),card('Birgit Tofthave','Salgschef','bito@delt-post.example')],
 'ene.example':[card('Bent Overballe','Direktør','beov@ene-post.example')],
 'soster.example':[card('Dorte Sandholt','Indkøbschef','dosa@anden-post.example'),card('Erik Ravnskov','Direktør','erra@anden-post.example'),card('Carl Holmegaard','Salgschef','caho@soster.example')]
};
const reader=async url=>{const u=new URL(url),cards=sites[u.hostname],path=u.pathname.replace(/\/$/,'');if(!cards||!['','/medarbejdere'].includes(path))throw Object.assign(new Error('HTTP 404'),{status:404});
 const actual='https://'+u.hostname+(path||'/'),markdown=path?`# Medarbejdere\n\n${cards.join('\n\n')}\n\n${filler}`:`# Firma\n${filler}\n[Medarbejdere](https://${u.hostname}/medarbejdere)`;
 return {data:{url:actual,markdown,links:path?[]:['https://'+u.hostname+'/medarbejdere'],metadata:{sourceURL:actual,source:'direct-fallback'}}};};
const ctx={workspaceId,userId:'u1',role:'owner'};
const listed=(name,address,host,extra={})=>({external_person_id:'p-'+address,name,work_email:address,email_status:'public_listed',source:'public_listing',public_email_url:`https://${host}/medarbejdere`,...extra});

test('a second-domain staff address is accepted only when the saved staff page proves it',async t=>{
 const f=await buyerJobsFixture(t),now=Date.now();
 await recordMarketMap(f.env,workspaceId,'l1',{name:'L',markets:['Denmark'],profiles:[{id:'icp-core'}]},{seen:[],reviews:[],results:Object.keys(sites).map(domain=>({domain,company:domain,score:85,checkedAt:new Date(now-DAY).toISOString()}))});
 f.DB.raw.prepare("INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,status,input_json,state_json,updated_at) VALUES('l1',?,?,'x','complete','{}','{}',datetime('now'))").run(workspaceId,f.users.owner.id);
 const company=async domain=>(await upsertCrmCompany(f.env.DB,ctx,{company:{company_name:domain,domain}})).company;
 const hal=await company('hal.example'),ene=await company('ene.example'),soster=await company('soster.example');
 // Before the server has a saved page, nothing proves the domain.
 await assert.rejects(upsertCrmContacts(f.env.DB,ctx,hal.id,[listed('Mette Hallager','meha@hal-post.example','hal.example')]),{code:'CRM_LISTED_EMAIL_INVALID'});
 const run=await runStaffPages(f.env,{now,robots:none,readFree:reader});assert.equal(run.read,5);
 const kontor=await company('kontor.example'),delt=await company('delt.example');
 for(const name of ['Hanne Vestermark','Poul Vestermark'])await assert.rejects(upsertCrmContacts(f.env.DB,ctx,kontor.id,[listed(name,'kontoret@kontor-post.example','kontor.example',{external_person_id:'p-'+name})]),{code:'CRM_LISTED_EMAIL_INVALID'});
 // Two people with their own addresses prove the domain; the mailbox two others share stays refused for both.
 for(const name of ['Lone Brandholm','Niels Brandholm'])await assert.rejects(upsertCrmContacts(f.env.DB,ctx,delt.id,[listed(name,'vaerksted@delt-post.example','delt.example',{external_person_id:'p-'+name})]),{code:'CRM_LISTED_EMAIL_INVALID'});
 assert.equal((await upsertCrmContacts(f.env.DB,ctx,delt.id,[listed('Aksel Tofthave','akto@delt-post.example','delt.example')]))[0].verification_provider,'staff-page:akto@delt-post.example');
 const [mette]=await upsertCrmContacts(f.env.DB,ctx,hal.id,[listed('Mette Hallager','meha@hal-post.example','hal.example')]);
 assert.equal(mette.email_status,'public_listed');assert.equal(mette.verification_provider,'staff-page:meha@hal-post.example');assert.ok(mette.verified_at);
 assert.equal(ContactPolicy.accepted(mette,hal.normalized_domain),true);
 // Saving the same listing again keeps it; no second row, the mark stands.
 const [again]=await upsertCrmContacts(f.env.DB,ctx,hal.id,[listed('Mette Hallager','meha@hal-post.example','hal.example')]);
 assert.equal(again.id,mette.id);assert.equal(ContactPolicy.accepted(again,hal.normalized_domain),true);
 // A buyer already saved without an address is completed by the proven address: one row, not two.
 const [bare]=await upsertCrmContacts(f.env.DB,ctx,hal.id,[{external_person_id:'p-rikke',name:'Rikke Lindeskov',source:'public_research',email_status:'public_unverified'}]);
 assert.equal(bare.work_email,null);
 const [rikke]=await upsertCrmContacts(f.env.DB,ctx,hal.id,[listed('Rikke Lindeskov','rili@hal-post.example','hal.example',{external_person_id:'p-rikke'})]);
 assert.equal(rikke.id,bare.id);assert.equal(rikke.work_email,'rili@hal-post.example');assert.equal(ContactPolicy.accepted(rikke,hal.normalized_domain),true);
 assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM crm_contacts WHERE external_person_id='p-rikke'").get().n,1);
 // Another person's address, an address the page does not print, and a page that is not the one printing it.
 await assert.rejects(upsertCrmContacts(f.env.DB,ctx,hal.id,[listed('Jens Hallager','meha@hal-post.example','hal.example')]),{code:'CRM_LISTED_EMAIL_INVALID'});
 await assert.rejects(upsertCrmContacts(f.env.DB,ctx,hal.id,[listed('Jens Hallager','jens@hal-post.example','hal.example')]),{code:'CRM_LISTED_EMAIL_INVALID'});
 await assert.rejects(upsertCrmContacts(f.env.DB,ctx,hal.id,[listed('Jens Hallager','jeha@hal-post.example','hal.example',{public_email_url:'https://hal.example/kontakt'})]),{code:'CRM_LISTED_EMAIL_INVALID'});
 await assert.rejects(upsertCrmContacts(f.env.DB,ctx,hal.id,[listed('Nogen Anden','nogen@andet-firma.example','hal.example')]),{code:'CRM_LISTED_EMAIL_INVALID'});
 // One card alone, and a second domain beside website addresses, prove nothing.
 await assert.rejects(upsertCrmContacts(f.env.DB,ctx,ene.id,[listed('Bent Overballe','beov@ene-post.example','ene.example')]),{code:'CRM_LISTED_EMAIL_INVALID'});
 await assert.rejects(upsertCrmContacts(f.env.DB,ctx,soster.id,[listed('Dorte Sandholt','dosa@anden-post.example','soster.example')]),{code:'CRM_LISTED_EMAIL_INVALID'});
 // A website-domain listing is saved as before, without the mark.
 const [carl]=await upsertCrmContacts(f.env.DB,ctx,soster.id,[listed('Carl Holmegaard','caho@soster.example','soster.example')]);
 assert.equal(carl.verification_provider,null);assert.equal(ContactPolicy.accepted(carl,soster.normalized_domain),true);
 // A row whose address is changed behind the mark is no longer accepted.
 f.DB.raw.prepare("UPDATE crm_contacts SET work_email='x@andet-firma.example',normalized_email='x@andet-firma.example' WHERE id=?").run(mette.id);
 assert.equal(ContactPolicy.accepted(f.DB.raw.prepare('SELECT * FROM crm_contacts WHERE id=?').get(mette.id),hal.normalized_domain),false);
 // The saved page is used for 30 days, and never another workspace's copy.
 const proof={email:'jeha@hal-post.example',name:'Jens Hallager',url:'https://hal.example/medarbejdere'};
 assert.equal(await staffDomainProof(f.env.DB,workspaceId,hal,proof,now+29*DAY),true);
 assert.equal(await staffDomainProof(f.env.DB,workspaceId,hal,proof,now+31*DAY),false);
 assert.equal(await staffDomainProof(f.env.DB,'another-workspace',hal,proof,now),false);
});

