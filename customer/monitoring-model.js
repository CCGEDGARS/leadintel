(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.LeadIntelMonitoringModel=api;})(typeof globalThis==='object'?globalThis:this,function(){
 'use strict';
 const PURPOSES=Object.freeze({signals:'Buying signals',hiring:'Hiring',court:'Court cases',procurement:'Procurement',custom:'Custom events'});
 // A party named in a court case is only a watch-list entry. A message may be
 // prepared for it only when the owner states one of these links to the firm.
 const COURT_CONTACT_BASES=Object.freeze({client:'Existing client',requested:'Asked to hear from us'});
 const courtContactAllowed=(subject={},review={})=>subject.kind==='organization'&&Object.hasOwn(COURT_CONTACT_BASES,review.contactBasis||'');
 const clean=(v,max=2000)=>String(v??'').replace(/\s+/g,' ').trim().slice(0,max);
 const list=v=>[...new Set((Array.isArray(v)?v:String(v??'').split(/[;\n|]/)).map(x=>clean(x,160)).filter(Boolean))].slice(0,30);
 const integer=(v,min,max,fallback)=>Number.isFinite(Number(v))?Math.max(min,Math.min(max,Math.floor(Number(v)))):fallback;
 function publicUrl(value){try{const u=new URL(String(value||'')),h=u.hostname.toLowerCase().replace(/\.$/,'');if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port&&!['80','443'].includes(u.port)||!h.includes('.')||h.includes(':')||/^(localhost|.*\.(local|localhost|internal|lan))$/.test(h))return '';const ip=h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);if(ip){const [a,b]=ip.slice(1).map(Number);if(a===0||a===10||a===127||a>=224||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&b===168||a===100&&b>=64&&b<=127||ip.slice(1).some(n=>Number(n)>255))return '';}u.hash='';for(const k of [...u.searchParams.keys()])if(/^(utm_.+|fbclid|gclid)$/i.test(k))u.searchParams.delete(k);u.searchParams.sort();return u.href;}catch{return '';}}
 // Absent for pre-Radar monitors. Never infer consent from existing settings.
 function writingBudget(r){
  const values=[r.dailyEuro,r.euroRate];
  if(values.every(x=>x==null||x===''))return {};
  const valid=values.every(x=>['number','string'].includes(typeof x)&&/^\d{1,5}(?:\.\d{1,4})?$/.test(String(x))&&Number(x)>0);
  return valid?{dailyEuro:Number(r.dailyEuro),euroRate:Number(r.euroRate),pricedWriter:clean(r.pricedWriter,200)}:{dailyEuro:0,euroRate:0};
 }
 function radarOptions(v){
  const r=v?.radar;
  if(!r||r.version!==1)return {};
  const skillRefs=Array.isArray(r.skillRefs)?r.skillRefs.filter(i=>typeof i?.id==='string'&&i.id.length<=150&&Number.isSafeInteger(i.revision)).slice(0,3).map(({id,revision})=>({id,revision})):[];
  return {radar:{version:1,
   writing:['personalized','original'].includes(r.writing)?r.writing:'fixed',
   language:clean(r.language,40),tone:clean(r.tone,60),offer:clean(r.offer,400),target:clean(r.target,140),
   ...writingBudget(r),aiLimit:integer(r.aiLimit,1,25,3),alternatives:String(r.alternatives||'').split('\n').map(x=>clean(x,280)).filter(Boolean).slice(0,4).join('\n'),
   brief:clean(r.brief,800),maxAgeHours:integer(r.maxAgeHours,1,2160,48),
   intervalHours:[1,6].includes(Number(r.intervalHours))?Number(r.intervalHours):0,
   operations:integer(r.operations,1,12,4),intro:clean(r.intro,420),skillRefs,
   // audience 'crm': every watched page belongs to a CRM company; the rule sends
   // to that company's confirmed work email instead of one fixed mailbox.
   ...(r.audience==='crm'?{audience:'crm',organization:'',recipient:'',permissionUrl:''}:
    {audience:'single',organization:clean(r.organization,150),recipient:clean(r.recipient,254).toLowerCase(),permissionUrl:publicUrl(r.permissionUrl)}),
   auto:r.auto===true}};
 }
 // Calendar dates use UTC midnight. A hearing or deadline is never a publication date.
 function publication(raw,dayFirst=false){
  const day=date(raw,dayFirst);
  if(!day)return '';
  if(/^\d{4}-\d{2}-\d{2}T/.test(raw)){
   if(!/(?:Z|[+-]\d\d:\d\d)$/i.test(raw)||!Number.isFinite(Date.parse(raw)))return '';
   return new Date(raw).toISOString();
  }
  return day;
 }
 function freshness(event,workflow,now=new Date()){
  if(!workflow.radar)return '';
  const published=Date.parse(event.publishedAt);
  if(!Number.isFinite(published))return 'Publication date unverified';
  const elapsed=new Date(now).getTime()-published;
  if(elapsed<0)return 'Publication date is in the future';
  if(elapsed>workflow.radar.maxAgeHours*3600000)return 'Outside the publication window';
  return '';
 }
 function normalizeWorkflow(input={}){
  const v=input&&typeof input==='object'?input:{},purpose=Object.hasOwn(PURPOSES,v.purpose)?v.purpose:'signals';
  return {...radarOptions(v),...(/^MC-[a-zA-Z0-9-]{1,80}$/.test(v.categoryId||'')?{categoryId:v.categoryId,categoryDefinitionHash:clean(v.categoryDefinitionHash,64)}:{}),version:1,purpose,readMode:['indexed','page'].includes(v.readMode)?v.readMode:['court','procurement'].includes(purpose)?'page':'indexed',queryTerms:list(v.queryTerms),excludeTerms:list(v.excludeTerms),nextAction:['review','company_research','case_review','bid_review','prepare_message'].includes(v.nextAction)?v.nextAction:purpose==='court'?'case_review':purpose==='procurement'?'bid_review':purpose==='hiring'?'company_research':'review',messageMode:['alerts','draft','automatic'].includes(v.messageMode)?v.messageMode:'alerts',templateId:/^(?:template-(?:[1-9]|1\d|20)|personal-[a-f0-9-]{36}|radar-original)$/.test(v.templateId||'')?v.templateId:'',dailyLimit:integer(v.dailyLimit,1,50,5)};
 }
 function buildPlan(payload={},config={},cursor={}){
  const w=normalizeWorkflow(config.workflow),limit=Math.min(w.radar?.operations||12,config.researchDepth==='deep'?12:4),urls=[...new Set((Array.isArray(config.customSources)?config.customSources:String(config.customSources||'').split(/\n/)).map(v=>String(v).trim()).filter(v=>v.length<=2000).map(publicUrl).filter(Boolean))].slice(0,20),main=payload.main||{},markets=list(main.targetMarkets||main.profile?.targetMarkets),fallback={hiring:['hiring vacancy recruitment'],court:['case hearing judgment'],procurement:['tender procurement notice'],custom:['announcement update'],signals:[]};
  const terms=w.queryTerms.length?w.queryTerms:fallback[w.purpose],queries=[],nextCursor={...cursor,workflowSource:integer(cursor.workflowSource,0,1000000,0),workflowTerm:integer(cursor.workflowTerm,0,1000000,0)};
  if(w.readMode==='page'){for(let n=0;n<Math.min(limit,urls.length);n++){const url=urls[nextCursor.workflowSource%urls.length];nextCursor.workflowSource++;queries.push({operation:'scrape',url,customSource:url,sourceType:'custom',query:'Read '+url});}return {queries,nextCursor};}
  const sourceCount=Math.max(urls.length,1),termCount=Math.max(terms.length,1),marketCount=Math.max(markets.length,1),combinations=sourceCount*termCount*marketCount,count=Math.min(limit,combinations),seen=new Set();
  nextCursor.workflowCombination=integer(cursor.workflowCombination,0,1000000,0);
  for(let n=0;n<count;n++){const index=nextCursor.workflowCombination++%combinations,url=urls[index%sourceCount]||'',term=terms[Math.floor(index/sourceCount)%termCount]||'',market=markets[Math.floor(index/(sourceCount*termCount))%marketCount]||'',u=url?new URL(url):null,query=[u?'site:'+u.hostname+(u.pathname==='/'?'':u.pathname):'',term,market].filter(Boolean).join(' ');if(!query||seen.has(query))continue;seen.add(query);queries.push({operation:'search',query,customSource:url,sourceType:w.purpose==='hiring'?'jobs':w.purpose==='court'?'court':w.purpose==='procurement'?'tenders':'custom'});}
  return {queries,nextCursor};
 }
 // 07/12/2026 is 7 December on a European official site and July 12 on an American one.
 const DAY_FIRST_HOST=/\.(?:lv|lt|ee|dk|se|no|fi|is|de|at|ch|nl|be|lu|fr|es|pt|it|pl|cz|sk|hu|ro|bg|hr|si|gr|ie|uk|eu)$/i;
 function date(value,dayFirst=false){const text=clean(value,100),iso=text.match(/\b(\d{4}-\d{2}-\d{2})(?:T[^\s]+)?/);if(iso&&Number.isFinite(Date.parse(iso[1]))&&new Date(iso[1]).toISOString().startsWith(iso[1]))return iso[1];const eu=text.match(/\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/)||dayFirst&&text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);if(eu){const candidate=eu[3]+'-'+eu[2].padStart(2,'0')+'-'+eu[1].padStart(2,'0');if(Number.isFinite(Date.parse(candidate))&&new Date(candidate).toISOString().startsWith(candidate))return candidate;}return '';}
 function line(text,names){const escaped=names.map(n=>n.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|');const match=String(text).match(new RegExp('^[ \\t]*(?:\\*\\*)?(?:'+escaped+')(?:\\*\\*)?[ \\t]*[:：][ \\t]*(.+)$','im')),same=match?clean(match[1].replace(/\*\*/g,''),600):'';if(same)return same;
  // Official notice pages print the label on its own line (a heading, bold text or "Label:") and the value below it.
  const below=String(text).match(new RegExp('^[ \\t]*(?:#{1,6}[ \\t]+(?:'+escaped+')[ \\t]*[:：]?|\\*\\*(?:'+escaped+')[ \\t]*[:：]?\\*\\*[ \\t]*[:：]?|(?:'+escaped+')[ \\t]*[:：])[ \\t]*\\n(?:[ \\t]*\\n){0,2}[ \\t]*([^\\n#*|\\[][^\\n]*)$','im'));return below?clean(below[1].replace(/\*\*/g,''),600):'';}
 // Court lists name parties without saying what they are. A legal form or a
 // public-body word is the only safe sign of an organization; anything else
 // stays unresolved so a private person is never treated as a prospect.
 const COURT_CASE_LABELS=['Case number','Case no.','Case ID','Lieta Nr.','Lietas nr.','Lietas numurs'],COURT_CASE_PATTERN=/Case number|Case no\.|Case ID|Lietas? Nr\.|Lietas numurs/i;
 const COMPANY_ABBREVIATION=/(?:^|[\s,"„“”«»(])(?:SIA|AS|A\/S|IK|PS|KS|SE|AAS|Ltd\.?|LLC|GmbH|OÜ|UAB|AB|ApS|Oy)(?=$|[\s,"„“”«».)])/u,COMPANY_FORM=/sabiedrība ar ierobežotu atbildību|akciju sabiedrība|individuālais komersants|pilnsabiedrība|komandītsabiedrība|kooperatīvā sabiedrība/iu;
 const PUBLIC_BODY=/komisija|padome|ministrija|dienests|pašvaldība|\bdome\b|birojs|inspekcija|aģentūra|pārvalde|prokuratūra|\bvalsts\b|Latvijas Banka/iu;
 function courtPartyType(name){const text=String(name||''),named=form=>form.test(text)&&/\p{L}{2}/u.test(text.replace(new RegExp(form.source,form.flags+'g'),' '));return named(COMPANY_FORM)||named(COMPANY_ABBREVIATION)?'company':PUBLIC_BODY.test(text)?'public_body':'';}
 function courtEntries(text){
  const pieces=text.split(new RegExp('(?=^[ \\t]*(?:\\*\\*)?(?:'+COURT_CASE_PATTERN.source+')(?:\\*\\*)?[ \\t]*[:：])','im')).filter(piece=>COURT_CASE_PATTERN.test(piece));
  return pieces.length>1?pieces:[];
 }
 function subject(name,kind,role,text,website=''){
  name=clean(name.replace(/\s*\((?:company|organization|individual|person)\)\s*$/i,''),180);const anonymized=/^(?:[A-ZÀ-Ž]\.\s*){1,5}$/u.test(name)||/anonymous|anonymi|redacted|anonimiz|\[.*?\]/i.test(name),sourceLine=String(text).split('\n').find(l=>l.includes(name))||'';
  return {kind,name,role:clean(role,100),website:publicUrl(website),sourceQuote:clean(sourceLine,800),identityStatus:'source_observed',contactStatus:'review_required',anonymized};
 }
 function extractOne(evidence,workflow,text,index=0){
  const w=normalizeWorkflow(workflow),sourceUrl=publicUrl(evidence.url||evidence.link),sourceRead=evidence.sourceRead===true,restricted=/captcha|access denied|sign in to continue|log in to continue|subscription required/i.test(text),subjects=[];
  const dayFirst=DAY_FIRST_HOST.test((()=>{try{return new URL(sourceUrl).hostname;}catch{return '';}})());
  const fields={jobRole:line(text,['Job role','Position','Stilling','Vakance']),caseNumber:line(text,COURT_CASE_LABELS),tenderId:line(text,['Notice ID','Tender ID','Procurement ID','Iepirkuma numurs','Iepirkuma ID','Iepirkuma identifikācijas Nr.']),cpv:line(text,['CPV','CPV code','CPV kods']).match(/\b\d{8}(?:-\d)?\b/)?.[0]||''};
  const employer=line(text,['Employer','Company','Virksomhed','Darba devējs','Uzņēmums']),authority=line(text,['Contracting authority','Buyer organization','Pasūtītājs']);
  if(w.purpose==='hiring'&&employer)subjects.push(subject(employer,'organization','Employer',text,line(text,['Employer website','Company website'])));
  if(w.purpose==='procurement'&&authority)subjects.push(subject(authority,'organization','Contracting authority',text,line(text,['Authority website','Buyer website'])));
  if(w.purpose==='court')for(const match of text.matchAll(/^\s*(Claimant|Plaintiff|Applicant|Defendant|Respondent|Prasītāj[sa]|Atbildētāj[sa]|Pieteicēj[sa])(?:\s*\((individual|person|company|organization)\))?\s*:\s*(.+)$/gim)){const partyType=courtPartyType(match[3]),kind=['individual','person'].includes(String(match[2]).toLowerCase())?'person':['company','organization'].includes(String(match[2]).toLowerCase())||partyType?'organization':'unresolved';subjects.push({...subject(match[3],kind,match[1],text),...(partyType?{partyType}:{})});if(subjects.length===10)break;}
  if(!subjects.length&&(w.purpose==='custom'||w.radar&&w.purpose==='signals')&&employer)subjects.push(subject(employer,'organization','Mentioned organization',text,line(text,['Company website'])));
  const reference=clean(w.purpose==='court'?fields.caseNumber:w.purpose==='procurement'?fields.tenderId:line(text,['Vacancy ID','Job ID','Reference','Event ID']),180),eventDate=date(line(text,['Hearing date','Event date','Published','Publication date','Date','Tiesas sēde','Tiesas sēdes datums','Izskatīšanas datums','Publicēts'])||evidence.date,dayFirst),deadline=date(line(text,['Deadline','Closing date','Application deadline','Termiņš','Iesniegšanas termiņš','Piedāvājumu iesniegšanas termiņš']),dayFirst);
  const heading=text.match(w.radar?/^#{1,6}[ \t]+(.+)$/m:/^#{1,3}\s+(.+)$/m)?.[1],title=clean(heading||evidence.title||reference||PURPOSES[w.purpose],300),summary=clean(text,1200),sensitive=w.purpose==='court'&&/\bcriminal|\bpenal|krimināl|криминал|уголов|health record|medical diagnosis|sensitive personal/i.test(text);
  const scope=publicUrl(evidence.sourceScope)||sourceUrl,eventKey=[w.purpose,scope,reference||sourceUrl+(index?'#entry-'+index:'')].join('|');
  // For labelled notices fingerprint semantic facts, excluding page navigation.
  const semantic=reference?{title,sourceUrl,reference,fields,eventDate,deadline,subjects:subjects.map(s=>({kind:s.kind,name:s.name,role:s.role,website:s.website})),status:line(text,['Status','Decision','Amendment','Stage'])}:{title,summary};
  return {purpose:w.purpose,eventKey,title,summary,bodyText:clean(text,60000),sourceUrl,sourceType:clean(evidence.sourceType,60)||'public',sourceRead,reference,eventDate,publishedAt:w.radar?publication(line(text,['Published','Publication date','Publicēts','Publicēšanas datums','Publicēts datumā','Publicēta'])||evidence.publishedDate,dayFirst):date(line(text,['Published','Publication date','Publicēts'])||evidence.date,dayFirst),deadline,fields,subjects,access:restricted?'restricted':sourceRead?'read':'unread',sensitive,versionMaterial:JSON.stringify({facts:semantic,body:clean(text,60000),access:restricted?'restricted':sourceRead?'read':'unread',sensitive})};
 }
 function extractEvents(evidence={},workflow={}){
  const raw=String(evidence.text||evidence.markdown||evidence.description||''),text=raw.slice(0,60000);
  const w=normalizeWorkflow(workflow),chunks=text.split(w.radar?/(?=^#{1,6}[ \t]+)/m:/(?=^#{1,3}\s+)/m).filter(s=>s.trim()),label=w.purpose==='court'?COURT_CASE_PATTERN:w.purpose==='procurement'?/Notice ID|Tender ID|Procurement ID|Iepirkuma numurs/i:w.purpose==='hiring'?/Employer\s*:|Virksomhed\s*:|Darba devējs\s*:/i:null;
  // A subheading is not a notice boundary. Keep status updates and other
  // sections with their notice, including page dates on a single article.
  const entries=[];
  const radarLabel=/^[ \t]*(?:\*\*)?(?:company|employer|virksomhed|darba devējs|uzņēmums|reference|event id|vacancy id|job id)(?:\*\*)?[ \t]*[:：]/im;
  const start=w.radar&&['custom','signals','hiring'].includes(w.purpose)?radarLabel:label;
  for(const chunk of chunks){
   if(start?.test(chunk))entries.push(chunk);
   else if(w.radar&&entries.length)entries[entries.length-1]+=chunk;
  }
  // A court calendar lists its cases as labelled lines under one heading.
  if(w.purpose==='court'&&entries.length<=1){const listed=courtEntries(text);if(listed.length)entries.splice(0,entries.length,...listed);}
  let bodies=entries.length>1?entries:[text];
  const omitted=w.radar?Math.max(0,bodies.length-20):0;
  if(omitted){
   // Sort only when capped, preserving ordinary board order and the read cap.
   const time=body=>Date.parse(publication(line(body,['Published','Publication date','Publicēts','Publicēšanas datums','Publicēts datumā','Publicēta'])))||0;
   bodies=bodies.map(body=>({body,time:time(body)})).sort((a,b)=>b.time-a.time).map(x=>x.body);
  }
  return bodies.slice(0,20).map((body,i)=>{
   const event=extractOne(entries.length>1?{...evidence,publishedDate:null}:evidence,w,body,i);
   if(omitted)event.omittedEntries=omitted;
   if(w.radar&&(raw.length>60000||evidence.truncated)){
    event.partialSource=true;
    if(text.endsWith(body))event.incompleteEntry=true;
   }
   return event;
  });
 }
 // Also check flattened evidence stored before the current extractor.
 function radarEvidenceIssue(event,workflow){
  if(!workflow.radar)return '';
  if(event.incompleteEntry)return 'Source text was cut off. Review the complete notice';
  const text=String(event.bodyText||event.summary||'').slice(0,60000);
  const repeated=pattern=>{const matches=text.matchAll(pattern);return !matches.next().done&&!matches.next().done;};
  if(repeated(/(?:^|\s)(?:\*\*)?(?:company|employer|virksomhed|darba devējs|uzņēmums)(?:\*\*)?\s*[:：]/giu)||
     repeated(/(?:^|\s)(?:\*\*)?(?:reference|event id|job id|vacancy id|case number|notice id|tender id)(?:\*\*)?\s*[:：]/giu)||
     repeated(/(?:^|\s)(?:\*\*)?(?:published|publication date|publicēts(?: datumā)?|publicēta|publicēšanas datums)(?:\*\*)?\s*[:：]/giu))
    return 'Multiple notices share one block. Review each organization and date separately';
  if(workflow.purpose==='court')return '';
  const claim=String(event.title||'')+' '+text;
  if(/\b(?:cancel(?:led|ed|lation)|withdrawn|withdrew|scrapped|shelved|abandoned|postponed|suspended|denied|rejected|rescinded|on hold|no longer|no plans? (?:to|for)|not (?:yet )?(?:approved|proceeding|planning|going ahead|opening|expanding|hiring)|will not (?:open|build|expand|proceed|hire)|vacancy (?:closed|filled))\b|(?<!\p{L})(?:atcelt\p{L}*|atsaukt\p{L}*|apturēt\p{L}*|noraidīt\p{L}*|neplāno|atlikts|atlikta|inställd\p{L}*|ställts in|avbrut\p{L}*|aflyst\p{L}*|annulleret|avlyst|abgesagt|zurückgezogen|atšaukt\p{L}*)(?!\p{L})/iu.test(claim))
    return 'Possibly withdrawn, denied or delayed. Verify the current event before outreach';
  if(['custom','signals'].includes(workflow.purpose)&&!event.subjects?.some(s=>s.kind==='organization'&&s.name))
    return 'Identify the organization from the source';
  return '';
 }
 function radarCycleHours(config){
  const r=config.workflow?.radar;
  if(!r||config.workflow.readMode!=='page')return 0;
  const interval=r.intervalHours||({daily:24,weekly:168,monthly:744}[config.frequency]||24);
  const reads=Math.min(config.researchDepth==='deep'?12:4,r.operations);
  return interval*Math.ceil(config.customSources.length/reads);
 }
 function radarPreview(event,config,now=new Date()){
  const a=assessEvent(event,config.workflow,now);
  const historical=a.freshnessIssue==='Outside the publication window';
  const sample=historical?assessEvent(event,config.workflow,now,{allowHistorical:true}):a;
  const canActivate=sample.relevant&&sample.score>=config.minimumScore;
  if(sample.relevant&&!canActivate)a.gaps.push('Below the configured minimum score');
  return {...a,meetsThreshold:a.relevant&&canActivate,canActivate,baselineOnly:historical&&canActivate};
 }
 function assessEvent(event={},workflow={},now=new Date(),{allowHistorical=false}={}){
  const w=normalizeWorkflow(workflow),corpus=clean(event.title+' '+(event.bodyText||event.summary),61000).toLowerCase(),matched=w.queryTerms.filter(t=>corpus.includes(t.toLowerCase())),excluded=w.excludeTerms.filter(t=>corpus.includes(t.toLowerCase())),reasons=[],gaps=[];
  if(event.access!=='read'||!event.sourceUrl)gaps.push(event.access==='restricted'?'Source access is restricted':'Read the underlying source before relying on this finding');
  if(excluded.length)reasons.push('Excluded term: '+excluded.join(', '));if(matched.length)reasons.push('Matched criteria: '+matched.join(', '));if(w.queryTerms.length&&!matched.length)gaps.push('No configured matching term was found');
  if(['hiring','court','procurement'].includes(w.purpose)&&!event.subjects?.length)gaps.push('Identify the organization or party from the source');
  if(w.purpose==='hiring'&&!event.fields?.jobRole)gaps.push('Confirm the advertised role');
  if(['court','procurement'].includes(w.purpose)&&!event.reference)gaps.push('Confirm the case or notice reference');
  if(w.purpose==='procurement'&&!event.deadline)gaps.push('Confirm the procurement deadline');
  const expired=Boolean(event.deadline&&Date.parse(event.deadline+'T23:59:59Z')<new Date(now).getTime());if(expired)gaps.push('The stated deadline has passed');
  if(event.subjects?.some(s=>s.anonymized))gaps.push('An anonymized party must not be deanonymized');if(event.subjects?.some(s=>s.kind==='unresolved'))gaps.push('Confirm party type and identity');if(event.sensitive)gaps.push('Sensitive case context requires specialist review; contact automation is held');
  const stale=freshness(event,w,now);
  if(stale&&!(allowHistorical&&stale==='Outside the publication window'))gaps.push(stale);
  const issue=radarEvidenceIssue(event,w);
  if(issue)gaps.push(issue);
  const target=w.radar?.target.toLowerCase();
  if(target&&!event.subjects?.some(s=>s.kind==='organization'&&s.name.toLowerCase().includes(target)))gaps.push('Organization does not match your target');
  const age=event.eventDate?(new Date(now).getTime()-Date.parse(event.eventDate))/86400000:null,score=Math.min(100,(event.access==='read'?25:0)+(event.reference?15:0)+(event.subjects?.length?20:0)+(matched.length?25:0)+(age!==null&&age>=0&&age<=90?15:0));
  const relevant=!excluded.length&&!expired&&!gaps.length;
  if(relevant)reasons.push('Source-backed '+PURPOSES[w.purpose].toLowerCase()+' matches the monitoring criteria');
  gaps.push(w.purpose==='procurement'?'Supplier eligibility is unconfirmed':w.purpose==='court'?'Service relevance and contact permission require review':'Buying intent is unconfirmed');
  return {relevant,...(w.radar?{freshUntil:Number.isFinite(Date.parse(event.publishedAt))?new Date(Date.parse(event.publishedAt)+w.radar.maxAgeHours*3600000).toISOString():'',freshnessIssue:stale}:{}),excluded:Boolean(excluded.length),score:w.radar&&!relevant?0:score,matchedTerms:matched,reasons,gaps,qualification:'not_assessed',contactReadiness:'review_required'};
 }
 function isOpportunity(finding={}){
  const a=finding.assessment;
  return a?.relevant===true&&a.meetsThreshold===true&&(!Object.hasOwn(a,'freshUntil')||Date.parse(a.freshUntil)>=Date.now());
 }
 function eventChanges(previous={},event={}){
  const fields=[['title','Title'],['eventDate','Event date'],['publishedAt','Publication date'],['deadline','Deadline'],['reference','Reference'],['sourceUrl','Source'],['access','Source access']];
  const changes=fields.filter(([key])=>(previous[key]||'')!==(event[key]||'')).map(([key,label])=>label+': '+(previous[key]||'Not stated')+' → '+(event[key]||'Not stated'));
  if(JSON.stringify(previous.fields||{})!==JSON.stringify(event.fields||{}))changes.push('Advertised role or notice details changed');
  const parties=v=>(v.subjects||[]).map(s=>[s.kind,s.name,s.role,s.website]);
  if(JSON.stringify(parties(previous))!==JSON.stringify(parties(event)))changes.push('Named parties or their roles changed');
  if(previous.sensitive!==event.sensitive)changes.push('Source sensitivity changed');
  if(!changes.length)changes.push('Published content changed. Review the updated source text.');
  return changes;
 }
 function displayTime(value){if(!value)return '';const date=new Date(/^[0-9-]+ [0-9:]+$/.test(value)?value.replace(' ','T')+'Z':value);return Number.isFinite(date.getTime())?date.toLocaleString():'';}
 function monitorHealth(m={},now=Date.now()){
  const run=m.latestRun,failed=['failed','partial'].includes(run?.status),due=Date.parse(m.nextRunAt),overdue=m.enabled&&!m.archived&&Number.isFinite(due)&&now-due>3600000&&run?.status!=='running';
  const status=m.archived?'Archived':failed?'Check needs attention':overdue?'Scheduled check overdue':run?.status==='running'?'Checking sources':m.enabled?'Scheduled':'Paused';
  return {status,blocked:!m.archived&&(failed||overdue),
   issue:m.archived?'':failed?(runIssue(run.error)||'Some source checks did not finish. Review monitor history and retry. Saved findings are retained.')+(run.status==='partial'?' Coverage is incomplete.':''):overdue?'The scheduled check has not completed. Review monitor history and scheduler status.':'',
   lastSuccess:displayTime(m.lastSuccessfulAt)||'No successful check yet',
   next:m.archived?'Archived — no scheduled checks':!m.enabled?'Paused — no scheduled checks':Number.isFinite(due)&&due<=now?'Due now · awaiting scheduler':displayTime(m.nextRunAt)||'Next scheduler check'};
 }
 const FIELDS=new Set(['firstName','name','buyerName','company','buyerCompany','role','buyerRole','event','eventDate','deadline','reference','caseNumber','tenderId','jobRole','sourceUrl','evidenceUrl','sender','offer','verifiedProject','subjectProject','sellerWebsite','calendly','target','problem','value','proof','difference','approach','meetingValue']);
 function renderMessage(template={},context={}){
  const missing=new Set(),fill=value=>String(value||'').replace(/\{\{([^{}]+)\}\}/g,(literal,key)=>{if(!FIELDS.has(key)||typeof context[key]!=='string'||!context[key].trim()){missing.add(key);return literal;}return context[key];});
  const subject=fill(template.subject),body=fill(template.body);if(!subject.trim())missing.add('subject');if(!body.trim())missing.add('body');if(/[\r\n]/.test(subject))missing.add('subject_single_line');return {subject,body,missingFields:[...missing]};
 }
 function messageStudio(payload={}){
  // Messages owns outreach.messageStudio. An explicitly empty library or
  // deletion must never resurrect a stale Profile-era copy.
  const outreach=payload.outreach?.messageStudio;
  return outreach&&typeof outreach==='object'?outreach:payload.main?.messageStudio||{};
 }
 function runIssue(code){return ({
  strategy_approval_stale:'Strategy changed. Review and activate it, then enable this monitor again.',
  provider_credits_exhausted:'Firecrawl credits are exhausted, and no page could be read without it. Connect Perplexity or add Firecrawl credits in Connections, then run the check again.',
  provider_auth_failed:'Firecrawl rejected its key, and no page could be read without it. Check the key or connect Perplexity in Connections before retrying.',
  provider_rate_limited:'Firecrawl is temporarily rate limited. Wait before running another check.',
  provider_timeout:'The source provider took too long to respond. Saved evidence is retained; try another check later.',
  provider_query_failed:'The source provider could not complete a check. Saved evidence is retained.',
  CUSTOMER_SERVICE_KEY_REQUIRED:'Connect Firecrawl or Perplexity in Connections before running monitoring.',
  monitoring_already_running_or_changed:'A check is already running or its settings changed. Refresh status before starting another.',
  monitoring_configuration_changed:'Settings changed during this check. Refresh status to see the saved configuration.',
  monitoring_category_changed:'This category changed. Review the monitor and its matching rules before enabling it again.',
  monitoring_authorization_revoked:'Monitoring access changed. An owner or researcher must review and enable this monitor.',
  no_active_monitoring_queries:'Choose websites or active signals, save the settings, then enable monitoring.',
  lease_expired:'The previous check was interrupted. Refresh status before retrying.',
  run_deadline_exceeded:'The check reached its time limit. Saved evidence is retained; review history before retrying.',
  request_canceled:'The check was interrupted. Refresh status to see what was saved.',
  monitoring_run_failed:'The check could not finish. Saved evidence is retained; refresh status before retrying.'
 })[code]||'';}
 return Object.freeze({radarEvidenceIssue,radarPreview,radarCycleHours,freshness,PURPOSES,COURT_CONTACT_BASES,courtContactAllowed,normalizeWorkflow,publicUrl,buildPlan,extractEvents,assessEvent,renderMessage,messageStudio,runIssue,isOpportunity,eventChanges,displayTime,monitorHealth});
});
