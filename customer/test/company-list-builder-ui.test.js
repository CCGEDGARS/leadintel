const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const M=require('../company-lists.js');

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const options=M.options({
 targetMarkets:['Denmark'],answers:{ideal_customer:'Manufacturers'},
 market:{icps:[{id:'core',type:'core',active:true},{id:'trigger',type:'trigger-led',active:true}],
  signals:[{id:'expansion',name:'Expansion',active:true}]}
});
const criteria=M.configuration({profileIds:['core'],signalMode:'off',count:10,markets:['Denmark']},options);
function list(status='running',revision=1){
 const results=[['Zinc',80],['Amber',60]].map(([company,score])=>({
  company,domain:company.toLowerCase()+'.example',website:'https://'+company.toLowerCase()+'.example/',
  score,fitScore:score,signalBonus:0,matches:[{name:'Core',kind:'profile',strength:score,score,url:'https://source.example/'}],
  checkedAt:'2026-11-19T12:00:00Z'
 }));
 return {id:'one',name:'Manufacturers',criteria,status,revision,results,receipts:[],progress:{count:2,target:10,checked:2,operations:8,allowance:10}};
}
function setup(t,respond){
 const dom=new JSDOM('<main id="step-5"><section class="discovery-panel"><div id="company-search-context"></div></section></main>',{runScripts:'outside-only',url:'https://app.example/'}),w=dom.window;
 t.after(()=>w.close());
 w.LeadIntelCompanyLists=M;w.AbortSignal=AbortSignal;
 w.LeadIntelServerBridge={session:{authenticated:true,user:{id:'user'}},workspace:{id:'workspace',role:'owner'}};
 let scheduled;
 w.MutationObserver=class{observe(){}};
 w.setTimeout=(fn,ms)=>{assert.equal(ms,5000);scheduled=fn;return 1;};
 w.clearTimeout=()=>{scheduled=null;};
 w.fetch=async(url,request)=>{
  const params=new URL(url).searchParams,body=request.body&&JSON.parse(request.body);
  const result=params.has('options')?{options}:await respond(params,body);
  return {ok:!result.error,json:async()=>result};
 };
 w.eval(fs.readFileSync(path.join(__dirname,'../company-lists-ui.js'),'utf8'));
 w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
 const find=selector=>w.document.querySelector(selector);
 return {w,find,poll:()=>scheduled(),scheduled:()=>scheduled,
  async click(command){find('[data-cl="'+command+'"]').click();await tick();},
  change(name,value){const el=find('[name="'+name+'"]');el.value=value;el.dispatchEvent(new w.Event('change',{bubbles:true}));}
 };
}
test('Review reports missing required triggers at the action and shows the effective optional mode with the chosen allowance',async t=>{
 let request;
 const h=setup(t,(_params,body)=>{request=body;return {error:'Strategy changed. Reopen Build company list.'};});
 await h.click('new');h.find('[name="signal"]').click();
 h.change('budget','10');await h.click('review');
 const error=h.find('#company-list-form-error');
 assert.equal(error.hidden,false);assert.equal(h.w.document.activeElement,error);
 assert.match(error.textContent,/signal/i);assert.equal(h.find('[data-cl="start"]'),null);
 h.find('[name="profile"][value="trigger"]').click();assert.equal(error.hidden,true);
 assert.equal(h.find('#company-list-optional-signals').hidden,false);
 assert.match(h.find('#company-list-allowance-note').textContent,/10 companies takes at least 32 operations/);
 await h.click('review');
 assert.match(h.find('#company-list-preview').textContent,/Profiles only/);
 assert.match(h.find('#company-list-preview').textContent,/Up to 10 research operations/);
 assert.equal(h.w.document.activeElement,h.find('#company-list-preview h4'));
 await h.click('start');assert.equal(request.count,10);assert.equal(request.budget,10);
 assert.equal(error.hidden,false);assert.equal(h.w.document.activeElement,error);
 assert.match(error.textContent,/Strategy changed/);
 h.change('preset','custom');h.change('count','1');
 assert.equal(h.find('#company-list-allowance-note').hidden,true);
 assert.equal(h.find('[name="budget"]').value,'10');assert.equal(h.find('[data-cl="start"]'),null);
 h.change('signalMode','require');await h.click('review');
 assert.equal(error.hidden,false);assert.equal(h.find('[data-cl="start"]'),null);
});
test('a delayed running status cannot restore a paused list or its timer; a deleted list clears stale actions',async t=>{
 let read=0,releasePoll,removed=false;
 const h=setup(t,(_params,body)=>{
  if(body){assert.deepEqual(body,{action:'pause',id:'one',revision:1});return {list:list('canceled',2)};}
  if(++read===2)return new Promise(resolve=>{releasePoll=()=>resolve({list:list()});});
  return {list:removed?null:list()};
 });
 await h.w.LeadIntelCompanyListUI.open('one');
 const pending=h.poll();await tick();await h.click('pause');
 assert.match(h.find('.cl-result-heading').textContent,/Paused/);
 releasePoll();await pending;
 assert.match(h.find('.cl-result-heading').textContent,/Paused/);assert.equal(h.scheduled(),null);
 removed=true;await h.click('refresh');
 assert.match(h.find('#company-list-content').textContent,/deleted/);assert.equal(h.find('[data-cl="buyer"]'),null);
});
test('sorting preserves the open evidence for the same company and labels the displayed order',async t=>{
 const h=setup(t,()=>({list:list('complete',3)}));
 await h.w.LeadIntelCompanyListUI.open('one');
 const top=()=>h.find('tbody tr td strong').textContent;
 assert.equal(top(),'Zinc');
 const first=h.find('tbody tr');
 assert.equal(first.querySelector('.cl-rank').textContent,'1');
 const score=first.querySelector('.cl-fit details');
 assert.equal(score.open,false);
 assert.match(score.querySelector('summary').textContent,/^\d+\/100$/);
 score.querySelector('summary').click();
 assert.equal(score.open,true);
 assert.ok(first.querySelector('[data-cl="buyer"]'));
 assert.match(h.find('tbody tr').textContent,/Profile fit 80\/90 · Signal bonus \+0\/10/);
 assert.match(h.find('[data-detail="company:zinc.example"]').textContent,/Assessed strength 80\/100 · Profile fit 80\/90/);
 h.find('[data-detail="company:zinc.example"]').open=true;
 const sort=async key=>{h.find('[data-sort="'+key+'"]').click();await tick();};
 await sort('company');assert.equal(top(),'Amber');assert.equal(h.find('th[aria-sort]').getAttribute('aria-sort'),'ascending');
 assert.equal(h.find('[data-detail="company:zinc.example"]').open,true);
 assert.equal(h.find('[data-detail="company:amber.example"]').open,false);
 await sort('company');assert.equal(top(),'Zinc');assert.equal(h.find('th[aria-sort]').getAttribute('aria-sort'),'descending');
 await sort('score');assert.equal(top(),'Zinc');
});

test('Find companies starts research in one click; blockers stop inline with no request; Review criteria stays available',async t=>{
 let request;
 const h=setup(t,(_params,body)=>{request=body;return {list:list()};});
 await h.click('new');
 assert.equal(h.find('[data-cl="find"]').className,'primary-btn');
 assert.equal(h.find('[data-cl="review"]').className,'secondary-btn');
 h.find('[name="signal"]').click();h.change('signalMode','require');
 await h.click('find');
 const error=h.find('#company-list-form-error');
 assert.equal(error.hidden,false);assert.equal(h.w.document.activeElement,error);
 assert.equal(request,undefined,'a blocked start sends nothing');
 h.find('[name="signal"]').click();
 assert.equal(error.hidden,true,'editing the form clears the blocker');
 await h.click('find');
 assert.equal(request.action,'start');assert.equal(request.count,10);
 assert.ok(Array.isArray(request.profileIds)&&request.profileIds.includes('core'));
 assert.match(h.find('#company-list-content').textContent,/Manufacturers/);
});

test('optional settings start folded under one line that states what they will do',async t=>{
 const h=setup(t,()=>({error:'unused'}));
 await h.click('new');
 const more=h.find('#company-list-more-options');
 assert.equal(more.open,false,'references, industries and the operation limit start folded');
 assert.ok(more.contains(h.find('[name="budget"]')));
 assert.ok(!more.contains(h.find('[name="markets"]'))&&!more.contains(h.find('[data-cl="review"]')),'count, markets and the action stay visible');
 assert.equal(h.find('#cl-more-summary').textContent,'Runs toward 10');
 h.change('budget','40');
 assert.equal(h.find('#cl-more-summary').textContent,'Limit: 40 operations');
 h.change('budget','');h.change('preset','20');
 assert.equal(h.find('#cl-more-summary').textContent,'Runs toward 20');
});

test('a list says how many sites it did not read again because earlier lists refused them twice',async t=>{
 const h=setup(t,()=>{const l=list();l.progress.refusedLeftOut=7;return {list:l};});
 await h.click('new');await h.click('find');
 const note=h.find('.cl-refused-left-out');
 assert.ok(note,'the count is shown on the list');
 assert.match(note.textContent,/^7 sites were not read again: earlier lists checked them twice and found no proof\. They get another try after 30 days\.$/);
});

test('a list says how many pages were not read because the backup reader has no credits',async t=>{
 const h=setup(t,()=>{const l=list();l.progress.backupReaderNoCredits=3;return {list:l};});
 await h.click('new');await h.click('find');
 const note=h.find('.cl-backup-reader-empty');
 assert.ok(note,'the count is shown on the list');
 assert.match(note.textContent,/^3 pages were not read: the site did not answer the first reader and the backup reader \(Firecrawl\) has no credits\. The list went on without them\.$/);
});

test('a repeat list says how many companies were left out because earlier lists hold them',async t=>{
 const h=setup(t,()=>{const l=list();l.progress.knownLeftOut=12;return {list:l};});
 await h.click('new');await h.click('find');
 const note=h.find('.cl-known-left-out');
 assert.ok(note,'the left-out count is shown on the list');
 assert.match(note.textContent,/^12 companies were left out because they are already in your earlier lists\./);
 const plain=setup(t,()=>({list:list()}));
 await plain.click('new');await plain.click('find');
 assert.equal(plain.find('.cl-known-left-out'),null,'a list that left nothing out shows no note');
});

// Owner request, 23 Dec 2026: the list form offers how strong a match to keep: 60, 70 or 80, default 80.
test('the build form offers a minimum match of 60, 70 or 80 and defaults to 80',()=>{
 const source=require('node:fs').readFileSync(require('node:path').join(__dirname,'..','company-lists-ui.js'),'utf8');
 const select=source.match(/<select name="minimumScore"[^>]*>(.*?)<\/select>/s);
 assert.ok(select,'the choice is on the form');
 assert.deepEqual([...select[1].matchAll(/<option value="(\d+)"( selected)?>/g)].map(m=>[Number(m[1]),Boolean(m[2])]),[[80,true],[70,false],[60,false]]);
 assert.match(source,/minimumScore:\[60,70\]\.includes\(Number\(data\.get\('minimumScore'\)\)\)\?Number\(data\.get\('minimumScore'\)\):80/,'anything else is sent as 80');
});
