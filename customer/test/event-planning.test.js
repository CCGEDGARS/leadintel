const test=require('node:test'),assert=require('node:assert/strict');const M=require('../event-campaigns.js');
const event={id:'e',name:'Industry Forum',startDate:'2099-10-10',endDate:'2099-10-12',location:'Berlin',stand:'B2',visitValue:'Discuss custom equipment.',audienceMode:'both',attendValue:'See new manufacturing equipment.',registrationUrl:'https://forum.test/register'};
test('an exhibitor can prepare an honest invitation before its stand number is known',()=>{
 const input={...event,role:'exhibitor',stand:''},saved=M.normalize(JSON.parse(JSON.stringify(M.save({},input)))).campaigns[0];
 assert.equal(saved.stand,'');
 for(const style of Object.keys(M.styles)){
  const draft=M.draft(saved,{sender:'Alex',company:'Seller'},{name:'Robin'},style);
  assert.match(draft.message,/our stand\./);assert.doesNotMatch(draft.message,/B2|undefined|To be confirmed/);
  M.validateDraft(saved,draft,{sender:'Alex'});
 }
});
test('unfinished events save as drafts, preserve planning settings on reload, but cannot activate',()=>{const s=M.save({}, {name:'Future fair',sourceChoice:'discover',targetCount:30,contactsPerCompany:2,researchDepth:'quick'});assert.equal(s.campaigns[0].targetCount,30);assert.equal(M.normalize(JSON.parse(JSON.stringify(s))).campaigns[0].researchDepth,'quick');assert.throws(()=>M.activate(s,s.campaigns[0].id));});
test('event participant and outside audiences produce different source query families',()=>{const inside=M.queries({...event,audienceMode:'participants'},{idealCustomer:'manufacturers'}),outside=M.queries({...event,audienceMode:'outside'},{idealCustomer:'manufacturers',targetMarkets:'Germany'});assert.ok(inside.every(q=>q.audience==='participants'));assert.ok(outside.every(q=>q.audience==='outside'));assert.ok(outside.some(q=>q.query.includes('Germany')));assert.equal(M.queries(event,{}).some(q=>q.audience==='outside'),true);});
test('public company evidence is edition-bound and never confirms a person',()=>{const evidence=[{url:'https://forum.test/2099/exhibitors',text:'Industry Forum 2099-10-10 exhibitors: Buyer Tools',verified:true,checkedAt:'2099-01-01'}];const a=M.deriveAttendance(event,{company:'Buyer Tools',id:'p1'},evidence);assert.equal(a.status,'company');assert.equal(M.deriveAttendance({...event,startDate:'2100-10-10'},{company:'Buyer Tools'},evidence).status,'unknown');assert.equal(M.deriveAttendance(event,{company:'Other'},evidence).status,'unknown');});
test('outside invitation gives reason to attend and registration, without claiming attendance',()=>{const d=M.draft(event,{sender:'Alex',company:'Seller'},{name:'Robin'},'professional','email',{purpose:'invite'});assert.match(d.message,/See new manufacturing equipment/);assert.match(d.message,/https:\/\/forum.test\/register/);assert.doesNotMatch(d.message,/you will be attending|your attendance is confirmed/i);});
test('same-year wrong editions and explicit non-participation never become attendance facts',()=>{for(const e of [{text:'Industry Forum 2099-03-01 exhibitors: Buyer Tools',eventStartDate:'2099-03-01'},{text:'Buyer Tools is not an exhibitor at Industry Forum 2099-10-10'}])assert.equal(M.deriveAttendance(event,{company:'Buyer Tools'},[{...e,url:'https://forum.test/list',verified:true,checkedAt:'2099-01-01'}]).status,'unknown');});
test('website analysis preserves historical evidence and resolves safe participant links',()=>{
 const s=M.websiteSuggestions('https://forum.test/2025/',{data:{metadata:{title:'Partner Forum'},markdown:'# Partner Forum\n2025-03-01\n[Exhibitors](exhibitors)\n[Speakers](javascript:bad)'}},'2026-11-01');
 assert.equal(s.name,'Partner Forum');assert.equal(s.startDate,undefined);assert.equal(s.sourceUrls,'https://forum.test/2025/exhibitors');assert.match(s.websiteEvidence,/2025-03-01/);
 const saved=M.normalize(JSON.parse(JSON.stringify(M.save({},s))));assert.equal(saved.campaigns[0].websiteEvidence,s.websiteEvidence);assert.equal(M.deriveAttendance(event,{company:'Partner Forum'},[]).status,'unknown');
});
test('website analysis leaves ambiguous dates for review and rejects unreadable sources',()=>{
 assert.throws(()=>M.websiteSuggestions('http://forum.test',{}),/HTTPS/);assert.throws(()=>M.websiteSuggestions('https://forum.test',{}),/No readable/);
 assert.equal(M.websiteSuggestions('https://forum.test',{markdown:'# Forum\n2099-01-01 and 2099-01-02'},'2026-11-01').startDate,undefined);
});
test('official event website reaches participant research; country research retains workspace industry',()=>{
 const q=M.queries({...event,website:'https://event.test',exhibitorUrl:'',country:'France'},{idealCustomer:'software consultancies'});
 assert.equal(q[0].sourceUrl,'https://event.test/');assert.match(q[0].query,/site:event.test/);
 const outside=q.find(x=>x.audience==='outside');assert.equal(outside.market,'France');assert.match(outside.query,/software consultancies/);assert.doesNotMatch(outside.query,/manufacturers/);
});

test('website suggestions extract explicitly labelled location and future date, never news dates',()=>{
 const a=M.websiteSuggestions('https://forum.test',{markdown:'# Forum\nCountry: Latvia\nCity: Riga\nVenue: Hall A\nEvent date: 2099-01-01'});assert.equal(a.country,'Latvia');assert.equal(a.location,'Riga');assert.equal(a.venue,'Hall A');assert.equal(a.startDate,'2099-01-01');
 assert.equal(M.websiteSuggestions('https://forum.test',{markdown:'# Forum\nNews published 2099-01-01'}).startDate,undefined);
});

test('all five event styles are distinct, saved and source-safe without changing the core masters',()=>{
 assert.deepEqual(Object.keys(M.styles),['professional','curiosity','friendly','brutal','storyselling']);
 const drafts=Object.keys(M.styles).map(style=>{const c={...event,invitationStyle:style};const stored=M.normalize(JSON.parse(JSON.stringify(M.save({},c)))).campaigns[0];assert.equal(stored.invitationStyle,style);const d=M.draft(stored,{sender:'Alex',company:'Seller'},{name:'Robin'},style,'email',{purpose:'invite'});M.validateDraft(stored,d,{sender:'Alex'});assert.doesNotMatch(d.message,/you will be attending|your attendance is confirmed|we helped|saved \d/i);return d;});
 assert.equal(new Set(drafts.map(d=>d.message)).size,5);assert.match(drafts[3].message,/AI/);assert.match(drafts[4].message,/imagine|If/i);
 assert.equal(M.normalizeCampaign({invitationStyle:'untrusted'}).invitationStyle,'professional');
});
test('saving unchanged event details preserves the revision and existing message authority',()=>{let s=M.save({},event);const before=s.campaigns[0];s=M.save(s,before);assert.equal(s.campaigns[0].revision,before.revision);s=M.save(s,{...before,invitationStyle:'friendly'});assert.equal(s.campaigns[0].revision,before.revision+1);});
test('invitation edits do not invalidate company research; audience, event edition and roles still do',()=>{
 const before=M.researchContext(event);for(const patch of [{revision:99},{invitationStyle:'brutal'},{stand:'C3',visitValue:'A revised reason to meet.'}])assert.deepEqual(M.researchContext({...event,...patch}),before);
 for(const patch of [{roles:'CFO'},{startDate:'2100-10-10'},{audience:'Software companies'}])assert.notDeepEqual(M.researchContext({...event,...patch}),before);
 const source=require('node:fs').readFileSync(require.resolve('../discovery-ui.js'),'utf8'),code=source.match(/function sameStrategyFingerprint\(previous,current\)\{[^\n]+\}/)[0],scope={window:{LeadIntelEventCampaigns:M},canonicalDomain:x=>x};require('node:vm').runInNewContext(code,scope);const old=JSON.stringify({website:'seller.test',eventCampaign:event});assert.equal(scope.sameStrategyFingerprint(old,JSON.stringify({website:'seller.test',eventCampaign:M.researchContext({...event,revision:99,invitationStyle:'friendly'})})),true);assert.equal(scope.sameStrategyFingerprint(old,JSON.stringify({website:'seller.test',eventCampaign:M.researchContext({...event,roles:'CFO'})})),false);
});
test('CRM restore uses the same semantic event comparison and retains real research context guards',()=>{
 const CRM=require('../crm-engine.js'),source=require('node:fs').readFileSync(require.resolve('../discovery-ui.js'),'utf8'),code=source.match(/function sameStrategyFingerprint\(previous,current\)\{[^\n]+\}/)[0],scope={window:{LeadIntelEventCampaigns:M},canonicalDomain:x=>x};require('node:vm').runInNewContext(code,scope);const previous=JSON.stringify({eventCampaign:event}),detail={company:{id:'co',workspace_id:'w',normalized_domain:'buyer.test'},intelligence:{research_snapshot:{companyResearch:{version:1,domain:'buyer.test',strategyFingerprint:previous,needsRecheck:false}}}},options={workspaceId:'w',sameStrategyFingerprint:scope.sameStrategyFingerprint};
 const restored=CRM.restoreCompanyResearch({domain:'buyer.test'},detail,{...options,strategyFingerprint:JSON.stringify({eventCampaign:M.researchContext({...event,invitationStyle:'friendly',revision:8})})});assert.equal(restored.needsRecheck,false);assert.equal(CRM.restoreCompanyResearch({domain:'buyer.test'},detail,{...options,strategyFingerprint:JSON.stringify({eventCampaign:M.researchContext({...event,roles:'CFO'})})}).needsRecheck,true);assert.equal(CRM.restoreCompanyResearch({domain:'buyer.test'},detail,{...options,workspaceId:'other'}),null);
});

test('website analysis reads a written edition range, its city and the short event name as a real fair page prints them',()=>{
 // Reduced copy of bau-muenchen.com/en/ as read on 23 Dec 2026 (markdown, main content): slogan as page title, other editions and a news date below.
 const page="# BAU — World's Leading Trade Fair for Architecture, Materials, Systems\n\n## January 11–15, 2027 in Munich\n\n[Stand & ParticipationFor exhibitors](https://bau-muenchen.com/en/trade-fair/exhibitors/overview/)\n\nNovember 3–5, 2027 Shanghai\n\nBAU China 2027\n\nApril 24–26, 2028 Cologne\n\nDECEMBER 9, 2026\n\nFrom January 11 to 15, the global construction industry will gather in Munich";
 const s=M.websiteSuggestions('https://bau-muenchen.com/en/',{data:{markdown:page,metadata:{title:"World's Leading Trade Fair for Architecture, Materials"}}},'2026-12-23');
 assert.equal(s.name,'BAU');assert.equal(s.startDate,'2027-01-11');assert.equal(s.endDate,'2027-01-15');assert.equal(s.location,'Munich');
 assert.deepEqual(M.invitationGaps({...s,role:'exhibitor'}),['visitValue']);
 const two=M.websiteSuggestions('https://fair.test',{markdown:'# Fair\n## 31 January – 3 February 2027 in Cologne'},'2026-12-23');assert.equal(two.startDate,'2027-01-31');assert.equal(two.endDate,'2027-02-03');assert.equal(two.location,'Cologne');
 assert.equal(M.websiteSuggestions('https://fair.test',{markdown:'# Fair\n11–15 January 2027'},'2026-12-23').endDate,'2027-01-15');
});
test('written dates stay for manual review when the page does not single out one future edition',()=>{
 const none=md=>{const s=M.websiteSuggestions('https://fair.test',{markdown:md},'2026-12-23');assert.equal(s.startDate,undefined,md);assert.equal(s.endDate,undefined,md);assert.equal(s.location,undefined,md);};
 none('# Fair\n## January 11–15, 2026 in Munich');none('# Fair\nJune 2nd, 2027\nNews 5 July 2027');none('# Fair\n## 11–15 January 2027\n## 3–5 November 2027');none('# Fair\n31 February 2027');
 const labelled=M.websiteSuggestions('https://fair.test',{markdown:'# Fair\nCity: Riga\nEvent date: 2099-01-01\n## 11–15 January 2027 in Munich'},'2026-12-23');assert.equal(labelled.startDate,'2099-01-01');assert.equal(labelled.location,'Riga');
 assert.equal(M.websiteSuggestions('https://fair.test',{markdown:'# Partner Forum — Riga edition',metadata:{title:'Partner Forum — Riga edition'}}).name,'Partner Forum — Riga edition');
});

// Whole-page title, headings and exhibitor-related links of two fair home pages as read on 23 Dec 2026, in the
// [label](address) shape the app's page reader prints. Reconstructed from those parts, not byte copies.
const fairHome=name=>require('node:fs').readFileSync(require('node:path').join(__dirname,'fixtures','fair-home-'+name+'-2026-12-23.md'),'utf8');
test('website analysis keeps participant lists and drops pages written for exhibitors (two real fair home pages)',()=>{
 const bau=M.websiteSuggestions('https://bau-muenchen.com/en/',{data:{markdown:fairHome('bau'),metadata:{title:"World's Leading Trade Fair for Architecture, Materials"}}},'2026-12-23');
 assert.deepEqual(bau.sourceUrls.split('\n'),['https://bau-muenchen.com/en/trade-fair/exhibitor-directory/exhibitors-brands/','https://bau-muenchen.com/en/trade-fair/exhibitor-directory/exhibition-sectors/','https://exhibitors.bau-muenchen.com/en/exhibitors-and-products/exhibitors-brand-names-search/exhibitorFulltextlist/Exhibitors/']);
 assert.equal(bau.name,'BAU');assert.equal(bau.startDate,'2027-01-11');assert.equal(bau.location,'Munich');
 const ism=M.websiteSuggestions('https://www.ism-cologne.com/',{data:{markdown:fairHome('ism'),metadata:{title:'Snacks und Sweets | ISM'}}},'2026-12-23');
 assert.deepEqual(ism.sourceUrls.split('\n'),['https://www.ism-cologne.com/ism-cologne-exhibitors/list-of-exhibitors/','https://www.ism-cologne.com/ism-cologne-exhibitors/']);
 // The edition as the organiser prints it, not the city tour "on 1 and 2 February 2027" in running text.
 assert.equal(ism.startDate,'2027-01-31');assert.equal(ism.endDate,'2027-02-03');
});
test('participant links: titles are read, speaker and sponsor lists stay, calls and applications go; one search per website',()=>{
 const s=M.websiteSuggestions('https://forum.test/',{markdown:'# Forum\n[Speakers](/speakers "All speakers")\n[Call for speakers](/call-for-speakers)\n[Become a sponsor](/sponsors/become)\n[Sponsors](/sponsors)\n[Exhibitor login](/portal)\n[Companies](/exhibitor-directory?letter=a)\n[Companies](/exhibitor-directory?letter=b)'});
 assert.deepEqual(s.sourceUrls.split('\n'),['https://forum.test/exhibitor-directory','https://forum.test/speakers','https://forum.test/sponsors']);
 assert.equal(M.websiteSuggestions('https://forum.test/',{markdown:'# Forum\n[Companies](/exhibitor-list?year=2099)'}).sourceUrls,'https://forum.test/exhibitor-list?year=2099');
 const q=M.queries({...event,website:'https://event.test',exhibitorUrl:'',sourceUrls:'https://event.test/exhibitor-list\nhttps://event.test/speakers\nhttps://lists.other.test/exhibitors'},{}).filter(x=>/^site:/.test(x.query));
 assert.deepEqual(q.map(x=>x.query.split(' ')[0]),['site:event.test','site:lists.other.test']);
});
test('numeric date ranges are read; a lone day in running text or a version-like number is not an edition',()=>{
 const dates=md=>{const s=M.websiteSuggestions('https://fair.test',{markdown:md},'2026-12-23');return [s.startDate,s.endDate];};
 assert.deepEqual(dates('# Fair\n11.-15.01.2027'),['2027-01-11','2027-01-15']);assert.deepEqual(dates('# Fair\n31.01.-03.02.2027'),['2027-01-31','2027-02-03']);
 assert.deepEqual(dates('# Fair\nNews of 5 March 2027'),[undefined,undefined]);assert.deepEqual(dates('# Fair\nv1.2.-3.4.2027'),[undefined,undefined]);assert.deepEqual(dates('# Fair\n## 5 March 2027'),['2027-03-05','2027-03-05']);
});
