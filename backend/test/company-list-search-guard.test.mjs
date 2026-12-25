import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {readCompanyList,runCompanyListJobs} from '../src/company-lists.js';
import {companyWords,listedNameCheck,recordMarketMap,retryCandidates} from '../src/company-market-map.js';
import {searchForm} from '../src/search-places.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// 24 Dec 2026, Denmark tests 7 and 8 on the same day: 28 new companies for $2.66, then 15 for $3.37. Of the causes that
// were ours, three are held here: a search that brings nothing new goes out again in the same words, sites refused as
// no company fill the next list, and portals among them hand on the companies they advertise.
const noop=async()=>{};
async function lists(t,services){
 const f=await buyerJobsFixture(t),base=profileServices();
 f.payload.main={...f.payload.main,...profileMain()};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 // Spain has no towns in the table of search-places.js, so a repeat there cannot go out for a town.
 Object.assign(f.env,{SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,registry:async({company})=>({status:'found',id:company,industry:{code:'280000'}}),...services(base)};
 const send=(params,body,waits=[])=>app.fetch(new Request(f.env.APP_ORIGIN+'/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil:p=>waits.push(p)});
 const list=async(name,market)=>{
  const {options}=await (await send({options:'1'})).json(),waits=[];
  const reply=await send({},{action:'start',name,count:10,minimumScore:80,target:{industries:['28']},profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:[market],contextFingerprint:options.contextFingerprint},waits);
  assert.ok(reply.ok,JSON.stringify(await reply.clone().json()));
  const {list:{id}}=await reply.json();await Promise.all(waits);
  let done;
  for(let i=0;i<35;i++){
   const jobs=[];
   await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>jobs.push(p)},{runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});
   await Promise.all(jobs);done=await readCompanyList(f.env,workspaceId,id);
   if(['complete','incomplete'].includes(done.status))break;
  }
  return {list:done,state:JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json)};
 };
 return {f,list};
}

// The fixture's companies are Swedish: they are kept for Sweden and refused for Spain, which has no towns in the table.
for(const [market,kept] of [['Sweden',2],['Spain',0]])test('each search of a list records the unseen sites and the companies it brought, and one that brought none is not sent again in any word order: '+market,async t=>{
 const log=[];let round=0;
 const {list}=await lists(t,base=>({
  generate:async p=>p.stage==='plan'?{queries:[[market+' machine builders',market+' plant contractors'],['contractors plant '+market,market+' bridge workshops']][round]}:base.generate(p),
  search:async q=>{log.push(q);return /machine/.test(q)?[1,2].map(i=>({url:`https://factory${i}.example/`})):/bridge/.test(q)?[{url:'https://factory3.example/'}]:[];}
 }));
 const first=await list('First',market),by=Object.fromEntries(first.list.searches.map(y=>[y.query,y]));
 assert.deepEqual(by[market+' machine builders'],{query:market+' machine builders',found:2,unseen:2,kept});
 assert.equal(by[market+' plant contractors'].unseen,0);
 assert.equal(first.list.searches.reduce((n,y)=>n+y.kept,0),first.list.results.length,'every company of a list that only searched is counted to its search');
 const dry=new Set(first.list.searches.filter(y=>!y.unseen).map(y=>searchForm(y.query)));
 assert.ok(dry.has(searchForm('contractors plant '+market)));
 log.length=0;round=1;
 const second=await list('Second',market);
 assert.ok(log.some(q=>/bridge/.test(q)),'a new search goes out: '+JSON.stringify(log));
 assert.deepEqual(log.filter(q=>dry.has(searchForm(q))),[],'an empty one does not');
 assert.ok(second.state.drySearches.length);
});

// Every new list runs with Scout, also where no ready phrase exists (Spain), and Scout does not open a site whose own
// address says directory; the page of members stands for the lists it does read.
test('a page left over from an earlier list is not read as a list of companies; one this list\'s own search found is',async t=>{
 const looked=[],portal='https://portal.example/',directory='https://members.example/';
 const {f,list}=await lists(t,base=>({
  generate:async p=>{
   if(p.stage==='plan')return {queries:['Spain machine builders']};
   const url=p.pages?.at(-1)?.url||'';
   if(/portal|members/.test(url))return {company:'',listed:[{company:/portal/.test(url)?'Paint Maker SA':'Factory Five SA'}]};
   return base.generate(p);
  },
  search:async q=>{looked.push(q);return /machine/.test(q)?[{url:directory}]:[];},
  read:async u=>/portal|members/.test(u)?{url:u,text:'Our members and advertisers this month are Paint Maker SA and Factory Five SA, with news from the trade.'}:base.read(u)
 }));
 await recordMarketMap(f.env,workspaceId,'earlier',{markets:['Spain'],profiles:[{id:'icp-core'}]},{seen:[portal],results:[],reviews:[]});
 const {state}=await list('List','Spain');
 assert.ok(state.seen.includes(portal)&&state.seen.includes(directory),'both were read');
 assert.ok(looked.some(q=>/Factory Five/.test(q)),'the page the search found hands its companies on: '+JSON.stringify(looked));
 assert.ok(!looked.some(q=>/Paint Maker/.test(q)),'the left over page does not');
});

for(const [trade,kept,good,bad] of [
 ['steel firms',['Søgaard Stål','JF Stål A/S','Give Stålmontage'],'rg-staalbyg.dk',['jobportal.dk','cvrleads.dk']],
 ['law firms',['Holm Advokater','Advokatfirmaet Lind','Bach Advokatfirma'],'advokatfirmaet-nord.dk',['jobportal.dk','cvrleads.dk']]
])test('a site refused as no company gets its second try when its address is worded like the companies kept: '+trade,async t=>{
 const {f}=await lists(t,()=>({})),criteria={markets:['Denmark'],profiles:[{id:'icp-core'}]};
 const refuse=(d,company='',check='company_or_website_missing')=>({url:`https://${d}/`,company,status:'needs_evidence',check,at:'2026-12-23T10:00:00Z'});
 await recordMarketMap(f.env,workspaceId,'a',criteria,{seen:[],results:[],reviews:[good,...bad].map(d=>refuse(d)).concat(refuse('named.dk','Named A/S'),refuse('unread.dk','','unreadable_page'))});
 assert.equal((await retryCandidates(f.env,workspaceId,criteria,{limit:50})).length,5,'before companies are kept every one has its try');
 await recordMarketMap(f.env,workspaceId,'b',criteria,{seen:[],reviews:[],results:kept.map((company,i)=>({domain:`kept${i}.dk`,company,score:84,checkedAt:'2026-12-23T12:00:00Z'}))});
 const next=(await retryCandidates(f.env,workspaceId,criteria,{limit:50,now:'2026-12-22T00:00:00.000Z'})).map(u=>new URL(u).hostname).sort();
 assert.deepEqual(next,['named.dk',good,'unread.dk'].sort());
});
test('a refused site without a company name has its try when a page that lists companies printed that name',async t=>{
 const {f}=await lists(t,()=>({})),criteria={markets:['Germany'],profiles:[{id:'icp-core'}]};
 const firms=['zueblin.de','max-boegl.de','koester-bau.de','porr-group.com'],others=['statista.com','leadiq.com','bauindustrie.de','bau.bi'];
 await recordMarketMap(f.env,workspaceId,'a',criteria,{seen:[],results:[],reviews:[...others,...firms].map(d=>({url:`https://${d}/`,company:'',status:'needs_evidence',check:'company_or_website_missing',at:'2026-12-23T10:00:00Z'}))});
 await recordMarketMap(f.env,workspaceId,'b',criteria,{seen:[],reviews:[],results:['Alpha Metallbau','Beta Metallbau','Gamma Metallbau'].map((company,i)=>({domain:`kept${i}.de`,company,score:84,checkedAt:'2026-12-23T12:00:00Z'}))});
 const now='2026-12-22T00:00:00.000Z',hosts=async options=>(await retryCandidates(f.env,workspaceId,criteria,{limit:50,now,...options})).map(u=>new URL(u).hostname).sort();
 assert.deepEqual(await hosts(),[],'without the printed names none is worth it');
 assert.deepEqual(await hosts({listedNames:['zueblin','maxboegl','koester','porrdeutschland','bau']}),[...firms].sort());
});
test('an address is made of a printed name only from its start, whatever country or filler either side carries',()=>{
 const is=listedNameCheck(['bauer','norrbygsweden','abc','lawfirmholt'],'sweden');
 for(const site of ['bauer-netz.de','norrbyg.se','www.norrbyg-group.com','lawfirmholt.co.uk','lawfirm-holt.com'])assert.ok(is(site),site);
 for(const site of ['bauernhof.de','netz-bauer.de','abc.se','group.com','sweden.se','holt.com'])assert.ok(!is(site),site);
});
test('the words come from three or more kept names, never the country or a filler',()=>{
 assert.deepEqual(companyWords(['Bravida Danmark','NCC Danmark','MT Danmark','A Group','B Group','C Group','Holm Smedie','Lind Smedie'],'denmark'),[]);
});
