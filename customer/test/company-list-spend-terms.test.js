const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const M=require('../company-lists.js');

// Audit 13 Dec 2026: Find companies starts paid research directly, while the $5 AI checkpoint and the
// separate provider billing sat in collapsed options; results showed usage without the checkpoint.
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const settle=async()=>{for(let i=0;i<10;i++)await tick();};
const options=M.options({targetMarkets:['Denmark'],answers:{ideal_customer:'Manufacturers'},market:{icps:[{id:'core',type:'core',active:true}],signals:[]}});
const criteria=M.configuration({profileIds:['core'],signalMode:'off',count:10,markets:['Denmark']},options);
const list=()=>({id:'one',name:'Manufacturers',criteria,status:'incomplete',failureCode:'research_spend',revision:1,results:[],receipts:[],incompleteChecks:[],progress:{count:0,target:10,checked:40,operations:60,allowance:100,reasoningSpend:{used:4820000,limit:5000000}}});
async function app(t){
 const w=new JSDOM('<main id="step-5"><section class="discovery-panel"><div id="company-search-context"></div></section></main>',{runScripts:'outside-only',url:'https://app.example/'}).window;
 t.after(()=>w.close());
 w.LeadIntelCompanyLists=M;w.AbortSignal=AbortSignal;w.MutationObserver=class{observe(){}};w.setTimeout=()=>1;w.clearTimeout=()=>{};
 w.LeadIntelServerBridge={session:{authenticated:true,user:{id:'user'}},workspace:{id:'workspace',role:'owner'}};
 w.fetch=async url=>{const params=new URL(url).searchParams,body=params.has('options')?{options}:params.get('id')?{list:list()}:{lists:[list()]};return {ok:true,json:async()=>body};};
 w.eval(fs.readFileSync(path.join(__dirname,'../company-lists-ui.js'),'utf8'));
 w.document.dispatchEvent(new w.Event('DOMContentLoaded'));await settle();
 return w;
}
test('the spend terms sit beside Find companies, not inside collapsed options',async t=>{
 const w=await app(t);
 w.document.querySelector('[data-cl="new"]').click();await settle();
 const find=w.document.querySelector('[data-cl="find"]'),terms=w.document.querySelector('[data-cl-spend-terms]');
 assert.ok(find&&terms,'Find companies and its spend terms are rendered');
 assert.equal(terms.closest('details'),null,'the terms are not hidden in a collapsed section');
 assert.equal(terms.closest('form'),find.closest('form'));
 assert.match(terms.textContent,/\$5 estimated AI reasoning checkpoint/);
 assert.match(terms.textContent,/does not cap those charges/);
});
test('results repeat the usage against the checkpoint',async t=>{
 const w=await app(t);
 w.document.querySelector('[data-cl="lists"]').click();await settle();
 w.document.querySelector('[data-cl="open"]').click();await settle();
 assert.match(w.document.getElementById('company-list-content').textContent,/\$4\.82 of the \$5\.00 checkpoint\. Search provider charges are separate/);
});
test('Economy shows its actual checkpoint, source switches and operation limit before launch',async t=>{
 const w=await app(t);
 w.fetch=async()=>({ok:true,json:async()=>({options:{...options,researchPlan:{mode:'economy',initialUsd:2,paused:['perplexity']}}})});
 w.document.querySelector('[data-cl="new"]').click();await settle();
 const terms=w.document.querySelector('[data-cl-spend-terms]').textContent;
 assert.match(terms,/Economy.*\$2 estimated/);
 assert.match(terms,/Paused for this list: Perplexity/);
 assert.doesNotMatch(terms,/0\.005/);
 const form=w.document.querySelector('#company-list-form');
 const count=Number(form.elements.preset.value);
 assert.match(w.document.querySelector('#cl-more-summary').textContent,new RegExp(Math.max(20,count*12)+' operations'));
});
