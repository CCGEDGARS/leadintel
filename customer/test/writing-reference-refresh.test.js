const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
async function fixture(){
 const dom=new JSDOM('<section id="message-studio"><details></details></section>',{runScripts:'outside-only'}),w=dom.window;
 let sync,now=1000,failSkills=true,calls=0,card={id:'guide',title:'Guide',enabled:true,status:'Processing',revision:1};
 w.Date.now=()=>now;w.setInterval=fn=>sync=fn;w.LeadIntelServerBridge={session:{authenticated:true},workspace:{id:'w1'}};
 w.LeadIntelWritingReferences=require('../writing-references-ui.js');
 w.LeadIntelWritingReferencesApi={createWritingReferencesApi:({onResult})=>({
  listSkills:async()=>{calls++;if(failSkills)throw Error('Temporary skills failure');return {skills:[{...card}],referenceRevision:1,canManage:true};},
  skillDownloadUrl:id=>'/'+id
 })};
 const changes=[];w.addEventListener('leadintel:writing-references-changed',()=>changes.push(w.LeadIntelWritingReferenceSelection.sessionSnapshot()));
 w.eval(fs.readFileSync(require.resolve('../writing-references-loader.js'),'utf8'));await settle();
 return {w,changes,get calls(){return calls;},recover(){failSkills=false;},ready(){card={...card,status:'Ready',revision:2,summary:'Ask a clear question.'};},async advance(ms=61000){now+=ms;sync();await settle();},close(){w.close();}};
}
test('an initial library outage retries without focus or reload and stops polling once settled',async()=>{
 const f=await fixture();try{
  assert.match(f.w.document.body.textContent,/Retrying shortly/);f.recover();f.ready();await f.advance();
  assert.equal(f.calls,2);assert.equal(f.w.LeadIntelWritingReferenceSelection.sessionSnapshot().skills[0].status,'Ready');
  assert.doesNotMatch(f.w.document.body.textContent,/Retrying shortly/);await f.advance();assert.equal(f.calls,2);
 }finally{f.close();}
});
test('background completion notifies the assistant after a temporary service outage',async()=>{
 const f=await fixture();try{
  f.recover();f.w.dispatchEvent(new f.w.Event('focus'));await settle();assert.equal(f.changes.at(-1).skills[0].status,'Processing');
  f.ready();await f.advance();assert.equal(f.changes.at(-1).skills[0].status,'Ready');
  assert.equal(f.w.LeadIntelWritingReferenceSelection.toggleSkillSession('guide'),true);
  assert.equal(f.w.LeadIntelWritingReferenceSelection.sessionSnapshot().skillRefs[0].revision,2);
 }finally{f.close();}
});
test('a focused library tab does not freeze progress, while editing details still protects unsaved text',async()=>{
 const f=await fixture();try{
  f.recover();f.w.dispatchEvent(new f.w.Event('focus'));await settle();
  f.w.document.querySelector('[data-skill-file]').focus();f.ready();await f.advance();
  assert.equal(f.w.LeadIntelWritingReferenceSelection.sessionSnapshot().skills[0].status,'Ready');
  const title=f.w.document.querySelector('[data-skill-paste]');title.focus();title.value='Unsaved title';
  f.w.dispatchEvent(new f.w.Event('focus'));await settle();assert.equal(f.w.document.querySelector('[data-skill-paste]'),title);assert.equal(title.value,'Unsaved title');
 }finally{f.close();}
});
