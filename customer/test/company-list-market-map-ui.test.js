const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const M=require('../company-lists.js');
const T=require('../target-criteria.js');

// Owner's design, 23 Dec 2026: "first all the companies 80/100 then all the others with lower score ... maybe 10 by 10".
// The list form shows what the workspace already checked in the chosen country, ranked, ten at a time, read only.

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const options=M.options({targetMarkets:['Denmark'],answers:{ideal_customer:'Manufacturers'},market:{icps:[{id:'core',type:'core',active:true}],signals:[]}});
function setup(t,respond,choices=options){
 const dom=new JSDOM('<main id="step-5"><section class="discovery-panel"><div id="company-search-context"></div></section></main>',{runScripts:'outside-only',url:'https://app.example/'}),w=dom.window;
 t.after(()=>w.close());
 w.LeadIntelCompanyLists=M;w.LeadIntelTargetCriteria=T;w.AbortSignal=AbortSignal;
 w.LeadIntelServerBridge={session:{authenticated:true,user:{id:'user'}},workspace:{id:'workspace',role:'owner'}};
 w.MutationObserver=class{observe(){}};
 w.Element.prototype.getClientRects=function(){return [{}];};
 const debounced=[];
 w.setTimeout=(fn,ms)=>{if(ms===400)debounced.push(fn);return 1;};w.clearTimeout=()=>{};
 w.fetch=async(url,request)=>{
  const params=new URL(url).searchParams,body=request?.body&&JSON.parse(request.body);
  if(body?.task)return {ok:false,json:async()=>({error:'Workspace AI unavailable'})};
  const result=params.has('options')?{options:choices}:await respond(params,body);
  return {ok:!result.error,json:async()=>result};
 };
 w.eval(fs.readFileSync(path.join(__dirname,'../company-lists-ui.js'),'utf8'));
 w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
 const find=selector=>w.document.querySelector(selector);
 return {w,find,
  async click(command){find('[data-cl="'+command+'"]').click();await tick();},
  async flush(){const work=debounced.splice(0);for(const fn of work)fn();await tick();await tick();await tick();}
 };
}
const company=(i,score,extra={})=>({domain:`firm${i}.example`,company:'Firm '+i,score,meetsScore:score>=80,proofAt:'2026-12-20T10:00:00Z',listId:'l1',recheck:null,...extra});

test('a checked company shows who buys and who leads there, as its own page prints it',async t=>{
 const url='https://firm1.example/medarbejdere',readAt='2026-12-25T15:00:00Z';
 const h=setup(t,params=>params.has('market_map')?{marketMapPage:{market:'denmark',minimumScore:80,offset:0,next:null,totals:{atOrAbove:3,below:0,retry:0,refused:0,unchecked:0},companies:[
  company(1,88,{managers:{readAt,people:[{name:'Mette Hallager',title:'Indkøbschef',url,purchasing:true},{name:'Jens Hallager',title:'Direktør',url},{name:'No Page',title:'CEO',url:'javascript:alert(1)'}],more:7}}),
  company(2,84,{managers:{readAt,people:[],more:1}}),company(3,82)]}}:{});
 await h.click('new');await h.flush();
 const rows=[...h.find('#cl-market-map').querySelectorAll('li')],line=rows[0].querySelector('.cl-market-map-why');
 assert.match(line.textContent,/^Named on its own site: Mette Hallager, Indkøbschef · Jens Hallager, Direktør · and 7 more people \(read .*2026\)$/);
 assert.deepEqual([...line.querySelectorAll('a')].map(link=>[link.href,link.rel]),[[url,'noopener noreferrer'],[url,'noopener noreferrer']]);
 assert.match(rows[1].querySelector('.cl-market-map-why').textContent,/^Named on its own site: 1 person, no manager or purchaser among them \(read .*2026\)$/);
 assert.equal(rows[2].querySelector('.cl-market-map-why'),null,'a site not read yet says nothing');
});

test('a checked Danish company shows what it filed in its annual accounts, by year and with the file',async t=>{
 const url='http://regnskaber.virk.dk/1/a.xhtml',filed={cvr:'11223344',url,filedAt:'2026-06-20'};
 const h=setup(t,params=>params.has('market_map')?{marketMapPage:{market:'denmark',minimumScore:80,offset:0,next:null,totals:{atOrAbove:4,below:0,retry:0,refused:0,unchecked:0},companies:[
  company(1,88,{accounts:{...filed,years:[{from:'2025-01-01',to:'2025-12-31',gross:8100200,result:-310400,staff:17,currency:'DKK'},{from:'2024-01-01',to:'2024-12-31',gross:7400100,currency:'DKK'}]}}),
  company(2,84,{accounts:{cvr:'11111111',none:true}}),company(3,83,{accounts:{...filed,url:'javascript:alert(1)',to:'2025-12-31',years:[]}}),company(4,82)]}}:{});
 await h.click('new');await h.flush();
 const lines=[...h.find('#cl-market-map').querySelectorAll('li')].map(row=>row.querySelector('.cl-market-map-why'));
 assert.match(lines[0].textContent,/^Annual accounts: 2025: gross profit DKK 8\.1m, result DKK -310k, 17 staff · 2024: gross profit DKK 7\.4m source, filed .*2026$/);
 assert.equal(lines[0].querySelector('a').href,url);
 assert.equal(lines[1].textContent,'Annual accounts: none filed (CVR 11111111). Sole traders do not have to file them.');
 assert.match(lines[2].textContent,/^Annual accounts: filed for the year to .*2025, figures only in the document $/);assert.equal(lines[2].querySelector('a'),null);
 assert.equal(lines[3],null,'a company not asked for yet says nothing');
});

test('the form says why the free Apollo source was skipped, and nothing when it worked',async t=>{
 for(const [status,words] of [['not_allowed',/^Apollo’s free company data, .*2026: skipped, Apollo refused the connected key/],['enough_waiting',/not asked, enough new companies/],['checked',null],[undefined,null]]){
  const h=setup(t,params=>params.has('market_map')?{marketMapPage:{market:'denmark',minimumScore:80,offset:0,next:null,totals:{atOrAbove:1,below:0,retry:0,refused:0,unchecked:0},companies:[company(1,88)]},apolloSource:status?{status,triedAt:'2026-12-25T21:00:00Z',added:0}:null}:{});
  await h.click('new');await h.flush();
  const last=h.find('#cl-market-map').lastElementChild;
  if(words)assert.match(last.textContent,words);else assert.doesNotMatch(h.find('#cl-market-map').textContent,/Apollo/);
 }
});

test('the list form shows what is already checked in the country, strongest first, ten at a time',async t=>{
 const asked=[];
 const h=setup(t,params=>{
  if(!params.has('market_map'))return {};
  asked.push([params.get('market_map'),params.get('page'),params.get('minimum_score')]);
  const offset=Number(params.get('page'));
  return {marketMapPage:{market:'denmark',minimumScore:80,offset,next:offset?null:10,totals:{atOrAbove:2,below:10,retry:1,refused:3,unchecked:4},
   companies:offset?[company(11,62),company(12,60)]:[company(1,88,{recheck:{at:'2026-12-24T01:00:00Z',verdict:'proven',register:'active'},why:{quote:'We build steel halls.',url:'https://firm1.example/om',note:'x'},signal:{name:'New project',quote:'A new hall starts in May.',url:'https://firm1.example/nyt',date:'01-12-2026'}}),company(2,84,{otherProfiles:true}),company(3,78,{proofKept:false,measuredAgainst:80}),...Array.from({length:7},(_,i)=>company(i+4,77-i))]}};
 });
 await h.click('new');await h.flush();
 const box=h.find('#cl-market-map');
 assert.equal(box.hidden,false);
 assert.deepEqual(asked,[['Denmark','0','80']]);
 assert.match(box.querySelector('.cl-market-map-summary').textContent,/^Already checked in Denmark: 2 companies at 80 of 100 or above, 10 below\. 1 refused company can be tried again\. A new list leaves out the companies your lists already hold and looks for new ones\.$/);
 const rows=[...box.querySelectorAll('li')];
 assert.equal(rows.length,10);
 assert.match(rows[2].querySelector('.cl-market-map-proof').textContent,/passed the proof checks, scored under the 80 asked then · its proof was not kept, a new list checks it again$/,'a company graded under an earlier minimum says its proof was not kept');
 assert.equal(rows[0].querySelector('.cl-market-map-score').textContent,'88');
 const link=rows[0].querySelector('a.cl-market-map-name');
 assert.equal(link.textContent,'Firm 1');
 assert.match(link.href,/^https:\/\/[a-z0-9.-]+\/$/,'the name opens the company site');
 assert.equal(link.rel,'noopener noreferrer');
 const proof=rows[0].querySelector('.cl-market-map-proof');
 assert.match(proof.textContent,/^proof read .*2026 · rechecked .*2026: proof still on the page$/);
 assert.match(proof.className,/is-proven/);
 const why=[...rows[0].querySelectorAll('.cl-market-map-why')];
 assert.deepEqual(why.map(p=>p.textContent),['Why: We build steel halls. source','New project (01-12-2026): A new hall starts in May. source']);
 assert.deepEqual(why.map(p=>p.querySelector('a').href),['https://firm1.example/om','https://firm1.example/nyt'],'each reason links the page it stands on');
 assert.equal(rows[1].querySelector('.cl-market-map-why'),null,'no saved proof, no reason shown');
 assert.match(rows[1].textContent,/not rechecked since · scored with other profiles$/);
 assert.deepEqual(rows.map(r=>r.className),['','',...Array(8).fill('cl-market-map-below')]);
 [...box.querySelectorAll('button')].find(b=>b.textContent==='Show next 10').click();await tick();await tick();await tick();
 assert.deepEqual(asked[1],['Denmark','10','80']);
 assert.equal(box.querySelector('ol').start,11);
 assert.deepEqual([...box.querySelectorAll('button')].map(b=>b.textContent),['Back to the first 10']);
});

test('nothing is shown for a country with no checked companies, and a company name is never read as markup',async t=>{
 let reply={marketMapPage:{market:'denmark',minimumScore:80,offset:0,next:null,totals:{atOrAbove:0,below:0,retry:0,refused:2,unchecked:5},companies:[]}};
 const h=setup(t,params=>params.has('market_map')?reply:{});
 await h.click('new');await h.flush();
 assert.equal(h.find('#cl-market-map').hidden,true);
 reply={marketMapPage:{market:'denmark',minimumScore:80,offset:0,next:null,totals:{atOrAbove:1,below:0,retry:0,refused:0,unchecked:0},companies:[company(1,90,{company:'<img src=x onerror=alert(1)>'})]}};
 const field=h.find('#company-list-form [name="minimumScore"]');field.value='70';field.dispatchEvent(new h.w.Event('change',{bubbles:true}));await h.flush();
 const box=h.find('#cl-market-map');
 assert.equal(box.hidden,false);assert.equal(box.querySelector('img'),null);
 assert.match(box.querySelector('.cl-market-map-summary').textContent,/1 company at 70 of 100 or above, 0 below\. A new list/);
});

test('the selected buying signals are sent along, and a company under the score shows the proof it was kept with',async t=>{
 const asked=[],withSignals=M.options({targetMarkets:['Denmark'],answers:{ideal_customer:'Manufacturers'},market:{icps:[{id:'core',type:'core',active:true}],signals:[{id:'tender',name:'Tender',active:true,weight:4},{id:'hall',name:'New hall',active:true,priority:'High'},{id:'off',name:'Funding',active:false,weight:10}]}});
 const h=setup(t,params=>{if(!params.has('market_map'))return {};asked.push(params.getAll('signal'));assert.deepEqual(params.getAll('strength'),['tender:4','hall:9'],'each active signal with its strength from Strategy');
  return {marketMapPage:{market:'denmark',minimumScore:80,offset:0,next:null,totals:{atOrAbove:1,below:1,retry:0,refused:0,unchecked:0},companies:[company(1,88),company(2,71,{proofKept:true,measuredAgainst:80,why:{quote:'We build halls.',url:'https://firm2.example/om'},signal:{name:'New hall',quote:'Starts in May.',url:'https://firm2.example/nyt'}})]}};},withSignals);
 await h.click('new');await h.flush();
 assert.deepEqual(asked.at(-1),[],'profiles only: no signal decides the order');
 const mode=h.find('#company-list-form [name="signalMode"]');mode.value='boost';mode.dispatchEvent(new h.w.Event('change',{bubbles:true}));await h.flush();
 assert.deepEqual(asked.at(-1),['tender','hall']);
 assert.deepEqual([...h.w.document.querySelectorAll('#company-list-form [name^="weight:"]')].map(i=>i.value),['4','9'],'the list form starts from the same strengths');
 const box=h.find('#cl-market-map'),row=box.querySelectorAll('li')[1];
 assert.match(box.querySelector('.cl-market-map-summary').textContent,/Below that, companies with your selected buying signals come first\./);
 assert.match(row.querySelector('.cl-market-map-proof').textContent,/scored under the 80 asked then · not reread since$/);
 assert.equal(row.querySelectorAll('.cl-market-map-why').length,2);
});

test('the companies with a fresh buying event stand above the ranked view, with the fact, its date and its source',async t=>{
 const event=over=>({kind:'contract_award',date:'2026-12-16',title:'Ny skole',buyer:'Prøveby Kommune',winners:1,url:'https://ted.europa.eu/en/notice/-/detail/1-2026',match:'register',...over});
 let reply={buyingNow:{market:'denmark',days:180,kept:40,withEvent:12,contracts:{status:'checked',checkedAt:'2026-12-24T10:00:00Z'},pagesChecked:25,companies:[
  {domain:'hal.example',company:'Hal A/S',score:85,events:[event({value:127927965,currency:'DKK',weight:9}),{kind:'signal:hall',name:'New hall',weight:7,date:'2026-11-20',quote:'A new <b>hall</b> starts.',url:'https://hal.example/nyt'},{kind:'signal:w',name:'Workforce shortage',date:'2026-12-01',seen:'2026-12-22',quote:'Svejser søges',url:'https://hal.example/job'},{kind:'signal:w',name:'Workforce shortage',date:'2026-12-22',seen:'2026-12-22',quote:'Smed søges',url:'https://hal.example/job'}]},
  {domain:'berg.example',company:'Berg',score:82,events:[event({winners:3,framework:true,match:'name',value:1000,currency:'EUR'}),event({url:'javascript:alert(1)'})]}]}};
 const h=setup(t,params=>params.has('buying_now')?reply:{});
 await h.click('new');await h.flush();
 const box=h.find('#cl-buying-now');
 assert.equal(box.hidden,false);
 assert.equal(box.querySelector('.cl-market-map-summary').textContent,'Buying now in Denmark: 12 of 40 checked companies have a dated event in the last 180 days. Call these 2 first.');
 const lines=[...box.querySelectorAll('.cl-market-map-why')].map(p=>p.textContent);
 assert.equal(lines.length,5,'an event without a web source is not shown');
 assert.match(lines[0],/^Won a public contract \(.*2026, strength 9\): Ny skole · Prøveby Kommune · 127,927,965 DKK in total source$/);
 assert.match(lines[1],/^New hall \(.*2026, strength 7\): A new <b>hall<\/b> starts\. source$/);
 assert.match(lines[2],/^Workforce shortage \(open since at least .*2026\): Svejser søges source$/);
 assert.match(lines[3],/^Workforce shortage \(open on .*2026\): Smed søges source$/,'the day we read it, not a made-up opening date');
 assert.match(lines[4],/^Won a place on a public framework .* 1,000 EUR for all 3 winners together · matched by company name source$/);
 assert.match(box.textContent,/© European Union, ted\.europa\.eu/);
 assert.match(box.lastElementChild.textContent,/Checked so far: 25 of 40 companies/);
 reply={buyingNow:{...reply.buyingNow,withEvent:0,companies:[],contracts:{status:'unreachable'}}};
 const field=h.find('#company-list-form [name="minimumScore"]');field.value='70';field.dispatchEvent(new h.w.Event('change',{bubbles:true}));await h.flush();
 assert.match(box.textContent,/No dated buying event found.*did not answer fully/,'a silent source is said, not passed over');
 reply={buyingNow:{...reply.buyingNow,contracts:{status:'checked'}}};
 field.value='80';field.dispatchEvent(new h.w.Event('change',{bubbles:true}));await h.flush();
 assert.equal(box.hidden,true);
});

test('what the free re-checks found is told per company, with the page and the day, and nothing is shown when nothing changed',async t=>{
 const at='2026-12-24T10:00:00Z';
 let reply={freshData:{market:'denmark',companies:{total:40,checked:31},people:{checked:9,there:7},more:0,changes:[
  {kind:'person_gone',domain:'hal.example',company:'Hal A/S',person:'Asger Fiktivsen',title:'Indkøbschef',at,url:'https://hal.example/medarbejdere/'},
  {kind:'title_changed',domain:'hal.example',company:'Hal A/S',person:'Birthe Opdigtet',title:'Produktionschef',now:'<i>Direktør</i>',at,url:'javascript:alert(1)'},
  {kind:'company_closed',domain:'berg.example',company:'Berg',label:'Under konkurs',at},{kind:'proof_changed',domain:'dal.example',company:'Dal',at},{kind:'something_new',domain:'x.example',company:'X',at}]}};
 const h=setup(t,params=>params.has('fresh_data')?reply:{});
 await h.click('new');await h.flush();
 const box=h.find('#cl-fresh-data'),lines=[...box.querySelectorAll('.cl-market-map-why')];
 assert.equal(box.hidden,false);
 assert.equal(lines.length,4);
 assert.match(lines[0].textContent,/^Asger Fiktivsen \(Indkøbschef\) is no longer named on the page where we found them\. Check before you write\. Seen .*2026\. page$/);
 assert.match(lines[1].textContent,/^Birthe Opdigtet is now "<i>Direktør<\/i>" on the company page, saved as "Produktionschef"\./);
 assert.equal(lines[1].querySelector('a'),null,'an address that is not a web page is no link');
 assert.match(lines[2].textContent,/The register lists it as "Under konkurs"/);
 assert.match(box.lastElementChild.textContent,/^Checked in the last 30 days: 31 of 40 companies, and 9 saved people .* 7 still there as saved\. Nothing saved was changed\.$/);
 reply={freshData:{...reply.freshData,changes:[]}};
 const field=h.find('#company-list-form [name="minimumScore"]');field.value='70';field.dispatchEvent(new h.w.Event('change',{bubbles:true}));await h.flush();
 assert.equal(box.hidden,true);
});
