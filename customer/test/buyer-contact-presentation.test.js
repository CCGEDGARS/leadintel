const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{JSDOM}=require('jsdom'),D=require('../discovery-engine.js');
const source=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');
const esc=value=>String(value??'').replace(/[&<>\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function runtime(){
 const person={id:'anna',name:'Anna Smith',title:'Head of Procurement',organization:'Example',publicNameUrl:'https://linkedin.com/in/anna-smith',publicLinkedinUrl:'https://linkedin.com/in/anna-smith',roleReview:{status:'supported',reason:'Official leadership page confirms current role'},contactResearch:{checks:{direct_email:{status:'complete'},gmail:{status:'complete',queryLog:[1,2,3].map(i=>({status:'complete',query:`Gmail business query ${i}`}))}},channels:{company:{status:'complete'},phone:{status:'partial',reason:'Phone request timed out'}}}};
 const candidate={domain:'example.com',company:'Example',buyerSearchMode:'user_selected_qualified',people:[person],peopleStatus:'complete',publicContactStatus:'complete',buyerRoles:['Head of Procurement'],publicResearch:{checkedAt:'2026-10-21T10:00:00Z',officialPages:2,patternSearches:4}};
 const ctx={buyerCardLayouts:new WeakMap(),buyerRecheckLayouts:new WeakSet(),bridge:()=>null,loadMeta:()=>({}),LeadIntelDiscovery:D,canonicalDomain:D.canonicalDomain,esc,emailPatternCandidates:D.rankedEmailGuesses,mainState:()=>({}),enrichmentResults:new Map(),personKey:(_c,p)=>p.id,verifiedBuyerEmail:()=>'',candidateBuyerRoles:c=>c.buyerRoles,crmAuthenticated:()=>true,window:{},selectedBuyerEnrichment:new Set(),buyerCompanyRemovalPending:new Set(),buyerCompanySavePending:new Set(),buyerCompanySaved:()=>false,selectedBuyerKey:(_c,p)=>p.id,linkedInSearchUrl:()=>'',enrichmentResultHtml:()=>'',prospectContactControls:()=>'',buyerResearchProgressHtml:()=>'',buyerQualitySupervisorHtml:()=>'',companyContactDossierHtml:()=>'',buyerProviderStatusHtml:()=>'',buyerResearchAccountabilityHtml:()=>''};
 vm.createContext(ctx);vm.runInContext(source.slice(source.indexOf('function buyerActionIdentity('),source.indexOf('function captureBuyerAction(')),ctx);
 for(const [start,end] of [['function buyerContactRows(','function emailPatternCandidates('],['function buyerQualificationHtml(','function hydratePublishedCompanyEmails('],['function publicResearchOutcome(','function buyerResearchIncomplete('],['function renderSelectedProspects(','function renderPipeline(']])vm.runInContext(source.slice(source.indexOf(start),source.indexOf(end)),ctx);
 return {ctx,person,candidate};
}
function documentFor(html){return new JSDOM(html).window.document;}
function visibleText(element){const copy=element.cloneNode(true);copy.querySelectorAll('details:not([open])').forEach(details=>{const summary=details.querySelector('summary');details.replaceChildren(summary);});return copy.textContent;}
test('saved email and partial phone receipts cannot be hidden by a stale not-searched channel summary',()=>{
 const {ctx,person,candidate}=runtime(),stamp=new Date().toISOString();
 const check=(count,status='complete')=>({status,checkedAt:stamp,attempts:count,queryLog:Array.from({length:count},(_,i)=>({query:'Recorded query '+i,status,searchStatus:status,checkedAt:stamp,sourceReads:[]}))});
 person.contactResearch={checks:{linkedin:check(1),official:check(1),public:check(1),direct_email:check(2),phone:check(1,'partial')},channels:{company:{status:'not_searched'},phone:{status:'not_searched'},gmail:{status:'not_searched'}}};
 const doc=documentFor(ctx.buyerContactRows(person,candidate));
 for(const channel of ['company','phone']){const field=doc.querySelector(`[data-contact-channel="${channel}"]`);assert.equal(field.dataset.contactStatus,'incomplete');assert.match(visibleText(field),/Check incomplete/);assert.doesNotMatch(visibleText(field),/Not checked|Not found/);}
 assert.match(doc.querySelector('[data-contact-channel="company"] details').textContent,/4 .*searches recorded/);
 assert.equal(doc.querySelector('[data-contact-channel="gmail"]').dataset.contactStatus,'not_searched','LinkedIn and work-email queries never impersonate Gmail execution');
});
test('LinkedIn-only research leaves genuinely unstarted email and phone fields unchecked',()=>{
 const {ctx,person,candidate}=runtime();person.contactResearch={checks:{linkedin:{status:'complete',queryLog:[{status:'complete',query:'LinkedIn match'}]}},channels:{company:{status:'not_searched'},phone:{status:'not_searched'}}};
 const doc=documentFor(ctx.buyerContactRows(person,candidate));
 for(const channel of ['company','phone','gmail']){const field=doc.querySelector(`[data-contact-channel="${channel}"]`);assert.equal(field.dataset.contactStatus,'not_searched');assert.match(visibleText(field),/Check incomplete/);}
});
test('a completed current phone receipt repairs its summary while a different identity remains incomplete',()=>{
 const {ctx,person,candidate}=runtime(),stamp=new Date().toISOString(),query=D.buyerResearchQueryPlan(candidate,person).phone[0];
 person.contactResearch={policyVersion:D.BUYER_CONTACT_RESEARCH_POLICY.version,identityKey:D.buyerResearchIdentityKey(candidate,person),checks:{phone:{status:'complete',checkedAt:stamp,queryLog:[{query,status:'complete',searchStatus:'complete',resultCount:0,sourceReads:[],checkedAt:stamp}]}},channels:{phone:{status:'not_searched'}}};
 let doc=documentFor(ctx.buyerContactRows(person,candidate));assert.equal(doc.querySelector('[data-contact-channel="phone"]').dataset.contactStatus,'not_found');
 person.contactResearch.identityKey='different-identity';doc=documentFor(ctx.buyerContactRows(person,candidate));assert.equal(doc.querySelector('[data-contact-channel="phone"]').dataset.contactStatus,'incomplete');
});
test('contact fields expose concise found, not-found and incomplete states with source reasons available on demand',()=>{
 const {ctx,person,candidate}=runtime(),doc=documentFor(ctx.buyerContactRows(person,candidate));
 const linkedin=doc.querySelector('[data-contact-channel="linkedin"]');assert.ok(linkedin,'LinkedIn is a labelled channel');assert.equal(linkedin.dataset.contactStatus,'found');
 assert.equal(linkedin.querySelector('a').href,'https://linkedin.com/in/anna-smith');assert.match(linkedin.querySelector('a').textContent,/View profile/);
 for(const channel of ['company','gmail']){const field=doc.querySelector(`[data-contact-channel="${channel}"]`);assert.equal(field.dataset.contactStatus,'incomplete');assert.match(visibleText(field),/Check incomplete/,'an aggregate flag cannot substitute for current receipts');}
 const phone=doc.querySelector('[data-contact-channel="phone"]');assert.equal(phone.dataset.contactStatus,'incomplete');assert.match(visibleText(phone),/Check incomplete/);assert.doesNotMatch(visibleText(phone),/Phone request timed out/);assert.match(phone.querySelector('details').textContent,/Phone request timed out/);
 assert.equal(doc.querySelectorAll('.buyer-contact-fields > div').length,4);
});
test('unsearched and running channels cannot be mistaken for a completed not-found result',()=>{
 const {ctx,person,candidate}=runtime();person.contactResearch={checks:{gmail:{status:'running'}},channels:{company:{status:'not_searched'},phone:{status:'running'}}};person.publicLinkedinUrl='';
 const doc=documentFor(ctx.buyerContactRows(person,candidate));
 assert.equal(doc.querySelector('[data-contact-channel="company"]').dataset.contactStatus,'not_searched');assert.match(visibleText(doc.querySelector('[data-contact-channel="company"]')),/Check incomplete/);
 for(const key of ['gmail','phone']){const field=doc.querySelector(`[data-contact-channel="${key}"]`);assert.equal(field.dataset.contactStatus,'running');assert.match(visibleText(field),/Check incomplete/);}
 assert.equal(doc.querySelector('[data-contact-channel="linkedin"]').querySelector('a'),null);assert.equal(doc.querySelector('[data-contact-channel="linkedin"]').dataset.contactStatus,'not_searched');
});
test('qualification keeps priority and research status compact while role and authority evidence start collapsed',()=>{
 const {ctx,person,candidate}=runtime(),doc=documentFor(ctx.buyerQualificationHtml(candidate,person));
 assert.equal(doc.body.querySelectorAll(':scope > .buyer-authority,:scope > .buyer-research-status,:scope > .buyer-role-evidence').length,0);
 const details=doc.querySelector('.buyer-qualification');assert.equal(details.open,false);assert.match(details.querySelector('summary').textContent,/Priority/);assert.match(details.querySelector('summary').textContent,/Research/);
 assert.match(details.textContent,/purchasing authority unconfirmed/);assert.match(details.textContent,/Official leadership page confirms current role/);
});
test('company research summary shows incomplete checks and a usable existing resume action above the shortlist',()=>{
 const {ctx,candidate}=runtime(),doc=documentFor(ctx.renderSelectedProspects([candidate]));
 const summary=doc.querySelector('.buyer-public-summary');assert.ok(summary,'one visible company-level research summary');assert.equal(doc.querySelectorAll('.buyer-public-summary').length,1);
 assert.match(summary.textContent,/Public research/);assert.match(summary.textContent,/incomplete|needs checking/i);assert.equal(summary.querySelector('button'),null);
 assert.ok(summary.compareDocumentPosition(doc.querySelector('.buyer-shortlist-group'))&4);
 assert.doesNotMatch(doc.querySelector('.selected-prospect-buyers').innerHTML,/Contact research incomplete\. Review individual contact status before proceeding/);
});
test('saved research summary preserves actual progress and the recorded cancellation gap',()=>{
 const {ctx,candidate}=runtime();candidate.publicResearch.accountability={...D.createBuyerResearchAccountability(),status:'partial',checkedPeople:5,totalPeople:10,officialPages:17,reusedChecks:23,stopReason:'canceled',gaps:['Research canceled','5 retained identities have unfinished checks']};
 const summary=documentFor(ctx.renderSelectedProspects([candidate])).querySelector('.buyer-public-summary');
 assert.match(summary.textContent,/5\/10 buyers fully researched/);assert.match(summary.textContent,/17 official pages read/);assert.match(summary.textContent,/Research canceled/);assert.equal(summary.querySelector('button'),null);
});
test('a selected-buyer batch is labelled so one checked person cannot look like full company coverage',()=>{
 const {ctx,candidate}=runtime();candidate.people.push({...candidate.people[0],id:'bob',name:'Bob Buyer'});candidate.publicResearch.researchScope='selected_buyers';candidate.publicResearch.accountability={...D.createBuyerResearchAccountability(),status:'partial',checkedPeople:1,totalPeople:1};
 const summary=documentFor(ctx.renderSelectedProspects([candidate])).querySelector('.buyer-public-summary');assert.match(summary.textContent,/0 accepted emails across 2 saved buyers · Latest selected-buyer check: 1\/1 buyers fully researched/);
});
test('Resume uses the same current research-coverage decision as its label, retaining completed email checks',()=>{
 for(const coveragePassed of [false,true]){
  const candidate={domain:'example.com',people:[{id:'anna',emailResearch:{status:'complete'}}]};let handler,request;
  const context={$:()=>({addEventListener:(_name,fn)=>{handler=fn;}}),LeadIntelDiscovery:{...D,buyerResearchCoveragePassed:()=>coveragePassed},canonicalDomain:D.canonicalDomain,selectedProspects:()=>[candidate],findPotentialDecisionMakers:(domain,options)=>{request={domain,options};}};
  vm.runInNewContext(source.slice(source.indexOf('function buyerCompanyResearchAction('),source.indexOf('function renderPipeline(')),context);
  vm.runInNewContext(source.slice(source.indexOf('function buyerControlTargetCurrent('),source.indexOf('async function withBuyerControlFocus(')),context);
  vm.runInNewContext(source.split('\n').find(line=>line.includes('$("customer-pipeline")?.addEventListener("click"')),context);
  const button={disabled:false,dataset:{findPublicContacts:'example.com'},hasAttribute:()=>false};handler({target:{closest:()=>button}});assert.equal(request.domain,candidate.domain);assert.equal(request.options.forceResearch,coveragePassed);assert.equal(request.options.resumeExisting,false);assert.equal(request.options.refreshDossier,!coveragePassed);
 }
});

test('research summary uses person and page coverage without turning capped search totals into execution claims',()=>{
 const {ctx,candidate}=runtime();candidate.publicResearch.patternSearches=0;
 let summary=documentFor(ctx.renderSelectedProspects([candidate])).querySelector('.buyer-public-summary');assert.doesNotMatch(summary.textContent,/0 (?:email|public) searches/);
 candidate.publicResearch.patternSearches=37;summary=documentFor(ctx.renderSelectedProspects([candidate])).querySelector('.buyer-public-summary');assert.doesNotMatch(summary.textContent,/(?:email|public) searches/);assert.match(summary.textContent,/official pages read/);
});

test('standalone contact resume starts at contact evidence without claiming to re-identify all people',()=>{
 const {ctx}=runtime();vm.runInContext(source.slice(source.indexOf('function buyerResearchProgressHtml('),source.indexOf('async function findExecutiveBuyer(')),ctx);
 const doc=documentFor(ctx.buyerResearchProgressHtml({peopleStatus:'complete',publicContactStatus:'loading'}));assert.match(doc.querySelector('.buyer-research-progress-head').textContent,/Checking public contact evidence/);assert.equal(doc.querySelector('li.active').textContent.trim(),'5Contact evidence');assert.match(doc.querySelector('.buyer-research-progress-head b').textContent,/Stage 5 of 5/);
 const discovery=documentFor(ctx.buyerResearchProgressHtml({peopleStatus:'loading',publicContactStatus:'loading'}));assert.equal(discovery.querySelector('li.active').textContent.trim(),'1Verify company');
});

test('paid phone error overrides an older completed public search without claiming not found',()=>{
 const {ctx,person,candidate}=runtime();person.contactResearch.channels.phone={status:'complete'};
 person.contactData={version:1,domain:candidate.domain,personId:person.id,identityName:person.name,status:'partial',phone:{status:'error',reason:'Treg usage limit reached.'}};
 const doc=documentFor(ctx.buyerContactRows(person,candidate)),field=doc.querySelector('[data-contact-channel="phone"]');assert.equal(field.dataset.contactStatus,'incomplete');assert.match(field.textContent,/Treg usage limit/);assert.doesNotMatch(visibleText(field),/Not found/);
});
test('retained same-identity paid phone is visible even when CRM contact lacks phone_number',()=>{
 const {ctx,person,candidate}=runtime();person.contactData={version:1,domain:candidate.domain,personId:person.id,identityName:person.name,phone:{status:'provider_listed',number:'+37120000001',source:'Treg'}};
 let doc=documentFor(ctx.buyerContactRows(person,candidate)),field=doc.querySelector('[data-contact-channel="phone"]');assert.match(field.textContent,/\+37120000001/);assert.equal(field.dataset.contactStatus,'found');assert.doesNotMatch(field.textContent,/Provider verified/);
 person.contactData.identityName='Someone Else';doc=documentFor(ctx.buyerContactRows(person,candidate));assert.doesNotMatch(doc.querySelector('[data-contact-channel="phone"]').textContent,/\+37120000001/);
});
test('legacy paid-contact hold cannot look like a completed phone search',()=>{
 const {ctx,person,candidate}=runtime();person.contactResearch.channels.phone={status:'complete'};person.contactVerification={status:'error',checkedAt:'2026-10-28T10:00:00Z',issues:['Treg · error: Additional-services lookup limit reached or approval was revoked']};
 const field=documentFor(ctx.buyerContactRows(person,candidate)).querySelector('[data-contact-channel="phone"]');assert.equal(field.dataset.contactStatus,'incomplete');assert.match(field.textContent,/blocked|needs review/i);assert.doesNotMatch(visibleText(field),/Not found/);
});

test('a retained buyer with a role hold is named beside the shortlist gap without clearing the hold',()=>{
 const {ctx,candidate,person}=runtime();candidate.publicResearch.conflicts=[{person_id:person.id,reason:'Current employer conflict'}];
 const before=JSON.stringify(person),doc=documentFor(ctx.renderSelectedProspects([candidate]));
 assert.match(doc.querySelector('.buyer-retained-holds').textContent,/Anna Smith/);
 assert.match(doc.querySelector('.buyer-other-contacts').textContent,/On hold/);
 assert.equal(JSON.stringify(person),before);
});

 test('company research action preserves the saved job on resume and only forces explicit refresh',async()=>{
  const {ctx,candidate}=runtime();let request;
  ctx.selectedProspects=()=>[candidate];ctx.findPotentialDecisionMakers=async(domain,options)=>{request={domain,options};return true;};
  candidate.buyerResearchJob={id:'saved-paid-job',status:'needs_review',personIds:null};
  const before=JSON.stringify(candidate.people);assert.equal(ctx.buyerCompanyResearchAction(candidate).label,'Resume buyer research');
  await ctx.runBuyerCompanyAction(candidate.domain);assert.equal(request.options.resumeExisting,true);assert.equal(request.options.forceResearch,false);assert.equal(JSON.stringify(candidate.people),before);
  candidate.buyerRolesChanged=true;assert.equal(ctx.buyerCompanyResearchAction(candidate).label,'Refresh buyers');await ctx.runBuyerCompanyAction(candidate.domain);assert.equal(request.options.resumeExisting,false);assert.equal(request.options.forceResearch,true);
  candidate.buyerResearchProgress={connection:'unavailable'};ctx.controlSavedBuyerResearch=async(domain,action)=>{request={domain,action};return true;};assert.equal(ctx.buyerCompanyResearchAction(candidate).label,'Check research status');await ctx.runBuyerCompanyAction(candidate.domain);assert.equal(request.action,'check');
 });
 test('names and matched profiles do not claim completed contact research or email readiness',()=>{
  const {ctx,candidate}=runtime(),doc=documentFor(ctx.renderSelectedProspects([candidate]));
  assert.equal(doc.querySelector('.selected-prospect-actions button').textContent,'Resume buyer research');
  assert.equal(doc.querySelector('.buyer-public-summary button'),null);
  assert.doesNotMatch(doc.body.textContent,/confirmed priority contacts|confirmed contacts ready/);
  assert.match(doc.body.textContent,/Buyers have been found.*mandatory checks are unfinished/);
  assert.match(doc.body.textContent,/Company-wide contact listings do not confirm an email for each buyer/);
 });
 test('empty company starts discovery; fully checked company refreshes instead',()=>{
  const {ctx,candidate}=runtime();candidate.people=[];assert.equal(ctx.buyerCompanyResearchAction(candidate).label,'Find buyers');
  candidate.people=[{id:'saved'}];ctx.LeadIntelDiscovery={...D,buyerResearchCoveragePassed:()=>true};assert.equal(ctx.buyerCompanyResearchAction(candidate).label,'Refresh buyers');
 });

 test('finished research awaiting a better contact outcome refreshes instead of resuming a finished plan',async()=>{
  const {ctx,candidate}=runtime();candidate.buyerResearchJob={id:'saved',status:'needs_review'};candidate.buyerDiscovery={researchIncomplete:true};candidate.buyerResearchProgress={stages:{official:true,dossier:true,identities:true,contacts:true,review:true}};
  let options;ctx.selectedProspects=()=>[candidate];ctx.findPotentialDecisionMakers=async(_domain,value)=>{options=value;};
  assert.equal(ctx.buyerCompanyResearchAction(candidate).label,'Refresh buyers');await ctx.runBuyerCompanyAction(candidate.domain);assert.equal(options.forceResearch,true);assert.equal(options.refreshDossier,false);assert.equal(options.resumeExisting,false);
  candidate.buyerResearchProgress.stages.review=false;assert.equal(ctx.buyerCompanyResearchAction(candidate).label,'Resume buyer research');
  candidate.buyerResearchProgress.stages.review=true;candidate.buyerResearchJob.personIds=['anna'];assert.equal(ctx.buyerCompanyResearchAction(candidate).label,'Resume buyer research','one person cannot establish full-company completion');
 });

test('a finished free discovery reads as a checked website with web checks on expansion, not as unfinished checks',()=>{
 const {ctx,candidate}=runtime();
 candidate.publicContactStatus='error';
 candidate.buyerResearchProgress={executionStatus:'needs_review',diagnostics:[{phase:'identities',code:'free_discovery_finished',reason:'Free website and register checks finished.'}]};
 const summary=documentFor(ctx.renderSelectedProspects([candidate])).querySelector('.buyer-public-summary').textContent;
 assert.match(summary,/Public research · Website checked/);
 assert.match(summary,/only when you expand web research/);
 assert.doesNotMatch(summary,/mandatory checks are unfinished|Checks incomplete/);
});

test('a collapsed company whose free discovery finished does not read as needing attention',()=>{
 const {ctx,candidate}=runtime();
 const other={...candidate,domain:'other.example',company:'Other',people:[...candidate.people],publicContactStatus:'error',buyerResearchProgress:{executionStatus:'needs_review',diagnostics:[{code:'free_discovery_finished'}]}};
 const row=documentFor(ctx.renderSelectedProspects([candidate,other])).querySelector('[data-buyer-company="other.example"]').textContent;
 assert.match(row,/Free discovery finished/);
 assert.doesNotMatch(row,/needs attention/);
});

test('a completed free scan with a saved contact heading shows a single empty result',()=>{
 const {ctx,candidate,person}=runtime();
 candidate.people=[{...person,name:'Kontakt RS Stålteknik'}];
 candidate.buyerResearchProgress={executionStatus:'needs_review',diagnostics:[{code:'free_discovery_finished'}]};
 vm.runInContext(source.slice(source.indexOf('function buyerResearchProgressHtml('),source.indexOf('async function findExecutiveBuyer(',source.indexOf('function buyerResearchProgressHtml('))),ctx);
 const doc=documentFor(ctx.renderSelectedProspects([candidate]));
 assert.match(doc.body.textContent,/No named buyer found in the sources checked/);
 assert.doesNotMatch(doc.body.textContent,/Research not started|Kontakt RS Stålteknik/);
 assert.equal(doc.querySelectorAll('.selected-prospect-person').length,0);
});

test('a published reception route is visible outside the research details and separate from named channels',()=>{
 const {ctx,candidate}=runtime();
 const contact='https://example.com/contact/';
 candidate.buyerDiscovery={officialContactInventory:D.officialCompanyContactInventory([{url:contact,sourceRead:true,markdown:'# Contact us\n+44 20 7000 1234\nmail@example.com'}],candidate)};
 vm.runInContext(source.slice(source.indexOf('function companyContactDossierHtml('),source.indexOf('function buyerOutcomeEvidenceHtml(')),ctx);
 const doc=documentFor(ctx.companyContactDossierHtml(candidate)),summary=doc.querySelector('.company-contact-summary');
 assert.ok(summary);assert.equal(summary.closest('details'),null);
 assert.equal(summary.querySelector('[href^="mailto:"]').textContent,'mail@example.com');
 assert.equal(summary.querySelector('[href^="tel:"]').textContent,'+44 20 7000 1234');
 assert.equal(summary.querySelector('a[target="_blank"]').href,contact);
});

test('a saved paid policy never exposes company-level email or phone approval',()=>{
 const {ctx,candidate}=runtime();candidate.crmId='saved-company';
 ctx.window.LeadIntelAdditionalContacts={policy:()=>({enabled:true,provider:'treg',phoneEnabled:true,automaticBuyerLimit:3})};
 for(const state of ['loading','complete']){
  candidate.peopleStatus=state;
  const doc=documentFor(ctx.renderSelectedProspects([candidate]));
  assert.equal(doc.querySelectorAll('[data-find-prospect-buyers]').length,1);
  assert.equal(doc.querySelector('[data-find-buyer-emails],[data-prospect-batch-phone],[data-prospect-batch-email]'),null);
 }
});

test('a public business Gmail listing has a source and its own mailbox verification state',()=>{
 const {ctx,person,candidate}=runtime();
 person.gmailMatches=[{email:'anna.business@gmail.com',url:'https://example.com/team',matchBasis:'Published business contact'}];
 const field=documentFor(ctx.buyerContactRows(person,candidate)).querySelector('[data-contact-channel="gmail"]');
 assert.equal(field.querySelector('a').href,'https://example.com/team');
 assert.match(field.textContent,/Mailbox unverified/);
});

test('role review groups repeated display names while retaining every held contact and identity',()=>{
 const {ctx,candidate,person}=runtime();
 candidate.people=['Anna Smith','Anna Smith','ANNA SMITH','Anna  Smith','Anne Smith'].map((name,i)=>({...person,id:'hold-'+i,name}));
 candidate.publicResearch.conflicts=candidate.people.map(p=>({person_id:p.id,reason:'Current employer conflict'}));
 const before=JSON.stringify(candidate.people);
 const html=ctx.renderSelectedProspects([candidate]);
 const summary=html.match(/<p class="buyer-retained-holds">([^<]+)<\/p>/)[1];
 assert.equal((summary.match(/anna\s+smith/ig)||[]).length,1);
 assert.match(summary,/Anna Smith \(4 records\), Anne Smith/i);
 for(const p of candidate.people)assert.ok(html.includes('buyer-contact-example.com-'+p.id),p.id);
 assert.equal(JSON.stringify(candidate.people),before);
});

test('labels are escaped and scoped to each company without accent folding or identity changes',()=>{
 const {ctx}=runtime();
 const held=[{publicName:'Jānis Ozols',name:'Other Name'},{name:'Ja\u0304nis Ozols'},{name:'Janis Ozols'},{name:'A <B>'}];
 const en=ctx.heldBuyerSummary(held);
 assert.match(en,/Jānis Ozols \(2 records\), Janis Ozols, A &lt;B&gt;/);
 assert.doesNotMatch(en,/Other Name|<B>/);
 assert.doesNotMatch(ctx.heldBuyerSummary(held.slice(0,1)),/records/);
 assert.equal(ctx.heldBuyerSummary([]),'');
 ctx.window.document={documentElement:{lang:'lv-LV'}};
 assert.match(ctx.heldBuyerSummary(held),/Jānis Ozols \(2 ieraksti\)/);
});

test('buyer evidence distinguishes reachability, branch scope and buying authority in the card',()=>{
 const {ctx,person,candidate}=runtime();candidate.market='Norway';person.country='Norway';
 let doc=documentFor(ctx.buyerQualificationHtml(candidate,person));
 assert.match(doc.querySelector('[data-buyer-evidence="contact"]').textContent,/Contact route/);
 assert.match(doc.querySelector('[data-buyer-evidence="market"]').textContent,/Norway/);
 assert.match(doc.querySelector('[data-buyer-evidence="authority"]').textContent,/unconfirmed/i);
 person.country='United Kingdom';doc=documentFor(ctx.buyerQualificationHtml(candidate,person));
 assert.match(doc.querySelector('[data-buyer-evidence="market"]').textContent,/review/i);
 assert.match(doc.querySelector('[data-buyer-evidence="authority"]').textContent,/unconfirmed/i);
});
