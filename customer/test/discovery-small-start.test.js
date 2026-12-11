const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');
function section(start,end){return source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));}
test('company search starts at five, migrates the old default on read and never writes at boot',()=>{
 let raw={targetCount:10,targetMode:'preset'},writes=0,control={value:'10'},custom={};
 const context={localStorage:{getItem:()=>JSON.stringify(raw)},DISCOVERY_STORAGE_KEY:'k',saveMeta:value=>{writes++;raw=value;},$:id=>id==='discovery-target-count'?control:custom};
 vm.createContext(context);vm.runInContext(section('function withDiscoveryMetaDefaults(','function saveMeta(')+section('const DEFAULT_DISCOVERY_TARGET=','function selectedDiscoveryTarget(')+section('function restoreDiscoveryTarget(){','function renderDiscoveryEstimate('),context);
 context.restoreDiscoveryTarget();assert.equal(control.value,'5');assert.equal(writes,0,'boot must not write discovery meta');
 const loaded=context.loadMeta();assert.equal(loaded.targetCount,5);assert.equal(loaded.smallStartVersion,1);assert.equal(loaded.companyGoal,'strong_fit');
 // A later explicit choice is saved over loadMeta(), so it carries the migration marker and survives.
 raw={...context.loadMeta(),targetCount:10};context.restoreDiscoveryTarget();assert.equal(control.value,'10');
 raw={targetCount:17,targetMode:'custom'};context.restoreDiscoveryTarget();assert.equal(control.value,'custom');assert.equal(custom.value,'17');
 raw={};context.restoreDiscoveryTarget();assert.equal(control.value,'5');
 raw='not json';context.localStorage.getItem=()=>'{bad';assert.equal(context.loadMeta().targetCount,5);
 assert.equal(writes,0);
});
test('market evidence waiting reports elapsed time without claiming additional checks',()=>{
 const context={discoveryProgress:{phase:'searching',completed:1,total:6,startedAt:1000},Date:{now:()=>31000}};
 vm.createContext(context);vm.runInContext(section('function companySearchProgressText(){','async function cancelCompanyDiscovery('),context);
 assert.match(context.companySearchProgressText(),/1\/6/);assert.match(context.companySearchProgressText(),/30s/);assert.match(context.companySearchProgressText(),/Waiting for search providers/);
 context.discoveryProgress={phase:'searching',completed:6,total:6,startedAt:1000};assert.doesNotMatch(context.companySearchProgressText(),/Waiting/);
});
test('pending market searches refresh waiting feedback and clear the timer on completion',async()=>{
 let finish,tick,timerCleared=false,renders=0;
 const context={Date,discoveryProgress:{},window:{LeadIntelTaskCentre:{update(){}}},activeDiscoveryTaskId:'run',DISCOVERY_SEARCH_CONCURRENCY:1,throwIfDiscoveryRunAborted(){},renderDiscoverySafely(){renders++;},discoveryBudgetExhausted:()=>false,firecrawlCompanySearch:()=>new Promise(resolve=>{finish=resolve;}),discovery:{funnel:{marketSearchesCompleted:0},rawResults:[]},discoveryEvidenceUrls:new Set(),saveDiscovery(){},setTimeout:fn=>{tick=fn;return 1;},clearTimeout:()=>{timerCleared=true;}};
 vm.createContext(context);vm.runInContext(section('async function runDiscoverySearchBatch(','function setCompanyExtraction('),context);
 const run=context.runDiscoverySearchBatch([{query:'test'}],'searching',new AbortController().signal);
 const before=renders;tick();assert.equal(renders,before+1);assert.ok(context.discoveryProgress.startedAt);
 finish([]);await run;assert.equal(timerCleared,true);assert.equal(context.discoveryProgress.completed,1);
});
