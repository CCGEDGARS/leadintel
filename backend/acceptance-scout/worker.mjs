import {handleCompanyListsRoute,runCompanyListJobs} from '../src/company-lists.js';
import {handleBuyerResearchRoute} from '../src/buyer-research-routes.js';
import {runBuyerResearchJobs} from '../src/buyer-research-runner.js';
import {cookieValue,sha256} from '../src/security.js';
import {putCustomerState} from '../src/customer-state.js';

const workspace='scout-fictional-lab', owner='scout-fixture-owner', schema='scout-fixture-only-v1';
const domains=new Map([['anchor.example','Anchor Contractor'],['sibling.example','Sibling Contractor'],['excluded.example','Excluded Contractor']]);
const offer='Structural steel fabrication and installation', brief='Industrial construction contractors building industrial halls.';
const urlFor=host=>'https://'+host+'/';
const reply=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
const hashRe=/^[0-9a-f]{64}$/;
async function hasToken(value,expected){
 if(typeof expected!=='string'||!hashRe.test(expected)||typeof value!=='string'||!hashRe.test(value))return false;
 const a=await sha256(value);let difference=0;
 for(let i=0;i<64;i++)difference|=a.charCodeAt(i)^expected.charCodeAt(i);
 return difference===0;
}
// This is an isolated fixture-only Worker. No real network calls can be made from its runtime.
globalThis.fetch=async()=>{throw new Error('External requests are disabled in Scout acceptance');};
const unavailable=async()=>({status:'not_configured',reason:'Offline fixture adapter'});
const noResults=async()=>[];
const companyPage=async value=>{
 const origin=new URL(value),name=domains.get(origin.hostname);
 if(!name||origin.protocol!=='https:'||origin.pathname!=='/'||origin.port||origin.username||origin.password||origin.search||origin.hash)throw Error('Outside the fixture corpus');
 return {url:value,markdown:name+' builds and installs industrial steel halls. '+name+' operates in Aalborg, Denmark.'};
};
const fixtureCompanies={
 registry:unavailable,registerDiscovery:async()=>({status:'found',rows:[]}),
 search:async()=>[...domains.keys()].reverse().map(host=>({url:urlFor(host)})),
 read:companyPage,
 generate:async req=>{
  if(req.stage==='plan')return {queries:req.round?[]:['Danish industrial construction contractors']};
  if(req.stage==='review')return {decision:'pass',identityConfirmed:true,marketConfirmed:true,commercialFitConfirmed:true,exclusionsChecked:true,
   supportedProfileIds:req.candidate.profileMatches.map(x=>x.profileId),profileStrengths:req.candidate.profileMatches.map(x=>({profileId:x.profileId,strength:90,reason:'Own documented industrial building and installation operations support this profile.'})),supportedSignalIds:[],reason:'The official company pages support the selected profile.',gaps:[]};
  const page=req.pages.at(-1),company=domains.get(new URL(page.url).hostname),proof={url:page.url,quote:company+' builds and installs industrial steel halls.'};
  return {company,website:page.url,identity:proof,location:{market:'Denmark',label:'Aalborg',url:page.url,quote:company+' operates in Aalborg, Denmark.'},
   commercialFit:{...proof,status:'supported',reason:'Industrial hall construction fits the seller’s structural steel offer.'},
   profileMatches:[{...proof,profileId:'icp-core',strength:90,reason:'Own documented industrial building and installation operations support this profile.'}],signalMatches:[]};
 }
};
const home='https://anchor.example/', contact=home+'kontakt/';
async function staff(value){
 if(![home,contact].includes(value))throw Error('Outside the Buyer fixture corpus');
 const content=value===home?'# Anchor Contractor\n\n[Kontakt]('+contact+')':'# Anchor Contractor\n\n## Robert Lund\nIndkøbschef\n\nE-mail: [Robert Lund](mailto:rl@anchor.example)\n\nTelefon: 40 13 00 01';
 return {url:value,metadata:{sourceURL:value,statusCode:200},markdown:content,links:value===home?[contact]:[]};
}
const fixtureBuyers={read:staff,readStaffPage:staff,search:noResults,publicIndex:noResults,
 registry:unavailable,independent:unavailable,apollo:unavailable,paidLookup:async()=>{throw Error('Paid lookup is disabled');}};
function guardedEnv(DB,env,origin){
 return {DB,APP_ORIGIN:origin,CUSTOMER_APP_URL:origin+'/customer/',SCOUT_DISCOVERY_WORKSPACE:workspace,
  SCOUT_DISCOVERY_MODE:env.ACCEPTANCE_MODE==='ordinary'?'ordinary':'scout_first',COMPANY_LIST_LANES:8};
}
async function bodyFor(req,keys){
 const reader=req.body?.getReader();
 if(!reader)return null;
 const decoder=new TextDecoder('utf-8',{fatal:true});
 let len=0,value='';
 try{
  for(;;){const {done,value:chunk}=await reader.read();if(done)break;
   len+=chunk.byteLength;if(len>16384){await reader.cancel();return null;}value+=decoder.decode(chunk,{stream:true});}
  const parsed=JSON.parse(value+decoder.decode());
  return parsed&&typeof parsed==='object'&&!Array.isArray(parsed)&&Object.keys(parsed).every(k=>keys.includes(k))?parsed:null;
 }catch{return null;}
}
const sql=(DB,q,...args)=>DB.prepare(q).bind(...args);
const idPattern=/^[a-f0-9-]{36}$/;
const listKeys=['action','name','count','budget','minimumScore','profileIds','profileMode','signalMode','markets','contextFingerprint','id','domain','revision'];
const startBuyerKeys=['action','listId','revision','paidResearch'];
const main={website:'https://seller.example/',targetMarkets:['Denmark'],
 answers:{priority_offers:offer,ideal_customer:brief,exclusions:'Excluded Contractor A/S',buyer_roles:'Head of Procurement'},
 profile:{companyName:'Fictional Stage Seller',priorityOffers:offer,idealCustomer:brief,decisionMakers:'Head of Procurement',targetMarkets:'Denmark'},
 market:{icps:[{id:'icp-core',type:'core',name:'Core',active:true,description:brief}],signals:[]}};
const relay=(req,body,path)=>new Request(path?new URL(path,req.url):req.url,{method:'POST',
 headers:{Cookie:req.headers.get('Cookie')||'','Content-Type':'application/json'},body:JSON.stringify(body)});
export async function serve(req,env){
 const auth=req.headers.get('Authorization')||'';
 if(!auth.startsWith('Bearer ')||!await hasToken(auth.slice(7),env.ACCEPTANCE_EDGE_SHA256))return reply(401,{error:'Stage authorization required'});
 const url=new URL(req.url);
 if(!['GET','POST'].includes(req.method))return reply(405,{error:'Method not allowed'});
 if(req.headers.has('Origin')&&req.headers.get('Origin')!==url.origin)return reply(403,{error:'Unexpected origin'});
 if(url.searchParams.get('workspace_id')!==workspace)return reply(403,{error:'Fixture workspace required'});
 if(!await hasToken(cookieValue(req,'leadintel_session'),env.ACCEPTANCE_SESSION_SHA256))return reply(403,{error:'Fixture seat required'});
 if(!env.FIXTURE_DB)return reply(503,{error:'Fixture database not bound'});
 const DB=env.FIXTURE_DB;
 try{
  const marker=await sql(DB,'SELECT purpose FROM scout_acceptance_marker WHERE id=1').first();
  if(marker?.purpose!==schema)return reply(503,{error:'Fixture database marker not found'});
 }catch{return reply(503,{error:'Fixture database marker not found'});}
 const runtime=guardedEnv(DB,env,url.origin),post=req.method==='POST';
 if(url.pathname==='/_scout/init'&&post){
  const exists=await sql(DB,'SELECT id FROM users WHERE id=?',owner).first();
  if(exists)return reply(409,{error:'The isolated seat is already initialized'});
  await DB.batch([
   sql(DB,"INSERT INTO users(id,email,display_name,role) VALUES(?,?,?,'owner')",owner,'owner@scout-fixture.example','Scout Fixture Owner'),
   sql(DB,"INSERT INTO workspaces(id,name,market,owner_user_id) VALUES(?,?,'DK',?)",workspace,'Fictional Scout Acceptance',owner),
   sql(DB,"INSERT INTO workspace_members(workspace_id,user_id,role) VALUES(?,?,'owner')",workspace,owner),
   sql(DB,"INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,datetime('now','+6 hours'))",env.ACCEPTANCE_SESSION_SHA256,owner)]);
  await putCustomerState(runtime,{workspaceId:workspace,userId:owner,expectedVersion:0,payload:{main,discovery:{selectedProspects:[],candidates:[],pipeline:[]}}});
  return reply(201,{initialized:true});
 }
 const session=await sql(DB,"SELECT user_id FROM sessions WHERE token_hash=? AND expires_at>datetime('now')",env.ACCEPTANCE_SESSION_SHA256).first();
 if(session?.user_id!==owner)return reply(403,{error:'Fixture session not active'});
 if(url.pathname==='/_scout/proof'&&!post){
  const count=async table=>(await DB.prepare('SELECT count(*) n FROM '+table).first())?.n;
  return reply(200,{source:env.ACCEPTANCE_SOURCE_SHA,mode:runtime.SCOUT_DISCOVERY_MODE,
   paidAttempts:await count('additional_contact_attempts'),deliveryMessages:await count('gmail_messages'),deliveryQueue:await count('outreach_automation_queue')});
 }
 if(url.pathname==='/api/company-lists'){
  if(!post&&((url.searchParams.get('options')==='1'&&url.searchParams.size===2)||
    (idPattern.test(url.searchParams.get('id')||'')&&url.searchParams.size===2)))return handleCompanyListsRoute(req,runtime);
  if(!post)return reply(403,{error:'Not an allowed Companies read'});
  const data=await bodyFor(req,listKeys);
  if(data?.action==='start'&&data.name==='Scout acceptance Denmark'&&data.count===2&&data.budget===40&&data.minimumScore===80&&data.profileMode==='any'&&data.signalMode==='off'&&
    JSON.stringify(data.markets)==='["Denmark"]'&&JSON.stringify(data.profileIds)==='["icp-core"]'){
   return handleCompanyListsRoute(relay(req,data),runtime);
  }
  if(data?.action==='buyer'&&idPattern.test(data.id||'')&&domains.has(data.domain)&&Number.isSafeInteger(data.revision))return handleCompanyListsRoute(relay(req,data),runtime);
  return reply(403,{error:'Not an allowed Companies action'});
 }
 if(url.pathname==='/api/buyers/research'){
  if(!post&&idPattern.test(url.searchParams.get('job_id')||'')&&url.searchParams.size===2)return handleBuyerResearchRoute(req,runtime);
  if(!post)return reply(403,{error:'Not an allowed Buyer read'});
  const data=await bodyFor(req,startBuyerKeys);
  if(data?.action!=='start'||data.paidResearch!==false||!idPattern.test(data.listId||'')||!Number.isSafeInteger(data.revision))return reply(403,{error:'Only the free fixture Buyer action is allowed'});
  const choose=await handleCompanyListsRoute(relay(req,{action:'buyer',id:data.listId,revision:data.revision,domain:'anchor.example'},'/api/company-lists?workspace_id='+workspace),runtime);
  if(!choose.ok)return choose;
  const {candidate}=await choose.json();
  if(candidate?.domain!=='anchor.example')return reply(409,{error:'A saved fixture company is required'});
  return handleBuyerResearchRoute(relay(req,{action:'start',paidResearch:false,freeDiscovery:true,peopleFirst:true,candidate:{...candidate,buyerRoles:['Head of Procurement'],buyerSearchMode:'user_selected_target'}}),runtime);
 }
 if(url.pathname==='/_scout/tick'&&post){
  const data=await bodyFor(req,['id','stage']);
  if(!data||!idPattern.test(data.id||''))return reply(400,{error:'An isolated job ID is required'});
  if(data.stage==='companies'){
   const found=await sql(DB,'SELECT id FROM company_lists WHERE id=? AND workspace_id=? AND requested_by=?',data.id,workspace,owner).first();
   if(!found)return reply(404,{error:'Fixture list not found'});
   await runCompanyListJobs(runtime,{jobId:data.id,windowMs:25000,services:fixtureCompanies});
  }else if(data.stage==='buyers'){
   const found=await sql(DB,'SELECT id FROM buyer_research_jobs WHERE id=? AND workspace_id=? AND requested_by=?',data.id,workspace,owner).first();
   if(!found)return reply(404,{error:'Fixture Buyer job not found'});
   await runBuyerResearchJobs(runtime,{jobId:data.id,maxJobs:1,windowMs:25000,services:fixtureBuyers});
  }else return reply(403,{error:'Unexpected fixture stage'});
  return reply(200,{checked:true});
 }
 return reply(404,{error:'Not an acceptance route'});
}
export default {async fetch(req,env){try{return await serve(req,env);}catch{return reply(503,{error:'Isolated acceptance workflow did not complete'});}}};
