const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const plain=value=>JSON.parse(JSON.stringify(value));
async function setup(){
 const dom=new JSDOM('<section id="message-studio"><details></details></section>',{runScripts:'outside-only'}),w=dom.window;
 let sync,rows=[1,2,3,4].map(i=>({id:'s'+i,title:'Skill '+i,enabled:true,status:'Ready',revision:i,active:true})),revision=1;
 const writes=[];
 w.setInterval=fn=>sync=fn;w.LeadIntelServerBridge={session:{authenticated:true,user:{id:'u1'}},workspace:{id:'w1'}};
 w.LeadIntelWritingReferences=require('../writing-references-ui.js');
 w.LeadIntelWritingReferencesApi={createWritingReferencesApi:({workspaceId})=>({
  listSkills:async()=>({skills:workspaceId==='w1'?rows:[],referenceRevision:revision,canManage:true}),
  patchSkill:async(...args)=>writes.push(args),skillDownloadUrl:id=>'/'+id
 })};
 w.eval(fs.readFileSync(require.resolve('../writing-references-loader.js'),'utf8'));await tick();
 return {w,selection:w.LeadIntelWritingReferenceSelection,writes,sync,async publish(value){rows=value;revision++;w.dispatchEvent(new w.Event('focus'));await tick();},close(){w.close();}};
}
test('saved enabled flags never auto-activate skills, reset clears transient choices only',async()=>{
 const f=await setup();try{
  const s=f.selection;assert.deepEqual(plain(s.sessionSnapshot().skillRefs),[]);assert.deepEqual(plain(s.snapshot().sourceRefs),[]);
  assert.equal(s.toggleSkillSession('s1'),true);s.resetSession();assert.deepEqual(plain(s.sessionSnapshot().skillRefs),[]);
  assert.equal(s.snapshot().skills.length,4);assert.deepEqual(f.writes,[]);
 }finally{f.close();}
});
test('zero through three ready skills invalidate generation without persisting activation',async()=>{
 const f=await setup();try{
  let changes=0;f.w.addEventListener('leadintel:writing-references-changed',()=>changes++);
  const s=f.selection;
  for(const id of ['s1','s2','s3'])assert.equal(s.toggleSkillSession(id),true);
  assert.equal(s.toggleSkillSession('s4'),false);assert.equal(changes,3);
  assert.equal(s.toggleSkillSession('s1'),true);assert.equal(s.toggleSkillSession('s4'),true);
  assert.deepEqual(plain(s.sessionSnapshot().skillRefs).map(r=>r.id),['s2','s3','s4']);assert.deepEqual(f.writes,[]);
 }finally{f.close();}
});
test('refresh keeps unchanged skills and prunes revised, removed and disabled selections',async()=>{
 const f=await setup();try{
  const s=f.selection;for(const id of ['s1','s2','s3'])s.toggleSkillSession(id);
  const [a,b,c]=s.snapshot().skills;await f.publish([a,{...b,revision:9},{...c,enabled:false}]);
  assert.deepEqual(plain(s.sessionSnapshot().skillRefs),[{id:'s1',revision:1}]);assert.equal(s.toggleSkillSession('s3'),false);
  await f.publish([]);assert.equal(s.sessionSnapshot().skillRefs.length,0);
 }finally{f.close();}
});
test('changing workspace or user in the same workspace invalidates session selections immediately',async()=>{
 const f=await setup();try{
  const s=f.selection,bridge=f.w.LeadIntelServerBridge;s.toggleSkillSession('s1');bridge.session.user.id='u2';
  assert.equal(s.snapshot().workspaceId,'');assert.equal(s.toggleSkillSession('s1'),false);
  f.sync();await tick();assert.equal(s.snapshot().skillRefs.length,0);s.toggleSkillSession('s2');
  bridge.workspace.id='w2';assert.equal(s.snapshot().skills.length,0);f.sync();await tick();assert.equal(s.snapshot().workspaceId,'w2');
  bridge.workspace.id='w1';f.sync();await tick();assert.equal(s.snapshot().skillRefs.length,0);
 }finally{f.close();}
});
