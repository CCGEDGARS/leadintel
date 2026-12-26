(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.LeadIntelCompanyLists=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const StrategyIntegrity=typeof module==='object'&&module.exports?require('./strategy-integrity.js'):globalThis.LeadIntelStrategyIntegrity;
 const US=typeof module==='object'&&module.exports?require('./us-market.js'):globalThis.LeadIntelUSMarket;
 const TargetCriteria=typeof module==='object'&&module.exports?require('./target-criteria.js'):globalThis.LeadIntelTargetCriteria;
 const clean=(v,n=500)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,n);
 function url(v){try{const u=new URL(v);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password&&!u.port&&u.hostname.includes('.')&&!/^(?:localhost|127\.|10\.|192\.168\.|169\.254\.)|\.local$/.test(u.hostname)?u.href:'';}catch{return '';}}
 const domain=v=>{try{return new URL(url(v)).hostname.replace(/^www\./,'').toLowerCase();}catch{return '';}};
 const QUALITY_VERSION='20261119-reviewed-evidence-v2';
 const PROFILE_VERSION='20261119-profiles-signals-v3';
 const isLookalike=s=>s?.kind==='lookalike'||s?.type==='lookalike'||/(?:^|[-_])lookalike(?:[-_]|$)/i.test(clean(s?.id))||/^look[ -]?alike(?:\s+(?:signal|companies|customers))?$/i.test(clean(s?.name));
 // Forty operations a company: a kept company cost 22–43 operations in four measured lists of ten (215, 325, 390 and
 // 434 operations, 23–25 Nov 2026). With twenty, every list stopped at its allowance before it was full.
 const recommendedBudget=count=>Math.min(5000,Math.max(100,Number(count||10)*40));
 // The strength the customer gave a buying signal in Strategy (1 to 10, there called weight). It ranks every use of the
 // signal (owner, 25 Dec 2026: "scout must implement and obey these settings"). Without a number the High, Medium or Low
 // choice counts, with the same values as market-engine.js.
 const signalStrength=s=>{const n=s?.weight===''||s?.weight==null?NaN:Number(s.weight);return Number.isFinite(n)?Math.max(1,Math.min(10,n)):({high:9,medium:7,low:5})[clean(s?.priority).toLowerCase()]||6;};
 const importance=(raw,signals)=>{const out={};for(const s of signals){const w=Number(raw.weights?.[s.id]??signalStrength(s));if(!Number.isFinite(w)||w<1||w>10)return null;out[s.id]=w;}return out;};
 // The strength stands once in a list's criteria, under weights.
 const withoutStrength=signals=>signals.map(({weight,...s})=>s);
 function options(main={}){
  const refs=[],groups=[],seen=new Set(),portfolio=main.referenceCustomerPortfolio||{};
  const lists=(portfolio.lists||[]).slice();
  if(main.referenceCustomers?.rows?.length&&!lists.some(l=>l.id===portfolio.selectedListId))lists.push({id:'current',name:'Current references',active:true,reference:main.referenceCustomers});
  for(const list of lists){const ref=list.reference||{},members=[];
   for(const row of ref.rows||[]){const website=url(row.website),key=list.id+':'+row.id,analysis=ref.analyses?.[row.id]||{};
    if(!website||seen.has(key))continue;seen.add(key);
    const evidence=(analysis.sourceEvidence||[]).filter(e=>url(e.url)&&clean(e.quote).length>=12).map(e=>({field:clean(e.field,80),quote:clean(e.quote,700),url:url(e.url)})).slice(0,12);
    refs.push({id:key,name:clean(row.companyName,180)||domain(website),website,groupId:list.id,group:clean(list.name,120),active:list.active===true&&(ref.publishedModel?.active!==false)&&(!(ref.publishedModel?.activeIds||ref.activeIds)?.length||(ref.publishedModel?.activeIds||ref.activeIds).includes(row.id)),reason:clean(row.reason,500),evidence,summary:clean(analysis.summary,1200),ready:evidence.length>0});members.push(key);
   }
   if(members.length)groups.push({id:list.id,name:clean(list.name,120),referenceIds:members});
  }
  const signals=[],market=main.market||{},deleted=new Set(market.deletedSignalIds||[]),saved=market.signals||[];
  const lookalike=saved.find(isLookalike),lens=(market.icps||[]).find(i=>i.id==='icp-reference-lookalike'||i.type==='lookalike'||i.type==='lookalike-led');
  // Legacy reference-only workspaces have no signal configuration. Once signals
  // are configured, an inactive/deleted signal must never be silently restored.
  const lookalikeDeleted=[...deleted].some(id=>/(?:^|[-_])look[ -]?alike(?:[-_]|$)/i.test(id));
  if(lookalike?lookalike.active!==false&&!deleted.has(lookalike.id):!lookalikeDeleted&&(lens?lens.active!==false:!Array.isArray(market.signals)))signals.push({id:'lookalike',kind:'lookalike',name:'Lookalike',keywords:[],description:'Similarity to your selected reference companies',sourceId:lookalike?.id||'lookalike',weight:signalStrength(lookalike)});
  for(const s of saved){const id=clean(s.id,120);if(!id||s.active===false||deleted.has(id)||isLookalike(s)||signals.some(x=>x.id===id))continue;signals.push({id,name:clean(s.name||s.label||id,180),keywords:(Array.isArray(s.keywords)?s.keywords:String(s.keywords||'').split(/[,;\n]/)).map(v=>clean(v,120)).filter(Boolean).slice(0,10),description:clean(s.description||s.evidenceToLookFor||s.reason,700),weight:signalStrength(s)});}
  const discovery=typeof module==='object'&&module.exports?require('./discovery-engine.js'):globalThis.LeadIntelDiscovery;
  const projectFactRules=discovery?.projectFactRules(main.market?.campaignRequirements,main.answers)||[];
  const result={...US?.scope(main.targetMarkets,main.usStates),references:refs,groups,signals,markets:(main.targetMarkets||[]).map(v=>clean(v,100)).filter(Boolean),profile:{...(market.campaignRequirements?{campaignRequirements:String(market.campaignRequirements).slice(0,4000)}:{}),...(projectFactRules.length?{projectFactRules}:{}),buyerRoles:clean(main.profile?.decisionMakers||main.answers?.buyer_roles,2000),offers:clean(main.profile?.priorityOffers||main.answers?.priority_offers||main.answers?.priorityOffers,1500),idealCustomer:clean(main.profile?.idealCustomer||main.answers?.ideal_customer,1500),exclusions:clean(main.profile?.exclusions||main.answers?.exclusions,1500),website:url(main.website||main.profile?.website)}};
  return {...result,...profileOptions(main,result)};
 }
 function configuration(raw={},available={}){
  if(Object.hasOwn(raw,'profileIds'))return profileConfiguration(raw,available);
  const fail=m=>{throw Object.assign(Error(m),{status:400});};
  const count=Number(raw.count);if(!Number.isInteger(count)||count<1||count>200)fail('Choose between 1 and 200 companies.');
  const ids=[...new Set(raw.signalIds||[])];if(!ids.length||ids.length>8)fail('Select between one and eight signals.');
  const signals=ids.map(id=>available.signals.find(s=>s.id===id&&s.active!==false));if(signals.some(s=>!s))fail('A selected signal is no longer active. Reload the list criteria from Strategy.');
  const selected=[...new Set(raw.referenceIds||[])],references=selected.map(id=>available.references.find(r=>r.id===id));
  if(references.some(r=>!r))fail('A selected reference changed. Reload the list criteria.');
  if(ids.includes('lookalike')&&(!references.length||references.length>15||references.some(r=>!r.ready)))fail('Select 1–15 analyzed references. Analyze their websites in Profile first.');
  const markets=[...new Set((Array.isArray(raw.markets)?raw.markets:[]).map(v=>clean(v,100)).filter(Boolean))];if(!markets.length||markets.length>10)fail('Choose 1–10 target countries or markets.');
  const budget=Number(raw.budget??recommendedBudget(count));if(!Number.isInteger(budget)||budget<10||budget>5000)fail('Choose a research allowance between 10 and 5,000 operations.');
  const weights=importance(raw,signals);if(!weights)fail('Signal strength must be between 1 and 10.');
  return {version:2,qualityVersion:QUALITY_VERSION,name:clean(raw.name,120)||'Company list',count,...US?.scope(markets,available.usStates),signals:withoutStrength(signals),referenceIds:selected,references:ids.includes('lookalike')?references:[],markets,mode:raw.mode==='all'?'all':'any',weights,budget,profile:available.profile||{}};
 }
 // A quote must exist in the cited page, but pages arrive as markdown and models quote the visible
 // text: on 3 Dec 2026 a live Danish run lost 323 of 323 checks because company names sit in styled
 // headings ("# **Hobro Rustfri Procesteknik**") and sentences carry [links](…), so no identity quote
 // could ever match. Folding strips markdown syntax and normalizes punctuation on both sides; it adds
 // no words, so an invented quote still fails.
 const foldEvidence=v=>String(v??'').replace(/!\[[^\]]*\]\([^()]*\)/g,' ').replace(/\[([^\]]*)\]\(([^()]|\([^()]*\))*\)/g,'$1').replace(/[*_#>`~|]/g,' ').replace(/[\u2018\u2019\u201A\u2032]/g,"'").replace(/[\u201C\u201D\u201E\u00AB\u00BB\u2033]/g,'"').replace(/[\u2010-\u2015\u2212]/g,'-').replace(/\s+/g,' ').trim().toLowerCase();
 const contains=(text,quote)=>{const q=foldEvidence(clean(quote,3000));return q.length>=12&&foldEvidence(clean(text,60000)).includes(q);};
 function assess(raw,config,pages,now=Date.now(),trace){
  const result=assessCompany(raw,config,pages,now,trace);
  if(!result||result.market!=='United States')return result;
  const evidence=US.ownEvidence(result.website,[result.identity,result.locationEvidence,result.commercialFit,...(result.profileMatches||[]),...(result.matches||[]),...pages]);
  const match=US.match(config.usStates||[],evidence,result.company);
  if(!match&&config.usStates?.length&&trace)trace.check='us_state_footprint';
  return match?{...result,usFootprint:match}:config.usStates?.length?null:result;
 }
 // The name of the check that refused an answer ('' when the answer passes). It runs the same code as the verdict.
 function refusedCheck(raw,config,pages,now=Date.now()){
  const trace={};
  return assess(raw||{},config,pages,now,trace)?'':trace.check||'unspecified';
 }
 function assessCompany(raw,config,pages,now,trace){
  if(config.qualityVersion===PROFILE_VERSION)return assessProfiles(raw,config,pages,now,trace);
  const website=url(raw.website),host=domain(website),company=clean(raw.company,180);if(!host||!company||host===domain(config.profile.website)||config.references.some(r=>domain(r.website)===host)||raw.excluded===true)return null;
  const proof=e=>{const page=pages.find(p=>p.url===url(e?.url));return page&&contains(page.text,e.quote)?{url:page.url,quote:clean(e.quote,1000),readAt:page.readAt,date:clean(e.date,40)}:null;};
  const attributed=e=>config.qualityVersion===QUALITY_VERSION?attributedProof(proof(e),pages,host,company):proof(e);
  const identity=proof(raw.identity),location=attributed(raw.location);if(!identity||domain(identity.url)!==host||!location||!config.markets.includes(raw.location?.market))return null;
  if(!clean(identity.quote).toLowerCase().includes(company.toLowerCase())&&!clean(identity.quote).toLowerCase().includes(host))return null;
  if(config.qualityVersion===QUALITY_VERSION){
   const text=clean(identity.quote).toLowerCase(),name=company.toLowerCase();let at=text.indexOf(name),named=false;
   while(at>=0){if(!/[\p{L}\p{N}]/u.test(text[at-1]||'')&&!/[\p{L}\p{N}]/u.test(text[at+name.length]||'')){named=true;break;}at=text.indexOf(name,at+1);}
   if(!named)return null;
  }
  if(!clean(raw.location?.label)||!clean(location.quote).toLowerCase().includes(clean(raw.location.label).toLowerCase()))return null;
  const matches=[];
  for(const s of config.signals){const m=(raw.matches||[]).find(x=>x.signalId===s.id),e=m&&attributed(m);if(!e)continue;
   let reference=null,referenceEvidence=null;if(s.id==='lookalike'){reference=config.references.find(r=>r.id===m.referenceId&&r.evidence.some(x=>contains(x.quote,m.referenceQuote)));if(!reference)continue;referenceEvidence=reference.evidence.find(x=>contains(x.quote,m.referenceQuote));}
   const date=Date.parse(e.date),age=(now-date)/86400000;if(s.id!=='lookalike'&&(!Number.isFinite(date)||age< -1||age>365||!String(pages.find(p=>p.url===e.url)?.text||'').includes(e.date)))continue;
   const strength=Math.max(1,Math.min(100,Number(m.strength)||0));
   const quality=domain(e.url)===host?1:.85,recency=s.id==='lookalike'?1:age<=90?1:age<=180?.9:.75;
   if(!clean(m.reason))continue;
   matches.push({signalId:s.id,name:s.name,...e,score:Math.round(Math.min(90,strength)*quality*recency),reason:clean(m.reason,500),...(reference?{referenceId:reference.id,referenceName:reference.name,referenceQuote:clean(m.referenceQuote,700),referenceUrl:referenceEvidence.url}:{})});
  }
  if(!matches.length||config.mode==='all'&&matches.length!==config.signals.length)return null;
  const denominator=config.signals.reduce((n,s)=>n+config.weights[s.id],0),score=Math.round(matches.reduce((n,m)=>n+m.score*config.weights[m.signalId],0)/denominator);
  const commercialProof=attributed(raw.commercialFit),commercialFit=raw.commercialFit?.status==='supported'&&commercialProof&&clean(raw.commercialFit.reason)?{...commercialProof,reason:clean(raw.commercialFit.reason,700),status:'supported',buyingIntent:'unconfirmed'}:null;
  return {company,website,domain:host,location:clean(raw.location.label,180)||raw.location.market,market:raw.location.market,score,matches,identity,locationEvidence:location,commercialFit,checkedAt:new Date(now).toISOString(),buyingIntent:'unconfirmed'};
 }
 // Owner ruling, 3 Dec 2026: employee counts and turnover are reference figures, never a rule.
 // A size word identifies neither the subject nor the scope of a gap. Accept only
 // a complete statement about known size fields. Extra or unclear text stays blocking.
 const SIZE_FIELDS=[
  ['employees',/^(?:head ?count|employee count|number of employees|employees|staff count|antal(?:let af)? (?:ansatte|medarbejdere)|ansatte|medarbejdere|medarbejderantal|antal anställda|anställda|medarbetare)$/u],
  ['revenue',/^(?:(?:annual )?(?:turnover|revenue)|(?:årlig )?(?:omsætning|omsättning)(?:en)?)$/u]
 ];
 const SIZE_REASONS=[
  ['unverified',/^(.+?)(?: |: ?)(?:(?:is|are) )?(?:unknown|unverified|unconfirmed|unpublished|missing|unavailable|not (?:published|disclosed|verified|confirmed|available|reported|provided|found|stated|documented)|could not be (?:verified|confirmed|found))(?: on (?:the )?(?:official |company )?website)?$/u],
  ['unverified',/^(.+?)(?: |: ?)(?:er )?(?:ukendte?|mangler|kendes ikke|ikke (?:oplyst|offentliggjort|bekræftet|verificeret|tilgængelig|angivet))(?: på (?:den officielle )?hjemmeside)?$/u],
  ['unverified',/^(.+?)(?: |: ?)(?:är )?(?:okän[dt]|saknas|inte (?:verifierad|angiven|bekräftad))$/u],
  ['unverified',/^(?:unknown|missing|unverified|no (?:published|verified|confirmed)|no data on|manglende oplysninger om|ukendt|manglende) (.+)$/u],
  ['unverified',/^no (.+?) (?:available|published|reported|disclosed|found)$/u],
  ['outside_preference',/^(.+?)(?: |: ?)(?:(?:is|are) )?(?:(?:outside|above|below) (?:the )?(?:(?:preferred|requested|target) )?(?:range|minimum|maximum|threshold)|out of range)$/u],
  ['outside_preference',/^(.+?)(?: |: ?)(?:er )?(?:uden for (?:det )?(?:(?:ønskede|foretrukne) )?interval|(?:over|under) (?:den )?(?:ønskede )?grænse)$/u]
 ];
 function sizeStatement(text){
  for(const [reason,pattern] of SIZE_REASONS){
   const match=pattern.exec(text);
   if(!match)continue;
   const fields=match[1].split(/ (?:and|og|och) | ?[&/] ?/u).map(name=>SIZE_FIELDS.find(([,field])=>field.test(name))?.[0]);
   if(fields.every(Boolean))return {fields,reason};
  }
  return null;
 }
 function sizeOnlyReasons(gap){
  // Never truncate before classification. A trailing clause can change the decision.
  if(typeof gap!=='string'||gap.length>300)return [null];
  const text=gap.trim().toLowerCase().replace(/\s+/gu,' ').replace(/\.$/u,'');
  const single=sizeStatement(text);
  if(single)return [single];
  return text.split(/ (?:and|og|och) |[,;] ?/u).map(sizeStatement);
 }
 function reviewResult(candidate,review,config,now=Date.now()){
  if(!candidate||review?.decision!=='pass'||!clean(review.reason))return null;
  if(['identityConfirmed','marketConfirmed','commercialFitConfirmed','exclusionsChecked'].some(k=>review[k]!==true))return null;
  const {gaps=[]}=review;
  if(!Array.isArray(gaps))return null;
  const sizeReasons=gaps.flatMap(sizeOnlyReasons);
  if(sizeReasons.some(reason=>!reason))return null;
  const result=config.qualityVersion===PROFILE_VERSION?reviewProfiles(candidate,review,config,now):reviewSignals(candidate,review,config,now);
  if(!result||!gaps.length)return result;
  return {...result,sizeReference:[...(result.sizeReference||[]),...gaps],quality:{...result.quality,sizeReasons}};
 }
 function reviewSignals(candidate,review,config,now){
  if(!candidate.commercialFit)return null;
  const ids=new Set(Array.isArray(review.supportedSignalIds)?review.supportedSignalIds:[]),matches=candidate.matches.filter(m=>ids.has(m.signalId));
  if(!matches.length||matches.length!==candidate.matches.length||config.mode==='all'&&matches.length!==config.signals.length)return null;
  return {...candidate,quality:{version:QUALITY_VERSION,status:'reviewed',reason:clean(review.reason,1000),checkedAt:new Date(now).toISOString(),checks:['identity','market','selected_signals','commercial_fit','exclusions'],sourceCount:new Set([candidate.identity.url,candidate.locationEvidence.url,candidate.commercialFit.url,...matches.map(m=>m.url)]).size}};
 }
 const PROFILE_TYPES=[['core','Core'],['lookalike','Lookalike'],['trigger-led','Trigger-led'],['opportunity-led','Opportunity-led']];
 function profileType(p){
  if(p.id==='icp-reference-lookalike'||['lookalike','lookalike-led'].includes(p.type)||p.id==='icp-lookalike')return 'lookalike';
  return PROFILE_TYPES.find(([type])=>p.type===type||p.id==='icp-'+type||p.id===type)?.[0]||'';
 }
 function profileOptions(main,available){
  const market=StrategyIntegrity.executionMarketForState(main),configured=Array.isArray(market.icps),saved=market.icps||[];
  const opportunities=(market.opportunities||[]).filter(o=>o.active!==false&&!o.profileOnly).map(o=>({
   id:clean(o.id,120),title:clean(o.title,300),hypothesis:clean(o.hypothesis,1000),market:clean(o.market,100),
   evidence:(o.evidence||[]).filter(e=>e.verification?.relevance!=='reject'&&!e.verification?.contradiction).map(e=>({url:url(e.url),quote:clean(e.text||e.quote||e.description,1800),date:clean(e.date,40)})).filter(e=>e.url&&e.quote.length>=12).slice(0,8)
  })).filter(o=>o.id&&o.evidence.length).slice(0,12);
  const profiles=PROFILE_TYPES.map(([type,label])=>{
   const source=type==='lookalike'?(saved.find(p=>p.id==='icp-reference-lookalike')||saved.find(p=>profileType(p)===type)):saved.find(p=>profileType(p)===type);
   // Only workspaces without profile configuration receive legacy defaults.
   // An explicit empty collection or Off card never becomes an active default.
   const legacy=!configured&&(type==='lookalike'?available.signals.some(isLookalike):type==='core'&&Boolean(available.profile.idealCustomer));
   const p=source||{},active=source?p.active!==false:legacy;
   let description=clean(p.description,1800)||(type==='core'?available.profile.idealCustomer:type==='lookalike'?'Companies sharing substantive business traits with selected references.':'');
   // The generated Trigger-led card refers to the baseline customer definition.
   // Resolve that reference from Profile without importing an inactive Strategy card.
   if(type==='trigger-led'&&/fit the core profile|atbilst pamata profil/i.test(description)&&available.profile.idealCustomer)description+=' Customer definition: '+available.profile.idealCustomer;
   const ready=type==='lookalike'?available.references.some(r=>r.ready):type==='opportunity-led'?opportunities.length>0:true;
   return {id:clean(p.id,120)||'icp-'+type,type,name:clean(p.name,180)||label,active,ready,
    description,buyerRoles:clean(p.buyerRoles,1000),value:clean(p.value,500),
    offers:clean(p.offers,1500)||available.profile.offers,exclusions:clean(p.exclusions,1500),rationale:clean(p.rationale,1000),
    status:!active?'Off in Strategy':!ready?(type==='lookalike'?'Analyze reference websites in Profile':'Complete current market research with public evidence'):'Active'};
  });
  return {profiles,profileConfigurationPresent:configured,buyingSignals:available.signals.filter(s=>!isLookalike(s)),opportunities};
 }
 function profileConfiguration(raw,available){
  const fail=m=>{throw Object.assign(Error(m),{status:400});};
  const ids=Array.isArray(raw.profileIds)?[...new Set(raw.profileIds)]:[];
  if(!ids.length||ids.length>4)fail('Select one or more active targeting profiles.');
  const profiles=ids.map(id=>available.profiles?.find(p=>p.id===id&&p.active&&p.ready));
  if(profiles.some(p=>!p))fail('A selected profile is off or missing required evidence. Review Strategy and reload the list criteria.');
  if(raw.profileMode!==undefined&&!['any','all'].includes(raw.profileMode)||raw.mode!==undefined&&!['any','all'].includes(raw.mode))fail('Choose any or all for profile and signal matching.');
  const requestedSignalMode=raw.signalMode||'off';if(!['off','boost','require'].includes(requestedSignalMode))fail('Choose profiles only, prioritize buying signals, or require buying signals.');
  if(requestedSignalMode!=='off'&&raw.signalIds!==undefined&&!Array.isArray(raw.signalIds))fail('Select buying signals using the active signal list.');
  const signalIds=requestedSignalMode==='off'?[]:Array.isArray(raw.signalIds)?[...new Set(raw.signalIds)]:[];
  if(signalIds.length>20||requestedSignalMode==='require'&&!signalIds.length)fail('Select 1–20 active buying signals, or choose Profiles only.');
  const signalMode=signalIds.length?requestedSignalMode:'off';
  const signals=signalIds.map(id=>available.buyingSignals?.find(s=>s.id===id));
  if(signals.some(s=>!s))fail('A selected buying signal is no longer active. Reload the list criteria from Strategy.');
  if(profiles.some(p=>p.type==='trigger-led')&&!signals.length)fail('Trigger-led needs selected buying signals. Choose Prioritize or Require buying signals, or deselect Trigger-led.');
  const count=Number(raw.count);if(!Number.isInteger(count)||count<1||count>200)fail('Choose between 1 and 200 companies.');
  const markets=[...new Set((Array.isArray(raw.markets)?raw.markets:[]).map(v=>clean(v,100)).filter(Boolean))];if(!markets.length||markets.length>10)fail('Choose 1–10 target countries or markets.');
  const budget=Number(raw.budget??recommendedBudget(count));if(!Number.isInteger(budget)||budget<10||budget>5000)fail('Choose a research allowance between 10 and 5,000 operations.');
  const referenceIds=profiles.some(p=>p.type==='lookalike')?[...new Set(Array.isArray(raw.referenceIds)?raw.referenceIds:[])]:[];
  const references=referenceIds.map(id=>available.references?.find(r=>r.id===id&&r.ready));
  if(profiles.some(p=>p.type==='lookalike')&&(!references.length||references.length>15||references.some(r=>!r)))fail('Select 1–15 analyzed references for Lookalike.');
  const weights=importance(raw,signals);if(!weights)fail('Signal strength must be between 1 and 10.');
  const base=available.profile||{},join=values=>[...new Set(values.filter(Boolean))].join('; ');
  // Optional structured size and industry rules, checked against the business register.
  if(raw.target&&!TargetCriteria)fail('Target criteria could not be loaded. Reload the page and try again.');
  const target=raw.target?TargetCriteria.normalize(raw.target):null;
  return {version:3,qualityVersion:PROFILE_VERSION,name:clean(raw.name,120)||'Company list',count,...US?.scope(markets,available.usStates),profiles,
   profileMode:raw.profileMode==='all'?'all':'any',signalMode,signals:withoutStrength(signals),mode:raw.mode==='all'?'all':'any',weights,
   referenceIds,references,opportunities:profiles.some(p=>p.type==='opportunity-led')?(available.opportunities||[]):[],markets,budget,
   profile:{...(base.campaignRequirements?{campaignRequirements:base.campaignRequirements}:{}),...(base.projectFactRules?.length?{projectFactRules:base.projectFactRules}:{}),website:base.website||'',offers:join(profiles.map(p=>p.offers))||base.offers||'',idealCustomer:join(profiles.map(p=>p.description)),exclusions:join([base.exclusions,...profiles.map(p=>p.exclusions)])},...(target?{target}:{})};
 }
 // A proof is a quote found word for word on a page that was read. Graders often attach a true quote to the wrong
 // page of the same site (Denmark trials 2 and 3, 22-23 Dec 2026: identity/location "page not read" and "quote not on
 // page" refused 8 and more answers, JKL Stålteknik among them). When the named page was not read or does not hold the
 // quote, the proof moves to the read page of that same site that does hold it; the quote itself is never changed,
 // and a quote found on no read page of the site is still no proof.
 function sourceProof(pages,e){
  const cited=url(e?.url);let page=pages.find(p=>p.url===cited),moved=false;
  if(!(page&&contains(page.text,e.quote))){
   const site=domain(cited);
   page=site?pages.find(p=>p.url!==cited&&domain(p.url)===site&&contains(p.text,e?.quote)):null;moved=Boolean(page);
  }
  return page?{url:page.url,quote:clean(e.quote,1000),readAt:page.readAt,date:clean(e.date,40),...(moved?{citedUrl:cited}:{})}:null;
 }
 function datedProof(pages,e,now){
  const proof=sourceProof(pages,e);
  if(!proof||!proof.date)return null;
  // Date.parse supplies a missing day or month. Only count a date at day precision.
  const calendar=proof.date.split(/(?:T|\s)(?=\d{1,2}:\d{2})/i)[0];
  const numbers=calendar.match(/\d+/g)||[];
  const namedMonth=/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(calendar);
  if(numbers.length!==(namedMonth?2:3))return null;
  const age=(now-Date.parse(proof.date))/86400000;
  return Number.isFinite(age)&&age>=-1&&age<=365&&pages.find(p=>p.url===proof.url).text.includes(proof.date)?{...proof,age}:null;
 }
 function namedIdentity(quote,name){
  const text=quote.toLowerCase();name=name.toLowerCase();let at=text.indexOf(name);
  while(at>=0){if(!/[\p{L}\p{N}]/u.test(text[at-1]||'')&&!/[\p{L}\p{N}]/u.test(text[at+name.length]||''))return true;at=text.indexOf(name,at+1);}return false;
 }
 // On the company's own domain a line that names the company without its legal form identifies it: a page says
 // "Name A/S" in its title and "Name is a steel manufacturing company based in …" in its text (read on 1 Dec 2026: an
 // answer that took the name from the one and the quote from the other was refused; one company 23 times in 19 lists).
 // Only a legal form at the end of the name may be missing, and what is left is a name of at least three characters.
 // Figures of a legal entity (revenue, headcount) and quotes on other sites keep the full name.
 // German firms often carry two forms ("Muster GmbH & Co. KG"): both are the legal form, or "Muster GmbH & Co." stays
 // behind and a page that says "Muster" names nobody (9 of 36 fresh German contractors, read 24 Dec 2026). "& Co." without
 // a form before it belongs to the name: "Muster & Co. KG" is not "Muster".
 const LEGAL_FORM=/[\s,]+(?:(?:gmbh|ug(?: \(haftungsbeschränkt\))?|ag|se|b\.?v\.?|aps|a\/s) ?(?:&|\+|u\.|und) ?co\.?(?: ?(?:kgaa|kg|ohg|k\/s))?|kgaa|ohg|gbr|mbh|e\. ?k\.|ug \(haftungsbeschränkt\)|a\/s|aps|as|asa|ab|oy|oyj|gmbh|ag|kg|se|plc|ltd\.?|limited|llc|inc\.?|b\.?v\.?|n\.?v\.?|s\.?a\.?|s\.?r\.?l\.?|sia|uab|oü|i\/s|k\/s|p\/s|ivs)$/i;
 // The website's own name is the company's name: nordstern.dk for "Nordstern", hph-totalbyg.dk for "HPH Totalbyg A/S",
 // roesgaardbyg.dk for "Roesgaard Byg / Rønn Entreprenør". Denmark runs 3 to 5 (23 Dec 2026): 23 of 71 refusals were
 // identity_not_named, each with a real quote on the company's own site that did not repeat the name. The quote must
 // still be on a read page of that site; this only settles whose site it is. The site's name has to equal the first
 // words of the company's name written together, or its short form in brackets, so a sister firm on a parent's site,
 // a directory, or another company with a similar name stays refused.
 function ownDomainName(host,name){
  const label=String(host||'').split('.')[0].replace(/[^a-z0-9]/g,'');
  if(label.length<3)return false;
  const fold=(text,long)=>text.toLowerCase().replace(/æ/g,'ae').replace(/[øö]/g,long?'oe':'o').replace(/å/g,long?'aa':'a').replace(/ä/g,long?'ae':'a').replace(/ü/g,long?'ue':'u').replace(/ß/g,'ss').normalize('NFKD').replace(/\p{M}/gu,'');
  const full=clean(name,180);
  for(const long of [true,false]){
   // The address can print the legal form too: gieseke-gmbh.de for "Gieseke GmbH".
   if(LEGAL_FORM.test(full)&&fold(full,long).replace(/[^a-z0-9]/g,'')===label)return 'whole';
   for(const short of full.matchAll(/\(([^)]{3,20})\)/g))if(fold(short[1],long).replace(/[^a-z0-9]/g,'')===label)return 'part';
   const words=fold(full.replace(/\(.*?\)/g,' ').replace(LEGAL_FORM,''),long).split(/[^a-z0-9]+/).filter(Boolean);
   // The site's name may be only the first part of the company's name (danpro for "Danpro Steel Construction A/S"):
   // then a read page of the site has to print the company's name too, and a single first word must be at least six
   // characters ("byg" is nobody's name). A holding or sister firm the site never names stays refused.
   let joined='',used=0;
   for(const word of words){joined+=word;used++;if(joined===label)return used===words.length?'whole':used>1||label.length>=6?'part':false;if(joined.length>label.length)break;}
  }
  return false;
 }
 function namedOnOwnPage(quote,name){
  if(namedIdentity(quote,name))return true;
  const full=clean(name,180),bare=full.replace(LEGAL_FORM,'').trim();
  return bare.length>=3&&bare.length<full.length&&namedIdentity(quote,bare);
 }
 // External pages can cover multiple companies. Keep a quote only when it
 // identifies the target, or sits directly under a heading naming the target.
 function attributedProof(proof,pages,host,company){
  if(!proof||domain(proof.url)===host)return proof;
  if(namedIdentity(proof.quote,company))return proof;
  const page=pages.find(p=>p.url===proof.url);
  const sections=String(page?.text||'').split(/(?=^#{1,6}\s+)/m);
  return sections.some(section=>{
   const heading=section.match(/^#{1,6}\s+([^\n]+)\n/);
   return heading&&clean(heading[1]).toLowerCase()===company.toLowerCase()&&contains(section.slice(heading[0].length),proof.quote);
  })?proof:null;
 }
 function signalRule(matches,c){return matches.length>0&&(c.mode!=='all'||matches.length===c.signals.length);}
 function matchStrength(value){
  const score=typeof value==='string'?Number(value):value;
  return Number.isFinite(score)&&score>=1&&score<=100?score:0;
 }
 function profileScores(candidate,config){
  const profileMatches=candidate.profileMatches,signalMatches=candidate.signalMatches;
  const fitScore=(config.profileMode==='all'?Math.min:Math.max)(...profileMatches.map(m=>m.score));
  const denominator=config.signals.reduce((n,s)=>n+config.weights[s.id],0);
  const signalScore=denominator?Math.round(signalMatches.reduce((n,m)=>n+m.score*config.weights[m.signalId],0)/denominator):0;
  const signalBonus=config.signalMode==='off'?0:Math.min(10,Math.round(signalScore/10));
  // A company kept by the group rule keeps its place in the list, and the list shows the reviewer's own grade for it
  // (Edgars' option of 26 Dec 2026, "Keep them, show the true grade"): on the paid Danish list of that day 11 of 38
  // kept companies showed 80 although the reviewer had said 72 to 78. `score` stays the number that decides.
  const pick=config.profileMode==='all'?Math.min:Math.max,reviewedFit=pick(...profileMatches.map(ownGrade));
  const {reviewedScore:_was,segmentRule:_rule,...rest}=candidate;
  return {...rest,fitScore,signalScore,signalBonus,score:Math.min(100,fitScore+signalBonus),...(reviewedFit<fitScore?{reviewedScore:Math.min(100,reviewedFit+signalBonus),segmentRule:true}:{}),matches:[...profileMatches,...signalMatches]};
 }
 const ownGrade=m=>m?.segmentRule===true&&Number.isFinite(m.reviewedScore)?m.reviewedScore:m?.score;
 // The number a list shows for a company: the reviewer's own grade when only the group rule made it 80. A list saved
 // before the company carried that number is read from its profile matches.
 function shownScore(r){
  if(!r||!Number.isFinite(r.score))return r?.score;
  if(r.segmentRule===true&&Number.isFinite(r.reviewedScore))return Math.min(r.score,r.reviewedScore);
  const own=(Array.isArray(r.profileMatches)?r.profileMatches:[]).filter(m=>Number.isFinite(m?.score));
  if(!own.some(m=>m.segmentRule===true)||!Number.isFinite(r.fitScore))return r.score;
  // A list that asks for every profile took the lowest profile grade as the fit; the saved fit says which it was.
  const scores=own.map(m=>m.score),pick=r.fitScore!==Math.max(...scores)&&r.fitScore===Math.min(...scores)?Math.min:Math.max;
  const fit=pick(...own.map(ownGrade));
  return fit<r.fitScore?Math.max(0,r.score-r.fitScore+fit):r.score;
 }
 const groupGraded=r=>Number.isFinite(r?.score)&&shownScore(r)<r.score;
 // Keep the literal amount and currency together. Ambiguous separators, multiple
 // amounts, stale periods and projections require a better source.
 function annualRevenue(pages,raw,host,company,now){
  const proof=sourceProof(pages,raw);
  if(!proof||domain(proof.url)!==host||!namedIdentity(proof.quote,company))return null;
  const text=proof.quote,years=[...new Set(text.match(/\b20\d{2}\b/g)||[])],current=new Date(now).getUTCFullYear();
  if(years.length!==1||+years[0]<current-2||+years[0]>current)return null;
  if(!/\b(?:net revenue|annual revenue|annual turnover|nettoomsætning|årsomsætning)\b/i.test(text)||/forecast|projected|expected|estimated|budget|forvent|prognos|gross profit|bruttofortjeneste/i.test(text))return null;
  const unit='(?:EUR|DKK|SEK|GBP|NOK|USD)';
  // Million statements may use a decimal comma. Plain amounts may use a
  // consistent thousands separator. A mixed or broken grouping is ambiguous.
  const value='(?:\\d+(?:[.,]\\d{1,2})?\\s+(?:million(?:er)?|mio)\\.?|\\d{1,3}(?:,\\d{3})+|\\d{1,3}(?:\\.\\d{3})+|\\d+)';
  const amounts=[...text.matchAll(new RegExp('(?<![\\d.,−–(\\-])\\b('+unit+')\\s+('+value+')(?![\\d.,]\\d)|(?<![\\d.,−–(\\-])\\b('+value+')\\s+('+unit+')\\b','gi'))];
  if(amounts.length!==1)return null;
  const m=amounts[0],original=(m[1]||m[4]).toUpperCase(),literal=m[2]||m[3];
  if(/(?:thousand|billion|milliard|tusind|mia\b|mio\b|million|[kmb]\b)/i.test(text.slice(m.index+m[0].length).trimStart().split(/\s/)[0]))return null;
  const scaled=literal.match(/^(\d+(?:[.,]\d{1,2})?)\s+(?:million(?:er)?|mio)\.?$/i);
  const amount=scaled?Math.round(Number(scaled[1].replace(',','.'))*1e6):Number(literal.replace(/[.,]/g,''));
  if(!Number.isSafeInteger(amount))return null;
  return {...proof,amount,currency:original,year:+years[0]};
 }
 function publishedHeadcount(pages,raw,host,company){
  const proof=sourceProof(pages,raw);
  if(!proof||domain(proof.url)!==host||!namedIdentity(proof.quote,company))return null;
  const counts=[...proof.quote.matchAll(/(?<![\d.,–-])\b(\d{1,3}(?:,\d{3})+|\d+)\s+(?:employees|medarbejdere|ansatte)\b/gi)];
  if(counts.length!==1||/group|koncern|target|forecast|expected|more than|over |approximately|cirka|at least|fewer than|less than|up to/i.test(proof.quote))return null;
  return {...proof,count:Number(counts[0][1].replace(/,/g,''))};
 }
 // Why a quoted proof does not count: its page was not read, the quote is too short to be one, the page does not hold
 // it, or another site's page does not tie it to this company.
 function proofGap(pages,e){
  const page=pages.find(p=>p.url===url(e?.url));
  return !page?'page_not_read':clean(e.quote,3000).length<12?'quote_too_short':!contains(page.text,e.quote)?'quote_not_on_page':'not_attributed';
 }
 // A quote that holds nothing but the company's name and its contact details says who and where, not what it does.
 // Denmark test 8 (24 Dec 2026) kept a company on "<its name> A/S ⋅ Tolderlundsvej 106 ⋅ 5000 Odense C".
 // Every part must be a contact detail, and a street and a postal town, or a labelled number or address, must be
 // among them; one part that is anything else ("Hovedentreprenør", "Stålkonstruktioner") leaves the quote as it is.
 const CONTACT_LABEL=/^(?:telefon|telephone|tel|tlf|phone|mobiltelefon|mobile|mobil|e-?mail|mail|fax|web|cvr(?:[-. ]*(?:nummer|number|nr|no))?|org(?:anisation)?[-. ]*(?:nummer|nr|no)|vat(?:[-. ]*(?:id|no|nr))?|ust-?id(?:nr)?|reg(?:istration)?[-. ]*(?:number|nr|no)|adresse|address|adress|anschrift)(?!\p{L})\s*[:.]*\s*/iu;
 const STREET=/^(?:\p{L}[\p{L}.'’\- ]{2,40}\s\d{1,3}\s?[a-z]?|\d{1,3}\s?[a-z]?\s\p{L}[\p{L}.'’\- ]{2,40})$/iu;
 const POSTAL=/^(?:[a-z]{1,2}-)?(?:\d{4,5}|\d{3}\s\d{2}|\d{2}-\d{3})\s\p{L}[\p{L}.'’\- ]{1,30}$/iu;
 function contactOnly(quote,company,places=[]){
  const fold=v=>clean(v,3000).toLowerCase(),names=[...new Set([fold(company),fold(clean(company,180).replace(LEGAL_FORM,''))])].filter(n=>n.length>=3);
  const known=new Set(places.map(fold).filter(Boolean)),found=new Set();
  let text=fold(quote).replace(/\S+@\S+\.\w+|(?:https?:\/\/|www\.)\S+/g,()=>{found.add('label');return ' | ';});
  for(const name of names)text=text.split(name).join(' | ');
  // "Tolderlundsvej 106 5000 Odense C" prints street and town without a mark between them.
  text=text.replace(/(\s\d{1,3}\s?[a-z]?)\s+((?:[a-z]{1,2}-)?\d{4,5}\s\p{L})/giu,'$1 | $2');
  for(let part of text.split(/[|⋅·•,;\n]+|\s[–—-]\s/)){
   part=part.replace(/^[\s.:()–—-]+|[\s.:()–—-]+$/g,'');
   if(!part||known.has(part)||LEGAL_FORM.test(' '+part)&&part.length<=7)continue;
   const bare=part.replace(CONTACT_LABEL,''),digits=bare.replace(/\D/g,'').length;
   if(!bare||/^\+?[a-z]{0,2}[\d\s().\/-]+$/i.test(bare)&&(bare!==part||digits>=7)){found.add('label');continue;}
   if(POSTAL.test(bare)){found.add('town');continue;}
   if(STREET.test(bare)){found.add('street');continue;}
   return false;
  }
  return found.has('label')||found.has('town')&&found.has('street');
 }
 function assessProfiles(raw,c,pages,now,trace){
  const refuse=check=>{if(trace)trace.check=check;return null;};
  const website=url(raw.website),host=domain(website),company=clean(raw.company,180);
  if(!host||!company)return refuse('company_or_website_missing');
  if(host===domain(c.profile.website)||c.references.some(r=>domain(r.website)===host))return refuse('own_or_reference_site');
  if(raw.excluded===true)return refuse('excluded');
  const attributed=e=>attributedProof(sourceProof(pages,e),pages,host,company);
  const identity=sourceProof(pages,raw.identity),location=attributed(raw.location);
  let commercial=attributed(raw.commercialFit);
  const contact=e=>contactOnly(e.quote,company,[raw.location?.label,raw.location?.market]);
  if(!identity)return refuse('identity_'+proofGap(pages,raw.identity));
  if(domain(identity.url)!==host)return refuse('identity_other_domain');
  if(!namedOnOwnPage(identity.quote,company)){
   const tie=ownDomainName(host,company);
   if(!tie||tie==='part'&&!pages.some(p=>domain(p.url)===host&&namedOnOwnPage(String(p.text||''),company)))return refuse('identity_not_named');
  }
  if(!location)return refuse('location_'+proofGap(pages,raw.location));
  if(!c.markets.includes(raw.location?.market))return refuse('market_not_selected');
  if(!clean(raw.location?.label))return refuse('location_label_missing');
  if(!location.quote.toLowerCase().includes(clean(raw.location.label).toLowerCase()))return refuse('location_label_not_in_quote');
  if(!commercial)return refuse('commercial_'+proofGap(pages,raw.commercialFit));
  if(raw.commercialFit?.status!=='supported')return refuse('commercial_not_supported');
  if(!clean(raw.commercialFit.reason))return refuse('commercial_reason_missing');
  // The same answer often quotes the activity elsewhere, for a profile or for the industry. That quote was checked
  // against the read page like any other and is the proof then; without one the page has to be read again.
  if(contact(commercial)){
   commercial=[...(raw.profileMatches||[]),raw.industry].map(e=>e&&attributed(e)).find(e=>e&&!contact(e));
   if(!commercial)return refuse('commercial_contact_only');
  }
  const signalMatches=[];
  if(c.signalMode!=='off')for(const s of c.signals){
   const m=(raw.signalMatches||[]).find(m=>m?.signalId===s.id);
   const e=m&&attributedProof(datedProof(pages,m,now),pages,host,company),strength=matchStrength(m?.strength);
   if(!e||!clean(m.reason)||!strength)continue;
   const recency=e.age<=90?1:e.age<=180?.9:.75,source=domain(e.url)===host?1:.85;
   signalMatches.push({kind:'signal',signalId:s.id,name:s.name,...e,strength,score:Math.round(strength*recency*source),reason:clean(m.reason,700)});
  }
  if(c.signalMode==='require'&&!signalRule(signalMatches,c))return refuse('required_signal_missing');
  const profileMatches=[];let profileGap='';
  const miss=check=>{profileGap||=check;};
  for(const p of c.profiles){
   const m=(raw.profileMatches||[]).find(m=>m?.profileId===p.id);
   const e=m&&attributed(m),strength=matchStrength(m?.strength);
   if(!e||!clean(m.reason)||!strength){miss(!m?'profile_no_answer':!e?'profile_'+proofGap(pages,m):!clean(m.reason)?'profile_reason_missing':'profile_strength_invalid');continue;}
   if(contact(e)){miss('profile_contact_only');continue;}
   const extra={};
   if(p.type==='lookalike'){
    const ref=c.references.find(r=>r.id===m.referenceId),evidence=ref?.evidence.find(e=>contains(e.quote,m.referenceQuote));if(!evidence){miss('profile_reference_quote');continue;}
    Object.assign(extra,{referenceId:ref.id,referenceName:ref.name,referenceQuote:clean(m.referenceQuote,700),referenceUrl:evidence.url});
   }
   if(p.type==='trigger-led'&&!signalRule(signalMatches,c)){miss('profile_signal_missing');continue;}
   if(p.type==='opportunity-led'){
    const opportunity=c.opportunities.find(o=>o.id===m.opportunityId),proof=opportunity?.evidence.find(e=>contains(e.quote,m.opportunityQuote));
    if(!proof||!datedProof(pages,m,now)){miss('profile_opportunity_proof');continue;}
    Object.assign(extra,{opportunityId:opportunity.id,opportunityTitle:opportunity.title,opportunityQuote:clean(m.opportunityQuote,1000),opportunityUrl:proof.url});
   }
   profileMatches.push({kind:'profile',profileId:p.id,type:p.type,name:p.name,...e,...extra,strength,score:Math.min(90,strength),reason:clean(m.reason,700)});
  }
  if(!profileMatches.length)return refuse(profileGap||'profile_no_answer');
  if(c.profileMode==='all'&&profileMatches.length!==c.profiles.length)return refuse(profileGap||'profile_all_required');
  // A quoted statement of the company's activity on its own read page can later
  // confirm the industry when the register code says otherwise.
  const industryEvidence=c.target?.industries?.length?statedIndustry(pages,raw.industry,host):null;
  const revenueEvidence=c.target&&annualRevenue(pages,raw.annualRevenue,host,company,now);
  const headcountEvidence=c.target&&publishedHeadcount(pages,raw.headcount,host,company);
  return profileScores({...(headcountEvidence?{headcountEvidence}:{}),...(revenueEvidence?{revenueEvidence}:{}),...(industryEvidence?{industryEvidence}:{}),company,website,domain:host,location:clean(raw.location.label,180),market:raw.location.market,identity,locationEvidence:location,
   commercialFit:{...commercial,status:'supported',reason:clean(raw.commercialFit.reason,700),buyingIntent:'unconfirmed'},profileMatches,signalMatches,checkedAt:new Date(now).toISOString(),buyingIntent:'unconfirmed'},c);
 }
 // The strength scale gives a company in a group the profile names, doing that group's work, at least 80. On 24 Dec
 // 2026 the reviewer wrote for 8 of the 20 Danish companies it held under 80 that they ARE in a named group, and still
 // gave 72 to 78 because the pages did not show something the definition asks of another group. The scale stood in the
 // instructions word for word, so the application now applies it: the reviewer names the group in the definition's own
 // words and says whether the pages show its work, and a grade in the "unclear" band (70 to 79) becomes 80. A grade
 // under 70 means mainly other work and stays. A lookalike profile compares companies and names no group.
 const ANY_COMPANY=/^(?:the |all |any )?(?:companies|company|businesses|firms|customers?|organi[sz]ations?|buyers|enterprises)$/i;
 function namedSegment(profile,grade){
  const said=clean(grade?.segment,300),segment=foldEvidence(said);
  return ['core','trigger-led'].includes(profile?.type)&&grade?.doesSegmentWork===true&&segment.length>=5&&!ANY_COMPANY.test(said)&&foldEvidence(clean(profile.description,6000)).includes(segment);
 }
 function reviewProfiles(candidate,review,c,now){
  if(candidate.headcountEvidence&&review.headcountConfirmed!==true){
   const {headcountEvidence,...rest}=candidate;
   candidate={...rest,target:{...rest.target,checks:(rest.target?.checks||[]).map(check=>check.key==='employees'&&check.evidence?{key:'employees',status:'unknown',detail:'Headcount unconfirmed'}:check)}};
  }
  if(candidate.revenueEvidence&&review.annualRevenueConfirmed!==true){
   const {revenueEvidence,...rest}=candidate;
   candidate={...rest,target:{...rest.target,checks:(rest.target?.checks||[]).map(check=>check.key==='revenue'&&check.evidence?{key:'revenue',status:'unknown',detail:'Annual turnover unconfirmed'}:check)}};
  }
  const profiles=new Set(Array.isArray(review.supportedProfileIds)?review.supportedProfileIds:[]),signals=new Set(Array.isArray(review.supportedSignalIds)?review.supportedSignalIds:[]);
  const signalMatches=candidate.signalMatches.filter(m=>signals.has(m.signalId)&&matchStrength(m.score));
  const eventsSupported=signalRule(signalMatches,c);
  if(c.signalMode==='require'&&!eventsSupported)return null;
  // The selected model's independent grade decides the fit score when it gives one. Since the 4 Dec cost routing the
  // assessment (and its strength) comes from the bulk tier; live Ercon Denmark run, 11 Dec 2026: Sonnet passed 12
  // Danish metalworking companies and every one was then dropped on Haiku's strength (55–78) against the 80 minimum.
  const graded=new Map((Array.isArray(review.profileStrengths)?review.profileStrengths:[]).map(g=>{const v=matchStrength(g?.strength);const rule=v>=70&&v<80&&namedSegment(c.profiles.find(p=>p.id===g?.profileId),g);return [g?.profileId,{grade:rule?80:v,reviewed:v,rule}];}).filter(([id,g])=>profiles.has(id)&&g.grade));
  const profileMatches=candidate.profileMatches.filter(m=>profiles.has(m.profileId)&&matchStrength(m.score)&&(m.type!=='trigger-led'||eventsSupported))
   // The reviewer's own number and whether the group rule made it 80 stay with the company. On 26 Dec 2026 a paid list
   // kept 20 of 30 companies whose first assessment was under 80, and the saved result could not say for which of them
   // the reviewer had itself said 80 and for which the rule had.
   .map(m=>{const g=graded.get(m.profileId);return g?{...m,assessedScore:m.score,score:Math.min(90,g.grade),reviewedScore:g.reviewed,...(g.rule?{segmentRule:true}:{})}:m;});
  if(!profileMatches.length||c.profileMode==='all'&&profileMatches.length!==c.profiles.length)return null;
  const result=profileScores({...candidate,profileMatches,signalMatches},c);
  return {...result,quality:{version:PROFILE_VERSION,status:'reviewed',reason:clean(review.reason,1000),checkedAt:new Date(now).toISOString(),checks:['identity','market','selected_profiles','commercial_fit','exclusions',...(c.signalMode==='off'?[]:['selected_buying_signals'])],sourceCount:new Set([result.identity.url,result.locationEvidence.url,result.commercialFit.url,...result.matches.map(m=>m.url)]).size}};
 }
 function statedIndustry(pages,value,host){
  if(!/^\d{2}$/.test(clean(value?.division,4)))return null;
  const proof=sourceProof(pages,value);
  return proof&&domain(proof.url)===host?{division:clean(value.division,4),url:proof.url,quote:proof.quote}:null;
 }
 // Where the application reads no business register, only the company's own words can confirm the industry. The
 // assessment gives such a quote as an extra: 63 of 164 kept Danish companies had one (seven lists, 13 to 24 Dec 2026),
 // the register confirmed the others. In Germany the others would all be refused, so targetOutcome leaves the industry
 // open there and the evidence review, which every candidate gets, has to supply the quote. The proof is the same: word
 // for word on a read page of the company's own site, in a selected division. Without it the company is refused.
 function settleIndustry(candidate,review,c,pages){
  if(!candidate?.industryOpen)return {candidate};
  const {industryOpen,...rest}=candidate,industryEvidence=statedIndustry(pages||[],review?.industry,candidate.domain);
  if(industryEvidence){
   const outcome=targetOutcome({...rest,industryEvidence},{status:'unsupported'},c);
   if(!outcome.excluded&&!outcome.candidate?.industryOpen&&outcome.candidate)return {candidate:outcome.candidate};
   return {candidate:rest,gap:{check:'industry_outside_selection',reason:'The company website states an activity outside the selected industries (division '+industryEvidence.division+').'}};
  }
  return review?.industry?{candidate:rest,gap:{check:'industry_quote_not_on_page',reason:'Required evidence missing: the quoted activity is not on a read page of the company website.'}}:
   {candidate:rest,gap:{check:'industry_not_stated',reason:'Required evidence missing: no read page of the company website states its activity.'}};
 }
 // Register facts decide the structured rules. A known mismatch removes the
 // company; missing or unavailable facts keep it with every check marked unknown.
 function targetOutcome(candidate,facts,c){
  if(!c?.target||!candidate)return {excluded:false,candidate};
  const disclosure=!facts?.group&&!facts?.revenue&&candidate.revenueEvidence;
  const result=TargetCriteria.evaluate(c.target,facts,{disclosure,industryEvidence:candidate.industryEvidence});
  const headcount=result.checks.find(check=>check.key==='employees');
  if(headcount.status==='unknown'&&!facts?.group&&candidate.headcountEvidence){
   const {count,url,quote}=candidate.headcountEvidence;
   Object.assign(headcount,{status:'reported',detail:count.toLocaleString('en-US')+' employees',evidence:{url,quote}});
  }
  if(disclosure)result.checks.find(check=>check.key==='revenue').evidence={url:disclosure.url,quote:disclosure.quote};
  const checks=result.checks.map(check=>({...check,detail:clean(check.detail,500)}));
  if(result.decision==='exclude')return {excluded:true,reason:'Outside the target criteria: '+checks.filter(check=>check.status==='mismatch').map(check=>check.detail).join(' · ')};
  if(c.minimumScore){
   const missing=checks.filter(check=>check.status==='unknown'&&(check.key==='industry'||check.key==='registry'&&c.target.registryOnly));
   if(missing.length&&facts?.status==='unsupported'&&missing.every(check=>check.key==='industry'))return {excluded:false,candidate:{...candidate,industryOpen:true,target:{checks,register:null}}};
   if(missing.length)return {pending:true,reason:'Required evidence missing: '+missing.map(check=>check.detail).join(' · ')};
  }
  const register=facts?.status==='found'?{registry:clean(facts.registry,40),id:clean(facts.id,40),name:clean(facts.name,180),city:clean(facts.city,120),marketingProtected:facts.marketingProtected??null,source:facts.source||null,...(facts.group?{group:facts.group}:{})}:null;
  return {excluded:false,candidate:{...candidate,target:{checks,register}}};
 }
 function criteriaSummary(c){return (c.usStates?.length?US.summary(c.usStates)+" · ":"")+(c.target?TargetCriteria.describe(c.target)+' · ':'')+criteriaText(c);}
 function criteriaText(c){return c.qualityVersion===PROFILE_VERSION?'Profiles ('+c.profileMode+'): '+c.profiles.map(p=>p.name).join(', ')+' · Buying signals: '+({off:'Profiles only',boost:'Prioritize',require:'Require'})[c.signalMode]+(c.signals.length?' ('+c.mode+'): '+c.signals.map(s=>s.name).join(', '):''):c.signals.map(s=>s.name).join(', ')+' · Match '+c.mode;}
 // 5 Dec 2026, the owner. The engine reads hard rules out of the project brief and questionnaire text (a size
 // limit, a turnover requirement, an ownership preference) and judges every company against them — but never showed
 // which rules it had read. A good company set aside by a size limit read from the brief looked like a bug
 // (3 Dec: the "too large" parking). Every list now echoes the rules it understood, in plain words, or says
 // plainly that it read none — so a misread rule is caught at the preview, not after a run.
 function understoodCriteria(c){
  const profile=c?.profile;
  if(!profile||!Object.hasOwn(profile,'idealCustomer')&&!profile.projectFactRules?.length)return [];
  const amount=(v,currency)=>{
   const [n,suffix]=v>=1e9?[v/1e9,'B']:v>=1e6?[v/1e6,'M']:v>=1e4?[v/1e3,'k']:[v,''];
   return (currency?currency+' ':'')+(Math.round(n*10)/10).toLocaleString('en-US')+suffix;
  };
  const range=(r,unit)=>{
   const currency=r.field==='turnover'?r.currency:'';
   const lo=r.min==null?null:amount(r.min,currency),hi=r.max==null?null:amount(r.max,currency);
   if(lo!=null&&hi!=null&&(r.openMin||r.openMax))return (r.openMin?'more than ':'at least ')+lo+(r.openMax?' and under ':' and up to ')+hi+' '+unit;
   const span=lo!=null&&hi!=null?(lo===hi?lo:lo+'–'+hi):lo!=null?(r.openMin?'more than ':'at least ')+lo:(r.openMax?'under ':'up to ')+hi;
   return span+(unit?' '+unit:'');
  };
  const effect=r=>{
   const scope=r.scoped?' · '+r.scoped.replace(/^for (?:these |those |such )?/i,'for '):'';
   const currency=r.field==='turnover'&&!r.currency?' · currency unspecified, comparison unavailable':'';
   return (r.excluded?'outside preference · ':'')+'reference only'+scope+currency;
  };
  const labels={employees:'Company size',turnover:'Turnover',ownership:'Ownership'};
  const lines=[];
  for(const r of profile.projectFactRules||[]){
   if(r.reportOnly)lines.push(labels[r.field]+': looked up and shown for each company — no limit applied');
   else if(r.field==='ownership')lines.push('Ownership: '+r.value+' ('+(r.excluded?'excluded — such companies are set aside':r.mandatory?'required':'preferred — counts toward fit, never excludes a company')+')');
   else lines.push(labels[r.field]+': '+range(r,r.field==='employees'?'employees':'annual turnover')+' ('+effect(r)+')');
  }
  if(!lines.length)lines.push('No size, turnover or ownership limits were read from your criteria — companies are judged on commercial fit and evidence only');
  return lines;
 }
 // 5 Dec 2026, the owner (Layer-2 process rule). The run preflight's words, kept pure so the warning is testable:
 // advisory, never blocking — only the next real call can prove whether credits were added since the last failure.
 const ENGINE_NAMES={openai:'OpenAI',anthropic:'Anthropic',gemini:'Google Gemini',perplexity:'Perplexity'};
 function enginePreflightNotice(preflight){
  if(!preflight)return '';
  const parts=[];
  if(preflight.status==='missing')parts.push('No main AI engine is connected. Connect one in AI settings before starting research.');
  else if(preflight.status==='credits'){
   const name=ENGINE_NAMES[preflight.provider]||preflight.provider;
   const alternatives=(preflight.alternatives||[]).map(p=>ENGINE_NAMES[p]||p);
   parts.push('Your main AI engine ('+name+') last reported it was out of credits. Research started now will pause immediately unless credits were added since.'+(alternatives.length?' '+alternatives.join(' and ')+(alternatives.length===1?' is':' are')+' already connected — you can switch the main engine in AI settings.':' Add credits, or connect another engine in AI settings.'));
  }
  if(preflight.web?.status==='credits')parts.push('Your web research provider (Firecrawl) last reported it was out of credits. Company pages cannot be read until credits are added in the Firecrawl dashboard.');
  return parts.join(' ');
 }
 // 6 Dec 2026, the owner (Layer-3 quality gate, built as code). Before a Companies row is handed to Buyers, check it
 // against what a complete company brief contains. Advisory, never blocking: it names what is thin so Buyers research
 // and the user see the gap instead of discovering it later. Deterministic, so it costs nothing and cannot drift.
 const HANDOFF_VERSION='company-handoff-20261206-v1';
 const TARGET_LABELS={registry:'Business register',industry:'Industry',employees:'Employees',revenue:'Revenue'};
 const HANDOFF_SHORT={website:'official website',evidence:'quoted fit evidence',review:'evidence review',score:'strong fit',commercial:'commercial reason',criteria:'criteria confirmation',register:'register identity'};
 function companyHandoff(row={}){
  const items=[],add=(key,label,status,detail)=>items.push({key,label,status,detail:clean(detail,300)});
  const website=url(row.website),host=domain(website);
  add('website','Official website',host?'pass':'gap',host?host:'No official website recorded — Buyers research cannot read the company’s own pages.');
  const sourced=(row.matches||[]).filter(m=>url(m.url)&&clean(m.quote));
  add('evidence','Source-backed fit evidence',sourced.length?'pass':'gap',sourced.length?sourced.length+' quoted source'+(sourced.length===1?'':'s'):'No quoted source supports the fit.');
  add('review','Evidence review recorded',row.quality?'pass':'gap',row.quality?clean(row.quality.reason,200):'No separate evidence review was recorded for this company.');
  const score=Number(row.score);
  add('score','Strong fit (80 or higher)',Number.isFinite(score)&&score>=80?'pass':'gap',Number.isFinite(score)?'Scored '+score+'/100'+(score>=80?'':' — below strong fit'):'No reviewed score.');
  add('commercial','Commercial fit explained',clean(row.commercialFit?.reason)?'pass':'gap',clean(row.commercialFit?.reason)?clean(row.commercialFit.reason,200):'No reason was recorded for why this company could buy from you.');
  const checks=Array.isArray(row.target?.checks)?row.target.checks:null;
  if(checks){
   const open=checks.filter(c=>c.status==='unknown');
   add('criteria','Your size, turnover and industry criteria checked',open.length?'gap':'pass',open.length?'Not confirmed: '+open.map(c=>(TARGET_LABELS[c.key]||c.key)+' — '+clean(c.detail,120)).join('; '):'All criteria confirmed from the register or the company’s own figures.');
   const reg=row.target.register;
   add('register','Company identity in the business register',reg?.id?'pass':'gap',reg?.id?[reg.registry,reg.id,reg.name].filter(Boolean).join(' · '):'Register identity not confirmed — check the company name before contacting buyers.');
  }else if(row.register&&typeof row.register==='object'){
   // Lists without size or industry targets still carry the register answer (22 Dec 2026: registers are mandatory).
   // A register entry passes only when it is confirmed as the company's own (an agency's or parent's printed number is not).
   const reg=row.register,found=reg.status==='found'&&reg.id,own=found&&reg.ownerConfirmed===true;
   add('register','Company identity in the business register',own?'pass':'gap',own?[reg.registry,reg.id,reg.name,reg.statusLabel].filter(Boolean).join(' · '):
    found?'Register entry '+[reg.registry,reg.id,reg.name].filter(Boolean).join(' · ')+' is not confirmed as this company’s own — check the company name before contacting buyers.':
    reg.status==='unavailable'?'The business register could not be reached during this search — check the company there before contacting buyers.':
    'Register identity not confirmed — check the company name before contacting buyers.');
  }
  const passed=items.filter(i=>i.status==='pass').length,missing=items.filter(i=>i.status==='gap');
  return {version:HANDOFF_VERSION,items,passed,total:items.length,status:missing.length?'thin':'complete',summary:missing.length?passed+' of '+items.length+' brief checks pass · missing '+missing.map(i=>HANDOFF_SHORT[i.key]).join(', '):'Complete brief · all '+items.length+' checks pass'};
 }
 function mergeResult(previous,current,config){
  if(!current)return previous||null;if(!previous||previous.domain!==current.domain)return current;
  const byId=new Map();for(const m of [...previous.matches,...current.matches])if(config.signals.some(s=>s.id===m.signalId)&&(!byId.has(m.signalId)||byId.get(m.signalId).score<m.score))byId.set(m.signalId,m);
  const matches=[...byId.values()],total=config.signals.reduce((n,s)=>n+config.weights[s.id],0);
  return {...current,matches,score:Math.round(matches.reduce((n,m)=>n+m.score*config.weights[m.signalId],0)/total)};
 }
 function ranked(rows){const unique=new Map();for(const r of rows)if(!unique.has(r.domain)||unique.get(r.domain).score<=r.score)unique.set(r.domain,r);return [...unique.values()].sort((a,b)=>b.score-a.score||(b.preferenceMatches||0)-(a.preferenceMatches||0)||b.matches.length-a.matches.length||a.company.localeCompare(b.company));}
 // 6 Dec 2026, the owner: "disclose the approximate number of potential leads measured by score match, then the
 // user presses the button and gets the best scored leads added". No source can count a market exactly, so the
 // estimate is built only from this list's own measurements: how many companies were checked, how many passed
 // (and how many at strong fit, 80+), how many sources still wait in the queue, and — for a Danish list — the
 // official register's own total for the niche. It is a range with a stated confidence, never a promise, and it
 // says plainly when the search has run out of new sources.
 const STRONG_FIT=80,GROUP_NOTE='Second-priority group: kept because it is in a group your profile names, shown with the reviewer\'s own grade.';
 function leadPool(list){
  if(!list||list.criteria?.kind==='search_snapshot'||list.criteria?.taskId)return null;
  const results=list.results||[],progress=list.progress||{};
  const found=results.length,strong=results.filter(r=>Number(r.score)>=STRONG_FIT).length;
  const matched=new Set(results.map(r=>r.domain));
  const misses=new Map();
  for(const check of list.incompleteChecks||[]){
   const d=domain(check.url);
   if(!d||!clean(check.company)||matched.has(d))continue;
   // An assessment-stage gap is a checked non-match, not a close call: only evidence-review gaps count as near.
   const near=check.status==='needs_evidence'&&check.stage!=='assessment';
   if(near||!misses.has(d))misses.set(d,near?'near':'miss');
  }
  const nearMisses=[...misses.values()].filter(status=>status==='near').length;
  const assessed=found+misses.size;
  const queued=Math.max(0,Number(progress.pending)||0);
  const register=Number(progress.registerEstimate?.total)>0?{total:Number(progress.registerEstimate.total),registry:clean(progress.registerEstimate.registry,40)||'register'}:null;
  const exhausted=list.failureCode==='search_exhausted'||progress.phase==='exhausted';
  const active=['queued','running'].includes(list.status);
  const base={found,strong,assessed,nearMisses,queued,register,exhausted};
  if(assessed<10&&!exhausted)return {...base,state:'early',low:found,high:null,confidence:'too early',rate:null};
  // Smoothed hit rate: a few early checks must not swing the estimate to zero or to everything.
  const rate=(found+1)/(assessed+2);
  // Near misses had a fit but lacked one piece of evidence; about half of them is a fair middle.
  const fromQueue=queued*rate,fromNear=nearMisses*0.5;
  let low=found+Math.floor((fromQueue+fromNear)*0.5),high=found+Math.ceil(fromQueue*1.5+nearMisses);
  if(register&&!exhausted)high=Math.max(high,Math.round(register.total*rate));
  if(exhausted&&!queued){low=found;high=found+Math.ceil(fromNear);}
  high=Math.max(high,low);
  const confidence=exhausted?'likely complete':assessed>=40?'fair':'rough';
  // Nothing queued, no register total and the search not run out: the list stopped at its target, so the pool is
  // at least what was found and its upper end is unknown. Never present that as a closed number.
  // Near misses only estimate recovery among companies already checked; they never close the upper end (Codex, #1203).
  const openEnded=!exhausted&&!queued&&!register;
  return {...base,state:exhausted?'exhausted':active?'growing':'open',low,high:openEnded?null:high,openEnded,remaining:openEnded?null:Math.max(0,high-found),confidence,rate};
 }
 // A saved search is a view of existing research, never a new qualification.
 // Keep its review labels separate from verified signal-list matches.
 function normalizeSearchSnapshot(input={}){
  // Truncation can expose a trailing space. Re-reading the saved copy must produce the same bytes.
  const field=(value,limit)=>clean(value,limit).trimEnd();
  const fail=message=>{throw Object.assign(Error(message),{status:400});};
  if(!input||typeof input!=='object')fail('Company results are required.');
  if(!Array.isArray(input.rows)||!input.rows.length||input.rows.length>1000)fail('Save between 1 and 1,000 company results.');
  const rows=input.rows.map(r=>{
   if(!r||typeof r!=='object')fail('Invalid company result.');
   const company=field(r.company,180);if(!company)fail('Each company needs a name.');
   const score=typeof r.score==='number'&&Number.isFinite(r.score)&&r.score>=0&&r.score<=100?r.score:null;
   const scoreState=score===null?'pending':r.scoreState==='current'?'current':'previous';
   return {company,...(r.usFootprint?.label&&url(r.usFootprint.url)?{usFootprint:{label:field(r.usFootprint.label,1200),url:url(r.usFootprint.url),quote:field(r.usFootprint.quote,1200),climate:field(r.usFootprint.climate,100)}}:{}),website:url(r.website),location:field(r.location,300),score,scoreState,
    reviewStatus:r.reviewStatus==='Checked'&&scoreState==='current'?'Checked':'Needs review',
    signals:(Array.isArray(r.signals)?r.signals:[]).map(s=>field(s,160)).filter(Boolean).slice(0,30),
    summary:field(r.summary,2000),checkedAt:field(r.checkedAt,80),
    evidence:(Array.isArray(r.evidence)?r.evidence:[]).filter(e=>e&&url(e.url)).slice(0,60).map(e=>({url:url(e.url),quote:field(e.quote,2000),date:field(e.date,80)}))};
  });
  return {version:1,rows,context:{...US?.scope(input.context?.markets,input.context?.usStates),markets:(Array.isArray(input.context?.markets)?input.context.markets:[]).map(s=>field(s,120)).slice(0,30),signals:(Array.isArray(input.context?.signals)?input.context.signals:[]).map(s=>field(s,160)).slice(0,30),sellerWebsite:url(input.context?.sellerWebsite)}};
 }
 function searchSnapshot(view,context){return normalizeSearchSnapshot({context,rows:view.rows.map(row=>{
  const c=row.candidate,q=row.qualification||{},evidence=[c.sourceEvidence,c.evidence,c.buyerFit?.evidence,c.operatingEvidence].flatMap(value=>Array.isArray(value)?value:value&&typeof value==='object'?[value]:[]).filter(e=>e&&typeof e==='object');
  return {usFootprint:row.usFootprint,company:c.company||c.companyName,website:c.website||('https://'+(c.domain||'')),location:c.location||c.country||c.market||'',score:row.score,scoreState:row.scoreState,reviewStatus:row.actionable?'Checked':'Needs review',signals:(Array.isArray(q.matchedSignals)?q.matchedSignals:Array.isArray(c.matchedSignals)?c.matchedSignals:[]).map(s=>typeof s==='string'?s:s.name||s.label||s.id),summary:c.description||c.summary||c.reason||'',checkedAt:c.qualification?.researchedAt||c.researchedAt||'',evidence:evidence.map(e=>({url:e.url||e.sourceUrl,quote:e.quote||e.description||e.text||e.title,date:e.date||e.publishedAt}))};
 })});}
 // Preserve the recorded order of ties and the original snapshot fingerprint.
 function hasCompanyScore(row){return Number.isFinite(row.score)&&row.score>=0&&row.score<=100;}
 function inScoreOrder(results){
  const score=row=>hasCompanyScore(row)?row.score:-1,shown=row=>hasCompanyScore(row)?shownScore(row):-1;
  return [...results].sort((a,b)=>shown(b)-shown(a)||score(b)-score(a)||(b.preferenceMatches||0)-(a.preferenceMatches||0));
 }
 function exportRows(list){return exportOrderedRows({...list,results:inScoreOrder(list.results||[])});}
 function exportOrderedRows(list){
  if(list.criteria.kind==='search_snapshot'){
   const rows=list.results.map((row,index)=>{
    const scored=hasCompanyScore(row);
    return [scored?index+1:'',row.company,row.website,scored?row.score:''];
   });
   return [['Rank','Company','Website','Company fit score'],...rows];
  }
  if(list.criteria.qualityVersion===PROFILE_VERSION){
   const c=list.criteria,rows=exportOrderedRows({...list,criteria:{...c,qualityVersion:QUALITY_VERSION}});
   rows[0][4]='Profiles and buying signals';rows[0].push('Profile fit','Buying-signal priority','Matched profiles','Matched buying signals','Profile matching','Buying signal effect','Opportunity evidence','Grade note');
   for(let i=0;i<list.results.length;i++){const r=list.results[i],row=rows[i+1];row[10]=JSON.stringify({profiles:c.profiles.map(p=>({id:p.id,name:p.name})),profileMode:c.profileMode,signalMode:c.signalMode,signals:c.signals.map(s=>({id:s.id,name:s.name})),signalMatch:c.mode,weights:c.weights,markets:c.markets,references:c.references.map(r=>r.name)});row.push(r.fitScore??'',r.signalScore??'',(r.profileMatches||[]).map(m=>m.name).join('; '),(r.signalMatches||[]).map(m=>m.name).join('; '),c.profileMode,c.signalMode,(r.profileMatches||[]).filter(m=>m.opportunityId).map(m=>[m.opportunityTitle,m.opportunityQuote,m.opportunityUrl].join(' | ')).join('\n'),groupGraded(r)?GROUP_NOTE:'');}
   return rows;
  }
  return [['Company','Website','Location','Relevance score','Signals','Why it matches','Sources','Checked at','Buying intent','List','Criteria','Evidence review','Candidate evidence','Reference evidence','Commercial fit'],...(list.results||[]).map(r=>[r.company,r.website,r.location,shownScore(r),r.matches.map(m=>m.name).join('; '),r.matches.map(m=>m.reason).join('; '),[...new Set([r.identity.url,r.locationEvidence.url,...r.matches.map(m=>m.url)])].join('; '),r.checkedAt,'Unconfirmed',list.name,JSON.stringify({signals:list.criteria.signals.map(s=>s.name),mode:list.criteria.mode,markets:list.criteria.markets,references:list.criteria.references.map(r=>r.name)}),r.quality?.status==='reviewed'?r.quality.reason:'Earlier evidence policy; separate review not recorded',[r.identity,r.locationEvidence,...r.matches].map(e=>e.quote+' | '+e.url).join('\n'),r.matches.filter(m=>m.referenceQuote).map(m=>m.referenceName+': '+m.referenceQuote+' | '+(m.referenceUrl||'')).join('\n'),r.commercialFit?[r.commercialFit.reason,r.commercialFit.quote,r.commercialFit.url].join(' | '):''])];}
 const safeCell=v=>/^[\s]*[=+@-]/.test(String(v))?"'"+v:String(v??'');
 const csv=list=>'\uFEFF'+exportRows(list).map(row=>row.map(v=>'"'+safeCell(v).replace(/"/g,'""')+'"').join(',')).join('\r\n');
 function xlsx(list){
  const xml=v=>String(v??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');
  const sheetRows=exportRows(list).map((row,i)=>{
   const cells=row.map((value,j)=>{
    const ref=String.fromCharCode(65+j)+(i+1);
    if(Number.isFinite(value))return '<c r="'+ref+'"><v>'+value+'</v></c>';
    return '<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>';
   });
   return '<row r="'+(i+1)+'">'+cells.join('')+'</row>';
  });
  const sheet='<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+sheetRows.join('')+'</sheetData></worksheet>';
  const files={'[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>','_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>','xl/workbook.xml':'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Companies" sheetId="1" r:id="rId1"/></sheets></workbook>','xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>','xl/worksheets/sheet1.xml':sheet};
  const enc=new TextEncoder(),chunks=[],central=[];let offset=0;
  const crc=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
  for(const [name,text] of Object.entries(files)){const n=enc.encode(name),b=enc.encode(text),checksum=crc(b),h=new Uint8Array(30+n.length),d=new DataView(h.buffer);d.setUint32(0,0x04034b50,true);d.setUint16(4,20,true);d.setUint32(14,checksum,true);d.setUint32(18,b.length,true);d.setUint32(22,b.length,true);d.setUint16(26,n.length,true);h.set(n,30);chunks.push(h,b);const c=new Uint8Array(46+n.length),v=new DataView(c.buffer);v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint32(16,checksum,true);v.setUint32(20,b.length,true);v.setUint32(24,b.length,true);v.setUint16(28,n.length,true);v.setUint32(42,offset,true);c.set(n,46);central.push(c);offset+=h.length+b.length;}
  const size=central.reduce((n,c)=>n+c.length,0),end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,central.length,true);v.setUint16(10,central.length,true);v.setUint32(12,size,true);v.setUint32(16,offset,true);chunks.push(...central,end);const result=new Uint8Array(offset+size+22);let i=0;for(const c of chunks){result.set(c,i);i+=c.length;}return result;
 }
 return {QUALITY_VERSION,PROFILE_VERSION,recommendedBudget,options,configuration,assess,refusedCheck,settleIndustry,reviewResult,targetOutcome,criteriaSummary,understoodCriteria,enginePreflightNotice,companyHandoff,HANDOFF_VERSION,quoteOnPage:contains,mergeResult,ranked,leadPool,STRONG_FIT,shownScore,groupGraded,GROUP_NOTE,inScoreOrder,hasCompanyScore,searchSnapshot,normalizeSearchSnapshot,exportRows,csv,xlsx,safeCell,url,domain};
});
