import {currentMonitoringAuthority} from '../src/monitoring-inbox.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {universalFixture} from './universal-monitoring-fixture.mjs';
import {handleMarketMonitoringRoute,runDueMarketMonitoring} from '../src/market-monitoring.js';
import {runMonitoringDeliveries} from '../src/monitoring-delivery.js';
import {candidatePages,nextRadarRun} from '../src/opportunity-radar.js';
import Model from '../../customer/monitoring-model.js';

const iso=()=>new Date(Date.now()-60000).toISOString();
const site='https://factory.example/jobs';
const post=(id,when=iso(),name='Factory Ltd')=>['# New engineering position','Published: '+when,'Employer: '+name,'Job role: Engineer','Job ID: '+id].join('\n');
const config=()=>({name:'Engineering jobs',frequency:'daily',researchDepth:'quick',minimumScore:65,customSources:[site],
 workflow:{purpose:'hiring',readMode:'page',messageMode:'draft',queryTerms:['engineer'],templateId:'template-1',
 radar:{version:1,maxAgeHours:48,operations:2,intervalHours:1,brief:'Watch engineering roles',intro:'I saw {{buyerCompany}} is recruiting for {{jobRole}}.'}}});
async function fixture(t){
 const f=await universalFixture(),old=globalThis.fetch;
 const pages=new Map([[site,post('BASE')]]),reads=[];
 globalThis.fetch=async(url,options)=>{
  if(new URL(url).hostname!=='api.firecrawl.dev')throw Error('Unexpected service');
  const {url:page}=JSON.parse(options.body);reads.push(page);
  return Response.json({success:true,data:{markdown:pages.get(page)||'',metadata:{title:'Careers'}}});
 };
 t.after(()=>{globalThis.fetch=old;f.DB.raw.close();});
 const call=async(path,method='GET',body,expected=200)=>{
  const response=await handleMarketMonitoringRoute(f.request(path,method,body),f.env);
  const out=await response.json();assert.equal(response.status,expected,JSON.stringify(out).slice(0,480));return out;
 };
 const schedule=async()=>{
  f.DB.raw.prepare("UPDATE monitoring_monitors SET next_run_at='2001-01-01T00:00:00Z' WHERE enabled=1").run();
  const [run]=await runDueMarketMonitoring(f.env);
  assert.ok(['completed','partial'].includes(run?.status),JSON.stringify(run));return run;
 };
 const start=async(input,extra={})=>{
  const {monitor}=await call('/monitors','POST',input);
  const {preview}=await call('/previews','POST',{config:monitor,url:site});
  assert.equal(preview.canActivate,true,JSON.stringify(preview.assessments));
  const body={...monitor,enabled:true,previewId:preview.id};
  if(extra.confirmRule)await call('/monitors/'+monitor.id,'PUT',body,409);
  return (await call('/monitors/'+monitor.id,'PUT',{...body,...extra})).monitor;
 };
 return {...f,pages,reads,call,schedule,start};
}

test('discovery only returns observed public URLs, deduplicates tracking variants and rejects unsupported claims',()=>{
 const proposals=candidatePages({sources:[{url:site},{url:'http://127.0.0.1/'},{url:site+'?utm_source=a'}],
  results:[{url:site,title:'Careers'},{url:'https://invented.example/'}]});
 assert.deepEqual(proposals.map(p=>p.url),[site]);
 assert.equal(nextRadarRun('2026-01-01T11:03:00Z',config()),'2026-01-01T12:00:00.000Z');
});
test('recent event date alone never establishes publication, including multi-item boards',()=>{
 const workflow=config().workflow,now=new Date('2026-12-17T12:00:00Z');
 for(const when of ['2024-12-17','2026-12-18','','2026-12-15T11:59:59Z','2026-12-16T18:00:00']){
  const [event]=Model.extractEvents({url:site,sourceRead:true,text:post('42',when)+'\nEvent date: 2026-12-17'},workflow);
  assert.equal(Model.assessEvent(event,workflow,now).relevant,false,when);
 }
 const entries=Model.extractEvents({url:site,sourceRead:true,publishedDate:iso(),text:post('42','')+'\n'+post('43','')},workflow);
 assert.equal(entries.length,2);assert.ok(entries.every(e=>!e.publishedAt));
});
test('paused save, reload, per-source baseline, new syndicated job, exact preview, expiry, history and isolation',async t=>{
 const f=await fixture(t),cfg=config(),other='https://board.example/vacancies';
 cfg.customSources.push(other);f.pages.set(other,'Access denied');
 const monitor=await f.start(cfg);
 const manager=await f.call('/monitors');
 assert.equal(manager.formats[0].id,'template-1');
 assert.equal(manager.formats[0].body,f.main.messageStudio.myTemplates['template-1'].body);
 const current=manager.monitors.find(m=>m.id===monitor.id);
 assert.equal(current.workflow.radar.brief,cfg.workflow.radar.brief);
 assert.equal((await f.schedule()).status,'partial');
 assert.equal((await f.call('/inbox/summary')).unread,0);
 const fresh=post('123');
 f.pages.set(site,f.pages.get(site)+'\n'+fresh);f.pages.set(other,fresh);
 await f.schedule();await f.schedule();
 const list=await f.call('/inbox?status=opportunities');
 assert.equal(list.unread,1);assert.equal(list.findings.length,1);
 const id=list.findings[0].id,detail=await f.call('/inbox/'+id);
 assert.match(detail.finding.assessment.draftPreview.body,/I saw Factory Ltd is recruiting for Engineer/);
 assert.equal(detail.messages.length,0);
 const history=await f.call('/monitors/'+monitor.id+'/runs');
 assert.equal(history.runs[0].operations,2);
 assert.equal(JSON.parse(history.runs[2].coverage)[1].status,'unread');
 const req=f.request('/inbox/'+id),url=new URL(req.url);url.searchParams.set('workspace_id','storage-w2');
 assert.equal((await handleMarketMonitoringRoute(new Request(url,req),f.env)).status,404);
 f.DB.raw.prepare("UPDATE monitoring_findings SET assessment_json=json_set(assessment_json,'$.freshUntil','2001-01-01') WHERE id=?").run(id);
 assert.equal((await f.call('/inbox/summary')).unread,0);
});
test('new court monitors stay internal, even if a client requests automatic delivery',async t=>{
 const f=await fixture(t),cfg=config();cfg.workflow.purpose='court';cfg.workflow.queryTerms=['hearing'];cfg.workflow.messageMode='automatic';
 const notice=id=>'Case number: '+id+'\nPublished: '+iso()+'\nClaimant (company): Factory Ltd\nStatus: Hearing';
 f.pages.set(site,notice(1));const m=await f.start(cfg);assert.equal(m.workflow.messageMode,'alerts');
 await f.schedule();f.pages.set(site,notice(2));await f.schedule();
 const list=await f.call('/inbox?status=opportunities'),detail=await f.call('/inbox/'+list.findings[0].id);
 assert.equal(detail.internalOnly,true);assert.equal(detail.messages.length,0);
 await f.call('/subjects/'+detail.subjects[0].id,'PATCH',{revision:1,findingRevision:1},409);
});
for(const outcome of ['delivered','suppressed','paused','wrong company','old','template changed'])test('owner rule and scheduled delivery • '+outcome,async t=>{
 const f=await fixture(t),cfg=config();
 f.DB.raw.prepare("INSERT INTO gmail_connections(workspace_id,user_id,google_email,encrypted_refresh_token) VALUES('storage-w1','storage-owner','sender@example.test',?)").run(f.secret);
 f.DB.raw.prepare("INSERT INTO outreach_automation_policies(workspace_id,mode,enabled,timezone,send_window_start,send_window_end,working_days_json,workspace_daily_limit,mailbox_daily_limit,min_delay_minutes,max_delay_minutes) VALUES('storage-w1','automatic',1,'UTC','00:00','23:59','[1,2,3,4,5,6,7]',5,5,1,1)").run();
 cfg.workflow.messageMode='automatic';
 Object.assign(cfg.workflow.radar,{auto:true,organization:'Factory Ltd',recipient:'team@factory.example',permissionUrl:'https://factory.example/team'});
 const template=f.main.messageStudio.myTemplates['template-1'];
 const m=await f.start(cfg,{confirmRule:true,reviewSubject:template.subject,reviewBody:template.body});
 await f.schedule();assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM monitoring_messages').get().n,0);
 if(outcome==='template changed')f.DB.raw.prepare("UPDATE customer_workspace_state SET payload_json=replace(payload_json,'Regarding','Different'),version=version+1").run();
 f.pages.set(site,post('100',outcome==='old'?'2024-01-01':iso(),outcome==='wrong company'?'Other Ltd':'Factory Ltd'));
 await f.schedule();await f.schedule();
 const queued=f.DB.raw.prepare('SELECT * FROM monitoring_messages').all();
 if(['old','wrong company','template changed'].includes(outcome)){assert.equal(queued.length,0);return;}
 assert.equal(queued.length,1);assert.equal(queued[0].status,'approved');
 await currentMonitoringAuthority(f.env,queued[0]);
 if(outcome==='suppressed')f.DB.raw.prepare("INSERT INTO outreach_contact_suppression(workspace_id,email,reason) VALUES('storage-w1','team@factory.example','unsubscribe')").run();
 if(outcome==='paused')await f.call('/monitors/'+m.id+'/pause','POST',{revision:m.revision});
 let sent=0;const sendMessage=async({message,dispatchGuard})=>{await dispatchGuard();assert.equal(message.recipient,'team@factory.example');assert.match(message.body,/recruiting for Engineer/);sent++;return {id:'simulated',threadId:'fixture'};};
 await runMonitoringDeliveries(f.env,{sendMessage});await runMonitoringDeliveries(f.env,{sendMessage});
 assert.equal(sent,outcome==='delivered'?1:0,JSON.stringify(f.DB.raw.prepare('SELECT status,error_code FROM monitoring_messages').all()));
});
test('confirmed workspace research supplies only grounded, editable suggestions and never activates monitoring',async t=>{
 const f=await fixture(t),draft={brief:'Monitor engineering jobs in Denmark',purpose:'hiring',confirmResearch:true};
 const install=f.DB.raw.prepare("INSERT INTO workspace_ai_integrations(workspace_id,provider,encrypted_api_key,key_hint,model,active) VALUES('storage-w1','openai',?,'fixture','gpt-4.1-mini',1)");
 install.run(f.secret);
 const calls=[];
 globalThis.fetch=async(url,options)=>{
  assert.equal(new URL(url).hostname,'api.openai.com');const body=JSON.parse(options.body);calls.push(body);
  return Response.json(body.tools?{output:[{type:'web_search_call',status:'completed',action:{sources:[{url:site,title:'Engineering jobs'}]}}],output_text:JSON.stringify({results:[{url:site,title:'Jobs',description:'Hiring',date:''},{url:'https://invented.example/'}]})}
   :{output_text:JSON.stringify({queryTerms:['engineer','welder'],excludeTerms:['intern'],intro:'I noticed {{jobRole}}.'})});
 };
 await f.call('/monitors/suggest','POST',{...draft,confirmResearch:false},400);
 assert.equal(calls.length,0);
 const response=await f.call('/monitors/suggest','POST',draft);
 assert.equal(calls.length,2);assert.equal(response.attempts.length,1);assert.deepEqual(response.pages.map(p=>p.url),[site]);
 assert.deepEqual(response.queryTerms,['engineer','welder']);assert.equal(response.intro,'I noticed {{jobRole}}.');
 assert.equal((await f.call('/monitors')).monitors.length,0);
 assert.equal(f.DB.raw.prepare('SELECT COUNT(*) n FROM monitoring_messages').get().n,0);
});
test('a one-read budget rotates across sources and each source establishes its own quiet baseline',async t=>{
 const f=await fixture(t),cfg=config();cfg.workflow.radar.operations=1;
 const other='https://another.example/roles';cfg.customSources.push(other);f.pages.set(other,post('2'));
 const monitor=await f.start(cfg);f.reads.length=0;
 await f.schedule();await f.schedule();
 const summary=await f.call('/inbox/summary');
 assert.equal(summary.unread,0);assert.equal(summary.needsReview,0);assert.equal(summary.total,2);
 assert.deepEqual(f.reads,[site,other]);
 f.pages.set(site,post('3'));await f.schedule();
 assert.equal((await f.call('/monitors')).overview.find(m=>m.monitor_id===monitor.id).opportunities,1);
 assert.deepEqual(f.reads,[site,other,site]);
});
test('rejected discovery and invalid recommendations cannot turn on a monitor or spend on page reads',async t=>{
 const f=await fixture(t);
 await f.call('/monitors/suggest','POST',{brief:'Find new engineering jobs',confirmResearch:true},409);
 assert.equal(f.reads.length,0);
 assert.equal((await f.call('/monitors')).monitors.length,0);
});

async function saveLibraryScript(f,id='personal-'+crypto.randomUUID(),revision=0){
 const {handleScriptLibraryRoute}=await import('../src/script-library-routes.js');
 const request=f.request('', 'PUT',{name:'Factory',subject:'About {{reference}}',body:'Hello {{buyerCompany}},\n\nCan we help?',channel:'email',style:'original',expectedRevision:revision});
 const url=new URL(request.url);url.pathname='/api/script-library/personal/'+id;
 const response=await handleScriptLibraryRoute(new Request(url,request),f.env);
 const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));return data.script;
}
for(const mode of ['personalized','original','malformed','automatic','invalid choice'])test('Step 2 shared Messages library and scheduled writing • '+mode,async t=>{
 const f=await fixture(t),cfg=config(),script=await saveLibraryScript(f),auto=['automatic','invalid choice'].includes(mode);
 const formats=(await f.call('/monitors')).formats;
 assert.equal(formats.find(t=>t.id===script.id).body,script.body);
 assert.ok((await f.call('/inbox')).templates.some(t=>t.id===script.id));
 cfg.workflow.templateId=mode==='original'?'':script.id;
 Object.assign(cfg.workflow.radar,{writing:mode==='original'?'original':'personalized',aiLimit:1,tone:'Professional',language:'English',offer:'Training',target:'Factory'});
 f.DB.raw.prepare("INSERT INTO workspace_ai_integrations(workspace_id,provider,encrypted_api_key,key_hint,model,active) VALUES('storage-w1','openai',?,'fixture','gpt-4.1-mini',1)").run(f.secret);
 if(auto){
  f.DB.raw.prepare("INSERT INTO gmail_connections(workspace_id,user_id,google_email,encrypted_refresh_token) VALUES('storage-w1','storage-owner','sender@example.test',?)").run(f.secret);
  cfg.workflow.messageMode='automatic';
  Object.assign(cfg.workflow.radar,{auto:true,organization:'Factory Ltd',recipient:'team@factory.example',permissionUrl:'https://factory.example/team',alternatives:'About {{event}}.\nI saw the {{jobRole}} vacancy.'});
 }
 const upstream=globalThis.fetch,calls=[];
 globalThis.fetch=async(url,options)=>{
  if(new URL(url).hostname!=='api.openai.com')return upstream(url,options);
  calls.push(JSON.parse(options.body));
  const result=auto?{choice:mode==='automatic'?2:77,intro:'unauthorized'}:mode==='original'?{subject:'Your vacancy',body:'Can we discuss engineering?'}:{intro:mode==='malformed'?'https://invented.example':'I saw the Engineer vacancy.'};
  return Response.json({output_text:JSON.stringify(result)});
 };
 const m=await f.start(cfg,{confirmWriting:true,writingRevision:script.revision,...(auto?{confirmRule:true,reviewSubject:script.subject,reviewBody:script.body}:{})});
 await f.schedule();assert.equal(calls.length,0);
 f.pages.set(site,post('55'));await f.schedule();await f.schedule();
 assert.equal(calls.length,1);assert.match(calls[0].input,/Training/);
 const list=await f.call('/inbox?status=opportunities'),finding=list.findings[0];
 const a=finding.assessment,queued=f.DB.raw.prepare('SELECT * FROM monitoring_messages').all();
 assert.equal(queued.length,mode==='automatic'?1:0);
 if(mode==='malformed'||mode==='invalid choice'){assert.ok(a.writingError);assert.equal(a.draftPreview,undefined);}
 else if(mode==='original'){
  assert.equal(a.draftPreview.subject,'Your vacancy');
  f.env.AUTOMATIC_GMAIL_DELIVERY_MODE='manual_only';
  const detail=await f.call('/inbox/'+finding.id),s=detail.subjects[0];
  assert.equal(detail.canApproveAutomatic,false);
  assert.equal((await f.call('/monitors')).automaticDeliveryAvailable,false);
  const review=await f.call('/subjects/'+s.id,'PATCH',{revision:s.revision,findingRevision:finding.revision,email:'team@factory.example',contactSourceUrl:site,identityConfirmed:true,contactPermitted:true});
  const {message}=await f.call('/inbox/'+finding.id+'/messages','POST',{findingRevision:finding.revision,subjectId:s.id,subjectRevision:review.revision,templateId:'radar-original'});
  const reopened=await f.call('/inbox/'+finding.id);
  assert.equal(reopened.messages[0].body,a.draftPreview.body);
  assert.equal(reopened.messages[0].status,'draft');
  await f.call('/messages/'+message.id+'/approve','POST',{revision:message.revision},409);
  assert.equal((await f.call('/inbox/'+finding.id)).messages[0].status,'draft');
 }
 else assert.equal(a.draftPreview.body,'Hello Factory Ltd,\n\nI saw the Engineer vacancy.\n\nCan we help?');
 if(mode==='automatic'){
  await currentMonitoringAuthority(f.env,queued[0]);
  await saveLibraryScript(f,script.id,1);
  await assert.rejects(currentMonitoringAuthority(f.env,queued[0]));
 }
 f.pages.set(site,post('56'));await f.schedule();assert.equal(calls.length,1);
 const runs=(await f.call('/monitors/'+m.id+'/runs')).runs;
 assert.equal(runs.reduce((n,r)=>n+Number(r.writingCalls),0),1);
});

test('scheduled writer reserves failed attempts and holds on a model change',async t=>{
 const f=await fixture(t),cfg=config(),script=await saveLibraryScript(f);
 cfg.workflow.templateId=script.id;
 Object.assign(cfg.workflow.radar,{writing:'personalized',aiLimit:3,dailyEuro:1,euroRate:1});
 f.DB.raw.prepare("INSERT INTO workspace_ai_integrations(workspace_id,provider,encrypted_api_key,key_hint,model,active) VALUES('storage-w1','openai',?,'fixture','gpt-4.1-mini',1)").run(f.secret);
 let calls=0;
 const upstream=globalThis.fetch;
 globalThis.fetch=async(url,options)=>{
  if(new URL(url).hostname!=='api.openai.com')return upstream(url,options);
  calls++;
  return Response.json({output_text:'invalid JSON'});
 };
 const m=await f.start(cfg,{confirmWriting:true,writingRevision:script.revision});
 await f.schedule();
 f.pages.set(site,post('70'));await f.schedule();
 assert.equal(calls,1);
 f.DB.raw.prepare("UPDATE workspace_ai_integrations SET model='gpt-4.1' WHERE workspace_id='storage-w1' AND provider='openai'").run();
 f.pages.set(site,post('71'));await f.schedule();
 assert.equal(calls,1);
 const {runs}=await f.call('/monitors/'+m.id+'/runs');
 assert.equal(runs.filter(r=>r.writingMicros>0).length,1);
 assert.equal(f.DB.raw.prepare('SELECT COUNT(*) n FROM monitoring_messages').get().n,0);
});

test('custom expansion in the article reaches the shared template once and stays in review',async t=>{
 const f=await fixture(t),cfg=config(),script=await saveLibraryScript(f);
 const sentence='Fixture Works announced a new production facility in Sweden.';
 const article=id=>['# Investment update','Published: '+iso(),'Company: Fixture Works',
  'Reference: '+id,sentence,'Unrelated private text.'].join('\n');
 f.pages.set(site,article('A22'));
 Object.assign(cfg.workflow,{purpose:'custom',templateId:script.id,queryTerms:['production facility']});
 Object.assign(cfg.workflow.radar,{writing:'personalized',brief:'Watch factory expansions',intro:'',
  offer:'Steel fabrication',language:'English',aiLimit:2,dailyEuro:1,euroRate:1});
 f.DB.raw.prepare("INSERT INTO workspace_ai_integrations(workspace_id,provider,encrypted_api_key,key_hint,model,active) VALUES('storage-w1','openai',?,'fixture','gpt-4.1-mini',1)").run(f.secret);
 const upstream=globalThis.fetch,requests=[];
 globalThis.fetch=async(url,options)=>{
  if(new URL(url).hostname!=='api.openai.com')return upstream(url,options);
  requests.push(JSON.parse(options.body).input);
  return Response.json({output_text:JSON.stringify({intro:'I noticed your announcement about Sweden.'})});
 };
 const monitor=await f.start(cfg,{confirmWriting:true,writingRevision:script.revision});
 await f.schedule();
 assert.equal(requests.length,0);
 f.pages.set(site,article('C24').replace(sentence,'Fixture Works cancelled plans for a production facility.'));
 await f.schedule();
 f.pages.set(site,article('D25').replace(sentence,'Holiday hours.')+'\nPublished: '+iso()+'\nCompany: Another Factory\nReference: Z400\nAnother Factory opened a production facility.');
 await f.schedule();
 assert.equal(requests.length,0);
 assert.equal((await f.call('/inbox?status=opportunities')).findings.length,0);
 f.pages.set(site,article('A23'));
 await f.schedule();await f.schedule();
 assert.equal(requests.length,1);
 assert.ok(requests[0].includes(sentence));
 assert.doesNotMatch(requests[0],/Unrelated private text/);
 const inbox=await f.call('/inbox?status=opportunities&monitor_id='+monitor.id);
 assert.equal(inbox.findings.length,1);
 const draft=inbox.findings[0].assessment.draftPreview;
 assert.equal(draft.subject,'About A23');
 assert.equal(draft.body,'Hello Fixture Works,\n\nI noticed your announcement about Sweden.\n\nCan we help?');
 assert.equal(f.DB.raw.prepare('SELECT COUNT(*) n FROM monitoring_messages').get().n,0);
});

test('a different target or a future publication cannot authorize the monitor',async t=>{
 const f=await fixture(t),cfg=config();
 const {monitor}=await f.call('/monitors','POST',cfg);
 const preview=async()=> (await f.call('/previews','POST',{config:monitor,url:site})).preview;
 const valid=await preview();assert.equal(valid.canActivate,true);
 monitor.workflow.radar.target='Unrelated';
 await f.call('/monitors/'+monitor.id,'PUT',{...monitor,enabled:true,previewId:valid.id},409);
 assert.equal((await preview()).canActivate,false);
 monitor.workflow.radar.target='';
 f.pages.set(site,post('future','2099-01-01'));
 assert.equal((await preview()).canActivate,false);
 f.pages.set(site,post('cancelled')+'\nVacancy withdrawn');
 assert.equal((await preview()).canActivate,false);
});

test('one failed page cannot starve the next page or establish a false baseline',async t=>{
 const f=await fixture(t),cfg=config(),other='https://other.example/jobs';
 cfg.customSources.push(other);cfg.workflow.radar.operations=1;
 f.pages.set(other,post('2'));
 const monitor=await f.start(cfg);
 const upstream=globalThis.fetch;
 globalThis.fetch=async()=>Response.json({success:false,error:'source failed'},{status:502});
 f.DB.raw.prepare("UPDATE monitoring_monitors SET next_run_at='2001-01-01T00:00:00Z' WHERE enabled=1").run();
 const [run]=await runDueMarketMonitoring(f.env);assert.equal(run.status,'failed');
 globalThis.fetch=upstream;f.reads.length=0;
 await f.schedule();await f.schedule();
 assert.deepEqual(f.reads,[other,site]);
 const history=await f.call('/monitors/'+monitor.id+'/runs');
 assert.ok(history.runs.slice(0,2).every(r=>JSON.parse(r.coverage)[0].baseline));
 assert.equal((await f.call('/inbox/summary')).unread,0);
});

test('scheduled Radar holds a wrong language and reopens a matching original without rewriting it',async t=>{
 const f=await fixture(t),cfg=config();
 cfg.workflow.templateId='';
 Object.assign(cfg.workflow.radar,{writing:'original',language:'Latviešu',aiLimit:2});
 f.DB.raw.prepare("INSERT INTO workspace_ai_integrations(workspace_id,provider,encrypted_api_key,key_hint,model,active) VALUES('storage-w1','openai',?,'fixture','gpt-4.1-mini',1)").run(f.secret);
 const upstream=globalThis.fetch,requests=[];
 const lv={subject:'Jaunā vakance',body:'Pamanīju jūsu sludinājumu. Vai varam sarunāt īsu sarunu?'};
 globalThis.fetch=async(url,options)=>{
  if(new URL(url).hostname!=='api.openai.com')return upstream(url,options);
  requests.push(JSON.stringify(JSON.parse(options.body)));
  return Response.json({output_text:JSON.stringify(requests.length===1?{subject:'Your vacancy',body:'Can we discuss engineering?'}:lv)});
 };
 await f.start(cfg,{confirmWriting:true});await f.schedule();
 f.pages.set(site,post('910'));await f.schedule();
 const held=(await f.call('/inbox?status=opportunities')).findings[0];
 assert.match(held.assessment.writingError,/language/);assert.equal(held.assessment.draftPreview,undefined);
 assert.ok(requests[0].includes('Latvian only'));
 f.pages.set(site,post('911'));await f.schedule();await f.schedule();
 const next=(await f.call('/inbox?status=opportunities')).findings.find(r=>r.id!==held.id);
 assert.deepEqual((await f.call('/inbox/'+next.id)).finding.assessment.draftPreview,lv);
 assert.equal(requests.length,2);
 assert.equal(f.DB.raw.prepare('SELECT COUNT(*) n FROM monitoring_messages').get().n,0);
});

for(const scenario of ['concurrent','limit','paused','changed script','changed during call','second failure','dismissed'])test('owner retry from saved Radar evidence · '+scenario,async t=>{
 const f=await fixture(t),cfg=config(),script=await saveLibraryScript(f);
 cfg.workflow.templateId=script.id;
 Object.assign(cfg.workflow.radar,{writing:'personalized',language:'English',aiLimit:scenario==='limit'?1:4,dailyEuro:1,euroRate:1});
 f.DB.raw.prepare("INSERT INTO workspace_ai_integrations(workspace_id,provider,encrypted_api_key,key_hint,model,active) VALUES('storage-w1','openai',?,'fixture','gpt-4.1-mini',1)").run(f.secret);
 let calls=0;
 const upstream=globalThis.fetch;
 globalThis.fetch=async(url,options)=>{
  if(new URL(url).hostname!=='api.openai.com')return upstream(url,options);
  calls++;
  if(calls===2&&scenario==='changed during call')await saveLibraryScript(f,script.id,1);
  return Response.json({output_text:JSON.stringify({intro:calls===1||scenario==='second failure'?'Pamanīju jūsu sludinājumu par vakanci.':'I saw the Engineer vacancy.'})});
 };
 const monitor=await f.start(cfg,{confirmWriting:true,writingRevision:script.revision});
 await f.schedule();f.pages.set(site,post('700'));await f.schedule();await f.schedule();
 const found=(await f.call('/inbox?status=opportunities')).findings[0],path='/inbox/'+found.id;
 const before=await f.call(path),reads=f.reads.length;
 assert.equal(before.canRetryWriting,true);assert.equal(calls,1);
 const payload={revision:found.revision,configRevision:before.finding.config_revision,confirmWriting:true};
 const retry=(expected=200,input=payload)=>f.call(path+'/retry-writing','POST',input,expected);
 await retry(409,{...payload,confirmWriting:false});await retry(409,{...payload,revision:0});
 assert.equal(calls,1);
 if(scenario==='changed script')await saveLibraryScript(f,script.id,1);
 if(scenario==='paused')await f.call('/monitors/'+monitor.id+'/pause','POST',{revision:monitor.revision});
 if(scenario==='dismissed')await f.call(path,'PATCH',{revision:found.revision,status:'dismissed'});
 if(scenario==='concurrent'){
  const responses=await Promise.all([1,2].map(()=>handleMarketMonitoringRoute(f.request(path+'/retry-writing','POST',payload),f.env)));
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409],JSON.stringify(await Promise.all(responses.map(r=>r.json()))));
 }else if(scenario==='second failure')assert.equal((await retry()).ready,false);
 else await retry(409);
 const count=['concurrent','changed during call','second failure'].includes(scenario)?2:1;
 assert.equal(f.reads.length,reads);assert.equal(calls,count);
 const reopened=await f.call(path);
 assert.equal(!!reopened.finding.assessment.draftPreview,scenario==='concurrent');
 assert.equal(reopened.messages.length,0);
 if(count===2){
  assert.equal(reopened.canRetryWriting,false);await retry(409);
  const runs=(await f.call('/monitors/'+monitor.id+'/runs')).runs;
  assert.equal(runs.reduce((n,r)=>n+Number(r.writingCalls),0),2);
  assert.equal(runs.filter(r=>r.writingOnly&&r.writingMicros>0).length,1);
  if(scenario!=='changed during call'){
   await f.schedule();await retry(409);
   const saved=(await f.call(path)).finding.assessment;
   assert.equal(saved.writingRetry,reopened.finding.assessment.writingRetry);
   assert.deepEqual(saved.draftPreview,reopened.finding.assessment.draftPreview);
  }
  assert.equal(calls,2);
 }
});
