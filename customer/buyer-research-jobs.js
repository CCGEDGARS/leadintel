(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.LeadIntelBuyerResearchJobs=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(root){
  'use strict';
  const ACTIVE=new Set(['queued','running']),TERMINAL=new Set(['needs_review','complete','failed','canceled']);
  const text=value=>String(value??'').trim(),fold=value=>text(value).replace(/\s+/g,' ').toLowerCase();
  const domain=value=>{try{return new URL(/^https?:\/\//i.test(text(value))?value:'https://'+text(value)).hostname.toLowerCase().replace(/^www\./,'');}catch{return '';}};
  const stable=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
  const personIdentity=p=>stable([text(p?.id),fold(p?.publicName||p?.name),fold(p?.title),fold(p?.organization)]);
  const roster=c=>(c.people||[]).map(personIdentity).sort().join('\n');
  const companyIdentity=c=>stable([domain(c.domain||c.website),fold(c.company||c.companyName),domain(c.website||c.domain),c.crmId||'']);
  const roles=value=>(root.LeadIntelDiscovery?.buyerSelectionRoles?.({decisionMakers:value})||['Executive leadership','Procurement Director',...(Array.isArray(value)?value:text(value).split(/[;,\n]+/))]).map(fold).filter(Boolean).filter((value,index,rows)=>rows.indexOf(value)===index).sort();
  const hasRoles=value=>Array.isArray(value)?value.some(v=>text(v)):Boolean(text(value));
  function roleSelection(owner={},profile={}){
    if(root.LeadIntelDiscovery?.buyerResearchRoles)return root.LeadIntelDiscovery.buyerResearchRoles(owner,profile);
    const selected=[owner.buyerRoles,owner.buyerDiscovery?.opportunityRoles,profile.decisionMakers].find(hasRoles);
    return ['Executive leadership','Procurement Director',...(Array.isArray(selected)?selected:text(selected).split(/[;,\n]+/))].filter(v=>text(v));
  }
  const rolesFor=(owner,profile)=>[...new Set(roleSelection(owner,profile).map(fold))].sort();
  // Only research inputs cross this boundary. Credentials, workspace snapshots,
  // enrichment approvals and delivery actions never belong to a public job.
  const REQUEST_PROFILE=['priorityOffers','idealCustomer','targetMarkets','exclusions','website','decisionMakers','campaignRequirements','priorityBuyerRole'];
  const PROFILE=[...REQUEST_PROFILE,'companyName','currentMarkets','products','services','industry','description','valueProposition','buyerRoles','companyDomain'];
  const CANDIDATE=['id','crmId','company','companyName','domain','website','market','buyerRoles','buyerRolesSource','buyerRolesChanged','buyerSearchMode','fitDescription','qualified','needsRecheck','strategyFingerprint','matchedSignals','peopleStatus','publicContactStatus','publicContactVersion'];
  const PERSON_INPUT=['id','name','publicName','title','organization','identityStatus','nameVerification','identitySource','identityEvidenceDate','publicNameUrl','publicLinkedinUrl','linkedin_url','publicEmail','publicEmailUrl','publicPhone','publicPhoneUrl','city','country','seniority','corporateRoleEvidence','decisionEvidence','roleReview','opportunityScope','linkedinIdentityEvidence','linkedinProfileReview','linkedinConfirmedUrl','linkedinConfirmedAt','linkedinConfirmationMethod','kept','keptAt','contactPurpose','companyContactSource'];
  const LOCAL_PERSON=['kept','keptAt','flowSelected','flowConfirmEmail','flowConfirmPhone','flowEmailCompletedFor','flowPhoneCompletedFor','linkedinConfirmedUrl','linkedinConfirmedAt','phoneEnrichment','contactData','hunterChecks','hunterFound'];
  function bounded(value,depth=0){
    if(value==null||typeof value==='boolean')return value;
    if(typeof value==='number')return Number.isFinite(value)?value:null;
    if(typeof value==='string')return value.slice(0,12000);
    if(depth>=12)return null;
    if(Array.isArray(value))return value.slice(0,120).map(v=>bounded(v,depth+1));
    if(typeof value!=='object')return undefined;
    return Object.fromEntries(Object.entries(value).filter(([k])=>!/^(__|.*(?:token|secret|password|credential|apiKey)$)/i.test(k)&&!['__proto__','constructor','prototype'].includes(k)).slice(0,100).map(([k,v])=>[k,bounded(v,depth+1)]));
  }
  function pick(value,keys){return Object.fromEntries(keys.filter(k=>value?.[k]!==undefined).map(k=>[k,bounded(value[k])]));}
  function requestInput(owner,profile={}){
    // Saved research belongs to workspace/CRM records and durable task receipts.
    // A new command carries identity/source hints, never duplicate inventories.
    const candidate=pick(owner,CANDIDATE);candidate.domain=domain(owner.domain||owner.website);candidate.buyerRoles=roleSelection(owner,profile).join('; ');candidate.people=(owner.people||[]).slice(0,10).map(person=>pick(person,PERSON_INPUT));
    candidate.evidence=(owner.evidence||[]).slice(0,12).map(row=>{const hint=pick(row,['url','title','text','description','date','publishedAt','verifiedAt','sourceDomain','type']);for(const key of ['title','text','description'])if(typeof hint[key]==='string')hint[key]=hint[key].slice(0,1000);return hint;});
    if(owner.buyerDiscovery)candidate.buyerDiscovery={...pick(owner.buyerDiscovery,['opportunityRoles']),resultDiagnostics:(owner.buyerDiscovery.resultDiagnostics||[]).filter(row=>candidate.people.some(person=>fold(row.parsedName)===fold(person.publicName||person.name))).slice(0,20).map(row=>pick(row,['source','url','parsedName','parsedTitle','parsedCompany','parsing','companyVerification','roleMatching','accepted','identityStatus','rejectionReason']))};
    const result={candidate,profile:pick(profile,REQUEST_PROFILE)};
    if(new TextEncoder().encode(stable(result)).byteLength>240000)throw Error('Buyer research snapshot is too large. Save and review the company research first.');
    return result;
  }
  function inputKey(owner,profile){return stable([companyIdentity(owner),rolesFor(owner,profile),pick(profile,PROFILE)]);}
  const abortError=()=>Object.assign(Error('Buyer research observation stopped; saved research can be reopened.'),{name:'AbortError',code:'BUYER_OBSERVATION_STOPPED'});
  async function waitForTurn(promise,signal,current){
    if(signal?.aborted||!current())throw abortError();
    let stop,timer;
    const canceled=new Promise((_,reject)=>{
      stop=()=>reject(abortError());
      signal?.addEventListener('abort',stop,{once:true});
      timer=setInterval(()=>{if(!current())stop();},100);
    });
    try{return await Promise.race([promise,canceled]);}
    finally{clearInterval(timer);signal?.removeEventListener('abort',stop);}
  }
  // A status read that was not answered: the browser could not make the request (fetch rejects with a TypeError), no
  // answer came in time, or what came was cut off or written by a gateway on the way instead of by the server. A
  // refusal is not one of them, in whatever form it comes: a sign-in or rate-limit page, or the page's own guard.
  const statusReadMissed=error=>error?.code==='BUYER_JOB_REQUEST_TIMEOUT'||error?.code==='BUYER_ANSWER_UNREADABLE'&&[200,502,503,504].includes(error.status)||error?.name==='TypeError'&&error.status===undefined&&error.code===undefined;
  function createClient({fetchImpl=(...args)=>root.fetch(...args),getBridge=()=>root.LeadIntelServerBridge,apiBase='https://leadintel-api.edgars-7e7.workers.dev',pollMs=2500,requestTimeoutMs=15000,observationTimeoutMs=2100000,statusReadAttempts=8}={}){
    const active=new Map(),references=new WeakMap();
    function capture(owner,options){
      const bridge=getBridge(),workspaceId=bridge?.workspace?.id,userId=bridge?.session?.user?.id;
      if(!workspaceId||!bridge?.session?.authenticated)throw Error('Sign in to read buyer research.');
      const profile=options.profile||{},key=inputKey(owner,profile),company=companyIdentity(owner),protectedPeople=new Map();let expectedRoster=roster(owner),expectedPeople=new Map((owner.people||[]).map(p=>[String(p.id),bounded(p)]));
      return {owner,bridge,workspaceId,userId,key,profile,scanId:options.scanId,legacyScan:options.legacyScan,personIds:options.personIds?.map(String).slice(0,10),localEdits:person=>{const id=String(person.id),prior=expectedPeople.get(id)||{},local=protectedPeople.get(id)||{};for(const key of new Set([...Object.keys(prior),...Object.keys(person)]))if(stable(person[key])!==stable(prior[key]))local[key]=bounded(person[key]);protectedPeople.set(id,local);return local;},current:()=>!options.signal?.aborted&&getBridge()===bridge&&bridge.session?.authenticated&&bridge.workspace?.id===workspaceId&&bridge.session?.user?.id===userId&&companyIdentity(owner)===company&&inputKey(owner,profile)===key&&roster(owner)===expectedRoster&&(!options.isCurrent||options.isCurrent()===true),acceptRoster:()=>{expectedRoster=roster(owner);expectedPeople=new Map((owner.people||[]).map(p=>[String(p.id),bounded(p)]));}};
    }
    async function request(scope,method,body,jobId,controller){
      if(!scope.current()||controller.signal.aborted)throw abortError();
      const transport=new AbortController();let stop,timer;
      let contextTimer;
      const canceled=new Promise((_,reject)=>{stop=()=>{transport.abort();reject(abortError());};contextTimer=setInterval(()=>{if(!scope.current())stop();},100);controller.signal.addEventListener('abort',stop,{once:true});timer=setTimeout(()=>{transport.abort();reject(Object.assign(Error('Buyer research status request timed out. Reopen the company to read saved progress.'),{code:'BUYER_JOB_REQUEST_TIMEOUT'}));},requestTimeoutMs);});
      const query=new URLSearchParams({workspace_id:scope.workspaceId,...(jobId?{job_id:jobId}:{domain:domain(scope.owner.domain||scope.owner.website)})});
      if(!jobId&&scope.scanId)query.set('scan_id',scope.scanId);
      if(!jobId&&scope.legacyScan)query.set('legacy_scan','1');
      if(scope.restoreReceipts&&method==='GET'&&!jobId)query.set('restore','1');
      const path=body?.action==='start'&&body.freeDiscovery&&!body.paidResearch&&!body.personIds?.length?'/api/buyers/research/free':'/api/buyers/research';
      try{
        const operation=(async()=>{const response=await fetchImpl(`${apiBase}${path}?${query}`,{method,credentials:'include',headers:{Accept:'application/json',...(method==='POST'?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:transport.signal});let payload;try{payload=await response.json();}catch{}if(!payload||typeof payload!=='object')throw Object.assign(Error('Buyer research answer could not be read. Reopen the company to read saved progress.'),{code:'BUYER_ANSWER_UNREADABLE',status:response.status});if(!response.ok)throw Object.assign(Error(typeof payload.error==='string'?payload.error:payload.error?.message||'Buyer research request failed.'),{status:response.status,code:payload.error?.code});return payload.job||null;})();
        const job=await Promise.race([operation,canceled]);if(!scope.current()||controller.signal.aborted)throw abortError();return job;
      }finally{clearTimeout(timer);clearInterval(contextTimer);controller.signal.removeEventListener('abort',stop);transport.abort();}
    }
    function contextFailure(scope,job){
      const sameCompany=domain(job?.domain||job?.candidate?.domain)===domain(scope.owner.domain)&&fold(job?.candidate?.company||job?.candidate?.companyName)===fold(scope.owner.company||scope.owner.companyName);
      const roleMismatch=sameCompany&&((job?.candidate?.buyerRoles&&stable(roles(job.candidate.buyerRoles))!==stable(rolesFor(scope.owner,scope.profile)))||(job?.input?.roles&&stable(roles(job.input.roles))!==stable(rolesFor(scope.owner,scope.profile))));
      return Object.assign(Error(roleMismatch?'Saved research uses different buyer roles. Refresh buyers to research the current roles; completed evidence is retained.':'Saved research does not match the current company or seller context. Completed evidence is retained.'),{name:'BuyerResearchContextError',code:roleMismatch?'BUYER_JOB_ROLES_MISMATCH':'BUYER_JOB_CONTEXT_MISMATCH',phase:job?.phase||'start',jobId:sameCompany?job?.id:undefined});
    }
    function matching(scope,job){
      if(scope.scanId&&job?.input?.websiteScanId!==scope.scanId)return false;
      if(!job||domain(job.domain||job.candidate?.domain)!==domain(scope.owner.domain)||!job.id||!ACTIVE.has(job.status)&&!TERMINAL.has(job.status))return false;
      const c=job.candidate;if(c&&fold(c.company||c.companyName)!==fold(scope.owner.company||scope.owner.companyName))return false;
      if(c?.buyerRoles&&stable(roles(c.buyerRoles))!==stable(rolesFor(scope.owner,scope.profile)))return false;
      const ref=references.get(scope.owner);
      if(ref?.id===job.id&&ref.contextKey&&job.contextKey!==ref.contextKey)return false;
      const input=job.input||job.request;
      if(input?.profile){const fit=root.LeadIntelDiscovery?.buyerFitContext||((p={})=>stable({offers:text(p.priorityOffers),buyers:text(p.idealCustomer),markets:text(p.targetMarkets),exclusions:text(p.exclusions),website:domain(p.website)}));if(fit(input.profile)!==fit(scope.profile))return false;}
      if(input?.roles&&stable(roles(input.roles))!==stable(rolesFor(scope.owner,scope.profile)))return false;
      return true;
    }
    // The run window of a job that has ended: when it was, without the countdown to its deadline, which the server
    // works out again at every read.
    function endedTiming(timing){
      if(!timing?.runWindow)return timing||{};
      const {expired,remainingMs,...window}=timing.runWindow;return {...timing,runWindow:window};
    }
    // Short key of a run's result as the server sent it (two 32-bit FNV-1a passes over its text).
    // The server assesses each person again at every read and stamps the moment of reading on two derived records.
    // Those clocks are not part of the result: with them in the key, 3 of 16 companies got a new key at every read
    // and were merged and saved on every page load (measured live 24 Dec, the same run asked for twice in a row).
    const readClock={buyerQualification:'assessedAt',roleReview:'checkedAt'};
    const withoutReadClock=(name,value)=>{
      const clock=readClock[name];if(!clock||!value||typeof value!=='object'||!(clock in value))return value;
      const {[clock]:_clock,...rest}=value;return rest;
    };
    function candidateKey(candidate){
      let text='';try{text=JSON.stringify(candidate??null,withoutReadClock)||'';}catch{return '';}
      let a=0x811c9dc5,b=0x01000193;
      for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);a=Math.imul(a^c,0x01000193);b=Math.imul(b^c,0x811c9dc5)+a|0;}
      return text.length.toString(36)+'-'+(a>>>0).toString(36)+'-'+(b>>>0).toString(36);
    }
    function apply(scope,job,options){
      if(!scope.current()||!matching(scope,job))return false;
      const previous=references.get(scope.owner);if(previous?.id===job.id&&Number(job.revision)<Number(previous.revision))return false;
      // A fresh page holds no in-memory reference, but the workspace kept the
      // last merged reference on the company. A terminal job at that exact
      // id/revision/status was already merged before the save that stored it,
      // so reopening the page must not repeat the merge, redraw or save.
      const stored=!previous&&TERMINAL.has(job.status)?scope.owner.buyerResearchJob:null;
      // A read by company (every page reopen) comes back with earlier runs' evidence merged in by the
      // server and is flagged retainedEvidenceRecovered on every such read, changed or not. Treating the
      // flag as "changed" merged and saved every finished run on every page load (24 Dec: two 6 MB
      // Companies writes and one upload per load, with no edit). The company keeps a key of the result
      // it last merged; the same run with the same key has nothing new to merge.
      const known=previous?.id===job.id?previous:stored?.id===job.id?stored:null;
      const sameRun=Boolean(known&&Number(job.revision)===Number(known.revision)&&known.status===job.status);
      const resultKey=job.retainedEvidenceRecovered?candidateKey(job.candidate):sameRun?known.resultKey||'':'';
      const unchanged=sameRun&&(!job.retainedEvidenceRecovered||Boolean(resultKey)&&known.resultKey===resultKey);
      // Even at the same revision, independent CRM/receipt data may repair a
      // retained buyer. Report those changes separately from the job merge.
      let recovered=false;
      // Company restore repairs missing retained identities, without touching
      // existing local people or expanding a person-scoped recheck.
      if(scope.restoreReceipts&&Array.isArray(job.savedBuyerRoster)){
        const people=scope.owner.people||[],identity=p=>[text(p.publicName||p.name).toLowerCase(),text(p.organization).toLowerCase()].join('|');
        const known=new Set(people.map(identity));let added=false;
        for(const person of job.savedBuyerRoster){
          if(people.length>=10)break;
          if(!text(person.id)||known.has(identity(person))||people.some(p=>text(p.id)===text(person.id)))continue;
          const next=bounded(person);for(const field of LOCAL_PERSON)delete next[field];people.push(next);known.add(identity(next));added=true;
        }
        if(added){recovered=true;scope.owner.people=people;scope.acceptRoster();}
      }
      const owner=scope.owner,source=unchanged?{}:root.LeadIntelDiscovery?.mergeRetainedBuyerResearch?.(owner,job.candidate||{},{retainPeople:true})||job.candidate||{},jobIds=job.input?.personIds||job.progress?.personIds,selectedIds=scope.personIds?.length?scope.personIds:Array.isArray(jobIds)&&jobIds.length?jobIds:null,selected=selectedIds&&new Set(selectedIds.map(String)),byId=new Map((owner.people||[]).map(p=>[String(p.id),p]));
      const receiptOwners=scope.restoreReceipts?(owner.people||[]).filter(p=>!['contactResearch','emailResearch','gmailMatches','gmailCandidates'].some(k=>Object.hasOwn(scope.localEdits(p),k))):[];
      // A full local roster must still admit a better-ranked identity from the server.
      // Keep displaced research in the discovery pool and preserve locally selected or edited people.
      const incoming=new Set((job.candidate?.people||[]).map(p=>String(p.id)));
      if(!unchanged&&!selected&&job.input?.fullResearch&&incoming.size===10&&owner.people?.length===10){
        const missing=[...incoming].filter(id=>!byId.has(id)).length;
        const replaceable=owner.people.filter(p=>!incoming.has(String(p.id))&&!LOCAL_PERSON.some(key=>p[key])&&!Object.keys(scope.localEdits(p)).length);
        const displaced=replaceable.slice(-missing);
        if(missing&&displaced.length){
          source.buyerDiscovery={...source.buyerDiscovery,pool:root.LeadIntelDiscovery.mergeBuyerPool(source.buyerDiscovery?.pool||[],displaced,scope.profile)};
          owner.people=owner.people.filter(p=>!displaced.includes(p));
        }
      }
      const selectedProfile=options.shortlistId&&job.input?.sourceShortlistId===options.shortlistId;
      const incomingPeople=selectedProfile?job.candidate?.people:source.people;
      for(const person of (unchanged?[]:incomingPeople||[]).slice(0,10)){
        const existing=byId.get(String(person.id));if(selected&&!selected.has(String(person.id)))continue;
        if(existing){
          if(personIdentity(existing)!==personIdentity(person)){
            const original=job.input?.originalPerson;
            if(!selectedProfile||personIdentity(existing)!==personIdentity(original)||person.identityStatus!=='confirmed'||!person.publicNameUrl||
              !job.diagnostics?.some(d=>d.code==='selected_identity_confirmed'))continue;
          }
          const local={...pick(existing,LOCAL_PERSON),...scope.localEdits(existing)},next=bounded(person);
          // Sparse checkpoints must not discard accepted, sourced channels.
          for(const field of ['publicEmail','publicEmailUrl','publicEmailSourceCheck','publicPhone','publicPhoneUrl','publicLinkedinUrl','publicNameUrl'])if(!next[field]&&existing[field])next[field]=existing[field];
          Object.assign(existing,next,local);
        }else if(!selected&&(owner.people||[]).length<10&&text(person.id)&&!byId.has(String(person.id))){
          const next=bounded(person);for(const field of LOCAL_PERSON)delete next[field];owner.people=owner.people||[];owner.people.push(next);byId.set(String(next.id),next);
        }
      }
      for(const field of ['publicContacts','publicContactVersion','publicResearch','buyerDiscovery']){
        if(unchanged||source[field]===undefined||selected&&field==='buyerDiscovery')continue;
        if(Array.isArray(source[field])){if(source[field].length)owner[field]=bounded(source[field]);}
        else{
          const next=bounded(source[field]);
          if(field==='buyerDiscovery'&&owner[field]?.companyDossier?.status==='complete'&&next.companyDossier?.status!=='complete')next.companyDossier=next.companyDossier?.status?{...owner[field].companyDossier,lastAttempt:next.companyDossier.lastAttempt||{status:next.companyDossier.status,reason:next.companyDossier.reason||'Company research remains incomplete',research:next.companyDossier}}:owner[field].companyDossier;
          if(selected&&field==='publicResearch')for(const name of ['aiReview','buyerAgent','conflicts']){if(owner[field]?.[name]!==undefined)next[name]=owner[field][name];else delete next[name];}
          owner[field]={...(owner[field]||{}),...next};
        }
      }
      // Old job snapshots can retain a role hold after reading the named official
      // contact. Reassess the merged current evidence, never the terminal label.
      if(!selected&&owner.buyerRolesChanged&&root.LeadIntelDiscovery?.canReassessSavedBuyerRoles?.(owner,owner.people||[],scope.profile)){owner.buyerRolesChanged=false;recovered=true;}
      if(unchanged&&!ACTIVE.has(job.status)&&(owner.peopleStatus==='loading'||owner.publicContactStatus==='loading'||owner.buyerResearchProgress?.connection==='unavailable'))recovered=true;
      const running=ACTIVE.has(job.status);owner.peopleStatus=running?'loading':owner.people?.length?'complete':job.status==='complete'?'empty':'error';
      owner.publicContactStatus=job.input?.shortlistOnly?'idle':running?'loading':job.status==='complete'?'complete':'error';
      if(!selected){owner.buyerDiscovery={...(owner.buyerDiscovery||{}),researchIncomplete:job.status!=='complete'};const error=owner.buyerDiscovery.lastError;if(error?.phase==='start'||/^BUYER_JOB_.*MISMATCH$/.test(error?.name||''))delete owner.buyerDiscovery.lastError;}
      const ref={id:job.id,...(resultKey?{resultKey}:{}),shortlistSaved:job.shortlistSaved===true,personIds:selectedIds?selectedIds.map(String):null,contextKey:job.contextKey||'',revision:Number(job.revision)||0,status:job.status,updatedAt:job.updatedAt||'',startedAt:job.createdAt||(previous?.id===job.id?previous.startedAt:null)||(stored?.id===job.id?stored.startedAt:null)||new Date().toISOString()};references.set(owner,ref);owner.buyerResearchJob=ref;
      // This progress is kept on the company, and the company list is saved with the workspace. For a job that no
      // longer runs it must not depend on when the job is read, or every reading makes an untouched workspace count
      // as changed and sends it to the server again: so how long the job ran, not how long ago it started.
      const elapsedMs=(running?Date.now():Date.parse(job.updatedAt))-Date.parse(ref.startedAt);
      const websiteContacts=job.input?.decisionMakers===true;
      owner.buyerResearchProgress={decisionMakers:websiteContacts,freeOnly:job.input?.freeOnly===true,freeDiscovery:job.input?.freeDiscovery===true,publicContactChecks:job.input?.publicContactChecks===true,fullResearch:Boolean(job.input?.fullResearch),peopleFirst:Boolean(job.input?.peopleFirst),workerPhase:job.phase,phase:running?job.phase||'company':job.status==='complete'?'complete':'error',label:job.progress?.label||'Buyer research needs review',step:websiteContacts?({official:1,identities:2,contacts:3,review:4,done:4}[job.phase]||1):({official:1,dossier:job.input?.fullResearch?3:job.input?.peopleFirst?4:2,identities:job.input?.peopleFirst?2:3,company:1,roles:2,people:3,identity:4,contacts:job.input?.peopleFirst&&!job.input?.fullResearch?3:4,review:5,paid:5})[job.phase]||1,total:websiteContacts?4:5,executionStatus:job.status,aiReviewStatus:job.quality?.aiReviewStatus||'not_assessed',startedAt:ref.startedAt,elapsedSeconds:Number.isFinite(elapsedMs)?Math.max(0,Math.floor(elapsedMs/1000)):0,timing:running?job.progress?.timing||{}:endedTiming(job.progress?.timing),credits:job.progress?.credits||null,windowPaused:job.progress?.windowPaused,stages:job.progress?.stages,connection:'connected',completedChecks:Number(job.progress?.completed)||0,inProgressChecks:Number(job.progress?.inProgress)||0,checkpointAt:job.progress?.lastActivityAt||job.updatedAt,jobId:job.id,diagnostics:(job.diagnostics||[]).slice(-10),...options.progressFields};
      const crm=job.crm&&options.hydrateCrm?.(owner,job.crm);
      if(scope.restoreReceipts&&!ACTIVE.has(job.status)&&receiptOwners.length===(owner.people||[]).length&&Array.isArray(job.savedBuyerResearch)&&root.LeadIntelDiscovery?.restoreBuyerResearchReceipts?.(owner,job.savedBuyerResearch))recovered=true;
      scope.acceptRoster();options.onProgress?.({...job.progress,phase:job.phase,job,status:job.status});options.persist?.(owner,job,{unchanged,recovered:recovered||crm?.recovered===true,contactChanged:crm?.contactChanged===true});return true;
    }
    async function observe(scope,job,options,controller){
      const started=Date.now();let misses=0;
      while(job){
        if(!scope.current()||controller.signal.aborted)throw abortError();
        if(!apply(scope,job,options))throw contextFailure(scope,job);
        if(!ACTIVE.has(job.status))return job;
        if(Date.now()-started>=observationTimeoutMs)throw Object.assign(Error('Status updates stopped. Check saved progress to see whether research is still running.'),{code:'BUYER_OBSERVATION_LIMIT'});
        await new Promise((resolve,reject)=>{let timer;const stop=()=>{clearTimeout(timer);controller.signal.removeEventListener('abort',stop);reject(abortError());};timer=setTimeout(()=>{controller.signal.removeEventListener('abort',stop);resolve();},pollMs);controller.signal.addEventListener('abort',stop,{once:true});});
        // The job runs on the server; this only watches it, several hundred reads per research. A read that was not
        // answered (see statusReadMissed) is asked again at the next turn, after the same wait, and only a run of them
        // ends the watching. A refusal is shown at once, as before. What the page shows meanwhile is the last answer.
        try{job=await request(scope,'GET',null,job.id,controller);misses=0;}
        catch(error){
          if(!statusReadMissed(error))throw error;
          if(++misses>=statusReadAttempts)throw Object.assign(Error('The research may still be running. Press Check research status to see where it is.'),{code:'BUYER_STATUS_UNAVAILABLE',cause:error});
        }
      }
      return null;
    }
    async function execute(owner,options,readOnly){
      const scope=capture(owner,options),key=`${scope.workspaceId}|${domain(owner.domain)}`,old=active.get(key);
      scope.restoreReceipts=readOnly&&!scope.scanId&&!scope.personIds?.length;
      if(old&&old.scope.owner===owner&&old.scope.scanId===scope.scanId&&old.scope.legacyScan===scope.legacyScan&&old.scope.current()&&(readOnly||!old.readOnly)){
        const samePeople=stable([...(old.scope.personIds||[])].sort())===stable([...(scope.personIds||[])].sort());
        if(!readOnly&&!samePeople){
          const identities=(owner.people||[]).filter(p=>scope.personIds?.includes(String(p.id))).map(personIdentity).sort().join('\n');
          const queuedCurrent=()=>getBridge()===scope.bridge&&scope.bridge.workspace?.id===scope.workspaceId&&scope.bridge.session?.user?.id===scope.userId&&scope.bridge.session?.authenticated&&inputKey(owner,scope.profile)===scope.key&&(!options.isCurrent||options.isCurrent()===true)&&(owner.people||[]).filter(p=>scope.personIds?.includes(String(p.id))).map(personIdentity).sort().join('\n')===identities;
          await waitForTurn(old.promise.catch(()=>{}),options.signal,queuedCurrent);
          if(options.signal?.aborted||!queuedCurrent())throw abortError();
          if(active.get(key)===old)active.delete(key);
          return execute(owner,options,readOnly);
        }
        if(readOnly||!options.fullResearch||old.fullResearch)return old.promise;
        // Full upgrades the same server job. Stop only this tab’s old observer.
      }
      old?.controller.abort();const controller=new AbortController();let stop;
      stop=()=>controller.abort();options.signal?.addEventListener('abort',stop,{once:true});
      const entry={scope,controller,promise:null,readOnly,pendingRestore:readOnly&&options.backgroundCheck===true,fullResearch:options.fullResearch===true};
      entry.promise=(async()=>{
        if(options.shortlistId){
          const job=await request(scope,'POST',{action:'open_profile',jobId:options.shortlistId,websiteScanId:options.parentScanId,personId:scope.personIds[0],retryIdentityJobId:options.retryIdentityJobId},null,controller);
          if(job?.input?.scope!=='selected_buyers'||stable(job.input.personIds)!==stable(scope.personIds))throw Error('The saved profile does not match the selected buyer.');
          return observe(scope,job,options,controller);
        }
        const expectedJobId=options.jobId||(options.resumeExisting?owner.buyerResearchJob?.id:null);
        // Before the first snapshot there is no job for observe() to poll.
        // Retry only the read-only restore, with its original scope and job id.
        const readSaved=()=>request(scope,'GET',null,options.jobId||null,controller);
        let observedJob;
        try{observedJob=await readSaved();}
        catch(error){
          if(!readOnly||error?.code!=='BUYER_JOB_REQUEST_TIMEOUT'||error.status!==undefined)throw error;
          let delay;
          try{
            await waitForTurn(new Promise(resolve=>{delay=setTimeout(resolve,pollMs);}),controller.signal,scope.current);
          }finally{clearTimeout(delay);}
          observedJob=await readSaved();
        }
        const queueStarted=Date.now();
        // Another tab/server observer may own active research. Never replace it
        // merely because this click selected a different person.
        while(!readOnly&&!options.resumeExisting&&observedJob&&matching(scope,observedJob)&&ACTIVE.has(observedJob.status)&&stable([...(observedJob.input?.personIds||[])].map(String).sort())!==stable([...(scope.personIds||[])].sort())){
          if(Date.now()-queueStarted>=observationTimeoutMs)throw Error('This buyer is waiting for the current research to finish. Retry when it completes.');
          await waitForTurn(new Promise(resolve=>setTimeout(resolve,pollMs)),controller.signal,scope.current);
          observedJob=await request(scope,'GET',null,null,controller);
        }
        let job=observedJob;
        if(job&&!matching(scope,job)){options.onMismatch?.(contextFailure(scope,job));job=null;}
        const repairShortlist=!readOnly&&options.fullResearch&&scope.scanId&&job?.input?.shortlistOnly&&
          ['complete','needs_review'].includes(job.status)&&!job.candidate?.buyerDiscovery?.officialStaffRoster?.length;
        if(!readOnly&&(options.readStaff||repairShortlist)){
          if(!job||options.jobId&&job.id!==options.jobId||!TERMINAL.has(job.status))throw Error('Open the saved website research to read its staff directory.');
          apply(scope,job,options);
          job=await request(scope,'POST',{action:'read_staff',jobId:job.id,expectedRevision:job.revision,websiteScanId:scope.scanId},null,controller);
        }
        if(!readOnly&&options.fullResearch&&scope.scanId&&job?.input?.shortlistOnly&&job.candidate?.buyerDiscovery?.officialStaffRoster?.length&&
          ['complete','needs_review'].includes(job.status)&&!job.diagnostics?.some(item=>item.code==='shortlist_documents_checked')){
          job=await request(scope,'POST',{action:'review_documents',jobId:job.id,expectedRevision:job.revision,websiteScanId:scope.scanId},null,controller);
        }else if(!readOnly&&options.fullResearch&&!(scope.scanId&&job)){
          if(scope.bridge.conflict)throw Error('Resolve the workspace sync conflict before starting Full research.');
          const input=requestInput(scope.scanId?{...owner,people:[],buyerDiscovery:undefined}:owner,scope.profile);
          // A reference only. The server verifies the list, workspace, CRM owner and reviewed result.
          if(!scope.scanId&&owner.companyListEvidence?.scoutCompanyListId)input.scoutCompanyListId=owner.companyListEvidence.scoutCompanyListId;
          job=await request(scope,'POST',{action:'start',...input,peopleFirst:true,fullResearch:true,allowFreeFallback:true,...(scope.scanId?{websiteScanId:scope.scanId,shortlistOnly:true,preparationMs:Number.isFinite(options.clickedAt)?Math.round(performance.now()-options.clickedAt):0}:{}),...(options.decisionMakers||scope.scanId?{decisionMakers:true}:{}),...(options.force?{force:true}:{}),...(options.resumeExisting?{resumeIncomplete:true}:{})},null,controller);
        }else if(!readOnly&&options.resumeExisting){
          if(scope.bridge.conflict)throw Error('Resolve the workspace synchronization conflict before resuming buyer research.');
          if(!job){
            if(observedJob)throw contextFailure(scope,observedJob);
            throw Error('Saved research is unavailable. Reopen the company to check its latest progress.');
          }
          if(expectedJobId&&job.id!==expectedJobId)throw Error('The saved research was replaced. Reopen the company to see its latest progress.');
          const savedPeople=(job.input?.personIds||[]).map(String).sort();
          if(stable(savedPeople)!==stable([...(scope.personIds||[])].sort()))throw Error('The selected buyers have changed. Reopen the company to see its latest progress.');
          if(TERMINAL.has(job.status)&&job.status!=='complete')job=await request(scope,'POST',{action:'resume',...(options.allowMeteredPublicResearch?{allowMeteredPublicResearch:true}:{}),jobId:job.id,expectedRevision:job.revision},null,controller);
        }else if(!readOnly&&!options.readStaff&&!(scope.scanId&&options.fullResearch&&job)){
          if(scope.bridge.conflict)throw Error('Resolve the workspace synchronization conflict before starting or resuming buyer research.');
          const jobIds=job?.input?.personIds||job?.progress?.personIds,selected=scope.personIds?.length?new Set(scope.personIds):null;
          const jobSelected=job?.input?.scope==='selected_buyers'||Boolean(jobIds?.length),scopeCovered=selected?jobSelected&&new Set((jobIds||[]).map(String)).size===selected.size&&scope.personIds.every(id=>jobIds?.map(String).includes(id)):!jobSelected;
          const selectedRoster=value=>roster({people:(value?.people||[]).filter(person=>!selected||selected.has(String(person.id)))});
          const covered=scopeCovered&&selectedRoster(owner)===selectedRoster(job?.candidate);
          if(job&&!covered)job=null;
          const paidScopeMatches=Boolean(job?.input?.paidResearch)===Boolean(options.paidResearch);
          if(!paidScopeMatches)job=null;
          if(!job||!ACTIVE.has(job.status)&&(options.force||options.paidResearch||job.status!=='complete'||!covered)){
            const resume=job&&covered&&paidScopeMatches&&!options.paidResearch&&(!options.force||options.resumeIncomplete===true&&job.resumePhase&&job.resumePhase!=='done')&&TERMINAL.has(job.status)&&job.status!=='complete';
            const observed=observedJob?.id&&domain(observedJob.domain||observedJob.candidate?.domain)===domain(owner.domain)?observedJob:null;
            const command=resume?{action:'resume'}:{action:'start',peopleFirst:true,freeDiscovery:true,...requestInput(owner,scope.profile),...(scope.personIds?{personIds:scope.personIds}:{}),force:options.force===true,resumeIncomplete:options.resumeIncomplete===true,paidResearch:options.paidResearch===true};
            job=await request(scope,'POST',{...command,...(observed?{jobId:observed.id,expectedRevision:observed.revision}:{})},null,controller);
          }
        }
        // An automatic GET alone is not research. Promote it to visible busy
        // state before the first live progress update. An explicit action can
        // still supersede a passive GET through the normal owner checks above.
        if(ACTIVE.has(job?.status))entry.pendingRestore=false;
        return observe(scope,job,options,controller);
      })();active.set(key,entry);
      try{return await entry.promise;}finally{options.signal?.removeEventListener('abort',stop);if(active.get(key)===entry)active.delete(key);controller.abort();}
    }
    async function cancel(owner,options={}){
      const scope=capture(owner,options),key=`${scope.workspaceId}|${domain(owner.domain)}`,entry=active.get(key),controller=new AbortController();
      if(scope.bridge.conflict)throw Error('Resolve the workspace synchronization conflict before canceling buyer research.');
      const ref=options.jobId?{id:options.jobId}:references.get(owner)||owner.buyerResearchJob;
      const job=ref?.id?await request(scope,'GET',null,ref.id,controller):await request(scope,'GET',null,null,controller);
      if(!job||!matching(scope,job))return null;
      const result=await request(scope,'POST',{action:'cancel',jobId:job.id,expectedRevision:job.revision},null,controller);
      entry?.controller.abort();apply(scope,result,options);return result;
    }
    function isObserving(owner,{includePendingRestore=true}={}){
      const b=getBridge(),entry=active.get(`${b?.workspace?.id}|${domain(owner?.domain)}`);
      return Boolean(entry&&(includePendingRestore||!entry.pendingRestore)&&entry.scope.owner===owner&&!entry.controller.signal.aborted&&entry.scope.current());
    }
    return {isObserving,resume:(owner,options={})=>execute(owner,{...options,resumeExisting:true},false),research:(owner,options={})=>execute(owner,options,false),restore:(owner,options={})=>execute(owner,options,true),cancel};
  }
  return {...createClient(),createClient,requestInput};
});


// Explicit owner diagnostic. Opening or reloading this view only reads receipts.
(function(root){
 if(!root.document||!new URLSearchParams(root.location?.search).has('freshScout'))return;
 const dialog=document.createElement('dialog');
 const add=(tag,label)=>{const el=document.createElement(tag);el.textContent=label;dialog.append(el);return el;};
 add('h2','Fresh Scout benchmark');
 add('p','Six companies · No saved pages, Firecrawl or paid contact data. Up to $2 total in Perplexity searches. CRM stays unchanged.');
 const status=add('p','Waiting for the signed-in workspace…');
 const run=add('button','Run remaining companies');
 run.disabled=true;
 add('button','Close').onclick=()=>dialog.close();
 const counts=add('pre','');
 const details=add('details','');
 const summary=document.createElement('summary');summary.textContent='People, sources and usage receipts';details.append(summary);
 const output=document.createElement('pre');details.append(output);
 output.style.cssText='max-width:80vw;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text';
 document.body.append(dialog);
 dialog.showModal();
 let reports=[],owner;
 const current=()=>{const bridge=root.LeadIntelServerBridge;
  return bridge?.session?.authenticated&&bridge.workspace?.id==='edgars-latvia'&&bridge.session.user?.id;};
 async function load(domain){
  if(!owner||owner!==current()||!dialog.open)throw Error();
  const response=await root.fetch('https://leadintel-api.edgars-7e7.workers.dev/api/buyers/research?workspace_id=edgars-latvia&benchmark=fresh-scout',{
   credentials:'include',cache:'no-store',...(domain?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'run_fresh_scout',domain,maxUsd:2})}:{})});
  const data=await response.json();
  if(!response.ok||!Array.isArray(data.reports)||owner!==current()||!dialog.open)throw Error();
  reports=data.reports;
  counts.textContent=reports.map(r=>{
   if(!r.people)return r.domain+' · '+r.status;
   const n=key=>r.people.filter(p=>p[key]?.length).length;
   const verified=r.people.filter(p=>p.linkedin&&['automatic','manual'].includes(p.verification)).length;
   return r.domain+' · '+r.status+' · '+(r.ms/1000).toFixed(2)+' s · '+r.people.length+' ranked · '+n('email')+' email · '+n('phone')+' phone · '+verified+'/'+n('linkedin')+' LinkedIn confirmed · '+r.attempts+' searches · $'+(r.listMicros/1000000).toFixed(3);
  }).join('\n');
  output.textContent=reports.map(r=>JSON.stringify(r)).join('\n\n');
  run.disabled=!reports.some(r=>r.status==='ready');
  status.textContent=reports.filter(r=>r.people).length+' of 6 reports saved. Times in milliseconds. Review partial results and profile verification before counting matches.';
 }
 function failed(){status.textContent='Benchmark interrupted or unavailable. Reopen to check saved results and the workspace search connection.';run.disabled=true;}
 run.onclick=async()=>{
  try{
   for(const row of reports.filter(r=>r.status==='ready')){
    status.textContent='Researching '+row.domain+'…';
    run.disabled=true;
    await load(row.domain);
   }
  }catch{failed();}
 };
 let tries=0;
 const watch=setInterval(()=>{
  if(!dialog.open||owner&&owner!==current()){clearInterval(watch);dialog.remove();return;}
  if(owner)return;
  owner=current();
  if(owner)load().catch(failed);
  else if(++tries===120){clearInterval(watch);status.textContent='Open the benchmark in the authorized owner workspace.';}
 },250);
})(globalThis);
