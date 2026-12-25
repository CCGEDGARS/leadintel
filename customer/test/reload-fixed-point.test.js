const test=require('node:test'),assert=require('node:assert/strict');
globalThis.window=globalThis;require('../evidence-policy.js');const D=require('../discovery-engine.js');
// Live 15 Dec: after PR 1311 each page load still saved once. Loading must give back exactly
// what the page saved, or the next writer flips it again.
test('a merged person keeps the name that belongs to the winning source page, in either order',()=>{
 const linkedIn={id:'p1',name:'Anna Berg',publicName:'Anna Berg',title:'CEO',organization:'Example',publicNameUrl:'https://dk.linkedin.com/in/anna-berg',publicLinkedinUrl:'https://dk.linkedin.com/in/anna-berg',identityStatus:'confirmed',identitySource:'public'};
 const official={id:'p1',name:'Anna Marie Berg',publicName:'Anna Marie Berg',title:'CEO',organization:'Example',publicNameUrl:'https://example.com/team',identityStatus:'confirmed',identitySource:'public'};
 const pair=rows=>rows.map(p=>[p.publicName,p.publicNameUrl]);
 const first=pair(D.mergeBuyerPool([linkedIn],[official],{decisionMakers:'CEO'})),second=pair(D.mergeBuyerPool([official],[linkedIn],{decisionMakers:'CEO'}));
 assert.deepEqual(first,[['Anna Marie Berg','https://example.com/team']]);assert.deepEqual(second,first);
});
test('a short provider record from a run or the CRM copy loads back unchanged',()=>{
 const providerStatus={identity:{status:'complete',results:17,accepted:17}};
 const row={company:'Example',domain:'example.com',buyerSearchMode:'user_selected_target',people:[],evidence:[],buyerDiscovery:{providerStatus}};
 const once=D.normalizeDiscoveryState({selectedProspects:[row]});
 assert.deepEqual(once.selectedProspects[0].buyerDiscovery.providerStatus,providerStatus);
 const text=JSON.stringify(once);assert.equal(JSON.stringify(D.normalizeDiscoveryState(JSON.parse(text))),text);
});
test('a full provider record still drops unknown providers and bad values',()=>{
 const row={company:'Example',domain:'example.com',buyerSearchMode:'user_selected_target',people:[],evidence:[],buyerDiscovery:{providerStatus:{firecrawl:{status:'bogus',results:999,sources:['firecrawl','evil']},other:{status:'complete'}}}};
 const status=D.normalizeDiscoveryState({selectedProspects:[row]}).selectedProspects[0].buyerDiscovery.providerStatus;
 assert.deepEqual(status,{firecrawl:{sources:['firecrawl'],status:'pending',results:200}});
});
test('a register extract never becomes the source of a row with another title, so loading keeps the merged person',()=>{
 // Live 15 Dec, Arnborg Kleinsmedie: the CVR row ("Administrerende direktør") and the LinkedIn
 // row ("CEO") share one id. The register URL won the merge, loading dropped it as the source of
 // a "CEO" record, and the next merge restored it: the CEO was re-assessed and saved on every load.
 const url='https://apicvr.dk/api/v1/27468624';
 const registry={id:'registry-example-anna',name:'Anna Marie Berg',publicName:'Anna Marie Berg',title:'Administrerende direktør',organization:'Example A/S',publicNameUrl:url,companyContactSource:'registry',identityStatus:'confirmed',identitySource:'public',corporateRoleEvidence:{version:1,sourceKind:'registry',url,company:'Example A/S',title:'Administrerende direktør',quote:'Anna Marie Berg, Administrerende direktør, Example A/S',checkedAt:'2026-11-25T21:00:00.000Z'}};
 const linkedIn={id:'registry-example-anna',name:'Anna Berg',publicName:'Anna Berg',title:'CEO',organization:'Example A/S',publicNameUrl:'https://dk.linkedin.com/in/anna-berg',publicLinkedinUrl:'https://dk.linkedin.com/in/anna-berg',companyContactSource:'public_identity',identityStatus:'confirmed',identitySource:'public',corporateRoleEvidence:registry.corporateRoleEvidence};
 for(const rows of [[registry,linkedIn],[linkedIn,registry]]){
  const merged=D.mergeBuyerPool([structuredClone(rows[0])],[structuredClone(rows[1])],{decisionMakers:'CEO'});
  const state={selectedProspects:[{company:'Example A/S',domain:'example.dk',buyerSearchMode:'user_selected_target',evidence:[],people:merged}]};
  const once=D.normalizeDiscoveryState(state),person=once.selectedProspects[0].people[0];
  assert.ok(person.publicName&&person.publicNameUrl,'loading keeps a sourced name: '+JSON.stringify([merged[0].title,merged[0].publicName,merged[0].publicNameUrl]));
  assert.equal(person.publicNameUrl,merged[0].publicNameUrl);assert.equal(person.publicName,merged[0].publicName);
  const text=JSON.stringify(once);assert.equal(JSON.stringify(D.normalizeDiscoveryState(JSON.parse(text))),text);
 }
});
// The page stores one canonical form: saving writes what the next load produces. Live 15 Dec,
// after PRs 1311-1313 the stored copy and the loaded copy still differed in ~1,800 fields
// (sparse pool rows, merged duplicate people, a register source under another title), so every
// reload's first writer saved again.
function pageHarness(){
 const fs=require('node:fs'),vm=require('node:vm'),source=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');
 const store=new Map();let writes=0,dirty=0;
 const ctx={LeadIntelDiscovery:D,DISCOVERY_STORAGE_KEY:'discovery',mainState:()=>({profile:{decisionMakers:'CEO'}}),
  localStorage:{getItem:key=>store.has(key)?store.get(key):null,setItem:(key,value)=>{writes++;store.set(key,String(value));}},
  window:{dispatchEvent:()=>{dirty++;}},CustomEvent:class{constructor(type){this.type=type;}},JSON,String,Set,Map,Array,Object,Number,Boolean};
 vm.createContext(ctx);
 vm.runInContext('let recoveredInterruptedRun=false;let canonicalDiscoveryCache={raw:null,next:null,stored:null};var discovery={};',ctx);
 for(const name of ['canonicalDiscovery','loadDiscovery','sameLoadedForm','saveDiscovery']){
  const start=source.search(new RegExp(`function ${name}\\(`)),tail=source.slice(start+1),next=tail.search(/\n(?:async )?function |\nlet /);
  assert.ok(start>=0&&next>=0,name);vm.runInContext(source.slice(start,start+1+next),ctx);
 }
 return {ctx,store,get writes(){return writes;},get dirty(){return dirty;}};
}
function arnborgShape(){
 const url='https://apicvr.dk/api/v1/27468624',evidence={version:1,sourceKind:'registry',url,company:'Example A/S',title:'Administrerende direktør',quote:'Example A/S · Administrerende direktør · Anna Marie Berg',checkedAt:'2026-11-27T09:12:27.863Z'};
 const id='registry-example-dk-anna-marie-berg',base={organization:'Example A/S',identityStatus:'confirmed',nameVerification:'confirmed',identitySource:'public',corporateRoleEvidence:evidence};
 const registry={...base,id,name:'Anna Marie Berg',publicName:'Anna Marie Berg',title:'Administrerende direktør',publicNameUrl:url,companyContactSource:'registry'};
 // The same person under the same id, read again as a LinkedIn "CEO" and once stored with the register page as its source.
 const ceoRegister={...base,id,name:'Anna Berg',publicName:'Anna Marie Berg',title:'CEO',publicNameUrl:url,companyContactSource:'public_identity'};
 const ceoLinkedIn={...base,id,name:'Anna Berg',publicName:'Anna Berg',title:'CEO',publicNameUrl:'https://dk.linkedin.com/in/anna-berg',publicLinkedinUrl:'https://dk.linkedin.com/in/anna-berg',companyContactSource:'public_identity'};
 // A sparse pool checkpoint and diagnostics as a finished Find buyers run writes them.
 const sparse={id:'public-example-dk-team-bo-lund',name:'Bo Lund',publicName:'Bo Lund',title:'Production Manager',organization:'Example A/S',publicNameUrl:'https://example.dk/team',companyContactSource:'official_staff',identityStatus:'confirmed'};
 return {company:'Example A/S',domain:'example.dk',website:'https://example.dk/',buyerSearchMode:'user_selected_target',evidence:[],buyerRoles:'CEO; Production Manager',peopleStatus:'complete',
  people:[ceoRegister,registry,ceoLinkedIn,structuredClone(sparse)],
  buyerDiscovery:{companyContacts:[registry],pool:[ceoLinkedIn,sparse],resultDiagnostics:[{source:'identity',title:'CEO',parsedName:'Anna',accepted:true}],lastError:{name:'BUYER_JOB_CONTEXT_MISMATCH',message:'Saved research does not match.',phase:'done'}}};
}
test('the loaded (canonical) form of discovery is a fixed point of loading',()=>{
 const page=pageHarness();
 page.ctx.discovery={selectedProspects:[arnborgShape()],candidates:[],potentialMatches:[],pipeline:[]};
 page.ctx.saveDiscovery();
 const stored=page.store.get('discovery');assert.ok(stored);
 const once=JSON.stringify(page.ctx.canonicalDiscovery(JSON.parse(stored)));
 assert.equal(JSON.stringify(page.ctx.canonicalDiscovery(JSON.parse(once))),once,'loading the loaded form must change nothing');
 for(const person of JSON.parse(once).selectedProspects[0].people)
  if(person.publicNameUrl==='https://apicvr.dk/api/v1/27468624')assert.equal(person.title,'Administrerende direktør','a register page sources only its registered title');
});
test('a reload whose writers re-add sparse rows and the same mismatch note saves nothing',()=>{
 const page=pageHarness();
 page.ctx.discovery={selectedProspects:[arnborgShape()],candidates:[],potentialMatches:[],pipeline:[]};
 page.ctx.saveDiscovery();const stored=page.store.get('discovery'),writes=page.writes,dirty=page.dirty;
 for(let reload=0;reload<3;reload++){
  page.ctx.discovery=page.ctx.loadDiscovery();
  const owner=page.ctx.discovery.selectedProspects[0],fresh=arnborgShape();
  // What the boot writers do: the restore puts the run's sparse checkpoint back, onMismatch rewrites its note.
  owner.buyerDiscovery={...owner.buyerDiscovery,pool:fresh.buyerDiscovery.pool,resultDiagnostics:fresh.buyerDiscovery.resultDiagnostics,lastError:{...fresh.buyerDiscovery.lastError}};
  page.ctx.saveDiscovery();
  assert.equal(page.writes,writes,'reload '+reload+' rewrote the stored discovery');assert.equal(page.dirty,dirty);
  assert.equal(page.store.get('discovery'),stored);
 }
});
test('a real edit after a reload is still stored',()=>{
 const page=pageHarness();
 page.ctx.discovery={selectedProspects:[arnborgShape()],candidates:[],potentialMatches:[],pipeline:[]};
 page.ctx.saveDiscovery();const writes=page.writes;
 page.ctx.discovery=page.ctx.loadDiscovery();page.ctx.discovery.selectedProspects[0].people.find(p=>p.name==='Bo Lund').kept=true;
 page.ctx.saveDiscovery();
 assert.equal(page.writes,writes+1);assert.equal(JSON.parse(page.store.get('discovery')).selectedProspects[0].people.find(p=>p.name==='Bo Lund').kept,true);
});
test('unticking Add to flow or Keep is stored and survives a reload when the run checkpoint still has it on',()=>{
 const page=pageHarness(),shape=arnborgShape(),ticked={flowConfirmEmail:true,flowSelected:true,kept:true,keptAt:'2026-12-15T10:00:00.000Z'};
 Object.assign(shape.people.find(p=>p.name==='Bo Lund'),ticked);Object.assign(shape.buyerDiscovery.pool.find(p=>p.name==='Bo Lund'),ticked);
 page.ctx.discovery={selectedProspects:[shape],candidates:[],potentialMatches:[],pipeline:[]};
 page.ctx.saveDiscovery();const writes=page.writes;
 page.ctx.discovery=page.ctx.loadDiscovery();
 const bo=page.ctx.discovery.selectedProspects[0].people.find(p=>p.name==='Bo Lund');assert.equal(bo.flowConfirmEmail,true);
 // What toggleBuyerContactFlow and the Keep button change: only the visible row, never the pool checkpoint.
 bo.flowConfirmEmail=false;bo.flowEmailCompletedFor='';bo.kept=false;bo.keptAt='';bo.flowSelected=false;
 page.ctx.saveDiscovery();
 assert.equal(page.writes,writes+1,'the untick must be stored');
 for(let reload=0;reload<2;reload++){
  page.ctx.discovery=page.ctx.loadDiscovery();
  const again=page.ctx.discovery.selectedProspects[0].people.find(p=>p.name==='Bo Lund');
  assert.equal(Boolean(again.flowConfirmEmail),false,'reload '+reload+' turned Add to flow back on');
  assert.equal(Boolean(again.kept),false,'reload '+reload+' kept the person again');
  assert.equal(Boolean(again.flowSelected),false);
 }
});
test('a buyer whose only identity source is an accepted external read keeps it through loading',()=>{
 const page=pageHarness(),url='https://news.example.org/2026/anna-berg-ceo';
 const person={id:'public-example-dk-anna-berg',name:'Anna Berg',publicName:'Anna Berg',title:'CEO',organization:'Example A/S',publicNameUrl:url,identityStatus:'confirmed',nameVerification:'confirmed',identitySource:'public'};
 const candidate={company:'Example A/S',domain:'example.dk',website:'https://example.dk/',buyerSearchMode:'user_selected_target',evidence:[],buyerRoles:'CEO',peopleStatus:'complete',people:[structuredClone(person)],
  buyerDiscovery:{companyContacts:[],pool:[structuredClone(person)],resultDiagnostics:[{source:'identity',url,parsedName:'Anna Berg',parsedCompany:'Example A/S',parsedTitle:'CEO',companyVerification:'complete',roleMatching:'complete',accepted:true}]}};
 page.ctx.discovery={selectedProspects:[candidate],candidates:[],potentialMatches:[],pipeline:[]};
 page.ctx.saveDiscovery();
 for(let reload=0;reload<2;reload++){
  const loaded=page.ctx.loadDiscovery().selectedProspects[0].people.find(row=>row.name==='Anna Berg');
  assert.ok(loaded,'reload '+reload+' lost the buyer');assert.equal(loaded.publicNameUrl,url,'reload '+reload+' dropped the accepted identity source');
 }
});
test('merging a source-less CEO row with its register row never fills in the register page under the CEO title',()=>{
 const shape=arnborgShape(),registry=shape.people[1];
 // What loading leaves of the stored "CEO with register page" row: name source dropped.
 const ceo={...shape.people[0],publicName:'',publicNameUrl:''};
 for(const rows of [[ceo,registry],[registry,ceo]]){
  const merged=D.mergeBuyerPool([structuredClone(rows[0])],[structuredClone(rows[1])],{decisionMakers:'CEO'});
  for(const person of merged)if(person.publicNameUrl===registry.publicNameUrl)assert.equal(person.title,'Administrerende direktør',JSON.stringify([person.title,person.publicName]));
 }
});
test('loading twice equals loading once for a row whose register source is dropped',()=>{
 const shape=arnborgShape(),state={selectedProspects:[{...shape,people:[shape.people[0]]}]};
 const once=JSON.stringify(D.normalizeDiscoveryState(state));
 assert.equal(JSON.stringify(D.normalizeDiscoveryState(JSON.parse(once))),once);
 assert.equal(JSON.parse(once).selectedProspects[0].people[0].companyContactSource,'');
});

test('an idle stale tab must not roll back a newer Keep edit or recreate a cleared section',()=>{
 const first=pageHarness(),stale=pageHarness(),key='discovery';
 first.store.set(key,JSON.stringify({selectedProspects:[arnborgShape()]}));
 stale.ctx.localStorage=first.ctx.localStorage;
 for(const tab of [first,stale])tab.ctx.discovery=tab.ctx.loadDiscovery();
 first.ctx.discovery.selectedProspects[0].people.find(p=>p.name==='Bo Lund').kept=true;
 first.ctx.saveDiscovery();
 const edited=first.store.get(key);
 assert.equal(JSON.parse(edited).selectedProspects[0].people.find(p=>p.name==='Bo Lund').kept,true);
 for(let i=0;i<2;i++){
  stale.ctx.discovery.selectedProspects[0].buyerDiscovery.pool=arnborgShape().buyerDiscovery.pool;
  stale.ctx.saveDiscovery();
  assert.equal(first.writes,1,'idle writer rolled back the other tab');
  assert.equal(first.store.get(key),edited);
 }
 first.store.delete(key);
 stale.ctx.saveDiscovery();
 assert.equal(first.store.has(key),false);
 assert.equal(stale.dirty,0);
});

// Independent JS contexts with the real persistence controller and server bridge.
// Transport is controlled. Flush only when the controller finds a pending edit.
test('three independent opens, one edit, offline retry and fresh read',async()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const key='leadintel_customer_v2_discovery',main={website:'https://seller.example'};
 let version=3,puts=0,offline=false,payload={main,discovery:{selectedProspects:[arnborgShape()]},outreach:{},delivery:{},meta:{discovery:{}}};
 const fetchImpl=async(input,opts)=>{
  assert.equal(opts.method,'PUT');if(offline)throw Error('offline');
  const body=JSON.parse(opts.body);assert.equal(body.version,version);puts++;payload=body.payload;return Response.json({saved:true,version:++version});
 };
 async function tab(){
  const values=new Map([['leadintel_customer_v2_workspace','w1']]);
 const events=[],timers=new Map();let id=0;
 const storage={getItem:key=>values.get(key)??null,setItem(key,value){values.set(key,String(value));},removeItem:key=>values.delete(key)};
 const root={console,URL,Request,Response,Headers,FormData,Blob,Date,Promise,localStorage:storage,sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},location:{href:'https://leadintel.ccgroup.lv/customer/',reload(){events.push('reload');}},fetch:fetchImpl,document:{readyState:'loading',getElementById:()=>null,querySelector:()=>null,addEventListener(){}},addEventListener(){},dispatchEvent:e=>events.push(e.type),setTimeout(fn){timers.set(++id,fn);return id;},clearTimeout:id=>timers.delete(id),CustomEvent:class{constructor(type){this.type=type;}}};
  root.window=root;root.globalThis=root;
  for(const name of ['workspace-sync','workspace-persistence','server-bridge']){
   vm.runInNewContext(fs.readFileSync(require.resolve('../'+name+'.js'),'utf8'),root);
  }
  Object.assign(root.LeadIntelServerBridge,{ready:true,workspace:{id:"w1"},session:{authenticated:true},stateVersion:version,conflict:false,conflictState:null});
  values.set('leadintel_customer_v2_state',JSON.stringify(main));values.set(key,JSON.stringify(payload.discovery));
  const wp=root.LeadIntelWorkspacePersistence;
  await wp.snapshotFromServerPayload(payload,{workspaceId:'w1',version,localData:wp.currentWorkspaceData(),dirty:false});
  const {ctx}=pageHarness();ctx.DISCOVERY_STORAGE_KEY=key;ctx.localStorage=root.localStorage;
  ctx.discovery=ctx.loadDiscovery();
  ctx.discovery.selectedProspects[0].buyerDiscovery.pool=arnborgShape().buyerDiscovery.pool;
  const flush=async()=>{ctx.saveDiscovery();if(wp.hasUnsavedChanges())await root.LeadIntelServerBridge.saveNow({saveIntent:true,explicitSave:true})};
  const buyer=ctx.discovery.selectedProspects[0].people.find(p=>p.name==='Bo Lund');
  return {buyer,flush,values};
 }
 for(let i=0;i<3;i++){let t=await tab();await t.flush()}
 assert.equal(puts,0);assert.equal(version,3);
 let t=await tab();t.buyer.kept=true;await t.flush();await t.flush();assert.equal(puts,1);assert.equal(version,4);
 t=await tab();assert.equal(t.buyer.kept,true);t.buyer.kept=false;offline=true;
 await assert.rejects(t.flush);assert.equal(JSON.parse(t.values.get(key)).selectedProspects[0].people.find(p=>p.name==='Bo Lund').kept,false);
 offline=false;await t.flush();assert.equal(puts,2);assert.equal((await tab()).buyer.kept,false);
});
test('simultaneous different buyer edits',()=>{
 const first=pageHarness(),second=pageHarness(),key='discovery';
 first.store.set(key,JSON.stringify({selectedProspects:[arnborgShape()]}));
 second.ctx.localStorage=first.ctx.localStorage;
 for(const tab of [first,second]){tab.ctx.window.LeadIntelWorkspaceSync=require('../workspace-sync.js');tab.ctx.discovery=tab.ctx.loadDiscovery()}
 const people=tab=>tab.ctx.discovery.selectedProspects[0].people;
 people(first).find(p=>p.name==='Bo Lund').kept=true;
 people(second).find(p=>p.name!=='Bo Lund').kept=true;
 first.ctx.saveDiscovery();second.ctx.saveDiscovery();
 const reopened=first.ctx.loadDiscovery().selectedProspects[0].people;
 assert.equal(reopened.filter(p=>p.kept).length,2)
})
test('a stale edit cannot replace another workspace or an overlapping manual edit',()=>{
 const first=pageHarness(),second=pageHarness(),key='discovery';
 first.store.set(key,JSON.stringify({selectedProspects:[arnborgShape()]}));
 first.store.set('leadintel_customer_v2_workspace','one');
 second.ctx.localStorage=first.ctx.localStorage;
 for(const tab of [first,second]){
  tab.ctx.window.LeadIntelWorkspaceSync=require('../workspace-sync.js');
  tab.ctx.discovery=tab.ctx.loadDiscovery();
 }
 const bo=tab=>tab.ctx.discovery.selectedProspects[0].people.find(p=>p.name==='Bo Lund');
 for(const tab of [first,second])bo(tab).publicPhoneUrl='https://example.dk/team';
 bo(first).publicPhone='+45 11111111';first.ctx.saveDiscovery();
 const stored=first.store.get(key);
 bo(second).publicPhone='+45 22222222';
 assert.throws(()=>second.ctx.saveDiscovery(),{code:'DISCOVERY_EDIT_CONFLICT'});
 assert.equal(first.store.get(key),stored);
 assert.equal(bo(second).publicPhone,'+45 22222222');
 first.store.set('leadintel_customer_v2_workspace','two');
 bo(first).kept=true;
 assert.throws(()=>first.ctx.saveDiscovery(),{code:'DISCOVERY_EDIT_CONFLICT'});
 assert.equal(first.store.get(key),stored);
});
// Live 24 Dec 2026: one page load settled the 6 MB section three times (one load, two CRM repairs), ~0.9 s each, and
// parsed the 2.6 MB Profile and Strategy once per company while doing it.
test('settling the section again works only on the companies that changed, with the same result',()=>{
 const page=pageHarness();let reads=0,merges=0;
 page.ctx.mainState=()=>{reads++;return {profile:{decisionMakers:'CEO'}};};
 page.ctx.LeadIntelDiscovery={...D,mergeBuyerPool:(...args)=>{merges++;return D.mergeBuyerPool(...args);}};
 const company=n=>({...arnborgShape(),company:`Example ${n} A/S`,domain:`example${n}.dk`,website:`https://example${n}.dk/`});
 const section={selectedProspects:[1,2,3,4].map(company),candidates:[],potentialMatches:[],pipeline:[]};
 const settle=value=>JSON.parse(JSON.stringify(page.ctx.canonicalDiscovery(structuredClone(value))));
 const clockless=value=>JSON.stringify(value).replace(/"assessedAt":"[^"]*"/g,'');
 const first=settle(section);assert.equal(merges,4);assert.equal(reads,1,'Profile and Strategy are read once for the section');
 const again=settle(section);assert.equal(merges,4,'an unchanged section reuses every company');assert.deepEqual(again,first);
 // A reused company is a copy: changing the result never changes the next reading.
 const live=page.ctx.canonicalDiscovery(structuredClone(section));live.selectedProspects[0].people.length=0;live.selectedProspects[0].buyerRoles='x';
 assert.deepEqual(settle(section),first);
 const edited=structuredClone(section);edited.selectedProspects[2].people[3].kept=true;
 merges=0;const next=settle(edited);assert.equal(merges,1,'only the edited company is settled again');
 const fresh=pageHarness();
 assert.equal(clockless(next),clockless(fresh.ctx.canonicalDiscovery(structuredClone(edited))),'reuse gives what a full reading gives');
 assert.ok(next.selectedProspects[2].people.some(person=>person.kept));
 // Other buyer roles in the Strategy settle every company again.
 page.ctx.mainState=()=>({profile:{decisionMakers:'Production Manager'},market:{}});merges=0;
 const rolesNow=structuredClone(edited);for(const row of rolesNow.selectedProspects)delete row.buyerRoles;
 const other=settle(rolesNow);assert.equal(merges,4);assert.equal(other.selectedProspects[0].buyerRoles,'Production Manager');
 // A company that left the list is forgotten.
 settle({...section,selectedProspects:[company(1)]});assert.deepEqual([...page.ctx.canonicalDiscovery.companies.keys()],['example1.dk']);
});
