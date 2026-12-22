(function(root,factory){const api=factory();if(typeof module!=="undefined"&&module.exports)module.exports=api;if(root)root.LeadIntelResearchReport=api;})(typeof globalThis!=="undefined"?globalThis:this,function(){
  'use strict';
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const url=value=>{try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)?u.href:'';}catch{return '';}};
  const clone=value=>JSON.parse(JSON.stringify(value,(key,item)=>typeof item==='string'&&['text','description'].includes(key)?item.slice(0,900):item));
  const modes={quick:'Quick Overview',deep:'Market Research',intelligence:'Deep Analysis'};
  const sizing=()=>typeof module==='object'&&module.exports?require('./market-customer-estimate.js'):globalThis.LeadIntelMarketCustomerEstimate;
  function snapshot(main={},id=`report-${Date.now()}`){const m=main.market||{};const engine=typeof module==='object'&&module.exports?require('./market-engine.js'):globalThis.LeadIntelMarket;
    const profile=engine?.effectiveTargetingProfile(main.profile||{},m)||main.profile||{};
    const guidance=engine?.companyResearchBrief(profile,m)||{examples:[]};
    return clone({id,guidance,...(m.governmentSources?{governmentSources:m.governmentSources}:{}),...(m.researchMode==='deep'?{customerEstimate:sizing()?.forRun(m)||null}:{}),...(m.researchExecution?.status?{executionStatus:m.researchExecution.status}:{}),objective:profile.commercialObjective||'',requirements:profile.campaignRequirements||'',createdAt:new Date().toISOString(),researchedAt:m.lastResearchAt||'',company:main.profile?.companyName||'Your company',website:main.profile?.website||main.website||'',markets:main.profile?.targetMarkets||'',offers:main.profile?.priorityOffers||'',customer:main.profile?.idealCustomer||'',mode:m.researchMode||'quick',status:m.researchStatus||'idle',stale:m.researchContextStale===true,quality:m.researchQuality||null,providers:m.researchSourceStatus||{},errors:m.researchErrors||[],verification:m.researchVerification||{},sources:m.researchResults||[],opportunities:m.opportunities||[],conditions:m.marketConditions||null,signals:(m.signals||[]).filter(x=>x.active!==false).map(x=>({name:x.name,keywords:x.keywords}))});}
  function normalize(history){return (Array.isArray(history)?history:[]).filter(x=>x&&typeof x.id==='string'&&Array.isArray(x.sources)).slice(0,10).map(clone);}
  function append(history,report){return normalize([report,...normalize(history).filter(x=>x.id!==report.id)]);}
  function deleteSaved(market,id){
    const history=normalize(market.researchReports);
    market.researchReports=id===null?[]:history.filter(report=>report.id!==id);
    market.researchReportsInitialized=true;
    return history.length-market.researchReports.length;
  }
  function dateLabel(value){const date=new Date(value);return Number.isNaN(date.getTime())?'Date unavailable':new Intl.DateTimeFormat(undefined,{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(date);}
  function outcome(status,count,stale,executionStatus){
    if(!count)return 'empty';
    if(stale)return 'stale';
    if(['cancelled','failed','interrupted'].includes(executionStatus))return 'stopped';
    return ['complete','partial'].includes(status)?'ready':'unfinished';
  }
  function reportLabel(r){
    const value=outcome(r.status,r.sources.length,r.stale,r.executionStatus);
    if(value==='ready')return 'Report ready';
    if(value==='stale')return 'Earlier evidence';
    if(value==='stopped')return 'Research stopped';
    return r.status==='error'?'Research failed':'Research unfinished';
  }
  function historyHtml(history){return normalize(history).map((r,i)=>`<article class="saved-report-row"><div class="saved-report-info"><div class="saved-report-title"><strong>${esc(modes[r.mode]||'Research report')}</strong><span class="saved-report-status ${reportLabel(r)==='Report ready'?'is-complete':'is-partial'}">${reportLabel(r)}</span></div><div class="saved-report-meta">Saved ${esc(dateLabel(r.createdAt))} · ${r.sources.length} sources</div><div class="saved-report-evidence">Evidence collected ${esc(dateLabel(r.researchedAt))}</div></div><div class="saved-report-actions"><button type="button" class="report-view-button" data-report-index="${i}">View</button><button type="button" class="report-delete-button" data-report-delete="${i}" aria-label="Delete ${esc(modes[r.mode]||'research')} report saved ${esc(dateLabel(r.createdAt))}">Delete</button></div></article>`).join('');}
  const css=`*{box-sizing:border-box}body{margin:0;background:#f1f4f2;color:#172d27;font:15px/1.65 Arial,sans-serif}.report{max-width:1000px;margin:24px auto;background:white;padding:48px;border-radius:16px}header{border-bottom:3px solid #12614f;padding-bottom:24px}.eyebrow{color:#12614f;letter-spacing:2px;font-size:12px;text-transform:uppercase}h1{font-size:34px;line-height:1.2}h2{margin-top:32px;font-size:22px}h3{font-size:17px}small,.muted{color:#596b65}.metrics{display:flex;gap:24px;flex-wrap:wrap;margin:24px 0}.metrics strong{display:block;font-size:23px}.notice{padding:14px;background:#fff6df;border-left:4px solid #ac812d}article{border:1px solid #dbe4df;border-radius:10px;padding:18px;margin:12px 0}a{color:#12614f;overflow-wrap:anywhere}li{margin-bottom:8px}.review-note,.review-tag{background:#fff5da;color:#63470b}.review-note{border-left:3px solid #aa842c;padding:6px 10px}.review-tag{font-size:.8em;padding:1px 5px}.source{break-inside:avoid}.source p{white-space:pre-wrap}.toolbar{position:sticky;top:0;background:white;border-bottom:1px solid #dbe4df;padding:12px;display:flex;gap:8px;flex-wrap:wrap}button{padding:10px 16px;border:1px solid #12614f;border-radius:8px;background:white;color:#12614f;cursor:pointer}.primary{background:#12614f;color:white}footer{border-top:1px solid #dbe4df;margin-top:32px;padding-top:20px}@page{size:A4;margin:16mm}@media print{body{background:white;font-size:10pt}.report{margin:0;padding:0;max-width:none;border-radius:0}.toolbar{display:none}h1{font-size:25pt}h2,h3{break-after:avoid}article{break-inside:avoid}a{color:#172d27}a.source-link:after{content:' (' attr(href) ')';font-size:9pt}.source p{max-height:none}}@media(max-width:650px){.report{margin:0;padding:24px}h1{font-size:27px}}`;
  function guidanceHtml(r,citation){
    const examples=r.guidance.examples;
    const queries=[...new Set(examples.map(row=>[row.market,...row.traits].join(' ')))];
    const fallback=r.guidance.profileSearch?'<p>Search from your original brief: '+esc([r.markets,r.guidance.profileSearch].filter(Boolean).join(' '))+'</p>':'';
    const fields={observation:'Local preference or competitive position',tradeoff:'Competitive trade-off',trigger:'Buying trigger',question:'Before contacting a buyer'};
    const cards=examples.map(row=>{
      const advice=row.advice||{};
      const question=advice.question||('Does this company select suppliers for '+row.traits.join(' / ')+', and when will it next review that range or capability?');
      const notes=Object.entries(fields).filter(([key])=>key!=='question'&&advice[key]).map(([key,label])=>'<p><b>'+label+'</b> '+esc(advice[key])+'</p>').join('');
      return '<article><h3>'+esc(row.title)+' '+citation(row)+'</h3><p>'+esc(row.market)+' · '+esc(row.date||'Publication date unknown')+'</p><blockquote>'+esc(advice.quote||row.quote)+'</blockquote>'+notes+'<p><b>Before contact</b> '+esc(question)+'</p><p>Check similar companies for '+esc(row.traits.join(' · '))+'.</p></article>';
    });
    const summary=examples.length?'The research found '+examples.length+' distinct sources connecting the target offering to buyer activity in the selected market. Use the examples below to find comparable companies.':'The collected evidence does not yet support changing the target channels.';
    const check=examples.length?'Verify the product and buyer role on each company’s own pages. Check timing independently before outreach.':'Keep the priorities in the project brief. Check company catalogues, member directories or operating pages for evidence of the offer and buyer role together.';
    return '<h2>Market assessment</h2><p>'+summary+'</p><h2>Company Research brief</h2><p>'+check+'</p>'+(queries.length?'<p>Search priorities supported by local sources</p><ul>'+queries.map(q=>'<li>'+esc(q)+'</li>').join('')+'</ul>':'<p>The saved pages do not establish a local example that would justify changing the company search.</p>'+fallback)+'<h2>Local market examples</h2>'+cards.join('');
  }
  function reviewNote(source,review){
    const check=source.verification,notes=[];
    if(check?.contradiction)notes.push('Conflicting evidence.');
    if(check?.relevance==='reject'||check?.relevance==='weak')notes.push('Limited relevance to this project.');
    if(notes.length&&check.rationale)notes.push(check.rationale);
    if(Array.isArray(check?.missingEvidence))notes.push(...check.missingEvidence.filter(Boolean));
    if(!source.extractedAt)notes.push('Check the original page before relying on this excerpt.');
    if(!check&&['partial','unavailable'].includes(review?.status))notes.push('Independent review pending.');
    return notes.join(' ');
  }
  // Government sources checked for this run (22 Dec 2026), with their date; an unreachable site is listed as such.
  function governmentSection(report){
    const engine=typeof module==='object'&&module.exports?require('./market-engine.js'):globalThis.LeadIntelMarket;
    const rows=engine?.normalizeGovernmentSourceList?.(report.governmentSources);
    if(!rows)return '';
    const state={checked:'Checked',no_record:'No record',unreachable:'Unreachable',not_run:'Not checked'};
    const market=row=>row.status==='unsupported'?'<p><b>'+esc(row.market)+':</b> no government sources connected yet.</p>':
      '<h3>'+esc(row.market)+' · checked '+esc(String(row.checkedAt).slice(0,10))+'</h3><ul>'+(row.sources.length?row.sources.map(source=>'<li><b>'+esc(source.name||source.id)+'</b> · '+esc(state[source.status]||source.status)+(source.summary?' · '+esc(source.summary):'')+(source.url?' · <a href="'+esc(url(source.url))+'" target="_blank" rel="noopener">source</a>':'')+'</li>').join(''):'<li>Government sources unreachable.</li>')+'</ul>';
    return '<section data-government-sources><h2>Government sources</h2>'+rows.map(market).join('')+'</section>';
  }
  function estimateSection(report){
    const value=sizing()?.normalize(report.customerEstimate);
    if(!value)return '';
    const evidence=(value.sources||[]).map(row=>'<li><a href="'+esc(url(row.url))+'" target="_blank" rel="noopener">'+esc(row.title)+'</a> · '+esc(row.role)+(row.date?' · Published '+esc(row.date):'')+' · Read '+esc(row.extractedAt)+'<p>'+esc(row.quote)+'</p></li>').join('');
    const filter=value.scope?'<p><b>Buyer criteria:</b> '+esc(value.scope.customer)+(value.scope.exclusions?' · <b>Exclusions:</b> '+esc(value.scope.exclusions):'')+'</p><p><b>Reference attributes:</b> '+esc(value.scope.traits.map(row=>row.value).join(', '))+'</p>':'';
    return '<section data-market-customer-estimate><h2>Estimated potential customers</h2><p><strong>'+esc(sizing().label(value))+'</strong></p><p class="muted">Research reference only. This is not a lead list or a buying-intent count.</p>'+filter+(evidence?'<details open><summary>How we estimated · '+value.sources.length+' sources</summary><p>'+(value.status==='sample'?'Applied the 95% Wilson interval for '+value.matches+' of '+value.sampleSize+' businesses matching in the source sample to '+value.population+' eligible active companies.':value.status==='range'?'Published range from the scoped source.':'Published active-company count for the recorded scope.')+' Overlapping publisher data was not added together.</p><ol>'+evidence+'</ol></details>':'<p>'+esc(value.reason)+'</p>')+'</section>';
  }
  function body(r){
    const sources=r.sources||[];
    const notes=sources.map(s=>reviewNote(s,r.verification));
    const citation=s=>{
      const index=sources.findIndex(x=>x.url===s.url);
      if(index<0)return '';
      return `<a href="#source-${index+1}">[${index+1}]${notes[index]?' <span class="review-tag">Review source</span>':''}</a>`;
    };
    const gaps=[...(r.quality?.gaps||[]),...(r.errors||[]).map(x=>`${x.provider||'Source'}: ${x.message||'Unavailable'}${x.query?' ('+x.query+')':''}`),
      ...(r.verification?.disagreements||[]),...(r.verification?.missingEvidence||[]),
      ...(['unavailable','partial'].includes(r.verification?.status)?[r.verification.reason||'Independent review incomplete.']:[]),
      ...(r.stale?['Earlier research. Check the current project brief before reusing this evidence.']:[])];
    const findings=sources.slice(0,r.mode==='quick'?5:10).map(s=>`<article><h3>${esc(s.title||'Source finding')} ${citation(s)}</h3><p>${esc(String(s.description||s.text||'No readable excerpt saved.').slice(0,600))}</p><small>${s.evidenceKind==='model_summary'&&!s.extractedAt?'AI search summary':'Source excerpt'} · ${s.extractedAt?'Page extracted':'Search result only'} · ${esc(s.date||'Publication date unknown')}</small></article>`).join('');
    const qualifiedUrls=new Set(r.guidance?.examples.map(row=>row.url));
    const opportunities=(r.opportunities||[]).filter(x=>!x.profileOnly&&x.evidence?.length&&(!r.guidance||x.evidence.some(row=>qualifiedUrls.has(row.url)))).map(o=>`<article><h3>${esc(o.title||o.market)}</h3><small>AI hypothesis · ${esc(r.quality?.passed===false&&o.confidence==='High'?'Medium':o.confidence||'Unknown')} confidence · ${esc(o.score?.total??'Not scored')}/100</small><p>${esc(o.hypothesis)}</p><p>${o.evidence.map(citation).join(' ')}</p></article>`).join('');
    const conditions=r.conditions?['direction','competition','funding','pricing','demand'].map(key=>{
      const section=r.conditions[key];
      if(!section?.summary)return '';
      const evidence=[...(section.evidence||[]),...(section.examples||[]).map(row=>row.source),...(section.active||[]).map(row=>row.source||row)].filter(Boolean);
      if(r.guidance&&!evidence.some(row=>qualifiedUrls.has(row.url))&&!/^(?:No active|No comparable|More independent)/.test(section.summary))return '';
      return '<article><h3>'+esc(key)+'</h3><p>'+esc(section.summary)+'</p><p>'+evidence.map(citation).join(' ')+'</p></article>';
    }).join(''):'';
    return `<main class="report"><header><span class="eyebrow">LeadIntel · Market intelligence</span><h1>${esc(modes[r.mode]||'Research report')}</h1><h2>${esc(r.company)}</h2><p>${esc(r.markets)} · Evidence date: ${esc(r.researchedAt||'Unknown')}</p><p class="muted">${esc(reportLabel(r))} · Snapshot: ${esc(r.createdAt)}</p></header>${estimateSection(r)}${governmentSection(r)}<div class="metrics"><div><strong>${sources.length}</strong>Saved sources</div><div><strong>${sources.filter(x=>x.extractedAt).length}</strong>Pages extracted</div><div><strong>${esc(r.quality?.confidence||'Not assessed')}</strong>Evidence confidence</div></div>${r.status==='error'&&!sources.length?'<p class="notice">Research failed · no usable evidence was saved. See Coverage and limitations for the recorded failure.</p>':''}<h2>Research brief</h2>${r.objective?'<p><b>Commercial objective</b> '+esc(r.objective)+'</p>':''}<p><b>Priority offers:</b> ${esc(r.offers||'Not specified')}</p><p><b>Target customers:</b> ${esc(r.customer||'Not specified')}</p>${r.requirements?'<p><b>Project requirements</b> '+esc(r.requirements)+'</p>':''}${r.guidance?guidanceHtml(r,citation):`<h2>Key findings</h2><p class="muted">Excerpts from collected sources, not independently confirmed facts. See each source’s extraction status.</p>${findings||'<p>No usable evidence was saved.</p>'}`}<h2>Commercial implications</h2><p class="muted">AI hypotheses and guidance—not verified buying intent. Review before activating Strategy.</p>${opportunities||'<p>No evidence-backed commercial hypothesis available.</p>'}${conditions}<h3>Selected buying signals</h3><ul>${(r.signals||[]).map(x=>`<li>${esc(x.name)}</li>`).join('')||'<li>None selected</li>'}</ul><h2>Coverage and limitations</h2><ul>${gaps.map(x=>`<li class="review-note">${esc(x)}</li>`).join('')||'<li>No recorded coverage gaps. This does not guarantee factual accuracy or exhaustive coverage.</li>'}</ul><p>${Object.entries(r.providers||{}).map(([k,v])=>`${esc(k)}: ${esc(v)}`).join(' · ')}</p><h2>Sources</h2>${sources.map((s,i)=>`<article class="source" id="source-${i+1}"><h3><a href="#source-${i+1}">[${i+1}]</a> ${esc(s.title||'Source')}</h3>${url(s.url)?`<a class="source-link" href="${esc(url(s.url))}" target="_blank" rel="noopener">${esc(s.url)}</a>`:'<p>Invalid source URL</p>'}<p>${esc(String(s.description||s.text||'').slice(0,900))}</p><small>${esc(s.date||'Publication date unknown')} · ${s.extractedAt?`Extracted by ${esc(s.extractedBy||'provider')} at ${esc(s.extractedAt)}`:'Search snippet—not page verified'} · ${esc(s.verification?.relevance?`AI cross-check: ${s.verification.relevance} relevance`:'No AI cross-check recorded')}</small>${notes[i]?`<p class="review-note"><b>Review source</b> · ${esc(notes[i])}</p>`:''}</article>`).join('')}<footer><b>Next step: Review in Strategy.</b> Select customer segments, markets and signals. Company discovery separately verifies company fit and buying evidence; this report does not approve outreach.<p class="muted">Private workspace snapshot. Review before sharing. No API keys, contacts or account settings are included.</p></footer></main>`;
  }
  function documentHtml(r){return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(r.company)} · Research report</title><style>${css}</style>${body(r)}</html>`;}
  function install({getState,save,onStrategy,onRetryReview,onRetryDiscovery}){let current=null,previousFocus=null,captureNotice='';const d=document;const dialog=d.createElement('dialog');dialog.id='research-report-dialog';dialog.setAttribute('aria-label','Market research report');dialog.style.cssText='width:min(1100px,96vw);height:92vh;padding:0;border:0;border-radius:16px;background:#f1f4f2';dialog.innerHTML='<div class="report-actions" style="padding:12px;display:flex;gap:8px;flex-wrap:wrap;background:white"><button data-report-print>Print / Save PDF</button><button data-report-download>Download to share</button><button data-report-strategy>Review in Strategy</button><button hidden data-retry-review>Retry evidence review</button><button hidden data-extend-openai>Retry incomplete checks</button><button data-report-close style="margin-left:auto">Close</button></div><iframe title="Research report" style="border:0;width:100%;height:calc(100% - 64px)"></iframe>';d.body.appendChild(dialog);const frame=dialog.querySelector('iframe');
    function open(r,{live=false}={}){
      if(!r)return;
      const main=getState(),market=main.market;
      const liveReport=()=>live&&getState().market===market&&market.lastResearchAt===r.researchedAt&&market.researchMode===r.mode&&!market.researchContextStale&&market.researchStatus!=='running';
      const review=dialog.querySelector('[data-retry-review]'),discovery=dialog.querySelector('[data-extend-openai]');
      review.hidden=!(liveReport()&&onRetryReview&&['unavailable','partial'].includes(r.verification?.status)&&r.sources.some(row=>!row.verification));
      discovery.hidden=!(liveReport()&&onRetryDiscovery&&r.status==='partial'&&(['partial','error','unavailable'].includes(r.providers?.discovery||r.providers?.openai)||r.quality?.passed===false));
      review.disabled=false;review.textContent='Retry evidence review';
      review.onclick=()=>{if(liveReport()){dialog.close();void onRetryReview(review);}};
      discovery.onclick=()=>{if(liveReport()){dialog.close();void onRetryDiscovery();}};
      current=clone(r);previousFocus=d.activeElement;frame.srcdoc=documentHtml(current);if(!dialog.open)dialog.showModal();dialog.querySelector('[data-report-close]').focus();}
    dialog.querySelector('[data-report-close]').onclick=()=>dialog.close();dialog.addEventListener('close',()=>previousFocus?.focus?.());
    dialog.querySelector('[data-report-print]').onclick=()=>{frame.contentWindow.focus();frame.contentWindow.print();};
    dialog.querySelector('[data-report-download]').onclick=()=>{const blob=new Blob([documentHtml(current)],{type:'text/html'});const link=d.createElement('a');const objectUrl=URL.createObjectURL(blob);link.href=objectUrl;link.download=`LeadIntel-${String(current.company).replace(/[^a-z0-9-]/gi,'-')}-${current.id}.html`;link.click();setTimeout(()=>URL.revokeObjectURL(objectUrl),1000);};
    dialog.querySelector('[data-report-strategy]').onclick=()=>{dialog.close();onStrategy();};
    const confirmation=d.createElement('dialog');confirmation.className='report-delete-dialog';confirmation.setAttribute('aria-labelledby','report-delete-title');confirmation.setAttribute('aria-describedby','report-delete-description');
    confirmation.innerHTML='<div class="report-delete-content"><span class="report-delete-eyebrow">SAVED REPORTS</span><h2 id="report-delete-title">Delete report?</h2><p id="report-delete-description"></p><p class="report-delete-note">Your research sources and Strategy remain available.</p><div class="report-delete-dialog-actions"><button type="button" data-delete-cancel>Keep report</button><button type="button" data-delete-confirm>Delete report</button></div></div>';d.body.appendChild(confirmation);
    let pendingDelete=null,deleteFocus=null;
    const cancelDelete=confirmation.querySelector('[data-delete-cancel]');const confirmDelete=confirmation.querySelector('[data-delete-confirm]');
    cancelDelete.onclick=()=>confirmation.close();
    confirmation.addEventListener('close',()=>{pendingDelete=null;if(deleteFocus?.isConnected)deleteFocus.focus();});
    confirmDelete.onclick=()=>{
      if(!pendingDelete)return;
      const id=pendingDelete.id;const main=getState();
      deleteSaved(main.market,id);save();
      if(dialog.open&&(id===null||current?.id===id))dialog.close();
      confirmation.close();render();
      d.querySelector('[data-report-latest]')?.focus();
    };
    function remove(id){
      const history=normalize(getState().market.researchReports);const report=history.find(r=>r.id===id);
      if(!history.length||(id!==null&&!report))return;
      pendingDelete={id};deleteFocus=d.activeElement;
      confirmation.querySelector('#report-delete-title').textContent=id===null?'Delete all saved reports?':'Delete this report?';
      confirmation.querySelector('#report-delete-description').textContent=id===null?`This removes ${history.length} saved report${history.length===1?'':'s'} from your workspace. This cannot be undone.`:`${modes[report.mode]||'Research report'} · Saved ${dateLabel(report.createdAt)}. This cannot be undone.`;
      cancelDelete.textContent=id===null?'Keep reports':'Keep report';confirmDelete.textContent=id===null?'Delete all reports':'Delete report';
      confirmation.showModal();cancelDelete.focus();
    }
    function render(){
      const m=getState().market||{};const history=normalize(m.researchReports);
      const latest=history[0]||(m.researchResults?.length?snapshot(getState(),'current-preview'):null);
      for(const host of d.querySelectorAll('[data-research-reports]')){
        if(host.hasAttribute('data-hide-empty')){host.hidden=!latest;if(!latest){host.replaceChildren();continue;}}
        host.innerHTML=latest?`<div class="report-library-heading"><div><strong>Research reports</strong><p>${history.length?'Open, print or download your saved research.':'Preview current evidence without saving an extra report copy.'}</p></div><button type="button" class="report-latest-button" data-report-latest>${history.length?'View latest saved report':'Preview current research'}</button></div><details class="report-library-history"><summary>Saved reports <span>${history.length}</span></summary><div class="saved-report-list">${historyHtml(history)}</div>${history.length?'<div class="report-library-footer"><span>Deleting reports keeps your Strategy evidence.</span><button type="button" class="report-delete-button" data-report-delete-all>Delete all reports</button></div>':''}</details>`:'<div class="report-library-heading"><div><strong>No saved reports</strong><p>Run market research to collect evidence, then save a report copy here.</p></div></div>';
        host.insertAdjacentHTML('beforeend',`<p role="status">${esc(captureNotice)}</p>${m.researchResults?.length?'<button type="button" class="report-latest-button" data-report-save>Save current report</button>':''}`);
        host.querySelector('[data-report-save]')?.addEventListener('click',()=>void capture({manual:true}));
        host.querySelector('[data-report-latest]')?.addEventListener('click',()=>open(latest,{live:!history.length}));
        host.querySelectorAll('[data-report-index]').forEach(button=>button.onclick=()=>open(history[Number(button.dataset.reportIndex)]));
        host.querySelectorAll('[data-report-delete]').forEach(button=>button.onclick=()=>remove(history[Number(button.dataset.reportDelete)]?.id));
        host.querySelector('[data-report-delete-all]')?.addEventListener('click',()=>remove(null));
      }
    }
    async function capture({manual=false}={}){
      const main=getState(),report=snapshot(main);let market=main.market;
      const fingerprint=value=>JSON.stringify({...value,id:'',createdAt:''});
      const stillCurrent=()=>getState()===main&&fingerprint(snapshot(main))===fingerprint(report);
      // Empty failures keep their diagnostics in research state without another history copy.
      if(!manual&&!report.sources.length)return false;
      if(!manual&&!globalThis.LeadIntelStorageManagement){captureNotice='Saving preferences are unavailable. Use Save current report to keep an extra copy.';render();return false;}
      if(!manual&&globalThis.LeadIntelStorageManagement){
        try{if(!await globalThis.LeadIntelStorageManagement.reportCopiesAllowed()){if(stillCurrent()){captureNotice='Automatic report copies are off. Your research evidence is saved; use Save current report to keep an extra copy.';render();}return false;}}
        catch{if(stillCurrent()){captureNotice='Saving preferences could not be checked. Research evidence is retained; save a report manually or retry Storage settings.';render();}return false;}
      }
      if(!stillCurrent())return false;
      market=main.market;
      if(normalize(market.researchReports).some(saved=>fingerprint(saved)===fingerprint(report))){captureNotice='This report is already saved.';render();return false;}
      const previous=market.researchReports,initialized=market.researchReportsInitialized;
      market.researchReports=append(previous,report);market.researchReportsInitialized=true;
      try{if(save()===false)throw Error('Save not confirmed');captureNotice='Report copy saved.';render();return true;}
      catch{market.researchReports=previous;market.researchReportsInitialized=initialized;captureNotice='Report copy could not be saved. Your research remains available; check workspace saving and try again.';render();return false;}
    }
    return {render,capture,open,openLatest(){const m=getState().market||{};open(m.researchResults?.length?snapshot(getState()):normalize(m.researchReports)[0]||snapshot(getState()),{live:Boolean(m.researchResults?.length)});}};
  }
  return {outcome,snapshot,normalize,append,deleteSaved,dateLabel,historyHtml,body,documentHtml,install};
});
