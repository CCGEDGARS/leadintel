if(typeof window!=="undefined"){
  void import('./company-brain.js?v=20261001-adaptive-business-context-v1&strategy=20261001-v2&profile-review=20261001-v2&profile-repair=20261002-v1&profile-audit=20261030-v1&confirmed-profile=20261104-v1')
    .then(()=>import('./canonical-intelligence.js?v=20260909-canonical-profile-v5&accepted-context=20261101-v1&profile-review=20261001-v2&profile-repair=20261002-v1&profile-audit=20261030-v1&confirmed-profile=20261104-v1&company-lifecycle=20261114-v1'))
    .then(()=>import('./reference-customers.js?v=20260927-opportunity-map-durable-v1&target-segments=1&target-status=1&reference-discovery=5&reference-similarity=20260930-v1&reference-activation=6&profile-audit=20261030-v1'))
    .then(()=>import('./canonical-profile-runtime.js?v=20260909-canonical-profile-v5&profile-review=20261001-v2&profile-repair=20261002-v1&profile-clocks=20261020-v1&profile-audit=20261030-v1&confirmed-authority=20261113-v1&profile-research-preservation=20261119-v1'))
    .then(()=>import('./intelligence-profile-ui.js?v=20260924-friendly-workflow-labels-v1&profile-overview-hygiene=1&profile-review=20261001-v2&profile-repair=20261002-v1&profile-audit=20261030-v1&objective-review=1&profile-strategy-ownership=1'))
    .then(()=>import('./lookalike-discovery.js?v=20260930-core-buyer-roles-v2&reference-discovery=5&reference-similarity=20260930-v1&reference-activation=6&commercial-evidence=20261002-v2&qualification=20261003-qualified-v2&icp-intent=20261015-v1&profile-audit=20261030-v1&activation-gates=20261101-v1&reference-auto=20261101-v1&strategy-refresh=20261115-v1'))
    .then(()=>import('./reference-customer-ui.js?v=20260927-opportunity-map-durable-v1&opportunity-context=1&target-segments=1&profile-ux=1&target-list-edit=1&opportunity-map=1&profile-source=1&inline-activate=1&target-research=1&saving-mode=1&map-activation-guide=1&target-controls=1&target-save=1&target-status=1&reference-discovery=5&reference-similarity=20260930-v1&reference-activation=6&profile-market=20261001-v1&guidance-copy=20261001-v1&profile-audit=20261030-v1&company-lists=20261118-v1'))
    .then(()=>import('./intelligence-profile-runtime.js?v=20260924-friendly-workflow-labels-v1&target-segments=1&profile-ux=1&target-list-edit=1&opportunity-map=1&profile-source=1&inline-activate=1&target-research=1&saving-mode=1&reference-discovery=5&company-workflow=20261001-v2&profile-market=20261001-v1&guidance-copy=20261001-v1&profile-review=20261001-v2&profile-repair=20261002-v1&profile-audit=20261030-v1&objective-review=1&profile-strategy-ownership=1'))
    .catch(error=>console.error('LeadIntel intelligence runtime failed to load',error));
  void import('./opportunity-led-icp.js?v=20260907-opportunity-led-v1&rescue=20261013-v1&icp-intent=20261015-v1&auto-research=20261109-v1');
  void import('./market-research-ux.js?v=20260915-research-source-text-v1&research-title-alignment=20261101-v1&observer-stability=20261016-v1&research-preview=20261114-v4');
  void import('./market-research-guard.js?v=20260908-render-loop-v1&research-row=20261101-v1');
  void import('./market-research-review-ux.js?v=20261001-actual-plan-themes-v1&observer-stability=20261016-v1&research-preview=20261114-v4');
  void import('./market-research-provider-resilience.js?v=20260916-latency-fix-v2');
  void import('./market-query-safety.js?v=20260908-firecrawl-query-v1');
}

(function(root,factory){
  const api=factory();
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.LeadIntelEvidenceView=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";

  function esc(value){return String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));}
  function safeUrl(value){try{const url=new URL(String(value||""));return ["https:","http:"].includes(url.protocol)?url.href:"";}catch{return "";}}
  function renderSource(source={},kind="first-party"){
    const url=safeUrl(source.url);const title=esc(source.title||source.id||"Evidence source");
    const heading=url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${title}<span aria-hidden="true">↗</span></a>`:`<strong>${title}</strong>`;
    const supports=(source.supports||[]).map(value=>`<span>${esc(value)}</span>`).join("");
    const scopeLabel=kind==="external"?"External validation":source.scopeLabel||"First-party evidence";
    return `<article class="evidence-source-card evidence-kind-${esc(kind)} evidence-scope-${esc(source.scope||"supporting")}"><div class="evidence-source-head"><div>${heading}<small>${esc(source.type||"Source")}</small></div><span class="evidence-scope">${esc(scopeLabel)}</span></div><p>${esc(source.excerpt||source.description||"No readable excerpt was retained.")}</p><div class="evidence-source-meta"><span>${esc(source.confidence||"Review required")}</span></div>${supports?`<div class="evidence-supports"><small>Supports</small>${supports}</div>`:""}</article>`;
  }
  function renderEvidence(profile={}){
    const records=Array.isArray(profile.evidenceSources)?profile.evidenceSources:[];
    const external=Array.isArray(profile.externalValidationSources)?profile.externalValidationSources:[];
    const contradictions=Array.isArray(profile.canonical?.contradictions)?profile.canonical.contradictions:[];
    const coverage=profile.evidenceCoverage||{level:"none",label:"No evidence collected",message:"No readable first-party or document evidence was collected."};
    const level=["none","limited","partial","supported"].includes(coverage.level)?coverage.level:"partial";
    const label=level==='limited'?'Company overview unverified':coverage.label;
    const message=level==='limited'?'The sources support individual facts. A company overview page or document can establish what the business does overall.':coverage.message;
    const summary=`<div class="evidence-validation-summary"><span>First-party ${records.length}</span><span>External validation ${external.length}</span><span>Contradictions ${contradictions.length}</span></div>`;
    const firstParty=records.length?`<details class="evidence-group"><summary>View first-party evidence</summary><div class="evidence-source-list">${records.map(source=>renderSource(source,"first-party")).join("")}</div></details>`:`<div class="evidence-empty">Add company-owned pages or documents to strengthen this profile.</div>`;
    const externalBlock=external.length?`<details class="evidence-group"><summary>View external validation</summary><p class="evidence-external-note">External sources may validate or challenge the profile, but they never overwrite first-party truth.</p><div class="evidence-source-list">${external.map(source=>renderSource(source,"external")).join("")}</div></details>`:"";
    return `<div class="evidence-coverage evidence-coverage-${level}"><strong>${esc(label||"Evidence coverage")}</strong><p>${esc(message||"")}</p></div>${summary}${firstParty}${externalBlock}`;
  }

  return {safeUrl,renderEvidence};
});
