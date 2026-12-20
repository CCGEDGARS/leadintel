(function(root){
'use strict';
const doc=root.document,loaded=doc?.querySelector('meta[name="leadintel-release"]')?.content;
const valid=value=>/^[a-f0-9]{40}$/.test(String(value||''));
let available='',checking=false,updating=false;
function notice(text='Update available. Save any open settings, then update to load the latest version.'){
  let panel=doc.getElementById('leadintel-release-notice');
  if(!panel){
    panel=doc.createElement('aside');panel.id='leadintel-release-notice';panel.setAttribute('role','status');panel.setAttribute('aria-live','polite');
    panel.style.cssText='position:fixed;bottom:20px;right:20px;z-index:10000;max-width:min(420px,calc(100vw - 40px));padding:16px;border:1px solid #277362;border-radius:12px;background:#fff;color:#182821;box-shadow:0 8px 30px #0002;display:flex;align-items:center;gap:12px;font:14px/1.5 sans-serif';
    const message=doc.createElement('span');message.dataset.releaseMessage='1';panel.appendChild(message);
    const button=doc.createElement('button');button.type='button';button.textContent='Update now';button.style.cssText='padding:10px 14px;border:0;border-radius:8px;background:#0d5d4f;color:white;cursor:pointer;white-space:nowrap';button.addEventListener('click',()=>void update());panel.appendChild(button);doc.body.appendChild(panel);
  }
  panel.querySelector('[data-release-message]').textContent=text;return panel;
}
async function backendLive(requiredCommit,releaseCommit,compatible){
  const intermediate=Array.isArray(compatible)&&compatible.length<=64&&compatible.every(valid)?compatible:[];
  try{const url=new URL('/api/health',root.location.href);url.searchParams.set('check',String(Date.now()));
    const response=await root.fetch(url.href,{cache:'no-store',headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(10000)});
    if(!response.ok)return false;const health=await response.json();return health?.status==='ok'&&(health.release_sha===requiredCommit||health.release_sha===releaseCommit||intermediate.includes(health.release_sha));
  }catch{return false;}
}
async function check(){
  if(!valid(loaded)||checking||doc.visibilityState==='hidden')return false;
  checking=true;
  try{
    const url=new URL('/release.json',root.location.href);url.searchParams.set('check',String(Date.now()));
    const response=await root.fetch(url.href,{cache:'no-store',headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(10000)});
    if(!response.ok)return false;
    const release=await response.json();if(release.service!=='leadintel-customer'||!valid(release.commit))return false;
    // Offer the new page only once the backend it needs is live: when the manifest names the backend commit,
    // the Worker must report that backend source or the exact incoming app SHA (a redeploy can use the full app
    // revision even if the last backend-changing commit is older), or a compatible intermediate revision
    // proven by the build's first-parent history. Never accept an unrelated Worker release.
    if(release.commit!==loaded&&valid(release.backend_commit)&&!await backendLive(release.backend_commit,release.commit,release.compatible_backend_commits))return false;
    available=release.commit===loaded?'':release.commit;
    if(available){notice();}else doc.getElementById('leadintel-release-notice')?.remove();
    return Boolean(available);
  }catch{return false;}finally{checking=false;}
}
async function update(){
  if(!available||updating)return false;
  updating=true;const panel=notice('Preparing update…'),button=panel.querySelector('button');button.disabled=true;
  try{
    const persistence=root.LeadIntelWorkspacePersistence;
    if(doc.querySelector('dialog[open]')||['mw-subject-cancel'].some(id=>{const e=doc.getElementById(id);return e&&!e.hidden;}))throw Error('Finish or close the open editor before updating.');
    if(root.LeadIntelMessageDraftRecovery?.beforeUpdate()===false)throw Error('Browser recovery could not save your message. Keep this page open and use Save draft before updating.');
    if(!persistence?.hasUnsavedChanges)throw Error('Workspace is still loading. Try Update now again in a moment.');
    if(persistence.hasUnsavedChanges()){
      notice('Saving your changes before updating…');
      const saved=await persistence.saveWorkspace({automatic:true});
      if(!saved||persistence.hasUnsavedChanges()){
        // A sync conflict blocks every cloud save, and the fix for the
        // conflict may be in the update itself: requiring the save first
        // deadlocks the page. Local changes live in browser storage and
        // survive the navigation, so update anyway and let the new version
        // resolve the conflict.
        if(!root.LeadIntelServerBridge?.conflict)throw Error('Save your changes before updating. They are still kept in this browser.');
        notice('Cloud sync is blocked by a sync conflict. Updating anyway — your changes stay in this browser; resolve the conflict after the update.');
      }
    }
    const url=new URL(root.location.href);url.searchParams.set('release',available);root.location.assign(url.href);return true;
  }catch(error){notice(error.message||'Unable to update. Your changes are preserved.');return false;}finally{updating=false;button.disabled=false;}
}
root.LeadIntelReleaseFreshness={check,update};
if(doc&&valid(loaded)){
  root.addEventListener?.('focus',()=>void check());root.addEventListener?.('pageshow',()=>void check());root.addEventListener?.('leadintel:settings-opened',()=>void check());
  doc.addEventListener('visibilitychange',()=>{if(doc.visibilityState==='visible')void check();});
  root.addEventListener?.('leadintel:server-synced',()=>check());
  root.addEventListener?.('leadintel:server-ready',()=>check());
  root.setInterval?.(()=>void check(),60000);
  if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',()=>void check(),{once:true});else void check();
}
})(typeof window!=='undefined'?window:globalThis);
