const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{JSDOM}=require('jsdom');
const D=require('../discovery-engine.js');
const source=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');
// Owner spec 10 Dec 2026: the website scan's Find buyers ranks up to ten managers,
// shows the four best as cards and keeps the rest in one collapsed list.
function render(count,{diagnostics,unsavedRun=false}={}){
 const people=Array.from({length:count},(_,i)=>({id:String(i),name:`Anna Buyer${i}`,publicName:`Anna Buyer${i}`,publicNameUrl:'https://example.com/kontakt',title:i%2?'Project Manager':'Procurement Director',organization:'Example'}));
 const candidate={domain:'example.com',company:'Example',crmId:'c1',websiteShortlist:true,people,peopleStatus:'complete',buyerRoles:['Procurement Director'],buyerDiscovery:{},buyerResearchJob:{id:'job1',status:'complete',revision:1},...(diagnostics?{buyerResearchProgress:{diagnostics}}:{})};
 const ctx={
  buyerCardLayouts:new WeakMap(),buyerRecheckLayouts:new WeakSet(),bridge:()=>null,
  verifiedBuyerEmail:()=>'',LeadIntelDiscovery:D,canonicalDomain:D.canonicalDomain,
  esc:v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),
  mainState:()=>({}),loadMeta:()=>({}),saveMeta:()=>{},enrichmentResults:new Map(),
  buyerCompanyRemovalPending:new Set(),buyerCompanySavePending:new Set(),buyerCompanySaved:()=>false,
  crmAuthenticated:()=>true,candidateBuyerRoles:()=>candidate.buyerRoles,personKey:(c,p)=>p.id,
  linkedInSearchUrl:()=>'',buyerQualificationHtml:()=>'',buyerContactRows:()=>'',enrichmentResultHtml:()=>'',
  prospectContactControls:()=>'',buyerResearchProgressHtml:()=>'',websiteShortlistProgress:()=>'',
  websiteRosterHtml:()=>'',pendingBuyerIdentitiesHtml:()=>'',probableNameHtml:()=>'',
  shortlistContactLines:()=>'<small>Contact details</small>',
  companyContactDossierHtml:()=>'',briefPerson:()=>null,
  discovery:{selectedProspects:[]},
  websiteBuyerPanel:{profiles:new Map(),messages:new Map(),results:new Map([['c1',{job:{id:'job1',status:'complete'}}]]),rows:[{id:'row1',crmId:'c1'}],unsaved:unsavedRun?new Set(['row1']):new Set()},
  window:{LeadIntelWebsiteScanning:{safeUrl:v=>v},LeadIntelCompanyDossierUi:null,LeadIntelAdditionalContacts:null},
 };
 vm.createContext(ctx);
 vm.runInContext(source.slice(source.indexOf('function buyerActionIdentity('),source.indexOf('function captureBuyerAction(')),ctx);
 vm.runInContext(source.slice(source.indexOf('function renderSelectedProspects('),source.indexOf('function renderPipeline(')),ctx);
 const html=ctx.renderSelectedProspects([candidate],{websitePanel:true});
 const dom=new JSDOM(`<div id="host">${html}</div>`),doc=dom.window.document;
 return {dom,doc};
}
test('nine managers render as four top cards and a collapsed list of five',()=>{
 const {dom,doc}=render(9);
 const groups=doc.querySelectorAll('.buyer-shortlist-group');
 assert.ok(groups.length>=1,'a primary group renders');
 assert.equal(groups[0].querySelectorAll('.website-shortlist-person').length,4,'four best-ranked managers show as cards');
 assert.match(groups[0].querySelector('.selected-prospect-buyers-heading strong').textContent,/4 top managers · 9 found/);
 const details=doc.querySelector('details.buyer-other-contacts');
 assert.ok(details,'remaining managers live in one disclosure');
 assert.equal(details.open,false,'the disclosure starts collapsed');
 assert.match(details.querySelector('summary').textContent,/Show remaining managers \(5\)/);
 assert.equal(details.querySelectorAll('.website-shortlist-person').length,5,'all remaining managers stay reachable');
 assert.equal(doc.querySelectorAll('[data-open-scan-person]').length,9,'every manager keeps an Open button');
 dom.window.close();
});
// Owner, 10 Dec 2026 (nordisk-staal.dk): a checked website that names nobody is a
// finding, not a failure — but the claim stays scoped to the pages actually read, and no
// provider is named as a source without evidence (Codex review on PR 1220, AGENTS.md L15).
test('a checked website with no staff names says so instead of reading as a failure',()=>{
 const {dom,doc}=render(2,{diagnostics:[{code:'staff_directory_checked',reason:'No readable staff cards were found on the official website.'}]});
 const note=[...doc.querySelectorAll('p')].find(p=>/No staff names were found on the website pages that could be read/.test(p.textContent));
 assert.ok(note,'the no-staff finding is stated plainly');
 assert.match(note.textContent,/other public sources; each card shows its own source/);
 assert.doesNotMatch(note.textContent,/Apollo|business register/,'no provider is claimed without evidence');
 assert.match(note.querySelector('button[data-read-staff]').textContent,/Check the website again/);
 dom.window.close();
});
test('an unread staff directory keeps the original wording and retry button',()=>{
 const {dom,doc}=render(2,{diagnostics:[{code:'staff_directory_checked',reason:'The official staff directory could not be read.'}]});
 const note=[...doc.querySelectorAll('p')].find(p=>/could not be read/.test(p.textContent));
 assert.ok(note);assert.match(note.querySelector('button[data-read-staff]').textContent,/Read company staff directory/);
 assert.equal(doc.querySelector('p')?.textContent.includes('No staff names were found'),false);
 dom.window.close();
});
test('four or fewer managers render without a collapsed list',()=>{
 for(const count of [1,4]){
  const {dom,doc}=render(count);
  assert.equal(doc.querySelectorAll('.website-shortlist-person').length,count);
  assert.equal(doc.querySelector('details.buyer-other-contacts'),null,'no empty disclosure renders');
  dom.window.close();
 }
});
// Owner decision, 10 Dec 2026: a fresh buyer run is a draft until saved; the result says so
// and carries the Save action. A restored saved run shows no such strip.
test('a fresh finished run is labelled Not saved with a Save buyer research button',()=>{
 const {dom,doc}=render(3,{unsavedRun:true});
 const strip=doc.querySelector('.shortlist-save');
 assert.ok(strip,'the Not saved strip renders');
 assert.match(strip.textContent,/Not saved\./);
 assert.match(strip.textContent,/Paid e-mail and phone data is kept either way/);
 assert.ok(strip.querySelector('button[data-scan-action="save-buyer-run"]'),'the Save action is on the strip');
 dom.window.close();
});
test('a saved or restored run shows no Not saved strip',()=>{
 const {dom,doc}=render(3);
 assert.equal(doc.querySelector('.shortlist-save'),null);
 dom.window.close();
});
// A small firm whose director is known from the register only: its own website still prints an address and a number.
function contactLines(inventory,person={},searching=false){
 const ctx={URL,LeadIntelDiscovery:D,canonicalDomain:D.canonicalDomain,esc:v=>String(v??''),window:{LeadIntelWebsiteScanning:{safeUrl:v=>/^https:/.test(v||'')?v:''}}};
 vm.createContext(ctx);
 vm.runInContext(source.slice(source.indexOf('function patternEmailFor('),source.indexOf('// Saved buyers of the selected companies')),ctx);
 const row={name:'Bodil Testholm',title:'Direktør',...person},candidate={domain:'example.dk',people:[row],buyerDiscovery:{officialContactInventory:inventory}};
 const dom=new JSDOM(ctx.shortlistContactLines(candidate,row,{searching}));
 return [...dom.window.document.querySelectorAll('li')].map(li=>li.textContent);
}
const mail=(value,extra={})=>({kind:'email',value,url:'https://example.dk/',type:'company_channel',purpose:'company_contact',sourceKind:'official',emailDomain:'example.dk',...extra});
const phone=(value,extra={})=>({kind:'phone',value,url:'https://example.dk/',purpose:'company_contact',sourceKind:'official',...extra});
test('a manager without own contact details shows the company address and number, named as such',()=>{
 const lines=contactLines({contacts:[],channels:[mail('bt@example.dk')],routes:[phone('+45001234'),phone('+45 00 12 34 56')]});
 assert.deepEqual(lines.slice(0,2),['Company e-mail: bt@example.dk ↗ no personal address published','Company phone: +45 00 12 34 56 ↗ no direct line published']);
});
test('a colleague, a special mailbox or an unofficial source never stands in for the company',()=>{
 const contacts=[{name:'Ove Prøvesen',publicEmail:'op@example.dk',publicPhone:'+45 00 11 11 11'}];
 const none=['E-mail: none published','Phone: no direct line published'];
 assert.deepEqual(contactLines({contacts,channels:[mail('op@example.dk'),mail('job@example.dk'),mail('anna@example.dk',{type:'named_work_listing'}),mail('x@other.dk',{emailDomain:'other.dk'}),mail('y@example.dk',{sourceKind:'public'})],routes:[phone('+45 00 11 11 11')]}),none);
 assert.deepEqual(contactLines(undefined),none);
 assert.match(contactLines({contacts,channels:[mail('ab@example.dk'),mail('info@example.dk')],routes:[]})[0],/info@example\.dk/);
});
test('own contact details stand before the company ones, and nothing is claimed while the search runs',()=>{
 const inventory={contacts:[],channels:[mail('info@example.dk')],routes:[phone('+45 00 12 34 56')]};
 assert.match(contactLines(inventory,{publicPhone:'+45 00 99 99 99',publicPhoneUrl:'https://example.dk/team'})[1],/^Phone: \+45 00 99 99 99/);
 assert.deepEqual(contactLines(inventory,{},true),[]);
});
