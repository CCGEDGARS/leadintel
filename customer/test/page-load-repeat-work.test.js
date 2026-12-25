// Live 25 Dec 2026, 2.6 MB Profile and Strategy, 6 MB Companies: while a page loads the progress map was drawn 7 times
// (2.3 s, half of each save), the page check ran 16 times (1.4 s writing out and hashing its inputs) and the full buyer
// quality assessment ran 224 times (3.6 s) to answer "does any company pass?".
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const D=require('../discovery-engine.js'),Q=require('../page-quality.js');
const {fixture,reviewed}=require('./buyer-quality-supervisor.test.js');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const DISCOVERY='leadintel_customer_v2_discovery',MAIN='leadintel_customer_v2_state';

test('the short question "does it pass" gives the same answer as the full assessment',()=>{
 const email={confirmedEmail:person=>person.id+'@example.com'},later=new Date(Date.now()+31*86400000).toISOString();
 const change={
  passing:()=>{},
  'no AI review':c=>{delete c.publicResearch.aiReview;},
  'partial AI review':c=>{c.publicResearch.aiReview.status='partial';},
  'AI finding':c=>{c.publicResearch.aiReview.findings=[{person_id:'p0',reason:'Check the title'}];},
  'AI conflict':c=>{c.publicResearch.aiReview.conflicts=[{person_id:'p0',reason:'Two people'}];},
  'saved conflict':c=>{c.publicResearch.conflicts=[{reason:'Two employers'}];},
  'person not reviewed':c=>{c.publicResearch.aiReview.reviewedPersonIds.pop();},
  'changed person':c=>{c.people[0].title='Former CEO';},
  'open research':c=>{delete c.people[0].contactResearch.checks.linkedin;},
  'open official pages':c=>{c.buyerDiscovery.officialContactInventory.research.status='partial';},
  'no people':c=>{c.people=[];},
 };
 for(const [name,edit] of Object.entries(change))for(const options of [email,{},{...email,now:later}]){
  const company=reviewed(fixture());edit(company);
  assert.equal(D.buyerQualityAssessment(company,{...options,passOnly:true}).passed,D.buyerQualityAssessment(company,options).passed,name);
 }
 assert.equal(D.buyerQualityAssessment(reviewed(fixture()),{...email,passOnly:true}).passed,true,'the passing case really passes');
});
test('a company that misses a cheap requirement is not ranked for the short question',()=>{
 const company=reviewed(fixture());company.publicResearch.aiReview.status='partial';let asked=0;
 assert.equal(D.buyerQualityAssessment(company,{passOnly:true,confirmedEmail:()=>{asked++;return '';}}).passed,false);
 const full=()=>{let count=0;D.buyerQualityAssessment(company,{confirmedEmail:()=>{count++;return '';}});return count;};
 assert.ok(asked<full(),'fewer questions than the full assessment');
});
test('a page check writes its inputs out once, and a ticket still notices every change',()=>{
 const session={ready:true,authenticated:true,workspaceId:'w1',conflict:false,resolvingSync:false};
 let reads=0,inputs;const big={get text(){reads++;return 'a long saved research text';}};inputs={big,buyer:'Sam'};
 Q.inspect('delivery',{loaded:true,session,inputs});assert.equal(reads,1);
 const c=Q.createCoordinator({session:()=>session});c.register('delivery',{read:()=>({loaded:true,inputs})});
 inputs={buyer:'Sam',source:'north'};const ticket=c.capture('delivery','send'),print=c.getReport('delivery').fingerprint;
 inputs={source:'north',buyer:'Sam'};assert.equal(c.current(ticket),true,'the same inputs in another key order');assert.equal(c.getReport('delivery').fingerprint,print);
 inputs={source:'south',buyer:'Sam'};assert.equal(c.current(ticket),false);assert.notEqual(c.getReport('delivery').fingerprint,print);
 inputs={source:'north',buyer:'Sam'};assert.equal(c.current(ticket),true);assert.equal(c.getReport('delivery').fingerprint,print);
});
function progressMap(){
 const dom=new JSDOM('<!doctype html><section id="commercial-process-map"></section><input id="company-website" value="https://seller.example">',{url:'https://leadintel.example/',runScripts:'outside-only'}),w=dom.window;
 const store=w.localStorage;
 store.setItem(MAIN,JSON.stringify({website:'https://seller.example',targetMarkets:['Denmark'],profile:{},approved:true,market:{strategyApproved:true}}));
 store.setItem(DISCOVERY,JSON.stringify({candidates:[{domain:'a.dk'}],selectedProspects:[{domain:'b.dk',people:[{id:'p1',name:'Bo Lund'}]},{domain:'c.dk',people:[{id:'p2',name:'Ida Holm'}]}]}));
 store.setItem(DISCOVERY+'_meta',JSON.stringify({website:'https://seller.example',activeBuyerCompanyDomain:'c.dk',scriptBuyer:{workspaceId:'w1',domain:'b.dk',personId:'p1',channel:'email'}}));
 const asked=[];w.LeadIntelServerBridge={workspace:{id:'w1'}};
 w.LeadIntelWebsiteActivation={isCurrentWebsiteActive:()=>true};
 w.LeadIntelDiscoveryUI={assessCompany:()=>({eligible:true}),assessBuyerQuality:(candidate,options)=>{asked.push([candidate.domain,options?.passOnly]);return {passed:false};}};
 for(const name of ['workspace-isolation.js','journey-progress.js','process-map.js'])w.eval(read(name));
 return {w,store,asked};
}
test('one redraw of the progress map parses each saved section once',()=>{
 const {w,store,asked}=progressMap();
 try{
  const text=store.getItem(DISCOVERY),main=store.getItem(MAIN),parse=w.JSON.parse;let sections=0,profiles=0;
  w.JSON.parse=function(value,...rest){if(value===text)sections++;if(value===main)profiles++;return parse.call(this,value,...rest);};
  asked.length=0;w.LeadIntelJourney.refresh();
  assert.equal(sections,1);assert.equal(profiles,1);
  assert.deepEqual(asked,[['b.dk',true],['c.dk',false]],'only the company on screen is assessed in full');
  assert.equal(store.getItem(DISCOVERY),text);
 }finally{w.close();}
});
test('the next redraw sees a change saved in between',()=>{
 const {w,store}=progressMap();
 try{
  const buyers=()=>w.LeadIntelJourney.getModel().find(stage=>stage.id===6).available;
  const before=buyers();store.setItem(DISCOVERY,'{}');const after=buyers();
  assert.equal(before,true);assert.equal(after,false);
 }finally{w.close();}
});
