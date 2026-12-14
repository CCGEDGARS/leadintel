const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{JSDOM}=require('jsdom'),Progress=require('../company-search-progress.js');
test('known stage progress uses returned check counts, independently of the company target',()=>{
 const m=Progress.model({status:'running',progress:{phase:'verifying',completed:3,total:12},funnel:{companiesIdentified:9,companySitesChecked:2,qualifiedCompanies:1},startedAt:1000,now:31000});assert.equal(m.percent,25);assert.equal(m.step,'Stage 4 of 5');assert.equal(m.seconds,30);assert.deepEqual(m.stats.map(x=>x[1]),[9,2,1]);assert.match(Progress.html(m),/aria-valuenow="25"/);
});
test('slow extraction stays indeterminate while its real batch count and elapsed time remain visible',()=>{
 const input={status:'running',progress:{phase:'extracting',completed:0,total:2},startedAt:1000,now:31000},m=Progress.model(input),markup=Progress.html(m);assert.equal(m.indeterminate,true);assert.equal(m.percent,null);assert.match(m.counter,/0 of 2/);assert.doesNotMatch(markup,/aria-valuenow=/);assert.match(markup,/0:30/);assert.equal(Progress.model({...input,now:61000}).counter,m.counter);assert.equal(Progress.model({...input,progress:{...input.progress,completed:1}}).counter,'1 of 2 batches checked');
});
for(const [status,canceled,state] of [['partial',false,'partial'],['error',false,'error'],['partial',true,'canceled'],['no_results',false,'no_results']])test('terminal '+state+' never fabricates successful completion or qualified companies',()=>{
 const m=Progress.model({status,run:{canceled},funnel:{qualifiedCompanies:0}});assert.equal(m.state,state);assert.equal(m.running,false);assert.equal(m.percent,null);assert.equal(m.seconds,null);assert.equal(m.stats[2][1],0);assert.doesNotMatch(Progress.html(m),/aria-valuenow="100"/);
});
test('adaptive broadening names the revisited stage and does not claim earlier stages succeeded',()=>{
 const m=Progress.model({status:'running',progress:{phase:'following',completed:2,total:8}}),markup=Progress.html(m);assert.equal(m.index,0);assert.equal(m.title,'Broadening the search');assert.equal(m.percent,25);assert.equal((markup.match(/aria-current="step"/g)||[]).length,1);assert.doesNotMatch(markup,/class="done"/);
});
test('rendered clock ticks preserve the meter node, do not advance counts, and stop after cancellation',()=>{
 const w=new JSDOM('<section id="company-search-progress"><div data-company-search-toolbar><button data-cancel-company-search>Cancel search</button></div><div data-company-search-content></div></section>',{runScripts:'outside-only'}).window,source=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8'),start=source.indexOf('function clearCompanySearchProgressClock('),end=source.indexOf('function companySearchProgressText(',start);let now=31000,tick,cleared=0;
 let canceled=0;const d={status:'running',funnel:{companiesIdentified:0,qualifiedCompanies:0}},ctx={window:w,document:w.document,setTimeout:fn=>(fn(),1),cancelCompanyDiscovery:()=>canceled++,discovery:d,discoveryProgress:{phase:'extracting',completed:0,total:2},activeDiscoveryTaskId:'company-discovery:1000:1',companySearchProgressClock:null,recoveredInterruptedRun:false,loadMeta:()=>({lastCompanyRun:{runId:1}}),$:id=>w.document.getElementById(id),Date:{now:()=>now,parse:Date.parse},setInterval:fn=>(tick=fn,1),clearInterval:()=>cleared++};w.LeadIntelCompanySearchProgress=Progress;
 try{vm.createContext(ctx);vm.runInContext(source.slice(start,end),ctx);ctx.renderCompanySearchProgress();const bar=w.document.querySelector('[role="progressbar"]');assert.equal(w.document.querySelector('[data-company-search-elapsed]').textContent,'0:30');now=61000;tick();assert.equal(w.document.querySelector('[data-company-search-elapsed]').textContent,'1:00');assert.equal(w.document.querySelector('[role="progressbar"]'),bar);assert.equal(ctx.discoveryProgress.completed,0);w.document.querySelector('[data-cancel-company-search]').click();assert.equal(canceled,1);const cancel=w.document.querySelector('[data-cancel-company-search]');cancel.focus();ctx.discoveryProgress={phase:'verifying',completed:1,total:6};ctx.renderCompanySearchProgress();assert.equal(w.document.querySelector('[data-cancel-company-search]'),cancel);assert.equal(w.document.activeElement,cancel,'Changing stages must preserve keyboard focus on Cancel');
  d.status='partial';ctx.loadMeta=()=>({lastCompanyRun:{runId:1,canceled:true}});ctx.renderCompanySearchProgress();assert.ok(cleared);assert.equal(w.document.getElementById('company-search-progress').dataset.state,'canceled');now=91000;ctx.renderCompanySearchProgress();assert.equal(w.document.querySelector('[data-company-search-elapsed]').textContent,'1:00');
 }finally{w.close();}
});

test('a dormant panel names the date of its last search, so an old funnel cannot read as a live run',()=>{
 const startedAt=Date.parse('2026-11-22T14:03:00Z');
 const old=Progress.model({status:'partial',run:{startedAt:'2026-11-22T14:03:00Z'},funnel:{companiesIdentified:5,companySitesChecked:4}});
 assert.equal(old.step,`Last search · ${new Date(startedAt).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'})}`);
 assert.match(Progress.html(old),/Last search · /);
 assert.equal(Progress.model({status:'partial'}).step,'Last search');
 assert.equal(Progress.model({status:'running',progress:{phase:'finding'},startedAt:1000,now:2000}).step,'Stage 1 of 5');
});

test('an interrupted search identifies the recorded check and distinguishes run activity from list quality',()=>{
 const result=Progress.outcome({status:'error',goal:'strong_fit',pendingCount:17});
 const model=Progress.model({status:'error',result,failureNote:'Assessment could not verify the supplied quote · example.com',funnel:{companiesIdentified:25,companySitesChecked:12,officialSitesRead:[]}});
 assert.match(model.note,/supplied quote · example.com.*17 companies await evidence review/);
 assert.deepEqual(model.stats,[['Names identified this run',25],['Websites checked this run',12],['Checked companies in this list',0],['Strong fit in this list · 80+',0]]);
 assert.doesNotMatch(Progress.model({status:'error',result}).note,/provider|billing|credits/i);
});
