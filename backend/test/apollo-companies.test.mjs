import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import {importAesKey,encryptSecret} from '../src/oauth.js';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {apolloCompanySites,nextPages,APOLLO_LOOKUP_URL} from '../src/apollo-companies.js';

// Companies are invented. The seller's customers are carriers (NACE 50): nothing here knows steel or building.
const FREE='Find organization candidates.\n\nCREDIT COST: Free. This endpoint does not consume credits.';
const criteria={markets:['Denmark'],target:{industries:['50','69']}};
const connect=async(f,settings={})=>{f.env.OAUTH_TOKEN_ENCRYPTION_KEY=Buffer.alloc(32,7).toString('base64');f.DB.raw.prepare("INSERT OR REPLACE INTO workspace_service_integrations(workspace_id,provider,encrypted_api_key,key_hint,metadata_json) VALUES(?,'apollo',?,'test',?)").run(workspaceId,await encryptSecret('test-key',await importAesKey(f.env.OAUTH_TOKEN_ENCRYPTION_KEY)),JSON.stringify(settings));};
function apollo({tools=[{name:'apollo_mixed_companies_search',description:'CREDIT COST: 1 credit'},{name:'apollo_organizations_lookup',description:FREE}],page=()=>({organizations:[]}),stream=false,status=200}={}){
 const sent=[],lookups=[];
 const fetch=async(url,init)=>{
  const body=JSON.parse(init.body);sent.push({url:String(url),method:body.method,headers:init.headers,name:body.params?.name});
  if(status!==200)return new Response('{}',{status});
  if(!body.id)return new Response(null,{status:202});
  let result={};if(body.method==='tools/list')result={tools};
  if(body.method==='tools/call'){lookups.push(body.params.arguments);const given=page(body.params.arguments,lookups.length);result=given.isError?given:{content:[{type:'text',text:JSON.stringify(given)}]};}
  const text=JSON.stringify({jsonrpc:'2.0',id:body.id,result});
  return stream?new Response('event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\nevent: message\ndata: '+text+'\n\n',{headers:{'content-type':'text/event-stream','mcp-session-id':'s1'}}):new Response(text,{headers:{'content-type':'application/json'}});
 };
 return {fetch,sent,lookups};
}

test('the next pages take every industry in turn, go on where the last run stopped, and skip what has no more',()=>{
 assert.deepEqual(nextPages(['50','69'],{},3),[{code:'50',page:1},{code:'69',page:1},{code:'50',page:2}]);
 assert.deepEqual(nextPages(['50','69','84'],{50:4,69:0},2),[{code:'50',page:4},{code:'50',page:5}]);
 assert.deepEqual(nextPages(['50'],{50:3},4,['Rederi','befragtning','rederi']),[{word:'rederi',page:1},{word:'befragtning',page:1},{word:'rederi',page:2},{word:'befragtning',page:2}],'a trade word goes before an industry and is asked once');
 assert.deepEqual(nextPages(['50'],{'w:rederi':0,50:2},2,['rederi']),[{code:'50',page:2},{code:'50',page:3}]);
 assert.deepEqual(nextPages(['84'],{},2),[],'public administration has no code');assert.deepEqual(nextPages(['50'],{50:0},2),[]);
});
for(const stream of [false,true])test('the free lookup gives sites of the country and industries'+(stream?', also as an event stream':''),async t=>{
 const f=await buyerJobsFixture(t);await connect(f);
 const a=apollo({stream,page:args=>args.organization_naics_codes[0]==='483'&&args.page===1?{organizations:[{name:'Tanker',domain:'www.tanker.example'},{name:'Rederi',website_url:'http://www.rederi.example/om'},{name:'No site'}]}:{organizations:[]}});
 const found=await apolloCompanySites(f.env,workspaceId,criteria,{fetch:a.fetch});
 assert.deepEqual(found,{status:'checked',sites:['tanker.example','rederi.example'],next:{50:0,69:0}});
 assert.deepEqual(a.lookups[0].organization_locations,['Denmark']);assert.ok(a.sent.every(s=>s.url===APOLLO_LOOKUP_URL&&s.headers['x-api-key']==='test-key'));
 assert.deepEqual([...new Set(a.sent.map(s=>s.name).filter(Boolean))],['apollo_organizations_lookup'],'nothing that costs credits is called');
 if(stream)assert.equal(a.sent.at(-1).headers['mcp-session-id'],'s1');
});
test('the trade words of the kept companies are asked for first, each by its own pages, then the industries',async t=>{
 const f=await buyerJobsFixture(t);await connect(f);
 const a=apollo({page:args=>args.q_organization_keyword_tags?.[0]==='rederi'&&args.page===1?{organizations:[{domain:'rederi-nord.example'}]}:{organizations:[]}});
 const found=await apolloCompanySites(f.env,workspaceId,{markets:['Denmark'],target:{industries:['50']}},{fetch:a.fetch,words:['rederi'],count:3});
 assert.deepEqual(found,{status:'checked',sites:['rederi-nord.example'],next:{'w:rederi':0,50:0}});
 assert.deepEqual(a.lookups.map(l=>[l.q_organization_keyword_tags,l.organization_naics_codes,l.page]),[[['rederi'],undefined,1],[undefined,['483'],1],[['rederi'],undefined,2]]);
 assert.ok(a.lookups.every(l=>l.organization_locations[0]==='Denmark'));
});
test('nothing is looked up once Apollo no longer names the lookup free or no longer has it',async t=>{
 const f=await buyerJobsFixture(t);await connect(f);
 for(const tools of [[],[{name:'apollo_organizations_lookup',description:'CREDIT COST: 1 credit per page. Free trial available.'}]]){
  const a=apollo({tools}),found=await apolloCompanySites(f.env,workspaceId,criteria,{fetch:a.fetch});
  assert.deepEqual([found.status,found.sites,a.lookups.length],['not_free',[],0]);assert.ok(found.problem);
 }
});
test('a key without the right, a silent Apollo and a missing or switched-off connection each say so',async t=>{
 const f=await buyerJobsFixture(t),none=apollo();
 assert.equal((await apolloCompanySites(f.env,workspaceId,criteria,{fetch:none.fetch})).status,'not_connected');
 await connect(f,{discovery_enabled:false});assert.equal((await apolloCompanySites(f.env,workspaceId,criteria,{fetch:none.fetch})).status,'off');
 assert.equal(none.sent.length,0);await connect(f);
 for(const [options,status] of [[{status:403},'not_allowed'],[{status:500},'unreachable'],[{page:()=>({isError:true,content:[{type:'text',text:'AUTH.AUTHORIZATION.ENDPOINT_ACCESS_DENIED'}]})},'not_allowed'],[{page:()=>({isError:true,content:[{type:'text',text:'Try again later'}]})},'unreachable']]){
  const found=await apolloCompanySites(f.env,workspaceId,criteria,{fetch:apollo(options).fetch});assert.equal(found.status,status);assert.ok(found.problem);assert.ok(!found.problem.includes('test-key'));
 }
 assert.equal((await apolloCompanySites(f.env,workspaceId,criteria,{fetch:async()=>{throw Error('down');}})).status,'unreachable');
 assert.equal((await apolloCompanySites(f.env,workspaceId,{...criteria,markets:['Denmark','Sweden']},{fetch:none.fetch})).status,'not_run');
});
test('what was read before a failure is kept, and the next run goes on from there',async t=>{
 const f=await buyerJobsFixture(t);await connect(f);
 const a=apollo({page:(args,n)=>n===1?{organizations:[{domain:'tanker.example'}]}:{isError:true,content:[{type:'text',text:'Too many requests'}]}});
 const found=await apolloCompanySites(f.env,workspaceId,criteria,{fetch:a.fetch});
 assert.deepEqual([found.status,found.sites,found.next],['partial',['tanker.example'],{50:2}]);
});
test('the owner can check the source read-only; nobody else can',async t=>{
 const f=await buyerJobsFixture(t),old=globalThis.fetch;t.after(()=>{globalThis.fetch=old;});await connect(f);
 f.DB.raw.prepare("INSERT INTO company_market_map(workspace_id,market,domain,state,score,row_json) VALUES(?,'denmark','kendt.example','refused',NULL,'{}')").run(workspaceId);
 globalThis.fetch=apollo({page:args=>({organizations:args.page===1?[{domain:'tanker.example'},{domain:'kendt.example'}]:[]})}).fetch;
 const get=role=>app.fetch(new Request(f.env.APP_ORIGIN+'/api/company-lists?workspace_id='+workspaceId+'&apollo_companies=Denmark&industries=50,x',{headers:{Cookie:'leadintel_session='+f.users[role].token,Origin:f.env.APP_ORIGIN}}),f.env,{waitUntil(){}});
 assert.deepEqual(await (await get('owner')).json(),{apolloCompanies:{status:'checked',words:[],found:2,unseen:['tanker.example']}});
 assert.equal((await get('sales')).status,403);
 assert.equal(f.DB.raw.prepare("SELECT COUNT(*) n FROM company_market_map").get().n,1,'nothing is saved');
});
