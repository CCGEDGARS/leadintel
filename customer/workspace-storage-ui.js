(function(root){
 'use strict';
 if(root.LeadIntelStorage)return;
 const document=root.document,apiBase='https://leadintel-api.edgars-7e7.workers.dev';
 let data=null,dataContext='',error='',epoch=0,busy=false,refreshTimer=null,blockedContext='';
 const bridge=()=>root.LeadIntelServerBridge;
 const signedIn=()=>Boolean(bridge()?.session?.authenticated&&bridge()?.workspace?.id&&bridge()?.ready!==false);
 const context=()=>signedIn()?`${bridge().session.user?.id||''}:${bridge().workspace.id}:${bridge().workspace.role||''}`:'';
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const bytes=value=>{const n=Math.max(0,Number(value)||0);if(n>=1e9)return `${+(n/1e9).toFixed(2)} GB`;if(n>=1e6)return `${+(n/1e6).toFixed(2)} MB`;if(n>=1e3)return `${+(n/1e3).toFixed(1)} KB`;return `${n} B`;};
 function scoped(){return dataContext===context()?data:null;}
 function attentionItems(){
  if(!signedIn())return [];
  const status=scoped(),items=[];
  if(status?.billing?.payment_issue)items.push({id:'storage-payment',severity:'error',title:'Storage payment needs attention',detail:'Update the payment method in Settings → Storage. Existing data is preserved.',target:{type:'settings'}});
  if(status&&(status.records.state==='full'||status.files.state==='full'||blockedContext===context()))items.push({id:'storage-full',severity:'error',title:'Storage limit needs attention',detail:'New storage growth is paused. Open Settings → Storage to upgrade or reduce stored content.',target:{type:'settings'}});
  else if(status&&(status.records.state==='warning'||status.files.state==='warning'))items.push({id:'storage-warning',severity:'recommendation',title:'Storage is nearing its allowance',detail:'At least 80% is used. Review your allowance in Settings → Storage.',target:{type:'settings'}});
  if(error)items.push({id:'storage-connection',severity:'recommendation',title:'Storage status needs a recheck',detail:'The usage check could not connect. Retry in Settings → Storage.',target:{type:'settings'}});
  if(status?.billing?.available===false)items.push({id:'storage-billing-connection',severity:'recommendation',title:'Storage billing is temporarily unavailable',detail:'Usage and saved data remain available. Retry billing in Settings → Storage.',target:{type:'settings'}});
  return items;
 }
 function meter(label,m){const used=bytes(m.used_bytes),limit=bytes(m.limit_bytes);return `<div class="storage-meter ${Number(m.percent)>=95?'is-critical':Number(m.percent)>=80?'is-warning':''}"><div><strong>${label}</strong><span>${m.measured===false?'Calculating existing usage…':`${used} / ${limit} · ${Number(m.percent)||0}% used`}</span></div>${m.measured===false?'':`<progress max="${Number(m.limit_bytes)}" value="${Math.min(Number(m.used_bytes),Number(m.limit_bytes))}" aria-label="${label}: ${used} of ${limit}"></progress>`}</div>`;}
 function priceLabel(status){const price=status.upgrade?.price;if(!price)return 'Price unavailable';return `${new Intl.NumberFormat('en-IE',{style:'currency',currency:price.currency}).format(price.amount_minor/100)}/month${price.tax_behavior==='inclusive'?' · VAT included':price.tax_behavior==='exclusive'?' · before applicable tax':''}`;}
 // What fills the allowance, how fast it grows and what automatic clean-up
 // removed, so the owner can see storage is managed before any upsell.
 function summary(status){
  const s=status?.summary;if(!s||!Array.isArray(s.areas))return '';
  const rows=s.areas.map(row=>`<li><span>${esc(row.label)}</span><strong>${bytes(row.bytes)}</strong></li>`).join('');
  const growth=s.find_buyers_runs_sampled?`<p class="storage-note" data-storage-growth>Each Find buyers run now keeps about ${bytes(s.find_buyers_per_run_bytes)} (average of the last ${Number(s.find_buyers_runs_sampled)} runs).</p>`:'';
  const cleaned=`<p class="storage-note" data-storage-cleaned>Cleaned automatically in the last 30 days: ${bytes(s.cleaned_last_30_days_bytes)}.</p>`;
  return `<div class="storage-summary" data-storage-summary><strong>What uses CRM &amp; workspace data</strong><ul>${rows}</ul>${growth}${cleaned}<small>${esc(s.retention||'')}</small></div>`;
 }
 // Storage Plus is offered only when it is actually needed (80%+ of an
 // allowance, a quota block) or already bought.
 function upsellNeeded(status){return Boolean(status&&(Number(status.records?.percent)>=80||Number(status.files?.percent)>=80||status.records?.state==='full'||status.files?.state==='full'||blockedContext===context()||status.plan?.key==='plus'||status.billing?.payment_issue));}
 let billingContext='',billingError='';
 function render(){
  const host=document.getElementById('workspace-storage-card');if(!host)return;
  const status=scoped(),issues=attentionItems(),red=issues.some(x=>x.severity==='error');
  host.className='workspace-storage-card'+(red?' is-error':issues.length?' is-warning':'');
  const title=`<div class="storage-card-head"><div><span class="eyebrow">Your workspace</span><h3>Storage</h3></div><span class="storage-plan">${esc(status?.plan?.name||'Included')}</span></div>`;
  if(!signedIn()){host.innerHTML=title+'<p>Sign in to view your private storage usage.</p><p class="storage-note">Workspace members share the storage allowance.</p>';return;}
  if(billingContext!==context())billingError='';
  const owner=bridge().workspace.role==='owner';
  host.innerHTML=title+`${status?meter('CRM & workspace data',status.records)+meter('Files',status.files):'<p role="status">Checking storage usage…</p>'}
   ${status?.billing?.payment_issue?'<p class="storage-alert" role="alert">Storage payment needs attention. Update your payment method. Saved data is preserved.</p>':''}
   ${status&&(status.records.state==='full'||status.files.state==='full'||blockedContext===context())?'<p class="storage-alert" role="alert">The storage allowance blocks new growth. Upgrade or reduce stored content. Existing data remains readable.</p>':''}
   <p data-storage-connection class="${error?'is-warning':''}" role="status">${error?'Storage check could not connect. Reopen Storage to try again.':''}</p>
   ${summary(status)}
   ${upsellNeeded(status)?`<div class="storage-upgrade"><strong>Storage Plus</strong><span>${status?bytes(status.upgrade.records_limit_bytes)+' of CRM/workspace data + '+bytes(status.upgrade.files_limit_bytes)+' of files':''}</span><small>${esc(status?priceLabel(status):'Checking upgrade availability…')}</small></div>`:''}


   ${status?.billing?.available===false?`<p class="storage-setup is-warning" role="status">${esc(status.billing.message||'Storage billing is temporarily unavailable. Your usage and saved data remain available.')}</p>`:''}
   ${billingError?'<p role="alert">'+esc(billingError)+'</p>':''}
   ${status?.billing?.setup_required&&owner?'<p role="status">Stripe checkout is awaiting billing setup.</p>':''}
   <div class="storage-actions">
    ${owner&&status?.billing.can_upgrade&&upsellNeeded(status)?'<button class="ai-settings-btn primary" data-storage-action="checkout" type="button" '+(busy?'disabled':'')+'>Buy storage</button>':''}
    ${owner&&!status?.billing.can_upgrade&&status?.billing.can_manage?'<button class="ai-settings-btn primary" data-storage-action="portal" type="button" '+(busy?'disabled':'')+'>Manage billing</button>':''}
    ${status?'<button type="button" class="ai-settings-btn" data-storage-action="manage">Manage storage</button>':''}
   </div>
   ${bridge()?.workspace?.role!=='owner'?'<small>Only the workspace owner can change its storage plan.</small>':''}`;

 }
 function changed(){render();root.dispatchEvent(new root.CustomEvent('leadintel:storage-status-changed'));}
 // Details (breakdown, growth, cleaned) are read only while the card is shown:
 // background sync refreshes stay cheap.
 function wantsDetail(force){const card=document.getElementById('workspace-storage-card');return Boolean(card&&!card.hasAttribute('data-settings-hidden')&&(force||card.offsetParent));}
 async function refresh(options={}){
  const requested=context(),requestEpoch=++epoch;
  if(!requested){data=null;dataContext='';error='';changed();return;}
  try{
   const response=await root.fetch(`${apiBase}/api/storage/status?workspace_id=${encodeURIComponent(bridge().workspace.id)}${wantsDetail(options?.detail===true)?'&detail=1':''}`,{credentials:'include',headers:{Accept:'application/json'}});
   const next=await response.json();if(requestEpoch!==epoch||context()!==requested)return;
   if(!response.ok||next.workspace_id!==bridge().workspace.id)throw Error('Storage status unavailable');
   if(data&&blockedContext===requested&&(next.plan.key!==data.plan.key||next.records.limit_bytes>data.records.limit_bytes||next.files.limit_bytes>data.files.limit_bytes||next.records.used_bytes<data.records.used_bytes||next.files.used_bytes<data.files.used_bytes))blockedContext='';
   data=next;dataContext=requested;error='';changed();
  }catch{if(requestEpoch!==epoch||context()!==requested)return;error='unavailable';changed();}
 }
 async function action(kind){
  if(kind==='manage')return root.LeadIntelStorageManagement?.open();
  const requested=context(),status=scoped();
  if(!requested||busy)return;
  if(!status||bridge().workspace.role!=='owner'||!['checkout','portal'].includes(kind))return;
  if(!(kind==='checkout'?status.billing.can_upgrade:status.billing.can_manage))return;
  billingContext=requested;billingError='';
  busy=true;render();
  try{
   const response=await root.fetch(`${apiBase}/api/storage/${kind}?workspace_id=${encodeURIComponent(bridge().workspace.id)}`,{method:'POST',credentials:'include',headers:{'Content-Type':'application/json',Accept:'application/json'},body:'{}'});
   const result=await response.json();if(context()!==requested)return;
   if(!response.ok){billingError=result.error||'Stripe could not open billing. Try again.';return;}
   const url=new URL(result.url);if(url.protocol!=='https:'||url.username||url.password||!['checkout.stripe.com','billing.stripe.com'].includes(url.hostname))throw Error('Invalid billing destination');
   root.location.assign(url.toString());
  }catch{if(context()===requested){billingError='Stripe could not open billing. Try again.';changed();}}
  finally{if(context()===requested){busy=false;render();}}
 }
 function mount(){
  const drawer=document.getElementById('ai-settings-drawer');if(!drawer||document.getElementById('workspace-storage-card'))return;
  if(!document.querySelector('[data-workspace-storage-css]')){const css=document.createElement('link');css.rel='stylesheet';css.href='workspace-storage.css?v=20261211-summary';css.dataset.workspaceStorageCss='1';document.head.appendChild(css);}
  const card=document.createElement('section');card.id='workspace-storage-card';card.setAttribute('aria-label','Workspace storage');
  const anchor=document.getElementById('communication-integration-heading')?.closest('section')||document.getElementById('ai-engine-summary');if(anchor)anchor.insertAdjacentElement('afterend',card);else drawer.appendChild(card);
  card.addEventListener('click',event=>{const button=event.target.closest('[data-storage-action]');if(button){event.preventDefault();void action(button.dataset.storageAction);}});render();
 }
 function scheduleRefresh(){clearTimeout(refreshTimer);refreshTimer=root.setTimeout(()=>void refresh(),500);}
 root.LeadIntelStorage={refresh,attentionItems};
 root.addEventListener('leadintel:settings-opened',()=>{mount();void refresh({detail:true});});
 root.addEventListener('leadintel:settings-tab-selected',event=>{if(event.detail?.tab==='storage'){mount();void refresh({detail:true});}});
 root.addEventListener('leadintel:server-ready',()=>{mount();void refresh();});
 root.addEventListener('leadintel:workspace-changed',()=>{++epoch;data=null;dataContext='';error='';blockedContext='';busy=false;changed();});
 root.addEventListener('leadintel:server-synced',scheduleRefresh);
 root.addEventListener('leadintel:storage-quota-rejected',event=>{if(signedIn()&&event.detail?.workspaceId===bridge().workspace.id&&event.detail.context===context()){blockedContext=context();changed();scheduleRefresh();}});
 root.addEventListener('focus',()=>{if(document.getElementById('workspace-storage-card'))scheduleRefresh();});
 const observer=new root.MutationObserver(mount);observer.observe(document.documentElement,{childList:true,subtree:true});
 mount();
})(window);
