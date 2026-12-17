const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const tick=()=>new Promise(r=>setImmediate(r));
const base={referenceRevision:1,canManage:true,skills:[],builtIns:[{id:'a',revision:1,status:'Ready',enabled:true,title:'Clarity',builtIn:true}]};
function setup(api){
 const w=new JSDOM('<section id="message-studio"><details open><summary>Library</summary></details></section>',{runScripts:'outside-only'}).window;
 let sync;
 w.setInterval=fn=>sync=fn;w.LeadIntelServerBridge={session:{authenticated:true,user:{id:'u1'}},workspace:{id:'w1'}};
 w.LeadIntelWritingReferences=require('../writing-references-ui.js');
 w.LeadIntelWritingReferencesApi={createWritingReferencesApi:({workspaceId})=>({skillDownloadUrl:id=>'/'+id,...api(workspaceId)})};
 w.eval(fs.readFileSync(require.resolve('../writing-references-loader.js'),'utf8'));
 return {w,sync,d:w.document,q:s=>w.document.querySelector(s),snapshot:()=>w.LeadIntelWritingReferenceSelection.snapshot(),close:()=>w.close()};
}
test('owner imports pasted instructions and selects built-in and custom skills without a book request',async()=>{
 const sent=[];
 const f=setup(()=>({listSkills:async()=>base,importSkill:async body=>{
  sent.push(body);return {...base,skills:[{id:'b',revision:1,status:'Ready',enabled:true,title:'Customer voice'}]};
 }}));
 try{
  await tick();assert.equal(f.q('input[type=file]').accept,'.md,.zip');
  assert.equal(f.q('[data-upload],[data-library-tab=books],[data-book-title]'),null);assert.doesNotMatch(f.d.body.textContent,/book|pdf/i);
  f.q('[data-skill-paste]').value='# Customer voice\nUse the reader’s own terms.';f.q('[data-skill-import]').click();await tick();
  assert.equal(sent.length,1);assert.match(sent[0].text,/Customer voice/);assert.equal(f.snapshot().skills.length,2);
  assert.equal(f.snapshot().skillRefs.length,0);assert.equal(f.q('[data-skill-paste]').value,'');
  for(const id of ['a','b'])assert.equal(f.w.LeadIntelWritingReferenceSelection.toggleSkillSession(id),true);
  assert.equal(f.snapshot().skillRefs.length,2);assert.equal(f.snapshot().sourceRefs.length,0);
 }finally{f.close();}
});
test('failed import preserves pasted text, file input and existing cards across focus refresh',async()=>{
 const f=setup(()=>({listSkills:async()=>base,importSkill:async()=>{throw Error('Missing instructions');}}));
 try{
  await tick();const input=f.q('[data-skill-file]'),paste=f.q('[data-skill-paste]');paste.value='Keep this';
  f.q('[data-skill-import]').click();await tick();assert.match(f.q('[role=alert]').textContent,/Missing instructions/);
  f.w.dispatchEvent(new f.w.Event('focus'));await tick();assert.equal(f.q('[data-skill-file]'),input);assert.equal(paste.value,'Keep this');assert.equal(f.snapshot().skills.length,1);
 }finally{f.close();}
});
test('late first load from a previous identity cannot repopulate the new workspace or expose controls to a member',async()=>{
 let resolve;
 const f=setup(id=>({listSkills:async()=>id==='w1'?new Promise(r=>resolve=r):{...base,canManage:false}}));
 try{
  f.w.LeadIntelServerBridge.workspace.id='w2';f.sync();await tick();
  resolve({...base,skills:[{title:'Secret'}]});await tick();assert.equal(f.snapshot().workspaceId,'w2');
  assert.equal(f.q('form').hidden,true);assert.doesNotMatch(f.d.body.textContent,/Secret|Delete|Disable/);
 }finally{f.close();}
});
