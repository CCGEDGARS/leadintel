import assert from 'node:assert/strict';
import app from '../src/app.js';
import {buyerJobsFixture,workspaceId,foreignWorkspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';
import {runCompanyListJobs} from '../src/company-lists.js';
import {importAesKey,encryptSecret} from '../src/oauth.js';
import {runBuyerResearchJobs} from '../src/buyer-research-runner.js';
import {profileMain,profileServices} from './company-list-profile-fixture.mjs';
import {observeCompanies} from '../../scripts/scout-shadow/observe-companies.mjs';

// Intentionally fictitious. No names from the historical reference set enter a search.
const catalog=Object.freeze({
 'excluded.example':'Excluded Contractor',
 'anchor.example':'Anchor Contractor',
 'ordinary.example':'Ordinary Contractor',
 'local.example':'Local Contractor'
});
const settings=Object.freeze({count:2,budget:40,minimumScore:80,
 profileIds:['icp-core'],profileMode:'any',signalMode:'off',markets:['Denmark']});
const danishQuery='Danish industrial construction contractors';
const danishLocal=/^totalentreprenør .* Danmark$/u;
const noop=async()=>({completed:0});
const unavailableRegistry=async()=>({status:'not_configured',reason:'Offline fixture does not use a company registry'});
const companionJobs={runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,
 runCompanyMaterialJobs:noop,runLanguagePackJobs:noop};

async function runArm(t,mode,probe,{sweden=false,lanes=1,spill=false,emptyPrimary=false,checkScope=false}={}){
 const f=await buyerJobsFixture(t);
 const country=sweden?'Sweden':'Denmark',city=sweden?'Malmö':'Aalborg';
 const standard=sweden?'Swedish industrial construction contractors':danishQuery;
 const local=sweden?/^totalentreprenör .* Sverige$/u:danishLocal;
 if(sweden)f.env.SCOUT_DISCOVERY_V2='on';
 f.DB.raw.prepare('DELETE FROM workspace_members WHERE workspace_id=? AND user_id=?').run(foreignWorkspaceId,f.users.owner.id);
 const original=globalThis.fetch;
 const unexpected=[],assessed=[],reviewed=[],searches=[],providerCalls=[];
 const target='anchor.example';
 const companiesByDomain=sweden?{...catalog,[target]:'Anchor Contractor AB'}:catalog;
 const emptyRecovery=probe==='empty-recovery';
 const unreadableRecovery=probe==='unreadable-recovery';
 const partialRecovery=probe==='partial-recovery';
 const linkedRecovery=probe==='linked-recovery'||partialRecovery;
 const capped=probe==='capped-recovery'||emptyRecovery||unreadableRecovery||linkedRecovery, runSettings=capped?{...settings,budget:linkedRecovery?30:18}:{...settings,markets:[country]};
 const weakText='This publication covers gardening and does not provide any evidence of industrial construction.';
 const staff='<h1>'+companiesByDomain[target]+'</h1><h3>' + (sweden?'Inköpschef':'Indkøbschef') + '</h3><h4>Robert Lund</h4>'
  +'<p>E-mail: <a href="mailto:rl@anchor.example">Skriv til Robert</a></p><p>Telefon: <a href="tel:40130001">40 13 00 01</a></p>'
  +(sweden?'<footer><p>Copyright Anchor AB 2026</p></footer>':'')
  +(probe==='branch'?'<h3>Diana West</h3><h4>Head of Procurement, UK</h4><p>E-mail: diana@anchor.example</p>':'');
 const nativeRoute=probe==='native-provider-route';
 globalThis.fetch=async (input,init)=>{
  const u=new URL(input?.url||input);
  if(nativeRoute&&['api.openai.com','api.firecrawl.dev'].includes(u.hostname)){
   const body=JSON.parse(init.body);
   assert.equal(new Headers(init.headers).get('authorization'),'Bearer offline-scout-only');
   const q=body.query||body.input;
   searches.push(q);
   if(u.hostname==='api.firecrawl.dev'){
    assert.equal(u.pathname,'/v2/search');assert.equal(q,standard);providerCalls.push('firecrawl');
    return Response.json({success:true,creditsUsed:2,data:{web:[{url:'https://anchor.example/'},{url:'https://ordinary.example/'}]}});
   }
   assert.equal(u.pathname,'/v1/responses');assert.equal(body.max_tool_calls,1);
   assert.match(q,local);providerCalls.push('openai');
   const results=['anchor','local'].map(x=>({url:'https://'+x+'.example/',title:x,description:'',date:''}));
   return Response.json({status:'completed',id:'offline-query',model:body.model,output_text:JSON.stringify({results}),
    output:[{id:'offline-tool',type:'web_search_call',status:'completed',action:{type:'search',sources:results}}],usage:{input_tokens:100,output_tokens:30}});
  }
  if(u.protocol!=='https:' || u.hostname!==target || u.port || u.username || u.password){
   unexpected.push(u.hostname);
   throw Error('External requests are blocked in this replay');
  }
  const markup=u.pathname==='/kontakt/'?staff:'<h1>'+companiesByDomain[target]+'</h1><a href="/kontakt/">Kontakt</a>';
  return new Response('<html><body>'+markup+'</body></html>',{headers:{'Content-Type':'text/html'}});

 };
 try{
  const main=profileMain(),description='Industrial construction contractors building industrial halls.';
  const offers='Structural steel fabrication and installation, workforce rental';
  main.targetMarkets=[country];
  main.answers={...main.answers,priority_offers:offers,ideal_customer:description,exclusions:probe?'Excluded Contractor A/S':'Exclude Excluded Contractor.'};
  main.market={...main.market,icps:[{id:'icp-core',type:'core',name:'Core',active:true,description}]};
  f.payload.main={...f.payload.main,...main,profile:{companyName:'Fixture seller',priorityOffers:offers,
   idealCustomer:description,decisionMakers:'Head of Procurement',targetMarkets:country}};
  f.payload.discovery={selectedProspects:[],candidates:[],pipeline:[]};
  await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
  const base=profileServices();
  if(nativeRoute){
   f.env.OAUTH_TOKEN_ENCRYPTION_KEY=Buffer.alloc(32,13).toString('base64');
   const key=await importAesKey(f.env.OAUTH_TOKEN_ENCRYPTION_KEY);
   const sealed=await encryptSecret('offline-scout-only',key);
   f.DB.raw.prepare("INSERT INTO workspace_ai_integrations(workspace_id,provider,model,active,key_hint,encrypted_api_key) VALUES(?,'openai','gpt-6.1-sol',1,'fixture',?)").run(workspaceId,sealed);
   f.DB.raw.prepare("INSERT INTO workspace_service_integrations(workspace_id,provider,key_hint,encrypted_api_key) VALUES(?,'firecrawl','fixture',?)").run(workspaceId,sealed);
  }
  Object.assign(f.env,{COMPANY_LIST_LANES:lanes,SCOUT_DISCOVERY_MODE:mode,SCOUT_DISCOVERY_WORKSPACE:workspaceId,
   COMPANY_LIST_TEST_SERVICES:{...base,registry:unavailableRegistry,registerDiscovery:async()=>({status:'found',rows:[]}),
    search:async (q,options)=>{
     if(probe==='route')assert.equal(options?.scoutFirst===true,mode==='scout_first'&&local.test(q),'only real Scout seed searches may override provider order');
     searches.push(q);
     if(emptyPrimary&&local.test(q))return [];
     if(capped&&local.test(q)){
      const weak=Array.from({length:emptyRecovery?3:10},(_,i)=>({url:'https://unrelated-'+i+'.example/'}));
      if(partialRecovery)return [{url:'https://anchor.example/'},...weak.slice(0,9)];
      return emptyRecovery?[...weak,{url:'https://anchor.example/'},{url:'https://local.example/'}]:weak;
     }
     const tertiary=local.test(q)?'local.example':q===standard?'ordinary.example':'';
     return tertiary?['excluded.example','anchor.example',tertiary].map(d=>({url:'https://'+d+'/'})):[];
    },
    read:async url=>{
     if(capped&&new URL(url).hostname.startsWith('unrelated-')){
      const u=new URL(url),depth=u.pathname.split('/').filter(Boolean).length;
      return {url,markdown:unreadableRecovery?'':weakText,links:linkedRecovery&&depth<3?[new URL(u.pathname+'related/',u).href]:[]};
     }
     const name=companiesByDomain[new URL(url).hostname];
     assert.ok(name,'Company evidence must come from the frozen corpus');
     return {url,markdown:name+' builds and installs industrial steel halls. '+name+' operates in '+city+', '+country+'.',...(probe==='fallback'&&url==='https://anchor.example/'?{researchTrace:[{provider:'direct',operation:'extract',status:'failed'},{provider:'firecrawl',operation:'extract',sent:true,status:'succeeded',reportedCredits:2}]}:{})};
    },
    generate:async p=>{
     if(p.stage==='plan')return {queries:p.round||emptyRecovery&&mode==='scout_first'?[]:[standard]};
     if(p.stage==='review'){reviewed.push(p.candidate.company);return base.generate(p);}
     const page=p.pages.at(-1),company=companiesByDomain[new URL(page.url).hostname];
     if(capped&&!company)return {company:'',website:'',gaps:['No industrial construction evidence in this document.'],...(linkedRecovery&&{followupUrls:page.links})};
     assessed.push(company);
     if(company==='Excluded Contractor'&&!['native','resume'].includes(probe)){
      assert.match(p.criteria.profile.exclusions,/Excluded Contractor/i);
      return {company,website:page.url,excluded:true,gaps:[]};
     }
     const quote=company+' builds and installs industrial steel halls.',proof={url:page.url,quote};
     const proposed={company,website:page.url,identity:proof,
      location:{market:country,label:city,url:page.url,quote:company+' operates in '+city+', '+country+'.'},
      commercialFit:{...proof,status:'supported',reason:'Official industrial hall installation work fits the structural steel offer.'},
      profileMatches:[{...proof,profileId:'icp-core',strength:90,reason:'Own building and steel installation operations support the core contractor profile.'}],signalMatches:[]};
     return proposed;
    }
   }});
  if(nativeRoute)delete f.env.COMPANY_LIST_TEST_SERVICES.search;
  const headers={Cookie:'leadintel_session='+f.users.owner.token,Origin:f.env.APP_ORIGIN,'Content-Type':'application/json'};
  const call=async(path,body,params={},expected=200,schedule=true)=>{
   const waits=[],u=new URL('/api/'+path,f.env.APP_ORIGIN);
   u.search=new URLSearchParams({workspace_id:workspaceId,...params});
   const r=await app.fetch(new Request(u,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined}),f.env,schedule?{waitUntil:p=>waits.push(p)}:{});
   const payload=await r.json();
   await Promise.all(waits);
   assert.equal(r.status,expected,payload.error||path);
   return payload;
  };
  const tick=async jobs=>{
   const waits=[];
   await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>waits.push(p)},{...companionJobs,...jobs});
   await Promise.all(waits);
  };
  await call('company-lists',null,{workspace_id:foreignWorkspaceId},403);
  const {contextFingerprint}=(await call('company-lists',null,{options:'1'})).options;
  const {list:{id:listId}}=await call('company-lists',{action:'start',name:country+' fixture',...runSettings,contextFingerprint},{},200,probe!=='resume');
  if(probe==='resume'){
   const stored=f.DB.raw.prepare('SELECT input_json,state_json FROM company_lists WHERE id=?').get(listId);
   const criteria=JSON.parse(stored.input_json),state=JSON.parse(stored.state_json),url='https://excluded.example/';
   const read=await f.env.COMPANY_LIST_TEST_SERVICES.read(url);
   const page={url,text:read.markdown,links:[],readAt:new Date().toISOString()};
   const answer=await f.env.COMPANY_LIST_TEST_SERVICES.generate({stage:'assess',criteria,pages:[page]});
   const candidate=globalThis.LeadIntelCompanyLists.assess(answer,criteria,[page]);
   assert.equal(candidate.company,'Excluded Contractor');
   state.pending.push({url,page,candidate,registerChecked:true});
   state.seen.push(url);
   f.DB.raw.prepare('UPDATE company_lists SET state_json=? WHERE id=?').run(JSON.stringify(state),listId);
  }
  const watched=await observeCompanies({listId,workspaceId,maxChecks:30,deadline:Date.now()+30000,
   read:async scope=>({workspaceId,...await call('company-lists',null,{id:scope.listId})}),
   waitForCheckpoint:async({notBefore})=>{
    assert.ok(notBefore<=Date.now(),'Never bypass saved retry backoff');
    await tick({runCompanyListJobs});
   }});
  if(linkedRecovery){
   const {state_json}=f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(listId);
   const state=JSON.parse(state_json);
   assert.equal(watched.reason,'complete',JSON.stringify({
    mode,reason:watched.reason,operations:state.operations,searched:searches.length,
    remainingFollowups:state.pending.filter(task=>task.context).length,
    remainingAssessments:state.pending.filter(task=>task.candidate).length
   }));
  }else assert.equal(watched.reason,'complete',JSON.stringify({watched,assessed,searches}));
  const companies=watched.list;
  if(probe==='handoff'){
   const omitted='excluded.example';
   const row=f.DB.raw.prepare('SELECT state_json FROM company_lists WHERE id=?').get(listId);
   const st=JSON.parse(row.state_json);
   const r={...st.results.find(x=>x.domain!==target),company:'Excluded Contractor',domain:omitted,website:'https://'+omitted+'/'};
   assert.equal(st.results.some(x=>x.domain===omitted),false,'The new search must not supply the legacy fixture');
   if(spill){
    const evidenceId='fixture-saved-exclusion';
    f.DB.raw.prepare('INSERT INTO company_list_evidence(workspace_id,list_id,domain,evidence_id,result_json) VALUES(?,?,?,?,?)').run(workspaceId,listId,omitted,evidenceId,JSON.stringify(r));
    st.results.push({domain:r.domain,company:r.company,score:r.score,matchCount:r.matches.length,evidenceId,evidenceBytes:500});
   }else st.results.push(r);
   f.DB.raw.prepare('UPDATE company_lists SET state_json=? WHERE id=?').run(JSON.stringify(st),listId);
   const reopened=(await call('company-lists',null,{id:listId})).list;
   assert.equal(reopened.progress.count,2,'Only eligible companies count toward the reopened list');
   assert.ok(!reopened.results.some(r=>r.domain===omitted),'Exports read the same eligible results as the list');
   assert.ok(reopened.incompleteChecks.some(x=>x.check==='named_company_exclusion'&&x.company===r.company));
   const blocked=await call('company-lists',{action:'buyer',id:listId,domain:omitted,revision:companies.revision},{},409);
   assert.match(blocked.error,/explicitly excluded/i);
   assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM crm_companies WHERE normalized_domain=?').get(omitted).n,0);
   const saved=await call('company-lists',{action:'save',id:listId,revision:companies.revision});
   assert.equal(saved.list.saved,true);
   assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM crm_companies WHERE normalized_domain=?').get(omitted).n,0);
   companies.revision=saved.list.revision;
  }
  if(sweden){
   await call('company-lists',{action:'save',id:listId,revision:companies.revision});
   const reopened=await call('company-lists',null,{id:listId});
   assert.equal(reopened.list.saved,true);
   companies.revision=reopened.list.revision;
  }
  // Research routing proof stops at Companies. Buyer fixtures have no metered keys.
  if(nativeRoute){
   for(const table of ['workspace_ai_integrations','workspace_service_integrations'])
    f.DB.raw.prepare('DELETE FROM '+table+' WHERE workspace_id=?').run(workspaceId);
  }
  const {candidate}=await call('company-lists',{action:'buyer',id:listId,domain:target,revision:companies.revision});
  const pick={...candidate,buyerRoles:['Head of Procurement'],buyerSearchMode:'user_selected_target'};
  await call('buyers/research',{action:'start',candidate:pick,paidResearch:true},{},400);
  const {job}=await call('buyers/research',{action:'start',candidate:pick,paidResearch:false,peopleFirst:true,fullResearch:true,allowFreeFallback:true,
   ...(candidate.scoutCompanyListId?{scoutCompanyListId:candidate.scoutCompanyListId}:{})});
  let buyer;
  for(let i=0;i<8;i++){
   buyer=(await call('buyers/research',null,{job_id:job.id})).job;
   if(!['queued','running'].includes(buyer.status))break;
   await tick({runBuyerResearchJobs:(env,opts)=>runBuyerResearchJobs(env,{...opts,jobId:job.id,
    services:{registry:unavailableRegistry,search:async()=>[],read:async url=>({url,markdown:'No additional confirmed staff details.',links:[]})}})});
  }
  if(sweden)assert.deepEqual((await call('buyers/research',null,{job_id:job.id})).job.candidate.people,buyer.candidate.people);
  assert.equal(buyer.candidate.crmId,candidate.crmId);
  if(checkScope&&candidate.scoutCompanyListId){
   const request={action:'start',candidate:pick,peopleFirst:true,fullResearch:true,allowFreeFallback:true,scoutCompanyListId:listId};
   await call('buyers/research',{...request,candidate:{...pick,website:'https://other.example/'}},{},409);
   // Simulate an existing, ordinary metered job followed by a change to free-only.
   f.DB.raw.prepare("UPDATE buyer_research_jobs SET input_json=json_remove(input_json,'$.scoutCompanyListId') WHERE id=?").run(job.id);
   f.DB.raw.prepare("INSERT INTO workspace_research_settings(workspace_id,full_research_policy) VALUES(?,'free_only') ON CONFLICT(workspace_id) DO UPDATE SET full_research_policy='free_only'").run(workspaceId);
   const conflict=await call('buyers/research',request,{},409);
   assert.match(conflict.error,/another list/i);
  }
  assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM company_lists').get().n,1);
  assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM buyer_research_jobs').get().n,1);
  return {mode,scoped:candidate.scoutCompanyListId===listId,
   branchRead:f.DB.raw.prepare("SELECT count(*) n FROM buyer_research_tasks WHERE job_id=? AND kind='read' AND result_json LIKE '%Diana West%'").get(job.id).n,
   criteria:runSettings,audit:JSON.parse(f.DB.raw.prepare("SELECT state_json FROM company_lists WHERE id=?").get(listId).state_json).scoutAudit,companies,assessed,reviewed,searches,providerCalls,buyer,people:buyer.candidate.people||[],
   unexpectedRequests:unexpected,paidOrDelivery:['additional_contact_attempts','gmail_messages','outreach_automation_queue']
    .map(name=>f.DB.raw.prepare('SELECT count(*) n FROM '+name).get().n)};
 }finally{globalThis.fetch=original;}
}

// Run serially because public-page fixture interception is shared in this file's process.
export async function runScopedScoutPair(t,probe,opts){
 // Verify both Scout results and ordinary recovery results in the opted-in
 // workspace. Unchanged ordinary-only jobs are tested separately against main.
 return [await runArm(t,'scout_first',probe,opts),await runArm(t,'scout_first',probe,{...opts,emptyPrimary:true})];
}
export async function runScoutPair(t,probe,opts){
 return [await runArm(t,'ordinary',probe,opts),await runArm(t,'scout_first',probe,opts)];
}
