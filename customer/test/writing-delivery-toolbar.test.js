const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{JSDOM}=require('jsdom');
const tick=()=>new Promise(r=>setImmediate(r));
function fixture({mode='customer',channel='email',save=async()=>true,disabled=false,confirm=false,checkWait=8000}={}){
 const dom=new JSDOM('<section id="mw-writing-assistant" class="mw-writing-assistant"></section><section class="mw-message-footer"><p id="mw-flow-readiness-text">Complete sender details first.</p><button id="mw-add-flow">Continue to Delivery</button></section>',{url:'https://example.test',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window,d=w.document;
 for(const name of ['rich-text','rich-text-editor','writing-assistant','writing-assistant-ui'])w.eval(fs.readFileSync(path.join(__dirname,'..',name+'.js'),'utf8'));
 let ui,scope='workspace:alice',calls=0,sent=0,upstream=null,contextRevision=1,available=true,recipient=true,savedCopy=null;const originals={alice:{subject:'Hello',message:'Hi Alice'},bob:{subject:'Hello Bob',message:'Hi Bob'}};
 const c=w.LeadIntelWritingAssistant.createWritingAssistant({workbench:true,sessionStore:null,capture:()=>({scope,fingerprint:scope,usable:true,referenceRevision:1,context:{writingContext:mode,channel,currentDraft:upstream||(scope.endsWith('alice')?originals.alice:originals.bob)}}),onChange:()=>ui?.render(),request:async p=>({reply:'Improved',draft:{subject:'Revised',message:'A useful improvement'},provenance:{referenceRevision:1}})});c.syncContext();
 const persist=async draft=>{calls++;return save(structuredClone(draft));};
 ui=w.LeadIntelWritingAssistantUI.mountWritingAssistant(d,c,{checkWait,recipientReady:()=>recipient,writingContext:()=>mode,channel:()=>channel,assistantContext:()=>({trigger:{revision:contextRevision},currentDraft:upstream}),usable:()=>available,useDraft:persist,saveDraft:persist,isDraftSaved:draft=>JSON.stringify(draft)===savedCopy,confirmReplace:async()=>confirm});
 const target=d.getElementById('mw-add-flow');target.disabled=disabled;target.onclick=()=>sent++;ui.open();
 return {w,d,c,ui,target,calls:()=>calls,sent:()=>sent,scope(value){scope=value;c.syncContext()},upstream(value){upstream=value;c.syncContext()},markSaved(){savedCopy=JSON.stringify(c.state().working);ui.render()},reviseContext(){contextRevision++;ui.render()},unavailable(){available=false;ui.render()},available(){available=true},recipient(value){recipient=value},button:()=>d.querySelector('[data-wa-continue]'),close(){ui.destroy();c.destroy();w.close()}};
}
test('continue skips a confirmed exact save but persists a subsequently changed copy',async()=>{
 const f=fixture();try{f.markSaved();f.button().click();await tick();assert.equal(f.calls(),0);assert.equal(f.d.querySelector('dialog.wa-dialog').open,false);assert.equal(f.d.activeElement,f.target);f.ui.open();f.c.setDraft({subject:'New',message:'New working content'});f.button().click();await tick();assert.equal(f.calls(),1);assert.equal(f.d.querySelector('dialog.wa-dialog').open,false);}finally{f.close()}
});
test('continue remains clickable and explains an empty draft or unavailable save without losing text',async()=>{
 const f=fixture();try{f.c.setDraft({subject:'',message:''});assert.equal(f.button().disabled,false);f.button().click();assert.match(f.d.querySelector('[data-wa-work-status]').textContent,/write|reload|empty/i);f.c.setDraft({subject:'Keep',message:'Keep my copy'});f.unavailable();assert.equal(f.button().disabled,false);f.button().click();assert.match(f.d.querySelector('[data-wa-work-status]').textContent,/pending|finish|unable/i);assert.equal(f.calls(),0);assert.equal(f.d.querySelector('dialog.wa-dialog').open,true);assert.equal(f.c.state().working.message,'Keep my copy');}finally{f.close()}
});
test('continue clicked while a message check runs waits for it, saves once and closes',async()=>{
 const f=fixture();try{f.c.setDraft({subject:'Keep',message:'Keep my copy'});f.unavailable();f.button().click();f.button().click();
 assert.match(f.d.querySelector('[data-wa-work-status]').textContent,/then continuing/);assert.equal(f.button().disabled,true);assert.equal(f.calls(),0);
 f.available();await new Promise(r=>setTimeout(r,250));
 assert.equal(f.calls(),1);assert.equal(f.d.querySelector('dialog.wa-dialog').open,false);assert.equal(f.sent(),0);}finally{f.close()}
});
test('continue waits for the recipient to be confirmed again, and names that reason when it is not',async()=>{
 const f=fixture({checkWait:150});try{f.c.setDraft({subject:'Keep',message:'Keep my copy'});f.recipient(false);f.button().click();await new Promise(r=>setTimeout(r,350));
 assert.match(f.d.querySelector('[data-wa-work-status]').textContent,/Confirm this exact recipient in Buyers/);assert.equal(f.calls(),0);
 f.button().click();f.recipient(true);await new Promise(r=>setTimeout(r,250));assert.equal(f.calls(),1);assert.equal(f.d.querySelector('dialog.wa-dialog').open,false);
 f.ui.open();f.markSaved();f.recipient(false);f.button().click();await tick();assert.equal(f.calls(),1);assert.equal(f.d.querySelector('dialog.wa-dialog').open,false);}finally{f.close()}
});
test('a check that outlasts the wait keeps the copy and says why, and another recipient is never saved',async()=>{
 const f=fixture({checkWait:150});try{f.c.setDraft({subject:'Keep',message:'Keep my copy'});f.unavailable();f.button().click();await new Promise(r=>setTimeout(r,350));
 assert.match(f.d.querySelector('[data-wa-work-status]').textContent,/Finish pending message checks/);assert.equal(f.button().disabled,false);assert.equal(f.c.state().working.message,'Keep my copy');
 f.button().click();f.scope('workspace:bob');f.available();await new Promise(r=>setTimeout(r,250));assert.equal(f.calls(),0);assert.equal(f.d.querySelector('dialog.wa-dialog').open,true);}finally{f.close()}
});
test('reload script confirms replacing edits and loads the latest main message with undo recovery',async()=>{
 for(const confirm of [false,true]){const f=fixture({confirm});try{f.c.setDraft({subject:'Private',message:'Valuable edits'});f.upstream({subject:'New main subject',message:'Latest main message'});f.d.querySelector('[data-wa-load]').click();await tick();assert.equal(f.c.state().working.message,confirm?'Latest main message':'Valuable edits');if(confirm){f.d.querySelector('[data-wa-undo]').click();assert.equal(f.c.state().working.message,'Valuable edits');}assert.equal(f.calls(),0);}finally{f.close()}}
});
test('reload still confirms after saving, reopening and undoing back to the original copy',async()=>{
 let f;f=fixture({confirm:false,save:async draft=>{f.upstream(draft);return true}});try{f.c.setDraft({subject:'B',message:'Saved revision B'});f.button().click();await tick();f.ui.open();f.d.querySelector('[data-wa-undo]').click();assert.equal(f.c.state().working.message,'Hi Alice');f.d.querySelector('[data-wa-load]').click();await tick();assert.equal(f.c.state().working.message,'Hi Alice','cancelled reload must retain the unsaved Undo result');}finally{f.close()}
});
test('top toolbar exposes three direct actions while revision controls live only in the editor',()=>{
 const f=fixture();try{const head=f.d.querySelector('.wa-editor-heading');assert.deepEqual([...head.querySelectorAll('button')].map(b=>b.textContent),['Reload script','Clear draft','Save as template']);assert.equal(head.querySelector('details'),null);assert.equal(f.d.querySelector('[data-wa-edit]'),null);assert.equal(f.d.querySelectorAll('[data-wa-undo]').length,1);assert.ok(f.d.querySelector('.li-rich-toolbar [data-wa-undo]'));assert.ok(f.d.querySelector('.li-rich-toolbar [data-wa-redo]'));assert.equal(f.d.querySelector('.wa-dialog-footer').parentElement,f.d.querySelector('dialog.wa-dialog'));}finally{f.close()}
});
test('continue waits for confirmed rich-text save, closes and focuses delivery without activating it',async()=>{
 let resolve,saved;const f=fixture({save:draft=>{saved=draft;return new Promise(r=>resolve=r)}});try{
 const editor=f.w.LeadIntelRichTextEditor.get(f.d.querySelector('[data-wa-edit-body]'));editor.body.innerHTML='<p>Hi <strong>Alice</strong></p>';editor.body.dispatchEvent(new f.w.Event('input'));
 const expected=JSON.parse(JSON.stringify(f.c.state().working));assert.ok(f.button(),'footer action exists');f.button().click();f.button().click();assert.equal(f.calls(),1);assert.equal(f.d.querySelector('dialog.wa-dialog').open,true);assert.match(saved.messageHtml,/<strong>Alice/);assert.equal(saved.message,expected.message);
 resolve({ok:true});await tick();assert.equal(f.d.querySelector('dialog.wa-dialog').open,false);assert.equal(f.d.activeElement,f.target);assert.equal(f.target.classList.contains('wa-delivery-highlight'),true);assert.equal(f.sent(),0);
 }finally{f.close()}
});
test('failed and local-only saves preserve the open editor and allow retry',async()=>{
 for(const outcome of [false,{ok:false},{ok:true,localOnly:true},new Error('CRM unavailable')]){let attempt=0;const f=fixture({save:async()=>{if(attempt++===0){if(outcome instanceof Error)throw outcome;return outcome;}return true}});try{assert.ok(f.button());f.button().click();await tick();assert.equal(f.d.querySelector('dialog.wa-dialog').open,true);assert.equal(f.c.state().working.message,'Hi Alice');assert.match(f.d.querySelector('[data-wa-work-status]').textContent,/not saved|unavailable/i);assert.equal(f.sent(),0);f.button().click();await tick();assert.equal(f.d.querySelector('dialog.wa-dialog').open,false);}finally{f.close()}}
});
test('save completions cannot close a reopened dialog or another customer session',async()=>{
 for(const action of ['reopen','scope','draft']){let resolve;const f=fixture({save:()=>new Promise(r=>resolve=r)});try{assert.ok(f.button());f.button().click();if(action==='reopen'){f.ui.close();f.ui.open()}else if(action==='scope')f.scope('workspace:bob');else f.c.setDraft({subject:'New',message:'Newer edits'});resolve(true);await tick();assert.equal(f.d.querySelector('dialog.wa-dialog').open,true,action);assert.notEqual(f.d.activeElement,f.target);assert.equal(f.sent(),0);}finally{f.close()}}
});
test('disabled delivery focuses the readiness explanation after saving',async()=>{const f=fixture({disabled:true});try{assert.ok(f.button());f.button().click();await tick();assert.equal(f.d.querySelector('dialog.wa-dialog').open,false);assert.equal(f.d.activeElement.id,'mw-flow-readiness-text');assert.equal(f.target.disabled,true);assert.equal(f.sent(),0);}finally{f.close()}});
test('general and manual channels save and close without an email delivery promise',async()=>{
 for(const options of [{mode:'general',channel:'general'},{channel:'phone'},{channel:'linkedin'}]){const f=fixture(options);try{assert.ok(f.button());assert.equal(f.button().textContent,'Save & close');f.button().click();await tick();assert.equal(f.calls(),1);assert.equal(f.d.querySelector('dialog.wa-dialog').open,false);assert.notEqual(f.d.activeElement,f.target);assert.equal(f.sent(),0);}finally{f.close()}}
});
test('single toolbar undo and redo restore AI revisions and formatting with their source provenance',async()=>{
 const f=fixture();try{await f.c.improveDraft('Improve this');assert.equal(f.c.state().working.message,'A useful improvement');const assistant=f.c.state().workingAssistant;f.d.querySelector('[data-wa-undo]').click();assert.equal(f.c.state().working.message,'Hi Alice');const redo=f.d.querySelector('[data-wa-redo]');assert.ok(redo);assert.equal(redo.disabled,false);redo.click();assert.equal(f.c.state().working.message,'A useful improvement');assert.deepEqual(f.c.state().workingAssistant,assistant);
 const editor=f.w.LeadIntelRichTextEditor.get(f.d.querySelector('[data-wa-edit-body]'));editor.body.innerHTML='<p>A <strong>useful</strong> improvement</p>';editor.body.dispatchEvent(new f.w.Event('input'));assert.match(f.c.state().working.messageHtml,/<strong>useful/);f.d.querySelector('[data-wa-undo]').click();assert.equal(f.c.state().working.messageHtml,undefined);f.d.querySelector('[data-wa-redo]').click();assert.match(f.c.state().working.messageHtml,/<strong>useful/);f.scope('workspace:bob');assert.equal(f.d.querySelector('[data-wa-redo]').disabled,true);assert.equal(f.d.querySelector('[data-wa-undo]').disabled,true);
 }finally{f.close()}
});

test('a pending save never returns to delivery after conflicting upstream or non-scope context changes',async()=>{
 for(const change of ['upstream','context','unavailable']){let resolve;const f=fixture({save:()=>new Promise(r=>resolve=r)});try{f.c.setDraft({subject:'Edited',message:'My valuable edits'});f.button().click();if(change==='upstream')f.upstream({subject:'Other editor',message:'Conflicting external edits'});else if(change==='context')f.reviseContext();else f.unavailable();resolve(true);await tick();assert.equal(f.d.querySelector('dialog.wa-dialog').open,true,change);assert.equal(f.c.state().working.message,'My valuable edits');assert.notEqual(f.d.activeElement,f.target);assert.equal(f.sent(),0);}finally{f.close()}}
});
test('toolbar keeps at least forty manual revision steps and does not lose AI history after a few keystrokes',async()=>{
 const f=fixture();try{await f.c.improveDraft('Improve');const editor=f.w.LeadIntelRichTextEditor.get(f.d.querySelector('[data-wa-edit-body]'));for(let i=1;i<=12;i++){editor.body.textContent='A useful improvement'+'x'.repeat(i);editor.body.dispatchEvent(new f.w.Event('input'));}for(let i=0;i<12;i++)f.d.querySelector('[data-wa-undo]').click();assert.equal(f.c.state().working.message,'A useful improvement');assert.ok(f.c.state().workingAssistant);f.d.querySelector('[data-wa-undo]').click();assert.equal(f.c.state().working.message,'Hi Alice');for(let i=0;i<13;i++)f.d.querySelector('[data-wa-redo]').click();assert.equal(f.c.state().working.message,'A useful improvementxxxxxxxxxxxx');}finally{f.close()}
});
test('continue through the real Messages save adapter reconciles its own update and leaves approval and delivery untouched',async()=>{
 const source=fs.readFileSync(path.join(__dirname,'../outreach-ui.js'),'utf8'),helper=source.slice(source.indexOf('async function useAssistantDraft('),source.indexOf('function installWritingAssistant(')),Editor=require('../message-editor.js'),Context=require('../writing-assistant-context.js');
 let run,resolve,item={approved:true,approvedAt:'prior',domain:'buyer.test',channel:'email',selectedPersonId:'alice',drafts:{emailSubject:'Old',emailBody:'Old'},messageStudioDraft:{tailoredOriginal:{key:'original',draft:{subject:'Old',message:'Old'}}}};
 const f=fixture({save:draft=>run(draft,'friendly')});try{
 run=new Function('captureWritingAssistantContext','currentItem','studioState','LeadIntelMessageEditor','LeadIntelMessageStudio','upsertItem','renderAll','saveScriptPackage','globalThis',"const writingContextMode='customer';"+helper+';return useAssistantDraft;')(()=>({scope:'workspace:alice',usable:true,context:{channel:'email',seller:{sender:'Bob'},currentDraft:{subject:item.drafts.emailSubject,message:item.drafts.emailBody}}}),()=>item,()=>({mode:'friendly',essentials:{sender:'Bob'}}),Editor,{missing:()=>[]},next=>{item=next;f.upstream({subject:next.drafts.emailSubject,message:next.drafts.emailBody,...(next.drafts.emailBodyHtml?{messageHtml:next.drafts.emailBodyHtml}:{})})},()=>{},()=>new Promise(r=>resolve=r),{LeadIntelOutreach:require('../outreach-engine.js'),LeadIntelWritingAssistantContext:Context});
 f.c.setDraft({subject:'A useful conversation',message:'Hi Alice, Bob here.'});f.button().click();assert.equal(f.d.querySelector('dialog.wa-dialog').open,true);assert.equal(item.approved,false);assert.equal(item.messageStudioDraft.tailoredOriginal.draft.message,'Old');resolve({ok:true});await tick();assert.equal(f.d.querySelector('dialog.wa-dialog').open,false);assert.equal(f.d.activeElement,f.target);assert.equal(item.drafts.emailSubject,'A useful conversation');assert.equal(item.drafts.emailBody,'Hi Alice, Bob here.');assert.equal(item.messageStudioDraft.flowMembership,undefined);assert.equal(f.sent(),0);
 }finally{f.close()}
});
test('return from Writing Assistant highlights the visible review action without executing it',async()=>{
 const f=fixture();try{
  f.target.hidden=true;let reviews=0;const review=f.d.createElement('button');review.id='mw-flow-resolve';review.textContent='Review message update';review.onclick=()=>reviews++;f.target.before(review);
  f.button().click();await tick();assert.equal(f.d.querySelector('dialog.wa-dialog').open,false);assert.equal(f.d.activeElement,review);assert.equal(review.classList.contains('wa-delivery-highlight'),true);assert.equal(reviews,0);assert.equal(f.sent(),0);
 }finally{f.close();}
});
