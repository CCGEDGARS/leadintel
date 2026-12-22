import {currentMonitoringAuthority} from '../src/monitoring-inbox.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {universalFixture} from './universal-monitoring-fixture.mjs';
import {handleMarketMonitoringRoute,runDueMarketMonitoring} from '../src/market-monitoring.js';
import {runMonitoringDeliveries} from '../src/monitoring-delivery.js';
import Model from '../../customer/monitoring-model.js';

// List-wide trigger rule: one monitor watches several CRM companies' pages and
// sends each finding to that company's confirmed buyer, never to a guess.
const iso=()=>new Date(Date.now()-60000).toISOString();
const siteA='https://factory.example/jobs',siteB='https://steel.example/jobs';
const post=(id,name)=>['# New engineering position','Published: '+iso(),'Employer: '+name,'Job role: Engineer','Job ID: '+id].join('\n');
const config=(mode)=>({name:'CRM hiring',frequency:'daily',researchDepth:'quick',minimumScore:65,customSources:[siteA,siteB],
 workflow:{purpose:'hiring',readMode:'page',messageMode:mode,queryTerms:['engineer'],templateId:'template-1',
 radar:{version:1,audience:'crm',auto:mode==='automatic',maxAgeHours:48,operations:2,intervalHours:1,brief:'Watch engineering roles',intro:'I saw {{buyerCompany}} is recruiting for {{jobRole}}.'}}});
async function fixture(t,{contactB=true}={}){
 const f=await universalFixture(),old=globalThis.fetch;
 const pages=new Map([[siteA,post('A0','Factory Ltd')],[siteB,post('B0','Steel AS')]]);
 globalThis.fetch=async(url,options)=>{
  if(new URL(url).hostname!=='api.firecrawl.dev')throw Error('Unexpected service');
  const {url:page}=JSON.parse(options.body);
  return Response.json({success:true,data:{markdown:pages.get(page)||'',metadata:{title:'Careers'}}});
 };
 t.after(()=>{globalThis.fetch=old;f.DB.raw.close();});
 const db=f.DB.raw;
 db.prepare("INSERT INTO gmail_connections(workspace_id,user_id,google_email,encrypted_refresh_token) VALUES('storage-w1','storage-owner','sender@example.test',?)").run(f.secret);
 db.prepare("INSERT INTO outreach_automation_policies(workspace_id,mode,enabled,timezone,send_window_start,send_window_end,working_days_json,workspace_daily_limit,mailbox_daily_limit,min_delay_minutes,max_delay_minutes) VALUES('storage-w1','automatic',1,'UTC','00:00','23:59','[1,2,3,4,5,6,7]',5,5,1,1)").run();
 const company=(id,domain,name)=>db.prepare("INSERT INTO crm_companies(id,workspace_id,normalized_domain,company_name,website,first_seen_at,last_seen_at,created_at,updated_at) VALUES(?,?,?,?,?,datetime(),datetime(),datetime(),datetime())").run(id,'storage-w1',domain,name,'https://'+domain);
 const contact=(id,company,name,email)=>db.prepare("INSERT INTO crm_contacts(id,workspace_id,company_id,name,work_email,normalized_email,email_status,verification_provider,source,created_at,updated_at) VALUES(?,?,?,?,?,?,'verified','apollo','apollo',datetime(),datetime())").run(id,'storage-w1',company,name,email,email);
 company('C1','factory.example','Factory Ltd');company('C2','steel.example','Steel AS');
 contact('P1','C1','Anna Berg','anna.berg@factory.example');
 // An address off the company's own domain never qualifies.
 contact('P0','C2','Lars Holm','lars@gmail.com');
 if(contactB)contact('P2','C2','Lars Holm Jensen','lars.jensen@steel.example');
 const call=async(path,method='GET',body,expected=200)=>{
  const response=await handleMarketMonitoringRoute(f.request(path,method,body),f.env);
  const out=await response.json();assert.equal(response.status,expected,JSON.stringify(out).slice(0,480));return out;
 };
 const schedule=async()=>{
  db.prepare("UPDATE monitoring_monitors SET next_run_at='2001-01-01T00:00:00Z' WHERE enabled=1").run();
  return runDueMarketMonitoring(f.env);
 };
 return {...f,db,pages,call,schedule};
}
async function start(f,cfg,expected=200){
 const {monitor}=await f.call('/monitors','POST',cfg);
 const {preview}=await f.call('/previews','POST',{config:monitor,url:siteA});
 const template=f.main.messageStudio.myTemplates['template-1'];
 return f.call('/monitors/'+monitor.id,'PUT',{...monitor,enabled:true,previewId:preview.id,...(cfg.workflow.radar.auto?{confirmRule:true,reviewSubject:template.subject,reviewBody:template.body}:{})},expected);
}

test('audience is normalized and a CRM rule carries no fixed mailbox',()=>{
 const w=Model.normalizeWorkflow({purpose:'hiring',radar:{version:1,audience:'crm',recipient:'x@y.example',organization:'Y'}});
 assert.equal(w.radar.audience,'crm');assert.equal(w.radar.recipient,'');
 assert.equal(Model.normalizeWorkflow({purpose:'hiring',radar:{version:1}}).radar.audience,'single');
});

test('automatic CRM rule sends each company finding to its own confirmed buyer',async t=>{
 const f=await fixture(t);
 await start(f,config('automatic'));
 await f.schedule();await f.schedule();
 f.pages.set(siteA,post('A1','Factory Ltd'));f.pages.set(siteB,post('B1','Steel AS'));
 await f.schedule();await f.schedule();await f.schedule();
 const queued=f.db.prepare('SELECT * FROM monitoring_messages ORDER BY recipient').all();
 assert.deepEqual(queued.map(m=>[m.recipient,m.status]),[['anna.berg@factory.example','approved'],['lars.jensen@steel.example','approved']]);
 for(const m of queued)await currentMonitoringAuthority(f.env,m);
 // The buyer's address changes: the queued message is no longer authorized.
 f.db.prepare("UPDATE crm_contacts SET archived_at=CURRENT_TIMESTAMP WHERE id='P2'").run();
 await assert.rejects(currentMonitoringAuthority(f.env,queued[1]),/CRM buyer|rule changed/);
 const sent=[];
 await runMonitoringDeliveries(f.env,{sendMessage:async({message,dispatchGuard})=>{await dispatchGuard();sent.push(message.recipient);return {id:'sim',threadId:'t'};}});
 assert.deepEqual(sent,['anna.berg@factory.example']);
});

test('a company without a confirmed buyer blocks enabling the automatic rule',async t=>{
 const f=await fixture(t,{contactB:false});
 const out=await start(f,config('automatic'),409);
 assert.match(out.error||JSON.stringify(out),/No confirmed work email for Steel AS/);
});

test('review mode prepares drafts with the CRM buyer suggested and queues nothing',async t=>{
 const f=await fixture(t,{contactB:false});
 await start(f,config('draft'));
 await f.schedule();await f.schedule();
 f.pages.set(siteA,post('A1','Factory Ltd'));f.pages.set(siteB,post('B1','Steel AS'));
 await f.schedule();await f.schedule();await f.schedule();
 assert.equal(f.db.prepare('SELECT count(*) n FROM monitoring_messages').get().n,0);
 const {findings}=await f.call('/inbox?status=opportunities');
 const by=Object.fromEntries(findings.map(x=>[new URL(x.sourceUrl||x.source_url).hostname,x.assessment]));
 assert.equal(by['factory.example'].suggestedRecipient.email,'anna.berg@factory.example');
 assert.ok(by['steel.example'].gaps.some(g=>/No confirmed work email for Steel AS/.test(g)));
});
