import {crmRecipient} from './radar-audience.js';
import {radarLanguage} from './radar-language.js';
import {automaticGmailDeliveryEnabled} from './outreach-automation.js';
import {suggestRadar,operations,emailScripts,radarWriter} from './opportunity-radar.js';
import Library from '../../customer/personal-template-library.js';
import {radarBinding,resolveFormat} from './monitoring-inbox.js';
import {monitorStatuses,radarOverview} from './monitoring-status.js';
import Model from '../../customer/monitoring-model.js';
import {normalizeMonitoringConfig} from './market-monitoring-engine.js';
import {sha256} from './security.js';
import {contactRequestGuard} from './contact-operation-authority.js';
import {messageBatch,messageRowAssertion} from './message-operation-authority.js';
import {parse,monitorScope,monitorConfig,readMonitor,resolveWorkflow,categoryAssertion,researchHash} from './monitoring-store.js';
const fail=(message,status=409)=>{throw Object.assign(Error(message),{status});};
const clean=(x,n=160)=>String(x??'').replace(/\s+/g,' ').trim().slice(0,n);
const json=(data,status,cors)=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...cors}});
const rowGuard=(env,table,row,id)=>messageRowAssertion(env.DB,table,'workspace_id=? AND id=?',[row?.workspace_id||id.workspaceId,row?.id||id.id],row);
const categoryView=c=>({...c,criteria:parse(c.criteria_json),criteria_json:undefined});
async function input(request){const text=await request.text();if(text.length>24000)fail('Request is too large',413);try{return JSON.parse(text);}catch{fail('Valid JSON is required',400);}}
export async function handleMonitoringManager(request,env,scope,cors,services){
 const url=new URL(request.url),path=url.pathname.replace('/api/market-monitoring','');if(!/^\/(categories|monitors|previews)(\/|$)/.test(path))return null;
 try{
 const {workspaceId,userId,role}=scope,context={...scope};context.guard=await contactRequestGuard(request,env,scope);await context.guard();
 if(path==='/monitors/suggest'&&request.method==='POST'){
  const draft=await input(request),state=await services.strategyState(env,workspaceId);
  try{return json(await suggestRadar(env,context,draft,state,request),200,cors);}
  catch(error){return json({error:error.code==='AI_SEARCH_PROVIDER_NOT_CONNECTED'?'Connect a research provider or enter websites manually.':error.status&&error.status<500&&!error.code?error.message:'Discovery failed or timed out. Your manual settings are unchanged. Review Connections and retry.'},error.status===400?400:409,cors);}
 }
 const owner=()=>{if(role!=='owner')fail('Only the workspace owner can manage categories',403);};
 if(path==='/categories'&&request.method==='GET'){const rows=await env.DB.prepare('SELECT * FROM monitoring_categories WHERE workspace_id=? ORDER BY archived,name').bind(workspaceId).all();return json({categories:rows.results.map(categoryView),role},200,cors);}
 const cm=path.match(/^\/categories(?:\/([^/]+))?$/);
 if(cm&&['POST','PUT'].includes(request.method)){
  owner();const body=await input(request),previous=cm[1]?await env.DB.prepare('SELECT * FROM monitoring_categories WHERE workspace_id=? AND id=?').bind(workspaceId,cm[1]).first():null;if(cm[1]&&!previous)fail('Category not found',404);if(previous&&body.revision!==previous.revision)fail('Category changed. Reopen it.');
  const name=clean(body.name,100),description=clean(body.description,1000),workflow=Model.normalizeWorkflow(body),purpose=workflow.purpose,criteria={queryTerms:workflow.queryTerms,excludeTerms:workflow.excludeTerms},archived=body.archived===true;
  if(!name||!Object.hasOwn(Model.PURPOSES,body.purpose))fail('Supply a category name and base type',400);if(!criteria.queryTerms.length&&['custom','signals'].includes(purpose))fail('Add at least one matching word for this category',400);
  const hash=await sha256(JSON.stringify({purpose,...criteria})),id=previous?.id||'MC-'+crypto.randomUUID(),definitionChanged=previous&&(previous.definition_hash!==hash||archived!==!!previous.archived),writes=[];
  if(previous)writes.push(env.DB.prepare('UPDATE monitoring_categories SET name=?,description=?,purpose=?,criteria_json=?,definition_hash=?,archived=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND id=?').bind(name,description,purpose,JSON.stringify(criteria),hash,archived?1:0,workspaceId,id));
  else writes.push(env.DB.prepare('INSERT INTO monitoring_categories(id,workspace_id,name,description,purpose,criteria_json,definition_hash,created_by) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM monitoring_categories WHERE workspace_id=?)<50').bind(id,workspaceId,name,description,purpose,JSON.stringify(criteria),hash,userId,workspaceId));
  if(definitionChanged){writes.push(env.DB.prepare('UPDATE monitoring_monitors SET enabled=0,next_run_at=NULL,lease_id=NULL,lease_expires_at=NULL,revision=revision+1 WHERE workspace_id=? AND category_id=?').bind(workspaceId,id),env.DB.prepare("UPDATE market_monitoring_configs SET enabled=0,next_run_at=NULL,lease_id=NULL,lease_expires_at=NULL,revision=revision+1 WHERE workspace_id=? AND json_extract(workflow_json,'$.categoryId')=?").bind(workspaceId,id),env.DB.prepare("UPDATE monitoring_messages SET status='held',error_code='category_changed',revision=revision+1 WHERE workspace_id=? AND status IN ('draft','approved') AND (monitor_id IN (SELECT id FROM monitoring_monitors WHERE workspace_id=? AND category_id=?) OR (monitor_id='legacy' AND EXISTS(SELECT 1 FROM market_monitoring_configs WHERE workspace_id=? AND json_extract(workflow_json,'$.categoryId')=?)))").bind(workspaceId,workspaceId,id,workspaceId,id));}
  await messageBatch(env,context,writes,[rowGuard(env,'monitoring_categories',previous,{workspaceId,id})]);const saved=await env.DB.prepare('SELECT * FROM monitoring_categories WHERE workspace_id=? AND id=?').bind(workspaceId,id).first();if(!saved)fail('This workspace has reached its 50-category limit');return json({category:categoryView(saved)},200,cors);
 }
 if(path==='/monitors'&&request.method==='GET'){
  const legacy=await readMonitor(env,workspaceId),{results}=await env.DB.prepare('SELECT * FROM monitoring_monitors WHERE workspace_id=? ORDER BY archived,name').bind(workspaceId).all();
  const owned=await services.strategyState(env,workspaceId).catch(()=>({approval:{current:false}}));
  // Step 2 may be opened before the Messages module and its local store.
  // Read the same authoritative library used by the scheduler and inbox.
  const formats=Object.values(Library.normalize(Model.messageStudio(owned.payload||{}).myTemplates))
   .filter(t=>!t.deleted).map(t=>role==='owner'?t:{id:t.id,name:t.name});
  if(role==='owner')formats.unshift(...await emailScripts(env,workspaceId,userId));
  await context.guard();
  return json({formats,automaticDeliveryAvailable:automaticGmailDeliveryEnabled(env),overview:await radarOverview(env,workspaceId),monitors:await monitorStatuses(env,workspaceId),role,strategyCurrent:owned.approval.current,maximumOperationsPerDueRun:results.filter(r=>r.enabled&&!r.archived).reduce((n,r)=>n+operations(monitorConfig(r)),legacy?.enabled?(legacy.research_depth==='quick'?4:12):0)},200,cors);
 }
 const action=path.match(/^\/monitors\/([^/]+)\/(pause|archive|run|runs)$/);
 if(action){const row=await readMonitor(env,workspaceId,action[1]);if(!row)fail('Monitor not found',404);const ms=monitorScope(row);
  if(action[2]==='runs'&&request.method==='GET'){const {results}=await env.DB.prepare(`SELECT id,status,query_count,source_count,alert_count,started_at,completed_at,error_message,json_extract(snapshot_json,'$.writingOnly') writingOnly,json_extract(snapshot_json,'$.coverage') coverage,json_extract(snapshot_json,'$.operations') operations,json_extract(snapshot_json,'$.writingCalls') writingCalls,json_extract(snapshot_json,'$.writingMicros') writingMicros FROM market_monitoring_runs WHERE workspace_id=? AND monitor_id=? ORDER BY started_at DESC,rowid DESC LIMIT 20`).bind(workspaceId,ms.id).all();return json({runs:results},200,cors);}
  if(action[2]==='run'&&request.method==='POST'){if(row.archived)fail('Archived monitors cannot run');return json({run:await services.run(env,row,'manual',request)},200,cors);}
  if(['pause','archive'].includes(action[2])&&request.method==='POST'){const body=await input(request);if(body.revision!==row.revision)fail('Monitor changed. Reopen it.');if(ms.id==='legacy'&&action[2]==='archive')fail('The original monitor can be paused; its settings stay in Strategy.');await messageBatch(env,context,[env.DB.prepare(`UPDATE ${ms.table} SET enabled=0,${action[2]==='archive'?'archived=1,':''}next_run_at=NULL,lease_id=NULL,lease_expires_at=NULL,revision=revision+1 WHERE ${ms.where}`).bind(...ms.args),env.DB.prepare("UPDATE monitoring_messages SET status='held',error_code='monitor_paused',revision=revision+1 WHERE workspace_id=? AND monitor_id=? AND status IN ('draft','approved')").bind(workspaceId,ms.id)],[messageRowAssertion(env.DB,ms.table,ms.where,ms.args,{revision:row.revision})]);return json({monitor:monitorConfig(await readMonitor(env,workspaceId,ms.id))},200,cors);}
 }
 if(path==='/previews'&&request.method==='POST'){
  const body=await input(request),resolved=await resolveWorkflow(env,workspaceId,body.config?.workflow),config=normalizeMonitoringConfig({...body.config,workflow:resolved.workflow}),sourceUrl=Model.publicUrl(body.url);if(!sourceUrl)fail('Choose a public page URL',400);if(!config.customSources.includes(sourceUrl))fail('Test a page included in this monitor’s website list',400);
  const monitor=await readMonitor(env,workspaceId,body.config?.id||'');if(!monitor||!monitor.id||monitor.archived||body.config.revision!==monitor.revision)fail('Save this monitor as a paused draft, then test its current settings.');
  const hash=await researchHash(config),state=await services.strategyState(env,workspaceId),assertions=[rowGuard(env,'monitoring_monitors',monitor,{workspaceId,id:monitor.id}),messageRowAssertion(env.DB,'customer_workspace_state','workspace_id=?',[workspaceId],{version:state.row.version}),...(resolved.category?[categoryAssertion(env,resolved.category)]:[])];
  const id='MP-'+crypto.randomUUID(),expires=new Date(Date.now()+86400000).toISOString();
  const recent=await env.DB.prepare("SELECT count(*) n FROM monitoring_previews WHERE workspace_id=? AND created_at>datetime('now','-1 hour')").bind(workspaceId).first();if(recent.n>=20)fail('Up to 20 page tests per workspace per hour. Reuse a current test or try later.',429);
  await messageBatch(env,context,[env.DB.prepare("INSERT INTO monitoring_previews(id,workspace_id,user_id,monitor_id,monitor_revision,strategy_signature,research_hash,source_url,result_json,expires_at) SELECT ?,?,?,?,?,?,?,?,'{}',? WHERE (SELECT count(*) FROM monitoring_previews WHERE workspace_id=? AND created_at>datetime('now','-1 hour'))<20").bind(id,workspaceId,userId,monitor.id,monitor.revision,state.approval.signature,hash,sourceUrl,expires,workspaceId)],assertions);
  if(!await env.DB.prepare('SELECT id FROM monitoring_previews WHERE workspace_id=? AND id=?').bind(workspaceId,id).first())fail('Page test limit reached',429);
  const results=await services.readPage(env,workspaceId,sourceUrl,async()=>{await context.guard();if(resolved.category){const fresh=await resolveWorkflow(env,workspaceId,config.workflow);if(fresh.category.definition_hash!==resolved.category.definition_hash)fail('Category changed during the test');}},request.signal);
  await context.guard();const events=results.flatMap(item=>Model.extractEvents(item,config.workflow)),assessments=events.map(e=>config.workflow.radar?Model.radarPreview(e,config):Model.assessEvent(e,config.workflow));
  const canActivate=assessments.some(a=>config.workflow.radar?a.canActivate:a.relevant);
  const preview={id,sourceUrl,canActivate,events:events.map(e=>({...e,bodyText:undefined,versionMaterial:undefined})),assessments,expiresAt:expires,operations:1};
  await messageBatch(env,context,[env.DB.prepare('DELETE FROM monitoring_previews WHERE workspace_id=? AND expires_at<=?').bind(workspaceId,new Date().toISOString()),env.DB.prepare('UPDATE monitoring_previews SET result_json=?,can_activate=? WHERE workspace_id=? AND id=?').bind(JSON.stringify(preview),canActivate?1:0,workspaceId,id)],assertions);return json({preview},200,cors);
 }
 const mm=path.match(/^\/monitors(?:\/([^/]+))?$/);
 if(mm&&['POST','PUT'].includes(request.method)){
  if(mm[1]==='legacy')fail('Use Strategy to edit the original monitor.');const body=await input(request),previous=mm[1]?await readMonitor(env,workspaceId,mm[1]):null;if(mm[1]&&!previous)fail('Monitor not found',404);if(previous?.archived)fail('Archived monitor history is read-only');if(previous&&body.revision!==previous.revision)fail('Monitor changed. Reopen it.');
  const resolved=await resolveWorkflow(env,workspaceId,body.workflow);if(resolved.workflow.purpose==='signals'&&!resolved.workflow.queryTerms.length){const state=await services.strategyState(env,workspaceId);resolved.workflow=Model.normalizeWorkflow({...resolved.workflow,queryTerms:(state.payload?.main?.market?.signals||[]).filter(s=>s.active!==false).flatMap(s=>String(s.keywords||s.name||'').split(/[;,\n]/))});}const config=normalizeMonitoringConfig({...body,workflow:resolved.workflow}),name=clean(body.name,100),id=previous?.id||'MN-'+crypto.randomUUID();if(!name||!config.customSources.length)fail('Add a name and at least one public website',400);if(config.enabled&&config.workflow.messageMode==='automatic'&&role!=='owner')fail('Only the owner can enable automatic messages',403);
  const state=await services.strategyState(env,workspaceId);if(config.enabled&&!state.approval.current)fail('Approve the current Strategy before enabling a monitor.');
  const radar=config.workflow.radar,extraAssertions=[];
  if(previous&&parse(previous.workflow_json).radar&&!radar)fail('Reopen this Radar monitor before saving.');
  if(radar){
   if(radar.dailyEuro===0)fail('Enter both a positive daily budget and token rate or clear both fields.',400);
   if(radar.dailyEuro)radar.pricedWriter='';
   if(!config.workflow.queryTerms.length&&['signals','custom'].includes(config.workflow.purpose))fail('Add at least one matching phrase.',400);
   if(body.customSources.length>20||body.customSources.some(url=>!Model.publicUrl(url)))fail('Enter up to 20 public page URLs, one per line.',400);
   if(config.workflow.purpose==='court'){config.workflow.messageMode='alerts';config.workflow.nextAction='case_review';radar.intro='';}
   const w=config.workflow;
   if(w.messageMode!=='alerts'){
    if(radar.writing==='original'){w.templateId='radar-original';if(w.messageMode==='automatic')fail('AI originals require individual review.');}
    else if(w.templateId==='radar-original')fail('Choose a personal format.');
    if(w.templateId.startsWith('personal-')&&role!=='owner')fail('Only the owner can attach personal email scripts.',403);
    const chosen=w.templateId&&await resolveFormat(env,workspaceId,userId,state,w.templateId);
    if(w.templateId&&!chosen)fail('This personal format is no longer available.');
    if(config.enabled&&radar.writing!=='fixed'){
     if(role!=='owner'||body.confirmWriting!==true)fail('Confirm the AI writing allowance as workspace owner.');
     if(!chosen)fail('Select or create a personal email template.');
     if(!radar.auto&&radar.language&&!radarLanguage(radar.language))fail('Choose a supported Messages language. / Izvēlieties ziņojumiem pieejamu valodu.');
     w.writingHash=await sha256(JSON.stringify(chosen));
     if(chosen.id.startsWith('personal-')){
      if(body.writingRevision!==chosen.revision)fail('Template changed. Reopen Radar and review it.');
      extraAssertions.push(messageRowAssertion(env.DB,'personal_script_library','workspace_id=? AND user_id=? AND id=?',[workspaceId,userId,chosen.id],{revision:chosen.revision}));
     }
     const writer=await radarWriter(env,workspaceId);
     if(radar.dailyEuro&&writer){
      if(!writer.model)fail('Choose a specific writing model before setting a budget.');
      radar.pricedWriter=writer.provider+'/'+writer.model;
     }
     if(!writer)fail('Select a template and connect a writing provider before enabling AI.');
    }
   }
   if(radar.intervalHours)config.frequency='daily';
   radar.operations=operations(config);
   if(radar.auto){
    if(role!=='owner')fail('Only the owner can authorize a rule.',403);
    if(config.enabled){
     if(radar.audience==='crm'){
      // Every watched page must belong to a CRM company with a confirmed buyer.
      if(body.confirmRule!==true||!config.customSources.length)fail('Confirm the list-wide sending rule.');
      for(const url of config.customSources){const t=await crmRecipient(env,workspaceId,url);if(!t.recipient)fail(t.gap);}
     }else if(body.confirmRule!==true||!config.customSources.some(url=>new URL(url).hostname.replace(/^www\./,'')===radar.recipient.split('@')[1]))fail('Confirm the exact organization, mailbox, permission and sending rule.');
     const binding=await radarBinding(env,workspaceId,config.workflow,state,userId);
     if(body.reviewSubject!==binding.template.subject||body.reviewBody!==binding.template.body)fail('The personal format changed. Reopen and review it.');
     config.workflow.radarPin=binding.pin;
     extraAssertions.push(messageRowAssertion(env.DB,'gmail_connections','workspace_id=?',[workspaceId],binding.connection));
    }
   }
  }
  const previewId=clean(body.previewId||previous?.preview_id,120),preview=previewId?await env.DB.prepare('SELECT * FROM monitoring_previews WHERE workspace_id=? AND id=?').bind(workspaceId,previewId).first():null,hash=await researchHash(config);
  if(config.enabled&&(!preview?.can_activate||preview.monitor_id!==id||preview.strategy_signature!==state.approval.signature||!previous?.enabled&&preview.monitor_revision!==previous?.revision||preview.research_hash!==hash||preview.expires_at<=new Date().toISOString()))fail('Test a page with these criteria before enabling this monitor.');
  const fields={name,category_id:resolved.category?.id||null,category_hash:resolved.category?.definition_hash||'',enabled:config.enabled?1:0,frequency:config.frequency,research_depth:config.researchDepth,minimum_score:config.minimumScore,source_types_json:JSON.stringify(config.sourceTypes),signal_ids_json:JSON.stringify(config.signalIds),custom_sources_json:JSON.stringify(config.customSources),workflow_json:JSON.stringify(config.workflow),created_by:userId,strategy_signature:state.approval.signature,preview_id:previewId||null};
  const next=config.enabled?(previous?.enabled&&previous.frequency===config.frequency?previous.next_run_at:new Date().toISOString()):null,columns=Object.keys(fields),writes=previous?[env.DB.prepare(`UPDATE monitoring_monitors SET ${columns.map(k=>k+'=?').join(',')},next_run_at=?,lease_id=NULL,lease_expires_at=NULL,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND id=?`).bind(...Object.values(fields),next,workspaceId,id)]:[env.DB.prepare(`INSERT INTO monitoring_monitors(id,workspace_id,${columns.join(',')},next_run_at) SELECT ?,?,${columns.map(()=>'?').join(',')},? WHERE (SELECT count(*) FROM monitoring_monitors WHERE workspace_id=? AND archived=0)<20`).bind(id,workspaceId,...Object.values(fields),next,workspaceId)];
  if(previous)writes.push(env.DB.prepare("UPDATE monitoring_messages SET status='held',error_code='monitor_settings_changed',revision=revision+1 WHERE workspace_id=? AND monitor_id=? AND status IN ('draft','approved')").bind(workspaceId,id));
  await messageBatch(env,context,writes,[...extraAssertions,rowGuard(env,'monitoring_monitors',previous,{workspaceId,id}),messageRowAssertion(env.DB,'customer_workspace_state','workspace_id=?',[workspaceId],{version:state.row.version}),...(resolved.category?[categoryAssertion(env,resolved.category)]:[]),...(config.enabled?[rowGuard(env,'monitoring_previews',preview,{workspaceId,id:previewId})]:[])]);
  const saved=await readMonitor(env,workspaceId,id);if(!saved)fail('This workspace has reached its 20-monitor limit');return json({monitor:monitorConfig(saved)},200,cors);
 }
 return json({error:'Method not allowed'},405,cors);
 }catch(cause){return json({error:/WORKSPACE_STORAGE_FULL/.test(cause.message)?'Workspace storage is full. Pause is still available; free storage before saving new content.':cause.status?cause.message:'Monitoring could not be saved. Reopen and retry.',code:cause.code||''},cause.status||(/WORKSPACE_STORAGE_FULL/.test(cause.message)?413:409),cors);}
}
