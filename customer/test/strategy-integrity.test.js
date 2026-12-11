const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const I=require('../strategy-integrity.js');
function state(){return {website:'https://seller.example',approved:true,targetMarkets:['Finland'],answers:{priority_offers:'Clinical scheduling software',buyer_roles:'Operations Director'},profile:{companyName:'Independent Seller',priorityOffers:'Clinical scheduling software',idealCustomer:'Hospitals',decisionMakers:'Operations Director',targetMarkets:'Finland',exclusions:'Personal consumers'},scrapedSources:[{id:'S1',url:'https://seller.example',text:'Scheduling software',extracted:true}],market:{icps:[{id:'core',active:true,description:'Hospitals',targetMarkets:'Finland',buyerRoles:'Operations Director',offers:'Clinical scheduling software',exclusions:'Personal consumers'}],signals:[{id:'expansion',active:true,weight:7,keywords:'new clinic; expansion'}],researchMode:'deep',researchSourceTypes:['news','company'],researchResults:[{url:'https://hospital.example/news',text:'New clinic opening',date:'2026-10-20',extractedBy:'firecrawl'}],strategyApproved:true}};}
function approved(){const s=state();s.market.strategyApproval=I.approval(s,'2026-10-30T10:00:00.000Z');return s;}
test('a legacy Strategy boolean cannot authorize current execution',()=>assert.equal(I.status(state()).current,false));
test('an exact approved Strategy remains current after JSON reload',()=>assert.equal(I.status(JSON.parse(JSON.stringify(approved()))).current,true));
for(const [name,change] of [
 ['seller offer',s=>s.profile.priorityOffers='Steel fabrication'],['opportunity value',s=>s.profile.opportunityValue='high'],['market focus',s=>s.profile.marketFocus='Regional clinical networks'],['classification',s=>s.profile.companyClassification={businessType:'industrial-services'}],['company claims',s=>s.profile.companyClaims={offers:{value:'New evidence',status:'inferred'}}],['seller name',s=>s.profile.companyName='Another seller'],['market',s=>s.targetMarkets=['Sweden']],['ICP roles',s=>s.market.icps[0].buyerRoles='Procurement Director'],['ICP exclusions',s=>s.market.icps[0].exclusions='Public hospitals'],['weight',s=>s.market.signals[0].weight=1],['keywords',s=>s.market.signals[0].keywords='funding'],['signal disabled',s=>s.market.signals[0].active=false],['research depth',s=>s.market.researchMode='intelligence'],['source selection',s=>s.market.researchSourceTypes=['jobs']],['source text',s=>s.scrapedSources[0].text='New seller evidence'],['signal evidence',s=>s.market.researchResults[0].text='Old news corrected'],['evidence market',s=>s.market.researchResults[0].market='Norway'],['evidence owner',s=>s.market.researchResults[0].companyId='other-company'],['extraction proof',s=>s.market.researchResults[0].extractedAt='2026-10-30T10:00:00Z'],['reference activation',s=>s.referenceCustomerPortfolio={lists:[{id:'r1',active:true,reference:{publishedModel:{active:true,fingerprint:'new-model'}}}]}]
])test(`material ${name} change invalidates approval without deleting evidence`,()=>{const s=approved(),before=JSON.stringify(s.market.researchResults);change(s);assert.equal(I.status(s).current,false);if(!['signal evidence','evidence market','evidence owner','extraction proof'].includes(name))assert.equal(JSON.stringify(s.market.researchResults),before);});
test('unrelated manual work and diagnostic timestamps do not invalidate Strategy',()=>{const s=approved(),before=I.signature(s);s.notes='Manual work';s.market.researchProgress={completed:2};s.market.monitoring={enabled:true,revision:4};s.profile.approvedAt='later';assert.equal(I.signature(s),before);assert.equal(I.status(s).current,true);});
test('inactive reference drafts do not change the active Strategy context',()=>{const s=approved();s.referenceCustomerPortfolio={lists:[]};s.market.strategyApproval=I.approval(s);const before=I.signature(s);s.referenceCustomerPortfolio.lists.push({id:'inactive',active:false,reference:{publishedModel:{active:true,fingerprint:'draft'}}});assert.equal(I.signature(s),before);});
test('Profile approval and valid active signal weights remain mandatory',()=>{const s=approved();s.approved=false;assert.equal(I.status(s).current,false);s.approved=true;s.market.signals[0].weight=NaN;assert.equal(I.status(s).current,false);assert.equal(I.approval(s),null);});
test('bounded digest uses SHA-256 for Unicode and long evidence',()=>{assert.equal(typeof I.digest,'function');for(const text of ['', 'abc','Компания Клиника 🏥', 'x'.repeat(100000)])assert.equal(I.digest(text),crypto.createHash('sha256').update(text).digest('hex'));});
module.exports={state,approved};
test('legacy active reference revisions remain material until portfolio migration',()=>{const s=approved();s.referenceCustomers={activated:true,activeIds:['r1'],fingerprint:'legacy-v1',rows:[{id:'r1',website:'https://customer.example'}],dna:{industry:'Clinical'}};s.market.strategyApproval=I.approval(s);s.referenceCustomers.fingerprint='legacy-v2';assert.equal(I.status(s).current,false);});
test('editing an unpublished working draft does not replace the reviewed active reference contract',()=>{const s=approved();s.referenceCustomers={activated:true,publishedModel:{active:true,fingerprint:'published-v1',dna:{industry:'Clinical'}},rows:[{id:'draft'}]};s.market.strategyApproval=I.approval(s);s.referenceCustomers.rows[0].name='New draft';s.referenceCustomers.draftDirty=true;assert.equal(I.status(s).current,true);});
function researched(){const s=state();s.market.researchContextFingerprint=I.researchFingerprint(s);return s;}
test('a matching research fingerprint keeps saved research current',()=>{const s=researched();assert.equal(I.researchContext(s,null).stale,false);});
test('adding one buying signal keeps saved research and names the uncovered signal',()=>{
 const s=researched();
 s.market.signals.push({id:'custom-halls',name:'New hall, warehouse or industrial building projects',active:true,weight:5,keywords:'new hall; warehouse; industrial building'});
 const context=I.researchContext(s,null);
 assert.equal(context.stale,false);
 assert.equal(context.addedSignal.id,'custom-halls');
 assert.equal(context.fingerprint,I.researchFingerprint(s));
});
test('activating a signal that was inactive at research time keeps saved research',()=>{
 const s=state();
 s.market.signals.push({id:'tenders',name:'Tender activity',active:false,weight:5,keywords:'tender'});
 s.market.researchContextFingerprint=I.researchFingerprint(s);
 s.market.signals[1].active=true;
 const context=I.researchContext(s,null);
 assert.equal(context.stale,false);
 assert.equal(context.addedSignal.id,'tenders');
});
test('editing an existing signal or adding two signals still invalidates research',()=>{
 const edited=researched();edited.market.signals[0].keywords='funding';
 assert.equal(I.researchContext(edited,null).stale,true);
 const twoAdded=researched();
 twoAdded.market.signals.push({id:'a1',name:'A',active:true,weight:5,keywords:'a'},{id:'a2',name:'B',active:true,weight:5,keywords:'b'});
 assert.equal(I.researchContext(twoAdded,null).stale,true);
 const addedAndEdited=researched();
 addedAndEdited.market.signals.push({id:'a1',name:'A',active:true,weight:5,keywords:'a'});
 addedAndEdited.market.signals[0].weight=1;
 assert.equal(I.researchContext(addedAndEdited,null).stale,true);
});
test('an added signal does not revive research invalidated by a profile change',()=>{
 const s=researched();
 s.market.signals.push({id:'a1',name:'A',active:true,weight:5,keywords:'a'});
 s.profile.priorityOffers='Steel fabrication and installation';
 assert.equal(I.researchContext(s,null).stale,true);
});
test('a changed material revision explains staleness even after an edit cleared the approval flag',()=>{const s=approved();s.market.signals[0].weight=1;s.market.strategyApproved=false;assert.equal(I.status(s).code,'strategy_stale');assert.match(I.status(s).reason,/review|activate/i);});
