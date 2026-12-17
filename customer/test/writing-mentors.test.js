const test=require('node:test'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const {mountWritingAssistant}=require('../writing-assistant-ui.js'),{mountWritingReferences}=require('../writing-references-ui.js');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function setup(options={}){const dom=new JSDOM('<section id="mw-writing-assistant"></section><details id="mw-writing-references"><summary>Content Library</summary><input type="file" data-upload="2"></details>',{pretendToBeVisual:true});let calls=[];let state={scope:'w:buyer',messages:[],busy:false,working:{subject:'Hello',message:'Preserve my exact draft'},original:{subject:'Hello',message:'Preserve my exact draft'}};const c={state:()=>state,ask:async text=>{calls.push(text);},applyPreview(){},discardPreview(){},cancel(){}};const ui=mountWritingAssistant(dom.window.document,c,options);return{dom,d:dom.window.document,ui,calls,setState:value=>state={...state,...value},close(){ui.destroy();dom.window.close();}};}
const skill={id:'a',title:'Brief opening',revision:1,status:'Ready',enabled:true};
test('both skill collections are visible. No book, PDF or discussion control is mounted',()=>{
 const f=setup({skills:()=>[{...skill,id:'default',builtIn:true},skill]});
 try{
  const area=f.d.querySelector('.wa-conversation');
  assert.deepEqual([...area.querySelectorAll('.wa-skill-group')].map(e=>e.textContent),['LeadIntel Skills','My Skills']);
  assert.equal(area.querySelector('[data-wa-books],[data-wa-book-slot],[data-wa-book-ask],.wa-mentors'),null);
  assert.doesNotMatch(area.textContent,/book knowledge|PDF|discuss/i);
  assert.equal(f.calls.length,0);
 }finally{f.close();}
});
test('selection waits for activation, blocks repeated clicks and never rewrites the draft',async()=>{
 let resolve,called=0;
 const a=setup({skills:()=>[skill],activateSkill:async()=>{called++;return new Promise(r=>resolve=r);}});
 try{
  a.d.querySelector('[data-wa-skill]').click();a.d.querySelector('[data-wa-skill]').click();
  assert.equal(called,1);assert.equal(a.d.querySelector('[data-wa-skill]').disabled,true);
  resolve(false);await tick();assert.match(a.d.querySelector('.wa-skill-selection [role=alert]').textContent,/Ready/);
  assert.equal(a.d.querySelector('[data-wa-edit-body]').value,'Preserve my exact draft');assert.equal(a.calls.length,0);
 }finally{a.close();}
});
test('processing and disabled methods cannot be activated',()=>{
 const a=setup({skills:()=>[{...skill,status:'Processing'},{...skill,id:'b',enabled:false}]});
 try{assert.deepEqual([...a.d.querySelectorAll('[data-wa-skill]')].map(el=>el.disabled),[true,true]);}finally{a.close();}
});
test('workspace skill titles and descriptions stay inert and clear on context change',()=>{
 let rows=[{...skill,title:'<img src=x>',description:'<script>run()</script>'}];
 const a=setup({skills:()=>rows});
 try{
  assert.equal(a.d.querySelector('.wa-skill-list img,.wa-skill-list script'),null);
  assert.match(a.d.querySelector('.wa-skill-list').textContent,/img src/);rows=[];a.setState({scope:'w:other'});a.ui.render();
  assert.doesNotMatch(a.d.querySelector('.wa-skill-list').textContent,/img src/);
 }finally{a.close();}
});
test('shelf activation shares revision checks and the library operation lock',async()=>{const dom=new JSDOM('<div id="sources"></div>'),root=dom.window.document.querySelector('div');let resolve,patches=[];const app=mountWritingReferences({root,api:{list:async()=>({cards:[{id:'a',slot:1,status:'Ready',active:false,revision:7},{id:'b',slot:2,status:'Processing',revision:2}],referenceRevision:1}),patch:(id,body)=>{patches.push({id,body});return new Promise(r=>resolve=()=>r({cards:[{id:'a',slot:1,status:'Ready',active:true,revision:8}],referenceRevision:2}));}}});try{await app.refresh();assert.equal(await app.setActive('b',true),false);const pending=app.setActive('a',true);assert.equal(await app.setActive('a',true),false);assert.deepEqual(patches,[{id:'a',body:{expectedRevision:7,active:true}}]);resolve();assert.equal(await pending,true);assert.equal(root.querySelector('[data-active]'),null);assert.ok(root.querySelector('[data-delete]'));}finally{app.destroy();dom.window.close();}});
test('opening starts at the skill list, unrelated renders preserve its position, and new replies can scroll into view',()=>{const a=setup();try{const stream=a.d.querySelector('.wa-conversation-stream');Object.defineProperties(stream,{scrollHeight:{value:1000,configurable:true},clientHeight:{value:200,configurable:true}});stream.scrollTop=0;a.ui.render();assert.equal(stream.scrollTop,0);a.setState({messages:[{role:'assistant',content:'A new answer'}]});stream.scrollTop=800;a.ui.render();assert.equal(stream.scrollTop,1000);stream.scrollTop=50;a.ui.render();assert.equal(stream.scrollTop,50);a.setState({scope:'new:buyer',messages:[]});a.ui.render();assert.equal(stream.scrollTop,0);}finally{a.close();}});
