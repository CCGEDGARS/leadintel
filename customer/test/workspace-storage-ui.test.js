const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{JSDOM}=require('jsdom');
const file=path.join(__dirname,'../workspace-storage-ui.js');
const payload=(workspace='w1',over={})=>({workspace_id:workspace,plan:{key:'included',name:'Included'},records:{used_bytes:4000000,limit_bytes:100000000,state:'available',measured:true,percent:4},files:{used_bytes:0,limit_bytes:1000000000,state:'available',measured:true,percent:0},billing:{setup_required:true,checkout_ready:false,can_upgrade:false,can_manage:false,status:'not_subscribed',payment_issue:false},upgrade:{records_limit_bytes:500000000,files_limit_bytes:10000000000},...over});
function mount({authenticated=true,fetcher}={}){
 assert.ok(fs.existsSync(file),'workspace storage panel is missing');
 const w=new JSDOM('<html><head></head><body><aside id="ai-settings-drawer"><div id="ai-engine-summary"></div></aside></body></html>',{url:'https://app.test/customer/',runScripts:'outside-only'}).window;
 w.LeadIntelServerBridge={ready:true,session:{authenticated,user:{id:'u1'}},workspace:authenticated?{id:'w1',role:'owner'}:null};
 const calls=[];w.fetch=async(url,options)=>{calls.push({url,options});return fetcher?fetcher(url,options):{ok:true,json:async()=>payload(new URL(url).searchParams.get('workspace_id'))};};
 w.eval(fs.readFileSync(file,'utf8'));return {w,calls};
}
test('authenticated settings show real usage and included/upgrade amounts without pretending checkout is active',async()=>{
 const {w}=mount();try{await w.LeadIntelStorage.refresh();const card=w.document.getElementById('workspace-storage-card');assert.match(card.textContent,/4 MB/);assert.match(card.textContent,/100 MB/);assert.match(card.textContent,/1 GB/);assert.doesNotMatch(card.textContent,/Storage Plus|500 MB/,'no upsell at 4% use');assert.equal(card.querySelector('[data-storage-action="checkout"]'),null);assert.equal(card.querySelector('[data-storage-action="portal"]'),null);assert.match(card.textContent,/awaiting billing setup/);}finally{w.close();}
});
test('a public shared link requests no storage data and never shows another account usage',async()=>{
 const {w,calls}=mount({authenticated:false});try{await w.LeadIntelStorage.refresh();assert.equal(calls.length,0);assert.match(w.document.getElementById('workspace-storage-card').textContent,/Sign in/);assert.equal(w.document.querySelector('progress'),null);}finally{w.close();}
});
test('full storage and payment failure are red; connection failure is yellow',async()=>{
 let failure=false;const {w}=mount({fetcher:async()=>{if(failure)throw Error('network');return {ok:true,json:async()=>payload('w1',{records:{used_bytes:100000000,limit_bytes:100000000,state:'full',measured:true,percent:100},billing:{setup_required:false,checkout_ready:true,can_upgrade:true,can_manage:true,status:'past_due',payment_issue:true}})};}});
 try{await w.LeadIntelStorage.refresh();assert.ok(w.document.querySelector('#workspace-storage-card.is-error'));assert.ok(w.LeadIntelStorage.attentionItems().every(x=>x.severity==='error'));failure=true;await w.LeadIntelStorage.refresh();assert.ok(w.document.querySelector('[data-storage-connection].is-warning'));}finally{w.close();}
});
test('a late response from another workspace cannot overwrite the new user storage meter',async()=>{
 let finish;const {w}=mount({fetcher:async()=>new Promise(r=>{finish=r;})});try{const old=w.LeadIntelStorage.refresh();w.LeadIntelServerBridge.workspace={id:'w2',role:'owner'};w.dispatchEvent(new w.CustomEvent('leadintel:workspace-changed'));finish({ok:true,json:async()=>payload('w1')});await old;assert.doesNotMatch(w.document.getElementById('workspace-storage-card').textContent,/4 MB/);}finally{w.close();}
});
test('temporary Stripe outage keeps usage visible and explains disabled billing in yellow',async()=>{
 const {w}=mount({fetcher:async()=>({ok:true,json:async()=>payload('w1',{billing:{setup_required:false,checkout_ready:false,can_upgrade:false,can_manage:false,payment_issue:false,available:false,message:'Storage billing is temporarily unavailable. Your storage usage and saved data remain available.'}})})});
 try{await w.LeadIntelStorage.refresh();const card=w.document.getElementById('workspace-storage-card');assert.match(card.textContent,/4 MB/);assert.match(card.textContent,/billing is temporarily unavailable/);assert.ok(card.classList.contains('is-warning'));assert.equal(card.classList.contains('is-error'),false);assert.equal(card.querySelector('[data-storage-action="checkout"]'),null);assert.equal(card.querySelector('[data-storage-action="refresh"]'),null);assert.ok(w.LeadIntelStorage.attentionItems().some(item=>item.id==='storage-billing-connection'&&item.severity==='recommendation'));}finally{w.close();}
});
test('owners see the billing action for their current plan beside Manage storage, including for platform admins',async()=>{
 let plus=false;
 const {w}=mount({fetcher:async()=>({ok:true,json:async()=>payload('w1',{plan:{key:plus?'plus':'included',name:plus?'Storage Plus':'Included'},records:{used_bytes:85000000,limit_bytes:100000000,state:'warning',measured:true,percent:85},billing:{can_upgrade:!plus,can_manage:plus,checkout_ready:true}})})});
 try{
  w.LeadIntelServerBridge.session.user.platform_admin=true;
  const actions=()=>Array.from(w.document.querySelectorAll('#workspace-storage-card button'),b=>b.dataset.storageAction);
  await w.LeadIntelStorage.refresh();
  assert.deepEqual(actions(),['checkout','manage']);
  assert.equal(w.document.querySelector('#workspace-storage-card select'),null);
  assert.ok(w.document.querySelector('button[data-storage-action="manage"]'));
  plus=true;
  await w.LeadIntelStorage.refresh();
  assert.deepEqual(actions(),['portal','manage']);
 }finally{w.close();}
});

test('Buy storage submits one authenticated checkout for the current workspace',async()=>{
 let finish;
 const {w,calls}=mount({fetcher:async(url,options)=>options.method==='POST'?new Promise(resolve=>{finish=resolve;}):{ok:true,json:async()=>payload('w1',{records:{used_bytes:85000000,limit_bytes:100000000,state:'warning',measured:true,percent:85},billing:{can_upgrade:true,checkout_ready:true}})}});
 try{
  await w.LeadIntelStorage.refresh();
  const buy=()=>w.document.querySelector('[data-storage-action="checkout"]');
  buy().click();
  assert.equal(buy().disabled,true);
  buy().click();
  const posts=calls.filter(c=>c.options.method==='POST');
  assert.equal(posts.length,1);
  assert.equal(new URL(posts[0].url).pathname,'/api/storage/checkout');
  assert.equal(new URL(posts[0].url).searchParams.get('workspace_id'),'w1');
  assert.equal(posts[0].options.credentials,'include');
  finish({ok:false,json:async()=>({error:'Checkout could not open.'})});
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(buy().disabled,false);
 }finally{w.close();}
});

test('Storage Plus appears only from 80% use, with its amounts',async()=>{
 const {w}=mount({fetcher:async()=>({ok:true,json:async()=>payload('w1',{records:{used_bytes:82000000,limit_bytes:100000000,state:'warning',measured:true,percent:82}})})});
 try{await w.LeadIntelStorage.refresh();const card=w.document.getElementById('workspace-storage-card');assert.match(card.textContent,/Storage Plus/);assert.match(card.textContent,/500 MB/);assert.match(card.textContent,/10 GB/);}finally{w.close();}
});
test('the card shows what fills storage, growth per Find buyers run and what was cleaned automatically',async()=>{
 const summary={areas:[{key:'find_buyers',label:'Find buyers runs',bytes:30000000},{key:'workspace',label:'Saved workspace',bytes:3500000}],find_buyers_per_run_bytes:400000,find_buyers_runs_sampled:10,cleaned_last_30_days_bytes:16000000,retention:'Find buyers keeps the latest run per company in full.'};
 const {w}=mount({fetcher:async()=>({ok:true,json:async()=>payload('w1',{summary})})});
 try{await w.LeadIntelStorage.refresh();const box=w.document.querySelector('[data-storage-summary]');assert.ok(box);assert.match(box.textContent,/Find buyers runs\s*30 MB/);assert.match(box.textContent,/Saved workspace/);assert.match(w.document.querySelector('[data-storage-growth]').textContent,/400 KB.*last 10 runs/);assert.match(w.document.querySelector('[data-storage-cleaned]').textContent,/16 MB/);assert.match(box.textContent,/latest run per company/);}finally{w.close();}
});
test('selecting the Storage tab loads the storage details; a hidden card does not ask for them',async()=>{
 const {w,calls}=mount();
 try{
  await w.LeadIntelStorage.refresh();
  const card=w.document.getElementById('workspace-storage-card');card.setAttribute('data-settings-hidden','1');
  await w.LeadIntelStorage.refresh({detail:true});
  assert.equal(new URL(calls.at(-1).url).searchParams.get('detail'),null,'hidden tab: no detail');
  card.removeAttribute('data-settings-hidden');
  w.dispatchEvent(new w.CustomEvent('leadintel:settings-tab-selected',{detail:{tab:'storage'}}));
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(new URL(calls.at(-1).url).searchParams.get('detail'),'1','Storage tab selected: detail requested');
 }finally{w.close();}
});
