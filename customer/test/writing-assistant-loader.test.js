const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
test('real loader publishes complete skill state before activation events and invalidates on disabled revision',async()=>{
 const dom=new JSDOM('<section id="message-studio"><details id="mw-writing-reference-host"></details></section><section id="mw-writing-assistant"></section>',{runScripts:'outside-only'}),w=dom.window;
 w.setInterval=()=>{};w.LeadIntelServerBridge={session:{authenticated:true},workspace:{id:'w1'}};
 let revision=1;
 w.LeadIntelWritingReferencesApi={createWritingReferencesApi:()=>({
  listSkills:async()=>({referenceRevision:revision,skills:[{id:'a',revision,title:'Opening',enabled:revision===1,status:'Ready'}]}),skillDownloadUrl:()=>'/zip'
 })};
 w.LeadIntelWritingReferences=require('../writing-references-ui.js');
 const snapshots=[];
 w.addEventListener('leadintel:writing-references-changed',()=>snapshots.push(w.LeadIntelWritingReferenceSelection.snapshot()));
 w.eval(fs.readFileSync(require.resolve('../writing-references-loader.js'),'utf8'));await new Promise(r=>setImmediate(r));
 const s=w.LeadIntelWritingReferenceSelection;
 assert.equal(snapshots[0].skills[0].title,'Opening');assert.equal(s.toggleSkillSession('a'),true);assert.equal(snapshots[1].skillRefs[0].id,'a');
 revision++;w.dispatchEvent(new w.Event('focus'));await new Promise(r=>setImmediate(r));
 assert.equal(snapshots.at(-1).skillRefs.length,0);assert.equal(snapshots.at(-1).referenceRevision,2);
 assert.equal(s.toggleSkillSession('a'),false);w.close();
});
