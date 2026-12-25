const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const M=require('../company-lists.js');

// Audit 13 Dec 2026 (finding 05): with the Buyers module unavailable, Find buyers on a list company sent the
// request (which saves the company to CRM), stayed on the list and showed nothing. Same class as the
// 10 Dec "Find buyers did nothing" lesson: a click that cannot proceed must say why, next to the action.
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const settle=async()=>{for(let i=0;i<10;i++)await tick();};
const options=M.options({targetMarkets:['Denmark'],answers:{ideal_customer:'Manufacturers'},market:{icps:[{id:'core',type:'core',active:true}],signals:[]}});
const criteria=M.configuration({profileIds:['core'],signalMode:'off',count:10,markets:['Denmark']},options);
const team='https://zinc.example/team',managers={readAt:'2026-12-25T15:00:00Z',people:[{name:'Mette <b>Hallager',title:'Purchasing Manager',url:team},{name:'Jens Hallager',title:'CEO',url:team}],more:1};
const list=()=>({id:'one',name:'Manufacturers',criteria,status:'complete',revision:1,results:[{company:'Zinc',domain:'zinc.example',website:'https://zinc.example/',score:84,fitScore:84,signalBonus:0,managers,matches:[{name:'Core',kind:'profile',strength:84,score:84,url:'https://source.example/'}],checkedAt:'2026-12-12T12:00:00Z'}],receipts:[],progress:{count:1,target:10,checked:1,operations:8,allowance:100}});
async function open(t,discoveryUI){
 const w=new JSDOM('<main id="step-5"><section class="discovery-panel"><div id="company-search-context"></div></section></main>',{runScripts:'outside-only',url:'https://app.example/'}).window;
 t.after(()=>w.close());
 const posts=[];
 w.LeadIntelCompanyLists=M;w.AbortSignal=AbortSignal;w.MutationObserver=class{observe(){}};w.setTimeout=()=>1;w.clearTimeout=()=>{};
 w.LeadIntelServerBridge={session:{authenticated:true,user:{id:'user'}},workspace:{id:'workspace',role:'owner'}};
 if(discoveryUI)w.LeadIntelDiscoveryUI=discoveryUI;
 w.fetch=async(url,init={})=>{
  if(init.method==='POST'){const body=JSON.parse(init.body);posts.push(body);return {ok:true,json:async()=>({candidate:{company:'Zinc',domain:'zinc.example',website:'https://zinc.example/',crmId:'crm-zinc',matches:[]}})};}
  const params=new URL(url).searchParams,body=params.has('options')?{options}:params.get('id')?{list:list()}:{lists:[list()]};return {ok:true,json:async()=>body};
 };
 w.eval(fs.readFileSync(path.join(__dirname,'../company-lists-ui.js'),'utf8'));
 w.document.dispatchEvent(new w.Event('DOMContentLoaded'));await settle();
 w.document.querySelector('[data-cl="lists"]').click();await settle();
 w.document.querySelector('[data-cl="open"]').click();await settle();
 return {document:w.document,posts};
}
const notice=document=>document.getElementById('company-list-notice').textContent;

test('Find buyers checks that Buyers is ready before saving anything, and says so',async t=>{
 const {document,posts}=await open(t,null);
 document.querySelector('[data-cl="buyer"]').click();await settle();
 assert.equal(posts.filter(p=>p.action==='buyer').length,0,'no CRM save is sent when Buyers cannot open');
 assert.match(notice(document),/Buyers has not loaded, so nothing was started or saved\. Reload the page/);
});
test('a Buyers handoff that cannot open the company names it and says it is already saved',async t=>{
 const {document,posts}=await open(t,{openListCompany:async()=>false});
 document.querySelector('[data-cl="buyer"]').click();await settle();
 assert.equal(posts.filter(p=>p.action==='buyer').length,1);
 assert.match(notice(document),/^Zinc was saved to CRM, but Buyers could not open it\..*will not be saved twice/);
});
test('a handoff that throws shows its reason beside the list',async t=>{
 const {document}=await open(t,{openListCompany:async()=>{throw Error('Buyers is still researching Zinc under an older CRM record.');}});
 document.querySelector('[data-cl="buyer"]').click();await settle();
 assert.match(notice(document),/older CRM record/);
});
test('the normal handoff opens Buyers with the saved CRM identity and leaves no error',async t=>{
 const opened=[];const {document}=await open(t,{openListCompany:async(row,opts)=>{opened.push([row.crmId,opts.fullResearch]);return true;}});
 document.querySelector('[data-cl="buyer"]').click();await settle();
 assert.deepEqual(opened,[['crm-zinc',true]]);
 assert.equal(notice(document),'');
});
test('in the row with Find buyers stands who the company already names on its own site, with the page',async t=>{
 const {document}=await open(t,null),line=document.querySelector('.cl-ranked-name .cl-own-managers');
 assert.match(line.textContent,/^Named on its own site: Mette <b>Hallager, Purchasing Manager · Jens Hallager, CEO · and 1 more person \(read .*2026\)$/);
 assert.deepEqual([...line.querySelectorAll('a')].map(a=>a.href),[team,team]);
});
