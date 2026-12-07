(function(root){
  'use strict';
  const Outreach=root.LeadIntelOutreach||(typeof module!=='undefined'&&module.exports?require('./outreach-engine.js'):null);
  const MAIN='leadintel_customer_v2_state',DISCOVERY='leadintel_customer_v2_discovery',OUTREACH='leadintel_customer_v2_outreach',DELIVERY='leadintel_customer_v2_delivery';
  const q=id=>document.getElementById(id);
  function read(key){try{return JSON.parse(localStorage.getItem(key)||'{}');}catch{return {};}}
  function write(key,value){localStorage.setItem(key,JSON.stringify(value));}
  function toast(message){const el=q('toast');if(!el)return;el.textContent=message;el.classList.add('show');clearTimeout(toast.t);toast.t=setTimeout(()=>el.classList.remove('show'),3000);}
  function bridge(){return root.LeadIntelServerBridge;}
  function buildProviderSendRequest(pkg,recipient,idempotencyKey){const message=Outreach?.buildApprovedSendPayload?.(pkg,recipient);if(!message||!Outreach?.approvalCurrent?.(pkg)||!pkg.approvalAuthority?.recipient)return null;return {source_authority:pkg.approvalAuthority.sourceAuthority||null,recipientSnapshot:{...pkg.approvalAuthority.recipient,companyDomain:pkg.domain,company:pkg.company},reviewedApprovedAt:pkg.approvedAt,domain:pkg.domain,recipient:message.recipient,subject:message.subject,body:message.textBody,textBody:message.textBody,htmlBody:message.htmlBody,idempotencyKey};}
  function selectedDomain(){return read(DELIVERY).selectedDomain||q('delivery-company-select')?.value||'';}
  function approvedPackages(){const state=Outreach.normalizeOutreachState(read(OUTREACH));return root.LeadIntelDelivery?.approvedDeliveryPackages?.(state,read(MAIN))||[];}
  function approvedRecipient(pkg){return Outreach?.approvedRecipient?.(pkg)||'';}
  function approvedPackage(){const key=read(DELIVERY).selectedPackageKey;const rows=approvedPackages();if(key)return rows.find(item=>root.LeadIntelDelivery?.packageKey?.(item)===key)||null;const matches=rows.filter(item=>item.domain===selectedDomain());return matches.length===1?matches[0]:null;}
  async function deterministicKey(pkg,recipient,provider='gmail'){const selected=provider==='microsoft'?'microsoft':'gmail';const raw=`${selected}|${pkg?.domain||''}|${pkg?.approvedAt||''}|${String(recipient||'').trim().toLowerCase()}|${pkg?.approvalAuthority?.contextKey||''}`;const bytes=new TextEncoder().encode(raw);const digest=await crypto.subtle.digest('SHA-256',bytes);return `${selected}-${Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('')}`;}
  function updatePipeline(domain,target){const state=LeadIntelDiscovery.normalizeDiscoveryState(read(DISCOVERY));const item=state.pipeline.find(row=>row.domain===domain);if(!item)return;const stages=LeadIntelDiscovery.CRM_STAGES;const terminal=new Set(['Won','Lost']);if(!terminal.has(item.stage)&&(terminal.has(target)||stages.indexOf(target)>stages.indexOf(item.stage)))item.stage=target;item.updatedAt=new Date().toISOString();write(DISCOVERY,state);}
  function recordSyncedReplies(replies){let state=LeadIntelDelivery.normalizeDeliveryState(read(DELIVERY));let changed=0;for(const reply of replies||[]){const domain=reply.domain;if(!domain||!reply.bodyText||reply.bounce)continue;const result=LeadIntelDelivery.recordReply(state,{domain,recipientEmail:reply.senderEmail,threadId:reply.gmailThreadId},reply.bodyText,reply.receivedAt);if(result.error)continue;state=result.state;updatePipeline(domain,LeadIntelDelivery.recommendedPipelineStage(result.record));changed++;}if(changed)write(DELIVERY,state);return changed;}
  let connectorPresentation=null;
  function inject(){
    const card=document.querySelector('#step-7 .connector-card');if(!card||q('production-gmail-controls'))return;
    connectorPresentation={badge:document.querySelector('#step-7 .connector-badge')?.innerHTML,note:document.querySelector('#step-7 .warning-note')?.innerHTML};
    card.insertAdjacentHTML('beforeend','<div class="production-gmail-controls" id="production-gmail-controls"><div class="production-mail-provider"><span class="production-gmail-status" id="production-gmail-status" role="status">Checking Gmail connection…</span><button class="secondary-btn small" id="retry-gmail-status" type="button" hidden>Retry Gmail connection check</button><button class="secondary-btn small" id="connect-gmail" type="button">Connect Gmail</button><button class="primary-btn small" id="send-with-gmail" type="button" hidden>Send with Gmail</button><button class="secondary-btn small" id="sync-gmail-replies" type="button" hidden>Sync replies</button><button class="text-btn" id="disconnect-gmail" type="button" hidden>Disconnect Gmail</button></div><div class="production-mail-provider"><span class="production-gmail-status" id="production-microsoft-status" role="status">Checking Microsoft mail connection…</span><button class="secondary-btn small" id="retry-microsoft-mail-status" type="button" hidden>Retry Microsoft connection check</button><button class="secondary-btn small" id="connect-microsoft-mail" type="button">Connect Microsoft mail</button><button class="primary-btn small" id="send-with-microsoft" type="button" hidden>Send with Microsoft</button><button class="text-btn" id="disconnect-microsoft-mail" type="button" hidden>Disconnect Microsoft</button></div></div>');
    q('retry-gmail-status')?.addEventListener('click',()=>bridge()?.refreshGmailStatus?.());q('retry-microsoft-mail-status')?.addEventListener('click',()=>bridge()?.refreshMicrosoftMailStatus?.());
    q('sync-gmail-replies')?.insertAdjacentHTML?.('afterend','<button class="secondary-btn small" id="retry-gmail-reply-save" type="button" hidden>Retry reply save</button>');q('retry-gmail-reply-save')?.addEventListener('click',()=>saveSyncedReplies());
    q('connect-gmail')?.addEventListener('click',()=>bridge()?.connectGmail());q('connect-microsoft-mail')?.addEventListener('click',()=>bridge()?.connectMicrosoftMail());q('disconnect-gmail')?.addEventListener('click',()=>disconnect('gmail'));q('disconnect-microsoft-mail')?.addEventListener('click',()=>disconnect('microsoft'));q('send-with-gmail')?.addEventListener('click',()=>send('gmail'));q('send-with-microsoft')?.addEventListener('click',()=>send('microsoft'));q('sync-gmail-replies')?.addEventListener('click',sync);
  }
  function render(){
    inject();const b=bridge();if(!q('production-gmail-controls'))return;
    const authenticated=Boolean(b?.session?.authenticated),workspaceLoading=b?.ready===false,gmail=b?.gmail||{},microsoft=b?.microsoftMail||{},blocked=workspaceLoading||Boolean(b?.conflict||b?.resolvingSync);
    const sendBusy=Boolean(activeSend?.current());
    for(const [provider,connection] of [['gmail',gmail],['microsoft',microsoft]]){
      const isMicrosoft=provider==='microsoft',label=isMicrosoft?'Microsoft mail':'Gmail',checking=workspaceLoading||authenticated&&Boolean(connection.loading),unavailable=Boolean(connection.error),connected=authenticated&&!checking&&!unavailable&&Boolean(connection.connected);
      const status=q(isMicrosoft?'production-microsoft-status':'production-gmail-status'),connect=q(isMicrosoft?'connect-microsoft-mail':'connect-gmail'),send=q(isMicrosoft?'send-with-microsoft':'send-with-gmail'),disconnect=q(isMicrosoft?'disconnect-microsoft-mail':'disconnect-gmail'),retry=q(isMicrosoft?'retry-microsoft-mail-status':'retry-gmail-status');
      status.textContent=checking?`Checking ${label} connection…`:!authenticated?(isMicrosoft?'Sign in to connect Microsoft mail':'Local mode · Gmail Compose fallback available'):unavailable?`${label} connection check failed · Retry`:connected?`${isMicrosoft?'Microsoft':'Gmail'} · ${connection.email}`:!connection.configured?`${label} is not configured`:`${label} not connected`;
      status.dataset.state=checking?'loading':!authenticated?'local':unavailable?'error':connected?'connected':connection.configured?'disconnected':'not-configured';status.setAttribute('aria-busy',String(checking));
      connect.hidden=!authenticated||checking||unavailable||connected||!connection.configured;send.hidden=!connected;disconnect.hidden=!connected||connection.role!=='owner';retry.hidden=!authenticated||checking||!unavailable;
      const pkg=approvedPackage(),recipient=approvedRecipient(pkg);
      send.disabled=sendBusy||blocked||!pkg||!recipient||!Outreach?.approvalCurrent?.(pkg)||String(q("delivery-recipient")?.value||"").trim().toLowerCase()!==recipient;send.textContent=sendBusy?'Sending…':isMicrosoft?'Send with Microsoft':'Send with Gmail';
      if(!isMicrosoft)q('sync-gmail-replies').hidden=!connected;
    }
    const connected=authenticated&&!workspaceLoading&&(gmail.connected&&!gmail.loading&&!gmail.error||microsoft.connected&&!microsoft.loading&&!microsoft.error),badge=document.querySelector('#step-7 .connector-badge'),note=document.querySelector('#step-7 .warning-note');
    if(badge)badge.innerHTML=connected?`<i></i> ${gmail.connected&&microsoft.connected?'Gmail + Microsoft':microsoft.connected?'Microsoft Graph':'Gmail API'} · Human-approved send`:connectorPresentation?.badge||'';
    if(note)note.innerHTML=connected?'<strong>Your connected mailbox is protected.</strong><br>Refresh tokens remain encrypted on the LeadIntel Worker. Manual sends require confirmation. Automatic Gmail delivery requires activation and approved queued messages. Microsoft access is send-only and cannot read your inbox.':connectorPresentation?.note||'';
    const recovery=replySaveRecovery(),saving=Boolean(mailboxOperations.get('reply-save')?.current()),syncButton=q('sync-gmail-replies');if(syncButton){const syncing=Boolean(mailboxOperations.get('sync')?.current());syncButton.disabled=syncing||saving||blocked||Boolean(recovery);syncButton.textContent=syncing?'Syncing…':'Sync replies';}
    const retryReply=q('retry-gmail-reply-save');if(retryReply){retryReply.hidden=!recovery;retryReply.disabled=saving||blocked;retryReply.textContent=saving?'Saving replies…':'Retry reply save';}
  }
  let activeSend=null;
  function captureMailboxAuthority(provider){
    const b=bridge(),workspace=b?.workspace?.id,user=b?.session?.user?.id,role=b?.workspace?.role,account=localStorage.getItem('leadintel_account_context_v1'),cache=root.LeadIntelAccountCache,connection=provider==='microsoft'?b?.microsoftMail:b?.gmail,mailbox=JSON.stringify(connection);
    const accountCurrent=()=>Boolean(workspace&&user&&b&&bridge()===b&&b.ready!==false&&b.session?.authenticated&&b.workspace?.id===workspace&&b.session?.user?.id===user&&b.workspace?.role===role&&!b.conflict&&!b.resolvingSync&&cache===root.LeadIntelAccountCache&&(!cache?.current||cache.current())&&localStorage.getItem('leadintel_account_context_v1')===account);
    const current=()=>accountCurrent()&&connection===(provider==='microsoft'?b.microsoftMail:b.gmail)&&connection?.connected&&JSON.stringify(connection)===mailbox;
    return {bridge:b,workspace,user,connection,current,accountCurrent};
  }
  function captureSendAuthority(pkg,recipient,provider,{delivery=false,quality=null,ticket=null}={}){
    const mailboxAuthority=captureMailboxAuthority(provider),{bridge:b,workspace,user,connection}=mailboxAuthority,selection=delivery?JSON.stringify([selectedDomain(),read(DELIVERY).selectedPackageKey,q('delivery-recipient')?.value]):null;
    const original=JSON.stringify([pkg.domain,pkg.selectedPersonId,pkg.approvedAt,pkg.approvalAuthority,buildProviderSendRequest(pkg,recipient,'')]);
    const source=()=>{const main=read(MAIN);return JSON.stringify([main.profile,main.brandIdentity,main.answers,main.answerStatus,main.eventCampaigns,read(OUTREACH).messageStudio,read('leadintel_customer_v2_discovery_meta').scriptBuyer]);},sourceKey=source();
    const accountCurrent=mailboxAuthority.current;
    const current=({afterRecord=false}={})=>{if(!accountCurrent()||source()!==sourceKey||!afterRecord&&quality&&!quality.current(ticket)||delivery&&selection!==JSON.stringify([selectedDomain(),read(DELIVERY).selectedPackageKey,q('delivery-recipient')?.value]))return false;const latest=approvedPackages().find(row=>row.domain===pkg.domain&&row.selectedPersonId===pkg.selectedPersonId&&row.approvedAt===pkg.approvedAt);return Boolean(latest&&Outreach.approvalCurrent(latest)&&original===JSON.stringify([latest.domain,latest.selectedPersonId,latest.approvedAt,latest.approvalAuthority,buildProviderSendRequest(latest,recipient,'')]));};
    return {bridge:b,workspace,user,connection,provider,accountCurrent,current};
  }
  function matchingSentReceipt(result,payload,provider){
    const message=result?.message;if(!message||typeof message!=='object'||Array.isArray(message)||message.status!=='sent'||typeof message.id!=='string'||!message.id.trim()||typeof message.sent_at!=='string'||!Number.isFinite(Date.parse(message.sent_at))||root.LeadIntelDelivery?.normalizeEmail(message.recipient)!==payload.recipient||String(message.domain||'').toLowerCase().replace(/^www\./,'')!==String(payload.domain||'').toLowerCase().replace(/^www\./,'')||message.subject!==payload.subject)return false;
    return provider==='microsoft'?message.provider==='microsoft'&&message.provider_status==='accepted':(!message.provider||message.provider==='gmail')&&typeof message.gmail_message_id==='string'&&Boolean(message.gmail_message_id.trim());
  }
  function confirmedWarning(provider,recipient,extra=''){return {ok:true,providerConfirmed:true,crmSynced:false,syncWarning:true,provider,recipient,warning:'Provider confirmed the send. Review Delivery in the original workspace before recording it. Do not resend.'+(extra?' '+extra:'')};}
  function deliveryTrace(action){let op;try{op=root.LeadIntelReliabilityTrace?.begin(action);}catch{}return {checkpoint(phase,outcome){try{op?.checkpoint(phase,outcome);}catch{}},finish(outcome){try{op?.finish(outcome);}catch{}}};}
  async function submitApproved(pkg,email,provider,options={}){
    if((read(DELIVERY).pendingSync||[]).some(entry=>entry.deferredSend&&entry.workspaceId===bridge()?.workspace?.id&&entry.userId===bridge()?.session?.user?.id&&entry.domain===pkg.domain&&entry.activity?.metadata?.delivery_record?.record?.recipientEmail===String(email||'').toLowerCase()))return {ok:false,error:'A manual send record is awaiting CRM confirmation. Open Delivery and retry its saved record before another send.'};
    const trace=deliveryTrace('delivery_send');try{const result=await submitApprovedOperation(pkg,email,provider,{...options,trace});trace.finish(result.duplicateHold?'duplicate_hold':result.providerConfirmed?(result.syncWarning?'partial':'pass'):result.submissionUncertain?'uncertain':result.cancelled?'canceled':result.stale?'stale':'blocked');return result;}catch(error){trace.finish('fail');throw error;}
  }
  async function submitApprovedOperation(pkg,email,provider,{delivery=false,quality=null,ticket=null,trace=deliveryTrace('delivery_send')}={}){
    const authority=captureSendAuthority(pkg,email,provider,{delivery,quality,ticket});
    const prior=root.LeadIntelDelivery?.readSubmissionReceipt?.(sessionStorage,authority.workspace,authority.user,pkg,email);if(prior)return prior.status==='sent'?{...confirmedWarning(prior.provider||provider,email),duplicateHold:true}:{ok:false,submissionUncertain:true,duplicateHold:true,error:'Delivery is unconfirmed. Check your mailbox Sent folder and reconcile the original submission before another send.'};
    if(!authority.current())return {ok:false,stale:true,error:'Delivery context changed. Review the approved recipient and message before retrying.'};
    if(activeSend?.current())return {ok:false,error:'An email send is already in progress.'};
    const operation={...authority};activeSend=operation;
    const b=authority.bridge,label=provider==='microsoft'?'Microsoft':'Gmail',button=delivery?q(provider==='microsoft'?'send-with-microsoft':'send-with-gmail'):null;
    let dispatched=false,confirmedResult=null,requestTimer=null;
    if(button){button.disabled=true;button.textContent='Sending…';}
    try{
      const preview=buildProviderSendRequest(pkg,email,'');if(!preview?.textBody?.trim()||!preview.subject?.trim())return {ok:false,error:'An unchanged approved email for this exact recipient is required.'};
      trace.checkpoint('request','pending');
      const question=`From: ${authority.connection.email||label}\nTo: ${email}\nWhen: Now\nSubject: ${preview.subject}\n\n${preview.textBody}\n\nThis confirms this email only. Automatic follow-ups require separate activation.`;
      if(!(await (root.LeadIntelDialogs?.confirm(question,{title:'Review and send email',action:'Send email'})??false)))return {ok:false,cancelled:true};
      if(activeSend!==operation||!authority.current())return {ok:false,stale:true,error:'Delivery context changed during confirmation. Review the saved recipient and approved message before retrying.'};
      const key=await deterministicKey(pkg,email,provider);if(activeSend!==operation||!authority.current())return {ok:false,stale:true,error:'Delivery context changed before submission. Review and retry.'};
      const payload=buildProviderSendRequest(pkg,email,key),action=provider==='microsoft'?b.sendMicrosoftMail:b.sendGmail;if(!payload||typeof action!=='function')return {ok:false,error:'Connected mail delivery is unavailable.'};
      const saveReceipt=receipt=>root.LeadIntelDelivery.saveSubmissionReceipt(sessionStorage,authority.workspace,authority.user,pkg,email,{key,provider,...receipt});
      saveReceipt({status:'unconfirmed',at:new Date().toISOString()});
      trace.checkpoint('provider','pending');dispatched=true;
      const deadline=new Promise((_,reject)=>{requestTimer=setTimeout(()=>reject(Error('Delivery is unconfirmed. Check your mailbox Sent folder before another send; this request will not be submitted again.')),60000);});
      const result=await Promise.race([action.call(b,payload),deadline]);clearTimeout(requestTimer);requestTimer=null;
      if(!result?.ok&&(result?.submission_not_attempted===true||result?.delivery_rejected===true))saveReceipt({status:'failed',at:new Date().toISOString()});
      if(!result?.ok)return {ok:false,submissionUncertain:!(result?.submission_not_attempted===true||result?.delivery_rejected===true),error:result?.code==='CRM_COMPANY_SUPPRESSED'?'Suppressed companies cannot receive normal outreach':result?.error||'The sending provider rejected the request.'};
      if(!matchingSentReceipt(result,payload,provider))return {ok:false,submissionUncertain:true,error:'Delivery is unconfirmed. Check your mailbox Sent folder before another send; this request will not be submitted again.'};
      trace.checkpoint('provider','pass');confirmedResult=result;
      // Preserve verified proof in the original account's scoped journal; CRM writes still require current authority.
      saveReceipt({status:'sent',at:result.message.sent_at,threadId:result.message.gmail_thread_id||'',providerMessageId:result.message.gmail_message_id||result.message.id,crmActivityId:result.crm_activity_id||''});
      if(activeSend!==operation||!authority.current())return confirmedWarning(provider,email);
      trace.checkpoint('persistence','pending');let recorded=null,syncResult=null;
      if(delivery){
        if(root.LeadIntelDeliveryUI?.confirmSent)recorded=await root.LeadIntelDeliveryUI.confirmSent({deliveryChannel:provider,submissionKey:key,sentAt:result.message.sent_at,threadId:result.message.gmail_thread_id,providerMessageId:result.message.gmail_message_id||result.message.id,crmActivityId:result.crm_activity_id||''});else {q('confirm-delivery-sent')?.click();recorded={ok:false};}
      }else{
        const d=root.LeadIntelDelivery,record=d.confirmSend(d.normalizeDeliveryState(read(DELIVERY)),pkg,email,result.message.sent_at||new Date().toISOString(),{deliveryChannel:provider,threadId:result.message.gmail_thread_id,providerMessageId:result.message.gmail_message_id||result.message.id});
        if(record.error)return confirmedWarning(provider,email,record.error);
        write(DELIVERY,record.state);updatePipeline(pkg.domain,'Contacted');
        const state=Outreach.normalizeOutreachState(read(OUTREACH)),contacted=[...state.items,...Object.values(state.buyerDrafts||{})].find(row=>row.domain===pkg.domain&&row.selectedPersonId===pkg.selectedPersonId&&row.approvedAt===pkg.approvedAt);if(contacted){contacted.contactedAt=contacted.contactedAt||record.record.sentAt;write(OUTREACH,state);}
      }
      if(activeSend!==operation||!authority.current({afterRecord:true}))return confirmedWarning(provider,email);
      syncResult=await b.saveNow?.();
      if(activeSend!==operation||!authority.current({afterRecord:true}))return confirmedWarning(provider,email);
      trace.checkpoint('persistence',result.sync_warning||recorded?.ok===false||!syncResult?.saved?'partial':'pass');
      if(!delivery)root.dispatchEvent(new root.CustomEvent('leadintel:outreach-sent',{detail:{domain:pkg.domain,recipient:email,provider}}));
      return {ok:true,providerConfirmed:true,duplicate:Boolean(result.duplicate),provider,recipient:email,crmSynced:!result.sync_warning&&recorded?.ok!==false&&Boolean(syncResult?.saved),syncWarning:Boolean(result.sync_warning||recorded?.ok===false||!syncResult?.saved)};
    }catch(error){if(confirmedResult)return confirmedWarning(provider,email,String(error?.message||error));return {ok:false,submissionUncertain:dispatched,error:dispatched?'Delivery is unconfirmed. Check your mailbox Sent folder before another send; this request will not be submitted again. '+String(error?.message||error):String(error?.message||error)};}
    finally{clearTimeout(requestTimer);if(activeSend===operation){activeSend=null;render();}}
  }
  async function send(provider='gmail'){
    const quality=root.LeadIntelPageQuality,ticket=quality?.capture('delivery','send');if(quality&&!ticket){toast(quality.getReport('delivery').message);return {ok:false,error:'Review Delivery first.'};}
    const selected=provider==='microsoft'?'microsoft':'gmail',b=bridge(),connection=selected==='microsoft'?b?.microsoftMail:b?.gmail,pkg=approvedPackage(),recipient=root.LeadIntelDelivery?.normalizeEmail(q('delivery-recipient')?.value||'');
    if(!connection?.connected){toast(`Connect ${selected==='microsoft'?'Microsoft mail':'Gmail'} first`);return {ok:false};}if(!pkg||!recipient){toast('Review and approve the message in Messages after any Profile or Strategy changes');return {ok:false};}
    const outcome=await submitApproved(pkg,recipient,selected,{delivery:true,quality,ticket});
    if(outcome.cancelled)return outcome;
    toast(outcome.warning||outcome.error||(outcome.syncWarning?`Email ${selected==='microsoft'?'accepted by Microsoft':'sent with Gmail'} · CRM or activity sync needs attention`:outcome.duplicate?'This approved send was already recorded · no duplicate email sent':selected==='microsoft'?'Email accepted by Microsoft · Pipeline Contacted':'Email sent with Gmail · Pipeline Contacted'));return outcome;
  }
  async function sendApprovedFromMessages({domain,recipient,approvedAt,personId}={}){
    const quality=root.LeadIntelPageQuality,ticket=quality?.capture('messages','send');if(quality&&!ticket)return {ok:false,error:quality.getReport('messages').message};
    const b=bridge(),d=root.LeadIntelDelivery;if(!b?.session?.authenticated||!d)return {ok:false,error:'Sign in to the workspace and open Delivery setup first.'};
    const email=d.normalizeEmail(recipient),pkg=approvedPackages().find(row=>row.domain===domain&&row.approvedAt===approvedAt&&(!personId||row.selectedPersonId===personId)&&approvedRecipient(row)===String(email||'').toLowerCase());if(!pkg||pkg.channel==='linkedin'||!email)return {ok:false,error:'Review and approve the exact message and recipient in Messages after any Profile or Strategy changes.'};
    const previous=d.findDeliveryRecord?.(read(DELIVERY),pkg,email)||(!d.findDeliveryRecord?d.normalizeDeliveryState(read(DELIVERY)).opportunities.find(row=>row.domain===domain):null);if(previous?.sentAt)return {ok:false,error:'This approved email already has a recorded send for this recipient. Review Delivery before another direct email.'};
    const provider=b.gmail?.connected?'gmail':b.microsoftMail?.connected?'microsoft':null;if(!provider)return {ok:false,error:'Connect Gmail or Microsoft in Delivery settings first.'};
    return submitApproved(pkg,email,provider,{quality,ticket});
  }
  const mailboxOperations=new Map();let mailboxReloadOwner=null;
  function replySaveRecovery(){
    const authority=captureMailboxAuthority('gmail');if(!authority.workspace||!authority.user||!authority.accountCurrent())return null;
    const key='leadintel_mail_reply_save_v1:'+authority.workspace+':'+authority.user;let pending;try{pending=JSON.parse(sessionStorage.getItem(key)||'null');}catch{return null;}
    return Number.isSafeInteger(pending?.count)&&pending.count>0?{...authority,current:authority.accountCurrent,key,count:pending.count}:null;
  }
  async function saveSyncedReplies(recovery=replySaveRecovery()){
    if(!recovery?.current()||mailboxOperations.get('reply-save')?.current())return;
    const operation={current:recovery.current};mailboxOperations.set('reply-save',operation);const current=()=>mailboxOperations.get('reply-save')===operation&&recovery.current();render();
    const warning='Replies saved locally · workspace sync needs attention. Retry reply save.';
    try{
      const result=await recovery.bridge.saveNow?.();if(!current())return;
      if(!result?.saved){toast(warning);return;}
      sessionStorage.removeItem(recovery.key);sessionStorage.setItem('leadintel_reopen_delivery','1');mailboxReloadOwner=operation;toast(`${recovery.count} new repl${recovery.count===1?'y':'ies'} synced`);setTimeout(()=>{if(mailboxReloadOwner===operation&&recovery.current())location.reload();},350);
    }catch(error){if(current())toast(warning);}
    finally{if(mailboxOperations.get('reply-save')===operation){mailboxOperations.delete('reply-save');render();}}
  }
  async function sync(){
    const recovery=replySaveRecovery();if(recovery){await saveSyncedReplies(recovery);return;}
    const authority=captureMailboxAuthority('gmail');if(!authority.current()){toast('Connect Gmail first');return;}
    if(mailboxOperations.get('sync')?.current())return;
    const operation={current:authority.current};mailboxOperations.set('sync',operation);mailboxReloadOwner=operation;const current=()=>mailboxOperations.get('sync')===operation&&authority.current(),button=q('sync-gmail-replies');button.disabled=true;button.textContent='Syncing…';
    try{const result=await authority.bridge.syncReplies();if(!current())return;if(!result.ok){toast(result.error||'Gmail reply sync failed');return;}const count=recordSyncedReplies(result.replies);if(!current())return;const bounced=[...new Set((result.replies||[]).filter(r=>r.bounce).map(r=>r.bounced_recipient).filter(Boolean))];if(count){sessionStorage.setItem('leadintel_mail_reply_save_v1:'+authority.workspace+':'+authority.user,JSON.stringify({count}));await saveSyncedReplies();}if(bounced.length)toast(bounced.length===1?`Email to ${bounced[0]} bounced. The address is marked bounced; find a new one before sending again.`:`${bounced.length} emails bounced. Those addresses are marked bounced; find new ones before sending again.`);else if(!count)toast('No new replies found');}
    catch(error){if(current())toast(error.message||'Gmail reply sync failed');}
    finally{if(mailboxOperations.get('sync')===operation){mailboxOperations.delete('sync');render();}}
  }
  async function disconnect(provider='gmail'){
    const selected=provider==='microsoft'?'microsoft':'gmail',label=selected==='microsoft'?'Microsoft mail':'Gmail',authority=captureMailboxAuthority(selected),key='disconnect:'+selected;
    if(!authority.current()||mailboxOperations.get(key)?.current())return;
    const operation={current:authority.current};mailboxOperations.set(key,operation);const current=()=>mailboxOperations.get(key)===operation&&authority.current();
    try{if(!(await (root.LeadIntelDialogs?.confirm(`Disconnect ${label} from this LeadIntel workspace?`)??false)))return;if(!current())return;const result=selected==='microsoft'?await authority.bridge.disconnectMicrosoftMail():await authority.bridge.disconnectGmail();if(mailboxOperations.get(key)!==operation||!authority.accountCurrent())return;if(result?.ok){render();toast(`${label} disconnected`);}else toast(result?.error||`Unable to disconnect ${label}`);}
    catch(error){if(current())toast(error.message||`Unable to disconnect ${label}`);}
    finally{if(mailboxOperations.get(key)===operation)mailboxOperations.delete(key);}
  }
  function maybeReopen(){if(sessionStorage.getItem('leadintel_reopen_delivery')==='1'&&q('continue-to-delivery')){sessionStorage.removeItem('leadintel_reopen_delivery');q('continue-to-delivery').click();}}
  function init(){document.addEventListener('change',event=>{if(['delivery-company-select','delivery-recipient'].includes(event.target?.id))render();});document.addEventListener('input',event=>{if(event.target?.id==='delivery-recipient')render();});inject();render();maybeReopen();root.addEventListener('leadintel:server-ready',()=>{render();maybeReopen();});for(const event of ['leadintel:gmail-status','leadintel:microsoft-mail-status','leadintel:workspace-changed','leadintel:server-conflict','leadintel:sync-resolving','leadintel:sync-settled','leadintel:server-synced','leadintel:module-opened','leadintel:outreach-approved','leadintel:message-flow-ready'])root.addEventListener(event,render);}
  if(typeof document!=='undefined'){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();}
  root.LeadIntelProductionMail={buildProviderSendRequest,sendApprovedFromMessages,render};
  if(typeof module!=='undefined'&&module.exports)module.exports=root.LeadIntelProductionMail;
})(typeof window!=='undefined'?window:globalThis);
