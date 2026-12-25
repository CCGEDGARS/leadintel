(function(root){
  'use strict';
  const API='https://leadintel-api.edgars-7e7.workers.dev',P=root.LeadIntelAdditionalContactPolicy;
  let adapter=null,loadedWorkspace='',policy=null,provider=null,hunter=null,treg=null,firecrawl=null,busyPolicy=false,policyRole='',policyRequest=0,loadedContext='',policyEpoch=0,policyOperation=null;
  const paidProgress=new Map();
  const publicChecking=new Map(),running=new Map(),automaticAttempts=new Set(),outcomes=new Map(),bridgeIdentities=new WeakMap();let bridgeIdentity=0;
  const bridge=()=>root.LeadIntelServerBridge,workspace=()=>bridge()?.workspace?.id||'';
  const policyContext=()=>{const owner=bridge();if(owner&&!bridgeIdentities.has(owner))bridgeIdentities.set(owner,++bridgeIdentity);return JSON.stringify([workspace(),owner?.session?.user?.id||'',owner?.session?.authenticated===true,policyEpoch,bridgeIdentities.get(owner)||0]);};
  const policyCurrent=context=>context===policyContext()&&bridge()?.session?.authenticated===true;
  const loadedCurrent=()=>loadedWorkspace===workspace()&&loadedContext===policyContext()&&bridge()?.session?.authenticated===true;
  function beginPolicyOperation(){const operation={context:policyContext()};policyOperation=operation;busyPolicy=true;policyRequest++;return operation;}
  function finishPolicyOperation(operation){if(policyOperation!==operation)return;policyOperation=null;busyPolicy=false;if(policyCurrent(operation.context))renderPolicy();}
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const key=(candidate,person)=>[workspace(),bridge()?.session?.user?.id||'',candidate.domain,person.id].join('|');
  const normalized=value=>String(value??'').trim().replace(/\s+/g,' ').toLowerCase();
  function buyerSignature(candidate,person){return JSON.stringify([candidate.domain,candidate.company,person.id,person.name,person.publicName,person.organization,person.title,person.matchedBuyerRole,person.publicNameUrl,person.publicLinkedinUrl,person.linkedin_url].map(normalized));}
  function buyerOperation(candidate,person){
    const owner=bridge(),ownerAdapter=adapter,context=policyContext(),researchContext=adapter?.context?.(),signature=buyerSignature(candidate,person),personId=String(person.id);
    return ()=>{const matches=candidate.people?.filter(p=>String(p.id)===personId)||[];return bridge()===owner&&adapter===ownerAdapter&&policyCurrent(context)&&adapter?.context?.()===researchContext&&!owner.conflict&&(adapter?.rows?.()||[]).includes(candidate)&&matches.length===1&&buyerSignature(candidate,matches[0])===signature;};
  }
  const requestIntent=options=>JSON.stringify([Boolean(options.automatic),Boolean(options.dataLookup),Boolean(options.phoneOnly),Boolean(options.emailOnly),Boolean(options.paidOnly)]);
  const manualCompanyBusy=prefix=>[...publicChecking.entries()].some(([identity,task])=>identity.startsWith(prefix)&&task.current())||[...running.entries()].some(([identity,task])=>identity.startsWith(prefix)&&task.automatic!==true&&task.current());
  const buyerLimit=()=>Math.max(1,Math.min(4,Number(policy?.automaticBuyerLimit)||1));
  function authoritySignature(){return JSON.stringify([loadedCurrent(),busyPolicy,policy?.provider||'apollo',policy?.enabled,policy?.phoneEnabled,policy?.dailyLimit,policy?.monthlyLimit,policy?.maxPerCompany,buyerLimit(),[treg,provider,hunter,firecrawl].map(value=>[value?.configured,value?.source,value?.metadata])]);}
  async function api(path,options={}){
    const id=workspace(),userId=bridge()?.session?.user?.id,originContext=policyContext();if(!id||!bridge()?.session?.authenticated)throw Error('Sign in to configure additional services.');
    const trace=path==='/api/additional-contact-services/policy'||path==='/api/integrations/services/apollo/settings'?root.LeadIntelSetupTrace?.begin('paid_preferences'):null;trace?.checkpoint('request','pending');
    try{
      const response=await fetch(`${API}${path}${path.includes('?')?'&':'?'}workspace_id=${encodeURIComponent(id)}`,{credentials:'include',...options,headers:{Accept:'application/json','Content-Type':'application/json',...(options.headers||{})},signal:AbortSignal.timeout(options.body?.includes('"data_lookup":true')?240000:60000)});
      const result=await response.json();trace?.checkpoint('response',response.ok?'pass':'fail');
      if(workspace()!==id||bridge()?.session?.user?.id!==userId||!bridge()?.session?.authenticated||!policyCurrent(originContext))throw Error('Workspace changed; retry in the current workspace.');
      if(!response.ok)throw Object.assign(Error(result.error||'Additional services are unavailable.'),{code:result.code});trace?.finish('pass');return result;
    }catch(error){trace?.finish(policyCurrent(originContext)?'fail':'stale');throw error;}
  }
  function status(message){const node=document.getElementById('additional-contact-status');if(node)node.textContent=message;}
  function mountPaidSearch(card=document.getElementById('delivery-setup')){
    if(!card)return;const footer=card.querySelector('.delivery-settings-footer, [data-paid-settings-controls]');if(!footer)return;
    const valid=loadedCurrent()&&policy,isTreg=valid&&policy.provider==='treg';
    for(const channel of ['email','phone']){
      const phone=channel==='phone',selector=phone?'[data-paid-phone-toggle]':'[data-paid-search-toggle]';
      let button=footer.querySelector(selector);if(!button){button=document.createElement('button');button.type='button';button.className='secondary-btn';if(phone)button.dataset.paidPhoneToggle='1';else button.dataset.paidSearchToggle='1';footer.insertBefore(button,footer.querySelector('#delivery-setup-save')||footer.lastElementChild);button.addEventListener('click',()=>togglePaidSearch(channel,{settings:card.hasAttribute('data-paid-contact-settings')}));}
      const active=valid&&(phone?isTreg&&policy.phoneEnabled:(isTreg||policy.provider==='firecrawl')&&policy.enabled);
      button.disabled=!valid||busyPolicy||policyRole!=='owner';button.textContent=busyPolicy?'Saving preferences…':active?'Paid '+channel+' search: ON ✓':'Activate paid '+channel+' search';button.setAttribute('aria-pressed',String(Boolean(active)));button.classList.toggle('paid-search-active',Boolean(active));
    }
    let limits=card.querySelector('[data-paid-limits]');
    if(!limits){
      limits=document.createElement('div');limits.dataset.paidLimits='1';limits.className='paid-research-limits';
      for(const [field,label,min,max] of [['automaticBuyerLimit','Automatic paid contacts per company',1,4],['maxPerCompany','Buyers per company',1,10],['dailyLimit','Lookups per day',1,50],['monthlyLimit','Lookups per month',1,1000]]){
        const wrap=document.createElement('label'),input=document.createElement(field==='automaticBuyerLimit'?'select':'input');wrap.textContent=label+' ';wrap.hidden=field==='maxPerCompany';if(field==='automaticBuyerLimit'){for(let n=1;n<=4;n++){const option=document.createElement('option');option.value=String(n);option.textContent=String(n);input.append(option);}}else{input.type='number';input.min=String(min);input.max=String(max);input.step='1';}input.dataset.paidLimit=field;wrap.append(input);limits.append(wrap);
      }
      const save=document.createElement('button');save.type='button';save.className='secondary-btn small';save.dataset.savePaidLimits='1';save.textContent='Save research limits';save.addEventListener('click',()=>savePaidLimits(card));limits.append(save);footer.after(limits);
    }
    for(const input of limits.querySelectorAll('[data-paid-limit]')){if(valid&&document.activeElement!==input)input.value=String(input.dataset.paidLimit==='automaticBuyerLimit'?buyerLimit():policy[input.dataset.paidLimit]);input.disabled=!valid||busyPolicy||policyRole!=='owner';}
    limits.querySelector('[data-save-paid-limits]').disabled=!valid||busyPolicy||policyRole!=='owner';
    let estimate=card.querySelector('[data-paid-search-estimate]');if(!estimate){estimate=document.createElement('p');estimate.className='field-help paid-search-estimate';estimate.dataset.paidSearchEstimate='1';footer.after(estimate);}
    estimate.textContent=valid&&policy.provider==='firecrawl'?'Firecrawl work email lookups can use up to 10 credits per approved buyer.':'Email research: approx. €0.30/contact. Phone lookup: approx. €0.20 extra per number found.'+(isTreg&&policy.enabled&&policy.phoneEnabled?' Estimated combined cost: €0.50/contact.':'')+' Planning estimates for research and AI, not fixed prices; provider, AI and scraping usage vary. Existing subscription charges are separate. Numbers may be unavailable or unconfirmed.';
    let note=card.querySelector('[data-paid-search-status]');if(!note){note=document.createElement('p');note.className='field-help';note.dataset.paidSearchStatus='1';note.setAttribute('role','status');estimate.after(note);}
    note.textContent=valid&&policy.provider==='firecrawl'&&policy.enabled?'Firecrawl work email · separate approval for each buyer · up to 10 credits per lookup.':!valid?'Sign in or reload paid-search settings.':isTreg&&(policy.enabled||policy.phoneEnabled)?'Treg · Email '+(policy.enabled?'ON':'OFF')+' · Phone '+(policy.phoneEnabled?'ON':'OFF')+' · Automatic: up to '+buyerLimit()+' priority contacts per company · manual: selected buyer · '+policy.dailyLimit+' lookups/day · '+policy.monthlyLimit+'/month. Preferences are saved. ON records permission, not remaining budget or successful research. Lookup limits and provider readiness are checked on each request. Automatic paid research fills missing enabled channels after free checks and evidence review, including in manual delivery mode. Sending requires separate activation.':treg?.configured?'Treg connected. Paid email and phone research are off. Saving settings does not start paid searches or send messages.':'Connect your Treg team token in Settings before activation.';
    if(card.id==='delivery-setup'){
      let details=card.querySelector('[data-paid-research-details]');
      if(!details){details=document.createElement('details');details.dataset.paidResearchDetails='1';details.className='paid-research-settings';const summary=document.createElement('summary');summary.textContent='Research settings';details.append(summary);footer.after(details);}
      for(const node of [estimate,note,limits])if(node.parentElement!==details)details.append(node);
    }
  }
  function mountSettings(){const card=document.querySelector('[data-paid-contact-settings]');if(card)mountPaidSearch(card);}
  function renderPaidControls(){mountPaidSearch();mountSettings();}
  async function togglePaidSearch(channel='email',{settings=false}={}){
    if(busyPolicy||!loadedCurrent()||policyRole!=='owner')return;
    const originContext=policyContext(),phone=channel==='phone';
    const firecrawlOnly=!phone&&(policy.provider==='firecrawl'||!treg?.configured&&firecrawl?.configured);
    const selectedProvider=firecrawlOnly?'firecrawl':'treg';
    const enabled=!(policy.provider===selectedProvider&&(phone?policy.phoneEnabled:policy.enabled));
    if(enabled&&!firecrawlOnly&&!treg?.configured){openSettings('treg');status('Connect your Treg team token in Settings, then activate paid search.');return;}
    const input={enabled:phone?Boolean(policy.provider==='treg'&&policy.enabled):enabled,phoneEnabled:phone?enabled:Boolean(policy.provider==='treg'&&policy.phoneEnabled),provider:selectedProvider,automaticBuyerLimit:buyerLimit(),maxPerCompany:policy.maxPerCompany,dailyLimit:policy.dailyLimit,monthlyLimit:policy.monthlyLimit};
    const operation=beginPolicyOperation();renderPaidControls();
    try{
      if(enabled){const approved=await (root.LeadIntelDialogs?.confirm(firecrawlOnly?'Enable manual Firecrawl work email lookups? Each buyer requires separate approval for up to 10 credits.':(phone?'Activate paid phone lookup. Budget approximately €0.20 per number found. This does not activate paid email search. A number may be missing or provider-listed without confirmed reachability or ownership. Each phone request is capped at $0.25.':'Activate paid work-email finding and verification. Budget approximately €0.30/contact for research and AI. This does not activate paid phone search. Treg finding and verification are capped at $0.075 combined; public/AI research costs vary.')+' These are estimates, not fixed prices. Up to '+input.dailyLimit+' contact lookups/day and '+input.monthlyLimit+'/month; automatic research checks up to '+input.automaticBuyerLimit+' priority contacts per company. Other buyers require a manual lookup. Saving this choice does not run a paid lookup or send messages. Automatic sending requires separate activation.',{title:'Activate paid '+channel+' search',action:'Activate paid '+channel+' search'})??false);if(!approved)return;}
      if(!policyCurrent(originContext))return;
      const saved=await api('/api/additional-contact-services/policy',{method:'PUT',body:JSON.stringify(input)});if(!policyCurrent(originContext))return;policy=saved.policy;automaticAttempts.clear();renderPolicy();root.dispatchEvent(new CustomEvent('leadintel:paid-search-changed'));
    }catch(error){if(policyCurrent(originContext)){status(error.message);outcomes.set('policy-error',error.message);}}
    finally{finishPolicyOperation(operation);if(policyCurrent(originContext)){renderPaidControls();const note=document.querySelector('[data-paid-search-status]');if(note&&outcomes.has('policy-error')){note.textContent=outcomes.get('policy-error');const details=note.closest('[data-paid-research-details]');if(details)details.open=true;outcomes.delete('policy-error');}}}
  }
  async function savePaidLimits(card){
    if(busyPolicy||!loadedCurrent()||policyRole!=='owner')return;
    const originContext=policyContext(),input={enabled:policy.enabled,phoneEnabled:policy.phoneEnabled,provider:policy.provider};
    for(const field of ['dailyLimit','monthlyLimit','maxPerCompany','automaticBuyerLimit'])input[field]=Number(card.querySelector('[data-paid-limit="'+field+'"]').value);
    if(!Number.isInteger(input.automaticBuyerLimit)||input.automaticBuyerLimit<1||input.automaticBuyerLimit>4||!Number.isInteger(input.maxPerCompany)||input.maxPerCompany<1||input.maxPerCompany>10||!Number.isInteger(input.dailyLimit)||input.dailyLimit<1||input.dailyLimit>50||!Number.isInteger(input.monthlyLimit)||input.monthlyLimit<input.dailyLimit||input.monthlyLimit>1000){card.querySelector('[data-paid-search-status]').textContent='Choose 1–4 automatic contacts, 1–50 daily lookups and a monthly limit between the daily limit and 1000.';return;}
    const operation=beginPolicyOperation();renderPaidControls();
    try{
      const approved=await (root.LeadIntelDialogs?.confirm('Save paid research limits: up to '+input.automaticBuyerLimit+' automatic priority contacts per company, '+input.dailyLimit+' lookups per day and '+input.monthlyLimit+' per month. Existing email and phone permissions stay as selected. Eligible company research may use these limits automatically. This does not send messages.',{title:'Save paid research limits',action:'Save limits'})??false);
      if(!approved||!policyCurrent(originContext))return;
      const saved=await api('/api/additional-contact-services/policy',{method:'PUT',body:JSON.stringify(input)});if(!policyCurrent(originContext))return;
      policy=saved.policy;automaticAttempts.clear();root.dispatchEvent(new CustomEvent('leadintel:paid-search-changed'));
    }catch(error){if(policyCurrent(originContext))outcomes.set('policy-error',error.message);}
    finally{finishPolicyOperation(operation);if(policyCurrent(originContext)){renderPaidControls();const note=card.querySelector('[data-paid-search-status]');if(note&&outcomes.has('policy-error')){note.textContent=outcomes.get('policy-error');const details=note.closest('[data-paid-research-details]');if(details)details.open=true;outcomes.delete('policy-error');}}}
  }
  function renderPolicy(){
    renderPaidControls();
    const form=document.getElementById('additional-contact-preferences');if(!form)return;
    const valid=loadedCurrent()&&policy,owner=policyRole==='owner';
    for(const field of form.elements)field.disabled=!valid||!owner||busyPolicy;
    if(!valid){form.reset();status('Sign in to save optional research preferences.');return;}
    form.elements.enabled.checked=policy.enabled;
    for(const name of ['dailyLimit','monthlyLimit','maxPerCompany'])form.elements[name].value=String(policy[name]);
    const legacyCapacity=form.elements.maxPerCompany.closest?.('label');if(legacyCapacity)legacyCapacity.hidden=true;
    status(policy.enabled?`Approved · up to ${buyerLimit()} automatic priority contacts per company; other buyers manually; ${policy.dailyLimit} lookups per day and ${policy.monthlyLimit} per month.${provider?.configured?'':' Connect Apollo in Settings before use.'}`:'Public research first. Additional services require your approval when needed.');
  }
  async function load(){
    const id=workspace(),originContext=policyContext(),serial=++policyRequest;if(policyOperation&&!policyCurrent(policyOperation.context)){policyOperation=null;busyPolicy=false;}if(!id||!bridge()?.session?.authenticated){loadedWorkspace='';policy=null;provider=null;renderPolicy();return;}
    if(!loadedCurrent()){loadedWorkspace='';policy=null;provider=null;renderPolicy();}
    try{
      const [value,services]=await Promise.all([api('/api/additional-contact-services/policy'),api('/api/integrations/services/status')]);
      if(!policyCurrent(originContext)||serial!==policyRequest||busyPolicy)return;
      policy=value.policy;policyRole=value.role||bridge()?.workspace?.role||'';loadedWorkspace=id;loadedContext=originContext;firecrawl=services.providers?.find(p=>p.provider==='firecrawl');treg=services.providers?.find(p=>p.provider==='treg');provider=services.providers?.find(p=>p.provider==='apollo');hunter=services.providers?.find(p=>p.provider==='hunter');renderPolicy();adapter?.render?.();

    }catch(error){if(policyCurrent(originContext)&&serial===policyRequest&&!busyPolicy){loadedWorkspace='';policy=null;provider=null;renderPolicy();status(error.message);}}
  }
  function readiness(candidate,person,options={}){return P.readiness(candidate,person,{provider:options.dataLookup?'treg':policy?.provider,...options,contactOptions:adapter?.contactOptions?.(candidate),companyAssessment:adapter?.assessment?.(candidate),confirmedEmail:options.confirmedEmail??adapter?.email?.(candidate,person)});}
  function record(candidate,person,message,{status='not_verified',append=false,lookup=null}={}){
    outcomes.set(key(candidate,person),message);
    person.contactVerification={status,lookup,checkedAt:new Date().toISOString(),issues:[...(append?person.contactVerification?.issues||[]:[]),message].slice(-12)};
    adapter?.saveOutcome?.(candidate,person);adapter?.render?.();
  }
  function safeData(candidate,person,value=person.contactData){
    const D=root.LeadIntelDiscovery;if(!D?.safeContactData)return null;
    const domain=D.canonicalDomain(candidate.domain),accepted=D.safeContactData(value,person,domain);
    if(accepted||!value?.profile)return accepted||null;
    // Optional provider profile evidence is not the identity envelope or the
    // independently verified email. Reject that profile without losing a valid
    // sibling channel; a wrong buyer/domain/title envelope still fails closed.
    return D.safeContactData({...value,status:'partial',profile:{status:'conflict',reason:'Returned profile does not match the selected buyer; profile was not applied.'},lastAttempt:{...value.lastAttempt,status:'partial',profile:'conflict'}},person,domain)||null;
  }
  function progress(candidate,person){
    const state=paidProgress.get(key(candidate,person));
    if(!state?.current())return '';
    const elapsed=Math.max(0,Math.floor((Date.now()-state.startedAt)/1000));
    return state.label+' · '+elapsed+'s elapsed'+(elapsed>=60?' · Taking longer than expected; '+(state.label.startsWith('Searching')?'waiting for the provider.':'still processing.'):'');
  }
  function card(candidate,person){
    if(person.contactData){
      const data=safeData(candidate,person);if(!data)return '<p class="additional-contact-note" role="status">Saved contact details have a different buyer identity. Recheck this buyer; those details were not applied.</p>';
      const latest=person.contactVerification?.status==='error'&&Date.parse(person.contactVerification.checkedAt)>Date.parse(person.contactData.checkedAt||'1970-01-01')?' · Newer saved attempt: '+(person.contactVerification.issues||[]).join(' · '):'';
      const help=/rejected the saved team token/i.test(JSON.stringify(person.contactData))?' Saved token failure: reconnect Treg in Settings, then explicitly retry the saved lookup. This record does not test the new connection.':'';
      const d=data,p=d.profile||{},phone=d.phone||{},summary=[p.status==='provider_reported'?['Profile · provider reported',p.title,p.company,p.seniority,p.city,p.country,p.linkedinUrl,p.source?'Source: '+p.source:''].filter(Boolean).join(' · '):'Profile · '+String(p.status||'not_requested').replaceAll('_',' '),phone.number?phone.number+' · provider listing · reachability and ownership unconfirmed':'Saved phone check · '+String(phone.status||'not_requested').replaceAll('_',' ')+(phone.reason?' · '+phone.reason:'')];
      const acceptedEmail=Boolean(adapter?.email?.(candidate,person));
      const success=acceptedEmail?'<p class="additional-contact-note" style="color:#0b6b57;font-weight:600" role="status">Email confirmed · ready to proceed.</p>':'';
      const phoneResult=phone.number?'<p class="additional-contact-note" role="status">Phone found · '+esc(phone.number)+' · Provider listing; ownership and reachability unconfirmed.</p>':phone.status==='not_found'?'<p class="additional-contact-note" role="status">Phone lookup finished · No number found.</p>':'';
      return success+phoneResult+'<details class="additional-contact-details"'+(!acceptedEmail&&d.status==='partial'?' open':'')+'><summary>Paid lookup details'+(p.status==='conflict'?' · separate profile needs review':d.status==='partial'?' · checks incomplete':'')+'</summary><p class="additional-contact-note">'+summary.map(esc).join('<br>')+'<br>'+esc(d.status==='updated'?'Data updated':d.status==='partial'?'Saved checks need review':'No new data')+' · '+esc(d.checkedAt)+esc(help)+esc(latest)+(Number.isFinite(d.costMicro)?' · Treg lookup total $'+(d.costMicro/1000000).toFixed(4):'')+(d.lastAttempt?.status==='partial'?'<br>'+(acceptedEmail?'Email remains confirmed. Separate profile or phone checks need review.':'Latest check needs review; previously found details retained.'):'')+'</p></details>';
    }
    if(adapter?.baseEmail?.(candidate,person)&&!adapter?.email?.(candidate,person)&&root.LeadIntelServiceSettings?.hunterEnabled?.())return '<p class="additional-contact-note">Company email found. Complete the enabled Hunter verification before using the flow.</p>';
    const result=outcomes.get(key(candidate,person))||person.contactVerification?.issues?.join(' · ');
    const paidHold=/lookup limit reached|approval was revoked/i.test(result||'')?'<small class="additional-contact-paused">That paid lookup was blocked. Review current limits and approval in Setup. '+(bridge()?.conflict?'Resolve workspace sync before using Recheck.':'Recheck remains available for public-source research.')+' No limit or approval was changed.</small>':'';
    if(!adapter||!readiness(candidate,person).eligible)return result?`<p class="additional-contact-note" role="status">Saved lookup attempt: ${esc(result)}${paidHold}</p>`:'';
    return `<p class="additional-contact-note" role="status"><strong>Strong match. No confirmed public work email found.</strong>${result?` <span>Saved lookup attempt: ${esc(result)}</span>`:''}${paidHold}</p>`;
  }
  function label(candidate,person){if(adapter?.baseEmail?.(candidate,person)&&!adapter?.email?.(candidate,person)&&root.LeadIntelServiceSettings?.hunterEnabled?.())return 'Verify email with Hunter';return adapter&&readiness(candidate,person).eligible?'Find email with additional services':'';}
  function openSettings(service='apollo'){document.getElementById('open-settings')?.click();setTimeout(()=>document.querySelector('[data-integration="'+service+'"]')?.scrollIntoView?.({behavior:'smooth',block:'center'}),100);}
  function linkedEmailEvidence(){
    const hash=root.location?.hash||'';
    if(!hash.startsWith('#buyer-email-evidence=')||hash.length>24000)return null;
    try{return JSON.parse(decodeURIComponent(hash.slice('#buyer-email-evidence='.length)));}catch{return null;}
  }
  function evidenceImportControl(candidate){
    if(!candidate.crmId||!candidate.people?.length)return '';
    const linked=linkedEmailEvidence();
    if(linked&&linked.domain===candidate.domain)return '<button type="button" class="secondary-btn small" data-import-buyer-report="'+esc(candidate.domain)+'">Apply saved email evidence</button>';
    return '<details><summary>Import email evidence</summary><label>Provider report (JSON) <input type="file" accept=".json,application/json" data-buyer-report-file="'+esc(candidate.domain)+'"></label></details>';
  }
  async function importEvidence(domain,bundle){
    const findCandidate=()=>adapter?.rows?.().find(c=>c.domain===domain);
    let candidate=findCandidate();
    const context=policyContext(),companyId=candidate?.crmId,companyName=candidate?.company;
    const roster=c=>JSON.stringify((c?.people||[]).map(p=>[p.id,p.publicName||p.name,p.title]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
    const approvedRoster=roster(candidate);
    const current=()=>{const active=findCandidate();return policyCurrent(context)&&active?.crmId===companyId&&active?.company===companyName&&roster(active)===approvedRoster&&!bridge()?.conflict;};
    if(!companyId||!current())return;
    try{
      if(bundle?.domain!==domain||!Array.isArray(bundle.records)||!bundle.records.length||bundle.records.length>10)throw Error('The provider report must match this company and contain one to ten buyer records.');
      const approved=await root.LeadIntelDialogs.confirm('Save provider evidence for '+bundle.records.map(r=>r.name).join(', ')+' at '+candidate.company+' in this workspace?',{title:'Import email evidence',action:'Save evidence',isCurrent:current});
      if(!approved||!current())return;
      const result=await api('/api/additional-contact-services/email-evidence',{method:'POST',body:JSON.stringify({companyId,bundle})});
      if(!current())return;
      candidate=findCandidate();
      for(const row of result.records){const person=candidate.people.find(p=>p.id===row.personId);if(person&&(person.publicName||person.name)===row.evidence.identityName&&person.title===row.evidence.identityRole)person.waterfallEmail=row.evidence;}
      if(linkedEmailEvidence()?.domain===domain)root.history.replaceState(null,'',root.location.pathname+root.location.search);
      adapter.saveOutcome?.(candidate);adapter.render();adapter.toast?.('Saved email evidence for '+result.records.length+' buyers.');
    }catch(error){if(current())adapter.toast?.(error.message);}
  }
  root.document?.addEventListener?.('click',event=>{const button=event.target.closest?.('[data-import-buyer-report]');if(button)void importEvidence(button.dataset.importBuyerReport,linkedEmailEvidence());});
  root.document?.addEventListener?.('change',async event=>{const input=event.target;if(!input?.dataset?.buyerReportFile||!input.files?.length)return;
    const file=input.files[0],context=policyContext();try{if(file.size>24000)throw Error('Use a provider report smaller than 24 KB.');const bundle=JSON.parse(await file.text());if(policyCurrent(context))await importEvidence(input.dataset.buyerReportFile,bundle);}catch(error){adapter?.toast?.(error.message);}finally{input.value='';}
  });
  async function confirm(candidate,person,{automatic=false,freeConfirm,dataLookup=false,paidOnly=false,channel,phoneOnly=channel==='phone',emailOnly=channel==='email'}={}){
    const identity=key(candidate,person),current=buyerOperation(candidate,person),intent=requestIntent({automatic,dataLookup,phoneOnly,emailOnly,paidOnly}),personId=String(person.id),existing=publicChecking.get(identity);
    if(existing?.current()){if(existing.intent===intent)return existing;await existing;if(!current())return false;return confirm(candidate,person,{automatic,freeConfirm,dataLookup,paidOnly,phoneOnly,emailOnly});}
    const task=(async()=>{try{
      if(!current())return false;
      if(paidOnly){
        if(phoneOnly?adapter?.confirmedPhone?.(candidate,person):adapter?.email?.(candidate,person))return true;
        if(!loadedCurrent()||!policy)await load();
        if(!current())return false;
        if(!loadedCurrent()||!policy)throw Error('Paid search preferences could not load. Check Settings and retry.');
        if(!automatic&&policy.provider==='treg'&&!(phoneOnly?policy.phoneEnabled:policy.enabled)){openSettings('treg');throw Error('Paid '+(phoneOnly?'phone':'email')+' search is off. Activate it in Settings, then return and click this buyer’s '+(phoneOnly?'Phone':'E-mail')+' button. No lookup was started.');}
        dataLookup=policy.provider==='treg'&&phoneOnly;
      }
      if(!phoneOnly&&!dataLookup&&adapter?.email?.(candidate,person))return true;
      // Every Find email action checks saved/public evidence before provider credits,
      // including people with no public address saved by an earlier research run.
      if(!paidOnly&&!adapter?.email?.(candidate,person)){if(freeConfirm)await freeConfirm();}
      if(!current())return false;
      person=candidate.people.find(p=>String(p.id)===personId);
      if(!phoneOnly&&!dataLookup&&adapter?.email?.(candidate,person))return true;
      if(!phoneOnly&&!dataLookup&&adapter?.baseEmail?.(candidate,person)&&root.LeadIntelServiceSettings?.hunterEnabled?.())return automatic?false:verifyHunter(candidate,person);
      return run(candidate,person,{automatic,dataLookup,phoneOnly,emailOnly,paidOnly});
    }catch(error){if(current()){record(candidate,person,error.message||'Public contact checks need attention.',{status:'error'});adapter?.toast?.(error.message);}return false;}})();
    task.intent=intent;task.current=current;publicChecking.set(identity,task);try{return await task;}finally{if(publicChecking.get(identity)===task)publicChecking.delete(identity);}
  }
  async function verifyHunter(candidate,person){
    const email=adapter.baseEmail(candidate,person),identity=key(candidate,person)+'|hunter';
    if(!email||running.get(identity)?.current?.())return false;
    const personId=person.id,pendingToken={},pendingPerson=person,owned=buyerOperation(candidate,person);
    const current=()=>owned()&&candidate.people?.some(p=>String(p.id)===String(personId)&&adapter.baseEmail(candidate,p)===email)&&root.LeadIntelServiceSettings?.hunterEnabled?.()===true&&readiness(candidate,person).eligible;
    const task=(async()=>{
      const approved=await (root.LeadIntelDialogs?.confirm(`Verify ${email} with your enabled Hunter account. This may consume Hunter verification credits.`,{title:'Additional email verification',action:'Verify with Hunter'})??false);
      if(!approved||!current())return false;
      adapter.pending(candidate,person,true,pendingToken);adapter.render();
      try{const result=await api('/api/integrations/services/hunter/verify-email',{method:'POST',body:JSON.stringify({email})});if(!current())return false;
        if(result.email!==email||result.status!=='valid'||result.deliverability!=='deliverable')throw Error('Hunter did not confirm deliverability. The buyer stays pending.');
        person=candidate.people.find(p=>String(p.id)===String(personId));await adapter.saveHunter(candidate,person,email,{status:result.status,deliverability:result.deliverability,checked_at:result.checked_at});return true;
      }catch(error){if(current()){outcomes.set(key(candidate,person),error.message);adapter.toast?.(error.message);}return false;}
      finally{adapter.pending(candidate,pendingPerson,false,pendingToken);if(current())adapter.render();}
    })();task.current=current;task.automatic=false;running.set(identity,task);try{return await task;}finally{if(running.get(identity)===task)running.delete(identity);}
  }
  function savedPhone(candidate,person){return Boolean(adapter?.phone?.(candidate,person)||safeData(candidate,person)?.phone?.status==='provider_listed'&&safeData(candidate,person).phone.number);}
  async function run(candidate,person,{automatic=false,dataLookup=false,paidOnly=false,channel,phoneOnly=channel==='phone',emailOnly=channel==='email'}={}){
    const identity=key(candidate,person),current=buyerOperation(candidate,person),intent=requestIntent({automatic,dataLookup,phoneOnly,emailOnly,paidOnly}),existing=running.get(identity);
    if(existing?.current?.()){if(existing.intent===intent)return existing;await existing;if(!current())return false;return run(candidate,person,{automatic,dataLookup,phoneOnly,emailOnly,paidOnly});}
    const pendingToken={};const pendingPerson=person;let progressTimer;
    const report=label=>{if(phoneOnly&&!automatic)return;paidProgress.set(identity,{label,startedAt:paidProgress.get(identity)?.startedAt||Date.now(),current});adapter.render();};
    const execute=(async()=>{
      const domain=candidate.domain,personId=person.id;
      const check=()=>{if(!current())throw Error('Workspace or buyer changed. Retry in the current workspace.');person=candidate.people.find(p=>String(p.id)===String(personId));const ready=readiness(candidate,person,{automatic,dataLookup,...(dataLookup||phoneOnly?{confirmedEmail:''}:{})});if(!ready.eligible)throw Object.assign(Error(ready.reason+(ready.code==='ADDITIONAL_CONTACT_COMPANY_REQUIRED'?'':/public research|mandatory public/i.test(ready.reason)?' Use Recheck to finish this buyer’s free checks.':'')),{code:ready.code});return ready;};
      const receipts=[];
      try{
        check();
        if(!loadedCurrent()||!policy)await load();
        check();if(!policy||!loadedCurrent())throw Error('Research preferences could not load. Retry or check Settings.');
        if((dataLookup||policy.provider==='treg')&&(policy.provider!=='treg'||!policy.enabled&&!policy.phoneEnabled))throw Error('Paid email and phone search are off. Activate the required service in Setup.');
        if(automatic&&!policy.enabled&&!policy.phoneEnabled)throw Error('Automatic paid contact research is off.');
        if(busyPolicy)throw Error('Paid service preferences are changing. Retry after saving finishes.');
        const authority=authoritySignature(),checkAuthority=()=>{check();if(authority!==authoritySignature())throw Error('Paid service approval, connection or limits changed. Review current settings and retry.');};
        const phoneSequence=phoneOnly&&!automatic;
        // Owner spec 2-3 Dec 2026: a clicked Paid e-mail can use both Apollo and Treg, Apollo first; the first that
        // finds a contact ends the sequence, so nothing is charged twice. The click is the approval for both steps.
        const manualEmail=paidOnly&&emailOnly&&!automatic&&policy.enabled===true;
        const tregReady=(dataLookup||policy.provider==='treg'||manualEmail)&&treg?.configured&&treg.source==='customer';
        const apolloReady=!dataLookup&&(policy.provider!=='treg'||manualEmail)&&provider?.configured&&provider.source==='customer'&&provider.metadata?.email_enrichment_enabled===true;
        const hunterReady=!dataLookup&&policy.provider!=='treg'&&!automatic&&hunter?.configured&&hunter.source==='customer'&&hunter.metadata?.additional_verification_enabled===true;
        let useFirecrawl=false;
        if(paidOnly&&emailOnly&&!automatic&&policy.enabled&&firecrawl?.configured&&firecrawl.source==='customer'){
          // Owner rule, 3 Dec 2026: Apollo first, then Treg only when Apollo finds nothing. That order is the main button;
          // Firecrawl is the other choice, and the only one when neither of the two can be used.
          const usual=policy.provider!=='firecrawl'&&(tregReady||apolloReady)?(apolloReady?'Apollo'+(tregReady?', then Treg':''):'Treg'):'';
          const whom='Find the work email for '+(person.publicName||person.name)+' at '+candidate.company,firecrawlAction='Use Firecrawl · up to 10 credits';
          const choice=await root.LeadIntelDialogs?.confirm(usual
            ?whom+'? '+(apolloReady&&tregReady?'Apollo looks first. Treg is asked only if Apollo finds nothing.':usual+' looks it up.')+' Firecrawl can search public pages instead, for up to 10 Firecrawl credits.'
            :whom+' with Firecrawl? This lookup can use up to 10 Firecrawl credits.',{title:'Paid email',action:usual?'Use '+usual:firecrawlAction,alternativeAction:usual?firecrawlAction:undefined,isCurrent:current});
          if(!choice||!current())return false;
          useFirecrawl=usual?choice==='alternative':choice===true;
        }
        if(!useFirecrawl&&!phoneSequence&&!tregReady&&!apolloReady&&!hunterReady)throw Error('Connect Treg in Settings before paid email research.');
        // Owner decision 3 Dec 2026: a clicked Find email runs Apollo first, then Treg only when Apollo
        // finds nothing, whatever the saved default provider is. Automatic runs keep the saved order.
        const emailOrder=(a,b)=>manualEmail?(a==='treg')-(b==='treg'):(b===policy.provider)-(a===policy.provider);
        for(const service of useFirecrawl?['firecrawl']:phoneSequence?['treg']:[...[...(tregReady?['treg']:[]),...(apolloReady?['apollo']:[])].sort(emailOrder),...(hunterReady?['hunter']:[])]){
          check();const name=service==='firecrawl'?'Firecrawl':service==='treg'?'Treg':service==='apollo'?'Apollo':'Hunter';
          if(phoneOnly&&policy.provider==='treg'&&!policy.phoneEnabled)throw Error('Paid phone search is off. Activate it in Setup.');
          if(emailOnly&&!policy.enabled)throw Error('Paid email search is off. Activate it in Step 1 or Settings.');
          const includePhone=phoneSequence||!emailOnly&&service==='treg'&&policy.phoneEnabled===true&&(!automatic||!savedPhone(candidate,person)),includeEmail=!phoneOnly&&(service!=='treg'||policy.enabled===true)&&(!automatic||!adapter.email(candidate,person));
          if(!includeEmail&&!includePhone)return true;
          const lookupData=automatic?includePhone:dataLookup||includePhone;
          if(phoneOnly&&!automatic){
            const approved=await root.LeadIntelDialogs?.confirm('Find a work phone for '+(person.publicName||person.name)+'? Apollo can use up to 9 credits. If it finds no direct number, Treg can use up to $0.25 within your saved limits.',{action:'Find work phone',isCurrent:current});
            if(!approved||!current())return false;
          }else if(dataLookup&&!automatic&&!paidOnly){
            if(service!=='treg')throw Error('Data confirmation requires Treg.');
            const choice=await (root.LeadIntelDialogs?.confirm(`${person.publicName||person.name} at ${candidate.company}: ${check().manualFitPending?'Purchasing-fit review is still pending. This is a manual contact lookup only. ':''}${includeEmail?'research work email and professional profile':'phone only; no paid email or profile lookup'}${includePhone?'; find a phone number':''}. Estimated ${includeEmail&&includePhone?'€0.50/contact':includeEmail?'€0.30/contact':'€0.20 per number found'}. Actual research costs vary. Treg request ceilings: ${includeEmail?'$0.125 for email + profile':''}${includeEmail&&includePhone?' plus ':''}${includePhone?'$0.25 for phone':''}. Saved phases are reused. Phone results remain provider-listed unless separately confirmed. This action does not send messages.`,{title:phoneOnly?'Confirm phone':'Confirm data',action:includeEmail&&includePhone?'Confirm email + phone':includePhone?'Confirm phone':'Confirm email'})??false);
            if(!choice||!current())return false;
          }
          // The Find email click already approved the Apollo -> Treg sequence for this person and channel.
          if(!useFirecrawl&&!phoneSequence&&!dataLookup&&!automatic&&!(manualEmail&&['apollo','treg'].includes(service))&&(!paidOnly||service!==policy.provider)){
            const description=service==='treg'?'Treg work-email finding and delivery verification':service==='apollo'?'Apollo email enrichment':'Hunter email finding and, if needed, one delivery verification';
            const approved=await (root.LeadIntelDialogs?.confirm(`${person.publicName||person.name} at ${candidate.company}: ${check().manualFitPending?'Purchasing-fit review is still pending. This is a manual contact lookup only. ':''}use ${description} with your provider credits. ${service==='treg'?'Estimated €0.30/contact for research and AI; Treg finding and verification are capped at $0.075 combined. Costs vary, and this action does not send messages. ':''}${receipts.length?'Apollo has not confirmed an email. ':''}Limits: ${policy.dailyLimit} provider lookups per day, ${policy.monthlyLimit} per month. A lookup can return no confirmed email.`,{title:'Find email with additional services',action:service==='hunter'?'Find with Hunter':'Find work email'})??false);
            if(!current())return false;
            if(!approved){record(candidate,person,[...receipts,`${name} · skipped: not approved`].join(' · '));return false;}
          }
          checkAuthority();adapter.pending(candidate,person,true,pendingToken);
          report('Preparing paid '+(phoneOnly?'phone':emailOnly?'email':'contact')+' lookup');
          progressTimer=root.setInterval(()=>{
            if(!current())return;
            for(const node of document.querySelectorAll('[data-paid-contact-progress]'))if(node.dataset.paidContactProgress===identity)node.textContent=progress(candidate,person);
          },1000);
          try{
            const company=await adapter.prepare(candidate,person,{automatic});checkAuthority();
            if(!company?.id)throw Error('The selected CRM company could not be prepared.');
            report('Searching and checking '+(phoneOnly?'phone number':emailOnly?'work email':'contact details')+' · '+name);
            const result=await api('/api/additional-contact-services/email',{method:'POST',body:JSON.stringify({company_id:company.id,person_id:personId,phone_sequence:phoneOnly&&!automatic,provider:service,automatic,...(automatic?{automatic_buyer_limit:buyerLimit()}:{}),approved:!automatic,...(service==='firecrawl'?{max_credits:10}:{}),...(service==='treg'?{data_lookup:lookupData,phone_approved:includePhone,email_lookup:includeEmail}:{}),hunter_approved:service==='hunter'&&!automatic})});
            if(!current())return false;
            if(!result||typeof result!=='object'||Array.isArray(result))throw Error('Invalid contact result identity; result was not applied.');
            if(result.error)throw Error(result.error);
            if(phoneOnly&&!automatic&&['pending_phone','processing'].includes(result.request?.status))return true;
            if(!result.contact&&!result.contactData&&!(typeof (result.research?.status||result.request?.status)==='string'&&(result.research?.status||result.request?.status).trim()))throw Error('Invalid empty contact result; retry the saved lookup.');
            person=candidate.people.find(p=>String(p.id)===String(personId));
            const mismatches=[],contact=result.contact,data=result.contactData;
            if(contact){
              const expectedProfile=person.publicLinkedinUrl||person.linkedin_url,normalizeProfile=root.LeadIntelDiscovery?.normalizeLinkedInUrl||normalized;
              if(typeof contact!=='object'||Array.isArray(contact))mismatches.push('contact format');
              if(!contact.name||normalized(contact.name)!==normalized(person.publicName||person.name))mismatches.push('contact name');
              if((!contact.external_person_id||String(contact.external_person_id)!==String(personId))&&!(phoneOnly&&root.LeadIntelDiscovery?.buyerPhoneContact?.({contacts:[contact]},person)))mismatches.push('contact buyer ID');
              if(contact.linkedin_url&&expectedProfile&&normalizeProfile(contact.linkedin_url)!==normalizeProfile(expectedProfile))mismatches.push('contact LinkedIn profile');
              if(contact.title&&normalized(contact.title)!==normalized(person.title))mismatches.push('contact role');
              if(contact.organization&&normalized(contact.organization)!==normalized(person.organization))mismatches.push('contact employer');
              if(contact.company_id&&String(contact.company_id)!==String(company.id))mismatches.push('CRM company');
            }
            if(data){
              if(String(data.personId)!==String(personId))mismatches.push('research buyer ID');
              if(data.domain!==domain)mismatches.push('research company domain');
              if(data.identityName&&normalized(data.identityName)!==normalized(person.publicName||person.name))mismatches.push('research name');
              if(!safeData(candidate,person,data))mismatches.push('saved research identity');
            }
            if(mismatches.length)throw Object.assign(Error('Contact result identity does not match the selected buyer ('+[...new Set(mismatches)].join(', ')+'); result was not applied.'),{code:'CONTACT_IDENTITY_MISMATCH'});
            if(result.emailEvidence&&service==='firecrawl'){
              if(result.emailEvidence.identityName!==(person.publicName||person.name)||result.emailEvidence.domain!==domain||result.emailEvidence.identityRole!==person.title)throw Error('Email receipt no longer matches this buyer.');
              person.waterfallEmail=result.emailEvidence;
              adapter?.saveOutcome?.(candidate,person);
            }
            if(result.contactData){result.contactData=safeData(candidate,person,result.contactData);person.contactData=result.contactData;adapter?.saveOutcome?.(candidate,person);}
            const cost=result.research?.costMicro;
            const outcome=phoneOnly?(data?.lastAttempt?.phone||data?.phone?.status||contact?.phone_status||result.request?.status||result.research?.status||'not_found'):result.research?.status||result.request?.status||(result.contact?'verified':'not_found');
            const reason=phoneOnly?(data?.lastAttempt?.phoneReason||data?.phone?.reason||(!data?result.reason:'')):result.reason;
            receipts.push(`${name} · ${outcome}${service==='firecrawl'&&Number.isFinite(result.research?.credits)?' · '+result.research.credits+' Firecrawl credits':''}${Number.isFinite(cost)?' · Treg cost $'+(cost/1000000).toFixed(4):''}${result.cached?' (saved result; no new lookup)':''}${reason?': '+reason:''}`);
            if(result.contact){
              report('Saving checked contact result');
              await adapter.accept(candidate,person,result);
              if(!current())return false;person=candidate.people.find(p=>String(p.id)===String(personId));
              record(candidate,person,receipts.join(' · '),{status:(phoneOnly?adapter.confirmedPhone?.(candidate,person):adapter.email(candidate,person))?'verified':'not_verified'});
              if(service==='hunter'&&result.verification)await adapter.saveHunter?.(candidate,person,result.contact.work_email,result.verification);
              if(!dataLookup&&adapter.baseEmail?.(candidate,person)&&!adapter.email(candidate,person)&&root.LeadIntelServiceSettings?.hunterEnabled?.())return automatic?false:verifyHunter(candidate,person);
              return phoneOnly?savedPhone(candidate,person):Boolean(adapter.email(candidate,person));
            }
            if(outcome==='processing'){record(candidate,person,receipts.join(' · ')+' · A lookup is in progress; retry after it completes.');return false;}
            record(candidate,person,receipts.join(' · '));
            if(phoneOnly&&savedPhone(candidate,person))return true;
          }catch(error){
            if(!current())return false;
            receipts.push(`${/^ADDITIONAL_CONTACT_(?:DAILY|MONTHLY|COMPANY)_LIMIT$/.test(error.code||'')?'LeadIntel · blocked':name+' · error'}: ${error.message}`);record(candidate,person,receipts.join(' · '),{status:'error',lookup:{provider:service,phone:includePhone,email:includeEmail,code:error.code||'PROVIDER_ERROR'}});
            // A failed provider is visible and does not impersonate a successful zero-result search.
          }finally{root.clearInterval(progressTimer);paidProgress.delete(identity);adapter.pending(candidate,pendingPerson,false,pendingToken);if(current())adapter.render();}
        }
        if(receipts.length&&!phoneSequence&&current()&&!receipts.some(row=>/ · (?:error|blocked): /.test(row))){
          const tried=[...new Set(receipts.map(row=>row.split(' · ')[0]))].join(' and ');
          const message='No work '+(phoneOnly?'phone':'e-mail')+' found for '+(person.publicName||person.name)+' by '+tried+'.';
          record(candidate,person,receipts.join(' · ')+' · '+message);adapter?.toast?.(message);
        }
        return false;
      }catch(error){if(current()){record(candidate,person,error.message,{status:'error',lookup:{provider:policy?.provider||'unknown',phone:!emailOnly&&(phoneOnly||dataLookup&&policy?.phoneEnabled===true),email:!phoneOnly&&(emailOnly||policy?.provider!=='treg'||policy?.enabled===true),code:error.code||'CONTACT_CHECK_BLOCKED'}});adapter.toast?.(error.message);}return false;}
      finally{adapter.pending(candidate,pendingPerson,false,pendingToken);if(current())adapter.render();}
    })();execute.intent=intent;execute.current=current;execute.automatic=automatic;running.set(identity,execute);try{return await execute;}finally{if(running.get(identity)===execute)running.delete(identity);}
  }
  async function auto(candidate,{trigger}={}){
    const owner=bridge(),ownerAdapter=adapter,originContext=policyContext(),researchContext=adapter?.context?.(),companyIdentity=JSON.stringify([candidate.domain,candidate.company]);
    const current=()=>bridge()===owner&&adapter===ownerAdapter&&policyCurrent(originContext)&&adapter?.context?.()===researchContext&&!bridge()?.conflict&&(adapter?.rows?.()||[]).includes(candidate)&&JSON.stringify([candidate.domain,candidate.company])===companyIdentity;
    if(!current())return;
    // A selected buyer's manual confirmation owns this company until settled.
    const prefix=[workspace(),bridge()?.session?.user?.id||'',candidate.domain,''].join('|');
    if(manualCompanyBusy(prefix))return;
    if(trigger==='research_completed'&&(!loadedCurrent()||!policy))await load();
    if(!current()||manualCompanyBusy(prefix))return;
    if(busyPolicy||!adapter||!loadedCurrent()||policy?.provider==='firecrawl'||!(policy?.enabled||policy?.phoneEnabled))return;
    if(policy.provider==='treg'){
      if(!treg?.configured||treg.source!=='customer')return;
      if(trigger!=='research_completed')return;
    }else if(!provider?.configured||provider.source!=='customer'||provider.metadata?.email_enrichment_enabled!==true)return;
    const targets=P.targets(candidate,{provider:policy.provider,companyAssessment:adapter.assessment(candidate),automaticBuyerLimit:buyerLimit(),contactOptions:adapter.contactOptions?.(candidate),confirmedEmail:p=>policy.provider==='treg'?(!policy.enabled||adapter.email(candidate,p))&&(!policy.phoneEnabled||savedPhone(candidate,p))?'complete':'':adapter.email(candidate,p)});
    for(const person of targets){
      if(!current())return;
      if(manualCompanyBusy(prefix))return;
      const fingerprint=[key(candidate,person),person.emailResearch?.checkedAt,policy.updatedAt,buyerLimit(),Boolean(policy.enabled),Boolean(policy.phoneEnabled)].join('|');
      if(automaticAttempts.has(fingerprint))continue;automaticAttempts.add(fingerprint);
      await run(candidate,person,{automatic:true,dataLookup:policy.provider==='treg'&&policy.phoneEnabled===true});
    }
  }
  document.getElementById('additional-contact-preferences')?.addEventListener('submit',async event=>{
    event.preventDefault();if(busyPolicy||!loadedCurrent()||policyRole!=='owner')return;
    const form=event.currentTarget,originContext=policyContext(),input={enabled:form.elements.enabled.checked,phoneEnabled:Boolean(policy.phoneEnabled),provider:policy.provider||'apollo',automaticBuyerLimit:buyerLimit(),dailyLimit:Number(form.elements.dailyLimit.value),monthlyLimit:Number(form.elements.monthlyLimit.value),maxPerCompany:Number(form.elements.maxPerCompany.value)};
    const operation=beginPolicyOperation();for(const field of form.elements)field.disabled=true;
    try{
      if(input.enabled){const approved=await (root.LeadIntelDialogs?.confirm(`Approve additional work-email research using your provider credits, up to ${input.automaticBuyerLimit} automatic priority contacts per company; other buyers manually; ${input.dailyLimit} lookups per day and ${input.monthlyLimit} per month? Saving preferences does not run a paid lookup or send messages. Sending requires separate activation.`,{title:'Approve additional email research',action:'Save research approval'})??false);if(!approved||!policyCurrent(originContext))return;}
      if(!policyCurrent(originContext))return;
      if(input.enabled&&input.provider==='apollo'&&provider?.configured){
        await api('/api/integrations/services/apollo/settings',{method:'PUT',body:JSON.stringify({discovery:provider.metadata?.discovery_enabled!==false,email:true,phone:provider.metadata?.phone_enrichment_enabled===true,daily_limit:input.dailyLimit,monthly_limit:input.monthlyLimit})});
      }
      if(!policyCurrent(originContext))return;
      const saved=await api('/api/additional-contact-services/policy',{method:'PUT',body:JSON.stringify(input)});
      if(!policyCurrent(originContext))return;policy=saved.policy;automaticAttempts.clear();
      finishPolicyOperation(operation);await load();if(policyCurrent(originContext))status('Research preferences saved. '+(input.enabled?'Additional email services are approved within your limits.':'Automatic paid email research is off.'));
    }catch(error){if(policyCurrent(originContext))status(error.message);}
    finally{finishPolicyOperation(operation);}
  });
  root.LeadIntelAdditionalContacts={evidenceImportControl,mountPaidSearch,mountSettings,policy:()=>loadedCurrent()?{...policy}:null,register(value){adapter=value;void load();},load,card,progress,progressKey:key,label,confirm,run,auto,readiness};
  root.addEventListener('leadintel:workspace-reset',()=>{++policyEpoch;++policyRequest;loadedWorkspace='';loadedContext='';policy=null;provider=null;treg=null;hunter=null;policyRole='';busyPolicy=false;policyOperation=null;automaticAttempts.clear();outcomes.delete('policy-error');renderPolicy();});
  root.addEventListener('leadintel:server-ready',()=>void load());
  root.addEventListener('leadintel:service-settings-changed',()=>void load());
  root.addEventListener('leadintel:service-status',()=>void load());
  renderPolicy();
})(window);
