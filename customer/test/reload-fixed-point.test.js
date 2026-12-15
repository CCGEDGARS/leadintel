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
