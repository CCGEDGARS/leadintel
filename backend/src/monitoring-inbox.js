import {crmRecipient} from './radar-audience.js';
import {emailScripts,writeMatch,originalFormat} from './opportunity-radar.js';
import {findingCounts,monitorStatuses,opportunitySql,reviewSql} from './monitoring-status.js';
import {readMonitor,monitorScope,categoryAuthority,categoryAssertion} from './monitoring-store.js';
import '../../customer/strategy-integrity.js';
import Model from '../../customer/monitoring-model.js';
import Library from '../../customer/personal-template-library.js';
import {automaticGmailDeliveryEnabled} from './outreach-automation.js';
import {sha256} from './security.js';
import {readOwnedPayload} from './workspace-record-store.js';
import {contactRequestGuard} from './contact-operation-authority.js';
import {messageBatch,messageRowAssertion} from './message-operation-authority.js';

export const parseMonitoring=(value,fallback={})=>{try{return JSON.parse(value||'')??fallback;}catch{return fallback;}};
const fail=(message,status=409)=>{throw Object.assign(Error(message),{status});};
const json=(data,status,cors)=>Response.json(data,{status,headers:{'Cache-Control':'no-store',...cors}});
const changed=r=>Number(r?.meta?.changes||0)>0;
const rowAssertion=(env,table,row,where='workspace_id=? AND id=?',args=[row.workspace_id,row.id])=>messageRowAssertion(env.DB,table,where,args,row);
const assertSql=(env,guard)=>env.DB.prepare(`SELECT CASE WHEN (${guard.sql}) THEN 1 ELSE json('MESSAGE_CONTEXT_CHANGED') END`).bind(...guard.args);

// Immutable event versions and current subjects commit as one unit under the run's
// lease/config/source authority. A semantic amendment revokes pending messages.
export async function recordFinding(env,{workspaceId,configRevision,monitorId='legacy',sourceId=null,sourceRevision=null,radar=null},event,assessment,guard){
 const eventKey=await sha256(monitorId==='legacy'?event.eventKey:monitorId+'|'+event.eventKey),fingerprint=await sha256(event.versionMaterial),previous=await env.DB.prepare('SELECT * FROM monitoring_findings WHERE workspace_id=? AND event_key=?').bind(workspaceId,eventKey).first();
 const prior=parseMonitoring(previous?.assessment_json);
 if(radar&&previous?.fingerprint===fingerprint){
  if(prior.writingRetry)assessment.writingRetry=prior.writingRetry;
  // A baseline cannot become an alert just because another check read it.
  if(prior.baseline){assessment.baseline=true;assessment.relevant=false;assessment.meetsThreshold=false;assessment.score=0;assessment.gaps.unshift('Already present when this source was first checked');}
  if(!prior.baseline&&prior.meetsThreshold&&assessment.baseline&&previous.config_revision===configRevision)return {id:previous.id,changed:false};
  if(assessment.meetsThreshold&&previous.config_revision===configRevision){
   // Refresh the preview without reauthorizing a delivery. A repeated read
   // must preserve a missing-field explanation or reflect a removed format.
   await planRadarMessage(env,{...radar,workspaceId,monitorId,configRevision,unchanged:true},parseMonitoring(previous.event_json),assessment,previous);
   if(prior.contactReadiness==='owner_rule')assessment.contactReadiness=prior.contactReadiness;
  }
 }
 if(previous?.fingerprint===fingerprint){await env.DB.batch([assertSql(env,guard),messageRowAssertion(env.DB,'monitoring_findings','workspace_id=? AND id=?',[workspaceId,previous.id],previous),env.DB.prepare('UPDATE monitoring_findings SET config_revision=?,assessment_json=? WHERE workspace_id=? AND id=?').bind(configRevision,JSON.stringify(assessment),workspaceId,previous.id)]);return {id:previous.id,changed:false};}
 const plan=radar?await planRadarMessage(env,{...radar,workspaceId,monitorId},event,assessment,previous):null;
 const id=previous?.id||'MF-'+crypto.randomUUID(),revision=(previous?.revision||0)+1,writes=[],eventJson=JSON.stringify({...event,changes:previous?Model.eventChanges(parseMonitoring(previous.event_json),event):[],versionMaterial:undefined}),assessmentJson=JSON.stringify(assessment),assertions=[assertSql(env,guard),messageRowAssertion(env.DB,'monitoring_findings','workspace_id=? AND event_key=?',[workspaceId,eventKey],previous)];
 if(sourceId)assertions.push(env.DB.prepare("SELECT CASE WHEN EXISTS(SELECT 1 FROM intelligence_sources WHERE id=? AND workspace_id=? AND revision=? AND monitoring_enabled=1) THEN 1 ELSE json('MESSAGE_CONTEXT_CHANGED') END").bind(sourceId,workspaceId,sourceRevision));
 if(previous)writes.push(env.DB.prepare("UPDATE monitoring_findings SET title=?,source_url=?,event_json=?,assessment_json=?,fingerprint=?,revision=?,status='new',config_revision=?,source_id=?,source_revision=?,updated_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND id=?").bind(event.title,event.sourceUrl,eventJson,assessmentJson,fingerprint,revision,configRevision,sourceId,sourceRevision,workspaceId,id));
 else writes.push(env.DB.prepare('INSERT INTO monitoring_findings(id,workspace_id,monitor_id,event_key,purpose,title,source_url,event_json,assessment_json,fingerprint,config_revision,source_id,source_revision) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,workspaceId,monitorId,eventKey,event.purpose,event.title,event.sourceUrl,eventJson,assessmentJson,fingerprint,configRevision,sourceId,sourceRevision));
 writes.push(env.DB.prepare('INSERT INTO monitoring_finding_versions(id,workspace_id,finding_id,revision,fingerprint,event_json,assessment_json) VALUES(?,?,?,?,?,?,?)').bind('MV-'+crypto.randomUUID(),workspaceId,id,revision,fingerprint,eventJson,assessmentJson));
 writes.push(env.DB.prepare("UPDATE monitoring_messages SET status='held',error_code='source_facts_changed',revision=revision+1 WHERE workspace_id=? AND finding_id=? AND status IN ('draft','approved')").bind(workspaceId,id));
 for(const subject of (event.subjects||[]).slice(0,10)){
  const key=await sha256(JSON.stringify([subject.kind,subject.name,subject.role])),subjectId='MS-'+crypto.randomUUID();
  writes.push(env.DB.prepare(`INSERT INTO monitoring_subjects(id,workspace_id,finding_id,subject_key,kind,name,role,website,source_quote,finding_revision) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(workspace_id,finding_id,subject_key) DO UPDATE SET finding_revision=excluded.finding_revision,website=COALESCE(NULLIF(excluded.website,''),monitoring_subjects.website),source_quote=excluded.source_quote,review_json='{}',revision=monitoring_subjects.revision+1`).bind(subjectId,workspaceId,id,key,subject.kind,subject.name,subject.role,subject.website||'',subject.sourceQuote||'',revision));
  if(plan){
   const now=new Date().toISOString();
   const review={identityConfirmed:true,contactPermitted:true,contactSourceUrl:plan.permissionUrl,reviewedBy:radar.creator,reviewedAt:now,ownerRule:true};
   assertions.push(...scriptGuard(env,workspaceId,radar.creator,plan.template),rowAssertion(env,'gmail_connections',plan.connection,'workspace_id=?',[workspaceId]),
    messageRowAssertion(env.DB,'workspace_members','workspace_id=? AND user_id=?',[workspaceId,radar.creator],{role:'owner'}));
   writes.push(env.DB.prepare('UPDATE monitoring_subjects SET email=?,review_json=? WHERE workspace_id=? AND id=?').bind(plan.recipient,JSON.stringify(review),workspaceId,subjectId));
   const m={id:'MM-'+crypto.randomUUID(),workspace_id:workspaceId,monitor_id:monitorId,finding_id:id,subject_id:subjectId,
    finding_revision:revision,subject_revision:1,config_revision:configRevision,template_id:plan.template.id,
    template_hash:await sha256(JSON.stringify(plan.template)),workspace_version:radar.owned.row.version,
    recipient:plan.recipient,subject:plan.rendered.subject,body:plan.rendered.body,status:'approved',
    prepared_by:radar.creator,approved_by:radar.creator,approved_at:now,connection_hash:await monitoringConnectionHash(plan.connection)};
   const cols=Object.keys(m);
   writes.push(env.DB.prepare('INSERT INTO monitoring_messages('+cols.join(',')+') VALUES('+cols.map(()=>'?').join(',')+')').bind(...Object.values(m)));
  }
 }
 await env.DB.batch([...assertions,...writes]);return {id,changed:true};
}
export async function monitoringWorkspace(env,workspaceId){const row=await env.DB.prepare('SELECT * FROM customer_workspace_state WHERE workspace_id=?').bind(workspaceId).first();return readOwnedPayload(env,workspaceId,row);}
export function monitoringTemplate(payload,id){const template=Library.normalize(Model.messageStudio(payload).myTemplates)[id];return template&&!template.deleted?template:null;}
export async function resolveFormat(env,workspaceId,userId,owned,id){
 if(id==='radar-original')return originalFormat;
 if(id?.startsWith('personal-'))return (await emailScripts(env,workspaceId,userId,id))[0];
 return monitoringTemplate(owned.payload,id);
}
function scriptGuard(env,workspaceId,userId,t){
 return t.id.startsWith('personal-')?[messageRowAssertion(env.DB,'personal_script_library','workspace_id=? AND user_id=? AND id=?',[workspaceId,userId,t.id],{revision:t.revision,channel:'email'})]:[];
}
export function renderMonitoringTemplate(template,owned,subject,event,workflow,writing){
 if(writing?.body&&template.id==='radar-original')return {subject:writing.subject,body:writing.body,missingFields:[]};
 const intro=writing?.intro||workflow?.radar?.intro;
 if(template.id==='radar-original'||/\[[^\]\n]+\]/.test(template.subject+template.body))return {missingFields:['Review unresolved fields in the saved script']};
 if(intro){
  const greeting=template.body.match(/^([^\n]{1,70}[,!])\s*\n+/)?.[0]||'';
  template={...template,body:greeting+intro+'\n\n'+template.body.slice(greeting.length)};
 }
 const studio=Model.messageStudio(owned.payload);return Model.renderMessage(template,{...studio.essentials,verifiedProject:event.title,subjectProject:event.title,sellerWebsite:owned.payload.main?.website,calendly:studio.essentials?.calendly,name:subject.name,buyerName:subject.name,firstName:subject.kind==='person'?subject.name.split(' ')[0]:'',company:studio.essentials?.company||owned.payload.main?.profile?.companyName||'',buyerCompany:subject.kind==='organization'?subject.name:'',role:subject.role,buyerRole:subject.role,event:event.title,eventDate:event.eventDate||'',deadline:event.deadline||'',reference:event.reference||'',caseNumber:event.fields?.caseNumber||'',tenderId:event.fields?.tenderId||'',jobRole:event.fields?.jobRole||'',sourceUrl:event.sourceUrl,evidenceUrl:event.sourceUrl,sender:studio.essentials?.sender||'',offer:workflow?.radar?.offer||studio.essentials?.offer||''});}
export async function monitoringConnectionHash(connection){return sha256(JSON.stringify(connection?Object.fromEntries(['workspace_id','user_id','google_email','connected_at','encrypted_refresh_token','status'].map(k=>[k,connection[k]??null])):{}));}
export async function currentMonitoringAuthority(env,message){
 const {workspace_id:workspaceId}=message,[finding,subject,config,owned,connection,member]=await Promise.all([
  env.DB.prepare('SELECT * FROM monitoring_findings WHERE workspace_id=? AND id=?').bind(workspaceId,message.finding_id).first(),
  env.DB.prepare('SELECT * FROM monitoring_subjects WHERE workspace_id=? AND id=?').bind(workspaceId,message.subject_id).first(),
  readMonitor(env,workspaceId,message.monitor_id||'legacy'),monitoringWorkspace(env,workspaceId),
  env.DB.prepare("SELECT * FROM gmail_connections WHERE workspace_id=? AND status='connected'").bind(workspaceId).first(),
  env.DB.prepare("SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=?").bind(workspaceId,message.approved_by||message.prepared_by).first()
 ]);
 const workflow=Model.normalizeWorkflow(parseMonitoring(config?.workflow_json)),category=await categoryAuthority(env,workspaceId,workflow),ms=monitorScope(config),event=parseMonitoring(finding?.event_json),review=parseMonitoring(subject?.review_json),assessment=Model.assessEvent(event,workflow),template=await resolveFormat(env,workspaceId,message.prepared_by,owned,message.template_id);
 if(!finding||!subject||config?.archived||(finding.monitor_id||'legacy')!==(message.monitor_id||'legacy')||finding.config_revision!==config?.revision||workflow.purpose!==finding.purpose||subject.finding_id!==finding.id||subject.finding_revision!==finding.revision||finding.revision!==message.finding_revision||subject.revision!==message.subject_revision||subject.email!==message.recipient||config?.revision!==message.config_revision||member?.role!=='owner'||!review.identityConfirmed||!review.contactPermitted||!Model.publicUrl(review.contactSourceUrl)||subject.kind==='unresolved'||subject.kind==='person'&&!review.publicationReviewed||event.sensitive||!assessment.relevant||finding.status==='dismissed')fail('Source, recipient or workspace changed. Review this finding and prepare a new message.');
 if(finding.purpose==='court'&&!Model.courtContactAllowed(subject,review))fail('Court findings are a watch list. Confirm that this company is a client or asked to hear from your firm before preparing a message.');
 if(workflow.radar){
  if(workflow.purpose==='court'||workflow.messageMode==='alerts'||!Model.isOpportunity({assessment:parseMonitoring(finding.assessment_json)}))fail('This finding is for internal review only.');
  if(review.ownerRule){
   const grant=await radarBinding(env,workspaceId,workflow,owned,config.created_by);
   const target=workflow.radar.audience==='crm'?await crmRecipient(env,workspaceId,event.sourceUrl):null;
   if(target&&target.recipient!==message.recipient)fail('The CRM buyer for this company changed. Review the finding.');
   if(workflow.radar.writing==='personalized'&&!workflow.radar.alternatives.split('\n').includes(parseMonitoring(finding.assessment_json).writing?.intro))fail('Opening is no longer authorized.');
   if(!workflow.radar.auto||grant.pin!==parseMonitoring(config.workflow_json).radarPin||!allowedMatch(event,workflow,target)||(!target&&workflow.radar.recipient!==message.recipient)||message.template_id!==workflow.templateId)fail('The automatic rule changed. Review the finding.');
  }
 }
 if(!template||await sha256(JSON.stringify(template))!==message.template_hash)fail('The saved format changed. Prepare a new message.');
 const rendered=renderMonitoringTemplate(template,owned,subject,event,workflow,await savedWriting(finding,workflow,template));if(rendered.missingFields.length||rendered.subject!==message.subject||rendered.body!==message.body)fail('The message facts or sender changed. Prepare and review a new message.');
 const approval=globalThis.LeadIntelStrategyIntegrity.status(owned.payload?.main||{});if(!approval.current||await sha256(approval.signature||'')!==config.strategy_signature)fail('The current Strategy needs approval before message preparation or delivery.');
 const source=finding.source_id?await env.DB.prepare('SELECT * FROM intelligence_sources WHERE workspace_id=? AND id=?').bind(workspaceId,finding.source_id).first():null;
 if(finding.source_id&&(!source?.monitoring_enabled||source.revision!==finding.source_revision))fail('Monitoring source settings changed. Run monitoring and review again.');
 const configOwner=Object.fromEntries(['workspace_id','revision','enabled','workflow_json','strategy_signature','custom_sources_json','created_by'].map(k=>[k,config[k]??null]));
 const sourceOwner=source?Object.fromEntries(['id','workspace_id','revision','monitoring_enabled','canonical_url','auth_mode'].map(k=>[k,source[k]??null])):null;
 const assertions=[...scriptGuard(env,workspaceId,message.prepared_by,template),rowAssertion(env,'monitoring_findings',finding),rowAssertion(env,'monitoring_subjects',subject),rowAssertion(env,ms.table,configOwner,ms.where,ms.args),...(category?[categoryAssertion(env,category)]:[]),rowAssertion(env,'customer_workspace_state',owned.row,'workspace_id=?',[workspaceId]),...(source?[rowAssertion(env,'intelligence_sources',sourceOwner)]:[]),messageRowAssertion(env.DB,'workspace_members','workspace_id=? AND user_id=?',[workspaceId,message.approved_by||message.prepared_by],{role:'owner'})];
 return {finding,subject,config,workflow,owned,connection,assertions};
}
async function body(request){const text=await request.text();if(text.length>20000)fail('Request is too large',413);try{return JSON.parse(text);}catch{fail('Valid JSON is required',400);}}
export async function handleMonitoringInbox(request,env,scope,cors={}){
 const url=new URL(request.url),path=url.pathname.replace('/api/market-monitoring','');
 if(!/^\/(?:inbox|subjects|messages)(?:\/|$)/.test(path))return null;
 try{
 const {workspaceId,userId,role}=scope;
 if(request.method!=='GET'&&!['owner','researcher'].includes(role))fail('Workspace role is not permitted',403);
 const context={...scope};context.guard=await contactRequestGuard(request,env,context);context.writeAuthority=context.guard.writeAuthority;await context.guard();
 if(path==='/inbox/summary'&&request.method==='GET'){const [counts,monitors]=await Promise.all([findingCounts(env,workspaceId),monitorStatuses(env,workspaceId)]);return json({...counts,monitors},200,cors);}
 if(path==='/inbox'&&request.method==='GET'){
  const offset=Math.max(0,Math.min(10000,Number(url.searchParams.get('offset'))||0)),purpose=url.searchParams.get('purpose'),status=url.searchParams.get('status'),filters=[],args=[workspaceId];if(Model.PURPOSES[purpose]){filters.push('purpose=?');args.push(purpose);}if(['new','reviewed','dismissed'].includes(status)){filters.push('status=?');args.push(status);}else if(['opportunities','needs_review'].includes(status)){filters.push("status='new'",status==='needs_review'?reviewSql:opportunitySql);}const search=(url.searchParams.get('q')||'').trim().slice(0,160);if(search){filters.push("(title LIKE ? ESCAPE '\\' OR source_url LIKE ? ESCAPE '\\' OR event_json LIKE ? ESCAPE '\\')");const term='%'+search.replace(/[\\%_]/g,'\\$&')+'%';args.push(term,term,term);}
  const monitorId=url.searchParams.get('monitor_id'),categoryId=url.searchParams.get('category_id');if(monitorId){filters.push('monitor_id=?');args.push(monitorId);}if(categoryId){filters.push("(monitor_id IN (SELECT id FROM monitoring_monitors WHERE workspace_id=? AND category_id=?) OR (monitor_id='legacy' AND EXISTS(SELECT 1 FROM market_monitoring_configs WHERE workspace_id=? AND json_extract(workflow_json,'$.categoryId')=?)))");args.push(workspaceId,categoryId,workspaceId,categoryId);}
  const {results:findings=[]}=await env.DB.prepare('SELECT * FROM monitoring_findings WHERE workspace_id=?'+(filters.length?' AND '+filters.join(' AND '):'')+` ORDER BY CASE WHEN status='new' AND ${opportunitySql} THEN 0 WHEN status='new' THEN 1 ELSE 2 END,julianday(updated_at) DESC,id LIMIT 31 OFFSET ?`).bind(...args,offset).all();
  const counts=await findingCounts(env,workspaceId);const owned=await monitoringWorkspace(env,workspaceId),templates=Object.values(Library.normalize(Model.messageStudio(owned.payload).myTemplates)).filter(t=>!t.deleted).map(t=>({id:t.id,name:t.name}));
  if(role==='owner')templates.push(...(await emailScripts(env,workspaceId,userId)).map(({id,name})=>({id,name})));
  const savedConfig=await env.DB.prepare('SELECT workflow_json FROM market_monitoring_configs WHERE workspace_id=?').bind(workspaceId).first();
  const monitors=await monitorStatuses(env,workspaceId);const {results:categories=[]}=await env.DB.prepare('SELECT id,name,archived FROM monitoring_categories WHERE workspace_id=? ORDER BY name').bind(workspaceId).all();
  return json({...counts,monitors,categories,selectedTemplateId:Model.normalizeWorkflow(parseMonitoring(savedConfig?.workflow_json)).templateId,hasMore:findings.length>30,findings:findings.slice(0,30).map(f=>({...f,event:{...parseMonitoring(f.event_json),bodyText:undefined},assessment:parseMonitoring(f.assessment_json),event_json:undefined,assessment_json:undefined})),templates,role,offset,automaticDeliveryAvailable:automaticGmailDeliveryEnabled(env)},200,cors);
 }
 const detail=path.match(/^\/inbox\/([^/]+)$/);
 if(detail){const finding=await env.DB.prepare('SELECT * FROM monitoring_findings WHERE workspace_id=? AND id=?').bind(workspaceId,detail[1]).first();if(!finding)fail('Finding not found',404);
  if(request.method==='GET'){const [subjects,versions,messages]=await Promise.all([env.DB.prepare('SELECT * FROM monitoring_subjects WHERE workspace_id=? AND finding_id=? AND finding_revision=? ORDER BY rowid').bind(workspaceId,finding.id,finding.revision).all(),env.DB.prepare('SELECT revision,event_json,created_at FROM monitoring_finding_versions WHERE workspace_id=? AND finding_id=? ORDER BY revision DESC LIMIT 20').bind(workspaceId,finding.id).all(),env.DB.prepare('SELECT * FROM monitoring_messages WHERE workspace_id=? AND finding_id=? ORDER BY created_at DESC LIMIT 20').bind(workspaceId,finding.id).all()]);const findingConfig=await readMonitor(env,workspaceId,finding.monitor_id||'legacy');const workflow=Model.normalizeWorkflow(parseMonitoring(findingConfig?.workflow_json));const canApproveAutomatic=role==='owner'&&automaticGmailDeliveryEnabled(env)&&!!findingConfig?.enabled&&!findingConfig.archived&&workflow.messageMode==='automatic'&&workflow.radar?.writing!=='original'&&finding.status!=='dismissed';
   return json({canRetryWriting:mayRetry(finding,findingConfig,workflow,context)&&!messages.results.some(m=>m.finding_revision===finding.revision&&['draft','approved','sent'].includes(m.status)),canApproveAutomatic,internalOnly:!!workflow.radar&&workflow.purpose==='court',selectedTemplateId:workflow.templateId,finding:{...finding,event:parseMonitoring(finding.event_json),assessment:parseMonitoring(finding.assessment_json)},subjects:subjects.results.map(s=>({...s,review:parseMonitoring(s.review_json)})),versions:versions.results,messages:messages.results},200,cors);}
  if(request.method==='PATCH'){const input=await body(request);if(input.revision!==finding.revision||!['new','reviewed','dismissed'].includes(input.status))fail('Finding changed; reopen it before reviewing.');await messageBatch(env,context,[env.DB.prepare('UPDATE monitoring_findings SET status=? WHERE workspace_id=? AND id=?').bind(input.status,workspaceId,finding.id),...(finding.monitor_id==='legacy'&&finding.purpose==='signals'?[env.DB.prepare('UPDATE market_monitoring_alerts SET status=? WHERE workspace_id=? AND source_url=?').bind(input.status==='reviewed'?'read':input.status,workspaceId,finding.source_url)]:[]),...(input.status==='dismissed'?[env.DB.prepare("UPDATE monitoring_messages SET status='held',error_code='finding_dismissed',revision=revision+1 WHERE workspace_id=? AND finding_id=? AND status IN ('draft','approved')").bind(workspaceId,finding.id)]:[])],[rowAssertion(env,'monitoring_findings',finding)]);return json({updated:true},200,cors);}
 }
 if(role!=='owner')fail('Only the workspace owner can review contacts or approve messages',403);
 const retry=path.match(/^\/inbox\/([^/]+)\/retry-writing$/);
 if(retry&&request.method==='POST')return json(await retryDraft(env,context,retry[1],await body(request)),200,cors);
 const identityMatch=path.match(/^\/subjects\/([^/]+)\/identity$/);
 if(identityMatch&&request.method==='PATCH'){
  const input=await body(request),subject=await env.DB.prepare('SELECT * FROM monitoring_subjects WHERE workspace_id=? AND id=?').bind(workspaceId,identityMatch[1]).first();if(!subject)fail('Subject not found',404);
  const finding=await env.DB.prepare('SELECT * FROM monitoring_findings WHERE workspace_id=? AND id=?').bind(workspaceId,subject.finding_id).first(),event=parseMonitoring(finding.event_json),website=Model.publicUrl(input.website),identitySourceUrl=Model.publicUrl(input.identitySourceUrl);
  if(subject.kind!=='organization'||event.sensitive||event.access!=='read'||subject.finding_revision!==finding.revision||input.revision!==subject.revision||input.findingRevision!==finding.revision)fail('Reopen a current organization finding before reviewing its identity.');
  const name=String(input.name||subject.name).trim().slice(0,180),role=String(input.role||subject.role).trim().slice(0,100);if(!website||!identitySourceUrl||!name||input.identityConfirmed!==true)fail('Supply the official website and identity evidence, then confirm the organization.');
  const review={organizationIdentityReviewed:true,identitySourceUrl,reviewedBy:userId,reviewedAt:new Date().toISOString()};
  await messageBatch(env,context,[env.DB.prepare('UPDATE monitoring_subjects SET name=?,role=?,website=?,review_json=?,revision=revision+1 WHERE workspace_id=? AND id=?').bind(name,role,website,JSON.stringify(review),workspaceId,subject.id),env.DB.prepare("UPDATE monitoring_messages SET status='held',error_code='identity_review_changed',revision=revision+1 WHERE workspace_id=? AND subject_id=? AND status IN ('draft','approved')").bind(workspaceId,subject.id)],[rowAssertion(env,'monitoring_subjects',subject),rowAssertion(env,'monitoring_findings',finding)]);return json({updated:true,revision:subject.revision+1},200,cors);
 }
 const subjectMatch=path.match(/^\/subjects\/([^/]+)$/);
 if(subjectMatch&&request.method==='PATCH'){
  const input=await body(request),subject=await env.DB.prepare('SELECT * FROM monitoring_subjects WHERE workspace_id=? AND id=?').bind(workspaceId,subjectMatch[1]).first();if(!subject)fail('Subject not found',404);
  const finding=await env.DB.prepare('SELECT * FROM monitoring_findings WHERE workspace_id=? AND id=?').bind(workspaceId,subject.finding_id).first(),event=parseMonitoring(finding.event_json);
  if(input.revision!==subject.revision||input.findingRevision!==finding.revision||subject.finding_revision!==finding.revision)fail('Source facts changed. Reopen this finding.');
  if(finding.purpose==='court'&&parseMonitoring((await readMonitor(env,workspaceId,finding.monitor_id))?.workflow_json).radar)fail('Court monitoring is for internal review only.');
  if(subject.kind==='unresolved'||event.sensitive||event.subjects?.some(s=>s.anonymized)||event.access!=='read')fail('The source or identity needs further review; contact preparation is held.');
  const court=finding.purpose==='court',contactBasis=court?String(input.contactBasis||''):'';
  if(court&&!Model.courtContactAllowed(subject,{contactBasis}))fail(subject.kind==='organization'?'Court findings are a watch list. Confirm that this company is a client or asked to hear from your firm.':'Only companies found in court cases can be contacted. This party stays on the watch list.');
  const email=String(input.email||'').trim().toLowerCase(),source=Model.publicUrl(input.contactSourceUrl);if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||!source||input.identityConfirmed!==true||input.contactPermitted!==true||subject.kind==='person'&&input.publicationReviewed!==true)fail('Confirm the exact identity, published contact source and contact permission first.');
  const review={...parseMonitoring(subject.review_json),...(court?{contactBasis}:{}),identityConfirmed:true,contactPermitted:true,publicationReviewed:input.publicationReviewed===true,contactSourceUrl:source,reviewedBy:userId,reviewedAt:new Date().toISOString()};
  await messageBatch(env,context,[env.DB.prepare('UPDATE monitoring_subjects SET email=?,review_json=?,revision=revision+1 WHERE workspace_id=? AND id=?').bind(email,JSON.stringify(review),workspaceId,subject.id),env.DB.prepare("UPDATE monitoring_messages SET status='held',error_code='recipient_review_changed',revision=revision+1 WHERE workspace_id=? AND subject_id=? AND status IN ('draft','approved')").bind(workspaceId,subject.id)],[rowAssertion(env,'monitoring_subjects',subject),rowAssertion(env,'monitoring_findings',finding)]);return json({updated:true,revision:subject.revision+1},200,cors);
 }
 const prepare=path.match(/^\/inbox\/([^/]+)\/messages$/);
 if(prepare&&request.method==='POST'){
  const input=await body(request),subject=await env.DB.prepare('SELECT * FROM monitoring_subjects WHERE workspace_id=? AND id=? AND finding_id=?').bind(workspaceId,input.subjectId||'',prepare[1]).first();if(!subject)fail('Subject not found',404);
  const finding=await env.DB.prepare('SELECT * FROM monitoring_findings WHERE workspace_id=? AND id=?').bind(workspaceId,prepare[1]).first(),config=await readMonitor(env,workspaceId,finding.monitor_id||'legacy'),owned=await monitoringWorkspace(env,workspaceId),workflow=Model.normalizeWorkflow(parseMonitoring(config?.workflow_json)),template=await resolveFormat(env,workspaceId,userId,owned,input.templateId),event=parseMonitoring(finding.event_json);
  if(workflow.radar&&Model.radarEvidenceIssue(event,workflow))fail('Verify the event and organization before preparing a message.');
  if(workflow.radar&&workflow.purpose==='court')fail('Court monitoring is for internal review only.');
  if(workflow.messageMode==='alerts')fail('Select draft or automatic message mode in monitoring settings first.');if(!template)fail('Choose a saved personal format in Messages.');
  if(input.findingRevision!==finding.revision||input.subjectRevision!==subject.revision)fail('Finding or recipient changed. Reload before preparing.');
  const rendered=renderMonitoringTemplate(template,owned,subject,event,workflow,await savedWriting(finding,workflow,template));
  if(rendered.missingFields.length)fail('This format needs factual values: '+rendered.missingFields.join(', '));
  const message={id:'MM-'+crypto.randomUUID(),workspace_id:workspaceId,monitor_id:finding.monitor_id||'legacy',finding_id:finding.id,subject_id:subject.id,finding_revision:finding.revision,subject_revision:subject.revision,config_revision:config.revision,template_id:template.id,template_hash:await sha256(JSON.stringify(template)),workspace_version:owned.row.version,recipient:subject.email,subject:rendered.subject,body:rendered.body,status:'draft',revision:1,prepared_by:userId};
  const authority=await currentMonitoringAuthority(env,message),columns=Object.keys(message);await messageBatch(env,context,[env.DB.prepare(`INSERT INTO monitoring_messages(${columns.join(',')}) VALUES(${columns.map(()=>'?').join(',')})`).bind(...columns.map(k=>message[k]))],authority.assertions);return json({message},200,cors);
 }
 const action=path.match(/^\/messages\/([^/]+)\/(approve|cancel)$/);
 if(action&&request.method==='POST'){
  const input=await body(request),message=await env.DB.prepare('SELECT * FROM monitoring_messages WHERE workspace_id=? AND id=?').bind(workspaceId,action[1]).first();if(!message)fail('Message not found',404);if(input.revision!==message.revision)fail('Message changed. Reload before continuing.');if(!['draft','approved','held'].includes(message.status))fail('This delivery already has a transport receipt.');
  if(action[2]==='cancel'){await messageBatch(env,context,[env.DB.prepare("UPDATE monitoring_messages SET status='canceled',revision=revision+1 WHERE workspace_id=? AND id=?").bind(workspaceId,message.id)],[rowAssertion(env,'monitoring_messages',message)]);return json({updated:true},200,cors);}
  if(!automaticGmailDeliveryEnabled(env))fail('Automatic delivery is not enabled for this deployment. Your formatted draft is saved.');if(message.status!=='draft')fail('Prepare a fresh draft before approval.');const authority=await currentMonitoringAuthority(env,message);if(authority.workflow.messageMode!=='automatic'||!authority.config.enabled||!authority.connection)fail('Enable reviewed automatic messages and connect Gmail before approving delivery.');
  await messageBatch(env,context,[env.DB.prepare("UPDATE monitoring_messages SET status='approved',approved_by=?,approved_at=?,connection_hash=?,revision=revision+1 WHERE workspace_id=? AND id=?").bind(userId,new Date().toISOString(),await monitoringConnectionHash(authority.connection),workspaceId,message.id)],[...authority.assertions,rowAssertion(env,'monitoring_messages',message),rowAssertion(env,'gmail_connections',authority.connection,'workspace_id=?',[workspaceId])]);return json({approved:true},200,cors);
 }
 fail('Monitoring inbox route not found',404);
 }catch(cause){return json({error:String(cause.message||'Monitoring inbox failed').slice(0,500)},cause.status||(/MESSAGE_|malformed JSON/.test(cause.message)?409:500),cors);}
}

// An owner may bind one permitted business mailbox to one named monitor.
// The server pins the sender and template at activation. A changed pin fails
// closed. No auto approval for people, case parties, tenders or indexed pages.
function allowedBusiness(r){
 if(r.audience==='crm')return true;
 if(!r.organization||!r.permissionUrl||!r.permissionUrl.startsWith('https://')||!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(r.recipient))return false;
 return sameDomain(r.permissionUrl,r.recipient);
}
function sameDomain(url,email){
 try{return new URL(url).hostname.toLowerCase().replace(/^www\./,'')===email.split('@')[1];}catch{return false;}
}
const senderFacts=owned=>{
 const studio=Model.messageStudio(owned.payload);
 return {sender:studio.essentials?.sender||'',company:studio.essentials?.company||owned.payload.main?.profile?.companyName||'',offer:studio.essentials?.offer||''};
};
export async function radarBinding(env,workspaceId,workflow,owned,userId){
 const r=workflow.radar,template=await resolveFormat(env,workspaceId,userId,owned,workflow.templateId);
 if(r.writing==='original'||r.writing==='personalized'&&!r.alternatives||!allowedBusiness(r)||!['hiring','custom'].includes(workflow.purpose)||workflow.readMode!=='page'||workflow.messageMode!=='automatic'||!template||!workflow.queryTerms.length)fail('Choose a public organization page, matching terms, permitted business email, contact source and personal format.');
 if(!automaticGmailDeliveryEnabled(env))fail('Automatic Gmail delivery is unavailable. Use reviewed drafts.');
 const connection=await env.DB.prepare("SELECT * FROM gmail_connections WHERE workspace_id=? AND status='connected'").bind(workspaceId).first();
 if(!connection||connection.user_id!==userId)fail('Connect the owner’s Gmail account before enabling this rule.');
 const pin=await sha256(JSON.stringify([userId,template,senderFacts(owned),await monitoringConnectionHash(connection),...(r.audience==='crm'?['audience:crm']:[]),...(template.id.startsWith('personal-')||r.writing!=='fixed'?[Model.messageStudio(owned.payload).essentials,owned.payload.main?.website,r.alternatives,r.offer]:[])]));
 return {pin,connection,template};
}
// target: the CRM recipient resolved for an audience 'crm' rule. The page,
// the organization's website and the recipient must all share one domain.
function allowedMatch(event,workflow,target=null){
 const r=workflow.radar,org=event.subjects[0],crm=r.audience==='crm',recipient=crm?target?.recipient||'':r.recipient;
 return !Model.radarEvidenceIssue(event,workflow)&&event.access==='read'&&event.reference&&event.subjects.length===1&&org.kind==='organization'&&!org.anonymized&&
  (crm?Boolean(recipient):org.name.toLowerCase()===r.organization.toLowerCase())&&sameDomain(event.sourceUrl,recipient)&&
  event.sourceUrl.startsWith('https://')&&(!org.website||sameDomain(org.website,recipient))&&
  !event.fields.caseNumber&&!event.fields.tenderId&&!event.sensitive&&
  !/claimant|defendant|respondent|court notice|court hearing|prasītājs|atbildētājs|tiesas sēde|krimināl|plaintiff/i.test(event.bodyText)&&
  [event.title,event.reference,event.fields.jobRole].every(v=>!/(?:https?:|www\.|@|[<>{}\r\n]|\p{Cf})/iu.test(v||''));
}
function mayRetry(finding,config,workflow,context){
 const a=parseMonitoring(finding?.assessment_json),r=workflow.radar;
 return Boolean(context.role==='owner'&&config?.created_by===context.userId&&config.enabled&&!config.archived&&
  finding.monitor_id===config.id&&config.revision===finding.config_revision&&finding.status!=='dismissed'&&
  r&&!r.auto&&workflow.messageMode==='draft'&&workflow.purpose!=='court'&&workflow.purpose===finding.purpose&&
  ['personalized','original'].includes(r.writing)&&!a.baseline&&a.writingError&&!a.writing&&!a.draftPreview&&
  !a.writingRetry&&Model.isOpportunity({assessment:a}));
}

// One explicit, review-only attempt from a persisted finding. It never acquires
// the source scanner, advances its cursor, changes a subject or queues email.
async function retryDraft(env,context,id,input){
 const {workspaceId,userId}=context;
 const finding=await env.DB.prepare('SELECT * FROM monitoring_findings WHERE workspace_id=? AND id=?').bind(workspaceId,id).first();
 if(!finding)fail('Finding not found',404);
 const monitorId=finding.monitor_id,config=await readMonitor(env,workspaceId,monitorId);
 const saved=parseMonitoring(config?.workflow_json),workflow=Model.normalizeWorkflow(saved);
 if(input.confirmWriting!==true||input.revision!==finding.revision||input.configRevision!==finding.config_revision||
    !mayRetry(finding,config,workflow,context))fail('Reopen this opportunity. Draft retry is unavailable.');
 if(config.lease_id&&Date.parse(config.lease_expires_at)>Date.now())fail('A source check is running. Reopen the finding after it finishes.');
 const event=parseMonitoring(finding.event_json),a=parseMonitoring(finding.assessment_json);
 const current=()=>Model.radarPreview(event,{workflow,minimumScore:config.minimum_score}).meetsThreshold;
 if(!current()||event.subjects?.length!==1||event.subjects[0].kind!=='organization')fail('The saved evidence needs review.');
 const owned=await monitoringWorkspace(env,workspaceId);
 const approval=globalThis.LeadIntelStrategyIntegrity.status(owned.payload.main);
 if(!approval.current||await sha256(approval.signature||'')!==config.strategy_signature)fail('Review Strategy before retrying.');
 const category=await categoryAuthority(env,workspaceId,workflow);
 const template=await resolveFormat(env,workspaceId,userId,owned,workflow.templateId);
 if(!template||!a.formatHash||a.formatHash!==saved.writingHash||await sha256(JSON.stringify(template))!==a.formatHash)
  fail('The template changed. Review the monitor.');
 const runId='MON-'+crypto.randomUUID();
 const pins=()=>[
  rowAssertion(env,'monitoring_findings',finding),rowAssertion(env,'monitoring_monitors',config),
  rowAssertion(env,'customer_workspace_state',owned.row,'workspace_id=?',[workspaceId]),
  ...scriptGuard(env,workspaceId,userId,template),...(category?[categoryAssertion(env,category)]:[]),
  ...(finding.source_id?[messageRowAssertion(env.DB,'intelligence_sources','workspace_id=? AND id=?',[workspaceId,finding.source_id],{revision:finding.source_revision,monitoring_enabled:1})]:[]),
  messageRowAssertion(env.DB,'monitoring_messages','workspace_id=? AND finding_id=? AND finding_revision=? AND status IN (\'draft\',\'approved\',\'sent\')',[workspaceId,id,finding.revision],null)
 ];
 const assertFresh=async()=>{
  await context.guard();
  if(!current())fail('The saved evidence expired.');
 };
 const update=(value,condition='',params=[])=>env.DB.prepare('UPDATE monitoring_findings SET assessment_json=? WHERE workspace_id=? AND id=?'+condition)
  .bind(value,workspaceId,id,...params);
 let claimed=false;
 const reserveRetry=async(predicate,args,micros)=>{
  await assertFresh();
  // Reserve funds and mark the exact revision in one transaction. A lost
  // response, a second tab or an interrupted worker cannot buy a second retry.
  const snapshot=JSON.stringify({writingOnly:1,writingCalls:1,writingMicros:micros});
  const claim=JSON.stringify({...a,writingRetry:runId});
  const result=await messageBatch(env,context,[
   env.DB.prepare(`INSERT INTO market_monitoring_runs(id,workspace_id,monitor_id,trigger_type,research_depth,status,snapshot_json,completed_at,error_message)
    SELECT ?,?,?,'manual',?,'partial',?,CURRENT_TIMESTAMP,'draft_retry_unconfirmed' WHERE ${predicate}`)
    .bind(runId,workspaceId,monitorId,config.research_depth,snapshot,...args),
   update(claim,' AND EXISTS(SELECT 1 FROM market_monitoring_runs WHERE workspace_id=? AND monitor_id=? AND id=?)',[workspaceId,monitorId,runId])
  ],pins());
  if(!changed(result.at(-1)))return false;
  finding.assessment_json=claim;
  claimed=true;
  return true;
 };
 let result;
 try{
  result=await writeMatch(env,{runId,monitorId,workspaceId,creator:userId,owned,workflow,assertFresh,reserveRetry},event,template);
 }catch(error){
  if(!claimed)throw error;
  result={error:'AI writing failed. Review the opportunity manually.'};
 }
 if(!claimed)fail(result.error||'Writing is unavailable.');
 await assertFresh();
 const next={...a,writingRetry:runId,gaps:(a.gaps||[]).filter(g=>g!==a.writingError)};
 delete next.writingError;
 if(result.error){next.writingError=result.error;next.gaps.push(result.error);}
 else{
  next.writing=result;
  const rendered=renderMonitoringTemplate(template,owned,event.subjects[0],event,workflow,result);
  if(rendered.missingFields.length)next.gaps.push('Missing template fields: '+rendered.missingFields.join(', '));
  else{next.draftPreview={subject:rendered.subject,body:rendered.body};next.gaps.push('Review the draft and contact permission before delivery');}
 }
 await messageBatch(env,context,[
  update(JSON.stringify(next)),
  env.DB.prepare('UPDATE market_monitoring_runs SET status=?,error_message=?,completed_at=CURRENT_TIMESTAMP WHERE workspace_id=? AND monitor_id=? AND id=?')
   .bind(next.draftPreview?'completed':'partial',next.draftPreview?null:'draft_retry_needs_review',workspaceId,monitorId,runId)
 ],pins());
 return {ready:Boolean(next.draftPreview),assessment:next};
}

async function savedWriting(finding,workflow,template){
 if(template.id==='radar-original'&&workflow.templateId!==template.id)fail('Select a personal format.');
 if(!workflow.radar||workflow.radar.writing==='fixed'||template.id!==workflow.templateId)return;
 const a=parseMonitoring(finding.assessment_json);
 if(!a.writing||a.formatHash!==await sha256(JSON.stringify(template)))fail('The AI draft or its format is unavailable. Review the finding.');
 return a.writing;
}
async function planRadarMessage(env,context,event,assessment,previous){
 const {workflow,owned,creator,enabled,scheduled}=context,rule=workflow.radar;
 if(!assessment.meetsThreshold||workflow.messageMode==='alerts'||workflow.purpose==='court')return null;
 const template=await resolveFormat(env,context.workspaceId,creator,owned,workflow.templateId),subject=event.subjects[0];
 if(!template||event.subjects.length!==1||subject.kind!=='organization'){
  assessment.gaps.push('Select a personal format and verify a single organization in the inbox');return null;
 }
 if(rule.writing!=='fixed'){
  const config=await readMonitor(env,context.workspaceId,context.monitorId);
  if(parseMonitoring(config?.workflow_json).writingHash!==await sha256(JSON.stringify(template))){
   assessment.gaps.push('Template changed. Review and re-enable AI writing.');return null;
  }
  const prior=parseMonitoring(previous?.assessment_json);
  assessment.formatHash=await sha256(JSON.stringify(template));
  if(previous){
   if(previous.config_revision===context.configRevision&&prior.formatHash===assessment.formatHash&&context.unchanged )assessment.writing=prior.writing;
   if(!assessment.writing){assessment.writingError=prior.writingError;assessment.gaps.push(prior.writingError||'Changed event or format. Review manually.');return null;}
  }else if(scheduled&&enabled){
   let result;
   try{result=await writeMatch(env,context,event,template);}catch{result={error:'AI writing failed. Check your provider and selected skills. Delivery held.'};}
   await context.assertFresh();
   if(result.error){assessment.writingError=result.error;assessment.gaps.push(result.error);return null;}
   const latest=await resolveFormat(env,context.workspaceId,creator,owned,workflow.templateId);
   if(!latest||await sha256(JSON.stringify(latest))!==assessment.formatHash){assessment.gaps.push('Template changed during writing. Review manually.');return null;}
   assessment.writing=result;
  }else{assessment.gaps.push('AI writing runs only on scheduled new matches.');return null;}
 }
 const rendered=renderMonitoringTemplate(template,owned,subject,event,workflow,assessment.writing);
 if(rendered.missingFields.length){assessment.gaps.push('Missing template fields: '+rendered.missingFields.join(', '));return null;}
 assessment.draftPreview={subject:rendered.subject,body:rendered.body};
 let target=null;
 if(rule.audience==='crm'){
  target=await crmRecipient(env,context.workspaceId,event.sourceUrl);
  if(!target.recipient){assessment.gaps.push(target.gap);return null;}
  assessment.suggestedRecipient={email:target.recipient,name:target.contact.name||'',company:target.company.company_name,source:'crm'};
 }
 if(!rule.auto||!enabled||!scheduled||previous||!allowedMatch(event,workflow,target)){
  assessment.gaps.push('Review the draft and contact permission before delivery');return null;
 }
 const {workspaceId,monitorId}=context;
 const row=await readMonitor(env,workspaceId,monitorId);
 const pin=parseMonitoring(row?.workflow_json).radarPin;
 let authority;
 try{authority=await radarBinding(env,workspaceId,workflow,owned,creator);}
 catch{assessment.gaps.push('Review the automatic rule and mailbox');return null;}
 if(!pin||authority.pin!==pin||JSON.stringify(authority.template)!==JSON.stringify(template)){assessment.gaps.push('Format, mailbox or sender changed. Reapprove the monitor.');return null;}
 assessment.contactReadiness='owner_rule';
 return {...authority,rendered,recipient:target?target.recipient:rule.recipient,permissionUrl:target?event.sourceUrl:rule.permissionUrl};
}
