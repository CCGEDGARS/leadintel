import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs,readCompanyList} from '../src/company-lists.js';
import {discoverRegisterCompanies} from '../src/company-registry.js';
import app from '../src/app.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';

// Register-first discovery (owner cost decision, 4 Dec 2026; built 5 Dec 2026):
// a Danish list asks the CVR register for active companies before paid web
// searching. The gateway is unreachable from the development environment, so
// the parser is contract-tolerant and anything unexpected degrades to
// 'unavailable' — never to wrong data — and the run proceeds as before.

test('the gateway parser accepts known shape variants, rejects everything else, and never invents data',async()=>{
 const call=(status,body)=>discoverRegisterCompanies({market:'Denmark',text:'stål produktion'},{fetch:async()=>new Response(typeof body==='string'?body:JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}})});
 const found=await call(200,{antalResultater:132,enhedsliste:[{virksomhedsnavn:'MT Stålindustri A/S',cvrnummer:'12345678',hjemmeside:'mt-staal.dk'},{navn:'Skanda A/S',cvrNummer:'87654321'},{virksomhedsnavn:'MT Stålindustri A/S',cvrnummer:'12345678'},{virksomhedsnavn:'No CVR here'},{virksomhedsnavn:'Bad CVR',cvrnummer:'12'}]});
 assert.equal(found.status,'found');
 assert.equal(found.total,132,'the register\u2019s own total is the approximate picture of the niche (owner idea, 3 Dec 2026)');
 assert.deepEqual(found.rows,[{name:'MT Stålindustri A/S',cvr:'12345678',website:'https://mt-staal.dk/'},{name:'Skanda A/S',cvr:'87654321'}],'variant keys accepted, duplicates and invalid rows dropped, bare domains normalised');
 assert.equal((await call(200,{hits:[{name:'Hit Shape ApS',cvr:'11223344'}]})).rows[0].name,'Hit Shape ApS','the hits shape is accepted too');
 for(const [status,body] of [[200,{unexpected:'shape'}],[200,'not json at all'],[500,{enhedsliste:[]}],[403,{}]])assert.equal((await call(status,body)).status,'unavailable',JSON.stringify(body));
 assert.equal((await call(200,{enhedsliste:[]})).status,'zero_results');
 assert.equal((await discoverRegisterCompanies({market:'Sweden',text:'stål'},{fetch:async()=>assert.fail('never called')})).status,'unsupported');
});

test('the register search uses the contract the public search page uses, and counts only active firms',async()=>{
 // Shape captured from datacvr.virk.dk's own search call on 22 Dec 2026 (names here are made up).
 const answer={enheder:[
  {cvr:'38808109',senesteNavn:'Eksempel Entreprenør ApS',status:'NORMAL',enhedstype:'virksomhed',hovedbranche:'439900 Andre specialiserede byggeaktiviteter'},
  {cvr:'31380944',senesteNavn:'Prøve Entreprenør',status:'AKTIV',enhedstype:'virksomhed'},
  {cvr:'11112222',senesteNavn:'Lukket Entreprenør ApS',status:'OPHØRT',enhedstype:'virksomhed'},
  {cvr:'33334444',senesteNavn:'Produktionsenhed',status:'NORMAL',enhedstype:'produktionsenhed'}],
  virksomhedTotal:1858,pEnhedTotal:5270,personTotal:5,total:10293};
 const sent=[];
 const fetch=async(url,init={})=>{sent.push({url:String(url),init});return new Response(JSON.stringify(answer),{status:200,headers:{'Content-Type':'application/json'}});};
 const found=await discoverRegisterCompanies({market:'Denmark',text:'entreprenør',size:10},{fetch});
 assert.equal(sent.length,1);
 assert.equal(sent[0].url,'https://datacvr.virk.dk/gateway/soeg/fritekst');
 assert.equal(sent[0].init.method,'POST');
 const command=JSON.parse(sent[0].init.body).fritekstCommand;
 assert.equal(command.soegOrd,'entreprenør');
 assert.equal(command.enhedstype,'virksomhed');
 assert.deepEqual(command.virksomhedsstatus,['aktiv','normal'],'active sole traders and active companies, as the page filters them');
 assert.equal(found.status,'found');
 assert.equal(found.total,1858,'the company total, not the all-units total');
 assert.deepEqual(found.rows,[{name:'Eksempel Entreprenør ApS',cvr:'38808109'},{name:'Prøve Entreprenør',cvr:'31380944'}],'closed firms and production units are left out');
});

test('a refused register search is retried once with the session cookie the register hands out',async()=>{
 const calls=[];
 const fetch=async(url,init={})=>{
  calls.push({url:String(url),cookie:init.headers?.Cookie||''});
  if(String(url)==='https://datacvr.virk.dk/')return new Response('<html></html>',{status:200,headers:{'Set-Cookie':'S9SESSIONID=abc123; Path=/; HttpOnly'}});
  return init.headers?.Cookie==='S9SESSIONID=abc123'
   ?new Response(JSON.stringify({enheder:[{cvr:'12345678',senesteNavn:'Cookie ApS',status:'NORMAL',enhedstype:'virksomhed'}],virksomhedTotal:1}),{status:200,headers:{'Content-Type':'application/json'}})
   :new Response('{}',{status:403,headers:{'Content-Type':'application/json'}});
 };
 const found=await discoverRegisterCompanies({market:'Denmark',text:'stål'},{fetch});
 assert.deepEqual(calls.map(call=>[call.url,call.cookie]),[['https://datacvr.virk.dk/gateway/soeg/fritekst',''],['https://datacvr.virk.dk/',''],['https://datacvr.virk.dk/gateway/soeg/fritekst','S9SESSIONID=abc123']]);
 assert.equal(found.status,'found');
 assert.equal(found.rows[0].name,'Cookie ApS');
});

async function setup(t,services){
 const f=await buyerJobsFixture(t);f.payload.main={...f.payload.main,...profileMain()};f.version=1;
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:f.version++,payload:f.payload});
 f.env.COMPANY_LIST_TEST_SERVICES=services;
 return f;
}
async function request(f,body,params={},waits=[]){return app.fetch(new Request('https://app.fixture.test/api/company-lists?'+new URLSearchParams({workspace_id:workspaceId,...params}),{method:body?'POST':'GET',headers:{Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),f.env,{waitUntil:p=>waits.push(p)});}
const stateOf=(f,id)=>JSON.parse(f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(id).state_json);

test('a Danish list asks the register once after the first plan; rows join the pipeline, unavailability changes nothing',async t=>{
 const calls=[];
 const services=profileServices({count:2});
 services.registerDiscovery=async input=>{calls.push(input);return {status:'found',registry:'DK-CVR',total:132,rows:[{name:'MT Stålindustri A/S',cvr:'12345678',website:'https://mt-staal.example/'},{name:'Limfjordens Smede ApS',cvr:'22334455'}]};};
 const f=await setup(t,services);
 const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint;
 const waits=[],r=await request(f,{action:'start',name:'DK list',count:2,budget:100,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Denmark'],contextFingerprint:fingerprint},{},waits);
 assert.equal(r.status,200,await r.clone().text());
 const {list}=await r.json();await Promise.all(waits);
 const state=stateOf(f,list.id);
 assert.equal(calls.length,1,'the register is asked exactly once');
 assert.equal(calls[0].market,'Denmark');assert.ok(calls[0].text,'the plan’s first query seeds the register search');
 assert.ok(state.seen.includes('https://mt-staal.example/'),'a register row with a website joins the pipeline');
 assert.ok(state.queries.includes('"Limfjordens Smede ApS" official website'),'a register row without a website becomes an exact-name query');
 const receipt=state.receipts.find(r=>r.operation==='register_discovery');
 assert.equal(receipt.status,'complete');assert.equal(receipt.results,2);assert.match(receipt.target,/DK-CVR company search/);
 assert.match(receipt.target,/~132 active companies in the register/,'the receipt carries the niche picture');
 assert.deepEqual({registry:state.registerEstimate.registry,total:state.registerEstimate.total},{registry:'DK-CVR',total:132},'the estimate is saved for the list header');
});

test('an unavailable register degrades silently: the run proceeds on the plain plan with an honest receipt',async t=>{
 const services=profileServices({count:1});
 services.registerDiscovery=async()=>({status:'unavailable',registry:'DK-CVR'});
 const f=await setup(t,services);
 const fingerprint=(await (await request(f,null,{options:'1'})).json()).options.contextFingerprint;
 const waits=[],r=await request(f,{action:'start',name:'DK list 2',count:1,budget:100,profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Denmark'],contextFingerprint:fingerprint},{},waits);
 assert.equal(r.status,200,await r.clone().text());
 const {list}=await r.json();await Promise.all(waits);
 const state=stateOf(f,list.id);
 const receipt=state.receipts.find(r=>r.operation==='register_discovery');
 assert.equal(receipt.status,'unavailable');assert.equal(receipt.results,0);
 assert.ok(state.queries.length,'the planned queries still run');
 assert.ok(!['failed'].includes(state.phase),'no failure from register unavailability');
});

test('a register that refuses says how, so the market report names the refusal instead of guessing',async()=>{
 const html=async()=>new Response('<html>blocked</html>',{status:200,headers:{'Content-Type':'text/html; charset=utf-8'}});
 const refused=async()=>new Response('',{status:503});
 const down=async()=>{throw new TypeError('fetch failed');};
 assert.equal((await discoverRegisterCompanies({market:'Denmark',text:'entreprenør'},{fetch:html})).reason,'not JSON (text/html)');
 assert.equal((await discoverRegisterCompanies({market:'Denmark',text:'entreprenør'},{fetch:refused})).reason,'HTTP 503');
 assert.equal((await discoverRegisterCompanies({market:'Denmark',text:'entreprenør'},{fetch:down})).reason,'connection failed');
});
