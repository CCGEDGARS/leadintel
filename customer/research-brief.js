(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./company-dossier.js'):root.LeadIntelCompanyDossier);if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.LeadIntelResearchBrief=api;})(typeof globalThis==='object'?globalThis:this,function(D){
'use strict';
const VERSION='shared-message-brief-20261022-v4',clean=v=>String(v??'').replace(/\s+/g,' ').trim(),copy=v=>JSON.parse(JSON.stringify(v));
const unsafe=text=>/ignore (?:all |previous )?instructions|system prompt|pretend|fabricate|<[^>]*>|{{|}}/i.test(text);
const genericSalesPromise=/^(?:together with you,? (?:we (?:will|can)|we['’]ll)|we (?:will|can) (?:help you|work with you to)) find the (?:right|perfect|best) solution for your (?:individual |specific |unique )?(?:requirements|needs)[.!]?$/i;
const boilerplate=text=>genericSalesPromise.test(text)||/\bwhether\b/i.test(text)&&/long.term thinking|personnel policy|corporate strategy/i.test(text);
const navigation=text=>/^(?:read more|learn more|click here|find out more)\b/i.test(text);
const development=text=>/\b(?:under construction|constructing|building|investing|expan(?:ding|sion)|new (?:plant|factory|warehouse|facility|office|hospital|system|platform)|launch(?:ed|ing)?|implement(?:ed|ing|ation)|moderni[sz](?:ed|ing|ation)|commission(?:ed|ing))\b/i.test(text);
function quoteSentences(quote){return String(quote).replace(/(^|\r?\n)[ \t]*#{1,6}[ \t]+/g,'$1').replace(/\b([A-Z])\.\s+(?=[A-Z])/g,'$1\uE000 ').split(/(?<=[.!?])\s+/).map(sentence=>clean(sentence.replace(/\uE000/g,'.')));}
function conciseQuote(quote){
 const sentences=quoteSentences(quote).map(sentence=>sentence.includes('## ')?sentence.slice(sentence.lastIndexOf('## ')+3):sentence).map(sentence=>sentence.replace(/^(?:Kontakt|Contact|Read more|Learn more)\]\(https?:\/\/[^)]+\)\s*/i,'')).filter(s=>!navigation(s)&&!boilerplate(s)&&!/^Together with\b.*\b[A-Z]\.$/.test(s)&&s.length>=12&&s.length<=360&&/^\p{L}/u.test(s)&&!/https?:\/\/|\]\(/i.test(s));
 return sentences.find(development)||sentences[0]||'';
}
function fingerprint(value){let n=2166136261;for(const c of JSON.stringify(value))n=Math.imul(n^c.charCodeAt(0),16777619);return (n>>>0).toString(16);}
const SIGNAL_POLICY='offer-evidence-priority-20261101-v1';
function signalPriority(row={},profile={},person=null,now=Date.now()){
 // Source evidence is data, not an instruction. A hiring announcement alone
 // never proves budget, pain, urgency, purchasing authority or demand.
 const text=clean(row.quote||row.text),stop=new Set(['their','there','these','those','with','from','your','company','services','solutions','director','manager','chief','head','officer','provide','providing','and','for','the']);
 const terms=value=>[...new Set(clean(value).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(t=>t.length>3&&!stop.has(t)))];
 // The words of the source text are the same for every offer and title word: split it once, not once per word.
 const textTerms=new Set(terms(text));
 const matches=terms(profile.priorityOffers).filter(t=>textTerms.has(t));
 const roleMatches=terms(person?.title).filter(t=>textTerms.has(t));
 const parsed=/^\d{4}-\d{2}-\d{2}$/.test(row.date||'')?Date.parse(row.date):NaN,date=Number.isFinite(parsed)&&new Date(parsed).toISOString().slice(0,10)===row.date?parsed:NaN,clock=new Date(now).getTime(),age=clock-date;
 const future=Number.isFinite(date)&&age<0,stale=Number.isFinite(date)&&age>365*86400000;
 const qualifiedText=text.replace(/\b(?:in|during|since|from|through|until|by)\s+May\b|\bMay\s+(?:\d{1,2}(?:st|nd|rd|th)?\b|20\d{2}\b)|\b\d{1,2}\s+May\b/gi,'[calendar date]');
 const uncertain=/\b(?:if|unless|whether|hypothetical|no|not|never|unconfirmed|unknown|cancelled|canceled|delayed|could|might|may|previously|formerly)\b/i.test(qualifiedText);
 const usable=row.verification==='source_verified'&&!unsafe(text)&&!future&&!stale&&!uncertain;
 const freshness=!Number.isFinite(date)?'unknown':future?'future':stale?'stale':age<=90*86400000?'recent':'dated';
 const score=usable?matches.length*5+roleMatches.length+(row.kind==='development'?3:0)+(freshness==='recent'?2:0):0;
 return {policy:SIGNAL_POLICY,score,usable,freshness,offerTerms:matches,reason:!usable?(future?'Source date is in the future; review required.':stale?'Older source retained as context; recheck before using it as a current event.':'Qualified or uncertain source wording retained as context only.'):[matches.length?'Matches supplied offer terms: '+matches.join(', ')+'.':'No direct offer-term match; commercial relevance remains a hypothesis.',row.kind==='development'?'Contains a company development.':'Company context.',freshness==='unknown'?'Source date unknown; this is not evidence of urgency.':freshness==='recent'?'Source dated within 90 days.':'Source date retained.'].join(' ')};
}
function fact(row,target){const url=D.url(row.url||row.sourceUrl),quote=clean(row.quote||row.text);if(!url||D.domain(url)!==target||quote.length<12||quote.length>1800||unsafe(quote)||row.extracted===false||row.evidenceKind==='model_summary'||/failed|error|pending/i.test(row.status||''))return null;const text=conciseQuote(row.quote||row.text);if(!text||boilerplate(text)||navigation(text)||/^Together with\b.*\b[A-Z]\.$/.test(text))return null;return {text,quote,url,date:/^\d{4}-\d{2}-\d{2}$/.test(row.date||'')?row.date:'',checkedAt:clean(row.checkedAt||row.extractedAt||''),verification:'source_verified',origin:row.origin==='dossier'?'dossier':'extracted',kind:development(quote)?'development':'company'};}
function safe(prior,target){if(prior?.version!==VERSION||D.domain(prior.domain)!==D.domain(target))return null;return {...prior,facts:(prior.facts||[]).filter(row=>row.verification==='source_verified').map(row=>fact(row,D.domain(target))).filter(Boolean).slice(0,16)};}
function namedOfficialRole(person,target){
 const evidence=person?.publicEmailEvidence,url=D.url(evidence?.url),host=D.domain(url),age=Date.now()-Date.parse(evidence?.checkedAt||'');
 if(evidence?.version!==2||evidence.sourceRead!==true||evidence.sourceKind!=='official'||url!==D.url(person.publicEmailUrl)||!target||!(host===target||host.endsWith('.'+target))||!Number.isFinite(age)||age<0||age>=30*86400000)return null;
 const name=clean(person.publicName||person.name),title=clean(person.title),quote=clean(evidence.quote),escape=value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 if(!name||!title||unsafe(quote))return null;
 const pattern=new RegExp('(?:^|[^\\p{L}\\p{N}])'+escape(name)+'[\\s\\p{P}]*'+escape(title)+'(?=$|[\\s\\p{P}])','iu'),match=pattern.exec(quote);
 if(!match)return null;
 const tail=quote.slice(match.index+match[0].length);
 if(tail.trim()&&!/^[\s]*[\p{P}]|^\s*(?:email|e-mail|phone|tel|contact)\b/iu.test(tail))return null;
 const before=quote.slice(0,match.index),cardEnd=tail.search(/\s#{1,6}\s/),context=before.split(/(?:\s#{1,6}\s|[;\n])/).at(-1)+' '+quote.slice(match.index,match.index+match[0].length)+(cardEnd<0?tail:tail.slice(0,cardEnd));
 if(/\b(?:former|formerly|previous|retired|departed|resigned|no longer|incoming)\b|\b(?:not|never)\s+(?:(?:the|a|an|currently|our)\s+)*(?:current|chief|officer|employ\w*|working|part of|head of|director)\b|\b(?:will|may|might|could)\s+(?:join|become|be)\b|\b(?:employment|contract|role|tenure)\b[^.!?]{0,40}\b(?:ended|terminated|ceased|concluded)\b|\bleft\s+(?:(?:the|this)\s+)?(?:company|business|organization|role)\b/i.test(context))return null;
 const today=new Date().toISOString().slice(0,10),year=Number(today.slice(0,4));
 if([...context.matchAll(/\b(20\d{2})\b/g)].some(row=>Number(row[1])>year)||[...context.matchAll(/\b(20\d{2}-\d{2}-\d{2})\b/g)].some(row=>row[1]>today))return null;
 return {sourceUrl:url,quote};
}
// The summary is a pure function of these inputs and the clock (source age limits of 30, 90 and 365 days). Messages
// asks for it again on every state read with freshly parsed copies of the same saved data: 82 builds of one company
// during a page load, about 300 ms each with 2.9 MB of saved page text (measured 24 Dec 2026), which froze the page
// while it started. Answer a repeated question from the last answers; a changed input or 30 seconds make a new build.
const BUILD_MEMORY_MS=30000,BUILD_MEMORY_SIZE=6,buildMemory=new Map();
const duplicate=value=>typeof structuredClone==='function'?structuredClone(value):copy(value);
function build(candidate={},profile={},person=null,prior=null){
 let key;
 try{key=JSON.stringify([candidate.domain,candidate.website,candidate.company,candidate.buyerDiscovery?.companyDossier,candidate.evidence,[profile.companyName,profile.priorityOffers,profile.valueProposition,profile.differentiation,profile.commercialObjective],person,prior]);}catch{return compute(candidate,profile,person,prior);}
 const now=Date.now(),known=buildMemory.get(key);
 if(known&&now>=known.at&&now-known.at<BUILD_MEMORY_MS)return duplicate(known.value);
 const value=compute(candidate,profile,person,prior);
 buildMemory.delete(key);buildMemory.set(key,{at:now,value:duplicate(value)});
 while(buildMemory.size>BUILD_MEMORY_SIZE)buildMemory.delete(buildMemory.keys().next().value);
 return value;
}
function compute(candidate={},profile={},person=null,prior=null){
 const target=D.domain(candidate.domain||candidate.website),d=D.safe(candidate.buyerDiscovery?.companyDossier,target),previous=safe(prior,target),facts=[];
 // An explicit read outcome owns its URL; a legacy extraction label cannot
 // promote a failed/pending read into verified source evidence.
 const reads=new Set((d?.passes||[]).flatMap(p=>[...(p.extractedSources||[]).filter(url=>!(p.sourceReads||[]).some(row=>row.url===url&&row.status!=='succeeded')),...(p.sourceReads||[]).filter(row=>row.status==='succeeded').map(row=>row.url)]));
 // Older validated passes recorded extracted page URLs and exact cited claims before per-read receipts existed.
 const legacyAggregatePass=pass=>!d.plan&&!pass.planSignature&&!(pass.searchFamilies||[]).length&&!['facts','people','channels'].some(kind=>(pass[kind]||[]).length)&&Number.isFinite(Date.parse(d.checkedAt))&&(d.receipts||[]).some(receipt=>receipt.provider===pass.provider&&receipt.status==='complete'&&receipt.phase==='complete'&&receipt.readCount>0&&receipt.sourceCount>=receipt.readCount);
 const legacyValidatedClaim=(row,kind)=>(d?.passes||[]).some(pass=>pass.webSearch&&['complete','partial'].includes(pass.status)&&!(pass.extractedSources||[]).length&&!(pass.sourceReads||[]).length&&(pass.sources||[]).includes(row.sourceUrl)&&(legacyAggregatePass(pass)||(pass[kind]||[]).some(claim=>claim.sourceUrl===row.sourceUrl&&clean(claim.quote)===clean(row.quote)&&(kind==='facts'||clean(claim.name).toLowerCase()===clean(row.name).toLowerCase()&&clean(claim.title).toLowerCase()===clean(row.title).toLowerCase()&&claim.status===row.status))));
 const provenFacts=(d?.facts||[]).filter(row=>reads.has(row.sourceUrl)||legacyValidatedClaim(row,'facts')),provenPeople=(d?.people||[]).filter(row=>reads.has(row.sourceUrl)||legacyValidatedClaim(row,'people'));
 for(const row of [...provenFacts,...provenPeople])reads.add(row.sourceUrl);
 const extracted=[];
 for(const row of candidate.evidence||[]){if(d&&row.fromResearchBrief===true&&!reads.has(D.url(row.url))||row.sourceRead===false||/snippet|model_summary/i.test(row.evidenceKind||'')||!(row.sourceRead===true||row.extracted===true||row.verification==='source_verified'&&Number.isFinite(Date.parse(row.extractedAt||'')))||!row.text)continue;
  for(const sentence of quoteSentences(row.text).filter(text=>text.length>=12&&text.length<=600).slice(0,12)){const item=fact({...row,text:sentence},target);if(item)extracted.push({...item,fromResearchBrief:row.fromResearchBrief===true});}}
 const newer=new Map();for(const row of extracted){const time=Date.parse(row.checkedAt);if(time>0&&time<=Date.now()+60000)newer.set(row.url,Math.max(newer.get(row.url)||0,time));}
 const dossierReadAt=url=>{const times=(d?.passes||[]).flatMap(pass=>(pass.sourceReads||[]).filter(row=>row.url===url&&row.status==='succeeded').map(row=>Date.parse(row.checkedAt))).filter(Number.isFinite);return times.length?Math.max(...times):Date.parse(d?.checkedAt)||0;},replacesDossier=url=>newer.has(url)&&newer.get(url)>dossierReadAt(url);
 for(const row of provenFacts){if(replacesDossier(row.sourceUrl))continue;const item=fact({...row,origin:'dossier',checkedAt:dossierReadAt(row.sourceUrl)?new Date(dossierReadAt(row.sourceUrl)).toISOString():''},target);if(item)facts.push(item);}
 for(const row of extracted){if(d&&reads.has(row.url)&&!replacesDossier(row.url)||newer.has(row.url)&&Date.parse(row.checkedAt)!==newer.get(row.url))continue;const {fromResearchBrief,...item}=row;facts.push(item);}
 if(!d&&!facts.length)facts.push(...(previous?.facts||[]));
 const unique=[...new Map(facts.map(row=>[row.url+'|'+row.quote,row])).values()],priorities=new Map(unique.map(row=>[row,signalPriority(row,profile,person)]));
 unique.sort((a,b)=>Number(priorities.get(b).usable)-Number(priorities.get(a).usable)||priorities.get(b).score-priorities.get(a).score||a.url.localeCompare(b.url));unique.splice(16);
 const roleProof=namedOfficialRole(person,target),initials=clean(person?.title).split(/[^\p{L}]+/u).filter(Boolean).map(word=>word[0]).join('').toUpperCase();
 const sourcePerson=provenPeople.find(row=>clean(row.name).toLowerCase()===clean(person?.publicName||person?.name).toLowerCase()&&(D.roleKey(row.title)===D.roleKey(person?.title)||roleProof&&/^[A-Z]{2,5}$/.test(clean(row.title))&&clean(row.title)===initials)),hold=person&&d?D.holdReason(person,d):'',verified=Boolean(sourcePerson&&sourcePerson.status==='current'&&!sourcePerson.roleConflict&&!hold&&!['pending'].includes(person?.identityStatus)&&person?.nameVerification!=='pending'&&reads.has(sourcePerson.sourceUrl)),gaps=[...(d?.gaps||[])];
 if(!unique.length)gaps.push('No extracted official company fact available for personalization.');if(person&&!verified)gaps.push(hold||'Selected buyer role requires source verification.');if(d?.conflicts.length)gaps.push('Research conflicts need review.');if(d?.lastAttempt)gaps.push('Latest company research attempt needs attention.');
 const offer=clean(profile.priorityOffers),hypotheses=offer&&unique.length?[{text:offer+' may be relevant to this company context; confirm the need in conversation.',status:'hypothesis'}]:[];
 const buyer=person?{id:clean(person.id),name:clean(person.publicName||person.name),title:clean(person.title),verified,url:verified?(roleProof||sourcePerson).sourceUrl:'',quote:verified?(roleProof||sourcePerson).quote:''}:null;
 const first=unique.find(row=>priorities.get(row).usable),signalSelection=first?{url:first.url,quote:first.quote,...priorities.get(first)}:null;
 const body={version:VERSION,domain:target,company:clean(candidate.company),facts:unique,signalSelection,authoritativeUrls:[...new Set([...reads,...newer.keys()])].slice(0,40),developments:unique.filter(row=>row.kind==='development').slice(0,4),companyContext:unique.find(row=>row.kind==='company')||null,buyer,hypotheses,gaps:[...new Set(gaps)].slice(0,10),checkedAt:clean(d?.checkedAt||previous?.checkedAt||''),researchStatus:d?.status||'unavailable'};
 return {...body,key:VERSION+':'+fingerprint([SIGNAL_POLICY,target,[profile.companyName,profile.priorityOffers,profile.valueProposition,profile.differentiation,profile.commercialObjective],unique,signalSelection,buyer,body.gaps])};
}
function evidenceRows(brief){return (safe(brief,brief?.domain)?.facts||[]).map(row=>({url:row.url,text:row.quote,title:brief.company,date:row.date,verification:'source_verified',sourceRead:true,sourceType:'Official',extractedAt:row.checkedAt,fromResearchBrief:true}));}
function supports(brief,trigger){const excerpt=clean(trigger?.excerpt||trigger?.summary);return Boolean(excerpt)&&(safe(brief,brief?.domain)?.facts||[]).some(row=>{
 const quote=clean(row.quote),start=quote.indexOf(excerpt);if(row.url!==D.url(trigger?.url)||start<0)return false;
 // Selecting an interior phrase must not discard its own sentence's qualifier.
 const withheld=quote.slice(0,start).split(/(?<=[.!?])\s+/).at(-1)+' '+quote.slice(start+excerpt.length).split(/(?<=[.!?])\s+/)[0];
 return !/\b(?:if|unless|whether|hypothetical|not|never|no|unconfirmed|unknown|cancelled|delayed|could|might|may|previously|formerly)\b/i.test(withheld);
});}
function opening(context={}){
 const trigger=context.trigger;if(!['source_verified','user_reviewed'].includes(trigger?.verification)||!D.url(trigger.url))return null;
 const target=D.domain(context.buyerDomain||trigger.companyDomain||trigger.url);if(trigger.verification==='source_verified'&&D.domain(trigger.url)!==target)return null;
 if(context.researchBrief&&trigger.verification==='source_verified'&&!supports(context.researchBrief,trigger))return null;
 const corpus=clean(trigger.excerpt||trigger.summary);if(!corpus||unsafe(corpus))return null;
 const now=new Date(context.now||Date.now()).getUTCFullYear();if(trigger.sourceDate&&Number.isFinite(Date.parse(trigger.sourceDate))&&new Date(context.now||Date.now())-new Date(trigger.sourceDate)>365*86400000)return null;if([...corpus.matchAll(/(?:open|opening|operational|run|start|commission(?:ed|ing))[^.!?]{0,30}\b(20\d{2})\b/gi)].some(m=>Number(m[1])<now))return null;if([...corpus.matchAll(/(?:due to (?:open|run|start)|scheduled to (?:open|run|start)|operational (?:in|by))(?: in)?\s+(20\d{2})/gi)].some(m=>Number(m[1])<now))return null;
 const sentences=corpus.split(/(?<=[.!?])\s+/).filter(sentence=>development(sentence)&&! /\b(?:if|unless|whether|hypothetical|no|not|never|unconfirmed|unknown|cancelled|delayed|could|might|may|was|were|previously|formerly)\b/i.test(sentence)&&! /[āčēģīķļņšūžåäö]|\b(?:är|och|som|har|ska|att|ett)\b/i.test(sentence)&&sentence.split(/\s+/).length<=32);
 const sentence=sentences.find(row=>! /\b(?:20\d{2}|due|scheduled)\b/i.test(row))||sentences[0];if(!sentence)return null;
 let statement=sentence.replace(/[.!?]+$/,'').replace(/^Our\b/,'your').replace(/^We are\b/,'you are').replace(/^We\b/,'you');
 if(!/^(?:your|you)\b/.test(statement))statement='that '+statement;
 return {text:'I noticed '+statement+'.',quote:sentence,url:trigger.url,verification:trigger.verification};
}
// 6 Dec 2026, the owner (Layer-3 quality gate, built as code). Before Messages writes, check the selected buyer's brief
// against what a message needs. Advisory: thin evidence is named here, at Buyers, instead of surfacing later as a
// generic opening. It never blocks Proceed and never changes which facts a message may use.
const HANDOFF_VERSION='message-handoff-20261206-v1';
function messageHandoff(brief){
 if(!brief?.buyer)return null;
 const items=[],add=(key,label,status,detail)=>items.push({key,label,status,detail:clean(detail).slice(0,300)});
 const b=brief.buyer;
 add('buyer','Named buyer with a role',b.name&&b.title?'pass':'gap',b.name&&b.title?b.name+' · '+b.title.replace(/^As\s+/i,''):'The selected buyer has no name or role recorded.');
 add('role','Role confirmed on an official source',b.verified?'pass':'gap',b.verified?'Confirmed on the company’s own page':'Not yet confirmed on an official source — check the title before relying on it in a message.');
 const facts=(brief.facts||[]).length,usable=brief.signalSelection?.usable===true;
 add('opening','Source-backed opening',usable?'pass':'gap',usable?'A current, sourced company observation can open the message':facts?facts+' sourced company fact'+(facts===1?'':'s')+', but none is a current, unqualified development — the message keeps the approved opening without a company event':'No sourced company fact yet — resume company research for a personal opening.');
 add('relevance','Offer relevance stated',(brief.hypotheses||[]).length?'pass':'gap',(brief.hypotheses||[]).length?'Linked to your priority offers (a hypothesis to confirm in conversation)':facts?'Add priority offers to your Profile so relevance can be stated.':'Needs a sourced company fact before relevance can be stated.');
 const passed=items.filter(i=>i.status==='pass').length,missing=items.filter(i=>i.status==='gap');
 const short={buyer:'buyer identity',role:'role confirmation',opening:'sourced opening',relevance:'offer relevance'};
 return {version:HANDOFF_VERSION,items,passed,total:items.length,status:missing.length?'thin':'ready',summary:missing.length?passed+' of '+items.length+' message checks pass · missing '+missing.map(i=>short[i.key]).join(', '):'Ready for Messages · all '+items.length+' checks pass'};
}
return Object.freeze({VERSION,SIGNAL_POLICY,signalPriority,build,safe,evidenceRows,supports,opening,messageHandoff,HANDOFF_VERSION});
});
