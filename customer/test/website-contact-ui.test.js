const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{JSDOM}=require('jsdom');
const tick=()=>new Promise(r=>setTimeout(r,15));
test('website contact cards show real provider verification and require separate native channel confirmation',async()=>{
 const w=new JSDOM('<div id="website-scanning-workspace"></div>',{url:'https://app.fixture.test/customer/',runScripts:'outside-only'}).window,posts=[];w.LeadIntelWebsiteScanning=require('../website-scanning.js');w.LeadIntelDiscovery={acceptedOfficialBuyerEmail:()=>''};w.LeadIntelServerBridge={workspace:{id:'w'},session:{authenticated:true,user:{id:'owner'}}};let approved=false;w.LeadIntelDialogs={confirm:async()=>approved};
 const person={id:'web-anna',name:'Anna Andersson',title:'CEO',identityOrigin:'official',freeResearchStatus:'complete',gmailMatches:[{email:'anna.business@gmail.com',url:'https://finance.example/team',quote:'Anna Andersson at Finance Group · business contact anna.business@gmail.com'}],patternFindings:[{email:'anna.other@finance.example',url:'https://finance.example/contact'}],savedContact:{name:'Anna Andersson',work_email:'anna@finance.example',email_status:'Verified',verification_provider:'Apollo'}};
 const job={id:'j',companyId:'c',company:'Finance Group',domain:'finance.example',status:'complete',revision:7,phase:'contacts',label:'Public research complete',people:[person],channels:[],routes:[],sources:[],gaps:[],coverage:{},counts:{discovered:1,checked:1,pending:0,review:0,reads:3},description:'Finance Group provides financial services.',descriptionSourceUrl:'https://finance.example/'};
 w.fetch=async(_url,options)=>{if(options.method==='POST')posts.push(JSON.parse(options.body));return {ok:true,json:async()=>({job,paidPolicy:{provider:'treg',enabled:true,phoneEnabled:true},result:{cached:true}})};};w.eval(fs.readFileSync(require.resolve('../website-contact-ui.js'),'utf8'));
 await w.LeadIntelWebsiteContacts.open([{crmId:'c',name:'Finance Group',website:'https://finance.example/',description:'A source-backed company description.'}]);assert.match(w.document.body.textContent,/Verified by Apollo/);assert.doesNotMatch(w.document.body.textContent,/Possible published match/);const gmail=[...w.document.querySelectorAll('dt')].find(label=>label.textContent==='Business Gmail').nextElementSibling;assert.match(gmail.textContent,/anna.business@gmail.com/);assert.equal(gmail.querySelector('a').href,'https://finance.example/team');assert.match(w.document.body.textContent,/Possible business Gmail match · unconfirmed/);assert.match(w.document.body.textContent,/anna.other@finance.example/);
 w.document.querySelector('[data-contact-action="paid-email"]').click();await tick();assert.equal(posts.length,0);approved=true;w.document.querySelector('[data-contact-action="paid-phone"]').click();await tick();assert.equal(posts.length,1);assert.deepEqual(posts[0],{action:'paid',jobId:'j',revision:7,personId:'web-anna',provider:'apollo',channel:'phone',approved:true,phone_sequence:true});w.LeadIntelWebsiteContacts.close();w.close();
});

test('paused research accounts for every person and explains identity and coverage holds',async()=>{
 const w=new JSDOM('<div id="website-scanning-workspace"></div>',{url:'https://app.fixture.test/customer/',runScripts:'outside-only'}).window;
 w.LeadIntelWebsiteScanning=require('../website-scanning.js');w.LeadIntelDiscovery={acceptedOfficialBuyerEmail:()=>''};w.LeadIntelServerBridge={workspace:{id:'w'},session:{authenticated:true,user:{id:'owner'}}};
 const job={id:'j',companyId:'c',company:'Finance Group',domain:'finance.example',status:'incomplete',revision:7,phase:'discovery',label:'Research paused after 30 minutes; completed contacts are saved',canResume:true,people:[{id:'held',name:'Anna Andersson',title:'CEO',identityOrigin:'official',identityConflict:true,freeResearchStatus:'needs_review',publicNameUrl:'https://finance.example/team'},{id:'other-role',name:'Anna Andersson',title:'Sales Manager',identityOrigin:'public_listing',identityConflict:true,freeResearchStatus:'needs_review',publicNameUrl:'https://listing.example/anna'},{id:'checked',name:'Bo Svensson',title:'Director',identityOrigin:'official',freeResearchStatus:'complete',publicEmail:'bo@finance.example',publicEmailUrl:'https://finance.example/team'},{id:'pending',name:'Cecilia Berg',title:'CFO',identityOrigin:'official'}],channels:[],routes:[],sources:[],gaps:['Public source extraction unavailable'],sourceIssues:[{kind:'read',value:'https://finance.example/blocked',reason:'Source timed out',attempts:2}],coverage:{},counts:{discovered:4,checked:1,review:2,pending:1,reads:53}};
 w.fetch=async()=>({ok:true,json:async()=>({job})});w.eval(fs.readFileSync(require.resolve('../website-contact-ui.js'),'utf8'));
 try{await w.LeadIntelWebsiteContacts.open([{crmId:'c',name:'Finance Group',website:'https://finance.example/'}]);
  const text=w.document.body.textContent;assert.match(text,/2.*need review/);assert.match(text,/Research checks finished/);assert.match(text,/does not confirm email or phone ownership/);
  assert.equal(w.document.querySelector('.website-contact-progress').getAttribute('aria-valuenow'),'75','known contact coverage must advance while broader discovery continues');assert.match(text,/Not checked yet/);assert.doesNotMatch(text,/Paid lookup locked:/);assert.equal(w.document.querySelector('.website-contact-block'),null);assert.match(text,/Source timed out/);
  const card=w.document.querySelector('.website-contact-person');assert.ok(card.querySelector('a[href="https://listing.example/anna"]'),'the conflicting source must be inspectable');
  for(const action of ['paid-email','paid-phone']){const control=card.querySelector('[data-contact-action="'+action+'"]');assert.ok(control.disabled);assert.match(control.title,/Paid lookup locked:.*identity/i);}assert.ok(w.document.querySelector('[data-contact-action="resume"]'));
 }finally{w.LeadIntelWebsiteContacts.close();w.close();}
});

test('opening active research wakes saved work without restarting a paused run',async()=>{
 const w=new JSDOM('<div id="website-scanning-workspace"></div>',{url:'https://app.fixture.test/customer/',runScripts:'outside-only'}).window,posts=[];
 w.LeadIntelWebsiteScanning=require('../website-scanning.js');w.LeadIntelServerBridge={workspace:{id:'w'},session:{authenticated:true,user:{id:'owner'}}};
 const job={id:'j',companyId:'c',company:'Finance Group',domain:'finance.example',status:'queued',revision:9,phase:'contacts',people:[],channels:[],routes:[],sources:[],gaps:[],coverage:{},counts:{discovered:0,checked:0,pending:0,reads:1}};
 w.fetch=async(_url,options)=>{if(options.method==='POST')posts.push(JSON.parse(options.body));return {ok:true,json:async()=>({job})};};w.eval(fs.readFileSync(require.resolve('../website-contact-ui.js'),'utf8'));
 try{
  await w.LeadIntelWebsiteContacts.open([{crmId:'c',name:'Finance Group',website:'https://finance.example/'}]);assert.deepEqual(posts,[{action:'wake',jobId:'j'}]);
  w.LeadIntelWebsiteContacts.close();posts.length=0;job.status='incomplete';job.stopReason='time_limit';job.canResume=true;
  await w.LeadIntelWebsiteContacts.open([{crmId:'c',name:'Finance Group',website:'https://finance.example/'}]);assert.deepEqual(posts,[]);assert.match(w.document.body.textContent,/Time limit reached · results saved/);assert.match(w.document.body.textContent,/five-minute/);
 }finally{w.LeadIntelWebsiteContacts.close();w.close();}
});

test('saved identity review and explicit identity refresh are separate from paid lookup',async()=>{
 const w=new JSDOM('<div id="website-scanning-workspace"></div>',{url:'https://app.fixture.test/customer/',runScripts:'outside-only'}).window,posts=[];
 w.LeadIntelWebsiteScanning=require('../website-scanning.js');w.LeadIntelServerBridge={workspace:{id:'w'},session:{authenticated:true,user:{id:'owner'}}};
 const person={id:'p',name:'Arija Berzina',title:'CFO',identityOrigin:'public_listing',freeResearchStatus:'complete',identitySupport:{eligible:true,kind:'professional_profile'}};
 const job={id:'j',companyId:'c',company:'Finance Group',domain:'finance.example',status:'incomplete',revision:9,identityReviewVersion:0,phase:'contacts',people:[person],channels:[],routes:[],sources:[],gaps:[],coverage:{},counts:{discovered:1,checked:1,pending:0,reads:1}};
 w.fetch=async(_url,options)=>{if(options.method==='POST'){const body=JSON.parse(options.body);posts.push(body);if(body.action==='review-identities'){job.identityReviewVersion=3;job.revision++;}}return {ok:true,json:async()=>({job})};};w.eval(fs.readFileSync(require.resolve('../website-contact-ui.js'),'utf8'));
 try{await w.LeadIntelWebsiteContacts.open([{crmId:'c',name:'Finance Group',website:'https://finance.example/'}]);assert.deepEqual(posts,[{action:'review-identities',jobId:'j',revision:9}]);assert.equal(w.document.querySelector('[data-contact-action=paid-email]').disabled,false);assert.match(w.document.body.textContent,/Matched professional profile/);
  w.document.querySelector('[data-contact-action=refresh-identities]').click();await tick();assert.deepEqual(posts[1],{action:'resume',jobId:'j',revision:10,refreshIdentities:true});assert.ok(posts.every(p=>p.action!=='paid'));
 }finally{w.LeadIntelWebsiteContacts.close();w.close();}
});

test('every contact keeps both paid buttons, a LinkedIn action and an explicit profile outcome',async()=>{
 const w=new JSDOM('<div id="website-scanning-workspace"></div>',{url:'https://app.fixture.test/customer/',runScripts:'outside-only'}).window,posts=[];
 w.LeadIntelWebsiteScanning=require('../website-scanning.js');w.LeadIntelServerBridge={workspace:{id:'w'},session:{authenticated:true,user:{id:'owner'}}};
 const base={title:'CEO',identityOrigin:'official',freeResearchStatus:'complete',identitySupport:{eligible:true}},people=[{...base,id:'a',name:'Anna Svensson',linkedinCheck:{coverageComplete:true,status:'double_checked'},publicLinkedinUrl:'https://www.linkedin.com/in/anna-svensson'},{...base,id:'b',name:'Bo Svensson',linkedinCheck:{coverageComplete:true,status:'not_found'}},{...base,id:'c',name:'Cecilia Berg',linkedinCheck:{coverageComplete:false,status:'incomplete'}},{...base,id:'d',name:'Roman Kornienko',linkedinCheck:{coverageComplete:true,status:'candidate'},linkedinReview:{candidateProfiles:[{url:'https://lv.linkedin.com/in/roman-source',title:'Роман Корниенко - CIO at Finance Group'}]}}],job={id:'j',companyId:'c',company:'Finance Group',domain:'finance.example',status:'incomplete',revision:12,identityReviewVersion:3,linkedinReviewVersion:1,people,channels:[],routes:[],sources:[],gaps:[],coverage:{},counts:{discovered:3,checked:2,review:1,pending:0,reads:2}};
 w.fetch=async(_u,o)=>{if(o.method==='POST')posts.push(JSON.parse(o.body));return {ok:true,json:async()=>({job})};};w.eval(fs.readFileSync(require.resolve('../website-contact-ui.js'),'utf8'));
 try{await w.LeadIntelWebsiteContacts.open([{crmId:'c',name:'Finance Group',website:'https://finance.example/'}]);const cards=[...w.document.querySelectorAll('.website-contact-person')];assert.equal(cards.length,4);assert.match(cards[3].textContent,/Unconfirmed profile candidates/);assert.ok(cards[3].querySelector('a[href="https://lv.linkedin.com/in/roman-source"]'));for(const card of cards){assert.equal(card.querySelectorAll('[data-contact-action=paid-email]').length,1);assert.equal(card.querySelectorAll('[data-contact-action=paid-phone]').length,1);assert.equal(card.querySelectorAll('[data-contact-action=check-identity]').length,1);assert.ok(card.querySelector('dd:last-child').textContent.trim());}
 assert.match(cards[0].textContent,/matched in two public searches/);assert.match(cards[1].textContent,/No matching profile found/);assert.match(cards[2].textContent,/LinkedIn checks incomplete/);for(const action of ['paid-email','paid-phone']){const control=cards[2].querySelector('[data-contact-action='+action+']');assert.equal(control.disabled,true);assert.match(control.title,/complete this contact’s LinkedIn searches and match checks/);}assert.equal(w.document.querySelector('.website-contact-block'),null);assert.doesNotMatch(w.document.body.textContent,/Paid lookup locked:/);
 cards[1].querySelector('[data-contact-action=check-identity]').click();await tick();assert.deepEqual(posts,[{action:'check-identity',jobId:'j',revision:12,personId:'b'}]);
 }finally{w.LeadIntelWebsiteContacts.close();w.close();}
});

test('authoritative per-person identity outcome enables both paid actions while incomplete contact searches remain visible',async()=>{
 const w=new JSDOM('<div id="website-scanning-workspace"></div>',{url:'https://app.fixture.test/customer/',runScripts:'outside-only'}).window,posts=[];
 w.LeadIntelWebsiteScanning=require('../website-scanning.js');w.LeadIntelServerBridge={workspace:{id:'w'},session:{authenticated:true,user:{id:'owner'}}};w.LeadIntelDialogs={confirm:async()=>false};
 const person={id:'selected',name:'Arija Berzina',title:'CFO',freeResearchStatus:'needs_review',identityCheck:{status:'confirmed'},paidReadiness:{eligible:true},identitySupport:{eligible:true,kind:'professional_profile'},contactResearch:{checks:{public:{status:'incomplete'}}}},job={id:'j',companyId:'c',company:'Finance Group',domain:'finance.example',status:'incomplete',revision:9,identityReviewVersion:3,linkedinReviewVersion:1,phase:'contacts',people:[person],channels:[],routes:[],sources:[],gaps:[],coverage:{},counts:{discovered:1,checked:0,review:1,pending:0,reads:1}};
 w.fetch=async(_u,o)=>{if(o.method==='POST')posts.push(JSON.parse(o.body));return {ok:true,json:async()=>({job,paidPolicy:{enabled:true,phoneEnabled:true,provider:'treg'}})};};w.eval(fs.readFileSync(require.resolve('../website-contact-ui.js'),'utf8'));
 try{await w.LeadIntelWebsiteContacts.open([{crmId:'c',name:'Finance Group',website:'https://finance.example/'}]);for(const action of ['paid-email','paid-phone']){const control=w.document.querySelector('[data-contact-action='+action+']');assert.equal(control.disabled,false);control.click();await tick();}assert.deepEqual(posts,[]);assert.equal(w.document.querySelectorAll('[data-contact-action=check-identity]').length,1);assert.match(w.document.body.textContent,/Identity confirmed · paid searches available on approval/);assert.match(w.document.body.textContent,/incomplete/);assert.equal(w.document.querySelector('.website-contact-block'),null);
 }finally{w.LeadIntelWebsiteContacts.close();w.close();}
});

test('paid email shows progress and the provider outcome beside the approved person',async t=>{
 const w=new JSDOM('<div id="website-scanning-workspace"></div>',{url:'https://app.fixture.test/',runScripts:'outside-only'}).window;
 t.after(()=>w.close());
 w.LeadIntelWebsiteScanning=require('../website-scanning.js');
 w.LeadIntelServerBridge={workspace:{id:'w'},session:{authenticated:true,user:{id:'owner'}}};
 w.LeadIntelDialogs={confirm:async()=>true};
 const people=['Jesper','Jan'].map(name=>({name,id:name,paidReadiness:{eligible:true}}));
 const job={id:'j',companyId:'c',company:'Steel',domain:'steel.example',revision:7,status:'incomplete',people,counts:{discovered:2},sources:[],routes:[],channels:[],gaps:[],coverage:{}};
 let finish,requests=0;
 w.fetch=async(_url,options)=>{
  if(options.method==='GET')return {ok:true,json:async()=>({job,paidPolicy:{provider:'treg',enabled:true}})};
  requests++;assert.equal(JSON.parse(options.body).personId,'Jesper');
  return new Promise(resolve=>{finish=resolve;});
 };
 w.eval(fs.readFileSync(require.resolve('../website-contact-ui.js'),'utf8'));
 await w.LeadIntelWebsiteContacts.open([{crmId:'c',name:'Steel',website:'https://steel.example/'}]);
 const press=()=>w.document.querySelector('[data-contact-action="paid-email"][data-person="Jesper"]').click();
 const cards=()=>[...w.document.querySelectorAll('.website-contact-person')];
 press();await tick();assert.match(cards()[0].textContent,/Looking up email with treg/);press();assert.equal(requests,1);
 finish({ok:true,json:async()=>({job,result:{reason:'No verified work email found.'}})});await tick();
 assert.match(cards()[0].querySelector('dd').textContent,/No verified work email found/);assert.doesNotMatch(cards()[1].textContent,/No verified/);
 press();await tick();finish({ok:false,json:async()=>({error:'Provider credits exhausted.'})});await tick();
 assert.match(cards()[0].querySelector('dd').textContent,/Provider credits exhausted/);
 press();await tick();finish({ok:true,json:async()=>({job,result:{contact:{work_email:'jesper@steel.example'},reason:'Work email verified.'}})});await tick();
 assert.match(cards()[0].querySelector('dd').textContent,/jesper@steel.example/);
});
// Owner decision 3 Dec 2026: Step 2 shows one Find email button; one approval runs Apollo, then Treg only if Apollo finds nothing.
for(const apolloFinds of [false,true])test('Step 2 Find email runs Apollo before Treg with one approval '+(apolloFinds?'(Apollo finds it)':'(Apollo finds nothing)'),async t=>{
 const {JSDOM}=require('jsdom'),dom=new JSDOM('<main><section id="website-scanning-workspace"></section></main>',{url:'https://leadintel.example',runScripts:'outside-only'}),w=dom.window,tick=()=>new Promise(r=>setTimeout(r,5));
 t.after(()=>w.close());
 w.LeadIntelWebsiteScanning=require('../website-scanning.js');
 w.LeadIntelServerBridge={workspace:{id:'w'},session:{authenticated:true,user:{id:'owner'}}};
 let dialogs=0;w.LeadIntelDialogs={confirm:async()=>{dialogs++;return true;}};
 const job={id:'j',companyId:'c',company:'Steel',domain:'steel.example',revision:7,status:'incomplete',people:[{name:'Jesper',id:'Jesper',paidReadiness:{eligible:true}}],counts:{discovered:1},sources:[],routes:[],channels:[],gaps:[],coverage:{}};
 const providers=[];
 w.fetch=async(_url,options)=>{
  if(options.method==='GET')return {ok:true,json:async()=>({job,paidPolicy:{provider:'treg',enabled:true,apollo:{email:true}}})};
  const body=JSON.parse(options.body);providers.push([body.provider,body.revision]);
  const next={...job,revision:job.revision+providers.length};
  return {ok:true,json:async()=>({job:next,result:body.provider==='apollo'&&!apolloFinds?{cached:true,request:{status:'not_found'},reason:'No email returned.'}:{contact:{work_email:'jesper@steel.example'}}})};
 };
 w.eval(fs.readFileSync(require.resolve('../website-contact-ui.js'),'utf8'));
 await w.LeadIntelWebsiteContacts.open([{crmId:'c',name:'Steel',website:'https://steel.example/'}]);
 assert.equal(w.document.querySelectorAll('[data-contact-action="paid-email"]').length,1);
 assert.equal(w.document.querySelectorAll('[data-contact-action="paid-apollo-email"]').length,0);
 assert.match(w.document.querySelector('[data-contact-action="paid-email"]').textContent,/Apollo, then Treg/);
 w.document.querySelector('[data-contact-action="paid-email"]').click();await tick();await tick();
 assert.equal(dialogs,1);
 assert.deepEqual(providers,apolloFinds?[['apollo',7]]:[['apollo',7],['treg',8]]);
 assert.match(w.document.querySelector('.website-contact-person dd').textContent,/jesper@steel.example/);
});
