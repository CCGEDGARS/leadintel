const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const M=require('../company-lists.js');

// 6 Dec 2026, the owner: "maybe somewhere on the top we have to disclose the approximate number of potential leads
// measured by score match? and then user press the button and get best scored leads added?" The list shows an
// honest pool estimate from its own checks, says when the search ran out of sources, and one button adds the next
// best leads through the existing extend contract.
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const settle=async()=>{for(let i=0;i<6;i++)await tick();};
const options=M.options({targetMarkets:['Denmark'],answers:{ideal_customer:'Manufacturers'},market:{icps:[{id:'core',type:'core',active:true}],signals:[]}});
function list({kept=12,count=12,status='complete',pending=40,rejected=30,near=6,register=null,failureCode='',phase='complete',run=null,checkedAt=()=> '2026-12-06T08:00:00Z'}={}){
 const criteria=M.configuration({profileIds:['core'],signalMode:'off',count,markets:['Denmark']},options);
 const results=Array.from({length:kept},(_,i)=>({company:'Works '+i,domain:'works'+i+'.example',website:'https://works'+i+'.example/',score:92-i*2,fitScore:82-i*2,signalBonus:0,matches:[{name:'Core',kind:'profile',strength:80,score:80,url:'https://source.example/'}],checkedAt:checkedAt(i)}));
 const incompleteChecks=[
  ...Array.from({length:rejected},(_,i)=>({url:'https://miss'+i+'.example/',company:'Miss '+i,status:'rejected',reason:'Outside the profile'})),
  ...Array.from({length:near},(_,i)=>({url:'https://near'+i+'.example/',company:'Near '+i,status:'needs_evidence',reason:'Industry not confirmed'})),
  {url:'https://directory.example/list',company:'',status:'needs_evidence',reason:'Listing page'}
 ];
 return {id:'one',name:'Denmark steel',criteria,status,revision:1,results,receipts:[],incompleteChecks,failureCode,createdAt:'2026-12-06 07:00:00',updatedAt:'2026-12-06 08:00:00',
  progress:{count:kept,target:count,checked:80,operations:300,allowance:480,runToTarget:true,reason:'',phase,nextAttemptAt:0,pending,registerEstimate:register,run}};
}
async function panel(t,shown,respond=()=>({})){
 const w=new JSDOM('<main id="step-5"><section class="discovery-panel"><div id="company-search-context"></div></section></main>',{runScripts:'outside-only',url:'https://app.example/'}).window;
 t.after(()=>w.close());
 w.LeadIntelCompanyLists=M;w.AbortSignal=AbortSignal;w.MutationObserver=class{observe(){}};
 w.setTimeout=()=>1;w.clearTimeout=()=>{};w.setInterval=()=>7;w.clearInterval=()=>{};
 w.LeadIntelServerBridge={session:{authenticated:true,user:{id:'user'}},workspace:{id:'workspace',role:'owner'}};
 w.fetch=async(url,request={})=>{const params=new URL(url).searchParams,body=request.body&&JSON.parse(request.body);const answer=params.has('options')?{options}:body?await respond(body):params.get('id')?{list:shown}:{lists:shown?[shown]:[]};return {ok:!answer.error,status:200,json:async()=>answer};};
 w.eval(fs.readFileSync(path.join(__dirname,'../company-lists-ui.js'),'utf8'));
 w.document.dispatchEvent(new w.Event('DOMContentLoaded'));await settle();
 const find=selector=>w.document.querySelector(selector);
 const click=async command=>{find('[data-cl="'+command+'"]').click();await settle();};
 if(shown){await click('lists');await click('open');}
 return {find,click,w};
}

test('the estimate is a range built from the list’s own hit rate, queue and near misses',()=>{
 const p=M.leadPool(list());
 assert.equal(p.found,12);assert.equal(p.strong,7,'scores 92…70: seven at 80 or higher');
 assert.equal(p.assessed,48,'12 matches + 30 rejected + 6 near misses; the nameless listing page is not a company');
 assert.equal(p.nearMisses,6);assert.equal(p.queued,40);
 assert.equal(p.state,'open');assert.equal(p.confidence,'fair');
 // rate=(12+1)/(48+2)=0.26 → queue 10.4, near 3 → low 12+floor(13.4*.5)=18, high 12+ceil(15.6+6)=34
 assert.deepEqual([p.low,p.high,p.remaining],[18,34,22]);
});

test('a register total widens the upper bound by the measured hit rate, never the lower one',()=>{
 const p=M.leadPool(list({register:{registry:'DK-CVR',total:400}}));
 assert.equal(p.low,18);assert.equal(p.high,104,'400 × 0.26');
});

test('too few checks give no invented range',()=>{
 const p=M.leadPool(list({kept:2,rejected:3,near:0}));
 assert.equal(p.state,'early');assert.equal(p.high,null);assert.equal(p.rate,null);
});

test('an exhausted search says the pool is likely reached',()=>{
 const p=M.leadPool(list({status:'incomplete',failureCode:'search_exhausted',phase:'exhausted',pending:0,near:2}));
 assert.equal(p.state,'exhausted');assert.equal(p.confidence,'likely complete');
 assert.deepEqual([p.low,p.high],[12,13]);
});

test('saved search copies and task-owned lists show no estimate',()=>{
 const l=list();
 assert.equal(M.leadPool({...l,criteria:{...l.criteria,kind:'search_snapshot'}}),null);
 assert.equal(M.leadPool({...l,criteria:{...l.criteria,taskId:'task'}}),null);
});

test('the pool sits at the top of the list and its button adds the next ten best leads',async t=>{
 let sent;
 const h=await panel(t,list(),body=>{sent=body;return {list:list({status:'queued',count:22,phase:'researching'})};});
 const pool=h.find('#company-list-content .cl-pool');
 assert.ok(pool,'pool block rendered');
 assert.equal(h.find('#company-list-content').children[1],pool,'directly under the list heading');
 assert.match(pool.textContent,/~18–34 potential leads match these criteria/);
 assert.match(pool.textContent,/7 strong fit \(80\+\)/);
 assert.match(pool.textContent,/40 sources waiting to be checked/);
 assert.match(pool.textContent,/not a market count\. Confidence: fair/);
 const button=h.find('[data-cl="add-best"]');
 assert.equal(button.textContent,'Add next 10 best leads →');
 await h.click('add-best');
 assert.deepEqual({action:sent.action,additional:sent.additional,id:sent.id,revision:sent.revision},{action:'extend',additional:10,id:'one',revision:1});
 assert.equal(h.find('[data-cl="add-best"]'),null,'no add button while research runs');
 assert.match(h.find('.cl-pool').textContent,/updates as research runs/);
});

test('an exhausted list says so and offers a plain retry, not a promise',async t=>{
 const h=await panel(t,list({status:'incomplete',failureCode:'search_exhausted',phase:'exhausted',pending:0}));
 const pool=h.find('.cl-pool');
 assert.equal(pool.dataset.poolState,'exhausted');
 assert.match(pool.textContent,/Likely reached the end · 12 leads found; the search ran out of new sources/);
 const button=h.find('[data-cl="add-best"]');
 assert.equal(button.textContent,'Search again for 10 more');
 assert.equal(button.className,'secondary-btn');
});

test('a paused list keeps Resume as its action; the pool only informs',async t=>{
 const h=await panel(t,list({status:'canceled',count:20,phase:'researching'}));
 assert.ok(h.find('.cl-pool'));
 assert.equal(h.find('[data-cl="add-best"]'),null);
 assert.ok(h.find('[data-cl="resume"]'));
});

test('leads from the latest addition are marked New where their score ranks them',async t=>{
 const started=Date.parse('2026-12-06T09:00:00Z');
 const h=await panel(t,list({kept:14,count:14,run:{startedAt:started,baseline:12,milestones:{}},checkedAt:i=>i===3||i===13?'2026-12-06T09:05:00Z':'2026-12-06T08:00:00Z'}));
 const marked=[...h.w.document.querySelectorAll('.cl-new')].map(el=>el.closest('tr').querySelector('strong').textContent);
 assert.deepEqual(marked,['Works 3'],'Works 13 ranks 14th, outside the first ten shown');
 await h.click('show-all');
 assert.deepEqual([...h.w.document.querySelectorAll('.cl-new')].map(el=>el.closest('tr').querySelector('strong').textContent),['Works 3','Works 13']);
});

test('a list that stopped at its target with nothing queued is open-ended, not a closed count',async t=>{
 const l=list({pending:0,rejected:0,near:0,kept:12});
 const p=M.leadPool(l);
 assert.equal(p.openEnded,true);assert.equal(p.high,null);assert.equal(p.low,12);
 const h=await panel(t,l);
 assert.match(h.find('.cl-pool').textContent,/12\+ potential leads match these criteria/);
 assert.match(h.find('.cl-pool').textContent,/most checked companies match/);
 assert.match(h.find('.cl-pool').textContent,/more may exist/);
});

test('an exhausted list offers one way on: Search again, not a Resume that would stop at once',async t=>{
 const h=await panel(t,list({status:'incomplete',failureCode:'search_exhausted',phase:'exhausted',pending:0}));
 assert.equal(h.find('[data-cl="resume"]'),null);
 assert.ok(h.find('[data-cl="add-best"]'));
});

test('assessment-stage gaps count as checked companies but not as close calls (Codex review)',()=>{
 const l=list({kept:12,rejected:0,near:0,pending:10});
 l.incompleteChecks=Array.from({length:90},(_,i)=>({url:'https://a'+i+'.example/',company:'A '+i,status:'needs_evidence',stage:'assessment',reason:'Identity evidence incomplete'}));
 const p=M.leadPool(l);
 assert.equal(p.assessed,102);assert.equal(p.nearMisses,0);
 assert.ok(p.rate<0.2,'12 of 102 is no "most companies match"');
});

test('near misses never close the upper end of a list stopped at its target (Codex review)',()=>{
 const p=M.leadPool(list({kept:12,rejected:20,near:1,pending:0}));
 assert.equal(p.openEnded,true);assert.equal(p.high,null);assert.equal(p.remaining,null);
});
