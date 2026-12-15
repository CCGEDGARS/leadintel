'use strict';
// The worker receives only the value to encode. It has no workspace storage,
// authentication, or network operations beyond loading the shared codec.
importScripts('./state-budget.js?v=20261020-workspace-worker-v1&research-storage=20261101-v1&workspace-transfer=20261110-v1&byte-decode=20261117-v1&save-body=20261215-v1');
importScripts('./workspace-patch.js?v=20261215-worker-v1');
// The last workspace the server acknowledged, restored and normalized, kept
// here so each changed-parts save avoids decompressing it on the page thread.
// One workspace at a time: switching workspaces replaces the entry.
let saveBase=null,pendingSaveBase=null;
async function prepareWorkspaceSaveBody(value){
  const budget=self.LeadIntelStateBudget,tools=self.LeadIntelWorkspacePatch;
  const next=value&&typeof value.next==='object'?value.next:null;
  if(!next||typeof next.payload!=='object'||next.payload===null)throw new Error('Workspace save body is missing its payload');
  const workspaceId=String(value.workspaceId||''),baseVersion=Number(next.version);
  const fullBody=JSON.stringify(next);
  const restoredNext=tools.normalize(budget.restoreFromSync(next.payload));
  const ackText=budget.orderedWorkspaceText(next.payload);
  let ackHash=null;
  try{
    const digest=await self.crypto.subtle.digest('SHA-256',new TextEncoder().encode(ackText));
    ackHash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  }catch{ackHash=null;}
  let patched=null;
  if(value.patchWanted===true&&Number.isSafeInteger(baseVersion)){
    let base=saveBase&&saveBase.workspaceId===workspaceId&&saveBase.version===baseVersion?saveBase.target:null;
    if(!base&&typeof value.baseText==='string'&&value.baseText){
      try{base=tools.normalize(budget.restoreFromSync(JSON.parse(value.baseText)));}catch{base=null;}
    }
    if(base){
      const patch=await tools.createPatch(base,restoredNext);
      const body=JSON.stringify({...next,payload:patch});
      if(body.length*2<fullBody.length)patched={body,bytes:body.length};
    }
  }
  pendingSaveBase=Number.isSafeInteger(baseVersion)?{workspaceId,version:baseVersion+1,target:restoredNext}:null;
  return {fullBody,patched,ackHash};
}
function promoteWorkspaceSaveBase(value){
  const workspaceId=String(value?.workspaceId||''),version=Number(value?.version);
  if(pendingSaveBase&&pendingSaveBase.workspaceId===workspaceId&&pendingSaveBase.version===version){saveBase=pendingSaveBase;pendingSaveBase=null;return true;}
  if(saveBase&&saveBase.workspaceId===workspaceId&&saveBase.version===version)return true;
  return false;
}
self.onmessage=function(event){
  const {id,operation,value,options}=event.data||{};
  Promise.resolve().then(()=>{
    if(operation==='prepareWorkspaceSaveBody')return prepareWorkspaceSaveBody(value);
    if(operation==='promoteWorkspaceSaveBase')return promoteWorkspaceSaveBase(value);
    if(!['prepareForSync','packWorkspaceSnapshot','packRecoveryRecord'].includes(operation))throw new Error('Unsupported workspace encoding operation');
    return self.LeadIntelStateBudget[operation](value,options);
  }).then(result=>{self.postMessage({id,result});},cause=>{self.postMessage({id,error:String(cause?.message||'Workspace encoding failed')});});
};
