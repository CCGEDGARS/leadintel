const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const M=require('../company-lists.js');

// Audit 13 Dec 2026: a name typed for an unsaved company list was erased when the table was sorted
// (every repaint replaced the panel, including the open name form).
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const settle=async()=>{for(let i=0;i<10;i++)await tick();};
const options=M.options({targetMarkets:['Denmark'],answers:{ideal_customer:'Manufacturers'},market:{icps:[{id:'core',type:'core',active:true}],signals:[]}});
const criteria=M.configuration({profileIds:['core'],signalMode:'off',count:10,markets:['Denmark']},options);
const results=['Beta','Alpha','Gamma'].map((company,i)=>({company,domain:company.toLowerCase()+'.dk',website:'https://'+company.toLowerCase()+'.dk/',score:80+i,fitScore:80+i,signalBonus:0,matches:[{name:'Core',kind:'profile',strength:80+i,score:80+i,url:'https://source.example/'}],checkedAt:'2026-12-12T12:00:00Z'}));
const list=()=>({id:'one',name:'My company list',criteria,status:'complete',revision:1,saved:false,results,receipts:[],incompleteChecks:[],progress:{count:3,target:10,checked:3,operations:5,allowance:100}});
test('a typed list name survives sorting the table',async t=>{
 const w=new JSDOM('<main id="step-5"><section class="discovery-panel"><div id="company-search-context"></div></section></main>',{runScripts:'outside-only',url:'https://app.example/'}).window;
 t.after(()=>w.close());
 w.LeadIntelCompanyLists=M;w.AbortSignal=AbortSignal;w.MutationObserver=class{observe(){}};w.setTimeout=()=>1;w.clearTimeout=()=>{};
 w.LeadIntelServerBridge={session:{authenticated:true,user:{id:'user'}},workspace:{id:'workspace',role:'owner'}};
 w.fetch=async url=>{const params=new URL(url).searchParams,body=params.has('options')?{options}:params.get('id')?{list:list()}:{lists:[list()]};return {ok:true,json:async()=>body};};
 w.eval(fs.readFileSync(path.join(__dirname,'../company-lists-ui.js'),'utf8'));
 w.document.dispatchEvent(new w.Event('DOMContentLoaded'));await settle();
 w.document.querySelector('[data-cl="lists"]').click();await settle();
 w.document.querySelector('[data-cl="open"]').click();await settle();
 w.document.querySelector('#company-list-content [data-cl="save"]').click();await settle();
 const input=()=>w.document.querySelector('#cl-save-name input[name="listName"]');
 assert.ok(input(),'Save asks for a name first');
 input().value='Danish fabricators';
 const sortButton=w.document.querySelector('#company-list-content [data-cl="sort"]');
 assert.ok(sortButton,'the table can be sorted');
 sortButton.click();await settle();
 assert.ok(input(),'the name form stays open after sorting');
 assert.equal(input().value,'Danish fabricators');
});
