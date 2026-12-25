(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.LeadIntelEventCampaigns=api;})(typeof globalThis==='object'?globalThis:this,function(){
 'use strict';
 const styles=Object.freeze({professional:'Professional',curiosity:'NLP',friendly:'Friendly',brutal:'Brutal Honesty',storyselling:'Storyselling'});
 const stages=Object.freeze(['Event details','Companies & decision-makers','Messages','Delivery']);
 const fields={name:120,website:2048,websiteEvidence:12000,startDate:10,endDate:10,location:160,stand:80,meetingPoint:160,audience:400,objective:400,roles:240,visitValue:600,availability:240,bookingUrl:2048,exhibitorUrl:2048,sourceUrls:12000,country:100,venue:160,attendValue:600,registrationUrl:2048,admissionCost:160,guestPass:240,timezone:80,meetingDuration:40};
 const copy=x=>JSON.parse(JSON.stringify(x)),text=(x,n=2048)=>typeof x==='string'?x.trim().slice(0,n):'';
 function url(x){if(!x)return '';try{const u=new URL(x);return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';}catch{return '';}}
 function normalizeCampaign(x={}){x=x&&typeof x==='object'?x:{};const c={id:text(x.id,100),revision:Math.max(1,Number(x.revision)||1),role:x.role==='visitor'?'visitor':'exhibitor',archived:Boolean(x.archived)};for(const [k,n] of Object.entries(fields))c[k]=text(x[k],n);c.invitationStyle=Object.hasOwn(styles,x.invitationStyle)?x.invitationStyle:'professional';c.audienceMode=['participants','outside','both'].includes(x.audienceMode)?x.audienceMode:'both';c.sourceChoice=['provided','discover','mixed'].includes(x.sourceChoice)?x.sourceChoice:'provided';c.targetCount=Math.max(1,Math.min(50,Number(x.targetCount)||10));c.contactsPerCompany=Math.max(1,Math.min(4,Number(x.contactsPerCompany)||1));c.researchDepth=['quick','basic','deep'].includes(x.researchDepth)?x.researchDepth:'basic';return c;}
 function researchContext(input){if(!input)return null;const c=normalizeCampaign(input);return Object.fromEntries(['id','name','website','startDate','endDate','location','country','audience','roles','audienceMode','exhibitorUrl','sourceUrls'].map(key=>[key,c[key]]));}
 function normalize(x={}){x=x&&typeof x==='object'?x:{};const campaigns=(Array.isArray(x.campaigns)?x.campaigns:[]).slice(0,10).map(normalizeCampaign).filter(c=>c.id);const activeId=campaigns.some(c=>c.id===x.activeId&&!c.archived)?x.activeId:'';return {version:1,activeId,campaigns};}
 function active(x){const s=normalize(x);return s.campaigns.find(c=>c.id===s.activeId)||null;}
 // Plain-language names for every field a person can be asked to fix. Shared by
 // the Profile setup, the campaign writer and the server, so no raw field key
 // (visitValue, meetingPoint …) ever reaches the user.
 const fieldLabels=Object.freeze({name:'Event name',website:'Event website',startDate:'Start date',endDate:'End date',location:'City',stand:'Stand number',meetingPoint:'Meeting point',visitValue:'Why should they meet you?',bookingUrl:'Booking link',exhibitorUrl:'Participant list link',registrationUrl:'Registration link','date order':'End date (it is before the start date)','event has ended':'Event dates (this event has already ended)'});
 const fieldLabel=key=>fieldLabels[key]||key;
 function fail(message,fields){return Object.assign(Error(message),{fields,field:fields[0]});}
 // What an invitation still needs before it can be prepared. Empty = ready.
 function invitationGaps(input){const c=normalizeCampaign(input),gaps=[];for(const k of ['name','startDate','endDate','location','visitValue'])if(!c[k])gaps.push(k);if(c.role==='visitor'&&!c.meetingPoint)gaps.push('meetingPoint');return gaps;}
 function validate(input,today=new Date().toISOString().slice(0,10)){const c=normalizeCampaign(input),errors=invitationGaps(c);for(const k of ['startDate','endDate'])if(c[k]&&(!/^\d{4}-\d{2}-\d{2}$/.test(c[k])||!Number.isFinite(Date.parse(c[k]))||new Date(c[k]).toISOString().slice(0,10)!==c[k]))errors.push(k);if(c.startDate>c.endDate)errors.push('date order');if(c.endDate&&c.endDate<today)errors.push('event has ended');for(const k of ['website','bookingUrl','exhibitorUrl','registrationUrl'])if(c[k]&&!url(c[k]))errors.push(k);if(errors.length){const keys=[...new Set(errors)];throw fail('Complete or correct the event details: '+keys.map(fieldLabel).join(', '),keys);}return c;}
 function validateResearch(input){const c=normalizeCampaign(input);if(!c.name||!c.startDate||!c.endDate)throw Error('Add event name and dates before research');validate({...c,location:c.location||'To be confirmed',visitValue:c.visitValue||'To be completed in Messages',stand:c.stand||'To be confirmed',meetingPoint:c.meetingPoint||'To be confirmed'});return c;}
 function save(state,input){const s=normalize(state),old=s.campaigns.find(c=>c.id===input.id),c=normalizeCampaign({...input,id:input.id||'event-'+Date.now()+'-'+Math.random().toString(36).slice(2,8),revision:old?old.revision+1:1});if(old&&JSON.stringify({...old,revision:0})===JSON.stringify({...c,revision:0}))c.revision=old.revision;if(!c.name)throw fail('Add an event name to save a draft',['name']);for(const k of ['website','bookingUrl','exhibitorUrl','registrationUrl'])if(c[k]&&!url(c[k]))throw fail(fieldLabel(k)+' must be a full https:// link',[k]);let rows=s.campaigns;if(!old&&rows.length>=10){const archived=rows.findIndex(x=>x.archived);if(archived<0)throw Error('Up to 10 events can be saved. Archive an event you no longer need, then save again.');rows=rows.filter((_,i)=>i!==archived);}return {...s,campaigns:old?rows.map(x=>x.id===c.id?c:x):[...rows,c]};}
 function activate(state,id){const s=normalize(state);if(id){const c=s.campaigns.find(x=>x.id===id&&!x.archived);if(!c)throw Error('Choose a saved event');validateResearch(c);}return {...s,activeId:id||''};}
 function archive(state,id){const s=normalize(state);return {...s,activeId:s.activeId===id?'':s.activeId,campaigns:s.campaigns.map(c=>c.id===id?{...c,archived:true}:c)};}
 function normalizeSearchContext(input={}){input=input&&typeof input==='object'?input:{};const name=text(input.name,120),website=url(text(input.website,2048)),year=text(input.year,4);if(input.website&&!website)throw Error('Use a valid HTTPS event website');if(!name&&!website)throw Error('Add an event name or official event website');if(year&&!/^\d{4}$/.test(year))throw Error('Enter the event edition as a four-digit year');return {name,website,year};}
 function quickSearchQueries(input,profile={}){const c=normalizeSearchContext(input),host=c.website?new URL(c.website).hostname:'',eventName=(c.name||host).replace(/["\r\n]/g,' ').trim(),edition=c.year?' '+c.year:'',fit=text(profile.idealCustomer||profile.targetIndustries||profile.priorityOffers,180),market=text(profile.targetMarkets||profile.market,120),roles=text(profile.buyerRoles||profile.decisionMakers,120).replace(/["\r\n]/g,' '),q=[];if(host)q.push({market,query:'site:'+host+' '+(c.name?'"'+eventName+'" ':'')+edition+' exhibitors sponsors participants companies '+fit,audience:'participants',eventSearchContext:true,sourceUrl:c.website});q.push({market,query:'"'+eventName+'"'+edition+' exhibitors sponsors companies '+fit,audience:'participants',eventSearchContext:true,...(c.website?{sourceUrl:c.website}:{})});q.push({market,query:'"'+eventName+'"'+edition+' speakers participants attendees companies '+roles+' '+fit,audience:'people',eventSearchContext:true,...(c.website?{sourceUrl:c.website}:{})});return q;}
 // Which links on an event page lead to its participants. Measured on two fair home pages (23 December 2026): "exhibitor"
 // in a link's words also names the pages written FOR exhibitors (stand booking, application, services, press), which
 // filled six of eight saved links on one site and three of six on the other. A link counts when its words name a list
 // of participants, or its address is an exhibitor list, directory or search; it is dropped when its words or address
 // say it serves exhibitors instead. Filtered or detail copies of one list (same address, different query) become the
 // plain list address once. Lists by address come first. A link may carry a title: [words](address "title").
 const LIST_WORDS=/exhibitor|participant|sponsor|speaker|attendee|aussteller/i,LIST_PATH=/(?:exhibitor|aussteller|participant)[^/]*[-_/](?:list|directory|search|index|verzeichnis|suche)|(?:list|directory|search|index)[-_](?:of[-_])?(?:exhibitor|participant)|exhibitors-and-products|exhibitorfulltextlist/i;
 const NOT_A_LIST=/\b(?:for[- ]exhibitors?|become|becoming|apply|application|applications|anmeldung|registration|register|booking|stand|stands|booth|shop|services?|order|login|log-in|portal|benefits?|why[- ]exhibit|reasons|press|news|faq|contacts?|logistics?|marketing|deadlines?|costs?|prices?|manage|opportunities|call[- ]for|tickets?|media|hall[- ]plan)\b/i;
 function participantListLinks(body,source){const groups=new Map();
  for(const match of body.matchAll(/\[((?:\\.|[^\]\\])+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)){let target;try{target=new URL(match[2],source);}catch{continue;}if(!url(target.href))continue;
   const words=match[1].replace(/\\(.)/g,'$1'),path=decodeURIComponent(target.pathname.replace(/%(?![0-9a-f]{2})/gi,'%25')),byPath=LIST_PATH.test(path);
   if(!(LIST_WORDS.test(words)||byPath)||NOT_A_LIST.test(words)||NOT_A_LIST.test(path.replace(/[\/_]+/g,' ')))continue;
   const key=target.origin+target.pathname,group=groups.get(key)||{key,byPath,variants:new Set()};group.variants.add(target.search);group.byPath=group.byPath||byPath;groups.set(key,group);}
  const pick=group=>{const only=[...group.variants][0];return url(group.variants.size===1?group.key+only:group.key);};
  return [...groups.values()].sort((a,b)=>Number(b.byPath)-Number(a.byPath)).map(pick).filter(Boolean);}
 const MONTHS=['january','february','march','april','may','june','july','august','september','october','november','december'];
 // Written same-month ranges or single days in English, either order: "January 11–15, 2027", "11–15 January 2027", "11 January 2027".
 function writtenDateRanges(body){const month='('+MONTHS.join('|')+')',day='(\\d{1,2})(?:st|nd|rd|th)?',to='(?:\\s*(?:[–—-]|to)\\s*'+day+')?',place='(?:\\s+in\\s+(\\p{Lu}[\\p{L}.\\-]+(?:\\s\\p{Lu}[\\p{L}.\\-]+){0,2}))?\\s*$',out=[];
  const iso=(y,m,d)=>{const v=y+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0');return Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v?v:'';};
  const add=(line,heading,m,from,to)=>{const start=iso(from[2],MONTHS.indexOf(from[0].toLowerCase())+1,from[1]),end=iso(to[2],MONTHS.indexOf(to[0].toLowerCase())+1,to[1]);if(!start||!end||end<start)return;
   out.push({start,end,heading,city:heading?line.slice(m.index+m[0].length).match(new RegExp('^'+place,'u'))?.[1]||'':''});};
  const sep='\\s*(?:[–—-]|to)\\s*',year='(\\d{4})\\b';
  for(const raw of body.split(/\r?\n/)){const heading=/^\s*#{1,3}\s/.test(raw);let line=raw;
   // Ranges across two months first ("31 January – 3 February 2027"); their text is then blanked so the end day is not read again as a one-day event.
   for(const [pattern,pick] of [[new RegExp('\\b'+day+'\\s+'+month+sep+day+'\\s+'+month+',?\\s+'+year,'giu'),m=>[[m[2],m[1],m[5]],[m[4],m[3],m[5]]]],[new RegExp('\\b'+month+'\\s+'+day+sep+month+'\\s+'+day+',?\\s+'+year,'giu'),m=>[[m[1],m[2],m[5]],[m[3],m[4],m[5]]]],
    [new RegExp('\\b'+month+'\\s+'+day+to+',?\\s+'+year,'giu'),m=>[[m[1],m[2],m[4]],[m[1],m[3]||m[2],m[4]]]],[new RegExp('\\b'+day+to+'\\s+'+month+',?\\s+'+year,'giu'),m=>[[m[3],m[1],m[4]],[m[3],m[2]||m[1],m[4]]]]]){
    for(const m of [...line.matchAll(pattern)]){add(line,heading,m,...pick(m));}
    line=line.replace(pattern,x=>' '.repeat(x.length));}}
  // Numeric European ranges, as German organisers print them: "31.01.-03.02.2027", "31.01–03.02.2027", "11.-15.01.2027".
  for(const raw of body.split(/\r?\n/)){const heading=/^\s*#{1,3}\s/.test(raw),d='(\\d{1,2})\\.',mo='(\\d{1,2})\\.?',dash='\\s*[–—-]\\s*';let line=raw;
   const push=(y,m1,d1,m2,d2)=>{const start=iso(y,Number(m1),d1),end=iso(y,Number(m2),d2);if(start&&end&&end>=start)out.push({start,end,heading,city:''});};
   const two=new RegExp('(?<![\\w.])'+d+mo+dash+d+mo+'(\\d{4})(?!\\d)','g'),one=new RegExp('(?<![\\w.])'+d+dash+d+mo+'(\\d{4})(?!\\d)','g');
   for(const m of [...line.matchAll(two)])push(m[5],m[2],m[1],m[4],m[3]);line=line.replace(two,x=>' '.repeat(x.length));
   for(const m of [...line.matchAll(one)])push(m[4],m[3],m[1],m[3],m[2]);}
  return out;}
 function websiteSuggestions(sourceUrl,payload={},today=new Date().toISOString().slice(0,10)){
  const source=url(sourceUrl);if(!source)throw Error('Use a valid HTTPS event website');
  const data=payload.data||payload,body=text(data.markdown||data.content,60000);if(!body)throw Error('No readable event content. Add event details manually or try a participant page.');
  const title=text(data.metadata?.title||body.match(/^#\s+(.+)$/m)?.[1],120),links=[];
  for(const link of participantListLinks(body,source))links.push(link);
  const dates=[...new Set(body.match(/\b\d{4}-\d{2}-\d{2}\b/g)||[])].filter(d=>Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d);
  const suggestions={name:title,sourceUrls:links.slice(0,8).join('\n')};
  for(const key of ['country','city','venue']){const match=body.match(new RegExp('^\\s*(?:\\*\\*)?'+key+'(?:\\*\\*)?\\s*:\\s*(.+)$','im'));if(match)suggestions[key==='city'?'location':key]=text(match[1],key==='country'?100:160);}

  // Multiple dates may describe news or earlier editions: require manual review.
  if(dates.length===1&&dates[0]>=today&&new RegExp('^(?:event date|date)\\s*:\\s*'+dates[0]+'\\s*$','im').test(body))suggestions.startDate=suggestions.endDate=dates[0];
  // Fair sites print the edition as a written range ("January 11–15, 2027 in Munich"). Suggest it only when exactly one
  // future range stands in a heading, or the page has no dated heading and prints exactly one future range of several days. A single
  // day in running text is a side event or a news date ("a city tour on 1 and 2 February 2027"), never the edition.
  if(!suggestions.startDate){const all=writtenDateRanges(body).filter(r=>r.start>=today),inHeadings=all.filter(r=>r.heading),key=r=>r.start+'/'+r.end,one=list=>new Set(list.map(key)).size===1?list[0]:null,range=one(inHeadings)||(inHeadings.length?null:one(all.filter(r=>r.end>r.start)));
   if(range){suggestions.startDate=range.start;suggestions.endDate=range.end;if(!suggestions.location&&range.city)suggestions.location=text(range.city,160);}}
  // A page title that only repeats the slogan loses the event's own name: "# BAU — World's Leading Trade Fair …".
  const heading=body.match(/^#\s+(.+)$/m)?.[1]||'',split=heading.match(/^(.{2,40}?)\s+[—–|]\s+(.+)$/);
  if(split&&title&&!title.toLowerCase().includes(split[1].trim().toLowerCase())&&split[2].toLowerCase().startsWith(title.toLowerCase().replace(/[.…]+$/,'')))suggestions.name=text(split[1],120);
  return {...suggestions,websiteEvidence:('Source: '+source+'\nChecked: '+new Date().toISOString()+'\nExtracted page text (attendance unverified):\n'+body).slice(0,12000)};
 }
 function attendance(c,buyer={},evidence={}){
  const known=evidence&&typeof evidence==='object'?evidence:{};
  const sourceUrl=url(known.sourceUrl),excerpt=text(known.excerpt,1600),personId=text(buyer.id||buyer.personId),edition=known.campaignId===c.id&&known.eventStartDate===c.startDate;
  const proven=edition&&sourceUrl&&excerpt&&/^\d{4}-\d{2}-\d{2}$/.test(known.checkedAt||'')&&known.reviewed===true;
  const status=proven&&known.status==='confirmed'&&personId&&known.personId===personId?'confirmed':proven&&known.status==='company'?'company':'unknown';
  return {status,...(status==='unknown'?{}:{sourceUrl,excerpt,checkedAt:known.checkedAt,campaignId:c.id,eventStartDate:c.startDate,personId:status==='confirmed'?personId:''})};
 }
 function queries(c,profile={}){
  c=validateResearch(c);const fit=text(profile.idealCustomer||profile.targetIndustries||profile.priorityOffers,180),name=c.name.replace(/"/g,''),edition=c.startDate.slice(0,4),market=c.country||profile.targetMarkets||'',q=[];
  if(c.audienceMode!=='outside'){
   q.push({market,query:(url(c.exhibitorUrl||c.website)?'site:'+new URL(c.exhibitorUrl||c.website).hostname+' ':'')+'"'+name+'" '+edition+' exhibitors companies '+fit,eventCampaignId:c.id,audience:'participants',...(url(c.exhibitorUrl||c.website)?{sourceUrl:url(c.exhibitorUrl||c.website)}:{})});
   // One search per website: the search is by host, so several participant links on one host asked the same question again.
   const hosts=new Set(url(c.exhibitorUrl||c.website)?[new URL(c.exhibitorUrl||c.website).hostname]:[]);
   for(const raw of c.sourceUrls.split(/\n/).filter(Boolean).slice(0,8)){const safe=url(raw.trim());if(!safe||hosts.has(new URL(safe).hostname))continue;hosts.add(new URL(safe).hostname);q.push({market,query:'site:'+new URL(safe).hostname+' "'+name+'" '+edition+' exhibitors '+fit,eventCampaignId:c.id,audience:'participants',sourceUrl:safe});}
   q.push({market,query:'"'+name+'" '+edition+' speakers attendees '+text(c.roles,120).replace(/"/g,''),eventCampaignId:c.id,audience:'participants'});
  }
  if(c.audienceMode!=='participants')q.push({market,query:fit+' '+market+' '+text(profile.priorityOffers||c.objective,180)+' business partners',eventCampaignId:c.id,audience:'outside'});
  return q;
 }
 function deriveAttendance(c,buyer={},evidence=[]){
  const company=text(buyer.company||buyer.company_name||buyer.companyName,180).toLowerCase();if(!company)return {status:'unknown'};
  const name=c.name.toLowerCase(),escape=x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  for(const e of evidence){const excerpt=text(e.text||e.excerpt||e.quote||e.summary||e.title,4000),lower=excerpt.toLowerCase(),sourceUrl=url(e.url||e.sourceUrl);
   if(e.eventStartDate&&e.eventStartDate!==c.startDate)continue;
   const edition=e.eventStartDate===c.startDate||lower.includes(c.startDate);
   const positive=new RegExp('(?:exhibitors?|participants?|sponsors?|speakers?)[\\s\\S]{0,160}'+escape(company)+'|'+escape(company)+'[\\s\\S]{0,160}(?:will exhibit|is (?:an? )?(?:exhibitor|participant|sponsor|speaker)|exhibiting)').test(lower);
   if(/not (?:an? )?(?:exhibitor|participant|sponsor|speaker|attending)|will not (?:attend|participate)|withdrawn|cancelled|canceled/.test(lower))continue;
   const checkedAt=String(e.verifiedAt||e.checkedAt||'').slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(checkedAt))continue;
   if(sourceUrl&&(e.verified===true||e.verification==='source_verified'||Boolean(e.verifiedAt))&&edition&&lower.includes(name)&&positive)return {status:'company',sourceUrl,excerpt:excerpt.slice(0,1600),checkedAt,campaignId:c.id,eventStartDate:c.startDate,reviewed:true};
  }return {status:'unknown'};
 }
 // Dates as a person writes them: "10 October 2027", "10–12 October 2027",
 // "30 September – 2 October 2027". Invitations used raw ISO ranges before.
 const monthNames=['January','February','March','April','May','June','July','August','September','October','November','December'];
 function eventDates(input){const c=normalizeCampaign(input),parse=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)?{y:+v.slice(0,4),m:+v.slice(5,7)-1,d:+v.slice(8,10)}:null,a=parse(c.startDate),b=parse(c.endDate||c.startDate);if(!a||!b)return [c.startDate,c.endDate].filter(Boolean).join(' – ');const full=x=>x.d+' '+monthNames[x.m]+' '+x.y;if(c.startDate===(c.endDate||c.startDate))return full(a);if(a.y===b.y&&a.m===b.m)return a.d+'–'+b.d+' '+monthNames[a.m]+' '+a.y;if(a.y===b.y)return a.d+' '+monthNames[a.m]+' – '+full(b);return full(a)+' – '+full(b);}
 function draft(c,e={},buyer={},style='professional',channel='email',options={}){
  c=validate(c);if(!text(e.sender)||!text(e.company))throw Error('Add sender name and company first');
  const participation=attendance(c,buyer,options.attendance),purpose=options.purpose||'stand';
  if(purpose==='followup'&&!text(options.meetingNotes))throw Error('Record actual meeting notes before writing a post-event follow-up');
  const location=c.role==='exhibitor'?'our stand'+(c.stand?' '+c.stand:''):'a meeting at '+c.meetingPoint;
  const opening=purpose==='followup'?'Thank you for our conversation at '+c.name+'.':purpose==='invite'?`Would attending ${c.name} be useful for your team?`:purpose==='check'?`Will you be attending ${c.name}?`:participation.status==='confirmed'?`Would you be open to meeting at ${c.name}?`:participation.status==='company'?`Your company is listed for ${c.name}. Will you or someone from your team be attending?`:style==='friendly'?`If you’re planning to attend ${c.name}, I’d be delighted to meet you.`:style==='direct'?`Will you be attending ${c.name}?`:`If you’re attending ${c.name}, I’d welcome the opportunity to meet you.`;
  const voice=style==='curiosity'?`What would make a conversation at ${c.name} useful for you?`:style==='friendly'?`I’d be glad to hear what you’re working on and see whether a conversation would be useful.`:style==='brutal'?`This invitation was prepared with AI for ${text(e.sender)}. We haven’t confirmed whether you’ll be attending ${c.name}.`:style==='storyselling'?`If ${c.name} is on your calendar, imagine using a short conversation there to compare your requirements with what ${text(e.company)} can offer.`:'';
  const link=url(c.bookingUrl),action=link?'Choose a suitable time here: '+link:'Would you like to arrange a time? Reply with your availability.';
  const body=`Hi ${text(buyer.firstName||buyer.name?.split(' ')[0])||'there'},\n\n${voice?voice+'\n\n':''}${opening}\n\n${text(e.company)} ${c.role==='exhibitor'?'will be exhibiting at':'will be at'} ${c.name} in ${c.location}, ${eventDates(c)}. ${purpose==='meeting'?'Could we arrange a short conversation at '+location+'?':'You’re invited to '+location+'.'}\n\n${c.visitValue}${purpose==='invite'?'\n\n'+(c.attendValue||'')+(c.registrationUrl?'\nEvent registration: '+c.registrationUrl:'')+(c.admissionCost?'\nAdmission: '+c.admissionCost:'')+(c.guestPass?'\nGuest access: '+c.guestPass:''):''}\n\n${c.availability?'Our availability: '+c.availability+(c.timezone?' ('+c.timezone+')':'')+'\n\n':''}${c.meetingDuration?'Meeting duration: '+c.meetingDuration+'\n\n':''}${action}\n\nBest regards,\n${text(e.sender)}\n${text(e.company)}${text(e.email)?"\n"+text(e.email):""}${text(e.phone)?"\n"+text(e.phone):""}`;
  const subject=c.name.length<=36?'Meet at '+c.name:'An invitation to meet';
  return {subject:channel==='linkedin'?'':subject,message:body,linkedinMessage:body,style,language:'en',purpose,attendance:participation};
 }
 function stageDraft(item,preview){
  const next=copy(item),info=next.messageStudioDraft||{};
  if(!info.eventSnapshot){const saved=copy(info);delete saved.businessDraftSnapshot;delete saved.eventWritingDrafts;info.businessDraftSnapshot={drafts:copy(next.drafts||{}),messageStudioDraft:saved,...Object.fromEntries(['campaignScenario','localizationStatus','localizationProvenance','localizationApprovalBlocked','localizationMessage'].map(k=>[k,next[k]??null]))};}
  const drafts=(info.eventWritingDrafts||[]).filter(row=>row.campaign.id!==preview.campaign.id);info.eventWritingDrafts=[...drafts.slice(-9),copy({campaign:preview.campaign,draft:preview.draft,attendance:preview.attendance||null,purpose:preview.purpose||preview.draft.purpose||'stand'})];next.messageStudioDraft=info;return next;
 }
 function restoreBusinessDraft(item){const next=copy(item),info=next.messageStudioDraft||{},saved=info.businessDraftSnapshot;if(!saved)return null;Object.assign(next,copy(saved));next.messageStudioDraft={...next.messageStudioDraft,eventWritingDrafts:copy(info.eventWritingDrafts||[])};return next;}
 function validateDraft(c,d,e={},channel='email'){c=validate(c);if(typeof d.message!=='string'||!d.message.trim()||d.message.length>(channel==='linkedin'?3000:12000)||/\{\{|\}\}|\[(?:Calendly|reference link)/i.test(d.message))throw Error('Complete the event invitation before approval');if(channel!=='linkedin'&&(!d.subject?.trim()||Array.from(d.subject).length>60||/[\r\n]|https?:\/\/|<[^>]*>|^[\[{]|^(?:subject|error|exception|undefined|null|traceback)(?:\s*[:{]|\s*$)/i.test(d.subject)))throw Error('Use a clean subject of at most 60 characters');for(const required of [c.name,c.location,c.role==='exhibitor'?c.stand:c.meetingPoint,e.sender])if(required&&!d.message.includes(required))throw Error('Invitation must retain the event, dates, meeting location and sender');if(!d.message.includes(eventDates(c))&&!(d.message.includes(c.startDate)&&d.message.includes(c.endDate)))throw Error('Invitation must retain the event, dates, meeting location and sender');if(/(?:I (?:see|know) you(?:’|'| a)re attending|your attendance is confirmed|you will be attending|look forward to seeing you at)/i.test(d.message))throw Error('The recipient’s attendance is not confirmed; use a conditional invitation');return d;}
 // Trade-fair exhibitor directories as a company source (owner request 23 Dec 2026, after reading a national export
 // agency's stand pages: its exporters meet buyers at fairs, and the fair's own exhibitor list is where those companies
 // are printed). Measured the same day on two fairs run on one organiser's site software: with a country code in the
 // address, one page read returns that country's exhibitors, twenty to a page, each as a link to the fair's own page
 // for the exhibitor. Nothing here knows a fair by name or an industry: the directory address is the participant link
 // the seller saved on the event, and the country is the event's own country field.
 const DIRECTORY_PATH=/^\/[a-z0-9-]+-(?:exhibitors\/list-of-exhibitors|aussteller\/ausstellerverzeichnis)\/?$/i,EXHIBITOR_PATH=/^\/(?:exhibitor|aussteller)\/[^/]+\/?$/i,DIRECTORY_PAGE_SIZE=20;
 const httpsUrl=value=>{try{const parsed=new URL(String(value||''));return parsed.protocol==='https:'&&!parsed.username&&!parsed.password?parsed:null;}catch{return null;}};
 let regionCodes=null;
 // Two-letter country code for a country written in English (the form the market fields use), or '' when unknown.
 function countryCode(name){
  const value=String(name||'').trim();if(/^[A-Za-z]{2}$/.test(value))return value.toUpperCase()==='UK'?'GB':value.toUpperCase();
  if(/^(?:the\s+)?(?:U\.?S\.?A?\.?|United States of America)$/i.test(value))return 'US';
  if(!value||typeof Intl!=='object'||typeof Intl.DisplayNames!=='function')return '';
  if(!regionCodes){regionCodes=new Map();const names=new Intl.DisplayNames(['en'],{type:'region'});for(let a=65;a<=90;a++)for(let b=65;b<=90;b++){const code=String.fromCharCode(a,b);let label='';try{label=Intl.getCanonicalLocales('und-'+code)[0]==='und-'+code?names.of(code)||'':'';}catch{label='';}if(label&&label!==code&&!/^unknown region$/i.test(label)&&!regionCodes.has(label.toLowerCase()))regionCodes.set(label.toLowerCase(),code);}}
  return regionCodes.get(value.toLowerCase())||'';
 }
 // A directory that can be filtered by country, or '' when the address has another shape (then the caller keeps its
 // ordinary search and says the directory was not read, never an empty participant list presented as complete).
 function fairDirectoryCountryUrl(directoryUrl,code,start=0){
  const parsed=httpsUrl(directoryUrl),country=String(code||'').trim().toUpperCase();
  if(!parsed||!DIRECTORY_PATH.test(parsed.pathname)||!/^[A-Z]{2}$/.test(country)||!Number.isInteger(start)||start<0||start%DIRECTORY_PAGE_SIZE)return '';
  return parsed.origin+parsed.pathname.replace(/\/?$/,'/')+'?route=aussteller/blaettern&&start='+start+'&paginatevalues='+encodeURIComponent(JSON.stringify({stichwort:'',suchart:'alle',land:country}));
 }
 // Links printed in a page's text, as {url,text}. The app's page reader returns text, so names come from there.
 function fairDirectoryPageLinks(markdown){const links=[];for(const match of String(markdown||'').matchAll(/\[((?:\\.|[^\]\\])+)\]\((https:\/\/[^\s)]+)(?:\s+"[^"]*")?\)/g))links.push({url:match[2],text:match[1].replace(/\\([^\n])/g,'$1').replace(/\\$/gm,'')});return links;}
 // Exhibitors printed on one directory page: the fair's own exhibitor pages only, each once, named as the fair names it.
 // `more` says a full page came back, so the next page may hold more; it is never a claim that the list is complete.
 function fairDirectoryExhibitors(pageUrl,links){
  const page=httpsUrl(pageUrl),found=[],seen=new Set();
  if(!page||!Array.isArray(links))return {exhibitors:found,more:false,nextStart:0};
  for(const link of links){
   const target=httpsUrl(link?.url),name=String(link?.text||'').split(/\r?\n/).map(line=>line.replace(/\s+/g,' ').replace(/^[*_\s]+|[*_\s]+$/g,'')).find(Boolean)||'';
   if(!target||target.origin!==page.origin||!EXHIBITOR_PATH.test(target.pathname)||target.search||seen.has(target.pathname))continue;
   if(name.length<2||name.length>160||!/\p{L}/u.test(name)||/^(?:details?|more|mehr|weiter|read more|zum aussteller)$/i.test(name))continue;
   seen.add(target.pathname);found.push({name,sourceUrl:target.origin+target.pathname});
  }
  return {exhibitors:found,more:found.length>=DIRECTORY_PAGE_SIZE,nextStart:(Number(page.searchParams.get('start'))||0)+DIRECTORY_PAGE_SIZE};
 }
 // The event's participant links that are such directories, with the first page address for the event's country.
 function participantDirectories(input,limit=2){
  const c=normalizeCampaign(input),code=countryCode(c.country),seen=new Set(),found=[];
  if(c.audienceMode==='outside'||!code)return found;
  for(const raw of [c.exhibitorUrl,...String(c.sourceUrls||'').split(/\n/)]){const directoryUrl=String(raw||'').trim(),pageUrl=fairDirectoryCountryUrl(directoryUrl,code);if(!pageUrl||seen.has(pageUrl))continue;seen.add(pageUrl);found.push({directoryUrl,countryCode:code,pageUrl});if(found.length>=limit)break;}
  return found;
 }
 // Exhibitor lists that print each company with its own website, on one page of any address shape. Measured on a US show's
 // list on 25 December 2026: 185 companies, none read before this, because only the directory address above was known.
 const SOCIAL_HOST=/(?:^|\.)(?:facebook|instagram|linkedin|twitter|x|youtube|youtu|vimeo|tiktok|pinterest|threads|flickr|google|goo|bit|linktr)\.(?:com|be|net|gl|ly|ee)$/i,WEBSITE_LABEL=/^(?:(?:visit|company|official)\s+)?(?:our\s+)?(?:web\s?site|home\s?page|web)$/i,PRINTED_LIST_MINIMUM=5;
 const FIT_STOP=new Set('company companies business businesses customer customers client clients with that from their them they other others such including based services service solutions solution products product need needs that which where these those have more than into over market markets industry industries'.split(' '));
 const plainHost=value=>String(value||'').toLowerCase().replace(/^www\./,'');
 // The part of a host that one owner registers: "exhibitors.fair.example" and "fair.example" are one site.
 function siteOf(host){const parts=plainHost(host).split('.'),short=parts.length>2&&parts.at(-1).length===2&&parts.at(-2).length<=3;return parts.slice(short?-3:-2).join('.');}
 // One entry runs from a company's name to the next company's name. The name is the nearest link inside the fair's site, else
 // the nearest heading, above a website link. All names on a list are printed the same way, so the most common form is
 // kept and a menu or footer link that happens to stand above an outside address is dropped.
 function printedExhibitors(pageUrl,markdown){
  const page=httpsUrl(pageUrl),rows=[];if(!page)return [];
  const body=String(markdown||'').replace(/!\[[^\]\n]*\]\([^)\n]*\)/g,''),site=siteOf(page.hostname),starts=[];
  let name=null;
  for(const match of body.matchAll(/\[((?:\\.|[^\]\\])+)\]\((https?:\/\/[^\s)]+)(?:\s+"[^"]*")?\)|^#{2,6}\s+(.+)$/gm)){
   const label=(match[1]||match[3]||'').replace(/\\(.)/gs,'$1').replace(/\s+/g,' ').replace(/^[*_\s]+|[*_\s]+$/g,'');
   if(match[3]){if(!name?.link||name.used)name={text:label,index:match.index,form:'heading',link:false};starts.push(name);continue;}
   let target;try{target=new URL(match[2]);}catch{continue;}
   if(siteOf(target.hostname)===site){if(label.length>=2&&label.length<=160&&/\p{L}/u.test(label)&&!/^(?:details?|more|read more|view|map|floor\s?plan|booth\b.*|stand\b.*|hall\b.*)$/i.test(label))name={text:label,index:match.index,form:target.origin+target.pathname.replace(/[^/]+\/?$/,''),link:true};starts.push(name);continue;}
   const host=plainHost(target.hostname),printed=plainHost(label.replace(/^https?:\/\//i,'').split(/[/?#]/)[0]);
   if(!name||name.used||SOCIAL_HOST.test(host)||!(printed===host||WEBSITE_LABEL.test(label)))continue;
   name.used=true;rows.push({name:name.text,website:target.origin,domain:host,index:name.index,form:name.form});
  }
  const forms=new Map();for(const row of rows)forms.set(row.form,(forms.get(row.form)||0)+1);
  const form=[...forms].sort((a,b)=>b[1]-a[1])[0]?.[0],kept=rows.filter(row=>row.form===form),seen=new Set(),found=[];
  if(new Set(kept.map(row=>row.domain)).size<PRINTED_LIST_MINIMUM)return [];
  const ends=starts.filter(start=>start.form===form).map(start=>start.index);
  kept.forEach(row=>{const key=row.domain+'|'+row.name.toLowerCase();if(seen.has(key))return;seen.add(key);
   found.push({name:row.name,website:row.website,domain:row.domain,sourceUrl:page.href,text:body.slice(row.index,Math.min(ends.find(end=>end>row.index)??body.length,row.index+3000)).replace(/\s+/g,' ').trim()});});
  return found;
 }
 // Which printed exhibitors to check first: the seller itself is left out, then companies whose entry prints the event's
 // country, then those whose entry shares words with the wanted customer. An order only; the usual checks decide fit.
 function rankPrintedExhibitors(rows,{country='',wanted='',ownDomain=''}={}){
  const code=countryCode(country),place=code?new Intl.DisplayNames(['en'],{type:'region'}).of(code).toLowerCase():'',own=plainHost(ownDomain);
  const words=[...new Set(String(wanted).toLowerCase().match(/\p{L}{4,}/gu)||[])].filter(word=>!FIT_STOP.has(word)).map(word=>word.replace(/(?:ies|s)$/,''));
  const score=row=>{const entry=row.text.toLowerCase();return (place&&entry.includes(place)?100:0)+Math.min(9,words.filter(word=>entry.includes(word)).length);};
  return (rows||[]).filter(row=>!own||row.domain!==own&&!row.domain.endsWith('.'+own)).map((row,i)=>({row,i,score:score(row)})).sort((a,b)=>b.score-a.score||a.i-b.i).map(item=>item.row);
 }
 // The event's participant links that are not a country-filtered directory but name an exhibitor list.
 function printedListPages(input,limit=2){
  const c=normalizeCampaign(input),found=[];if(c.audienceMode==='outside')return found;
  for(const raw of [c.exhibitorUrl,...String(c.sourceUrls||'').split(/\n/)]){const target=httpsUrl(String(raw||'').trim());
   if(!target||DIRECTORY_PATH.test(target.pathname)||found.includes(target.href)||/\.pdf$/i.test(target.pathname))continue;
   const address=target.hostname+target.pathname;if(!/exhibitor|aussteller|participant/i.test(address)||NOT_A_LIST.test(target.pathname.replace(/[\/_]+/g,' ')))continue;
   found.push(target.href);if(found.length>=limit)break;}
  return found;
 }
 return Object.freeze({countryCode,fairDirectoryCountryUrl,fairDirectoryPageLinks,fairDirectoryExhibitors,participantDirectories,printedExhibitors,rankPrintedExhibitors,printedListPages,styles,stages,eventDates,fieldLabels,fieldLabel,invitationGaps,researchContext,fields,websiteSuggestions,normalizeCampaign,normalize,active,validate,save,activate,archive,queries,normalizeSearchContext,quickSearchQueries,attendance,deriveAttendance,validateResearch,draft,stageDraft,restoreBusinessDraft,validateDraft});
});
