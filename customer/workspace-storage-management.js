(function(root){
 'use strict';
 const base='https://leadintel-api.edgars-7e7.workers.dev',d=root.document;
 const bridge=()=>root.LeadIntelServerBridge;
 const context=()=>bridge()?.session?.authenticated&&bridge()?.ready!==false?`${bridge().session.user?.id||''}:${bridge().workspace?.id||''}:${bridge().workspace?.role||''}`:'';
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const bytes=value=>{const n=Number(value||0);return n<1000?n+' B':n<1e6?+(n/1000).toFixed(2)+' KB':+(n/1e6).toFixed(2)+' MB';};
 let dialog,owner='',generation=0,accountEpoch=0,files=[],preferences=null,busy=false,focusBefore;
 let shortlists=[],temp=null,tempOpen=false;const chosen=new Set();
 let filesLoaded=false,reports=[],groups=[],usage=null,selected='',rows=[],more=false;
 const deletion={
  writing_workspace_records:['storage/draft','this archived writing draft'],
  content_materials:['content-materials','its saved content'],
  workspace_skills:['workspace-skills','its saved methods and package'],
  copilot_conversations:['copilot/conversations','its messages and linked research tasks'],
  company_lists:['company-lists','its saved list and list evidence'],
  customer_brand_assets:['customer/brand-assets','the uploaded brand asset'],
  saved_flow_versions:['storage/version','this workflow version and any data used only by that version'],
  snapshots:['storage/backup','this older workspace backup']
 };
 function current(token){return owner&&owner===context()&&token===generation&&dialog?.open;}
 function path(kind,id){return `/api/${kind==='book'?'writing-references':'company-materials'}/${encodeURIComponent(id)}`;}
 async function api(pathname,{method='GET',body,workspace=bridge()?.workspace?.id}={}){
  const response=await root.fetch(`${base}${pathname}${pathname.includes('?')?'&':'?'}workspace_id=${encodeURIComponent(workspace||'')}`,{method,credentials:'include',signal:root.AbortSignal?.timeout?.(15000),headers:{Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const result=await response.json();if(!response.ok)throw Error((result.retained?'This asset is still used by the workspace. Remove the reference first.':'')||result.error?.message||result.error||'Storage could not be loaded. Retry.');return result;
 }
 function say(message,error=false){const node=dialog.querySelector('[data-storage-message]');node.textContent=message;node.dataset.error=String(error);}
 function breakdown(){
  const section=(meter,title)=>{const list=groups.filter(g=>g.meter===meter);return list.length?`<h3>${title}</h3>${list.map(g=>`<button type="button" class="storage-group" data-group="${esc(g.key)}" aria-expanded="${selected===g.key}">${esc(g.label)} · ${bytes(g.bytes)} (${g.count})</button>${selected===g.key?itemList(g):''}`).join('')}`:'';};
  return '<details data-storage-breakdown><summary>Workspace storage details</summary>'+section('records_bytes','CRM &amp; workspace data')+section('files_bytes','Files')+'</details>';

 }
 function itemList(group){
  const canDelete=bridge()?.workspace?.role==='owner'&&!busy;
  const parentNote={crm_companies:'Delete CRM records in CRM.',crm_contacts:'Delete CRM records in CRM.',companies:'Delete CRM records in CRM.',contacts:'Delete CRM records in CRM.',buyer_research_tasks:'Use Temporary activity to review eligible checks.',workspace_payload_records:'Shared by the workspace or saved workflows.',writing_reference_chunks:'Delete the associated book below to remove its analysis.',workspace_storage_objects:'File parts are removed with the corresponding upload, book or skill.',copilot_messages:'Delete the conversation to remove its messages.',company_list_evidence:'Delete the company list to remove its evidence.'};
  return '<section aria-label="'+esc(group.label)+'">'+(rows.length?rows.map((r,i)=>{
   const removable=Object.hasOwn(deletion,group.key)&&r.id!=null&&!['Deleted','Deleting'].includes(r.status)&&(group.key!=='writing_workspace_records'||r.archived)&&(group.key!=='snapshots'||r.old_backup)&&(group.key!=='saved_flow_versions'||r.old_version);
   const fileIndex=['writing_reference_sources','company_materials'].includes(group.key)?files.findIndex(f=>f.id===r.id&&f.kind===(group.key==='company_materials'?'material':'book')):-1;
   const retained=group.key==='snapshots'&&!r.old_backup?'Current backup':group.key==='saved_flow_versions'&&!r.old_version?'Current workflow version':'';
   const action=removable?`<button class="ai-settings-btn storage-delete" type="button" data-delete-item="${i}" ${canDelete?'':'disabled'}>Delete</button>`:fileIndex>=0?`<button class="ai-settings-btn storage-delete" type="button" data-delete-file="${fileIndex}" ${canDelete?'':'disabled'}>Delete</button>`:'';
   return `<article class="storage-file"><div><strong>${esc(r.name||group.label+' · '+r.id)}</strong><small>${bytes(r.bytes)} ${retained?' · '+esc(retained):''} ${r.date?' · '+esc(r.date):''}</small></div>${action}</article>`;
  }).join(''):'<p>Loading items…</p>')+(more?'<button type="button" data-more>Show more</button>':'')+(!deletion[group.key]?'<small>'+esc(parentNote[group.key]||'Managed with its owning workspace record.')+'</small>':'')+'</section>';
 }
 async function inspect(key,append=false){
  if(busy)return;
  if(!append&&selected===key){selected='';render();return;}
  const token=generation;selected=key;if(!append)rows=[];busy=true;render();
  try{const list=await api('/api/storage/files?group='+encodeURIComponent(key)+'&offset='+rows.length);
   if(!current(token)||list.workspace_id!==bridge().workspace.id)return;
   rows=rows.concat(list.items);more=list.more;
  }catch(e){if(current(token)){selected='';say(e.message,true);}}
  finally{if(current(token)){busy=false;render();}}
 }
 async function removeItem(index){
  const item=rows[index],key=selected,token=generation,workspace=bridge()?.workspace?.id;
  if(busy||!current(token)||!item||bridge()?.workspace?.role!=='owner'||!Object.hasOwn(deletion,key))return;
  busy=true;render();
  try{
   const [route,scope]=deletion[key];
   if(!await root.LeadIntelDialogs?.confirm('Delete '+(item.name||groupName(key)+' '+item.id)+' and remove '+scope+'? This cannot be undone.',{title:'Delete item?',action:'Delete',danger:true})||!current(token))return;
   const isList=key==='company_lists',post=isList||['snapshots','saved_flow_versions','writing_workspace_records'].includes(key);
   await api('/api/'+route+(post?'':'/'+encodeURIComponent(item.id)),{workspace,method:post?'POST':'DELETE',body:isList?{action:'delete',id:item.id,revision:item.revision}:key==='saved_flow_versions'?{flow_id:item.flow_id,version:item.version}:key==='writing_workspace_records'?{id:item.id,revision:item.revision}:post?{id:item.id}:{expectedRevision:item.revision}});
   if(current(token))await afterDelete();
  }catch(e){if(current(token))say(e.message,true);}
  finally{if(current(token)){busy=false;render();}}
 }
 function groupName(key){return groups.find(g=>g.key===key)?.label||'Item';}
 async function afterDelete(){
  const previous=usage,expected=context(),token=generation;
  void root.LeadIntelStorage?.refresh();
  root.dispatchEvent(new root.CustomEvent('leadintel:storage-files-changed'));
  await load(false);
  if(owner===expected&&current(token+1)&&usage&&previous){
   const data=Math.max(0,previous.records-usage.records),file=Math.max(0,previous.files-usage.files);
   say(data||file?'Space freed · '+bytes(data)+' workspace data · '+bytes(file)+' files.':'Deletion accepted. Shared data or pending file cleanup may still count toward usage.');
   if(!data&&!file){root.setTimeout(()=>{if(current(token+1)&&!busy){void load(false);void root.LeadIntelStorage?.refresh();}},2500);}
  }
 }
 function savedDocuments(){
  return [
   ...shortlists.map(s=>({kind:s.kind||'shortlist',revision:s.revision,id:s.id,name:s.name,date:s.created_at,bytes:s.bytes})),
   ...reports.map(r=>({...r,kind:'report'})),
   ...files.map(f=>({...f,date:f.created_at}))
  ];
 }
 function documentKey(doc){return JSON.stringify([doc.kind,doc.id,doc.revision??doc.date]);}
 function documentsHtml(canEdit){
  const docs=savedDocuments(),available=docs.filter(doc=>!['Processing','Uploading','Deleting'].includes(doc.status));
  const selection=canEdit&&available.length?'<label><input type="checkbox" data-select-docs '+(available.every(doc=>chosen.has(documentKey(doc)))?'checked':'')+' '+(busy?'disabled':'')+'> Select all documents</label> <button type="button" data-delete-docs '+(busy||!chosen.size?'disabled':'')+'>Delete selected ('+chosen.size+')</button>':'';
  const cards=docs.map((doc,index)=>{
   const uploaded=['material','book'].includes(doc.kind),locked=busy||!canEdit||['Processing','Uploading','Deleting'].includes(doc.status);
   const check=canEdit?'<input type="checkbox" aria-label="Select '+esc(doc.name)+'" data-select-doc="'+index+'" '+(locked?'disabled':'')+' '+(chosen.has(documentKey(doc))?'checked':'')+'> ':'';
   const actions=uploaded?'<a href="'+esc(path(doc.kind,doc.id)+'/original?workspace_id='+encodeURIComponent(bridge().workspace.id))+'" target="_blank" rel="noopener">Download</a>':'<button type="button" data-open-doc="'+index+'">Open</button> <button type="button" data-download-doc="'+index+'">Download</button>';
   const attr=uploaded?'data-delete-file="'+files.findIndex(f=>f.id===doc.id&&f.kind===doc.kind)+'"':'data-delete-document="'+index+'"';
   return '<article class="storage-file"><div>'+check+'<strong>'+esc(doc.name)+'</strong><small>'+esc(({content:'Content library',report:'Research report',shortlist:'Buyer shortlist',book:'Book',material:'Company file'})[doc.kind])+' · '+esc(doc.date||'')+' · '+bytes(doc.bytes)+(uploaded&&!doc.measured?' accounted':'')+'</small></div><div class="storage-file-actions">'+actions+' <button class="ai-settings-btn storage-delete" type="button" '+attr+' '+(locked?'disabled':'')+'>Delete</button></div></article>';
  }).join('');
  return '<h3>Saved documents</h3>'+selection+'<div class="storage-file-list">'+cards+'</div>'+(!filesLoaded?(busy?'<p>Loading saved files…</p>':'<p>File list unavailable. Refresh files to try again.</p>'):!docs.length?'<p>No uploaded company files or books.</p><p>No saved reports or shortlists.</p>':'');
 }
 async function documentAction(doc,download){
  const token=generation;
  try{
   let body,type,suffix;
   if(doc.kind==='report'){
    if(doc.flowId!==root.LeadIntelStorageReports.flowId())throw Error('Workflow changed. Refresh documents.');
    if(!download){root.LeadIntelStorageReports.open(doc.id);return;}
    const report=root.LeadIntelStorageReports.get(doc.id);if(!report)throw Error('Report unavailable.');
    body=root.LeadIntelResearchReport.documentHtml(report);type='text/html';suffix='.html';
   }else{
    if(doc.kind==='content'){
     const result=await api('/api/content-materials');
     if(!current(token))return;
     const card=result.cards.find(item=>item.id===doc.id&&item.revision===doc.revision);
     if(!card)throw Error('Content changed. Refresh documents.');
     body=card.body;
    }else{
     const result=await api('/api/storage/shortlist?id='+encodeURIComponent(doc.id));
     if(!current(token))return;
     if(result.workspace_id!==bridge().workspace.id||!result.document)throw Error('Shortlist unavailable. Refresh documents.');
     body=result.document.body;
    }
    type='text/plain';suffix='.txt';
    if(!download){
     const panel=d.createElement('dialog'),title=d.createElement('h3'),text=d.createElement('pre'),close=d.createElement('button');
     panel.className='storage-management-dialog';title.textContent=doc.name;text.textContent=body;text.style.whiteSpace='pre-wrap';text.style.overflowWrap='anywhere';close.textContent='Close';close.onclick=()=>panel.close();panel.append(close,title,text);dialog.append(panel);panel.onclose=()=>panel.remove();panel.showModal();return;
    }
   }
   const link=d.createElement('a'),url=URL.createObjectURL(new Blob([body],{type}));link.href=url;link.download=doc.name+suffix;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){if(current(token))say(e.message,true);}
 }
 async function deleteDocuments(docs){
  if(!docs.length||busy||!current(generation)||bridge().workspace.role!=='owner')return;
  const token=generation,workspace=bridge().workspace.id;
  busy=true;render();
  let removed=0,problem='';
  try{
   const names=docs.slice(0,4).map(doc=>doc.name).join(', ')+(docs.length>4?'…':'');
   if(!await root.LeadIntelDialogs.confirm('Delete '+docs.length+' saved document(s): '+names+'?'+(docs.some(doc=>['material','book'].includes(doc.kind))?' This includes the selected originals and their analysis.':''),{title:'Delete selected documents?',action:'Delete',danger:true,isCurrent:()=>current(token)}))return;
   for(const doc of docs){
    if(!current(token)||doc.kind==='report'&&doc.flowId!==root.LeadIntelStorageReports.flowId())throw Error('Workspace or workflow changed.');
    if(doc.kind==='report')await root.LeadIntelStorageReports.remove(doc.id);
    else if(doc.kind==='shortlist'){
     await api('/api/storage/delete-shortlist',{workspace,method:'POST',body:{id:doc.id,date:doc.date}});
     if(current(token))root.dispatchEvent(new root.CustomEvent('leadintel:shortlist-deleted',{detail:{workspace,id:doc.id}}));
    }
    else await api(doc.kind==='content'?'/api/content-materials/'+encodeURIComponent(doc.id):path(doc.kind,doc.id),{workspace,method:'DELETE',body:{expectedRevision:doc.revision}});
    removed++;
   }
  }catch(e){problem=e.message;}
  finally{if(current(token)){
   busy=false;if(removed){await afterDelete();if(problem&&current(token+1))say(removed+' deleted. '+problem,true);}
   else{render();if(problem)say(problem,true);}
  }}
 }
 function temporaryHtml(){
  const runs=temp?.runs||[];
  const entries=runs.map((r,i)=>'<article class="storage-file"><div><strong>'+esc(r.domain)+'</strong><small>'+esc(r.updated_at)+' · '+r.count+' checks · '+bytes(r.bytes)+'</small></div><button type="button" data-clear-run="'+i+'" '+(busy||bridge().workspace.role!=='owner'?'disabled':'')+'>Clear</button></article>').join('');
  return '<button type="button" class="storage-group" data-toggle-temp aria-expanded="'+tempOpen+'">Temporary activity</button>'+(tempOpen?'<section><p>Finished buyer searches and page checks eligible for cleanup. Active runs, saved shortlists and evidence for CRM buyers are protected.</p>'+(temp?'<p>'+temp.count+' checks · '+bytes(temp.bytes)+' eligible</p><button type="button" data-clear-temp '+(!runs.length||busy||bridge().workspace.role!=='owner'?'disabled':'')+'>Clear all temporary activity</button>'+entries:'<p>Loading cleanup preview…</p>')+'</section>':'');
 }
 async function toggleTemp(){
  if(busy)return;
  tempOpen=!tempOpen;render();if(!tempOpen)return;
  const token=generation;
  try{const data=await api('/api/storage/temporary');if(current(token)){temp=data;render();}}
  catch(e){if(current(token)){tempOpen=false;render();say(e.message,true);}}
 }
 async function clearTemp(job=''){
  if(busy||!current(generation)||bridge().workspace.role!=='owner')return;
  const token=generation,workspace=bridge().workspace.id;busy=true;render();
  try{
   const preview=await api('/api/storage/temporary?job='+encodeURIComponent(job));
   if(!current(token))return;
   if(!preview.count){say('No eligible temporary activity.');return;}
   if(!await root.LeadIntelDialogs.confirm('Delete '+preview.count+' temporary checks ('+preview.bytes.toLocaleString()+' bytes)'+(job?' for '+preview.runs[0].domain:' across this workspace')+'? A later search may need to read these sources again.',{title:'Clear temporary activity?',action:'Clear activity',danger:true,isCurrent:()=>current(token)})||!current(token))return;
   const result=await api('/api/storage/temporary',{workspace,method:'POST',body:{job,token:preview.token}});
   if(current(token)){await afterDelete();if(current(token+1))say(result.removed+' temporary checks removed.');}
  }catch(e){if(current(token))say(e.message,true);}
  finally{if(current(token)){busy=false;render();}}
 }
 function render(){
  const canEdit=bridge()?.workspace?.role==='owner';
  const showDetails=dialog.querySelector('[data-storage-breakdown]')?.open;
  dialog.querySelector('[data-storage-content]').innerHTML=`${documentsHtml(canEdit)}${temporaryHtml()}${breakdown()}<section class="storage-saving"><h3>Choose what to keep</h3><label><input type="checkbox" data-auto-reports ${preferences?.auto_report_copies?'checked':''} ${!canEdit||busy||!preferences?'disabled':''}> Save an extra report copy after research</label><p>Turn this off to save report copies only when you choose Save report. Research evidence, monitoring findings, CRM records and workflows remain saved.</p><p>Identical company-file uploads are reused. Abandoned book uploads expire automatically; saved books and files are never removed based on age or relevance.</p>${!canEdit?'<small>Only the workspace owner can change saving settings or delete files here.</small>':''}</section>`;
  if(showDetails)dialog.querySelector('[data-storage-breakdown]').open=true;
  dialog.querySelector('[data-auto-reports]').indeterminate=!preferences;
 }
 async function load(expand=true){
  const token=++generation;busy=true;filesLoaded=false;files=[];chosen.clear();shortlists=[];temp=null;tempOpen=false;preferences=null;reports=[];groups=[];usage=null;selected='';rows=[];more=false;render();say('Loading files and saving preferences…');
  try{
   const [inventory,policy]=await Promise.allSettled([api('/api/storage/files'),api('/api/storage/preferences')]);
   if(!current(token))return;
   const workspace=bridge().workspace.id,errors=[];
   if([inventory,policy].some(response=>response.status==='fulfilled'&&response.value?.workspace_id!==workspace))throw Error('Workspace changed. Reopen storage.');
   if(policy.status==='fulfilled')preferences=policy.value.preferences;
   else errors.push('Saving preferences could not be loaded.');
   if(inventory.status==='fulfilled'){
    const list=inventory.value;
    files=list.files;filesLoaded=true;shortlists=list.documents||[];groups=list.groups||[];usage=list.usage;
    if(expand&&groups.length){
     const group=groups.find(g=>g.meter===list.priority)||groups[0];
     try{
      const page=await api('/api/storage/files?group='+encodeURIComponent(group.key)+'&offset=0');
      if(!current(token))return;
      if(page.workspace_id!==workspace)throw Error('Workspace changed.');
      selected=group.key;rows=page.items;more=page.more;
     }catch{errors.push('Category details could not be loaded. Select the category to retry.');}
    }
   }else errors.push('File list unavailable. Refresh files to try again.');
   if(!current(token))return;
   reports=root.LeadIntelStorageReports?.list()||[];
   say(errors.length?errors.join(' '):usage?bytes(usage.records)+' workspace data · '+bytes(usage.files)+' files':'',errors.length>0);
  }catch(error){if(current(token))say(error.message,true);}
  finally{if(current(token)){busy=false;render();}}
 }
 async function remove(index){
  const token=generation,file=files[index],workspace=bridge()?.workspace?.id;
  if(!file||['Processing','Uploading','Deleting'].includes(file.status)||busy||!current(token)||bridge()?.workspace?.role!=='owner')return;
  busy=true;render();
  try{
   const message=file.kind==='book'?`Delete ${file.name}, its original file and book analysis? Independently saved skills remain available. This cannot be undone.`:`Delete ${file.name}, its original file and extracted analysis? It will no longer be available for future profile preparation. Existing saved profile text remains. This cannot be undone.`;
   const yes=await root.LeadIntelDialogs?.confirm(message,{title:file.kind==='book'?'Delete book?':'Delete file?',action:file.kind==='book'?'Delete book':'Delete file',danger:true});
   if(yes!==true||!current(token))return;
   await api(path(file.kind,file.id),{method:'DELETE',body:{expectedRevision:file.revision},workspace});
   if(!current(token))return;
   await afterDelete();
  }catch(error){if(current(token))say(error.message,true);}
  finally{if(current(token)){busy=false;render();}}
 }
 async function savePreference(value){
  const token=generation;
  if(busy||!preferences||!current(token)||bridge()?.workspace?.role!=='owner')return;
  busy=true;render();
  try{const result=await api('/api/storage/preferences',{method:'POST',body:{auto_report_copies:value,revision:preferences.revision}});if(!current(token))return;preferences=result.preferences;say('Saving preference updated. Existing content is preserved.');}
  catch(error){if(current(token))say(error.message,true);}
  finally{if(current(token)){busy=false;render();}}
 }
 function open(){
  if(!context())return;
  if(!dialog){dialog=d.createElement('dialog');dialog.className='storage-management-dialog';dialog.setAttribute('aria-labelledby','storage-manager-title');dialog.innerHTML='<div class="storage-card-head"><h2 id="storage-manager-title">Manage storage</h2><button type="button" data-storage-close aria-label="Close storage">✕</button></div><p role="status" data-storage-message></p><div data-storage-content></div><button type="button" class="ai-settings-btn" data-storage-reload>Refresh files</button>';d.body.appendChild(dialog);dialog.querySelector('[data-storage-close]').onclick=()=>dialog.close();dialog.querySelector('[data-storage-reload]').onclick=()=>{if(!busy)void load();};dialog.addEventListener('click',event=>{const buttonData=event.target.closest('button')?.dataset;
   if(buttonData){
    if('toggleTemp' in buttonData)return void toggleTemp();
    if('clearTemp' in buttonData)return void clearTemp();
    if('clearRun' in buttonData)return void clearTemp(temp.runs[Number(buttonData.clearRun)].id);
    if('deleteDocs' in buttonData)return void deleteDocuments(savedDocuments().filter(doc=>chosen.has(documentKey(doc))));
    if('deleteDocument' in buttonData)return void deleteDocuments([savedDocuments()[Number(buttonData.deleteDocument)]]);
    if('openDoc' in buttonData||'downloadDoc' in buttonData)return void documentAction(savedDocuments()[Number(buttonData.openDoc??buttonData.downloadDoc)],'downloadDoc' in buttonData);
   }
   const group=event.target.closest('[data-group]'),item=event.target.closest('[data-delete-item]');if(group)return void inspect(group.dataset.group);if(item)return void removeItem(Number(item.dataset.deleteItem));if(event.target.closest('[data-more]'))return void inspect(selected,true);const button=event.target.closest('[data-delete-file]');if(button)void remove(Number(button.dataset.deleteFile));});dialog.addEventListener('change',event=>{if(event.target.matches('[data-select-doc],[data-select-docs]')){
   const docs=savedDocuments(),subset=event.target.matches('[data-select-docs]')?docs.filter(doc=>!['Processing','Uploading','Deleting'].includes(doc.status)):[docs[Number(event.target.dataset.selectDoc)]];
   for(const doc of subset)if(event.target.checked)chosen.add(documentKey(doc));else chosen.delete(documentKey(doc));render();return;
  }
  if(event.target.matches('[data-auto-reports]'))void savePreference(event.target.checked);});dialog.addEventListener('close',()=>{generation++;owner='';files=[];preferences=null;groups=[];rows=[];reports=[];usage=null;busy=false;(focusBefore?.isConnected?focusBefore:d.querySelector('[data-storage-action="manage"]'))?.focus?.();});}
  if(dialog.open)return;owner=context();focusBefore=d.activeElement;dialog.showModal();void load();
 }
 async function reportCopiesAllowed(){
  const requested=context(),epoch=accountEpoch;if(!requested)return false;
  const result=await api('/api/storage/preferences');
  return epoch===accountEpoch&&requested===context()&&result.workspace_id===bridge()?.workspace?.id&&result.preferences.auto_report_copies===true;
 }
 root.addEventListener('leadintel:workspace-changed',()=>{accountEpoch++;if(dialog?.open)dialog.close();});
 root.LeadIntelStorageManagement={open,reportCopiesAllowed,saveShortlist:(workspace,id,revision,body)=>api('/api/storage/shortlist',{workspace,method:'POST',body:{id,revision,body}})};
})(window);
