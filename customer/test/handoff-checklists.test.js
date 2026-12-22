const test=require('node:test');
const assert=require('node:assert/strict');
const M=require('../company-lists.js');
const B=require('../research-brief.js');

// 6 Dec 2026, the owner (Layer-3 quality gates, built as code). Each handoff between steps is checked against what
// the next step needs: Companies → Buyers against a complete company brief, Buyers → Messages against the buyer
// evidence a message uses. Advisory only — the checks name what is thin, they never block or change research.

const strong={company:'Nordisk Stål',domain:'nordisk.dk',website:'https://nordisk.dk/',score:86,
 matches:[{kind:'profile',name:'Steel fabricator',url:'https://nordisk.dk/om-os',quote:'We run our own welding workshop.'}],
 quality:{reason:'Own workshop confirmed on the company site.'},commercialFit:{reason:'Buys overflow fabrication in peak periods.'},
 target:{checks:[{key:'employees',status:'match',detail:'45 employees'},{key:'registry',status:'match',detail:'Registered: CVR 12345678'}],register:{registry:'CVR',id:'12345678',name:'Nordisk Stål ApS'}}};

test('a complete list row passes every company brief check',()=>{
 const h=M.companyHandoff(strong);
 assert.equal(h.status,'complete');
 assert.equal(h.passed,h.total);
 assert.equal(h.total,7);
 assert.equal(h.summary,'Complete brief · all 7 checks pass');
 assert.equal(h.items.find(i=>i.key==='register').detail,'CVR · 12345678 · Nordisk Stål ApS');
});

test('a thin row names exactly what is missing, in plain words',()=>{
 const h=M.companyHandoff({...strong,score:72,quality:null,commercialFit:{},target:{checks:[{key:'employees',status:'unknown',detail:'No published figure'}],register:null}});
 assert.equal(h.status,'thin');
 assert.equal(h.summary,'2 of 7 brief checks pass · missing evidence review, strong fit, commercial reason, criteria confirmation, register identity');
 assert.match(h.items.find(i=>i.key==='score').detail,/^Scored 72\/100 — below strong fit$/);
 assert.match(h.items.find(i=>i.key==='criteria').detail,/^Not confirmed: Employees — No published figure$/);
});

test('rows without target criteria are not judged on criteria they never had',()=>{
 const {target,...noTarget}=strong;
 const h=M.companyHandoff(noTarget);
 assert.equal(h.total,5);
 assert.equal(h.status,'complete');
 assert.ok(!h.items.some(i=>i.key==='register'||i.key==='criteria'));
});

test('rows without target criteria still show what the business register said',()=>{
 // 22 Dec 2026, the owner: official registers are checked on every search, and an unreachable register is said plainly.
 const {target,...noTarget}=strong;
 const found=M.companyHandoff({...noTarget,register:{status:'found',registry:'DK-CVR',id:'12345678',name:'Nordisk Stål ApS',statusLabel:'NORMAL',ownerConfirmed:true}});
 assert.equal(found.total,6);
 assert.equal(found.items.find(i=>i.key==='register').detail,'DK-CVR · 12345678 · Nordisk Stål ApS · NORMAL');
 const down=M.companyHandoff({...noTarget,register:{status:'unavailable',registry:'DK-CVR'}});
 assert.equal(down.items.find(i=>i.key==='register').status,'gap');
 assert.match(down.items.find(i=>i.key==='register').detail,/could not be reached/);
 // Codex P2 on #1391: an agency's printed CVR number is found but never certified as the company's identity.
 const agency=M.companyHandoff({...noTarget,register:{status:'found',registry:'DK-CVR',id:'22334455',name:'PIXELVÆRK ApS',ownerConfirmed:false}});
 assert.equal(agency.items.find(i=>i.key==='register').status,'gap');
 assert.match(agency.items.find(i=>i.key==='register').detail,/not confirmed as this company’s own/);
});

test('unsafe or missing sources never count as fit evidence',()=>{
 const h=M.companyHandoff({...strong,website:'javascript:alert(1)',matches:[{url:'ftp://x',quote:'q'},{url:'https://nordisk.dk/',quote:'  '}]});
 assert.equal(h.items.find(i=>i.key==='website').status,'gap');
 assert.equal(h.items.find(i=>i.key==='evidence').status,'gap');
});

const brief={buyer:{name:'Mette Hansen',title:'Production Manager',verified:true},facts:[{quote:'We are building a new hall.'}],signalSelection:{usable:true},hypotheses:[{text:'Steel installation may be relevant.'}]};

test('a fully evidenced buyer is ready for Messages',()=>{
 const h=B.messageHandoff(brief);
 assert.equal(h.status,'ready');
 assert.equal(h.summary,'Ready for Messages · all 4 checks pass');
});

test('a thin buyer brief explains what the message will lack',()=>{
 const h=B.messageHandoff({...brief,buyer:{...brief.buyer,verified:false},signalSelection:null,hypotheses:[]});
 assert.equal(h.status,'thin');
 assert.equal(h.summary,'1 of 4 message checks pass · missing role confirmation, sourced opening, offer relevance');
 assert.match(h.items.find(i=>i.key==='opening').detail,/1 sourced company fact, but none is a current, unqualified development/);
 assert.match(h.items.find(i=>i.key==='relevance').detail,/Add priority offers to your Profile/);
 const none=B.messageHandoff({...brief,facts:[],signalSelection:null,hypotheses:[]});
 assert.match(none.items.find(i=>i.key==='opening').detail,/^No sourced company fact yet/);
});

test('no selected buyer means no message check',()=>{
 assert.equal(B.messageHandoff({facts:[]}),null);
 assert.equal(B.messageHandoff(null),null);
});

test('the Message brief renders both checks through the real modules',()=>{
 globalThis.LeadIntelCompanyLists=M;
 try{
  const ui=require('../company-dossier-ui.js');
  const candidate={company:'Nordisk Stål',domain:'nordisk.dk',people:[],companyListEvidence:{...strong,quality:null}};
  const html=ui.briefHtml(candidate,{profile:{priorityOffers:'steel installation'},person:{id:'p1',name:'Mette Hansen',title:'Production Manager'}});
  assert.match(html,/Handed over from Companies:<\/strong> 6 of 7 brief checks pass · missing evidence review/);
  assert.match(html,/Ready for Messages:<\/strong> 1 of 4 message checks pass/);
  assert.match(html,/data-handoff-status="thin"/);
  const plain=ui.briefHtml({company:'X',domain:'x.dk',people:[]},{});
  assert.doesNotMatch(plain,/handoff-check/);
 }finally{delete globalThis.LeadIntelCompanyLists;}
});

test('checks are versioned so a later rubric change is traceable',()=>{
 assert.equal(M.HANDOFF_VERSION,'company-handoff-20261206-v1');
 assert.equal(B.HANDOFF_VERSION,'message-handoff-20261206-v1');
});

test('the Companies check survives the Buyers save/reload normalization',()=>{
 const D=require('../discovery-engine.js');
 const thin={...strong,quality:null};
 const handoff=M.companyHandoff(thin);
 const state=D.normalizeDiscoveryState({selectedProspects:[{company:'Nordisk Stål',domain:'nordisk.dk',website:'https://nordisk.dk/',market:'Denmark',people:[],buyerSearchMode:'user_selected_target',companyListEvidence:thin,companyListHandoff:handoff}]});
 const kept=state.selectedProspects[0];
 assert.equal(kept.companyListEvidence,undefined,'the raw row is still narrowed on reload');
 assert.deepEqual(kept.companyListHandoff,handoff);
 const again=D.normalizeDiscoveryState(JSON.parse(JSON.stringify(state))).selectedProspects[0];
 assert.deepEqual(again.companyListHandoff,handoff);
 globalThis.LeadIntelCompanyLists=M;
 try{
  const html=require('../company-dossier-ui.js').briefHtml(again,{});
  assert.match(html,/Handed over from Companies:<\/strong> 6 of 7 brief checks pass · missing evidence review/);
 }finally{delete globalThis.LeadIntelCompanyLists;}
});

test('a stored check is bounded and cannot claim keys or statuses outside the rubric',()=>{
 const D=require('../discovery-engine.js');
 assert.equal(D.safeCompanyListHandoff({version:'other',items:[{key:'website',status:'pass'}]}),null);
 const s=D.safeCompanyListHandoff({version:'company-handoff-20261206-v1',summary:'x',items:[{key:'website',status:'pass',label:'Official website',detail:'a.dk'},{key:'invented',status:'pass'},{key:'score',status:'maybe'},{key:'review',status:'gap',label:'Evidence review recorded',detail:'d'.repeat(900)}]});
 assert.deepEqual(s.items.map(i=>i.key),['website','review']);
 assert.equal(s.items[1].detail.length,300);
 assert.equal(s.status,'thin');
});
