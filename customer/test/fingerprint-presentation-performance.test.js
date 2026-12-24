const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8').replace(/\ninitDiscoveryWhenReady\(\);\s*$/,'');
function fixture(){
 let raw=JSON.stringify({website:'seller.example',profile:{companyName:'Seller'}}),statuses=0,signatures=0;const rules={researchPriority:'balanced',minimumScore:80,maxEvidenceAgeDays:90},event={market:'Sweden'};
 const c={console,URL,setTimeout:()=>1,clearTimeout(){},addEventListener(){},document:{getElementById:()=>null},localStorage:{getItem:()=>raw},LeadIntelDiscovery:{canonicalDomain:x=>x},LeadIntelStrategyIntegrity:{status:main=>{statuses++;return {current:true,signature:'status-'+main.profile.companyName}},signature:()=>{signatures++;return 'fallback'}},LeadIntelQualificationSettings:{get:()=>rules},LeadIntelEventCampaignUI:{searchContext:()=>event}};c.window=c;vm.createContext(c);vm.runInContext(source,c);
 return {c,rules,event,setMain:name=>{raw=JSON.stringify({website:'seller.example',profile:{companyName:name}})},counts:()=>({statuses,signatures})};
}
test('31 repeated checks reuse one signature, and so do actions and later frames while nothing changed',()=>{
 const f=fixture();let first;f.c.withQualificationPresentation(()=>{for(let i=0;i<31;i++){const next=f.c.fingerprint();first??=next;assert.equal(next,first)}});assert.deepEqual(f.counts(),{statuses:1,signatures:0});f.c.fingerprint();f.c.fingerprint();assert.equal(f.counts().statuses,1);f.c.withQualificationPresentation(()=>f.c.fingerprint());assert.equal(f.counts().statuses,1);
 f.setMain('Changed seller');assert.match(f.c.fingerprint(),/Changed seller/);assert.equal(f.counts().statuses,2);f.rules.minimumScore=95;assert.match(f.c.fingerprint(),/95/);assert.equal(f.counts().statuses,3);
});
test('saved content, rules and event edits invalidate the fingerprint during the same frame and between frames',()=>{
 const f=fixture();f.c.withQualificationPresentation(()=>{let value=f.c.fingerprint();for(const mutate of [()=>f.setMain('Changed seller'),()=>{f.rules.minimumScore=90},()=>{f.rules.maxEvidenceAgeDays=30},()=>{f.rules.researchPriority='signals'},()=>{f.event.market='Latvia'}]){mutate();const next=f.c.fingerprint();assert.notEqual(next,value);value=next}});assert.equal(f.counts().statuses,6);f.setMain('Another seller');f.c.withQualificationPresentation(()=>assert.match(f.c.fingerprint(),/Another seller/));assert.equal(f.counts().statuses,7);
});
for(const [owner,key] of [['LeadIntelStrategyIntegrity','status'],['LeadIntelStrategyIntegrity','signature'],['LeadIntelQualificationSettings','get'],['LeadIntelEventCampaignUI','searchContext'],['LeadIntelEventCampaigns','researchContext'],['LeadIntelEventCampaigns','active'],['LeadIntelCompanyBrain','unrelatedSignals']])test(`replacing ${owner}.${key} invalidates a frame cache`,()=>{
 const f=fixture();f.c.LeadIntelEventCampaigns={active:()=>null,researchContext:()=>null};f.c.LeadIntelCompanyBrain={unrelatedSignals:()=>[]};f.c.withQualificationPresentation(()=>{f.c.fingerprint();const original=f.c[owner][key];f.c[owner][key]=(...args)=>original(...args);f.c.fingerprint()});assert.equal(f.counts().statuses,2);
});
test('nested frames and a frame that threw reuse the answer only for the same content',()=>{
 const f=fixture();assert.throws(()=>f.c.withQualificationPresentation(()=>{f.c.fingerprint();f.c.withQualificationPresentation(()=>f.c.fingerprint());throw Error('controlled')}));assert.equal(f.counts().statuses,1);f.setMain('After the error');f.c.withQualificationPresentation(()=>assert.match(f.c.fingerprint(),/After the error/));assert.equal(f.counts().statuses,2);
});
test('a change made while a presentation callback waits is seen after it',async()=>{
 const f=fixture();await f.c.withQualificationPresentation(async()=>{f.c.fingerprint();await Promise.resolve();f.setMain('Changed while waiting');assert.match(f.c.fingerprint(),/Changed while waiting/);f.c.fingerprint()});assert.equal(f.counts().statuses,2);
});
test('missing status signature preserves the existing explicit signature fallback',()=>{
 const f=fixture();f.c.LeadIntelStrategyIntegrity.status=()=>({current:false,signature:''});assert.match(f.c.fingerprint(),/fallback/);assert.equal(f.counts().signatures,1);
});
