(function(root,factory){
  const api=factory();
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.LeadIntelIntelligenceProfileUI=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const CORE_FIELDS=['priorityOffers','idealCustomer','targetMarkets','customerPainPoints','buyingTriggers','decisionMakers','differentiation','commercialObjective'];
  const LABELS={priorityOffers:'Priority Offer',idealCustomer:'Ideal Customer / ICP',targetMarkets:'Target Market',customerPainPoints:'Customer Problems',buyingTriggers:'Buying Triggers',decisionMakers:'Decision Makers',differentiation:'Differentiation',commercialObjective:'Commercial Objective'};
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function statusLabel(record={}){const map={user_confirmed:'Provided by you',first_party_evidence:'First-party evidence',ai_inferred_first_party:'AI inferred from first-party evidence',external_validated:'Externally validated',needs_confirmation:'Needs confirmation',unknown:'Unknown'};return map[record.status]||'Needs review';}
  function renderCitations(record,sources){
    const ids=(record.sourceIds||[]).filter(id=>! /^(?:U:|AI:|CONFIG:)/.test(String(id)));
    if(!ids.length)return '';
    return `<details class="intel-field-sources"><summary>Supporting sources</summary>${ids.map(id=>{const source=sources.find(item=>item.id===id);if(!source)return `<small>Source unavailable: ${esc(id)}</small>`;let url='';try{const parsed=new URL(source.url);if(['https:','http:'].includes(parsed.protocol)&&!parsed.username&&!parsed.password)url=parsed.href;}catch{}const title=esc(source.title||id);return url?`<p><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${title}</a></p>`:`<p>${title}</p>`;}).join('')}</details>`;
  }
  function renderCoreCard(key,record={},edit=false,sources=[],history=[]){const confidence=record.status!=='user_confirmed'&&record.confidence?`${String(record.confidence).replace(/^./,c=>c.toUpperCase())} confidence`:'';return `<article class="intel-core-card" data-intel-field="${esc(key)}"><div class="intel-core-head"><strong>${esc(LABELS[key]||key)}</strong><small>${esc(statusLabel(record))}${confidence?` · ${esc(confidence)}`:''}</small></div>${edit?`<textarea data-profile-field="${esc(key)}" rows="3">${esc(record.value||'')}</textarea>`:`<p>${esc(record.value||'Not yet defined')}</p>`}${renderCitations(record,sources)}${history.length?`<details><summary>Previous confirmed value${history.length===1?'':'s'}</summary>${history.map(row=>`<p>${esc(row.value)}</p>`).join('')}</details>`:''}</article>`;}
  function renderProfileQuality(diagnostics=[]){const counts={known:0,needs_confirmation:0,missing:0};for(const row of diagnostics||[])if(counts[row.state]!==undefined)counts[row.state]++;return `<div class="intel-quality-summary"><strong>${counts.known} known</strong><span>${counts.needs_confirmation} needs confirmation</span><span>${counts.missing} missing</span></div>`;}
  function renderContradictions(items=[]){if(!items.length)return '';return `<section class="intel-contradictions"><h3>Contradictions & Review</h3>${items.map(item=>`<article><strong>${esc(item.field)}</strong><p>${esc(item.canonicalClaim)} ↔ ${esc(item.conflictingClaim)}</p><small>${esc(item.resolution||'Primary retained · review recommended')}</small></article>`).join('')}</section>`;}
  function renderInterpretation(profile={}){const i=profile.interpretation||profile.analysis?.interpretation||{};const items=[['Commercial Focus',i.commercialFocus],['Strongest Opportunity Conditions',i.strongestOpportunityConditions],['Main Commercial Risk',i.mainCommercialRisk],['Recommended Next Move',i.recommendedNextMove]].filter(([,v])=>String(v||'').trim());if(!items.length)return '';return `<section class="intel-interpretation"><h3>LeadIntel Interpretation</h3><div>${items.map(([k,v])=>`<article><strong>${esc(k)}</strong><p>${esc(v)}</p></article>`).join('')}</div></section>`;}
  function renderSupporting(profile={},referenceCount=0,referenceLists=[]){const items=[['Company overview',profile.companyOverview],['Current markets',Array.isArray(profile.currentMarkets)?profile.currentMarkets.join('; '):profile.currentMarkets],['Exclusions',profile.exclusions],['Commercial value',profile.opportunityValue],['Buying outcomes',profile.buyingOutcomes],['Lookalike profile',referenceCount>0?`Based on ${referenceCount} analyzed reference ${referenceCount===1?'company':'companies'}${referenceLists.length?' · '+referenceLists.join(', '):''}. Their traits guide company matching.`:'Complete a reference company analysis to enable lookalike matching.']].filter(([,v])=>String(v||'').trim());return `<details class="intel-supporting"><summary>Supporting Context</summary><div class="intel-supporting-grid">${items.map(([k,v])=>`<div><strong>${esc(k)}</strong><p>${esc(v)}</p></div>`).join('')}</div></details>`;}
  function renderAttention(profile={},market={},edit=false){
    const pending=(profile.canonical?.diagnostics||[]).filter(item=>item.state!=='known');
    const objective=pending.find(item=>item.field==='commercialObjective');
    const value=profile.canonical?.fields?.commercialObjective?.value||'';
    let objectiveReview='';
    if(objective&&!edit){
      const title=value?'Confirm your commercial objective':'Add your commercial objective';
      objectiveReview=`<div class="intel-objective-review"><h3>${title}</h3>${value?`<blockquote>${esc(value)}</blockquote><button type="button" class="secondary-btn small" data-confirm-objective>Confirm objective</button>`:''}<details${value?'':' open'}><summary>${value?'Edit objective':'Write an objective'}</summary><label>What do you want this campaign to achieve?<textarea data-objective-input rows="3">${esc(value)}</textarea></label><button type="button" class="secondary-btn small" data-save-objective>Save objective</button></details></div>`;
    }
    const issues=pending.filter(item=>edit||item!==objective).map(item=>`${LABELS[item.field]||item.field}: ${item.state==='missing'?'not yet provided':'needs your confirmation'}`);
    const brain=globalThis.LeadIntelCompanyBrain;
    const roles=brain?.unrelatedBuyerRoles?.(profile,[])||[];
    if(roles.length)issues.push(`Review buyer roles for this offer: ${roles.join(', ')}.`);
    const signals=market.signals||[];
    const signalIssues=signals.flatMap(signal=>(brain?.strategyConflicts?.(profile,[signal])||[]).map(issue=>
      `“${signal.name||signal.id}” — ${issue.blocking?'turn off this signal or revise your exclusion before activating Strategy.':'review in Strategy if relevant. Your exclusions rule out lowest-price tenders.'}`
    ));
    const research=market.researchResults?.length?`<p class="intel-research-linked">Research available: ${market.researchResults.length} saved sources · ${market.researchStatus==='complete'?'complete':'partial'} coverage. <button type="button" class="secondary-btn small" data-open-profile-market>Review research</button></p>`:'';
    if(!objectiveReview&&!issues.length&&!signalIssues.length)return research;
    const otherIssues=[...issues,...signalIssues];
    return `<section class="intel-review-attention">${objectiveReview}${otherIssues.length?`<h3>Profile items to review</h3><ul>${otherIssues.map(item=>`<li>${esc(item)}</li>`).join('')}</ul>`:''}${issues.length&&!edit?'<button type="button" class="secondary-btn small" data-profile-review-edit>Edit profile</button>':''}${research}</section>`;
  }
  function render(profile={},options={}){const fields=profile.canonical?.fields||{};const diagnostics=profile.canonical?.diagnostics||[];const contradictions=profile.canonical?.contradictions||[];const sources=[...(profile.evidenceSources||[]),...(profile.externalValidationSources||[])];return `<div class="intel-profile-shell">${renderAttention(profile,options.market||{},Boolean(options.edit))}<section class="intel-core-grid">${CORE_FIELDS.map(key=>renderCoreCard(key,fields[key]||{value:profile[key],status:'unknown',confidence:'low'},Boolean(options.edit),sources,profile.canonical?.fieldHistory?.[key]||[])).join('')}</section>${renderInterpretation(profile)}<section class="intel-quality"><h3>Core Profile Quality</h3>${renderProfileQuality(diagnostics)}</section>${renderContradictions(contradictions)}${renderSupporting(profile,options.referenceCount,options.referenceLists)}</div>`;}
  return {CORE_FIELDS,LABELS,renderCoreCard,renderProfileQuality,renderContradictions,renderInterpretation,renderSupporting,renderAttention,render};
});
