(function(root){
 'use strict';
 if(!root.document)return;
 const selected=new Map();
 let workspace='',owner='',instance,host,generation=0,pollAt=0,retryDelay=0,processing=false;
 let skills=[],referenceRevision=null;
 function identity(){
  const bridge=root.LeadIntelServerBridge;
  return bridge?.session?.authenticated&&bridge.workspace?.id?
   JSON.stringify([bridge.workspace.id,bridge.session.user?.id,bridge.workspace.role]):'';
 }
 const valid=()=>Boolean(owner)&&identity()===owner;
 const eligible=s=>s.status==='Ready'&&s.enabled;
 function changed(){
  instance?.syncSelection?.();
  root.dispatchEvent(new root.CustomEvent('leadintel:writing-references-changed',{detail:{workspaceId:workspace,referenceRevision}}));
 }
 function resetSession(){if(selected.size){selected.clear();changed();}return true;}
 function toggleSkillSession(id){
  const skill=skills.find(s=>s.id===id);
  if(!valid()||!skill||!eligible(skill))return false;
  if(selected.has(id))selected.delete(id);
  else if(selected.size<3)selected.set(id,skill.revision);
  else return false;
  changed();
  return true;
 }
 function snapshot(){
  const current=valid(),rows=current?skills:[];
  return {workspaceId:current?workspace:'',referenceRevision:current?referenceRevision:null,
   sourceRefs:[],cards:[],skills:rows.map(s=>({...s,selected:selected.has(s.id)})),
   skillRefs:rows.filter(s=>eligible(s)&&selected.get(s.id)===s.revision).map(({id,revision})=>({id,revision}))};
 }
 function sync(){
  const studio=root.document.getElementById('message-studio'),next=identity();
  if(!studio||!next||owner!==next||!host?.isConnected){
   generation++;
   instance?.destroy();instance=null;host?.remove();host=null;
   selected.clear();skills=[];workspace='';owner='';referenceRevision=null;retryDelay=0;processing=false;
   if(!studio||!next)return;
   const panel=root.document.getElementById('mw-writing-reference-host')||studio.querySelector('details');
   if(!panel)return;
   host=root.document.createElement('div');host.id='writing-reference-cards';panel.append(host);
   workspace=root.LeadIntelServerBridge.workspace.id;owner=next;
   const ticket=generation,current=()=>generation===ticket&&valid();
   const api=root.LeadIntelWritingReferencesApi.createWritingReferencesApi({workspaceId:workspace});
   instance=root.LeadIntelWritingReferences.mountSkillLibrary({root:host,api,current,selected,toggleSkillSession,onChange(data){
    if(!current())return;
    if(data.refreshFailed){retryDelay=Math.min(60000,(retryDelay||2500)*2);return;}
    retryDelay=0;
    const before=JSON.stringify([referenceRevision,skills]);
    referenceRevision=data.referenceRevision;
    skills=[...(data.builtIns||[]),...data.skills];
    for(const [id,revision] of selected)if(!skills.some(s=>s.id===id&&s.revision===revision&&eligible(s)))selected.delete(id);
    processing=skills.some(s=>['Preparing','Processing','Deleting'].includes(s.status));
    const summary=root.document.getElementById('mw-reference-count');
    if(summary)summary.textContent=data.skills.length+' / '+(data.limit||30)+' · My Skills';
    if(before!==JSON.stringify([referenceRevision,skills]))changed();
   }});
   pollAt=Date.now();instance.refresh();
  }else if((processing||retryDelay)&&Date.now()-pollAt>=(retryDelay||5000)){
   pollAt=Date.now();instance.refresh();
  }
 }
 root.LeadIntelWritingReferenceSelection={snapshot,sessionSnapshot:snapshot,resetSession,toggleSkillSession};
 root.setInterval(sync,2500);
 root.addEventListener('focus',()=>{if(valid())instance?.refresh();else sync();});
 sync();
})(window);
