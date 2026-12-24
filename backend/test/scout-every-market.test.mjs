import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {readCompanyList,runCompanyListJobs} from '../src/company-lists.js';
import {scoutPrimaryPlan} from '../src/scout-primary.js';
import {listSearchCountry} from '../src/brave-request.js';
import {createBuyerSourceSearch} from '../src/buyer-source-search.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// 24 Dec 2026: Scout had no ready phrase for a steel supplier's German list, so the whole list ran without Scout.
const steel='Main contractors, steel fabricators with a workshop and industrial installation contractors';
const steelOffer='Workforce rental and steel fabrication';
const sellers={
 steel:{offer:steelOffer,customer:steel,queries:['Generalunternehmer Industriebau Stahlhallen Referenzen Deutschland','Stahlbau eigene Werkstatt Montage EN 1090 Deutschland','Industriemontage Rohrleitungsbau Instandhaltung Deutschland','Stahlhallen Hersteller Hallenbau Deutschland','Metallbau Schlosserei Betrieb Deutschland']},
 legal:{offer:'Commercial court representation',customer:'Mid-sized companies in contract disputes',queries:['Handelsunternehmen Mittelstand Deutschland','Bauträger Unternehmen Deutschland','Softwarehaus Mittelstand Deutschland','Maschinenbau Unternehmen Deutschland']}
};
const local=text=>text.replaceAll('Stockholm, Sweden','Hamburg, Germany');

test('the ready phrases of the Nordic markets stay first; no ready phrase no longer means no Scout',()=>{
 const brief=market=>({profiles:[{description:steel}],profile:{offers:steelOffer},markets:[market],count:30});
 assert.deepEqual(scoutPrimaryPlan(brief('Denmark')).map(p=>p.topic),['build','workshop']);
 assert.deepEqual(scoutPrimaryPlan(brief('Germany')),[]);
});

for(const [name,seller] of Object.entries(sellers))for(const budget of [120,40])test(`German list of a ${name} seller runs with Scout over several slices (allowance ${budget})`,async t=>{
 const f=await buyerJobsFixture(t),base=profileServices(),searched=[],plans=[];
 const main=profileMain();main.targetMarkets=['Germany'];main.answers={...main.answers,priority_offers:seller.offer,ideal_customer:seller.customer};
 main.market.icps[0].description=seller.customer;
 f.payload.main={...f.payload.main,...main};
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 Object.assign(f.env,{COMPANY_LIST_LANES:1,SCOUT_DISCOVERY_MODE:'scout_first',SCOUT_DISCOVERY_WORKSPACE:workspaceId});
 f.env.COMPANY_LIST_TEST_SERVICES={...base,registry:async({company})=>({status:'found',id:company}),
  generate:async p=>{
   if(p.stage==='plan'){plans.push(p.round);return {queries:p.round||p.previousQueries.length?[]:seller.queries};}
   const answer=await base.generate(p);
   if(answer.location)Object.assign(answer.location,{market:'Germany',label:'Hamburg',quote:local(answer.location.quote)});
   return answer;
  },
  search:async (q,options)=>{const i=searched.length;searched.push({q,scoutFirst:options.scoutFirst===true});return [{url:`https://factory${i}.example/`}];},
  read:async u=>{const page=await base.read(u);return {...page,markdown:local(page.markdown)};}
 };
 const waits=[],send=(params={},body)=>app.fetch(new Request(f.env.APP_ORIGIN+'/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined}),f.env,{waitUntil:p=>waits.push(p)});
 const {options}=await (await send({options:'1'})).json();
 const reply=await send({},{action:'start',name:'Germany',count:5,budget,minimumScore:80,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Germany'],contextFingerprint:options.contextFingerprint});
 assert.ok(reply.ok,JSON.stringify(await reply.clone().json()));
 const {list:{id}}=await reply.json();await Promise.all(waits);
 let slices=0,list,state;
 for(;slices<60;slices++){
  // Every reading of the clock takes six seconds, so one slice holds only a few steps.
  let now=0;await runCompanyListJobs(f.env,{jobId:id,now:Date.now()+slices*200000,clock:()=>now+=6000});
  list=await readCompanyList(f.env,workspaceId,id);
  state=JSON.parse((await f.env.DB.prepare('SELECT state_json FROM company_lists WHERE id=?').bind(id).first()).state_json);
  if(['complete','incomplete'].includes(list.status))break;
 }
 const first=Math.min(2,seller.queries.length);
 assert.ok(slices>=1,'the list must span slices');
 assert.deepEqual(state.scoutFirstQueries,seller.queries.slice(0,first).map(query=>({market:'Germany',topic:'profile',query})),'Scout stays on in later slices');
 assert.deepEqual(searched.slice(0,seller.queries.length).map(s=>s.q),seller.queries,'every planned kind of company is searched');
 assert.deepEqual(searched.map(s=>s.scoutFirst),searched.map((_,i)=>i<first),'only the first searches use the Scout index');
 assert.equal(plans[0],0);assert.equal(plans.filter(round=>round===0).length,1,'one planner call writes the first round');
});

test('a company search names the country it is about, and only when that is clear',async()=>{
 assert.deepEqual(listSearchCountry(['Germany'],'Stahlbau'),{code:'DE',name:'Germany'});
 assert.deepEqual(listSearchCountry(['Denmark','Norway'],'largest companies in Norway'),{code:'NO',name:'Norway'});
 assert.deepEqual(listSearchCountry(['Denmark','Germany'],'Stahlbau Deutschland'),{code:'DE',name:'Germany'});
 assert.deepEqual(listSearchCountry(['Denmark','Germany'],'Stahlbau München'),{code:'DE',name:'Germany'});
 assert.equal(listSearchCountry(['Denmark','Germany'],'Stahlbau København München'),undefined);
 assert.equal(listSearchCountry(['Denmark','Norway'],'stål'),undefined);
 assert.equal(listSearchCountry(['Nordics'],'stål'),undefined);
 assert.equal(listSearchCountry(),undefined);
 const sent=[];
 const ask=async options=>{
  const search=createBuyerSourceSearch({},'w1',{credential:async()=>({apiKey:'fc'}),perplexityCredential:async()=>({apiKey:'pplx'}),scrapeResults:false,grounded:async()=>{throw Error('off');},
   fetchImpl:async(url,init)=>{const body=JSON.parse(init.body);sent.push(body);return Response.json(/perplexity/.test(String(url))?{results:[]}:{success:true,data:{web:[{url:'https://firma.example/',title:'Firma'}]}});},...options});
  await search('Stahlbau Montage');
 };
 await ask({countryOf:query=>listSearchCountry(['Germany'],query)});
 assert.equal(sent[0].country,'DE');
 assert.equal(sent[1].country,'DE');assert.equal(sent[1].location,'Germany');
 sent.length=0;await ask({});
 assert.ok(sent.length===2&&sent.every(body=>!('country' in body)&&!('location' in body)),'other searches send what they sent before');
});
