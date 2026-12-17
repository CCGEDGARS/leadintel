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
  f.q('[data-activate-skill="b"]').click();
  assert.equal(f.q('[data-activate-skill="b"]').getAttribute('aria-pressed'),'true');
  assert.equal(f.w.LeadIntelWritingReferenceSelection.toggleSkillSession('a'),true);
  assert.equal(f.q('[data-activate-skill="a"]').getAttribute('aria-pressed'),'true');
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
test('private skill manager safely views and downloads, prunes activation on disable and checks revisions on delete',async()=>{
 const calls=[];let row={id:'own',title:'Private writing',status:'Ready',revision:1,enabled:true};
 const list=()=>({...base,skills:row?[row]:[]});
 const f=setup(()=>({
  listSkills:async()=>list(),viewSkill:async()=>({skill:row,markdown:'<img src=x onerror=run()>',methods:[{id:'m',markdown:'Use a question.'}]}),
  patchSkill:async(id,change)=>{calls.push(['patch',id,change.expectedRevision]);row={...row,revision:row.revision+1,enabled:change.enabled};return list();},
  deleteSkill:async(id,change)=>{calls.push(['delete',id,change.expectedRevision]);row=null;return list();}
 }));
 try{
  await tick();const card=()=>f.q('[data-skill-id="own"]');
  const action=async label=>{[...card().querySelectorAll('button')].find(el=>el.textContent===label).click();await tick();};
  await action('View');assert.match(card().querySelector('pre').textContent,/img src/);assert.equal(card().querySelector('img'),null);
  assert.equal(card().querySelector('a').getAttribute('href'),'/own');
  await action('Activate for this script');assert.equal(f.snapshot().skillRefs.length,1);
  await action('Disable');assert.equal(f.snapshot().skillRefs.length,0);assert.equal(card().querySelector('[data-activate-skill]'),null);
  await action('Enable');assert.equal(f.snapshot().skillRefs.length,0);
  let nativeCalls=0;f.w.confirm=()=>{nativeCalls++;return true;};
  f.w.LeadIntelDialogs=undefined;await action('Delete');assert.ok(card());assert.equal(nativeCalls,0);
  f.w.LeadIntelDialogs={confirm:async()=>false};await action('Delete');assert.ok(card());
  f.w.LeadIntelDialogs.confirm=async()=>true;await action('Delete');assert.equal(card(),null);
  assert.deepEqual(calls,[['patch','own',1],['patch','own',2],['delete','own',3]]);
  assert.ok(f.q('[data-skill-id="a"]'));
 }finally{f.close();}
});
