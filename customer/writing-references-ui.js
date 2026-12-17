(function(global){
 'use strict';const instances=new WeakMap();const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 async function bookCover(file,document){
  if(!file?.arrayBuffer)return '';
  const canvas=document.createElement('canvas');let task=null,bitmap=null;
  try{
   const bytes=await file.arrayBuffer();
   if(/\.pdf$/i.test(file.name)){
    const lib=await import('./vendor/pdfjs/pdf.mjs');lib.GlobalWorkerOptions.workerSrc='./vendor/pdfjs/pdf.worker.mjs';task=lib.getDocument({data:new Uint8Array(bytes),isEvalSupported:false});
    const pdf=await task.promise,page=await pdf.getPage(1),initial=page.getViewport({scale:1}),viewport=page.getViewport({scale:Math.min(300/initial.width,420/initial.height)});canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
   }else if(/^image\/(png|jpeg|webp)$/.test(file.type)){
    if(file.size>5*1024*1024)throw Error('Cover image must be under 5 MB');
    bitmap=await createImageBitmap(file);const scale=Math.min(300/bitmap.width,420/bitmap.height,1);canvas.width=Math.ceil(bitmap.width*scale);canvas.height=Math.ceil(bitmap.height*scale);const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
   }else return '';
   const result=canvas.toDataURL('image/jpeg',.8);if(result.length>150000)throw Error('Cover image is too detailed. Choose a simpler image.');return result;
  }finally{bitmap?.close();await task?.destroy();}
 }
 function mountWritingReferences({root,api,onChange=()=>{},confirmSkill=(message,options)=>root.ownerDocument.defaultView.LeadIntelDialogs?.confirm(message,options)??false,confirmDelete=message=>(root.ownerDocument.defaultView.LeadIntelDialogs?.confirm(message,{title:'Delete this book?',action:'Delete book',danger:true})??false)}){
  if(instances.has(root))return instances.get(root);
  let alive=true,busy=false,refreshing=false,request=0,cards=[],slotRevisions={},referenceRevision=0,status='',chooserOpen=false,pendingFiles={},slotErrors={},reviewed={},skills=[],tab='books',skillView=null,canManage=true,engine;
  function engineMarkup(){
   if(engine===undefined)return '';
   if(!engine)return '<p class="wr-engine">Connect Google Gemini in Settings to analyse books. Prepared skills can still be saved without AI.</p>';
   const labels={gemini:'Google Gemini',openai:'OpenAI',anthropic:'Anthropic Claude'};
   return '<p class="wr-engine">Next analysis engine: '+esc(labels[engine.provider]||engine.provider)+' · '+esc(engine.model)+(engine.fallback?' · Gemini is not connected; using your active provider.':' · Primary for books and skills.')+' Cached skill creation needs no new AI analysis.</p>';
  }
  function progressMarkup(progress,completed,total){
   const p=progress||{},percent=Math.max(0,Math.min(100,Number(p.percent)||Math.floor((completed||0)/Math.max(1,total||0)*100))),rate=Number(p.ratePerMinute),eta=p.etaSeconds===null||p.etaSeconds===undefined?null:Number(p.etaSeconds),last=Number(p.lastProgressAt)||0;
   const estimate=Number.isFinite(rate)&&rate>0&&eta!==null&&Number.isFinite(eta)?esc(rate)+' sections/min · about '+esc(Math.max(1,Math.ceil(eta/60)))+' min remaining':'Estimating remaining time…';
   const saved=last&&Number.isFinite(last)?'Last saved '+esc(new Date(last).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'})):'Waiting for the next saved section';
   return '<div class="wr-progress"><progress max="100" value="'+percent+'" aria-label="Book processing progress">'+percent+'%</progress><div><strong>'+percent+'% complete</strong><span>'+estimate+'</span></div><small>'+saved+'</small>'+(last&&Date.now()-last>300000?'<small class="wr-progress-wait">No new section saved for over 5 minutes. The job may be waiting or retrying.</small>':'')+'</div>';
  }
  function uploadControl(slot,card){const pending=pendingFiles[slot];return `<div class="wr-upload-fields"><label class="wr-file-choice">${card?'Replace source file':'Choose a book or file'}<input type="file" data-upload="${slot}" accept=".pdf,.txt,.md,.markdown" ${busy?'disabled':''}></label>${pending?`<p class="writing-reference-selected">Selected: ${esc(pending.name)}</p>`:''}${slotErrors[slot]?`<p role="alert">${esc(slotErrors[slot])}</p>`:''}<button type="button" data-submit-upload="${slot}" ${busy||!pending?'disabled':''}>${slotErrors[slot]?'Retry upload':card?'Upload replacement':'Upload'}</button></div>`;}
  function skillForBook(card){return skills.find(skill=>skill.sourceId===card.id&&!['Deleted','Deleting'].includes(skill.status));}
  function bookSkillButton(card){
   const skill=skillForBook(card);
   if(skill){const label=skill.status==='Ready'?'View skill':skill.status==='Failed'?'Skill needs attention':'Creating skill…';return '<button type="button" class="wr-turn-skill" data-book-skill="'+esc(skill.id)+'" '+(busy?'disabled':'')+'>'+label+'</button>';}
   return '<button type="button" class="wr-turn-skill" data-turn-skill="'+esc(card.id)+'" '+(busy||!canManage||skills.length>=30||card.status!=='Ready'||!card.summary?'disabled':'')+'>Turn to skill</button>';
  }
  function render(){if(!alive)return;root.classList.add('writing-references');const addSlot=[1,2,3].find(slot=>!cards.some(card=>card.slot===slot));const add=addSlot?'<section class="wr-add-source"><div><strong>Add book or file</strong><p>PDF, TXT or Markdown · 20 MiB each · up to 3 sources</p></div>'+uploadControl(addSlot,null)+'</section>':'<p class="wr-capacity">3 of 3 sources added. Replace a file in its settings or delete a book to make room.</p>';root.innerHTML=libraryTabs()+engineMarkup()+(tab==='skills'?renderSkills():'<p class="wr-intro">New uploads prepare the book summary and reusable methods together, preferring connected Google Gemini; usage charges may apply. Review the summary, then choose Turn to skill to save an independent skill. To apply these methods to content, select the saved skill in the Writing Assistant (up to three skills). Use Book knowledge to discuss one book at a time.</p>'+add+'<div class="writing-reference-grid">'+[1,2,3].map(slot=>{const card=cards.find(c=>c.slot===slot),pending=pendingFiles[slot];if(!card)return `<section data-slot="${slot}" class="wr-book-card wr-empty-slot"><span aria-hidden="true">＋</span><strong>Source ${slot}</strong><small>Available</small></section>`;return `<section data-slot="${slot}" class="wr-book-card"><div class="wr-book-cover wr-cover-${slot}">${card?.presentation?.cover&&/^data:image\/(jpeg|png);base64,/.test(card.presentation.cover)?`<img src="${esc(card.presentation.cover)}" alt="Cover of ${esc(card.presentation?.title||card.filename)}">`:`<span class="wr-cover-mark">${card?'CONTENT LIBRARY':'+ ADD BOOK'}</span><strong>${esc(card?.presentation?.title||card?.filename?.replace(/\.[^.]+$/,'')||'Your next source')}</strong><small>${card?'Writing & ideas':'Book, guide or document'}</small>`}</div><h4>${esc(card?.presentation?.title||card?.filename||'Add book or file')}</h4><p class="wr-book-description">${esc(card?.presentation?.description||card?.summary?.slice(0,180)|| (card?'Description available after analysis.':'Bring your best ideas into every message.'))}</p><p>${esc(card?.status||'Attach a book, writing guide or company document')}</p>${card?.status==='Processing'?`<p role="status">Analysing ${esc(card.progress?.completed||0)} of ${esc(card.progress?.total||'…')} sections. Your upload is saved; processing continues in the background.</p>${progressMarkup(card.progress,card.progress?.completed,card.progress?.total)}`:''}${card?.error?`<p role="alert">${esc(card.error)}</p>`:''}${card?`<div class="wr-book-actions">${bookSkillButton(card)}<button type="button" data-delete="${esc(card.id)}" ${busy?'disabled':''}>Delete book</button></div>${card.status==='Needs attention'?`<p>${card.coverage?.requiresReview?'Gemini read this PDF using native vision. Review the original, extracted guidance and exact numbers before accepting it.':'Some pages have no readable text. Review the coverage below, then choose whether to use the learned guidance from readable pages.'}</p><button type="button" data-accept-partial="${esc(card.id)}" ${busy||card.coverage?.requiresReview&&reviewed[card.id]?.revision!==card.revision?'disabled':''}>${card.coverage?.requiresReview?'Confirm reviewed extraction':'Use readable pages'}</button>`:''}${card.coverage?.requiresReview?`<a href="${esc(api.originalUrl?.(card.id)||'#')}" target="_blank" rel="noopener noreferrer">Open original PDF</a><button type="button" data-review-extraction="${esc(card.id)}" ${busy?'disabled':''}>Review extracted pages</button>${reviewed[card.id]?.revision===card.revision?`<label>Gemini extraction (compare with the original)<textarea readonly rows="10">${esc(reviewed[card.id].text)}</textarea></label>`:''}`:''}${card.status==='Failed'?`<button type="button" data-retry="${esc(card.id)}" ${busy?'disabled':''}>Retry analysis</button>`:''}<details class="wr-options" ${pending?'open':''}><summary>Details & settings</summary>${uploadControl(slot,card)}<label>Title<input data-book-title="${esc(card.id)}" value="${esc(card.presentation?.title||(card.filename||'Untitled').replace(/\.[^.]+$/,''))}" maxlength="120" ${busy?'disabled':''}></label><label>Short description<textarea data-book-description="${esc(card.id)}" maxlength="280" ${busy?'disabled':''}>${esc(card.presentation?.description||card.summary?.slice(0,280)||'')}</textarea></label><button type="button" data-save-details="${esc(card.id)}" ${busy?'disabled':''}>Save details</button><label>Replace cover<input type="file" data-book-cover="${esc(card.id)}" accept="image/png,image/jpeg,image/webp" ${busy?'disabled':''}></label><label>Source role<select data-role="${esc(card.id)}" ${busy?'disabled':''}>${[['guidance','Writing guidance'],['seller','Seller material'],['customer','Customer material']].map(([value,label])=>`<option value="${value}" ${value===(card.role||'guidance')?'selected':''}>${label}</option>`).join('')}</select></label><small>Document claims require factual review; they are not independently verified.</small><label>Use this for…<textarea data-instruction="${esc(card.id)}" maxlength="500" ${busy?'disabled':''}>${esc(card.instruction)}</textarea></label></details><details><summary>What AI learned</summary><p>${esc(card.summary)}</p><ul>${(card.techniques||[]).map(t=>`<li><strong>${esc(t.name)}</strong>: ${esc(t.principle)}<br>Uses: ${esc((t.uses||[]).join('; '))}<br>Cautions: ${esc((t.cautions||[]).join('; '))}<br>Adapted pattern: ${esc(t.pattern)}<br><small>${esc((t.locations||[]).join(', '))}</small></li>`).join('')}</ul>${card.coverage?.techniqueCount?`<p>Showing ${esc(card.coverage.previewCount)} of ${esc(card.coverage.techniqueCount)} learned techniques. AI can select from the full private catalogue.</p>`:''}${card.coverage?`<p>${esc(card.coverage.readable)} of ${esc(card.coverage.total)} pages/sections readable; ${esc(card.coverage.unreadable)} unreadable.</p>`:''}</details>`:''}</section>`;}).join('')+'</div>')+'<p role="status">'+esc(status)+'</p>';}
  function libraryTabs(){return '<div class="wr-library-tabs" role="tablist" aria-label="Content Library"><button type="button" role="tab" data-library-tab="books" aria-selected="'+(tab==='books')+'">Books · '+cards.length+'/3</button><button type="button" role="tab" data-library-tab="skills" aria-selected="'+(tab==='skills')+'">Skills · '+skills.length+'/30</button></div>';}
  function renderSkills(){return '<p class="wr-intro">Your permanent skill library. Ask LeadIntel can select up to three relevant enabled skills. Deleting a book preserves its skills. Downloads contain SKILL.md and practical reference files.</p>'+(skills.length===30?'<p class="wr-capacity">30 of 30 skills saved. Download and delete a skill to make room.</p>':'')+(skills.length?'<div class="wr-skills-grid">'+skills.map(skill=>'<section class="wr-skill-card"><div class="wr-skill-heading"><span class="wr-skill-icon" aria-hidden="true">✦</span><h4>'+esc(skill.title)+'</h4></div><p>'+esc(skill.description||'Developing practical methods from your book…')+'</p><p class="wr-skill-status '+(skill.status==='Failed'?'is-failed':skill.status==='Processing'?'is-processing':'')+'">'+esc(skill.status)+(['Processing','Failed'].includes(skill.status)?' · '+esc(skill.completed)+' of '+esc(skill.total)+' sections saved':'')+'</p>'+(skill.status==='Processing'?progressMarkup(skill.progress,skill.completed,skill.total):'')+(skill.coverage?.total?'<small>'+esc(skill.coverage.readable)+' of '+esc(skill.coverage.total)+' pages/sections readable'+(skill.coverage.unreadable?' · '+esc(skill.coverage.unreadable)+' unreadable':'')+'</small>':'')+(skill.error?'<p role="'+(skill.status==='Processing'?'status':'alert')+'">'+esc(skill.error)+'</p>':'')+(skill.errorCode?'<small class="wr-skill-diagnostic">Diagnostic: '+esc(skill.errorCode)+' · '+esc(skill.errorPhase)+'</small>':skill.status==='Failed'?'<small class="wr-skill-diagnostic">The original failure detail was not recorded. Retry creation to resume and get a specific diagnostic if it stops again.</small>':'')+'<div class="wr-skill-actions">'+(skill.status==='Ready'?'<button type="button" data-view-skill="'+esc(skill.id)+'" '+(busy?'disabled':'')+'>View skill</button><a class="wr-download" download href="'+esc(api.skillDownloadUrl(skill.id))+'">Download ZIP</a>':'')+(skill.status==='Failed'?'<button type="button" data-retry-skill="'+esc(skill.id)+'" '+(busy||!canManage?'disabled':'')+'>Retry creation</button>':'')+'<button type="button" class="wr-delete-skill" data-delete-skill="'+esc(skill.id)+'" '+(busy||!canManage?'disabled':'')+'>Delete skill</button></div><label class="wr-skill-enabled"><input type="checkbox" data-enable-skill="'+esc(skill.id)+'" '+(skill.enabled?'checked ':'')+(busy||!canManage?'disabled':'')+'> Available to AI'+(skill.status!=='Ready'?' when ready':'')+'</label></section>').join('')+'</div>':'<div class="wr-skill-empty"><strong>No skills yet</strong><p>Open Books, review a completed analysis, then choose Turn to skill.</p></div>')+(skillView?'<section class="wr-skill-preview"><button type="button" data-close-skill>Close skill preview</button><pre>'+esc(skillView.markdown)+'\n\n'+esc((skillView.methods||[]).map(m=>m.markdown).join('\n\n'))+'</pre></section>':'');}
  function applySkills(result){if(result&&Object.prototype.hasOwnProperty.call(result,'engine'))engine=result.engine;if(!result||!Array.isArray(result.skills))throw Error('Invalid skill response');skills=result.skills;canManage=result.canManage!==false;onChange({skills,skillsProcessing:skills.some(s=>['Preparing','Processing','Deleting'].includes(s.status))});}
  async function runSkill(action,message){if(!alive||busy)return;busy=true;const token=++request;status=message;render();try{const result=await action();if(!alive||token!==request)return;applySkills(result);status='';return true;}catch(error){if(alive&&token===request)status=error.message||'Skill operation failed';return false;}finally{if(alive&&token===request){busy=false;render();}}}
  async function skillClick(event){const button=event.target.closest('[data-library-tab],[data-book-skill],[data-turn-skill],[data-view-skill],[data-delete-skill],[data-retry-skill],[data-close-skill]');if(!button)return false;if(busy)return true;if(button.dataset.libraryTab){tab=button.dataset.libraryTab;render();return true;}if(button.dataset.bookSkill){const skill=skills.find(s=>s.id===button.dataset.bookSkill);if(!skill)return true;tab='skills';skillView=null;render();if(skill.status==='Ready')await skillClick({target:[...root.querySelectorAll('[data-view-skill]')].find(b=>b.dataset.viewSkill===skill.id)});return true;}if(button.hasAttribute('data-close-skill')){skillView=null;render();return true;}const book=cards.find(c=>c.id===button.dataset.turnSkill);if(book){if(!canManage||book.status!=='Ready'||!book.summary)return true;busy=true;render();let yes=false;try{yes=await confirmSkill('Create “'+String(book.presentation?.title||book.filename).replace(/\.(pdf|txt|md|markdown)$/i,'')+'” as a reusable skill? '+(book.coverage?.readable||0)+' of '+(book.coverage?.total||0)+' pages/sections are readable; '+(book.coverage?.unreadable||0)+' unreadable. All readable sections will become practical methods, procedures, questions, checklists and examples. '+(book.coverage?.skillPrepared?'Your reusable methods are already prepared; this saves a skill without another AI analysis pass.':'Existing analysis will be reused to develop remaining methods. Your connected AI provider may charge usage.')+' The skill will be saved and enabled automatically, and remain after deleting the book.',{title:'Turn this book to skill?',action:'Create skill'});}finally{busy=false;if(alive)render();}if(yes&&alive){tab='skills';await runSkill(()=>api.createSkill(book.id,{expectedRevision:book.revision}),'Creating your skill…');}return true;}const skill=skills.find(s=>s.id===(button.dataset.viewSkill||button.dataset.deleteSkill||button.dataset.retrySkill));if(!skill)return true;if(button.dataset.viewSkill){busy=true;const token=++request;render();try{const result=await api.viewSkill(skill.id);if(alive&&token===request)skillView=result;}catch(error){if(alive)status=error.message;}finally{if(alive&&token===request){busy=false;render();}}return true;}if(button.dataset.retrySkill){await runSkill(()=>api.retrySkill(skill.id,{expectedRevision:skill.revision}),'Resuming skill creation…');return true;}busy=true;render();let yes=false;try{yes=await confirmSkill('Permanently delete “'+skill.title+'” from the Skill Library? Its source book and existing drafts remain. Download the skill first if you want a copy.',{title:'Delete skill?',action:'Delete skill',danger:true});}finally{busy=false;if(alive)render();}if(yes&&alive){skillView=null;await runSkill(()=>api.deleteSkill(skill.id,{expectedRevision:skill.revision}),'Deleting skill…');}return true;}
  function apply(result){if(!result||!Array.isArray(result.cards))throw Error('Invalid source response');if(Object.prototype.hasOwnProperty.call(result,'engine'))engine=result.engine;cards=result.cards;slotRevisions=result.slotRevisions||{};referenceRevision=result.referenceRevision;onChange({referenceRevision,activeCount:cards.filter(c=>c.active&&c.status==='Ready').length});}
  function refreshStatus(refreshFailed){status=refreshFailed?'Could not update library progress. Retrying shortly.':'';onChange({referenceRevision,activeCount:cards.filter(c=>c.active&&c.status==='Ready').length,refreshFailed});render();}
  async function run(action,message,onSuccess=()=>{}){if(!alive||busy)return;busy=true;const id=++request;status=message;render();try{const result=await action();if(alive&&id===request){apply(result);onSuccess();status=result.skillWarning||'';return true;}}catch(error){if(alive&&id===request){if(Array.isArray(error.snapshot?.cards))apply(error.snapshot);status=error.message||'Source operation failed';}return false;}finally{if(alive&&id===request){busy=false;render();}}}
  function upload(slot,file){if(!Number.isInteger(slot)||(slot<1||slot>3))throw Error('Choose a library slot from 1 to 3');if(!file)return Promise.resolve();const card=cards.find(c=>c.slot===slot),pending=pendingFiles[slot];return run(async()=>{try{let cover='';try{cover=await bookCover(file,root.ownerDocument);}catch{/* title cover remains available */}const result=await api.upload(slot,file,card?.revision??0,card?.id||null,slotRevisions[slot]||0);const uploaded=result.cards?.find(c=>c.slot===slot);if(cover&&uploaded&&alive){try{return await api.patch(uploaded.id,{expectedRevision:uploaded.revision,presentation:{cover}});}catch{/* uploaded original is safe; user can replace its cover */}}return result;}catch(error){slotErrors[slot]=error.message||'Upload failed. Try again.';throw error;}},'Uploading '+file.name+'…',()=>{delete pendingFiles[slot];delete slotErrors[slot];});}
  async function change(event){const target=event.target;if(target.matches('[data-enable-skill]')){const skill=skills.find(s=>s.id===target.dataset.enableSkill);if(skill&&!busy)await runSkill(()=>api.patchSkill(skill.id,{expectedRevision:skill.revision,enabled:target.checked}),'Saving skill availability…');return;}if(target.matches('[data-book-cover]')){const card=cards.find(c=>c.id===target.dataset.bookCover),file=target.files?.[0];if(!card||!file)return;return run(async()=>{const cover=await bookCover(file,root.ownerDocument);if(!cover)throw Error('Choose a PNG, JPEG or WebP cover');return api.patch(card.id,{expectedRevision:card.revision,presentation:{cover}});},'Saving cover…');}if(target.matches('[data-book-title],[data-book-description]'))return;if(target.matches('[data-upload]')){chooserOpen=false;const slot=Number(target.dataset.upload),file=target.files?.[0];if(!file)return;pendingFiles[slot]=file;delete slotErrors[slot];if(!/\.(pdf|txt|md|markdown)$/i.test(file.name))slotErrors[slot]='Choose a PDF, TXT or Markdown file.';else if(file.size>20*1024*1024)slotErrors[slot]='Maximum document size is 20 MiB.';else if(file.size===0)slotErrors[slot]='This file is empty. Choose another file.';status='';render();return;}const id=target.dataset.instruction||target.dataset.role;if(!id)return;const card=cards.find(c=>c.id===id);if(!card)return;if(target.matches('[data-role]'))return run(()=>api.patch(id,{expectedRevision:card.revision,role:target.value}),'Saving source role…');return run(()=>api.patch(id,{expectedRevision:card.revision,instruction:target.value}),'Saving source instruction…');}
  async function click(event){if(event.target.closest('[data-library-tab],[data-book-skill],[data-turn-skill],[data-view-skill],[data-delete-skill],[data-retry-skill],[data-close-skill]')){await skillClick(event);return;}const detailsId=event.target.closest('[data-save-details]')?.dataset.saveDetails;if(detailsId&&!busy){const card=cards.find(c=>c.id===detailsId),section=event.target.closest('[data-slot]');return run(()=>api.patch(card.id,{expectedRevision:card.revision,presentation:{title:section.querySelector('[data-book-title]').value.trim(),description:section.querySelector('[data-book-description]').value.trim()}}),'Saving book details…');}const review=event.target.closest('[data-review-extraction]')?.dataset.reviewExtraction;if(review&&!busy){const card=cards.find(c=>c.id===review);if(!card)return;busy=true;render();try{const extracted=await api.extracted(review);if(alive&&extracted.revision===card.revision)reviewed[review]={revision:card.revision,text:(extracted.sections||[]).map(s=>s.location+'\n'+s.text).join('\n\n')};}catch(e){status=e.message;}finally{busy=false;render();}return;}const input=event.target.closest('[data-upload]');if(input){chooserOpen=true;return;}const slot=Number(event.target.closest('[data-submit-upload]')?.dataset.submitUpload);if(slot&&pendingFiles[slot]&&!busy){const file=pendingFiles[slot];if(!/\.(pdf|txt|md|markdown)$/i.test(file.name)||file.size===0||file.size>20*1024*1024)return;return upload(slot,file);}const partial=event.target.closest('[data-accept-partial]')?.dataset.acceptPartial;if(partial&&!busy){const card=cards.find(c=>c.id===partial);if(card){if(card.coverage?.requiresReview&&reviewed[card.id]?.revision!==card.revision)return;return run(()=>api.patch(partial,{expectedRevision:card.revision,acknowledgePartial:true,...(card.coverage?.requiresReview?{acknowledgeExtraction:true}:{})}),'Accepting reviewed source coverage…');}}const retry=event.target.closest('[data-retry]')?.dataset.retry;if(retry&&!busy){const card=cards.find(c=>c.id===retry);if(card)return run(()=>api.retry(retry,{expectedRevision:card.revision}),'Retrying analysis…');}const id=event.target.closest('[data-delete]')?.dataset.delete;if(!id||busy)return;const card=cards.find(c=>c.id===id);if(!card)return;const yes=await confirmDelete('Permanently delete this source, its extracted guidance and settings? Existing drafts and templates will remain. Saved skills stay available independently.');if(yes&&alive)return run(()=>api.delete(id,{expectedRevision:card.revision}),'Deleting source and extracted guidance…',()=>global.LeadIntelStorage?.refresh());}
  const interacting=()=>chooserOpen||Object.keys(pendingFiles).length>0||root.contains(root.ownerDocument.activeElement)&&root.ownerDocument.activeElement.matches('input,textarea,select');const cancel=()=>{chooserOpen=false;};const app={setActive:(id,active)=>{const card=cards.find(c=>c.id===id);if(!alive||busy||!card||card.status!=='Ready')return Promise.resolve(false);return run(()=>api.patch(id,{expectedRevision:card.revision,active:Boolean(active)}),'Saving activation…');},refresh:async()=>{
   if(!alive||busy||refreshing||interacting())return;refreshing=true;const token=++request;
   try{
    const results=await Promise.allSettled([api.list(),api.listSkills?api.listSkills():Promise.resolve(null)]);
    if(!alive||token!==request||interacting())return;
    if(results[0].status==='fulfilled')apply(results[0].value);
    if(results[1].status==='fulfilled'&&results[1].value)applySkills(results[1].value);
    refreshStatus(results.some(r=>r.status==='rejected'));
   }catch{if(alive&&token===request)refreshStatus(true);}
   finally{refreshing=false;}
  },upload,destroy(){alive=false;request++;root.removeEventListener('change',change);root.removeEventListener('click',click);root.removeEventListener('cancel',cancel,true);pendingFiles={};root.replaceChildren();instances.delete(root);}};
  root.addEventListener('change',change);root.addEventListener('click',click);root.addEventListener('cancel',cancel,true);instances.set(root,app);render();return app;
 }
 function mountSkillLibrary({root,api,current=()=>true,onChange=()=>{},selected=new Map(),toggleSkillSession}){
  const doc=root.ownerDocument,win=doc.defaultView;
  const t=(en,lv)=>doc.documentElement.lang?.toLowerCase().startsWith('lv')?lv:en;
  let alive=true,busy=false,loading=false,sequence=0,revision=null,last=null;
  const active=()=>alive&&current();
  function node(tag,text,parent){
   const el=doc.createElement(tag);el.textContent=text;parent.append(el);return el;
  }
  function button(label,parent,handler){
   const b=node('button',label,parent);b.type='button';b.onclick=handler;return b;
  }
  root.replaceChildren();root.classList.add('writing-references','skill-library');
  const section=node('section','',root);
  const form=node('form','',section);form.hidden=true;
  node('h3',t('Import skill','Importēt prasmi'),form);
  node('p',t('Choose a Markdown file or a ZIP with SKILL.md and optional references/*.md. Maximum 512 KiB. Only writing instructions are used. Long skills use selected excerpts.',
   'Izvēlieties Markdown failu vai ZIP ar SKILL.md un papildu references/*.md failiem. Līdz 512 KiB. Garām prasmēm izmanto atlasītus fragmentus.'),form);
  const file=node('input','',node('label',t('Skill file','Prasmes fails'),form));
  file.type='file';file.accept='.md,.zip';file.dataset.skillFile='';
  const paste=node('textarea','',node('label',t('Or paste instructions','Vai ielīmējiet norādījumus'),form));
  paste.rows=4;paste.placeholder=t('# Clear opening\nStart with a question about the reader’s goal.','# Skaidrs ievads\nSāciet ar jautājumu par lasītāja mērķi.');
  paste.dataset.skillPaste='';
  const submit=node('button',t('Import skill','Importēt prasmi'),form);submit.type='submit';submit.dataset.skillImport='';
  const status=node('p',t('Loading skills…','Ielādē prasmes…'),section);status.setAttribute('role','status');
  const retry=button(t('Refresh skills','Atjaunināt prasmes'),section,()=>refresh());retry.hidden=true;
  const list=node('div','',section);
  function syncSelection(){
   for(const action of list.querySelectorAll('[data-activate-skill]')){
    const chosen=selected.has(action.dataset.activateSkill);
    action.textContent=chosen?t('Deactivate','Deaktivizēt'):t('Activate for this script','Aktivizēt šim tekstam');
    action.setAttribute('aria-pressed',String(chosen));
    action.disabled=busy||(!chosen&&selected.size>=3);
   }
  }
  function lock(value){
   busy=value;section.setAttribute('aria-busy',String(value));
   for(const el of section.querySelectorAll('button,input,textarea'))el.disabled=value;
   syncSelection();
  }
  function report(message,error=false){
   status.textContent=message;status.setAttribute('role',error?'alert':'status');
  }
  async function perform(task,success){
   if(busy||!active())return;
   sequence++;lock(true);report(t('Working…','Apstrādā…'));
   try{
    const data=await task();
    if(!active()||!data)return;
    publish(data);report(success(data));
   }catch(error){if(active()){report(error.message,true);retry.hidden=false;}}
   finally{if(active())lock(false);}
  }
  async function read(file){
   if(!/\.(md|zip)$/i.test(file.name))throw Error(t('Choose a .md or .zip file.','Izvēlieties .md vai .zip failu.'));
   if(file.size>512*1024)throw Error(t('Maximum file size is 512 KiB.','Faila lielums nedrīkst pārsniegt 512 KiB.'));
   const buffer=await file.arrayBuffer();
   if(/\.md$/i.test(file.name))return {filename:file.name,text:new TextDecoder('utf-8',{fatal:true}).decode(buffer)};
   const bytes=new Uint8Array(buffer);
   let binary='';
   for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
   return {filename:file.name,zipBase64:win.btoa(binary)};
  }
  form.onsubmit=event=>{
   event.preventDefault();
   const picked=file.files?.[0],text=paste.value.trim();
   if(Boolean(picked)===Boolean(text)){report(t('Choose one file or paste instructions.','Izvēlieties vienu failu vai ielīmējiet norādījumus.'),true);return;}
   perform(async()=>{
    const body=picked?await read(picked):{text};
    if(active())return api.importSkill(body);
   },data=>{
    form.reset();
    const saved=[...list.querySelectorAll('[data-skill-id]')].find(card=>card.dataset.skillId===data.imported?.id);
    if(saved)win.queueMicrotask(()=>{
     if(!active()||!list.contains(saved))return;
     const action=saved.querySelector('[data-activate-skill]:not(:disabled)')||saved.querySelector('button:not(:disabled)');
     if(root.closest('details')?.open)action?.focus();
    });
    return data.imported?.duplicate?t('Already in My Skills. Your saved version is unchanged.','Prasme jau ir saglabāta.'):
     t('Imported. Activate this skill when you want to use it.','Importēts. Aktivizējiet prasmi, kad vēlaties to izmantot.');
   });
  };
  function renderSkill(skill,parent,manage){
   const card=node('article','',parent);card.dataset.skillId=skill.id;
   node('h4',skill.title,card);node('p',skill.description||'',card);
   const actions=node('div','',card);actions.className='skill-library-actions';
   const ready=skill.status==='Ready';
   if(!ready||!skill.enabled)node('small',ready?t('Disabled','Atspējota'):skill.status,card);
   if(skill.error)node('p',skill.error,card);
   if(ready){
    if(skill.enabled&&toggleSkillSession){
     const activate=button('',actions,()=>{
      if(!active()||busy||!list.contains(card))return;
      if(!toggleSkillSession(skill.id)){report(t('Choose up to three available skills.','Izvēlieties līdz trim pieejamām prasmēm.'),true);return;}
      syncSelection();
      const panel=root.closest('#mw-writing-references');
      if(panel)panel.open=false;
     });
     activate.dataset.activateSkill=skill.id;
    }
    const reader=node('pre','',card);reader.hidden=true;
    const show=t('View','Skatīt');
    const view=button(show,actions,async()=>{
     if(!reader.hidden){reader.hidden=true;view.textContent=show;view.setAttribute('aria-expanded','false');return;}
     view.disabled=true;
     try{
      const data=await api.viewSkill(skill.id);
      if(!active()||!list.contains(card))return;
      if(data.skill?.revision!==skill.revision)throw Error(t('Skill changed. Refresh and try again.','Prasme mainīta. Atjauniniet sarakstu.'));
      reader.textContent=[data.markdown,...(data.methods||[]).filter(m=>m.id!=='instructions').map(m=>m.markdown)].join('\n\n');
      reader.hidden=false;view.textContent=t('Close','Aizvērt');view.setAttribute('aria-expanded','true');
     }catch(error){if(active())report(error.message,true);}
     finally{if(active())view.disabled=busy;}
    });
    view.setAttribute('aria-expanded','false');
    node('a',t('Download ZIP','Lejupielādēt ZIP'),actions).href=api.skillDownloadUrl(skill.id);
   }
   if(!manage)return;
   const expectedRevision=skill.revision;
   if(ready)button(skill.enabled?t('Disable','Atspējot'):t('Enable','Iespējot'),actions,
    ()=>perform(()=>api.patchSkill(skill.id,{expectedRevision,enabled:!skill.enabled}),()=>t('Availability updated.','Pieejamība mainīta.')));
   if(skill.status==='Failed'&&skill.sourceId)button(t('Retry','Mēģināt vēlreiz'),actions,
    ()=>perform(()=>api.retrySkill(skill.id,{expectedRevision}),()=>t('Retry started.','Apstrāde atsākta.')));
   button(t('Delete','Dzēst'),actions,async()=>{
    const prompt=t('Delete this skill from the workspace? ','Dzēst šo prasmi no darbvietas? ')+skill.title;
    if(typeof win.LeadIntelDialogs?.confirm!=='function'){
     report(t('Confirmation unavailable. Your skill was kept.','Apstiprināšana nav pieejama. Prasme nav dzēsta.'),true);
     return;
    }
    if(await win.LeadIntelDialogs.confirm(prompt,{title:t('Delete skill?','Dzēst prasmi?'),action:t('Delete','Dzēst'),danger:true})&&active()&&list.contains(card)){
     perform(()=>api.deleteSkill(skill.id,{expectedRevision}),()=>t('Skill deleted.','Prasme dzēsta.'));
    }
   });
  }
  function publish(data){
   if(!Number.isInteger(data.referenceRevision)||!Array.isArray(data.skills)||revision!==null&&data.referenceRevision<revision)
    throw Error(t('Refresh to load the latest skills.','Atjauniniet prasmju sarakstu.'));
   revision=data.referenceRevision;retry.hidden=true;
   form.hidden=!data.canManage;
   const signature=JSON.stringify([data.canManage,data.builtIns,data.skills]);
   if(signature!==last){
    last=signature;list.replaceChildren();
    node('p',t('Activate up to 3 skills for this writing session. Closing the assistant clears your selection.','Aktivizējiet līdz 3 prasmēm. Aizverot rakstīšanas palīgu, izvēle tiek atiestatīta.'),list);
    node('h3',t('LeadIntel Skills','LeadIntel prasmes'),list);
    for(const skill of data.builtIns||[])renderSkill(skill,list,false);
    node('h3',t('My Skills','Manas prasmes')+' · '+data.skills.length+' / '+(data.limit||30),list);
    if(!data.canManage)node('p',t('Only the workspace owner can import and manage skills.','Tikai darbvietas īpašnieks var importēt un pārvaldīt prasmes.'),list);
    if(!data.skills.length)node('p',t('No imported skills yet.','Vēl nav importētu prasmju.'),list);
    for(const skill of data.skills)renderSkill(skill,list,data.canManage);
   }
   onChange(data);syncSelection();
  }
  async function refresh(){
   if(!active()||busy||loading)return;
   const ticket=++sequence;loading=true;
   try{
    const data=await api.listSkills();
    if(!active()||sequence!==ticket)return;
    if(!last||retry.hidden===false)report('');
    publish(data);
   }catch(error){
    if(!active()||sequence!==ticket)return;
    retry.hidden=false;report(error.message+t(' Retrying shortly.',' Drīz mēģināsim vēlreiz.'),true);onChange({refreshFailed:true});
   }finally{loading=false;}
  }
  return {refresh,syncSelection,destroy(){alive=false;root.replaceChildren();}};
 }
 const api={mountSkillLibrary,mountWritingReferences,bookCover};if(typeof module==='object'&&module.exports)module.exports=api;else global.LeadIntelWritingReferences=api;
})(typeof window==='object'?window:globalThis);
