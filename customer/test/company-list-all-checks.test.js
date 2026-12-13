const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const M=require('../company-lists.js');

// Audit 13 Dec 2026 (finding 04): the panel said 45 incomplete or rejected checks but listed only the latest 30,
// so the reason a company was dropped could not be seen without another paid run.
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const settle=async()=>{for(let i=0;i<10;i++)await tick();};
const options=M.options({targetMarkets:['Denmark'],answers:{ideal_customer:'Manufacturers'},market:{icps:[{id:'core',type:'core',active:true}],signals:[]}});
const criteria=M.configuration({profileIds:['core'],signalMode:'off',count:10,markets:['Denmark']},options);
const checks=Array.from({length:45},(_,i)=>({url:'https://c'+i+'.example/',company:'Company '+i,status:i<20?'rejected':'needs_evidence',reason:'Reason '+i,at:'2026-12-12T12:00:00Z'}));
const list=()=>({id:'one',name:'Manufacturers',criteria,status:'complete',revision:1,results:[],receipts:[],incompleteChecks:checks,progress:{count:0,target:10,checked:45,operations:60,allowance:100}});
test('every counted check is listed, rejections apart from checks still waiting for evidence',async t=>{
 const w=new JSDOM('<main id="step-5"><section class="discovery-panel"><div id="company-search-context"></div></section></main>',{runScripts:'outside-only',url:'https://app.example/'}).window;
 t.after(()=>w.close());
 w.LeadIntelCompanyLists=M;w.AbortSignal=AbortSignal;w.MutationObserver=class{observe(){}};w.setTimeout=()=>1;w.clearTimeout=()=>{};
 w.LeadIntelServerBridge={session:{authenticated:true,user:{id:'user'}},workspace:{id:'workspace',role:'owner'}};
 w.fetch=async url=>{const params=new URL(url).searchParams,body=params.has('options')?{options}:params.get('id')?{list:list()}:{lists:[list()]};return {ok:true,json:async()=>body};};
 w.eval(fs.readFileSync(path.join(__dirname,'../company-lists-ui.js'),'utf8'));
 w.document.dispatchEvent(new w.Event('DOMContentLoaded'));await settle();
 w.document.querySelector('[data-cl="lists"]').click();await settle();
 w.document.querySelector('[data-cl="open"]').click();await settle();
 const panel=w.document.querySelector('[data-detail="incomplete"]');
 assert.match(panel.querySelector('summary').textContent,/\(45\)/);
 const names=[...panel.querySelectorAll('p a')].map(a=>a.textContent);
 assert.equal(names.length,45,'all 45 counted checks are listed');
 assert.ok(names.includes('Company 0'),'the oldest checks are reachable');
 const headings=[...panel.querySelectorAll('h5')].map(h=>h.textContent);
 assert.deepEqual(headings,['Rejected (20)','Needs more evidence (25)']);
 assert.match(panel.textContent,/Showing all 45/);
});
