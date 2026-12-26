import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {upsertCrmCompany} from '../src/crm.js';
import {startWebsiteContacts,readWebsiteContacts,commandWebsiteContacts} from '../src/website-contact-store.js';
import {runWebsiteContactJobs} from '../src/website-contact-runner.js';
import {importAesKey,encryptSecret} from '../src/oauth.js';

// The website scan as it runs once the Firecrawl plan has ended (3 Jan 2027): the owner can ask one scan pass to run
// without Firecrawl, as a buyer search already can (body.withoutFirecrawl). Found 26 Dec 2026: the scan's follow-up
// had no such switch, so its cost and result without Firecrawl could not be proven. The company and people are invented.
const text='# Finance Group\nFinance Group provides financing services to industry.\n### Anna Andersson\nChief Executive Officer\nanna.andersson@finance.example\n### Bo Svensson\nPurchasing Manager\nbo.svensson@finance.example\n';
async function fixture(t){
 const f=await buyerJobsFixture(t),context={workspaceId,userId:f.users.owner.id,role:'owner',sessionHash:f.users.owner.sessionTokenHash};
 f.env.OAUTH_TOKEN_ENCRYPTION_KEY=Buffer.alloc(32,4).toString('base64');
 f.DB.raw.prepare("INSERT INTO workspace_service_integrations(workspace_id,provider,encrypted_api_key,key_hint,metadata_json) VALUES(?,'firecrawl',?,'test','{}')").run(workspaceId,await encryptSecret('controlled-firecrawl-key',await importAesKey(f.env.OAUTH_TOKEN_ENCRYPTION_KEY)));
 const detail=await upsertCrmCompany(f.DB,context,{company_name:'Finance Group',website:'https://finance.example/'});
 return {...f,context,company:detail.company||detail};
}
async function scan(t,body){
 const f=await fixture(t),hosts=[],real=globalThis.fetch;
 globalThis.fetch=async(input,options={})=>{const url=new URL(typeof input==='string'?input:input.url);hosts.push(url.hostname);
  if(url.hostname==='api.firecrawl.dev')return Response.json({success:true,data:{markdown:text,metadata:{sourceURL:'https://finance.example/',statusCode:200,creditsUsed:1},web:[]},creditsUsed:1});
  if(url.hostname.endsWith('finance.example'))return new Response('<html><body><h1>Finance Group</h1><p>Finance Group provides financing services to industry.</p><h3>Anna Andersson</h3><p>Chief Executive Officer</p><p>anna.andersson@finance.example</p></body></html>',{headers:{'content-type':'text/html'}});
  return new Response('',{status:404});};
 t.after(()=>{globalThis.fetch=real;});
 try{
  let row=await startWebsiteContacts(f.env,f.context,{companyId:f.company.id,...body});
  const services={apollo:async()=>({people:[]}),checkPerson:async(candidate,person)=>{person.contactResearch={checks:{}};return {complete:true};},independent:async()=>({status:'not_configured'})};
  for(let i=0;i<12;i++){row=await readWebsiteContacts(f.env,workspaceId,{id:row.id});if(!['queued','running'].includes(row.status))break;await runWebsiteContactJobs(f.env,{jobId:row.id,windowMs:3000,services});}
  return {f,row:await readWebsiteContacts(f.env,workspaceId,{id:row.id}),hosts};
 }finally{globalThis.fetch=real;}
}

test('a website scan asked to run without Firecrawl sends it nothing; the same scan without the switch does',async t=>{
 const off=await scan(t,{withoutFirecrawl:true}),on=await scan(t,{});
 assert.equal(JSON.parse(off.row.state_json).withoutFirecrawl,true);
 assert.equal(off.hosts.filter(host=>host==='api.firecrawl.dev').length,0,JSON.stringify(off.hosts));
 assert.ok(on.hosts.includes('api.firecrawl.dev'),'the fixture is able to reach Firecrawl: '+JSON.stringify(on.hosts));
 assert.equal('withoutFirecrawl' in JSON.parse(on.row.state_json),false);
});

test('the switch is asked for per pass: Continue keeps it only when asked again',async t=>{
 const {f,row}=await scan(t,{withoutFirecrawl:true});
 f.DB.raw.prepare("UPDATE website_contact_jobs SET status='incomplete' WHERE id=?").run(row.id);
 let next=await commandWebsiteContacts(f.env,f.context,{jobId:row.id,revision:row.revision,action:'resume',withoutFirecrawl:true});
 assert.equal(JSON.parse(next.state_json).withoutFirecrawl,true);
 f.DB.raw.prepare("UPDATE website_contact_jobs SET status='incomplete' WHERE id=?").run(row.id);next=await readWebsiteContacts(f.env,workspaceId,{id:row.id});
 next=await commandWebsiteContacts(f.env,f.context,{jobId:row.id,revision:next.revision,action:'resume'});
 assert.equal('withoutFirecrawl' in JSON.parse(next.state_json),false);
});
