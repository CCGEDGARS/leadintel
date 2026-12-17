const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const root=path.join(__dirname,'..');
const modelPath=path.join(root,'attention-centre-model.js');
const Attention=fs.existsSync(modelPath)?require(modelPath):{};

test('attention model prioritizes current required gaps and ignores optional gaps',()=>{
  assert.equal(typeof Attention.buildAttentionItems,'function');
  const items=Attention.buildAttentionItems({workspaceStarted:true,model:[{
    id:1,status:'current',name:'Company & Market',steps:[
      {id:'website',label:'Website activated',complete:false,optional:false,action:'Activate website'},
      {id:'markets',label:'Target markets selected',complete:true,optional:false},
      {id:'brand',label:'Brand configured',complete:false,optional:true}
    ]
  }]});
  assert.deepEqual(items.map(item=>item.id),['stage-1-website']);
  assert.equal(items[0].severity,'recommendation');
  assert.equal(items[0].target.type,'stage');
});

test('a pristine reset workspace is all clear until the user starts working',()=>{
  const items=Attention.buildAttentionItems({workspaceStarted:false,unsaved:false,model:[{
    id:1,status:'current',name:'Company & Market',steps:[
      {id:'website',label:'Website activated',complete:false,optional:false},
      {id:'markets',label:'Target markets selected',complete:false,optional:false}
    ]
  }]});
  assert.deepEqual(items,[]);
});

test('attention model surfaces failed and stalled work automatically',()=>{
  const now=Date.parse('2026-09-17T12:00:00Z');
  const items=Attention.buildAttentionItems({now,tasks:[
    {id:'failed',title:'Market research',status:'error',stage:'Needs attention',error:'Request failed',updatedAt:now-1000},
    {id:'stalled',title:'Company discovery',status:'running',stage:'Searching',updatedAt:now-181000},
    {id:'healthy',title:'Enrichment',status:'running',stage:'Checking',updatedAt:now-1000}
  ]});
  assert.deepEqual(items.map(item=>item.id),['task-failed','task-stalled']);
  assert.ok(items.every(item=>item.target.type==='tasks'));
  assert.ok(items.every(item=>item.severity==='recommendation'));
});

test('attention model includes unsaved work and bounded runtime failures',()=>{
  const items=Attention.buildAttentionItems({unsaved:true,runtimeErrors:[
    {id:'runtime-1',message:'Component failed'},
    {id:'runtime-2',message:'api_key=secret must not leak'}
  ]});
  assert.equal(items[0].id,'runtime-runtime-1');
  assert.doesNotMatch(items.map(item=>item.detail).join(' '),/secret/);
  const unsaved=items.find(item=>item.id==='unsaved-workspace');
  assert.equal(unsaved.severity,'recommendation');
});

test('customer shell exposes an automatic Attention control and drawer runtime',()=>{
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  assert.match(html,/id="workspace-attention"/);
  assert.match(html,/data-attention-count/);
  assert.match(html,/attention-centre-model\.js\?v=/);
  assert.match(html,/attention-centre\.js\?v=/);
  assert.match(html,/attention-centre-model\.js\?v=20261003-workspace-status-v1/);
  assert.match(html,/attention-centre\.js\?v=20261003-workspace-status-v1/);
});

test('confirmed reset refreshes Attention and clears transient runtime errors',()=>{
  const app=fs.readFileSync(path.join(root,'app.js'),'utf8');
  const runtime=fs.readFileSync(path.join(root,'attention-centre.js'),'utf8');
  assert.match(app,/leadintel:workspace-reset/);
  assert.match(runtime,/leadintel:workspace-reset/);
  assert.match(runtime,/runtimeErrors\s*=\s*\[\]/);
  assert.match(runtime,/workspace-reset[\s\S]*LeadIntelJourney\?\.refresh/);
});

test('a zero Attention count is visually hidden even when badge layout uses display grid',()=>{
  const css=fs.readFileSync(path.join(root,'attention-centre.css'),'utf8');
  assert.match(css,/\.attention-trigger>b\[hidden\]\s*\{\s*display:none/);
});


test('workspace health uses red for errors, orange for recommendations and green for healthy state',()=>{
  const runtime=fs.readFileSync(path.join(root,'attention-centre.js'),'utf8');
  const css=fs.readFileSync(path.join(root,'attention-centre.css'),'utf8');
  assert.match(runtime,/severity==='error'/);
  assert.match(runtime,/severity==='recommendation'/);
  assert.match(runtime,/attention-empty is-healthy/);
  assert.match(runtime,/actionableItems/);
  assert.match(css,/\.attention-item\.is-error[^}]*#c2413b/);
  assert.match(css,/\.attention-item\.is-recommendation[^}]*#f59e0b/);
  assert.match(css,/\.attention-empty\.is-healthy[^}]*#2f7d5c/);
});

test('workspace health identifies every confirmed provider credit issue without treating a plain rate limit as exhaustion',()=>{
  const issues=Attention.providerCreditIssues({
    ai:{providers:[{provider:'openai',configured:true,credit_issue:{code:'credits_exhausted',source:'customer'}},{provider:'gemini',configured:true,credit_issue:{code:'credits_exhausted',source:'customer'}},{provider:'anthropic',configured:true,credit_issue:null}]},
    services:{providers:[{provider:'firecrawl',configured:true,credit_issue:{code:'credits_exhausted',source:'managed'}},{provider:'apollo',configured:true,credit_issue:{code:'credits_exhausted',source:'managed'}}]}
  });
  const items=Attention.buildAttentionItems({workspaceStarted:false,providerIssues:issues,aiProviderIssue:{provider:'openai',code:'credit_balance_exhausted'}});
  assert.deepEqual(items.map(item=>item.title),['OpenAI credit or billing issue','Google Gemini credit or billing issue','Firecrawl credit or billing issue','Apollo.io credit or billing issue']);
  assert.ok(items.every(item=>item.severity==='error'&&item.target.type==='settings'));
  assert.match(items[2].detail,/LeadIntel manages Firecrawl billing/);
  assert.equal(Attention.providerCreditIssues({ai:{providers:[{provider:'gemini',configured:true,credit_issue:null}]}}).length,0);
});

test('Workspace Health polls provider status and clears recovered credit alerts',async()=>{
  const source=fs.readFileSync(path.join(root,'attention-centre.js'),'utf8');
  const {JSDOM}=require('jsdom');
  const dom=new JSDOM('<button id="workspace-attention"><b data-attention-count></b><em data-attention-summary></em></button>');
  const document=dom.window.document;
  let exhausted=true;
  const handlers={};const window={document,LeadIntelAttentionModel:Attention,LeadIntelServerBridge:{workspace:{id:'workspace-1'},session:{authenticated:true}},localStorage:{getItem(key){return key==='leadintel_customer_v2_discovery'?JSON.stringify({searchFailures:[{status:402}]}):null;}},LeadIntelJourney:{getModel(){return [];}},LeadIntelTaskCentre:{list(){return [];}},addEventListener(name,fn){handlers[name]=fn;},setInterval(){},fetch:async url=>({ok:true,json:async()=>url.includes('/ai/status')?{providers:[{provider:'gemini',configured:true,credit_issue:exhausted?{code:'credits_exhausted',source:'customer'}:null}]}:{providers:[]}})};
  vm.runInNewContext(source,{window,setTimeout,clearTimeout,Date,Promise});
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(window.LeadIntelAttention.list().some(item=>item.title==='Google Gemini credit or billing issue'));
  exhausted=false;
  // A different signed-in workspace must never inherit the previous workspace's alert.
  window.LeadIntelServerBridge.workspace.id='workspace-2';
  handlers['leadintel:server-ready']();await new Promise(resolve=>setImmediate(resolve));
  assert.ok(!window.LeadIntelAttention.list().some(item=>item.severity==='error'));
  await window.LeadIntelAttention.recheck();assert.ok(!window.LeadIntelAttention.list().some(item=>item.provider==='firecrawl'||item.severity==='error'));
  dom.window.close();
});

test('workspace health identifies exhausted OpenAI API credits and clears after successful synthesis',()=>{
  const state={website:'https://www.ercon.lv/'};
  const failed={website:'https://www.ercon.lv',generatedAt:'2026-09-24T16:00:00.000Z',mode:'evidence',sourceCount:13,reason:'OpenAI request failed (429) · code: credit_balance_exhausted'};
  const issue=Attention.aiProviderIssueFromResearch({state,researchMeta:failed});
  assert.deepEqual(issue,{provider:'openai',code:'credit_balance_exhausted',sourceCount:13});

  const items=Attention.buildAttentionItems({workspaceStarted:false,aiProviderIssue:issue});
  assert.equal(items.length,1);
  assert.equal(items[0].severity,'error');
  assert.equal(items[0].title,'OpenAI API credits exhausted');
  assert.match(items[0].detail,/13 saved company research sources/i);
  assert.equal(items[0].target.type,'ai-billing');

  const success={...failed,mode:'ai',reason:''};
  assert.equal(Attention.aiProviderIssueFromResearch({state,researchMeta:success}),null);
  assert.deepEqual(Attention.buildAttentionItems({workspaceStarted:false,aiProviderIssue:null}),[]);
});

test('workspace health ignores an OpenAI credit error for a different active company',()=>{
  const issue=Attention.aiProviderIssueFromResearch({
    state:{website:'https://other-company.example'},
    researchMeta:{website:'https://www.ercon.lv',generatedAt:'2026-09-24T16:00:00.000Z',mode:'evidence',reason:'OpenAI request failed (429) · code: credit_balance_exhausted'}
  });
  assert.equal(issue,null);
});

test('workspace health sends the credit warning action to OpenAI billing',()=>{
  const runtime=fs.readFileSync(path.join(root,'attention-centre.js'),'utf8');
  assert.match(runtime,/Open OpenAI billing/);
  assert.match(runtime,/https:\/\/platform\.openai\.com\/settings\/organization\/billing\/overview/);
  assert.match(runtime,/leadintel_customer_v2_research_meta_v1/);
});

test('workspace health renders the saved credit failure, opens billing and clears after synthesis succeeds',()=>{
  const runtimeSource=fs.readFileSync(path.join(root,'attention-centre.js'),'utf8');
  const local=new Map([
    ['leadintel_customer_v2_state',JSON.stringify({website:'https://www.ercon.lv/'})],
    ['leadintel_customer_v2_research_meta_v1',JSON.stringify({website:'https://www.ercon.lv',generatedAt:'2026-09-24T16:00:00.000Z',mode:'evidence',sourceCount:13,reason:'OpenAI request failed (429) · code: credit_balance_exhausted'})]
  ]);
  const makeElement=()=>({children:[],handlers:{},dataset:{},hidden:false,textContent:'',classList:{add(){},remove(){}},setAttribute(){},focus(){},append(...children){this.children.push(...children);},appendChild(child){this.children.push(child);},replaceChildren(...children){this.children=children;},addEventListener(type,handler){this.handlers[type]=handler;},querySelector(selector){return this.queries?.[selector]||null;}});
  const trigger=makeElement(),count=makeElement(),summary=makeElement(),list=makeElement(),closeButton=makeElement();
  trigger.queries={'[data-attention-count]':count,'[data-attention-summary]':summary};
  const ids=new Map([['workspace-attention',trigger]]);
  const document={
    readyState:'complete',
    documentElement:{appendChild(element){if(element.id)ids.set(element.id,element);}},
    getElementById(id){return ids.get(id)||null;},
    createElement(){const element=makeElement();element.queries={'.attention-list':list,'.attention-close':closeButton};return element;},
    querySelector(){return null;},
    addEventListener(){}
  };
  const opened=[];
  const window={
    document,localStorage:{getItem(key){return local.get(key)||null;}},LeadIntelAttentionModel:Attention,
    LeadIntelWorkspacePersistence:{hasMeaningfulWorkspaceData(){return false;},hasUnsavedChanges(){return false;}},
    LeadIntelJourney:{getModel(){return []; }},LeadIntelTaskCentre:{list(){return []; }},
    handlers:{},addEventListener(type,handler){this.handlers[type]=handler;},setInterval(){},open(...args){opened.push(args);},location:{reload(){assert.fail('billing action must not reload the workspace');}}
  };
  vm.runInNewContext(runtimeSource,{window,setTimeout,clearTimeout});

  assert.equal(window.LeadIntelAttention.list()[0].id,'ai-openai-credit-balance');
  assert.equal(count.textContent,'1');
  trigger.handlers.click();
  const billingAction=list.children[0].children[1];
  assert.equal(billingAction.textContent,'Open OpenAI billing');
  billingAction.handlers.click();
  assert.deepEqual(opened[0],['https://platform.openai.com/settings/organization/billing/overview','_blank','noopener,noreferrer']);

  local.set('leadintel_customer_v2_research_meta_v1',JSON.stringify({website:'https://www.ercon.lv',generatedAt:'2026-09-24T16:10:00.000Z',mode:'ai',sourceCount:13,reason:''}));
  window.LeadIntelAttention.refresh();
  assert.deepEqual(window.LeadIntelAttention.list(),[]);
  assert.equal(count.hidden,true);
  assert.equal(summary.textContent,'Local workspace · Ready');
});

test('billing alone is red; transient failures and unfinished work are yellow',()=>{const items=Attention.buildAttentionItems({tasks:[{id:'timeout',status:'error',error:'HTTP 429 rate limit'}],runtimeErrors:[{message:'Unexpected failure'}],unsaved:true,providerIssues:[{provider:'firecrawl',name:'Firecrawl',source:'customer'}]});assert.equal(items.filter(i=>i.severity==='error').length,1);assert.match(items[0].id,/provider-firecrawl/);assert.equal(Attention.healthSummary(items).status,'error');const rest=items.filter(i=>i.severity!=='error');assert.equal(Attention.healthSummary(rest).status,'recommendation');assert.doesNotMatch(Attention.healthSummary(rest).text,/errors?/);assert.equal(Attention.healthSummary([]).status,'healthy');});
test('optional missing tools stay neutral, configured broken tools need attention, and managed billing is detected',()=>{assert.deepEqual(Attention.providerConnectionIssues({services:{providers:[{provider:'apollo',configured:false,state:'bad',source:'none'}]}}),[]);assert.equal(Attention.providerConnectionIssues({requiredProviders:['hunter'],services:{providers:[{provider:'hunter',configured:false,source:'none',state:'neutral'}]}})[0].severity,'recommendation');assert.equal(Attention.providerConnectionIssues({services:{providers:[{provider:'hunter',configured:true,state:'bad',metadata:{error:'Expired credential'}}]}})[0].severity,'recommendation');assert.equal(Attention.providerCreditIssues({services:{providers:[{provider:'firecrawl',configured:false,source:'managed',credit_issue:{code:'credits_exhausted',source:'managed'}}]}}).length,1);});

test('runtime errors are shown once with a customer-facing message, not the exception text',()=>{
  const items=Attention.buildAttentionItems({workspaceStarted:true,runtimeErrors:[{id:'1',message:'TypeError: x.join is not a function'},{id:'2',message:'TypeError: x.join is not a function'},{id:'3',message:'ReferenceError: y is not defined'}]});
  const runtime=items.filter(item=>item.target?.type==='runtime');
  assert.equal(runtime.length,2);
  for(const item of runtime){assert.doesNotMatch(item.detail,/TypeError|ReferenceError|is not a function/);assert.match(item.detail,/Reload the workspace/);assert.match(item.technical,/Error/);}
});
test('research provider notice names the missing research tools before a paid run',()=>{
  const status=providers=>({ai:{providers:providers.filter(p=>['openai','anthropic','gemini'].includes(p.provider))},services:{providers:providers.filter(p=>['firecrawl','apollo','hunter'].includes(p.provider))}});
  const row=(provider,configured=true)=>({provider,configured});
  assert.match(Attention.researchProviderNotice(status([row('openai'),row('gemini'),row('firecrawl')])),/Evidence review: Gemini/);
  assert.match(Attention.researchProviderNotice(status([row('anthropic'),row('firecrawl')])),/Independent review skipped/);
  assert.match(Attention.researchProviderNotice(status([row('gemini'),row('firecrawl')])),/Independent review skipped/);
  assert.match(Attention.researchProviderNotice(status([row('anthropic'),row('gemini'),row('firecrawl')])),/Evidence review: Gemini/);
  assert.match(Attention.researchProviderNotice(status([row('firecrawl')])),/No AI research provider is connected/);
  assert.match(Attention.researchProviderNotice(status([row('openai'),row('firecrawl')])),/Independent review skipped/);
  assert.match(Attention.researchProviderNotice(status([row('openai'),row('gemini'),row('firecrawl',false)])),/Firecrawl is not connected/);
  assert.equal(Attention.researchProviderNotice({}),'');
  assert.equal(Attention.providerConnected(status([row('apollo',false),row('firecrawl')]),'apollo'),false);
  assert.equal(Attention.providerConnected({services:{providers:[{provider:'apollo',source:'managed'}]}},'apollo'),true);
});

test('attention warns before the 500 KB sync ceiling and explains the fix when it is exceeded',()=>{
  const near=Attention.buildAttentionItems({syncBudget:{bytes:430*1024,limit:500*1024,exceeded:false}}).find(item=>item.id==='workspace-sync-budget');
  assert.ok(near,'a workspace at 86 % of the ceiling gets a notice');
  assert.equal(near.severity,'recommendation');
  assert.match(near.detail,/430 KB of the 500 KB sync limit/);
  assert.doesNotMatch(near.detail,/Clear older company search results/);
  assert.deepEqual(near.target,{type:'stage',id:4},'Companies is journey stage 4; LeadIntelJourney.open() takes the number');
  assert.equal(Attention.buildAttentionItems({syncBudget:{bytes:100*1024,limit:500*1024,exceeded:false}}).some(item=>item.id==='workspace-sync-budget'),false,'a small workspace gets no notice');
  assert.equal(Attention.buildAttentionItems({}).some(item=>item.id==='workspace-sync-budget'),false,'no measurement, no notice');
  const over=Attention.syncBudgetNotice({bytes:null,limit:500*1024,exceeded:true});
  assert.match(over.title,/over the sync limit/);
  assert.match(over.detail,/Cloud save failed/);
  assert.doesNotMatch(over.detail,/500 KB|Clear older/);
  assert.equal(Attention.syncBudgetNotice({bytes:1024*1024}),null);
  const large=Attention.syncBudgetNotice({bytes:7*1024*1024,limit:8*1024*1024});
  assert.match(large.detail,/7168 KB of the 8192 KB/);
  assert.equal(Attention.syncBudgetNotice(null),null);
});

test('workspace persistence measures the compacted sync payload for the attention centre',()=>{
  const persistence=fs.readFileSync(path.join(root,'workspace-persistence.js'),'utf8');
  assert.match(persistence,/lastSyncBudget=\{bytes:Number\(prepared\.bytes\)\|\|0,limit,exceeded:false/);
  assert.match(persistence,/lastSyncBudget=\{bytes:null,limit,exceeded:\/500 KB\|sync limit\|transfer limit\/i\.test/);
  assert.match(persistence,/handleResetClick,syncBudget(?:,|\})/);
  const centre=fs.readFileSync(path.join(root,'attention-centre.js'),'utf8');
  assert.match(centre,/syncBudget:persistence\?\.syncBudget\?\.\(\)\|\|null/);
  assert.doesNotMatch(centre,/bring the workspace under the 500 KB sync limit/);
  assert.match(centre,/Preserve edits before reducing its size/);
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  assert.match(html,/attention-centre-model\.js\?v=[^"]*sync-budget=20261019-v2/);
  assert.match(html,/attention-centre\.js\?v=[^"]*sync-budget=20261019-v2/);
  for(const file of ['app.js','process-map.js'])assert.match(fs.readFileSync(path.join(root,file),'utf8'),/workspace-persistence\.js\?v=[^"'`\s]*sync-budget=20261019-v1/,file+' reloads persistence');
});

test('attention follows the active stage independently of completion status and ignores its optional gaps',()=>{
 const items=Attention.buildAttentionItems({workspaceStarted:true,model:[
  {id:1,status:'current',name:'Legacy selection',steps:[{id:'old',complete:false}]},
  {id:5,active:true,status:'in-progress',name:'Buyers',steps:[{id:'optional',label:'Optional improvement',complete:false,optional:true},{id:'quality',label:'Buyer quality requirements',complete:false,optional:false,action:'Complete buyer quality checks'}]}
 ]});
 assert.deepEqual(items.map(item=>item.id),['stage-5-quality']);assert.equal(items[0].severity,'recommendation');
});
test('a completed active stage never raises optional improvements as an attention issue',()=>{
 const items=Attention.buildAttentionItems({workspaceStarted:true,model:[{id:3,active:true,status:'complete',name:'Strategy',steps:[{id:'approval',complete:true,optional:false},{id:'research',complete:false,optional:true}]}]});
 assert.deepEqual(items,[]);
});
test('an explicitly inactive legacy current marker cannot create an active-stage warning',()=>{
 const items=Attention.buildAttentionItems({workspaceStarted:true,model:[{id:1,active:false,status:'current',steps:[{id:'old',complete:false}]}]});
 assert.deepEqual(items,[]);
});
test('the market preview names the selected service researcher even with multiple connected engines',()=>{
 const status={ai:{research_settings:{primary_provider:'anthropic',secondary_provider:'perplexity'},providers:[
   {provider:'openai',active:true,configured:true},{provider:'anthropic',configured:true},{provider:'gemini',configured:false}
 ]},services:{providers:[{provider:'perplexity',configured:true},{provider:'firecrawl',configured:true}]}};
 assert.match(Attention.researchProviderNotice(status,'deep'),/Page discovery: Claude.*Evidence review: Perplexity/);
 assert.doesNotMatch(Attention.researchProviderNotice(status,'quick'),/review|Gemini/i);
 status.services.providers[0].configured=false;
 assert.match(Attention.researchProviderNotice(status,'deep'),/Perplexity is disconnected/);
});

test('a sync conflict item carries ordered solution steps naming what each choice keeps',async()=>{
  const source=fs.readFileSync(path.join(root,'attention-centre.js'),'utf8');
  const {JSDOM}=require('jsdom');
  const dom=new JSDOM('<button id="workspace-attention"><b data-attention-count></b><em data-attention-summary></em></button>');
  const document=dom.window.document;
  const window={document,CustomEvent:dom.window.CustomEvent,LeadIntelAttentionModel:Attention,LeadIntelServerBridge:{workspace:{id:'workspace-1'},session:{authenticated:true},conflict:true,status:'error'},localStorage:{getItem(){return null;}},LeadIntelJourney:{getModel(){return [];}},LeadIntelTaskCentre:{list(){return [];}},addEventListener(){},setInterval(){},fetch:async()=>({ok:true,json:async()=>({providers:[]})})};
  vm.runInNewContext(source,{window,setTimeout,clearTimeout,Date,Promise});
  await new Promise(resolve=>setImmediate(resolve));
  document.getElementById('workspace-attention').click();
  const drawer=document.getElementById('workspace-attention-drawer');
  assert.ok(drawer&&!drawer.hidden,'the Workspace status drawer opens');
  const steps=drawer.querySelector('.attention-item .attention-steps');
  assert.ok(steps,'the sync item renders an ordered list of solution steps');
  const text=steps.textContent;
  assert.match(text,/Keep my local changes/);
  assert.match(text,/Use server version/);
  assert.match(text,/recovery copy/i);
  assert.ok(steps.querySelectorAll('li').length>=3);
  dom.window.close();
});
