import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {readCompanyList,runCompanyListJobs} from '../src/company-lists.js';
import {profileMain} from './company-list-profile-fixture.mjs';

const equipment='produsent produksjonsutstyr spesialmaskiner referanser Norge';
const food='næringsmiddelprodusent matproduksjon fabrikk produksjonslinjer Norge';
const pages={
 'builder.example':['Fixture Maskin','Fixture Maskin builds custom production machinery in Skien, Norway.','Skien',equipment],
 'food.example':['Fixture Mat','Fixture Mat produces and packs soup at its own factory in Moss, Norway.','Moss',food],
 'cold.example':['Fixture Cold','Fixture Cold operates its own frozen warehouse in Aalborg, Denmark.','Aalborg','dansk fryselager kølehus egne faciliteter frostlager operatør Danmark'],
 'conveyor.example':['Fixture Conveyor','Fixture Conveyor manufactures custom hygienic conveyor systems in Vejle, Denmark.','Vejle','danske producenter specialbyggede transportører transportanlæg fødevareindustrien egen produktion Danmark'],
 'fish.example':['Fixture Fish','Fixture Fish fillets and packs fish at its onshore plant in Moss, Norway.','Moss','norsk fiskeforedling fabrikk filetering pakking landanlegg Norge'],
 'water.example':['Fixture Water','Fixture Water fabricates freshwater filtration skids in Skien, Norway.','Skien','norske produsenter vannbehandlingsutstyr filtreringsanlegg egen produksjon industri Norge'],
 'retailer.example':['Fixture Butikk','Fixture Butikk only resells imported machines.','Oslo','excluded']
};
for(const [kind,description,host,market='Norway'] of [
 ['machine','Norske maskinbyggere som bygger spesialmaskiner for fabrikker','builder.example'],
 ['plant','Norske matprodusenter som bruker pakkemaskiner fra maskinbyggere','food.example'],
 ['cold-store buyer','Danish industrial cold-store operators with own facilities that may use refrigeration upgrades','cold.example','Denmark'],
 ['food-conveyor maker','Danish companies manufacturing custom conveyor modules or complete conveyor systems for food factories','conveyor.example','Denmark'],
 ['fish processor','Norwegian fish processors operating an onshore filleting or packaging site','fish.example'],
 ['water-equipment maker','Norwegian producers of industrial freshwater-treatment equipment or filtration skids','water.example']
]){
 const expected=pages[host][3];
 test(market+' '+kind+' brief runs through the signed-in Companies scheduler',async t=>{
  const f=await buyerJobsFixture(t);
  const setup=profileMain(),offers=market==='Norway'?'Industriell automasjon og styringssystemer':'Production equipment';
  setup.targetMarkets=[market];
  setup.answers={...setup.answers,priority_offers:offers,ideal_customer:description};
  setup.profile={companyName:'Fictional Seller',priorityOffers:offers,idealCustomer:description,decisionMakers:'Head of Procurement',targetMarkets:[market]};
  setup.market.icps=[{id:'icp-core',type:'core',name:'Core',description,active:true}];setup.market.signals=[];
  f.payload.main=setup;
  await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
  Object.assign(f.env,{SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId,COMPANY_LIST_LANES:kind==='machine'?1:8});
  const queries=[];
  f.env.COMPANY_LIST_TEST_SERVICES={
   registerDiscovery:async()=>({status:'unavailable'}),
   registry:async()=>({status:'unavailable'}),
   search:async q=>{queries.push(q);assert.equal(q,expected);return [{url:'https://retailer.example/'},{url:'https://'+host+'/'}];},
   read:async url=>({url,markdown:pages[new URL(url).hostname][1].repeat(2)}),
   generate:async p=>{
    if(p.stage==='plan')return {queries:[]};
    if(p.stage==='review')return {decision:'pass',identityConfirmed:true,marketConfirmed:true,commercialFitConfirmed:true,exclusionsChecked:true,supportedProfileIds:['icp-core'],supportedSignalIds:[],reason:'First-party activity and location fit the selected brief.',gaps:[]};
    const source=p.pages.at(-1),[company,quote,label,role]=pages[new URL(source.url).hostname];
    if(role!==expected)return {excluded:true,gaps:['Equipment retailer is excluded.']};
    const proof={url:source.url,quote};
    return {company,website:source.url,identity:proof,location:{market,label,...proof},commercialFit:{status:'supported',...proof,reason:'Own local operating activity matches the profile.'},
     profileMatches:[{profileId:'icp-core',strength:90,...proof,reason:'Direct first-party activity.'}],signalMatches:[]};
   }
  };
  const send=(params={},body,waits=[])=>app.fetch(new Request(f.env.APP_ORIGIN+'/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),f.env,{waitUntil:p=>waits.push(p)});
  const {options}=await (await send({options:'1'})).json(),waits=[];
  const res=await send({},{action:'start',count:1,budget:20,minimumScore:80,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:[market],contextFingerprint:options.contextFingerprint},waits);
  assert.ok(res.ok,JSON.stringify(await res.clone().json()));
  const {list:{id}}=await res.json();
  await Promise.all(waits);
  let list;
  for(let i=0;i<20;i++){
   const pending=[],noop=async()=>{};
   await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>pending.push(p)},
    {runCompanyListJobs,runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});
   await Promise.all(pending);list=await readCompanyList(f.env,workspaceId,id);
   if(['complete','incomplete'].includes(list.status))break;
  }
  assert.equal(list.status,'complete',JSON.stringify(list.progress));
  assert.deepEqual(queries,[expected]);
  assert.deepEqual(list.results.map(r=>r.domain),[host]);
  assert.equal(list.results[0].commercialFit.url,'https://'+host+'/');
  assert.equal(list.progress.pending,0);
  assert.ok(list.progress.operations<=20);
  assert.ok(list.receipts.some(r=>r.scout?.stage==='primary_search'&&r.scout.market===market));
  assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM buyer_research_jobs').get().n,0);
  assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM audit_events WHERE event_type='service.firecrawl_request'").get().n,0);
 });
}
