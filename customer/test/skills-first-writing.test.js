const test=require('node:test'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const {createWritingAssistant}=require('../writing-assistant.js'),{mountWritingAssistant}=require('../writing-assistant-ui.js');
const tick=()=>new Promise(r=>setImmediate(r));
function setup({message='Original draft',request,validatePreview,mode='customer'}={}){
 const w=new JSDOM('<section id="mw-writing-assistant"></section><details id="mw-writing-references"><summary>Library</summary></details>',{pretendToBeVisual:true}).window,d=w.document;
 let ui,scope='w:u:one',saved=0;const payloads=[],rows=Array.from({length:12},(_,i)=>({id:'s'+i,title:'Skill '+i,description:'Method '+i,status:'Ready',enabled:true,revision:1,selected:false})),books=[1,2].map(i=>({id:'b'+i,slot:i,status:'Ready',active:false,filename:'Book '+i,revision:1}));
 const c=createWritingAssistant({workbench:true,sessionStore:null,validatePreview,capture:()=>({scope,fingerprint:scope,referenceRevision:1,usable:true,skillRefs:rows.filter(s=>s.selected).map(s=>({id:s.id,revision:1})),sourceRefs:books.filter(b=>b.active).map(b=>({id:b.id,revision:1})),context:{writingContext:mode,currentDraft:{subject:'Subject',message},channel:mode==='general'?'general':'email'}}),request:async p=>{payloads.push(p);return request?request(p):{reply:'Improved',draft:{subject:'Subject',message:p.context.currentDraft.message+' improved'},provenance:{referenceRevision:1,skillRefs:p.skillRefs,sourceRefs:p.sourceRefs}}},onChange:()=>ui?.render()});c.syncContext();
 ui=mountWritingAssistant(d,c,{skills:()=>rows,books:()=>books,sources:()=>books.filter(b=>b.active),resetBooks(){books.forEach(b=>b.active=false);rows.forEach(s=>s.selected=false)},activateSkill:id=>{const s=rows.find(s=>s.id===id);s.selected=!s.selected;return true},activateBook:id=>{const b=books.find(b=>b.id===id);b.active=!b.active;return true},useDraft:async()=>{saved++;return true},writingContext:()=>mode});d.querySelector('[data-wa-open]').click();
 return {w,d,c,ui,rows,books,payloads,saved:()=>saved,switch(){scope='w:u:two';c.syncContext()},async submit(value=''){const input=d.querySelector('[data-wa-instruction]');input.value=value;input.dispatchEvent(new w.Event('input'));d.querySelector('form').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();await tick()},close(){ui.destroy();c.destroy();w.close()}};
}
test('skills-first UI caps selections, retains list scroll and removes book controls and waits for review',async()=>{const f=setup();try{
 assert.equal(f.d.querySelector('.wa-mentors'),null);assert.equal(f.d.querySelectorAll('[data-wa-skill]').length,12);
 for(let i=0;i<3;i++){f.d.querySelector('[data-wa-skill="s'+i+'"]').click();await tick()}
 assert.equal(f.payloads.length,0);assert.equal(f.d.querySelector('[data-wa-skill="s3"]').disabled,true);assert.equal(f.d.querySelectorAll('.wa-selected-skills button').length,3);
 f.d.querySelector('.wa-skill-list').scrollTop=90;f.ui.render();assert.equal(f.d.querySelector('.wa-skill-list').scrollTop,90);
 f.d.querySelector('.wa-selected-skills button').click();await tick();assert.equal(f.d.querySelector('[data-wa-skill="s3"]').disabled,false);
 await f.submit();assert.equal(f.payloads[0].skillRefs.length,2);assert.deepEqual(f.payloads[0].sourceRefs,[]);assert.equal(f.payloads[0].intent,'preview');
 assert.equal(f.d.querySelector('[data-wa-edit-body]').value,'Original draft');assert.ok(f.c.state().preview);
 assert.match(f.d.querySelector('[data-wa-before]').textContent,/Original draft/);assert.match(f.d.querySelector('[data-wa-explanation]').textContent,/Improved/);
 assert.equal(f.d.querySelector('[data-wa-continue]').disabled,true);assert.equal(f.d.querySelector('[data-wa-generate]').disabled,true);
 f.d.querySelector('[data-wa-apply]').click();await tick();assert.equal(f.d.querySelector('[data-wa-edit-body]').value,'Original draft improved');assert.equal(f.c.state().preview,null);assert.equal(f.saved(),0);
 await f.submit();assert.equal(f.payloads[1].context.currentDraft.message,'Original draft improved');f.d.querySelector('[data-wa-apply]').click();await tick();assert.equal(f.c.state().working.message,'Original draft improved improved');f.d.querySelector('[data-wa-undo]').click();assert.equal(f.c.state().working.message,'Original draft improved');f.d.querySelector('[data-wa-undo]').click();assert.equal(f.c.state().working.message,'Original draft');
 }finally{f.close()}});
test('empty general writing needs a topic and creates text immediately from instructions',async()=>{const f=setup({message:'',mode:'general'});try{assert.equal(f.d.querySelector('[data-wa-generate]').textContent,'Improve draft');assert.equal(f.d.querySelector('[data-wa-generate]').disabled,true);await f.submit();assert.equal(f.payloads.length,0);await f.submit('Write an introduction');assert.equal(f.payloads.length,1);assert.equal(f.c.state().working.message,' improved');assert.equal(f.payloads[0].context.writingContext,'general')}finally{f.close()}});
test('validation rejection preserves draft and clears unapplied preview',async()=>{const f=setup({validatePreview:async()=>{throw Error('Missing protected link')}});try{await f.submit();assert.equal(f.c.state().working.message,'Original draft');assert.equal(f.c.state().preview,null);assert.match(f.c.state().error,/protected link/);assert.equal(f.c.state().canUndo,false)}finally{f.close()}});
test('late response cannot cross customer scope',async()=>{let resolve;const f=setup({request:p=>new Promise(r=>resolve=()=>r({reply:'Late',draft:{subject:'Subject',message:'Wrong customer'},provenance:{referenceRevision:1}}))});try{const pending=f.c.improveDraft();f.switch();resolve();await pending;assert.equal(f.c.state().working.message,'Original draft');assert.equal(f.c.state().preview,null)}finally{f.close()}});
test('discard preserves manual edits and attribution only lists reported methods',async()=>{
 const f=setup({request:p=>({reply:'Explains the next step',skills_used:[{id:'s0',revision:1,title:'Skill 0'}],draft:{subject:'Updated',message:'Proposed'},provenance:{referenceRevision:1,skillRefs:p.skillRefs}})});
 try{
  f.c.setDraft({subject:'Manual',message:'My own changes'});
  for(const id of ['s0','s1']){f.d.querySelector('[data-wa-skill="'+id+'"]').click();await tick();}
  await f.submit();
  assert.match(f.d.querySelector('[data-wa-methods]').textContent,/Skill 0/);
  assert.doesNotMatch(f.d.querySelector('[data-wa-methods]').textContent,/Skill 1/);
  f.d.querySelector('[data-wa-discard]').click();
  assert.equal(f.c.state().preview,null);assert.equal(f.c.state().working.message,'My own changes');assert.equal(f.saved(),0);
 }finally{f.close();}
});
test('a revision without the selected skill provenance never reaches Apply',async()=>{
 const f=setup({request:()=>({reply:'Rewritten',draft:{subject:'Updated',message:'Wrong'},provenance:{referenceRevision:1}})});
 try{
  f.d.querySelector('[data-wa-skill]').click();await tick();await f.submit();
  assert.equal(f.c.state().preview,null);assert.match(f.c.state().error,/could not be verified/);assert.equal(f.c.state().working.message,'Original draft');
 }finally{f.close();}
});
test('identical result does not create an artificial revision',async()=>{const f=setup({request:p=>({reply:'Already clear',draft:p.context.currentDraft,provenance:{referenceRevision:1}})});try{await f.submit();assert.equal(f.c.state().canUndo,false);assert.equal(f.c.state().preview,null);assert.match(f.c.state().error,/No useful changes/)}finally{f.close()}});
