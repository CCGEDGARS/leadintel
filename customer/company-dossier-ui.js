(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./company-dossier.js'):root.LeadIntelCompanyDossier);if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.LeadIntelCompanyDossierUi=api;})(typeof globalThis!=='undefined'?globalThis:this,function(D){
'use strict';const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const label=p=>({openai:'OpenAI',anthropic:'Claude',gemini:'Gemini',perplexity:'Perplexity',scrapling:'Scrapling',firecrawl:'Firecrawl',direct:'Direct website reading'}[p]||p);
function evidenceRows(d){const rows=new Map();for(const r of [...(d.facts||[]),...(d.people||[]),...(d.channels||[])]){if(!D.url(r.sourceUrl))continue;const old=rows.get(r.sourceUrl)||{url:r.sourceUrl,markdown:'',sourceRead:false,evidenceKind:'dossier_excerpt',buyerSource:D.domain(r.sourceUrl)===D.domain(d.domain)?'official':'public'};old.markdown+='\n'+r.quote;rows.set(r.sourceUrl,old);}return [...rows.values()];}
function attemptSnapshot(d){return {...d,lastAttempt:null,people:[],facts:[],channels:[],assignments:[],passes:d.passes.map(p=>({...p,people:[],facts:[],channels:[]}))};}
async function observeRequest(operation,{signal,isCurrent,onProgress,readProgress,key,timeoutMs,pollMs}){
 const controller=new AbortController(),started=Date.now();let deadline,pulse,stop,settled=false;
 const canceled=new Promise((_,reject)=>{stop=()=>{controller.abort();reject(Object.assign(Error(signal?.aborted?'Company research canceled':'Company research timed out. Saved searches can be resumed.'),{name:'AbortError'}));};});
 signal?.addEventListener('abort',stop,{once:true});if(signal?.aborted)stop();deadline=setTimeout(stop,timeoutMs);
 const update=async()=>{
  if(settled||controller.signal.aborted||!isCurrent())return;
  let checkpoint=null,unavailable=false;
  try{const raw=readProgress?await readProgress(controller.signal):null;const value=raw?.dossier||raw,safe=value?D.safe(value,value.domain):null,updatedAt=raw?.updatedAt||safe?.checkedAt;if(safe?.contextKey===key&&Date.parse(updatedAt)>=started-1000)checkpoint={...safe,checkedAt:updatedAt};}catch{unavailable=true;}
  if(settled||controller.signal.aborted||!isCurrent())return;
  const providers=(checkpoint?.coverage?.providers||[]).map(p=>({provider:p.provider,completed:p.completed,planned:p.planned,failed:p.failed,pending:p.pending}));
  onProgress?.({elapsedSeconds:Math.floor((Date.now()-started)/1000),providers,checkpointAt:checkpoint?.checkedAt||'',unavailable});
  pulse=setTimeout(update,pollMs);
 };
 onProgress?.({elapsedSeconds:0,providers:[],checkpointAt:''});pulse=setTimeout(update,pollMs);
 try{return await Promise.race([Promise.resolve().then(()=>{if(controller.signal.aborted||!isCurrent())throw Error('Company research canceled');return operation(controller.signal);}),canceled]);}
 finally{settled=true;clearTimeout(deadline);clearTimeout(pulse);signal?.removeEventListener('abort',stop);controller.abort();}
}
async function research(candidate,context,{request,isCurrent=()=>true,signal,persist=()=>{},force=false,onProgress,readProgress,timeoutMs=405000,pollMs=3000}={}){
 const body={company:candidate.company,domain:candidate.domain,seller:context.seller||{},roles:context.roles||[],opportunity:context.opportunity||'',formulas:context.formulas||[]},key=D.contextKey(body),prior=D.safe(candidate.buyerDiscovery?.companyDossier,candidate.domain);
 if(!force&&prior?.status==='complete'&&D.coverageComplete(prior,body)&&!prior.lastAttempt&&prior.contextKey===key&&Date.now()-Date.parse(prior.checkedAt)>=0&&Date.now()-Date.parse(prior.checkedAt)<86400000)return prior;
 const pending=prior?.lastAttempt?.research||prior,resume=pending?.status==='partial'&&pending.contextKey===key&&pending.plan?.signature===D.researchPlan(body).signature&&(pending.passes||[]).some(p=>p.status!=='complete'&&(!D.passCoverageComplete(p,pending.plan)||D.selectedSourceUrls(p.searchFamilies).some(url=>!(p.extractedSources||[]).includes(url))));
 let latest,successful=prior?.status==='complete'&&prior.contextKey===key?prior:null;
 try{
  const raw=await observeRequest(async s=>{
   let raw;
   for(let pass=0;pass<3;pass++){
    if(s.aborted||!isCurrent())throw Error('Research context changed');
    raw=await request({...body,incremental:true,force:force&&!resume&&pass===0},s);
    if(s.aborted||!isCurrent())throw Error('Research context changed');
    const checkpoint=D.safe(raw,candidate.domain);
    if(!checkpoint||checkpoint.contextKey!==key)return raw;
    const previous=D.safe(raw.previousSuccessful,candidate.domain);
    if(!successful&&previous?.status==='complete'&&previous.contextKey===key)successful=previous;
    if(raw?.continuation!==true)return raw;
    latest=checkpoint;
    // Save progress beside the completed dossier so reloads and failed continuations retain it.
    const retained=successful?{...successful,lastAttempt:{status:'failed',reason:'Research refresh is incomplete. Saved searches can be resumed.',checkedAt:new Date().toISOString(),research:attemptSnapshot(checkpoint)}}:checkpoint;
    candidate.buyerDiscovery={...(candidate.buyerDiscovery||{}),companyDossier:retained};persist();
    onProgress?.({phase:'provider_checkpoint',checkpointAt:new Date().toISOString()});
   }
   return raw;
  },{signal,isCurrent,onProgress,readProgress,key,timeoutMs,pollMs});
  if(signal?.aborted||!isCurrent())throw Error('Research context changed');
  const result=D.safe(raw,candidate.domain);
  if(!result||result.contextKey!==key)throw Error('Company dossier context mismatch');
  latest=result;
  if(result.status!=='complete'||!D.coverageComplete(result,body)){
   candidate.buyerDiscovery={...(candidate.buyerDiscovery||{}),companyDossier:successful||result};
   throw Error('Two-provider company research is incomplete. Completed searches are saved; retry to resume the remaining checks.');
  }
  candidate.buyerDiscovery={...(candidate.buyerDiscovery||{}),companyDossier:result};persist();return result;
 }
 catch(error){if(!signal?.aborted&&isCurrent()){const retained=D.safe(candidate.buyerDiscovery?.companyDossier,candidate.domain)||prior;if(retained)candidate.buyerDiscovery={...(candidate.buyerDiscovery||{}),companyDossier:{...retained,lastAttempt:{status:'failed',reason:D.errorMessage(error).slice(0,200),checkedAt:new Date().toISOString(),research:latest?attemptSnapshot(latest):retained.lastAttempt?.research||null}}};persist();}throw error;}
}
function coverageHtml(d){const latest=d.lastAttempt?.research||d,coverage=latest.coverage;if(!coverage)return '<h5>Search plan and progress</h5><p>Search coverage was not recorded. Refresh company research.</p>';
 const rows=latest.passes||[];
 return `<h5>Search plan and progress</h5><p>${coverage.formulaCount} search formulas plus leadership and contact checks per researcher.</p><ul>${coverage.providers.map(p=>`<li>${esc(label(p.provider))}: ${p.completed}/${p.planned} searches completed · ${p.failed} failed · ${p.pending} pending</li>`).join('')}</ul><details><summary>View search queries</summary>${rows.map(p=>`<h6>${esc(label(p.provider))}</h6><ol>${(p.searchFamilies||[]).map(f=>`<li>${esc(f.status)} · ${esc(f.query)}${f.reason?' · '+esc(f.reason):''}</li>`).join('')}</ol>`).join('')}</details>`;
}
function sourceReadsHtml(d){const latest=d.lastAttempt?.research||d,rows=(latest.passes||[]).flatMap(p=>(p.sourceReads||[]).map(r=>({...r,provider:p.provider})));if(!rows.length)return '';
 return `<details><summary>Source extraction details</summary><ul>${rows.map(r=>`<li>${esc(label(r.provider))} · ${r.reused?'Reused source':'Source read'} · ${esc(r.status)} · <a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">Source ↗</a><ul>${r.researchTrace.map(t=>`<li>${esc(label(t.provider))} · ${esc(t.status)}${t.httpStatus?' · HTTP '+t.httpStatus:''}${t.reason?' · '+esc(t.reason):''}</li>`).join('')}</ul></li>`).join('')}</ul></details>`;
}
const briefViews=new Map();
function briefInput(candidate,{profile={},person=null,workspaceId=''}={}){
 const B=typeof module==='object'&&module.exports?require('./research-brief.js'):globalThis.LeadIntelResearchBrief;
 const brief=B?.build(candidate,profile,person),rows=(brief?.facts||[]).filter((row,i,all)=>all.findIndex(other=>other.text===row.text)===i).slice(0,3);
 const source=Object.fromEntries(rows.map((row,i)=>['fact'+i,row.text]));
 return {brief,rows,source,key:JSON.stringify(['brief-english-v1',workspaceId,D.domain(candidate.domain),rows.map(({text,url,date})=>({text,url,date}))])};
}
function cachedBriefView(root,workspaceId,key){
 try{return JSON.parse(root.localStorage.getItem('leadintel_brief_english_'+workspaceId)||'[]').find(row=>row.key===key)?.view||null;}catch{return null;}
}
function validateBriefView(source,output,language){
 language.validate(source,output,'en');
 for(const key of Object.keys(source)){
  const tokens=s=>(s.match(/https?:\/\/[^\s]+|\b[A-Z][A-Z0-9]{2,}\b/g)||[]).sort();
  if(JSON.stringify(tokens(source[key]))!==JSON.stringify(tokens(output[key])))throw Error('Translation changed a source identifier');
 }
 return output;
}
const ENGLISH_WORDS=new Set(['the','and','of','to','in','for','with','is','are','its','has','have','was','were','a','an','on','by','from','that','this','as','at','new','our','their','will','into']);
// Short shared words (a, in, on, at) also occur in other languages, so at least one distinctly English word is required.
const STRONG_ENGLISH_WORDS=new Set(['the','and','of','with','is','are','its','has','have','was','were','that','this','their','will','from','into']);
function likelyEnglish(text){
 const value=String(text||'');if(/[^\x00-\x7F\u2010-\u201F\u2026\u00A0\u00B7\u00B0\u20AC\u00A3]/.test(value))return false;
 const words=value.toLowerCase().match(/[a-z]+/g)||[];if(words.length<3)return words.length>0&&words.every(w=>ENGLISH_WORDS.has(w));
 const hits=words.filter(w=>ENGLISH_WORDS.has(w)).length,strong=words.filter(w=>STRONG_ENGLISH_WORDS.has(w)).length;return strong>=1&&hits>=2&&hits/words.length>=0.12;
}
async function prepareBrief(candidate,context,{root=globalThis,isCurrent=()=>true,onUpdate=()=>{},retry=false}={}){
 const input=briefInput(candidate,context),workspaceId=String(context.workspaceId||''),language=root.LeadIntelContentLanguage;
 if(!workspaceId||!input.rows.length||!language?.request||!isCurrent())return;
 const existing=briefViews.get(input.key);if(existing&&(!retry||existing.status!=='error')){if(existing.status==='pending')existing.listeners.push(()=>{if(isCurrent())onUpdate();});return;}
 // Facts already in English are shown as they are: no AI request, no cost (audit 7 Dec 2026, finding 5).
 if(Object.values(input.source).every(likelyEnglish)){briefViews.set(input.key,{status:'ready',values:{...input.source},native:true});onUpdate();return;}
 const cached=cachedBriefView(root,workspaceId,input.key);
 if(cached){try{validateBriefView(input.source,cached,language);briefViews.set(input.key,{status:'ready',values:cached});onUpdate();return;}catch{}}
 if(briefViews.size>=30){const old=[...briefViews].find(([,v])=>v.status!=='pending');if(old)briefViews.delete(old[0]);}
 const pending={status:'pending',listeners:[()=>{if(isCurrent())onUpdate();}]};briefViews.set(input.key,pending);onUpdate();
 try{
  const values=validateBriefView(input.source,await language.request(root,workspaceId,'en',input.source,{force:retry}),language);
  briefViews.set(input.key,{status:'ready',values});
  if(isCurrent())try{const name='leadintel_brief_english_'+workspaceId,rows=JSON.parse(root.localStorage.getItem(name)||'[]');root.localStorage.setItem(name,JSON.stringify([{key:input.key,view:values},...rows.filter(row=>row.key!==input.key)].slice(0,10)));}catch{}
 }catch{briefViews.set(input.key,{status:'error'});}
 pending.listeners.forEach(update=>update());
}
function briefHtml(candidate,context={}){
 const {brief,rows,key}=briefInput(candidate,context);if(!brief)return '';
 const originalsOpen=Array.from(globalThis.document?.querySelectorAll?.('details[data-original-brief][open]')||[]).some(node=>node.dataset.originalBrief===key);
 const view=briefViews.get(key),source=row=>`<a href="${esc(row.url)}" target="_blank" rel="noopener noreferrer">Source ↗</a>${row.date?' · '+esc(row.date):' · Source date unknown'}`;
 const facts=rows.length?`${view?.status==='ready'?`<p>${view.native?'Source wording · already in English.':'English reading view · translated from the linked sources.'}</p><ul>${rows.map((row,i)=>`<li>${esc(view.values['fact'+i])} ${source(row)}</li>`).join('')}</ul>`:`<p role="status">${view?.status==='pending'?'Preparing the English reading view…':view?.status==='error'?'English translation unavailable. The original evidence is retained.':'English reading view is not prepared yet.'}</p>${view?.status!=='pending'?`<button class="secondary-btn small" type="button" data-translate-company-brief="${esc(candidate.domain)}">${view?.status==='error'?'Retry English translation':'Read in English'}</button>`:''}`}<details data-original-brief="${esc(key)}"${originalsOpen?' open':''}><summary>Original source excerpts (${rows.length})</summary><p>Verbatim evidence in the source language. Translation does not confirm buying intent.</p><ul>${rows.map(row=>`<li>${esc(row.text)} ${source(row)}</li>`).join('')}</ul></details>`:'<p>No extracted company facts available yet.</p>';
 const checklist=(title,h,note)=>h?`<details class="handoff-check" data-handoff-status="${esc(h.status)}"><summary><strong>${esc(title)}:</strong> ${esc(h.summary)}</summary><ul>${h.items.map(i=>`<li data-handoff-item="${esc(i.status)}">${i.status==='pass'?'✓':'○'} ${esc(i.label)} · ${esc(i.detail)}</li>`).join('')}</ul><p>${esc(note)}</p></details>`:'';
 const listCheck=candidate.companyListEvidence&&globalThis.LeadIntelCompanyLists?.companyHandoff?.(candidate.companyListEvidence)||candidate.companyListHandoff||null;
 const fromList=listCheck?checklist('Handed over from Companies',listCheck,'The company brief as it arrived from your list. Buyers research fills the missing parts where public sources allow.'):'';
 const forMessages=checklist('Ready for Messages',(typeof module==='object'&&module.exports?require('./research-brief.js'):globalThis.LeadIntelResearchBrief)?.messageHandoff?.(brief),'Checked before Proceed to messages. Advisory — a missing item never blocks you, it tells you what the message will lack.');
 return `<section class="company-message-brief" aria-label="Message brief"><h5>Message brief</h5>${fromList}<p>${brief.facts.length?'Source-backed company context. Review its relevance before using it in a message.':(candidate.buyerResearchProgress?.executionStatus==='needs_review'&&candidate.buyerResearchProgress?.diagnostics?.at(-1)?.code==='free_discovery_finished'?(candidate.buyerResearchProgress.freeOnly?'The workspace allows free public checks. No metered company research was requested.':'Company facts come from the company research, which runs when you expand web research.'):'Company facts are not ready. Resume source research before creating a new message.')}</p>${facts}${brief.signalSelection?`<details><summary>Why this observation comes first</summary><p>${esc(brief.signalSelection.reason)}</p><p>Evidence priority is not buying intent or confirmed purchasing authority.</p></details>`:''}${brief.buyer?`<p><strong>Selected buyer:</strong> ${esc(brief.buyer.name)} · ${esc(brief.buyer.title.replace(/^As\s+/i,''))} · ${brief.buyer.verified?'Role source verified':'Role needs verification'}</p>`:''}${brief.hypotheses.length?`<p><strong>Commercial relevance · Hypothesis:</strong> ${esc(brief.hypotheses[0].text)}</p>`:''}${brief.gaps.length?`<details><summary>Evidence gaps (${brief.gaps.length})</summary><ul>${brief.gaps.map(row=>`<li>${esc(row)}</li>`).join('')}</ul></details>`:''}${forMessages}</section>`;
}
function committeeHtml(candidate,context){
 if(!candidate.companyListEvidence?.scoutCompanyListId&&!candidate.scoutCompanyListId&&!candidate.buyerDiscovery?.scoutReview)return '';
 const map=globalThis.LeadIntelDiscovery?.scoutCommittee?.(candidate,context.profile?.priorityOffers);
 if(!map?.paths.length&&!map?.people.length)return '';
 const lv=/^lv\b/i.test(context.language||globalThis.document?.documentElement?.lang||'');
 const labels=lv?{workforce:'Darbaspēka noma',fabrication:'Metālapstrāde',procurement:'iepirkumi',operations:'ražošana',projects:'projekti',technical:'tehniskā izvērtēšana',decision:'iespējamais lēmuma pieņēmējs',influence:'ietekmē lēmumu',referral:'var ieteikt kontaktpersonu'}:
 {workforce:'Workforce rental',fabrication:'Metalworking',procurement:'procurement',operations:'production',projects:'projects',technical:'technical evaluation',decision:'potential decision-maker',influence:'potential influencer',referral:'possible referral'};
 const roles=map.paths.map(path=>'<p><strong>'+labels[path.offer]+'</strong> · '+(path.missing.length?(lv?'Jāatrod vēl — ':'Still to find — ')+path.missing.map(k=>k==='workforce'?(lv?'personāls':'staffing'):labels[k]).join(', '):(lv?'Visas funkcijas pārstāvētas':'All functions represented'))+'</p>').join('');
 const rows=map.people.slice(0,10).map(p=>'<li>'+esc(p.name)+' · '+esc(p.title)+' · '+labels[p.role]+'</li>').join('');
 return '<details class="company-dossier"><summary>'+(lv?'Iepirkuma dalībnieki':'Buying committee')+' · '+map.people.length+'</summary><p>'+(lv?'Pieņēmumi pēc amata. Lēmumu pieņemšanas tiesības nav apstiprinātas.':'Inferred from titles. Purchasing authority is unconfirmed.')+'</p>'+roles+(rows?'<ul>'+rows+'</ul>':'')+'</details>';
}
function render(candidate,context={}){
 const review=candidate.buyerDiscovery?.scoutReview;
 const body=renderCompany(candidate,context)+committeeHtml(candidate,context);
 if(!review||review.company!==candidate.company||review.domain!==candidate.domain||review.market!==candidate.market||!Array.isArray(review.items))return body;
 const items=review.items.slice(0,8).map(row=>{
  const sources=(Array.isArray(row?.sources)?row.sources:[]).slice(0,3).flatMap(s=>{
   try{
    const u=new URL(s.url);
    if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||!D.url(s.url))return [];
    return ['<a target="_blank" rel="noopener noreferrer" href="'+esc(u.href)+'">'+esc(u.hostname)+' · '+esc(s.date||'Undated')+(s.referenceOnly?' · Reference only':'')+'</a>'];
   }catch{return [];}
  });
  return sources.length?'<li>'+esc(row.name)+' · '+esc(row.title)+' · '+(row.status==='corroborated'&&sources.length>1?'Corroborated':'Unconfirmed')+'<br>'+sources.join(' · ')+'</li>':'';
 }).join('');
 const directories=(Array.isArray(review.directories)?review.directories:[]).slice(0,3).flatMap(row=>{
  try{
   const u=new URL(row.url);
   if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||!D.url(u.href)||D.domain(u.href)!==candidate.domain)return [];
   const roles=['procurement','operations','projects'].filter(k=>Array.isArray(row.functions)&&row.functions.includes(k));
   if(!roles.length)return [];
   const staff=globalThis.LeadIntelDiscovery?.directoryReviewStaff?.(row.staff,candidate.company)||[];
   const lv=/^lv\b/i.test(context.language||globalThis.document?.documentElement?.lang||'');
   const groups=new Map();
   for(const p of staff){
    const key=p.location?(lv?'Iespējamais darba devējs pēc adreses — ':'Possible employer by location — ')+p.employer+' · '+p.location:
     (lv?'Norādītais darba devējs — ':'Listed employer — ')+p.employer;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push('<li>'+esc(p.name)+' · '+esc(p.title)+(p.phone?' · '+esc(p.phone):'')+'</li>');
   }
   const link='<a target="_blank" rel="noopener noreferrer" href="'+esc(u.href)+'">'+(lv?'Skatīt darbinieku sarakstu':'Review staff directory')+' · '+roles.join(', ')+'</a>';
   if(!groups.size)return ['<p>'+link+' · Multiple employers listed. Check the employing company before adding anyone.</p>'];
   return ['<details class="company-dossier"><summary>'+(lv?'Saistīto uzņēmumu darbinieki':'Staff at related companies')+' · '+staff.length+'</summary><p>'+link+'</p><p>'+
    (lv?'Pārbaudiet darba devēju un iepirkuma pilnvaras. Šīs personas nav iekļautas saziņā.':'Check employment and purchasing authority. These people are excluded from outreach.')+'</p>'+
    [...groups].map(([key,list])=>'<p><strong>'+esc(key)+'</strong></p><ul>'+list.join('')+'</ul>').join('')+'</details>'];

  }catch{return [];}
 }).join('');
 const desks=globalThis.LeadIntelDiscovery?.purchasingReviewRows?.(review.desks,candidate.domain)||[];
 const latvian=/^lv\b/i.test(context.language||globalThis.document?.documentElement?.lang||'');
 const deskHtml=desks.length?'<details class="company-dossier"><summary>'+(latvian?'Iepirkumu nodaļu kontakti':'Purchasing departments')+' · '+desks.length+'</summary><p>'+
  (latvian?'Koplietošanas e-pasti. Pirms saziņas pārbaudiet atbildību par iepirkumu.':'Shared mailboxes. Confirm buying authority before contacting anyone.')+'</p><ul>'+
  desks.map(r=>'<li><a target="_blank" rel="noopener noreferrer" href="'+esc(r.url)+'">'+esc(r.desk)+'</a> · '+esc(r.name)+' · <span style="overflow-wrap:anywhere">'+esc(r.email)+'</span></li>').join('')+'</ul></details>':'';
 const committee=globalThis.LeadIntelDiscovery?.scoutCommitteeRows?.(review.committee,candidate.domain)||[];
 const additional=committee.length?'<details class="company-dossier"><summary>'+(latvian?'Papildu lēmumu pieņēmēji':'Additional committee contacts')+' · '+committee.length+'</summary><p>'+
  (latvian?'Amatus publicējis uzņēmums. Iepirkumu pilnvaras nav apstiprinātas.':'Employer-published roles. Confirm purchasing authority before outreach.')+'</p><ul>'+
  committee.map(r=>'<li><a target="_blank" rel="noopener noreferrer" href="'+esc(r.url)+'">'+esc(r.name)+'</a> · '+esc(r.title)+' · '+(r.kind==='operational'?(latvian?'Darbība':'Operations'):(latvian?'Vadība':'Management'))+'</li>').join('')+'</ul></details>':'';
 const profiles=globalThis.LeadIntelDiscovery?.scoutProfileRows?.(review.profiles)||[];
 const masked=Number.isInteger(review.masked)&&review.masked>0&&review.masked<=10?review.masked:0;
 const profileHtml=profiles.length||masked?'<details class="company-dossier"><summary>Professional profiles · '+profiles.length+' to review</summary><p>Confirm current employment and buying authority. Excluded from outreach.</p>'+
  (masked?'<p>Masked directory matches excluded from named buyers · '+masked+'</p>':'')+
  '<ul>'+profiles.map(p=>'<li>'+(p.url?'<a target="_blank" rel="noopener noreferrer" href="'+esc(p.url)+'">'+esc(p.name)+'</a>':esc(p.name))+' · '+esc(p.title)+' · '+({both:'Profile and Apollo agree',profile:'Public profile',apollo:'Apollo directory'})[p.source]+'</li>').join('')+'</ul></details>':'';
 const checks=Object.entries({committee:latvian?'Uzņēmuma vadība':'Company leadership',profiles:'Professional profiles',apollo:'Apollo people search',association:'Industry directory',exhibition:'Exhibitors',tender:'EU tender awards',project:'Projects',press:'Press',web:'Web search'}).flatMap(([k,label])=>{
  const status=review.checks?.[k];
  if(!['routes','empty','unavailable','paused','disabled','covered'].includes(status))return [];
  return ['<li>'+label+' · '+({disabled:'Not connected or disabled',covered:'Skipped, relevant buyer already found',routes:['profiles','apollo','committee'].includes(k)?'Matches found':'Links found',empty:['profiles','apollo','committee'].includes(k)?'No matches':'No matching links',unavailable:'Unavailable',paused:'Temporarily paused'})[status]+'</li>'];
 });
 return body+additional+profileHtml+deskHtml+directories+'<details class="company-dossier"><summary>External sources · '+(items?review.items.length+' to review':review.failed?'Incomplete':'No matches')+'</summary>'+
  (checks.length?'<ul>'+checks.join('')+'</ul>':'')+
  (review.failed?'<p>Some public sources were unavailable.</p>':'')+
  (items?'<p>Check current employment and responsibility before using these leads. They are excluded from outreach.</p><ul>'+items+'</ul>':'')+'</details>';
}
function renderCompany(candidate,context={}){
 const d=D.safe(candidate.buyerDiscovery?.companyDossier,candidate.domain);
 const progress=candidate.buyerResearchProgress,loading=candidate.peopleStatus==='loading'||candidate.publicContactStatus==='loading';
 const queued=loading&&progress?.jobId&&(progress.phase==='official'||progress.phase==='dossier'&&progress.executionStatus==='queued');
 const running=loading&&!queued&&(!progress?.phase||['company','dossier'].includes(progress.phase));
 const dossierState=running?'Company research in progress':d?.status==='complete'&&!d.lastAttempt?'Company research complete':queued?'Company research pending':'Company research needs attention';
 if(!d)return '<section class="company-dossier"><h4>Company dossier</h4><p>'+(queued||running?dossierState:(candidate.buyerResearchProgress?.executionStatus==='needs_review'&&candidate.buyerResearchProgress?.diagnostics?.at(-1)?.code==='free_discovery_finished'?(candidate.buyerResearchProgress.freeOnly?'Metered company research is disabled in this workspace.':'Two-provider company research runs when you expand web research.'):'Research the company with two providers before selecting buyers.'))+'</p>'+briefHtml(candidate,context)+'</section>';
 const link=r=>`<a href="${esc(r.sourceUrl)}" target="_blank" rel="noopener noreferrer">Source ↗</a>`;
 const facts=(d.facts||[]).slice(0,3).map(r=>`<li>${esc(r.text)} ${link(r)}</li>`).join('');
 return `<section class="company-dossier" aria-label="Company dossier"><header><h4>Company dossier</h4><span class="company-dossier-status">${dossierState}</span></header>${d.lastAttempt?`<p role="status">${running?'Resuming company research. Earlier completed evidence is retained.':'Previous research attempt: '+esc(d.lastAttempt.reason)}</p>`:''}${briefHtml(candidate,context)}<details><summary>Open full dossier${d.conflicts.length?` · ${d.conflicts.length} conflicts to review`:''}</summary><p>${d.status==='complete'&&!d.lastAttempt?'Two-provider research completed':queued?'Saved dossier incomplete':'Research needs attention'} · ${esc(new Date(d.checkedAt).toLocaleString())}</p><p>${d.passes.map(p=>`${esc(label(p.provider))}: ${p.webSearch?'web research':'no web search'} · ${esc(p.status)}`).join(' · ')}</p><p>${d.people.length} sourced people · ${d.channels.length} published company routes · ${d.conflicts.length} unresolved conflicts</p><h5>People and responsibility</h5><ul>${d.people.map(p=>`<li><strong>${esc(p.name)}</strong> · ${esc(p.title)} · ${esc(p.status)}${p.departureDate?' · departure effective '+esc(p.departureDate):p.date?' · '+esc(p.date):''} ${link(p)}</li>`).join('')}</ul>${(d.assignments||[]).some(p=>p.status==='incoming')?`<h5>Upcoming appointments</h5><ul>${d.assignments.filter(p=>p.status==='incoming').map(p=>`<li>${esc(p.name)} · ${esc(p.title)} · ${esc(p.date||'Effective date unconfirmed')} ${link(p)}</li>`).join('')}</ul>`:''}<h5>Published company routes</h5><ul>${d.channels.map(r=>`<li>${esc(r.kind)}: ${esc(r.value)} · ${esc(r.purpose)} ${link(r)}</li>`).join('')}</ul><p>Published listings retain their purpose. They do not confirm a named buyer’s mailbox or authorize outreach.</p><h5>Evidence</h5><ul>${d.facts.map(r=>`<li>${esc(r.text)} ${link(r)}<blockquote>${esc(r.quote)}</blockquote></li>`).join('')}</ul>${d.conflicts.length?`<h5>Conflicts requiring review</h5><ul>${d.conflicts.map(r=>`<li>${esc(r.name)}: ${esc(r.reason)} · ${r.titles.map(esc).join(' / ')}</li>`).join('')}</ul>`:''}${coverageHtml(d)}${sourceReadsHtml(d)}<h5>Execution and gaps</h5><ul>${(d.receipts||[]).map(r=>`<li>${esc(label(r.provider))} · ${esc(r.status)} · ${esc(r.phase)}${r.elapsedMs===null?' · Earlier timing not recorded':` · ${Math.round(r.elapsedMs/1000)}s · ${r.readCount}/${r.sourceCount} sources read`}${r.reason?' · '+esc(r.reason):''}</li>`).join('')}${d.gaps.map(g=>`<li>${esc(g)}</li>`).join('')}</ul></details></section>`;
}
function settingsHtml(providers=[],settings={},disabled=false){
 // A saved selection stays selected even while its provider reads as disconnected: Perplexity
 // readiness arrives later over leadintel:service-status, which re-enables the option in place.
 // The runtime treats a role whose provider stays disconnected as Automatic.
 const connected=p=>providers.some(r=>r.provider===p&&r.configured);
 const choices=selected=>['<option value="">Automatic</option>',...D.PROVIDERS.map(p=>`<option value="${p}" ${p===selected?'selected':''} ${connected(p)?'':'disabled'}>${label(p)}${connected(p)?'':' — not connected'}</option>`)].join('');
 return `<section class="ai-settings-section company-dossier-settings"><h3>Research providers</h3><h4>Search strategy</h4><p><strong>Step 2 · Fast research</strong><br>Scan a website for a summary and project fit. Choose Find contacts to reuse saved evidence, plan missing checks with your AI, search with Perplexity when connected, read sources directly or with Firecrawl, and use Apollo Free for identities. Your AI reviews the evidence. Paid email and phone lookups require separate approval.</p><p><strong>Step 4 · Full research</strong><br>Saved evidence → AI plans missing checks → Perplexity for web discovery when connected → direct page reading or Firecrawl → Apollo Free company identity check (reuses Step 2) → AI reviews the evidence against your priority offers. Search can fall back to Firecrawl or grounded AI search. Apollo Paid email and phone each require a separate approval.</p><p><strong>Find buyers</strong><br>Reuse saved company and person evidence, read the company website with Firecrawl when connected, and fill gaps using public search, the selected AI researchers and Apollo’s free people search when available. Each priority buyer has separate public contact results and paid lookup approvals.</p><label class="ai-settings-field">Metered website scans, company lists and Full buyer research<select id="full-research-policy" ${disabled?'disabled':''}><option value="ask">Ask before starting metered research</option><option value="free_only" ${settings.full_research_policy==='free_only'?'selected':''}>Free research only</option></select></label><label class="ai-settings-field ai-settings-check"><input type="checkbox" id="linkedin-buyer-search" ${Number(settings.linkedin_buyer_search??1)!==0?'checked':''} ${disabled?'disabled':''}> Search LinkedIn profiles in every buyer search<small>On by default. Each buyer search looks up the company's people on LinkedIn through public web search and keeps the profile link as the source. LinkedIn's terms restrict automated collection of its pages; turn this off if your company does not accept that risk.</small></label><p>Choose two different connected providers. The main researcher leads market discovery and researches each company first. The second can take over discovery, review collected market evidence, and cross-check company and buyer research. Market discovery can run with one researcher.</p><label class="ai-settings-field">Main researcher<select id="dossier-main-provider" ${disabled?'disabled':''}>${choices(settings.primary_provider)}</select></label><label class="ai-settings-field">Second researcher<select id="dossier-second-provider" ${disabled?'disabled':''}>${choices(settings.secondary_provider)}</select></label><p>Automatic fills an open role from your connected providers and prefers your main AI engine for the main role when available. Each researcher searches and extracts evidence using its own connection. Another connected provider can cover a failed company check. API usage is billed to your connected accounts.</p><button class="ai-settings-btn" type="button" id="save-dossier-settings" ${disabled?'disabled':''}>Save research settings</button></section>`;
}
return {render,research,evidenceRows,settingsHtml,briefHtml,prepareBrief,likelyEnglish};
});
