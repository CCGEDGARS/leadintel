const {test}=require('node:test'),assert=require('node:assert/strict');
const O=require('../outreach-engine'),D=require('../company-dossier'),E=require('../message-editor'),S=require('../message-studio');
const url='https://buyer.example/news/plant',quote='Our first plant is under construction in Boden in northern Sweden.',profile={companyName:'North Works',priorityOffers:'steel manufacturing and installation'},person={id:'sam',name:'Sam Buyer',title:'Procurement Director'};
function candidate(text=quote){const raw={provider:'openai',webSearch:true,facts:[{text,quote:text,sourceUrl:url,kind:'project'}],people:[{...person,quote:'Sam Buyer is Procurement Director.',sourceUrl:url}]},page={url,text:text+' Sam Buyer is Procurement Director.'},pass={...D.validatePass(raw,[page],{company:'Buyer',domain:'buyer.example'}),sourceReads:[{url,status:'succeeded',checkedAt:'2026-10-22T07:00:00Z',researchTrace:[]}],extractedSources:[url]},dossier=D.reconcile([pass,{...pass,provider:'gemini'}],{company:'Buyer',domain:'buyer.example'});return {company:'Buyer',domain:'buyer.example',people:[person],buyerDiscovery:{companyDossier:dossier},evidence:[]};}
const essentials={sender:'Robin Lane',company:'North Works',offer:'steel manufacturing and installation',target:'industrial teams',problem:'handoffs',value:'simplify delivery',difference:'Our team has more than 20 years of metalworking experience.',approach:'We turn drawings into steel.',meetingValue:'project lessons',calendly:'https://calendly.com/north/intro',nextAction:'Choose a time'};
test('Buyers dossier becomes a source-backed message brief without another research call',()=>{
 assert.equal(typeof O.buildResearchBrief,'function');const brief=O.buildResearchBrief(candidate(),profile,person);
 assert.equal(brief.version,'shared-message-brief-20261022-v4');assert.equal(brief.domain,'buyer.example');assert.ok(brief.developments.some(row=>row.quote===quote&&row.url===url));assert.equal(brief.buyer.name,person.name);assert.equal(brief.buyer.verified,true);assert.ok(brief.hypotheses.every(row=>row.status==='hypothesis'));
});
test('outreach handoff preserves the same brief facts and source evidence through CRM reopening',()=>{
 const c=candidate(),dossier=O.buildOpportunityDossier(c,profile);assert.ok(dossier.researchBrief);assert.ok(dossier.evidence.some(row=>row.url===url&&row.text.includes(quote)));
 const item={domain:c.domain,company:c.company,selectedPersonId:person.id,channel:'email',dossier,drafts:{emailSubject:'Hello',emailBody:'Saved exact body'}};const restored=O.restoreCrmScriptSnapshot(O.buildCrmScriptSnapshot(item),c.domain);assert.deepEqual(restored.dossier.researchBrief,dossier.researchBrief);assert.equal(restored.drafts.emailBody,'Saved exact body');
});
test('partial project facts keep a verified opening in every project-opening core style',()=>{
 for(const mode of ['curiosity','friendly','brutal']){const studio=S.normalize({mode,essentials}),context=E.prepareFactContext(studio,{channel:'email',buyerDomain:'buyer.example',buyerCompany:'Buyer',buyerName:person.name,firstName:'Sam',trigger:{verification:'source_verified',url,summary:quote,excerpt:quote},researchBrief:O.buildResearchBrief(candidate(),profile,person)}),draft=E.tailor(studio,context);
 assert.equal(context.factPreparation.opening,'verified-summary',mode);assert.match(draft.message,/I noticed your first plant is under construction in Boden in northern Sweden\./,mode);assert.doesNotMatch(draft.message,/\[Add verified (?:project|milestone|opening-year)/);E.validateFrame(draft.message,mode);
 }
});
test('summary cannot promote unsupported paraphrases, snippets or another company into a message fact',()=>{
 const c=candidate();c.buyerDiscovery.companyDossier.facts.push({text:'Buyer urgently needs steel in 2029.',quote,sourceUrl:url});c.evidence=[{url:'https://other.example/plant',text:'Other is constructing a factory.'},{url:'https://buyer.example/snippet',description:'Buyer needs steel now.',extracted:false}];
 const brief=O.buildResearchBrief(c,profile,person);assert.ok(!JSON.stringify(brief.facts).includes('urgently'));assert.ok(brief.facts.every(row=>row.url!==c.evidence[0].url));assert.ok(!JSON.stringify(brief.facts).includes('needs steel now'));
});
test('changed evidence changes the brief fingerprint, while unchanged facts remain stable',()=>{const c=candidate(),first=O.buildResearchBrief(c,profile,person);assert.equal(first.key,O.buildResearchBrief(c,profile,person).key);assert.notEqual(first.key,O.buildResearchBrief(candidate('Our new warehouse is under construction in Riverport.'),profile,person).key);assert.notEqual(first.key,O.buildResearchBrief(c,{...profile,priorityOffers:'warehouse automation'},person).key);});
test('conflicting or departed roles never become verified selected-buyer responsibilities',()=>{const c=candidate();c.buyerDiscovery.companyDossier.conflicts=[{name:person.name,reason:'Current role conflict',sources:[url],titles:['Procurement Director','Former Director']}];const brief=O.buildResearchBrief(c,profile,person);assert.equal(brief.buyer.verified,false);assert.ok(brief.gaps.some(row=>/role|conflict/i.test(row)));});
test('Buyers shows the brief before full research details and escapes all displayed evidence',()=>{const UI=require('../company-dossier-ui'),html=UI.render(candidate(),{profile,person});assert.match(html,/Message brief/);assert.match(html,/Boden/);assert.ok(html.indexOf('Message brief')<html.indexOf('Open full dossier'));assert.match(html,/Commercial relevance.*Hypothesis/is);assert.match(html,/Selected buyer/);});
test('new brief facts are supplied to AI Generated and personal templates as sourced context',()=>{const brief=O.buildResearchBrief(candidate(),profile,person),context={channel:'email',buyerDomain:'buyer.example',buyerCompany:'Buyer',researchBrief:brief},studio=S.normalize({mode:'original',essentials});assert.ok(JSON.stringify(S.prompt(studio,context)).includes(quote));const personal=S.saveMyTemplate(S.normalize({mode:'professional',essentials}),'template-1',{name:'Brief template',subject:'Hello {{firstName}}',body:'Hi {{firstName}},\n\n{{verifiedProjectOrExpansion}}\n\n{{offer}}'});personal.mode='template-1';const draft=E.tailor(personal,E.prepareFactContext(personal,{...context,firstName:'Sam',trigger:{verification:'source_verified',url,summary:quote,excerpt:quote}}));assert.match(draft.message,/under construction/);});
test('refreshing a brief never changes a saved draft or mutates its historical evidence',()=>{const c=candidate(),item={domain:c.domain,company:c.company,channel:'email',selectedPersonId:person.id,drafts:{emailSubject:'Exact subject',emailBody:'Exact saved manual body'},messageStudioDraft:{editorOrigin:'manual',scriptSavedAt:'today'},dossier:{domain:c.domain,company:c.company,evidence:[{url,text:'Retained original source.'}]}},before=JSON.stringify(item),next=O.attachResearchBrief(item,c,profile,person);assert.equal(JSON.stringify(item),before);assert.deepEqual(next.drafts,item.drafts);assert.ok(next.dossier.evidence[0].text.includes(quote));const wrong=O.attachResearchBrief({...item,domain:'different.example',dossier:{domain:'different.example',evidence:[]}},c,profile,person);assert.equal(wrong.dossier.researchBrief.facts.length,0);});
test('the assembled Messages page receives the Buyers brief and uses its verified development',async()=>{
 const {mounted,settleFactResearch}=require('./helpers/message-runtime'),h=mounted({selected:'professional'});try{
  const c=candidate();c.people=[{...person,id:'p1',name:'Alex Buyer',email:'alex@buyer.example',kept:true}];const discovery=JSON.parse(h.w.localStorage.getItem('leadintel_customer_v2_discovery'));discovery.pipeline[0].buyerDiscovery=c.buyerDiscovery;h.w.localStorage.setItem('leadintel_customer_v2_discovery',JSON.stringify(discovery));
  h.w.document.querySelector('[data-writing-style="curiosity"]').click();await settleFactResearch(h);
  assert.ok(h.w.studioMessageContext().researchBrief.developments.some(row=>row.quote===quote));assert.match(h.q('outreach-email-body').value,/Boden/);assert.doesNotMatch(h.q('outreach-email-body').value,/\[Add verified (?:opening-year|milestone|project)/);assert.deepEqual(E.updateUndo(h.item()),h.before);
  const snapshot=JSON.parse(h.w.localStorage.getItem('leadintel_customer_v2_outreach')),reopened=mounted({outreachSnapshot:snapshot});try{assert.equal(reopened.q('outreach-email-body').value,h.q('outreach-email-body').value);assert.ok(reopened.item().dossier.researchBrief.facts.some(row=>row.quote===quote));}finally{reopened.w.close();}
 }finally{h.w.close();}
});
test('newly researched cancellations replace active old source quotes while preserving saved text and evidence history',()=>{const c=candidate(),item={domain:c.domain,company:c.company,selectedPersonId:person.id,channel:'email',dossier:O.buildOpportunityDossier(c,profile),drafts:{emailSubject:'Saved',emailBody:'Exact saved text'}},fresh=candidate('Our first plant construction has been cancelled.'),next=O.attachResearchBrief(item,fresh,profile,person);assert.ok(!next.dossier.researchBrief.facts.some(row=>row.quote===quote));assert.ok(!next.dossier.evidence.some(row=>row.text.includes(quote)));assert.ok(next.dossier.evidenceHistory.some(row=>row.text.includes(quote)));assert.deepEqual(next.drafts,item.drafts);});
test('official-domain snippets and unextracted source labels never become verified brief facts',()=>{for(const extra of [{sourceType:'Official',evidenceKind:'search_snippet'},{sourceType:'Official'},{verification:'source_verified',sourceRead:false}]){const brief=O.buildResearchBrief({domain:'buyer.example',evidence:[{url,text:quote,...extra}]},profile);assert.equal(brief.facts.length,0);}});
test('expired will-open dates cannot enter a bounded fallback observation',()=>{const context={channel:'email',buyerDomain:'buyer.example',buyerCompany:'Buyer',firstName:'Sam',now:'2026-10-22',trigger:{verification:'source_verified',url,summary:'Our new plant is under construction and will open in 2024.',excerpt:'Our new plant is under construction and will open in 2024.'}},studio=S.normalize({mode:'curiosity',essentials});assert.equal(E.prepareFactContext(studio,context).factPreparation.opening,'approved-omission');});
test('Messages cannot bypass the shared brief gate by relabelling an unextracted snippet as its selected trigger',()=>{const brief=O.buildResearchBrief({domain:'buyer.example',evidence:[{url,text:quote,sourceType:'Official',evidenceKind:'search_snippet'}]},profile),studio=S.normalize({mode:'curiosity',essentials}),context=E.prepareFactContext(studio,{channel:'email',buyerDomain:'buyer.example',firstName:'Sam',researchBrief:brief,trigger:{verification:'source_verified',url,summary:quote,excerpt:quote}});assert.equal(context.factPreparation.opening,'approved-omission');assert.equal(context.trigger,null);assert.equal(context.researchTrigger.url,url);});
test('a usable shared observation does not research a missing date just to personalize the opening',()=>{for(const mode of ['professional','curiosity','friendly','brutal','original']){const studio=S.normalize({mode,essentials}),context=E.prepareFactContext(studio,{channel:'email',buyerDomain:'buyer.example',researchBrief:O.buildResearchBrief(candidate(),profile,person),trigger:{verification:'source_verified',url,summary:quote,excerpt:quote}});assert.ok(!E.factResearchPlan(studio,context).some(row=>row.owner==='buyer'),mode);assert.ok(E.factResearchPlan(studio,context,{forceBuyer:true}).some(row=>row.owner==='buyer'),mode);}});
test('outreach normalization retains extraction provenance and distinguishes historical brief rows from new reads',()=>{const row={url,text:quote,sourceRead:true,verification:'source_verified',extractedAt:'2026-10-22T07:00:00Z',fromResearchBrief:true},normalized=O.normalizeOutreachState({items:[{domain:'buyer.example',dossier:{domain:'buyer.example',evidence:[row]}}]}).items[0].dossier.evidence[0];for(const key of ['sourceRead','verification','extractedAt','fromResearchBrief'])assert.equal(normalized[key],row[key],key);});
test('later extracted message evidence supersedes an older dossier quote and is reused after metadata migration',()=>{const c=candidate();c.buyerDiscovery.companyDossier.checkedAt='2026-10-01T00:00:00Z';for(const pass of c.buyerDiscovery.companyDossier.passes)for(const read of pass.sourceReads)read.checkedAt='2026-10-01T00:00:00Z';const item={domain:c.domain,company:c.company,dossier:{domain:c.domain,evidence:[]},drafts:{emailBody:'Saved text'},messageStudioDraft:{subjectResearch:{sources:[{owner:'buyer',url,text:'Our new warehouse is under construction in Riverport.',verification:'source_verified',extractedAt:'2026-10-22T07:00:00Z'}]}}};const updated=O.attachResearchBrief(item,c,profile,person);assert.ok(updated.dossier.researchBrief.facts.some(row=>/Riverport/.test(row.quote)));assert.ok(!updated.dossier.researchBrief.facts.some(row=>/Boden/.test(row.quote)));assert.equal(updated.drafts.emailBody,'Saved text');});
test('even an unsupported research trigger change invalidates pending research and draft scopes',()=>{const studio=S.normalize({mode:'curiosity',essentials}),brief=O.buildResearchBrief({domain:'buyer.example'},profile),base={channel:'email',buyerDomain:'buyer.example',researchBrief:brief,trigger:{verification:'source_verified',url,summary:quote,excerpt:quote}},first=E.prepareFactContext(studio,base),second=E.prepareFactContext(studio,{...base,trigger:{...base.trigger,excerpt:'Our new warehouse is under construction in Riverport.'}}),item={domain:'buyer.example',selectedPersonId:'sam',channel:'email'};assert.notEqual(S.subjectResearchKey(studio,first),S.subjectResearchKey(studio,second));assert.notEqual(E.scope('w',item,studio,first),E.scope('w',item,studio,second));});
test('newest extraction also replaces stale same-URL evidence in migrated records without a company dossier',()=>{const item={domain:'buyer.example',dossier:{domain:'buyer.example',evidence:[{url,text:quote,sourceRead:true,extractedAt:'2026-10-01T00:00:00Z'}]},messageStudioDraft:{subjectResearch:{sources:[{owner:'buyer',url,text:'Our plant construction has been cancelled.',verification:'source_verified',extractedAt:'2026-10-22T07:00:00Z'}]}}},next=O.attachResearchBrief(item,{domain:'buyer.example'},profile);assert.ok(!next.dossier.researchBrief.facts.some(row=>/under construction/.test(row.quote)));assert.ok(!next.dossier.evidence.some(row=>/under construction/.test(row.text)));assert.ok(next.dossier.evidenceHistory.some(row=>/under construction/.test(row.text)));});
test('an unrelated newer dossier timestamp cannot revive an older quote at a separately read source',()=>{const c=candidate('Buyer operates industrial facilities.');c.buyerDiscovery.companyDossier.checkedAt='2026-10-22T07:00:00Z';const d=c.buyerDiscovery.companyDossier;for(const row of d.facts)row.sourceUrl='https://buyer.example/about';for(const pass of d.passes){pass.extractedSources=['https://buyer.example/about'];pass.sourceReads=[{url:'https://buyer.example/about',status:'succeeded'}];}const item={domain:c.domain,dossier:{domain:c.domain,evidence:[{url,text:quote,sourceRead:true,extractedAt:'2026-10-01T00:00:00Z'}]},messageStudioDraft:{subjectResearch:{sources:[{owner:'buyer',url,text:'Our plant construction has been cancelled.',verification:'source_verified',extractedAt:'2026-10-21T07:00:00Z'}]}}},next=O.attachResearchBrief(item,c,profile);assert.ok(!next.dossier.researchBrief.facts.some(row=>/under construction/.test(row.quote)));assert.ok(next.dossier.researchBrief.facts.some(row=>/cancelled/.test(row.quote)));});
test('legacy validated dossier source lists retain proven quoted findings when extraction trace fields were not stored',()=>{const c=candidate();for(const pass of c.buyerDiscovery.companyDossier.passes){delete pass.extractedSources;delete pass.sourceReads;}const brief=O.buildResearchBrief(c,profile,person);assert.ok(brief.facts.some(row=>row.quote===quote));assert.equal(brief.buyer.verified,true);});
test('a legacy dossier source URL alone cannot verify a top-level fact absent from the validated pass',()=>{const c=candidate();for(const pass of c.buyerDiscovery.companyDossier.passes){delete pass.extractedSources;delete pass.sourceReads;pass.facts=[];}const brief=O.buildResearchBrief(c,profile,person);assert.equal(brief.facts.length,0);});

test('legacy role verification requires the original matching validated role and never overrides a failed extraction',()=>{
 const c=candidate();for(const pass of c.buyerDiscovery.companyDossier.passes){delete pass.extractedSources;delete pass.sourceReads;pass.people=[];}
 assert.equal(O.buildResearchBrief(c,profile,person).buyer.verified,false);
 for(const pass of c.buyerDiscovery.companyDossier.passes)pass.sourceReads=[{url,status:'failed'}];
 assert.equal(O.buildResearchBrief(c,profile,person).facts.length,0);
});
test('legacy source provenance stays claim-specific even when another valid claim shares its URL',()=>{
 const c=candidate();for(const pass of c.buyerDiscovery.companyDossier.passes){delete pass.extractedSources;delete pass.sourceReads;}
 c.buyerDiscovery.companyDossier.facts.push({sourceUrl:url,quote:'Our new factory is under construction in another town.',text:'Our new factory is under construction in another town.'});
 assert.deepEqual(O.buildResearchBrief(c,profile,person).facts.map(row=>row.quote),[quote]);
});
test('the compact brief displays a concise verbatim development sentence while retaining the full source quote',()=>{
 const source='Kontakt](https://buyer.example/contact) News and stories. Stegra is implementing changes to the organization of its project in Boden. This includes changes to the management team. '+ 'Additional source detail. '.repeat(25),c=candidate(source),brief=O.buildResearchBrief(c,profile,person),UI=require('../company-dossier-ui'),html=UI.render(c,{profile,person}),summary=html.split('aria-label="Message brief"')[1].split('</section>')[0];
 assert.equal(brief.facts[0].quote,source.trim());assert.equal(brief.facts[0].text,'Stegra is implementing changes to the organization of its project in Boden.');assert.match(summary,/implementing changes/);assert.doesNotMatch(summary,/Kontakt|Additional source detail/);
});
test('the original dossier serializer preserves receipt-bound historical quotes separately from current verification',()=>{
 const c=candidate(),d=c.buyerDiscovery.companyDossier;delete d.plan;d.receipts=d.passes.map(pass=>({provider:pass.provider,status:'complete',phase:'complete',sourceCount:1,readCount:1}));
 d.passes=d.passes.map(pass=>({provider:pass.provider,webSearch:pass.webSearch,status:pass.status,sources:pass.sources}));
 const first=D.safe(d,c.domain),reopened=D.safe(JSON.parse(JSON.stringify(first)),c.domain);
 for(const saved of [first,reopened]){assert.equal(saved.status,'partial');assert.equal(saved.historicalEvidence.status,'requires_reverification');assert.equal(saved.historicalEvidence.checkedAt,d.checkedAt);assert.ok(saved.historicalEvidence.facts.some(row=>row.quote===quote));assert.ok(saved.historicalEvidence.people.some(row=>row.name===person.name));assert.equal(saved.facts.length,0);assert.equal(saved.people.length,0);}
 const Discovery=require('../discovery-engine'),CRM=require('../crm-engine'),normalized=Discovery.normalizeDiscoveryState({selectedProspects:[{...c,buyerSearchMode:'user_selected_target',buyerDiscovery:{companyDossier:reopened}}]}).selectedProspects[0],crm=CRM.mapDiscoveryCandidateToCrm(normalized),restored=D.safe(JSON.parse(JSON.stringify(crm.intelligence.research_snapshot.buyerResearch.discovery.companyDossier)),c.domain);assert.equal(restored.historicalEvidence.facts[0].quote,quote);assert.equal(restored.people.length,0);
 const brief=O.buildResearchBrief({...c,buyerDiscovery:{companyDossier:reopened}},profile,person);assert.equal(brief.facts.length,0);assert.equal(brief.buyer.verified,false);assert.equal(brief.researchStatus,'partial');
 d.receipts=[];assert.equal(D.safe(d,c.domain).historicalEvidence,null);
});
test('legacy aggregate compatibility requires actual matching completed extraction receipts and cannot bypass a newer research plan',()=>{
 const c=candidate(),d=c.buyerDiscovery.companyDossier;delete d.plan;d.passes=d.passes.map(pass=>({provider:pass.provider,webSearch:true,status:'complete',sources:pass.sources}));
 for(const receipt of [{provider:'anthropic',status:'complete',phase:'complete',readCount:1,sourceCount:1},{provider:'openai',status:'failed',phase:'extraction',readCount:1,sourceCount:1},{provider:'openai',status:'complete',phase:'complete',readCount:0,sourceCount:1}]){d.receipts=[receipt];assert.equal(O.buildResearchBrief(c,profile,person).facts.length,0);}
 d.receipts=[{provider:'openai',status:'complete',phase:'complete',readCount:1,sourceCount:1}];for(const pass of d.passes)pass.planSignature='new-plan';assert.equal(O.buildResearchBrief(c,profile,person).facts.length,0);
});
test('navigation fragments and generic investment commentary do not displace a concise company development',()=>{
 const source='Kontakt](https://buyer.example/contact) News and stories 2026.10.06 News ## Buyer implements changes to project organization Buyer is implementing changes to the organization of its project in Riverport. This includes changes to the management team.',c=candidate(source),brief=O.buildResearchBrief(c,profile,person);
 assert.equal(brief.facts[0].text,'Buyer implements changes to project organization Buyer is implementing changes to the organization of its project in Riverport.');
 const commentary='We now have a complete picture of the project, investment by investment – how far we have come and what it has cost.',b=O.buildResearchBrief(candidate(commentary),profile,person);
 assert.equal(b.developments.length,0);assert.equal(require('../research-brief').opening({buyerDomain:'buyer.example',trigger:{verification:'source_verified',url,excerpt:commentary},researchBrief:b}),null);
});
test('actual mounted style selection prefers a usable project observation over a sourced organizational change',async()=>{
 const {mounted,settleFactResearch}=require('./helpers/message-runtime'),h=mounted({selected:'professional'});try{
  const c=candidate('Buyer is implementing changes to its management team.'),actualUrl='https://buyer.example/about';c.evidence=[{url:actualUrl,text:quote,sourceRead:true,extractedAt:'2026-10-22T09:00:00Z'}];
  const discovery=JSON.parse(h.w.localStorage.getItem('leadintel_customer_v2_discovery'));Object.assign(discovery.pipeline[0],{buyerDiscovery:c.buyerDiscovery,evidence:c.evidence});h.w.localStorage.setItem('leadintel_customer_v2_discovery',JSON.stringify(discovery));
  const item=h.item();h.w.upsertItem({...item,dossier:{...item.dossier,evidence:[],selectedTrigger:null}});
  h.w.document.querySelector('[data-writing-style="curiosity"]').click();await settleFactResearch(h);
  assert.equal(h.item().dossier.selectedTrigger.url,actualUrl);assert.match(h.q('outreach-email-body').value,/I noticed your first plant is under construction in Boden/);
 }finally{h.w.close();}
});
test('compact source excerpts never remove uncertainty or conditional prefixes to manufacture a verified assertion',()=>{
 for(const source of ['Kontakt](https://buyer.example/contact) According to unconfirmed reports, Buyer is constructing a new plant.','if Buyer is constructing a new plant, we will consider expanding our services.']){
  const brief=O.buildResearchBrief({domain:'buyer.example',evidence:[{url,sourceRead:true,text:source}]},profile,person);assert.notEqual(brief.facts[0].text,'Buyer is constructing a new plant.');assert.ok(brief.facts[0].text.includes(source.startsWith('if ')?'if Buyer':'unconfirmed reports'));
 }
});

test('address markdown and generic corporate boilerplate cannot become message brief facts',()=>{
 for(const source of ['Together with you we will find the right solution for your individual requirements.','Ltd.](https://buyer.example/location/china/) 1502 of 1501, Floor 15, Building 2, Jiuxianqiao Road, Beijing 100016 PR.','Whether in research and development, personnel policy, corporate strategy, customer service or product quality, the advantages of our long-term thinking are visible everywhere in the group.']){
  const brief=O.buildResearchBrief(candidate(source),profile,person);assert.equal(brief.facts.length,0,'unusable source fragments stay out of message personalization');assert.equal(brief.hypotheses.length,0);
 }
});

test('a full article markdown heading cannot erase its reviewed trigger or linked project details',()=>{
 const B=require('../research-brief'),C=require('../channel-scripts'),text='# Buyer plant construction\nBuyer is expanding its production facility. The production facility is in Northport. Building completion is expected at the end of 2027.',trigger={url,verification:'source_verified',excerpt:'Buyer is expanding its production facility.'};
 const brief=B.build({company:'Buyer',domain:'buyer.example',evidence:[{url,text,sourceRead:true,fullSourceRead:true,extractedAt:new Date().toISOString()}]},profile,person);
 assert.equal(B.supports(brief,trigger),true,'the actual reviewed sentence must survive heading removal');
 assert.ok(brief.facts.some(row=>row.quote==='The production facility is in Northport.'));
 assert.ok(brief.facts.every(row=>!row.text.startsWith('#')));
 const uncertain=B.build({company:'Buyer',domain:'buyer.example',evidence:[{url,text:'# Unconfirmed expansion\nBuyer is expanding its production facility.',sourceRead:true}]},profile,person);assert.equal(B.supports(uncertain,trigger),false,'heading qualification must not disappear');
 const context={buyerDomain:'buyer.example',buyerCompany:'Buyer',trigger,researchBrief:brief,buyerFactEvidence:B.evidenceRows(brief)};
 assert.equal(C.readableValues(S.normalize({essentials}),context).projectLocation,'Northport');
});

test('a source heading cannot hide corporate boilerplate from the compact factual brief',()=>{
 const text='Long-term thinking Whether in research and development, personnel policy, corporate strategy, customer service or product quality, the advantages of our long-term thinking are visible everywhere in the company.';
 const c=candidate(text),before=JSON.stringify(c),brief=O.buildResearchBrief(c,profile,person);
 assert.equal(brief.facts.length,0);assert.equal(JSON.stringify(c),before,'original receipts and source text stay intact');
});

test('a repeated summary request with the same saved data is answered without reading the page texts again',t=>{
 const B=require('../research-brief');
 const rows=Array.from({length:300},(_,i)=>({url:'https://buyer.example/page-'+i,sourceRead:true,extractedAt:'2026-12-20T08:00:00Z',text:('The plant in Boden is being expanded with a new hall number '+i+'. ').repeat(40)}));
 const saved=JSON.stringify({...candidate(),evidence:rows}),make=()=>JSON.parse(saved);
 let reads=0;const original=String.prototype.split;
 t.after(()=>{String.prototype.split=original;});
 String.prototype.split=function(...args){if(this.length>2000)reads++;return original.apply(this,args);};
 const first=B.build(make(),{...profile},{...person});const firstReads=reads;reads=0;
 assert.ok(firstReads>=300,'the first build reads every saved page text');
 for(let i=0;i<50;i++)assert.deepEqual(B.build(make(),{...profile},{...person}),first,'freshly parsed copies of the same data give the same summary');
 assert.equal(reads,0,'fifty repeated requests read no page text');
});

test('a remembered summary is never shared, and any changed input builds a new one',()=>{
 const B=require('../research-brief'),c=candidate();
 const first=B.build(c,profile,person),second=B.build(c,profile,person);
 assert.deepEqual(second,first);assert.notEqual(second,first);assert.notEqual(second.facts,first.facts);
 second.facts.length=0;second.gaps.push('edited by a caller');
 assert.deepEqual(B.build(c,profile,person),first,'a caller that edits its copy does not change the next answer');
 const other='Our second plant is under construction in Lund in southern Sweden.';
 assert.notEqual(B.build(candidate(other),profile,person).key,first.key,'a different source text');
 assert.notEqual(B.build(c,{...profile,priorityOffers:'workforce rental'},person).key,first.key,'a different offer');
 assert.equal(B.build(c,profile,{...person,title:'Plant Manager'}).buyer.title,'Plant Manager','a different buyer');
 assert.equal(B.build({...c,evidence:[{url,sourceRead:true,extractedAt:new Date().toISOString(),text:other}]},profile,person).facts.some(row=>row.quote===other),true,'a newly read page');
});

test('a remembered summary expires, so source age limits follow the clock',t=>{
 const B=require('../research-brief'),c=candidate(),realNow=Date.now;let now=realNow.call(Date);
 t.after(()=>{Date.now=realNow;});Date.now=()=>now;
 const dated=fact=>({...c,evidence:[{url:'https://buyer.example/news/dated',sourceRead:true,extractedAt:new Date(now-1000).toISOString(),date:new Date(now-89.99999*86400000).toISOString().slice(0,10),text:fact}]});
 const text='The company is investing in a new steel manufacturing facility in Boden this year.';
 const before=B.build(dated(text),profile,person),input=dated(text);
 now+=29000;assert.deepEqual(B.build(input,profile,person),B.build(input,profile,person));
 now+=400*86400000;
 const after=B.build(input,profile,person),row=after.facts.find(f=>f.quote===text),old=before.facts.find(f=>f.quote===text);
 assert.ok(old&&row);assert.notEqual(JSON.stringify(after.signalSelection),JSON.stringify(before.signalSelection),'after the memory expires the source is judged at the new date');
});
