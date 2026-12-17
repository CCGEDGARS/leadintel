import test from 'node:test';
import assert from 'node:assert/strict';
import {managementShortlist} from '../src/website-management.js';
import {websiteOfficialStaff,officialStaffRoster} from '../src/website-contact-staff.js';
import {readWebsiteContacts,startWebsiteContacts,websiteContactView} from '../src/website-contact-store.js';
import {buyerJobsFixture,workspaceId,foreignWorkspaceId} from './buyer-research-jobs-fixture.mjs';
import {upsertCrmCompany} from '../src/crm.js';
import exaco from '../../customer/test/fixtures/exaco-staff-pages.cjs';

const person=(name,title)=>({name,title,identityOrigin:'official',publicNameUrl:'https://forge.example/team'});

test('explicit former titles and historical directory roles cannot take management seats',()=>{
 const old=['Past President','Previously CEO','Previous Director','Tidligere direktør','Tidigare VD','Ex-CEO','Ex–CEO','F.d. VD','Före detta inköpschef','Pensioneret direktør','Forhenværende direktør','Fhv. direktør','Retired manager'];
 for(const title of old){
  const current=person('Anna Hansen','Project Manager');
  const former=person('Erik Lund',title);
  const conflict={...person('Jane Brown','Managing Director'),directoryTitle:title};
  assert.deepEqual(managementShortlist([former,current,conflict],10,title),[current],title);
 }
 for(const title of ['Export Manager','Acting CEO','Interim director','Transformer Production Manager','Executive Director']){
  assert.equal(managementShortlist([person('Adam Hansen',title)],1).length,1,title);
 }
});

test('multiline priorities are split before normalizing whitespace and diacritics',()=>{
 const rows=[person('Anna Larsen','Production Manager'),person('Jeff Brown','Project Manager'),person('Karl Svensson','Inköpschef')];
 for(const roles of ['Project Manager\nFinance Manager',' Project Manager\r\nFinance Manager','Finance Manager; Project Manager','Finance Manager, Project Manager']){
  assert.equal(managementShortlist(rows,1,roles)[0].name,'Jeff Brown',roles);
 }
 assert.equal(managementShortlist(rows,1,'Finance Manager\nInköpschef')[0].name,'Karl Svensson');
});

test('website staff replay through the stored shortlist and CRM view preserves the original roster',async t=>{
 const f=await buyerJobsFixture(t);
 const context={workspaceId,userId:f.users.owner.id,role:'owner',sessionHash:f.users.owner.sessionTokenHash};
 const detail=await upsertCrmCompany(f.DB,context,{company_name:'Forge Industries',website:'https://forge.example/'});
 const body={action:'shortlist',companyId:detail.company.id,managementLimit:2,buyerRoles:'Project Manager\nSales Manager'};
 const job=await startWebsiteContacts(f.env,context,body);
 const page={url:'https://forge.example/team',sourceRead:true,markdown:'# Team\n## Martin Simonsen\nTidligere direktør\n## Anna Hansen\nCEO\n## Adam Larsen\nPast President\n## Jeff Black\nEx-CEO\n## Amy Green\nProject Manager'};
 const staff=websiteOfficialStaff(page,{company:'Forge Industries',domain:'forge.example'});
 const people=[...new Map(staff.map(p=>[p.name,{...p,identityOrigin:'official'}])).values()];
 assert.equal(people.length,5);
 const saved=JSON.stringify({...JSON.parse(job.state_json),people});
 f.DB.raw.prepare("UPDATE website_contact_jobs SET state_json=?,status='complete' WHERE id=?").run(saved,job.id);
 const reopened=await startWebsiteContacts(f.env,context,body);
 assert.equal(reopened.id,job.id);
 const view=await websiteContactView(f.env,reopened);
 assert.deepEqual(view.people.map(p=>p.name),['Amy Green','Anna Hansen']);
 assert.equal(view.counts.discovered,2);
 assert.ok(view.people.every(p=>p.publicNameUrl===page.url));
 assert.equal((await readWebsiteContacts(f.env,workspaceId,{id:job.id})).state_json,saved);
 assert.equal(await readWebsiteContacts(f.env,foreignWorkspaceId,{id:job.id}),null);
});

test('EXACO keeps all eleven staff and the original published roles',()=>{
 const people=exaco.rows.flatMap(p=>websiteOfficialStaff(p,exaco.candidate));
 const roster=officialStaffRoster(exaco.rows,exaco.candidate,[],people);
 assert.equal(roster.length,11);
 assert.deepEqual(Object.fromEntries(roster.map(p=>[p.name,p.title])),{
  'Scott Richey':'General Manager',Claudia:'Customer Service Manager',Diane:'Customer Service',
  Tyler:'Customer Service',Alan:'IT & Customer Support',Erwin:'Accounting',Michael:'Sales Manager',
  Greg:'Data & Inventory',Jodie:'Marketing','Kim Cook':'Founder','Andrew Cook':'Founder'
 });
});
