const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const M=require('../company-lists.js');
const T=require('../target-criteria.js');

// Official market size (owner ask, 11 Dec 2026): the statistics-office count of
// active companies in the selected industries appears at the top of the list
// form before any research starts, with its source and year. Unreachable
// sources say so plainly; no figure is ever invented client-side.

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const options=M.options({targetMarkets:['Denmark'],answers:{ideal_customer:'Manufacturers'},market:{icps:[{id:'core',type:'core',active:true}],signals:[]}});
function setup(t,respond){
 const dom=new JSDOM('<main id="step-5"><section class="discovery-panel"><div id="company-search-context"></div></section></main>',{runScripts:'outside-only',url:'https://app.example/'}),w=dom.window;
 t.after(()=>w.close());
 w.LeadIntelCompanyLists=M;w.LeadIntelTargetCriteria=T;w.AbortSignal=AbortSignal;
 w.LeadIntelServerBridge={session:{authenticated:true,user:{id:'user'}},workspace:{id:'workspace',role:'owner'}};
 w.MutationObserver=class{observe(){}};
 // JSDOM lays nothing out; the form counts as on screen unless a test hides it.
 w.Element.prototype.getClientRects=function(){return this.closest('[data-offscreen]')?[]:[{}];};
 // Only the market-size debounce (400 ms) is captured and flushed by hand; every other timer stays off.
 const debounced=[];
 w.setTimeout=(fn,ms)=>{if(ms===400)debounced.push(fn);return 1;};w.clearTimeout=()=>{};
 w.fetch=async(url,request)=>{
  const params=new URL(url).searchParams,body=request?.body&&JSON.parse(request.body);
  if(body?.task)return {ok:false,json:async()=>({error:'Workspace AI unavailable'})};
  const result=params.has('options')?{options}:await respond(params,body);
  return {ok:!result.error,json:async()=>result};
 };
 w.eval(fs.readFileSync(path.join(__dirname,'../company-lists-ui.js'),'utf8'));
 w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
 const find=selector=>w.document.querySelector(selector);
 return {w,find,
  async click(command){find('[data-cl="'+command+'"]').click();await tick();},
  tickBox(selector){const el=find(selector);el.click();el.dispatchEvent(new w.Event('input',{bubbles:true}));},
  async flush(){const work=debounced.splice(0);for(const fn of work)fn();await tick();await tick();await tick();}
 };
}

test('selecting industries shows the official count with source and year, once per selection',async t=>{
 const asked=[];
 const h=setup(t,params=>{
  if(params.has('market_size')){asked.push([params.get('market'),params.get('industries')]);return {marketSize:{status:'found',registry:'DST-GF12',country:'DK',year:2024,total:4050,industries:[{code:'24',count:1281},{code:'25',count:2769}],source:{name:'Statistics Denmark, general enterprise statistics (GF12)',url:'https://www.statbank.dk/GF12'}}};}
  return {};
 });
 await h.click('new');
 const line=h.find('#cl-market-size');
 assert.ok(line,'the line sits at the top of the form');
 await h.flush();
 assert.equal(line.hidden,true,'no industries selected yet, nothing is claimed');
 h.tickBox('[name="industry"][value="25"]');h.tickBox('[name="industry"][value="24"]');
 await h.flush();
 assert.deepEqual(asked,[['Denmark','24,25']],'one request for the latest selection');
 assert.equal(line.hidden,false);
 assert.match(line.textContent,/~4,050 active companies/);
 assert.match(line.textContent,/2 selected industries/);
 assert.match(line.textContent,/Denmark \(Statistics Denmark, general enterprise statistics \(GF12\), 2024\)/);
 assert.match(line.textContent,/Approximate/);
 // The same selection again is answered from the cache, without another request.
 h.tickBox('[name="industry"][value="24"]');await h.flush();
 h.tickBox('[name="industry"][value="24"]');await h.flush();
 assert.equal(asked.length,2,'only the changed selection asked again');
 assert.match(line.textContent,/~4,050 active companies/);
});

test('a partial answer is labelled a floor and names the uncovered divisions',async t=>{
 const h=setup(t,params=>params.has('market_size')?{marketSize:{status:'found',registry:'DST-GF12',country:'DK',year:2024,total:1281,partial:true,missing:['25'],industries:[{code:'78',count:1281}],source:{name:'Statistics Denmark, general enterprise statistics (GF12)',url:'https://www.statbank.dk/GF12'}}}:{});
 await h.click('new');
 h.tickBox('[name="industry"][value="25"]');h.tickBox('[name="industry"][value="78"]');
 await h.flush();
 const line=h.find('#cl-market-size');
 assert.equal(line.hidden,false);
 assert.match(line.textContent,/at least ~1,281 active companies in 1 of your 2 selected industries/);
 assert.match(line.textContent,/no official count for division 25/);
});

test('an unreachable register says so plainly and never shows a number',async t=>{
 const h=setup(t,params=>params.has('market_size')?{marketSize:{status:'unavailable'}}:{});
 await h.click('new');
 h.tickBox('[name="industry"][value="25"]');
 await h.flush();
 const line=h.find('#cl-market-size');
 assert.equal(line.hidden,false);
 assert.match(line.textContent,/could not be reached right now/);
 assert.doesNotMatch(line.textContent,/\d{2,}/,'no figure is invented');
});

test('markets without an official source stay quiet',async t=>{
 const h=setup(t,params=>params.has('market_size')?{marketSize:{status:'unsupported'}}:{});
 await h.click('new');
 h.tickBox('[name="industry"][value="25"]');
 await h.flush();
 assert.equal(h.find('#cl-market-size').hidden,true);
});

test('a form that is not on screen makes no market-size request',async t=>{
 const asked=[];
 const h=setup(t,params=>{if(params.has('market_size'))asked.push(params.get('industries'));return {};});
 h.find('#step-5').setAttribute('data-offscreen','');
 await h.click('new');
 h.tickBox('[name="industry"][value="25"]');
 await h.flush();
 assert.deepEqual(asked,[],'hidden at boot or on another step: nothing is asked');
});
