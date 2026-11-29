const STORAGE_KEY='leadintel_customer_v2_state';
const RESEARCH_META_KEY='leadintel_customer_v2_research_meta_v1';
const CANONICAL_MIGRATION_KEY='leadintel_canonical_profile_v1_migrated';

(function installCanonicalRuntime(root){
  const Profile=root.LeadIntelProfile,Canonical=root.LeadIntelCanonicalIntelligence,Brain=root.LeadIntelCompanyBrain,Refs=root.LeadIntelReferenceCustomers;
  if(!Profile||!Canonical||Profile.__canonicalRuntimeInstalled)return;
  const originalBuild=Profile.buildCompanyIntelligenceProfile.bind(Profile);
  const originalNormalize=Profile.normalizeSavedState.bind(Profile);
  const labelFor=field=>({priorityOffers:'Priority Offer',idealCustomer:'Ideal Customer / ICP',targetMarkets:'Target Market',customerPainPoints:'Customer Problems',buyingTriggers:'Buying Triggers',decisionMakers:'Decision Makers',differentiation:'Differentiation',commercialObjective:'Commercial Objective'}[field]||field);

  function readResearchMeta(input={}){
    if(Object.hasOwn(input,'researchMeta'))return input.researchMeta&&(!input.researchMeta.website||Profile.normalizeUrl(input.researchMeta.website)===Profile.normalizeUrl(input.website))?input.researchMeta:{};
    if(typeof localStorage==='undefined')return {};
    try{const meta=JSON.parse(localStorage.getItem(RESEARCH_META_KEY)||'{}');const website=String(input.website||'').replace(/\/$/,'');const metaWebsite=String(meta.website||'').replace(/\/$/,'');return website&&metaWebsite&&website===metaWebsite?meta:{};}catch{return {};}
  }
  function derive(input,base){
    const brain=Brain?.deriveCanonicalContext?.(input,input.uiLanguage)||null;
    return {
      ...(brain||{}),
      customerPainPoints:brain?.customerPainPoints||Brain?.derivePainPoints?.(base||{},input,input.uiLanguage||'en')?.join('\n\n')||base?.customerPainPoints||'',
      customerPainPointsConfidence:base?.customerPainPointsStatus&&/confirm/i.test(base.customerPainPointsStatus)?'high':'medium',
      recommendedSignals:brain?.recommendedSignals||base?.recommendedSignals||[],
      interpretation:brain?.interpretation||base?.analysis?.interpretation||{},
      websiteFields:{
        priorityOffers:base?.priorityOffers||'',idealCustomer:base?.idealCustomer||'',buyingTriggers:base?.buyingTriggers||'',
        decisionMakers:base?.decisionMakers||'',differentiation:base?.differentiation||'',commercialObjective:base?.commercialObjective||'',
        exclusions:base?.exclusions||'',opportunityValue:base?.opportunityValue||'',marketFocus:base?.marketFocus||''
      }
    };
  }
  function gapsFromDiagnostics(diagnostics=[]){return diagnostics.filter(row=>row.state!=='known').map(row=>row.state==='needs_confirmation'?`${labelFor(row.field)} is inferred and needs confirmation.`:`${labelFor(row.field)} is missing.`);}
  function applyCanonical(base,input){
    const enrichedInput={...input,researchMeta:readResearchMeta(input)};const derived=derive(enrichedInput,base);
    const canonical=Canonical.normalizeCanonicalProfile(base,{...enrichedInput,baseProfile:base},derived);
    const merged={...base,...canonical,website:base.website||input.website||'',recommendedSignals:derived.recommendedSignals||base.recommendedSignals||[],interpretation:derived.interpretation||base.interpretation||{}};
    merged.informationGaps=gapsFromDiagnostics(merged.canonical?.diagnostics||[]);
    return merged;
  }
  function patchedBuild(input={}){return {...applyCanonical(originalBuild(input),input),generatedContextVersion:3};}
  function preserveConfirmedFields(current,rebuilt,input={},onDisplaced=()=>{}){
    const fields=current?.canonical?.fields||{};
    if(current?.canonical?.fieldHistory)rebuilt.canonical.fieldHistory=JSON.parse(JSON.stringify(current.canonical.fieldHistory));
    function retainPrevious(key,record){onDisplaced();const history=rebuilt.canonical.fieldHistory||(rebuilt.canonical.fieldHistory={});const rows=Array.isArray(history[key])?history[key]:[];if(!rows.some(row=>row.value===record.value&&row.updatedAt===record.updatedAt))rows.push({...record});history[key]=rows;}
    for(const [key,record] of Object.entries(fields)){
      if(record?.status!=='user_confirmed'||!String(record.value||'').trim())continue;
      const answerKey=Canonical.FIELD_MAP[key];
      if(answerKey&&Object.hasOwn(input.answers||{},answerKey)&&String(input.answers[answerKey]||'').trim()!==String(record.value).trim()){retainPrevious(key,record);continue;}
      if(key==='targetMarkets'&&Object.hasOwn(input,'targetMarkets')&&Profile.normalizeTargetMarkets(input.targetMarkets).join('; ')!==String(record.value).trim()){retainPrevious(key,record);continue;}
      if(key==='commercialObjective'&&Object.hasOwn(input.workspaceGoals||{},'successOutcome')&&String(input.workspaceGoals.successOutcome||'').trim()!==String(record.value).trim()){retainPrevious(key,record);continue;}
      rebuilt.canonical.fields[key]={...record,updatedAt:record.updatedAt||new Date().toISOString()};rebuilt[key]=record.value;
      if(key==='customerPainPoints')for(const meta of ['customerPainPointsStatus','customerPainPointsLanguage']){
        if(Object.hasOwn(current,meta))rebuilt[meta]=current[meta];else delete rebuilt[meta];
      }
    }
    Canonical.finalizeProfileQuality(rebuilt);rebuilt.canonical.diagnostics=Canonical.diagnoseCanonicalProfile(rebuilt);rebuilt.informationGaps=gapsFromDiagnostics(rebuilt.canonical.diagnostics);return rebuilt;
  }
  function preserveUnchangedClocks(current,rebuilt){
    const stable=value=>JSON.stringify(value,(_,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
    const withoutClock=record=>{const {updatedAt,...fields}=record||{};return fields;};
    for(const [key,record] of Object.entries(rebuilt.canonical?.fields||{})){
      const previous=current?.canonical?.fields?.[key];
      if(previous&&stable(withoutClock(previous))===stable(withoutClock(record)))record.updatedAt=previous.updatedAt;
    }
    const business=profile=>{if(!profile)return null;const {generatedAt,canonical,...rest}=profile;const {generatedAt:canonicalClock,...canonicalRest}=canonical||{};return {...rest,canonical:canonicalRest};};
    if(stable(business(current))===stable(business(rebuilt))){rebuilt.generatedAt=current.generatedAt;rebuilt.canonical.generatedAt=current.canonical.generatedAt;}
    return rebuilt;
  }
  function patchedNormalize(value={}){
    const normalized=originalNormalize(value);normalized.answerStatus=value.answerStatus&&typeof value.answerStatus==='object'?{...value.answerStatus}:{};
    if(Refs){let referenceState=value.referenceCustomers||{};if(!referenceState.rows?.length&&!Array.isArray(value.referenceCustomerPortfolio?.lists)&&value.answers?.lookalike_customers){referenceState={rows:Refs.migrateLegacyLookalikes(value.answers.lookalike_customers)};}normalized.referenceCustomers=Refs.normalizeReferenceState(referenceState);}
    if(normalized.profile&&(normalized.website||Profile.hasSellerMaterial?.(normalized))){let displaced=false;const rebuilt=patchedBuild({...normalized,answerStatus:normalized.answerStatus,researchMeta:readResearchMeta(value)});normalized.profile=preserveUnchangedClocks(value.profile,preserveConfirmedFields(value.profile,{...normalized.profile,...rebuilt},value,()=>{displaced=true;}));if(displaced){normalized.approved=false;normalized.market={...(value.market||{}),...(normalized.market||{}),strategyApproved:false,strategyApprovedAt:''};}}
    const repair=normalized.profile?.canonical?.buyerRoleRepair;
    if(repair){
      normalized.answers.buyer_roles=normalized.profile.decisionMakers;
      normalized.answerStatus.buyer_roles='hypothesis_draft';normalized.approved=false;
      normalized.market={...(value.market||{}),...(normalized.market||{}),strategyApproved:false,strategyApprovedAt:'',icps:(normalized.market?.icps||value.market?.icps||[]).map(icp=>({...icp,buyerRoles:normalized.profile.decisionMakers}))};
    }
    return normalized;
  }
  Profile.buildCompanyIntelligenceProfile=patchedBuild;Profile.normalizeSavedState=patchedNormalize;Profile.__canonicalRuntimeInstalled=true;

  function readState(){try{return JSON.parse(localStorage.getItem(STORAGE_KEY)||'{}');}catch{return {};}}
  function writeState(state){localStorage.setItem(STORAGE_KEY,JSON.stringify(state));}
  function migrateCurrentWorkspace(){
    if(typeof localStorage==='undefined')return false;const raw=readState();if(!raw.website&&!Profile.hasSellerMaterial?.(raw))return false;
    const needsProfileMigration=raw.profile&&(Number(raw.profile?.canonical?.version)!==Canonical.VERSION||raw.profile.generatedContextVersion!==3);const needsReferenceMigration=Refs&&raw.answers?.lookalike_customers&&!raw.referenceCustomers?.rows?.length;
    if(!needsProfileMigration&&!needsReferenceMigration)return false;
    const normalized=patchedNormalize({...raw,researchMeta:readResearchMeta(raw)});
    const merged={...raw,approved:needsProfileMigration?false:raw.approved,profile:normalized.profile,referenceCustomers:normalized.referenceCustomers||raw.referenceCustomers,answers:normalized.answers||raw.answers,answerStatus:normalized.answerStatus||raw.answerStatus,workspaceGoals:normalized.workspaceGoals||raw.workspaceGoals,market:normalized.market||raw.market,scrapedSources:normalized.scrapedSources||raw.scrapedSources,documents:normalized.documents||raw.documents,targetMarkets:normalized.targetMarkets||raw.targetMarkets,additionalLinks:normalized.additionalLinks||raw.additionalLinks};writeState(merged);return true;
  }
  function promoteEdits(preserveApproval=false){
    const state=readState();if(!state.profile?.canonical?.fields)return;let changed=false;
    for(const field of Canonical.DIAGNOSTIC_FIELDS){const value=Array.isArray(state.profile[field])?state.profile[field].join('; '):String(state.profile[field]||'').trim();const record=state.profile.canonical.fields[field]||{};if(value&&value!==String(record.value||'').trim()){state.profile.canonical.fields[field]=Canonical.fieldRecord(value,{status:'user_confirmed',provenance:'user',sourceIds:[`U:${field}`],confidence:'high'});changed=true;}}
    if(!changed)return;state.profile.canonical.diagnostics=Canonical.diagnoseCanonicalProfile(state.profile);state.profile.informationGaps=gapsFromDiagnostics(state.profile.canonical.diagnostics);if(!preserveApproval)state.approved=false;writeState(state);root.LeadIntelServerBridge?.saveNow?.().catch(()=>null);
  }
  if(typeof document!=='undefined'){
    const migrated=migrateCurrentWorkspace();if(migrated&&typeof sessionStorage!=='undefined'&&sessionStorage.getItem(CANONICAL_MIGRATION_KEY)!=='3'){sessionStorage.setItem(CANONICAL_MIGRATION_KEY,'3');setTimeout(()=>location.reload(),30);return;}
    document.addEventListener('click',event=>{
      if(event.target.closest('#approve-profile'))queueMicrotask(()=>promoteEdits(true));
      else if(event.target.closest('#edit-profile'))queueMicrotask(()=>promoteEdits(false));
    });
  }
})(globalThis);
