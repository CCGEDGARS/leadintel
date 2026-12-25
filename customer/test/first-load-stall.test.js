// Live 25 Dec 2026, first page-load stall 3.5 s: the Strategy check hashed the same Strategy up to forty times per
// question (0.8 s in three questions), people of each company were compared by re-reading every name for every pair
// (0.3 s), and the start of the saved buyer checks parsed the 2.6 MB Profile twice for each of 16 companies (0.2 s).
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vm=require('node:vm');
const S=require('../strategy-integrity.js'),D=require('../discovery-engine.js');
const ui=fs.readFileSync(path.join(__dirname,'..','discovery-ui.js'),'utf8');
const part=(start,end)=>{const from=ui.indexOf(start),to=ui.indexOf(end,from);assert.ok(from>=0&&to>from,start);return ui.slice(from,to);};

test('the content digest is SHA-256 for every length around a block and for non-Latin text',()=>{
 for(let length=0;length<200;length++){
  const text='æ😀'.repeat(3).slice(0,length%7)+'x'.repeat(length);
  assert.equal(S.digest(text),crypto.createHash('sha256').update(Buffer.from(new TextEncoder().encode(text))).digest('hex'),String(length));
 }
});

function workspace(){
 return {approved:true,website:'seller.example',targetMarkets:['Denmark'],answers:{priority_offers:'Workforce rental',ideal_customer:'Contractors'},answerStatus:{priority_offers:'user',ideal_customer:'accepted'},workspaceGoals:{},
  profile:{priorityOffers:'Workforce rental',companyName:'Seller'},scrapedSources:[{id:'s2',url:'https://seller.example/b',text:'Stålhal'},{id:'s1',url:'https://seller.example/a',text:'Montage'}],
  market:{strategyApproved:true,icps:[{id:'a',name:'A',active:true}],signals:[{id:'x',name:'New hall',keywords:'hall',active:true,weight:5},{id:'y',name:'Hiring',keywords:'job',active:true,weight:5}],researchResults:[{id:'r',url:'https://news.example/1',text:'Ny fabrik'}]}};
}
test('approvals saved by the previous release still hold, and a changed Strategy still withdraws them',()=>{
 // Written by release 4936066e for this exact workspace. If these change, every customer must approve Strategy again.
 assert.equal(S.signature(workspace()),'20261030-strategy-v1:7173fb6dbb9016861711edf72b2dc7b6e3d258171123f481f2ced51acdec1ea0');
 assert.equal(S.researchFingerprint(workspace()),'20261030-strategy-v1:research:v2:4dad63d671704928da9dd09c4128808e320bfdd5fa827b2f5cd1dcf67b1e6f3f');
 const saved=workspace();saved.market.strategyApproval=S.approval(saved,'2026-12-01T00:00:00.000Z');saved.market.researchContextFingerprint=S.researchFingerprint(saved);
 assert.equal(S.status(saved).current,true);
 const older=structuredClone(saved);older.answerStatus.priority_offers='accepted';assert.equal(S.status(older).current,true,'two names for a reviewed answer');
 const changed=structuredClone(saved);changed.website='other.example';assert.equal(S.status(changed).current,false);
 const added=structuredClone(saved);added.market.signals.push({id:'z',name:'Tender',keywords:'tender',active:true,weight:5});
 assert.deepEqual(S.researchContext(added,null).addedSignal,{id:'z',name:'Tender'});
});
test('a Strategy changed in place is seen by the next question',()=>{
 const state=workspace();state.market.strategyApproval={version:1,signature:S.VERSION+':'+'a'.repeat(64)};
 const before=S.signature(state);state.answers.ideal_customer='Fabricators';
 assert.notEqual(S.signature(state),before);assert.equal(S.signature(state),S.signature(structuredClone(state)));
});

test('one person printed with another spelling is still one person, and names are read once per text',()=>{
 const rows=[{id:'1',name:'Bent  Vestergaard Mørk',title:'CEO',organization:'Hal A/S'},{id:'2',name:'Bent Vestergaard Juul Moerk',title:'Administrerende direktør',organization:'Hal A/S'},{id:'3',name:'Lasse Hovmand',title:'Produktionschef',organization:'Hal A/S'},{id:'4',name:'Lasse Hovmand-Olsen',title:'Produktionschef',organization:'Hal A/S'},{id:'5',name:'Lasse Olsen',title:'Svejser',organization:'Hal A/S'}];
 const once=D.mergeBuyerPool(structuredClone(rows),[],{}),again=D.mergeBuyerPool(structuredClone(rows),[],{});
 assert.equal(once.length,3);assert.deepEqual(again.map(row=>row.name),once.map(row=>row.name));
});

function reader(extra={}){
 let parses=0;const store={leadintel_customer_v2_state:'{"step":5}',leadintel_customer_v2_discovery_meta:'{"smallStartVersion":1,"companyGoal":"strong_fit","visibleStep":5}'};
 const c=vm.createContext({console,JSON:{stringify:JSON.stringify,parse(text){parses++;return JSON.parse(text);}},localStorage:{getItem:key=>store[key]??null},MAIN_STORAGE_KEY:'leadintel_customer_v2_state',DISCOVERY_STORAGE_KEY:'leadintel_customer_v2_discovery',qualificationPresentationDepth:0,...extra});
 return {c,store,count:()=>parses};
}
test('the start of the saved buyer checks reads the Profile once for all companies and nothing is kept afterwards',()=>{
 const owners=Array.from({length:16},(_,i)=>({domain:'c'+i+'.example'})),seen=[];
 const r=reader({window:{LeadIntelBuyerResearchJobs:{}},crmAuthenticated:()=>true,selectedProspects:()=>owners,discovery:{pipeline:[]},canonicalDomain:value=>value,discoveryOperationContext:()=>'s',discoveryStageOpenRevision:1,automaticPublicChecks:new Set(),renderAll(){},setTimeout,clearTimeout});
 vm.runInContext(part('function mainState(){','\nfunction ')+'\n'+part('function scheduleSavedBuyerPublicChecks(){','\nasync function enrichSelectedProspect'),r.c);
 r.c.runDurableBuyerResearch=async candidate=>{seen.push([candidate.domain,r.c.mainState().step,r.c.mainState().step]);if(candidate===owners[7])r.store.leadintel_customer_v2_state='{"step":6}';};
 r.c.scheduleSavedBuyerPublicChecks();
 assert.equal(seen.length,16);assert.equal(r.count(),2,'once, and once more after the stored text changed');
 assert.equal(seen[7][1],5);assert.equal(seen[8][1],6);
 r.c.mainState();r.c.mainState();assert.equal(r.count(),4,'later reads are their own');
});
test('a drawing reads the page record once per text, and a caller cannot change it for the next one',()=>{
 const r=reader();vm.runInContext(part('function withDiscoveryMetaDefaults','function saveMeta(meta){'),r.c);
 r.c.loadMeta();r.c.loadMeta();assert.equal(r.count(),2,'outside a drawing every read is its own');
 r.c.qualificationPresentationDepth=1;
 const first=r.c.loadMeta();first.visibleStep=9;first.extra=1;
 assert.equal(r.c.loadMeta().visibleStep,5);assert.equal(r.c.loadMeta().extra,undefined);assert.equal(r.count(),3);
 r.store.leadintel_customer_v2_discovery_meta='{"smallStartVersion":1,"companyGoal":"strong_fit","visibleStep":6}';
 assert.equal(r.c.loadMeta().visibleStep,6);assert.equal(r.count(),4);
});
