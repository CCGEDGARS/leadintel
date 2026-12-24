const test=require('node:test'),assert=require('node:assert/strict');
const {createClient,requestInput}=require('../buyer-research-jobs.js');
const person=(id='anna')=>({id,name:id==='anna'?'Anna Buyer':'Bob Buyer',title:'COO',organization:'Example'});
const candidate=()=>({company:'Example',domain:'example.com',website:'https://example.com/',buyerRoles:'COO',buyerSearchMode:'user_selected_target',people:[person()]});
function harness(respond,options={}){
 const calls=[],bridge={workspace:{id:'workspace-1'},session:{authenticated:true,user:{id:'user-1'}},conflict:false};
 const client=createClient({getBridge:()=>bridge,pollMs:2,requestTimeoutMs:100,fetchImpl:async(url,init)=>{const call={url,method:init.method,body:init.body&&JSON.parse(init.body),signal:init.signal};calls.push(call);const job=await respond(call,calls.length);return {ok:true,json:async()=>({job})};},...options});
 return {client,bridge,calls};
}
const snapshot=(owner,status='complete',revision=1)=>({id:'job-1',domain:owner.domain,status,phase:'contacts',revision,updatedAt:new Date().toISOString(),candidate:structuredClone(owner),progress:{completed:1,total:1,label:'Public source checks'},diagnostics:[]});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('an explicit first request starts one durable free job and observes saved snapshots',async()=>{
 const owner=candidate(),job=snapshot(owner);job.candidate.people[0].publicPhone='+371 23456789';let saved=0;
 const h=harness(call=>call.method==='POST'?{...job,status:'running',revision:1}:h.calls.length===1?null:{...job,revision:2});
 const result=await h.client.research(owner,{profile:{decisionMakers:'COO'},persist:()=>saved++});
 assert.equal(result.status,'complete');assert.equal(owner.people[0].publicPhone,'+371 23456789');assert.equal(h.calls.filter(c=>c.method==='POST').length,1);assert.equal(h.calls[1].body.action,'start');assert.equal(saved,2);assert.match(h.calls[0].url,/workspace_id=workspace-1/);assert.match(h.calls.at(-1).url,/job_id=job-1/);
 assert.ok(h.calls.every(c=>new URL(c.url).pathname===(c.method==='POST'?'/api/buyers/research/free':'/api/buyers/research')));
});
test('GET restoration observes running jobs after reload without starting or resuming research',async()=>{
 const owner=candidate(),job=snapshot(owner);let reads=0;
 const h=harness(()=>({...job,status:++reads===1?'running':'needs_review',revision:reads}));h.bridge.conflict=true;
 const result=await h.client.restore(owner,{profile:{decisionMakers:'COO'}});
 assert.equal(result.status,'needs_review');assert.equal(owner.publicContactStatus,'error');assert.equal(owner.buyerDiscovery.researchIncomplete,true);assert.ok(h.calls.length>=2);assert.ok(h.calls.every(c=>c.method==='GET'));
});
test('a same-context official role read repairs an old held job on restore without new provider work',async()=>{
 const D=require('../discovery-engine.js'),owner=candidate();owner.buyerRolesChanged=true;
 const page={url:'https://example.com/team',markdown:'### Anna Buyer\nChief Operating Officer\n[anna@example.com](mailto:anna@example.com)\nExample',sourceRead:true,extractedAt:new Date().toISOString()};
 owner.people[0].title='Chief Operating Officer';owner.people[0].publicNameUrl=page.url;
 const job=snapshot(owner,'needs_review',7);job.candidate.people=D.discoverCompanyContacts([page],owner).map(person=>({...person,id:owner.people[0].id}));
 assert.equal(D.canReassessSavedBuyerRoles(job.candidate,job.candidate.people,{decisionMakers:'COO'}),true);
 const h=harness(()=>job);await h.client.restore(owner,{profile:{decisionMakers:'COO'}});
 assert.equal(owner.buyerRolesChanged,false);assert.equal(owner.people[0].publicEmail,'anna@example.com');assert.deepEqual(h.calls.map(call=>call.method),['GET']);
});
test('a Refresh intent resumes incomplete matching work instead of restarting its completed source tasks',async()=>{
 const owner=candidate(),job={...snapshot(owner,'needs_review',7),resumePhase:'contacts'},h=harness(call=>call.method==='GET'?job:{...job,revision:8});
 await h.client.research(owner,{profile:{decisionMakers:'COO'},force:true,resumeIncomplete:true});
 const post=h.calls.find(call=>call.method==='POST');assert.equal(post.body.action,'resume');assert.equal(post.body.expectedRevision,7);assert.equal(post.body.jobId,'job-1');
});
test('Refresh replaces removed identities, narrower old scopes and finished quality-only attempts',async()=>{
 for(const kind of ['identity','scope','finished']){
  const owner=candidate(),job={...snapshot(owner,'needs_review',7),resumePhase:'contacts'};
  if(kind==='identity')job.candidate.people=[person('bob')];
  if(kind==='scope'){owner.people.push(person('bob'));job.input={scope:'selected_buyers',personIds:['anna']};}
  if(kind==='finished')job.resumePhase='done';
  const h=harness(call=>call.method==='GET'?job:{...snapshot(owner,'needs_review',8),id:'new-job'});
  await h.client.research(owner,{profile:{decisionMakers:'COO'},force:true,resumeIncomplete:true});
  const post=h.calls.find(call=>call.method==='POST');assert.equal(post.body.action,'start',kind);assert.equal(post.body.jobId,'job-1');assert.equal(post.body.expectedRevision,7);assert.deepEqual(owner.people.map(person=>person.id),kind==='scope'?['anna','bob']:['anna']);
 }
});
test('unknown GET and terminal incomplete GET never create new work',async()=>{
 for(const job of [null,snapshot(candidate(),'failed'),snapshot(candidate(),'canceled'),snapshot(candidate(),'needs_review')]){
  const owner=candidate(),h=harness(()=>job);await h.client.restore(owner,{profile:{decisionMakers:'COO'}});assert.equal(h.calls.length,1);assert.equal(h.calls[0].method,'GET');
 }
});
test('explicit resume posts one revision-checked action and never loops terminal attempts',async()=>{
 const owner=candidate(),job=snapshot(owner,'needs_review',7),h=harness(call=>call.method==='GET'?job:{...job,revision:8});
 await h.client.research(owner,{profile:{decisionMakers:'COO'}});
 assert.equal(h.calls.length,2);assert.deepEqual([h.calls[1].body.action,h.calls[1].body.jobId,h.calls[1].body.expectedRevision],['resume','job-1',7]);
});
test('aborting a stalled request settles promptly and cannot cancel the server job or apply late findings',async()=>{
 const owner=candidate(),controller=new AbortController();let finish;const h=harness(()=>new Promise(resolve=>finish=resolve));
 const work=h.client.research(owner,{signal:controller.signal});await tick();controller.abort();await assert.rejects(work,{name:'AbortError'});
 const late=snapshot(owner);late.candidate.people[0].publicPhone='+371 23456789';finish(late);await tick();assert.equal(owner.people[0].publicPhone,undefined);assert.ok(h.calls.every(c=>c.method==='GET'));assert.equal(h.calls[0].signal.aborted,true);
});
test('a changed workspace, person name, title, or new local roster prevents late writes',async()=>{
 for(const change of [(h,o)=>h.bridge.workspace.id='workspace-2',(h,o)=>o.people[0].name='Different Buyer',(h,o)=>o.people[0].title='CFO',(h,o)=>o.people.push(person('bob'))]){
  const owner=candidate(),job=snapshot(owner);job.candidate.people[0].publicPhone='+371 23456789';let finish,saves=0;
  const h=harness(()=>new Promise(resolve=>finish=resolve)),work=h.client.restore(owner,{persist:()=>saves++});await tick();change(h,owner);finish(job);await assert.rejects(work,{name:'AbortError'});assert.equal(saves,0);assert.equal(owner.people[0].publicPhone,undefined);
 }
});
test('context changes also stop observing a transport that never resolves',async()=>{
 const owner=candidate(),h=harness(()=>new Promise(()=>{}),{requestTimeoutMs:1000});
 const work=h.client.restore(owner);await tick();owner.company='Another Company';await assert.rejects(work,{name:'AbortError'});assert.equal(h.calls.length,1);
});
test('selected-person research preserves other identities, local selections, paid data, and accepted evidence',async()=>{
 const owner=candidate();owner.people.push(person('bob'));Object.assign(owner.people[0],{kept:true,flowSelected:true,phoneEnrichment:{status:'verified',phone:'+371 11111111'},publicEmail:'anna@example.com',publicEmailUrl:'https://example.com/team'});
 const job=snapshot(owner);Object.assign(job.candidate.people[0],{kept:false,flowSelected:false,phoneEnrichment:null,publicEmail:'',publicEmailUrl:'',publicPhone:'+371 23456789'});job.candidate.people[1].publicPhone='+371 99999999';
 const h=harness(()=>job);await h.client.restore(owner,{personIds:['anna']});
 assert.equal(owner.people[0].kept,true);assert.equal(owner.people[0].flowSelected,true);assert.equal(owner.people[0].phoneEnrichment.phone,'+371 11111111');assert.equal(owner.people[0].publicEmail,'anna@example.com');assert.equal(owner.people[0].publicPhone,'+371 23456789');assert.equal(owner.people[1].publicPhone,undefined);
});
test('a reused stable id cannot move source channels to another name or role',async()=>{
 for(const field of ['name','title','organization']){
  const owner=candidate(),job=snapshot(owner);job.candidate.people[0][field]='Different';job.candidate.people[0].publicPhone='+371 23456789';
  const h=harness(()=>job);await h.client.restore(owner);assert.equal(owner.people[0].publicPhone,undefined);assert.equal(owner.people[0][field],person()[field]);
 }
});
test('initial empty acquisition accepts new identities and preserves their stable ids across checkpoints',async()=>{
 const owner=candidate();owner.people=[];const job=snapshot({...owner,people:[person()]});let reads=0;
 const h=harness(()=>({...job,status:++reads===1?'running':'complete',revision:reads}));await h.client.restore(owner);
 assert.equal(owner.people.length,1);assert.equal(owner.people[0].id,'anna');
});
test('different company, role or seller-context jobs do not apply on domain restore',async()=>{
 for(const mutate of [job=>job.candidate.company='Another',job=>job.candidate.buyerRoles='CFO',job=>job.input={profile:{website:'https://other.test'}}]){
  const owner=candidate(),job=snapshot(owner);mutate(job);job.candidate.people[0].publicPhone='+371 23456789';const h=harness(()=>job);
  assert.equal(await h.client.restore(owner,{profile:{website:'https://seller.test',decisionMakers:'COO'}}),null);assert.equal(owner.people[0].publicPhone,undefined);assert.equal(h.calls.length,1);
 }
});
test('an explicit task cancel posts cancellation and stops a running observer',async()=>{
 const owner=candidate(),job=snapshot(owner,'running');let canceled=false;
 const h=harness(call=>call.method==='POST'?(canceled=true,{...job,status:'canceled',revision:2}):{...job,status:canceled?'canceled':'running'});
 const observe=h.client.restore(owner);await tick();const result=await h.client.cancel(owner);await assert.rejects(observe,{name:'AbortError'});
 assert.equal(result.status,'canceled');assert.equal(h.calls.filter(c=>c.method==='POST').length,1);assert.equal(h.calls.find(c=>c.method==='POST').body.action,'cancel');
});
test('workspace sync conflict permits authoritative reads and blocks mutations',async()=>{
 const owner=candidate(),h=harness(()=>null);h.bridge.conflict=true;assert.equal(await h.client.restore(owner),null);await assert.rejects(h.client.research(owner),/synchronization conflict/i);assert.ok(h.calls.every(c=>c.method==='GET'));
});
test('request payload excludes arbitrary state, credentials and paid service flags',()=>{
 const owner=candidate();owner.tokens={access:'private'};owner.people[0].apiKey='private';owner.people[0].flowConfirmPhone=true;owner.people[0].flowConfirmEmail=true;owner.delivery={send:true};
 const body=requestInput(owner,{priorityOffers:'Services',apiKey:'private',enablePaidSearch:true});
 assert.equal(body.candidate.people[0].flowConfirmPhone,undefined);assert.equal(body.candidate.people[0].flowConfirmEmail,undefined);assert.equal(body.candidate.tokens,undefined);assert.equal(body.candidate.people[0].apiKey,undefined);assert.equal(body.candidate.delivery,undefined);assert.equal(body.profile.apiKey,undefined);assert.equal(body.profile.enablePaidSearch,undefined);
});
test('HTTP failures are visible and never trigger automatic retries or a provider fallback',async()=>{
 const owner=candidate();let calls=0;
 // Use a stable authenticated bridge, as the application does.
 const bridge={workspace:{id:'w'},session:{authenticated:true}},stable=createClient({getBridge:()=>bridge,fetchImpl:async()=>{calls++;return {ok:false,status:503,json:async()=>({error:'Read unavailable'})};}});
 await assert.rejects(stable.restore(owner),/Read unavailable/);assert.equal(calls,1);
});

test('newer same-identity local evidence survives a delayed server checkpoint',async()=>{
 const owner=candidate(),job=snapshot(owner);job.candidate.people[0].publicPhone='+371 11111111';let finish;const h=harness(()=>new Promise(resolve=>finish=resolve));
 const work=h.client.restore(owner);await tick();owner.people[0].publicPhone='+371 99999999';finish(job);await work;assert.equal(owner.people[0].publicPhone,'+371 99999999');
});
test('reopening a scoped job merges only the server-recorded selected identity',async()=>{
 const owner=candidate();owner.people.push(person('bob'));const job=snapshot(owner);job.input={personIds:['anna']};job.candidate.people[0].publicPhone='+371 11111111';job.candidate.people[1].publicPhone='+371 22222222';
 const h=harness(()=>job);await h.client.restore(owner);assert.equal(owner.people[0].publicPhone,'+371 11111111');assert.equal(owner.people[1].publicPhone,undefined);
});
test('a completed job for another person cannot satisfy an explicit new selected scope',async()=>{
 const owner=candidate();owner.people.push(person('bob'));const job=snapshot(owner);job.input={personIds:['anna']};
 const h=harness(call=>call.method==='POST'?{...job,id:'job-2',input:{personIds:['bob']}}:job);await h.client.research(owner,{personIds:['bob']});
 assert.equal(h.calls.filter(c=>c.method==='POST').length,1);assert.equal(h.calls[1].body.action,'start');assert.deepEqual(h.calls[1].body.personIds,['bob']);
});
function uiHarness(owner,respond){
 const fs=require('node:fs'),vm=require('node:vm'),D=require('../discovery-engine.js'),source=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');
 const h=harness(respond),state={selectedProspects:[owner],candidates:[],potentialMatches:[],pipeline:[]},timers=[];let saves=0,renders=0;
 const ctx={buyerCardLayouts:new WeakMap(),buyerRecheckLayouts:new WeakSet(),window:{LeadIntelBuyerResearchJobs:h.client},discovery:state,bridge:()=>h.bridge,crmAuthenticated:()=>true,discoveryOperationContext:()=>JSON.stringify([h.bridge.workspace.id,h.bridge.session.user.id]),discoveryAccountContext:()=>h.bridge.workspace.id,companyQualificationProfile:()=>({website:'https://seller.test',decisionMakers:'COO'}),mainState:()=>({profile:{decisionMakers:'COO'}}),LeadIntelDiscovery:{...D,buyerRolesForTarget:()=> 'COO'},canonicalDomain:D.canonicalDomain,saveDiscovery:()=>saves++,renderAll(){renders++;},clearTimeout,setTimeout:fn=>timers.push(fn),refreshBuyerProgress(){},showToast(){},selectedProspects:()=>state.selectedProspects,automaticPublicChecks:new Set(),discoveryStageOpenRevision:1,publicContactPromises:new Map(),runPublicProspectContacts:()=>{throw Error('Legacy public provider chain executed');},AbortController,Date,Map,Set,JSON,Boolean,Error};
 vm.createContext(ctx);
 for(const name of ['runDurableBuyerResearch','queueRestoredResearchSave','searchDecisionMakers','findPublicProspectContacts','scheduleSavedBuyerPublicChecks']){
  const start=source.search(new RegExp(`(?:async )?function ${name}\\(`)),tail=source.slice(start+1),next=tail.search(/\n(?:async )?function /);assert.ok(start>=0&&next>=0,name);vm.runInContext(source.slice(start,start+1+next),ctx);
 }
 return {...h,ctx,state,get saves(){return saves;},get renders(){return renders;},flushTimers(){for(const fn of timers.splice(0))fn();}};
}
test('actual UI acquisition and public Recheck entries use the durable client without old provider orchestration',async()=>{
 for(const entry of ['initial','recheck']){
  const owner=candidate();if(entry==='initial')owner.people=[];const job=snapshot({...owner,people:[person()]}),h=uiHarness(owner,call=>call.method==='POST'?job:null);
  const result=entry==='initial'?await h.ctx.searchDecisionMakers(owner):await h.ctx.findPublicProspectContacts(owner.domain,{force:true,personIds:['anna']});
  assert.equal(result,true);assert.equal(h.saves,1);assert.equal(owner.people[0].id,'anna');assert.equal(h.calls.filter(call=>call.method==='POST').length,1);assert.ok(h.calls.every(call=>new URL(call.url).pathname===(entry==='initial'&&call.method==='POST'?'/api/buyers/research/free':'/api/buyers/research')));
 }
});
test('actual reopen scheduler queries authoritative jobs despite sync conflict and deduplicates retained owners',async()=>{
 const owner=candidate(),job=snapshot(owner,'needs_review'),h=uiHarness(owner,()=>job);h.bridge.conflict=true;
 assert.equal(h.ctx.scheduleSavedBuyerPublicChecks(),true);h.ctx.scheduleSavedBuyerPublicChecks();await tick();h.flushTimers();
 assert.equal(h.calls.length,1);assert.equal(h.calls[0].method,'GET');assert.equal(h.saves,1);assert.equal(owner.publicContactStatus,'error');
});
test('reopening the app restores every saved Find buyers run with one Companies save',async()=>{
 // Live, 13 Dec: seven saved runs each saved the 5 MB Companies section. Redraws stay immediate so a
 // later redraw never replaces a control the person has just opened.
 const owners=['alpha','beta','gamma'].map(name=>({...candidate(),company:name,domain:name+'.example',website:'https://'+name+'.example'}));
 const h=uiHarness(owners[0],call=>{const domain=new URL(call.url).searchParams.get('domain')||'';const owner=owners.find(row=>domain.includes(row.domain))||owners[0];return snapshot(owner,'needs_review');});
 h.state.selectedProspects.push(owners[1],owners[2]);
 await Promise.all(owners.map(owner=>h.ctx.runDurableBuyerResearch(owner,{restore:true})));
 assert.equal(h.saves,0);const renders=h.renders;assert.ok(renders>=owners.length);
 h.flushTimers();assert.equal(h.saves,1);assert.equal(h.renders,renders);
 assert.equal(owners.every(owner=>owner.buyerResearchJob?.id),true);
});
test('newer local evidence remains protected across later server revisions in the same observer',async()=>{
 const owner=candidate(),job=snapshot(owner);job.candidate.people[0].publicPhone='+371 11111111';let first,saves=0;
 const h=harness(()=>h.calls.length===1?new Promise(resolve=>first=resolve):{...job,revision:2});
 const work=h.client.restore(owner,{persist:()=>saves++});await tick();owner.people[0].publicPhone='+371 99999999';first({...job,status:'running'});await work;
 assert.equal(saves,2);assert.equal(owner.people[0].publicPhone,'+371 99999999');
});
test('real authenticated route and migrated SQLite accept the client context and restore its authoritative snapshot',async t=>{
 const {buyerJobsFixture,workspaceId}=await import('../../backend/test/buyer-research-jobs-fixture.mjs'),{handleBuyerResearchRoute}=await import('../../backend/src/buyer-research-routes.js');
 const {activeBuyerProfile}=await import('../../backend/src/buyer-research-store.js');
 const f=await buyerJobsFixture(t),owner=structuredClone(f.candidate),profile=activeBuyerProfile(f.payload),bridge={workspace:{id:workspaceId},session:{authenticated:true,user:{id:f.users.owner.id}}},calls=[];
 const client=createClient({getBridge:()=>bridge,pollMs:2,fetchImpl:async(url,init)=>{
  calls.push({method:init.method,url});const headers={...init.headers,Cookie:'leadintel_session='+f.users.owner.token};
  const response=await handleBuyerResearchRoute(new Request(url,{...init,headers}),f.env);
  if(init.method==='POST'&&response.ok){const {job}=await response.clone().json(),result=structuredClone(job.candidate);result.people[0].publicPhone='+46 701234567';result.people.push({id:'source-new',name:'New Source Buyer',title:'COO',organization:owner.company});f.DB.raw.prepare("UPDATE buyer_research_jobs SET status='needs_review',phase='review',revision=revision+1,result_json=? WHERE id=?").run(JSON.stringify(result),job.id);}
  return response;
 }});
 const result=await client.research(owner,{profile});assert.equal(result.status,'needs_review');assert.equal(owner.people[0].publicPhone,'+46 701234567');assert.equal(owner.people.length,2);assert.equal(calls.filter(call=>call.method==='POST').length,1);
 const changes=f.DB.raw.prepare('SELECT total_changes() n').get().n;bridge.conflict=true;
 const reopened=structuredClone(f.candidate);assert.equal((await client.restore(reopened,{profile})).id,result.id);assert.equal(reopened.people.length,2);assert.equal(f.DB.raw.prepare('SELECT total_changes() n').get().n,changes);assert.ok(calls.slice(3).every(call=>call.method==='GET'));
 // The real reopen read is flagged on every answer; the second one must still count as already merged.
 const details=[];assert.match(reopened.buyerResearchJob.resultKey,/-/,'the real route answer is flagged recovered and leaves its key');
 await client.restore(reopened,{profile,persist:(_o,_j,detail)=>details.push(detail)});assert.deepEqual(details.map(d=>d?.unchanged),[true],'two reopen reads of the real route give the same result key');
});
test('an explicit initial start cannot be swallowed by a pending read-only restoration',async()=>{
 const owner=candidate(),job=snapshot(owner);let first;const h=harness(call=>h.calls.length===1?new Promise(resolve=>first=resolve):call.method==='GET'?null:job);
 const restore=h.client.restore(owner);await tick();const stopped=assert.rejects(restore,{name:'AbortError'});const result=await h.client.research(owner);await stopped;
 assert.equal(result.status,'complete');assert.equal(h.calls.filter(call=>call.method==='POST').length,1);assert.equal(h.calls.find(call=>call.method==='POST').body.action,'start');first(null);
});
test('a failed explicit cancel cannot be reported as a canceled durable task',async()=>{
 const owner=candidate(),job=snapshot(owner,'running'),h=uiHarness(owner,call=>{if(call.method==='POST')throw Error('Cancellation unavailable');return job;}),tasks=require('../background-task-centre.js').createTaskCentre({storage:null}),controller=new AbortController();h.ctx.window.LeadIntelTaskCentre=tasks;
 const observe=h.ctx.runDurableBuyerResearch(owner,{restore:true,signal:controller.signal});await tick();const task=tasks.list()[0];assert.ok(task?.id);
 await assert.rejects(tasks.cancel(task.id),/Cancellation unavailable/);assert.notEqual(tasks.get(task.id).status,'canceled');controller.abort();await observe;
});
test('a mismatched-context GET retains its latest observed revision for an explicit replacement command',async()=>{
 const owner=candidate(),job=snapshot(owner,'needs_review',12);job.input={profile:{priorityOffers:'New saved offer',website:'https://seller.test'},roles:['COO']};job.candidate.people[0].publicPhone='+371 22222222';
 const h=harness(call=>call.method==='GET'?job:{...snapshot(owner),id:'job-2',input:{profile:{priorityOffers:'Requested offer',website:'https://seller.test'}}});
 await h.client.research(owner,{profile:{priorityOffers:'Requested offer',website:'https://seller.test'}});
 assert.equal(h.calls[1].body.action,'start');assert.equal(h.calls[1].body.jobId,job.id);assert.equal(h.calls[1].body.expectedRevision,12);assert.equal(owner.people[0].publicPhone,undefined);
});
test('real route rejects an outdated caller profile after GET and receives the latest observed CAS revision',async t=>{
 const {buyerJobsFixture,workspaceId}=await import('../../backend/test/buyer-research-jobs-fixture.mjs'),{handleBuyerResearchRoute}=await import('../../backend/src/buyer-research-routes.js'),{startBuyerJob}=await import('../../backend/src/buyer-research-store.js');
 const f=await buyerJobsFixture(t),owner=structuredClone(f.candidate),row=await startBuyerJob(f.env,workspaceId,f.users.owner,f.body),saved=JSON.parse(row.result_json);saved.people[0].publicPhone='+46 709999999';
 f.DB.raw.prepare("UPDATE buyer_research_jobs SET revision=12,status='needs_review',result_json=? WHERE id=?").run(JSON.stringify(saved),row.id);
 const bridge={workspace:{id:workspaceId},session:{authenticated:true,user:{id:f.users.owner.id}}},calls=[],before=f.DB.raw.prepare('SELECT total_changes() n').get().n;
 const client=createClient({getBridge:()=>bridge,fetchImpl:async(url,init)=>{calls.push({method:init.method,body:init.body&&JSON.parse(init.body)});return handleBuyerResearchRoute(new Request(url,{...init,headers:{...init.headers,Cookie:'leadintel_session='+f.users.owner.token}}),f.env);}});
 await assert.rejects(client.research(owner,{profile:{...f.payload.main.profile,website:f.payload.main.website,priorityOffers:'Outdated seller offer'}}),{status:409});
 assert.deepEqual(calls.map(call=>call.method),['GET','POST']);assert.equal(calls[1].body.jobId,row.id);assert.equal(calls[1].body.expectedRevision,12);assert.equal(owner.people[0].publicPhone,undefined);assert.equal(f.DB.raw.prepare('SELECT total_changes() n').get().n,before);assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM buyer_research_tasks').get().n,0);
});

test('unchanged saved checkpoints retain request age and expose actual queued state and saved checks',async t=>{
 const owner=candidate(),base=Date.parse('2026-11-03T15:00:00Z');let clock=base+90000,reads=0;const seen=[];t.mock.method(Date,'now',()=>clock);
 const job={...snapshot(owner,'queued',7),phase:'official',createdAt:new Date(base).toISOString(),updatedAt:new Date(base).toISOString(),progress:{completed:2,total:4,lastActivityAt:new Date(base+10000).toISOString(),label:'Reading official company sources'}};
 const h=harness(()=>{reads++;clock+=3000;return reads<4?job:{...job,status:'needs_review',revision:8};});await h.client.restore(owner,{profile:{decisionMakers:'COO'},onProgress:()=>seen.push(structuredClone(owner.buyerResearchProgress))});
 assert.equal(seen[0].startedAt,job.createdAt);assert.equal(seen[0].executionStatus,'queued');assert.equal(seen[0].completedChecks,2);assert.equal(seen[0].checkpointAt,job.progress.lastActivityAt);assert.ok(seen[1].elapsedSeconds>seen[0].elapsedSeconds,'A polling response with the same revision must still advance request age');
});

test('a second selected Recheck waits then submits only its own person instead of reusing the first result',async()=>{
 const owner=candidate();owner.people.push(person('bob'));let finish,read=0;
 const job=snapshot(owner);job.input={scope:'selected_buyers',personIds:['anna']};
 const h=harness(call=>call.method==='POST'?{...snapshot(owner),id:'next',input:{scope:'selected_buyers',personIds:call.body.personIds}}:++read===1?new Promise(resolve=>finish=resolve):job);
 const first=h.client.research(owner,{personIds:['anna'],force:true});await tick();
 const second=h.client.research(owner,{personIds:['bob'],force:true});await tick();assert.equal(h.calls.length,1);
 finish(job);await Promise.all([first,second]);
 assert.deepEqual(h.calls.filter(c=>c.method==='POST').map(c=>c.body.personIds),[['anna'],['bob']]);
});

test('canceling a queued Recheck settles promptly without canceling the other buyer or posting a lookup',async()=>{
 const owner=candidate();owner.people.push(person('bob'));let finish;
 const job={...snapshot(owner),input:{scope:'selected_buyers',personIds:['anna']}};
 const h=harness(()=>new Promise(resolve=>{finish=resolve;}),{requestTimeoutMs:5000});
 const first=h.client.research(owner,{personIds:['anna']});await tick();
 const controller=new AbortController();
 const second=h.client.research(owner,{personIds:['bob'],force:true,signal:controller.signal});
 const settled=second.then(()=>false,error=>error.name==='AbortError');
 controller.abort();
 const canceled=await Promise.race([settled,new Promise(resolve=>setTimeout(()=>resolve(false),150))]);
 finish(job);await first;await settled;
 assert.equal(canceled,true,'A queued click must not keep its busy state until another buyer finishes');
 assert.equal(h.calls.filter(call=>call.method==='POST').length,0);
});

test('unchanged polling checkpoints do not remerge retained evidence while timing continues updating',async t=>{
 const D=require('../discovery-engine.js'),owner=candidate(),job=snapshot(owner,'running',7);let reads=0,merges=0,updates=0;
 const merge=D.mergeRetainedBuyerResearch;t.mock.method(D,'mergeRetainedBuyerResearch',(...args)=>{merges++;return merge(...args);});
 const h=harness(()=>++reads<5?job:{...job,status:'needs_review',revision:8});
 await h.client.restore(owner,{onProgress:()=>updates++});
 assert.equal(updates,5);assert.equal(merges,2,'Only changed snapshots need the expensive evidence merge');
});

test('leaving the workspace releases a queued Recheck before the other observation settles',async()=>{
 const owner=candidate();owner.people.push(person('bob'));let finish;
 const job={...snapshot(owner),input:{scope:'selected_buyers',personIds:['anna']}};
 const h=harness(()=>new Promise(resolve=>{finish=resolve;}),{requestTimeoutMs:5000});
 const first=h.client.research(owner,{personIds:['anna']}).catch(error=>error);await tick();
 const second=h.client.research(owner,{personIds:['bob'],force:true}).catch(error=>error);
 h.bridge.workspace.id='another-workspace';
 const result=await Promise.race([second,new Promise(resolve=>setTimeout(()=>resolve(null),300))]);
 finish(job);await first;await second;
 assert.equal(result?.name,'AbortError');assert.equal(h.calls.filter(call=>call.method==='POST').length,0);
});

test('restored selected job retains its exact buyer scope for card progress',async()=>{
 const owner=candidate();owner.people.push(person('bob'));let reads=0;
 const job={...snapshot(owner),input:{scope:'selected_buyers',personIds:['anna']}};
 const scopes=[];const h=harness(()=>({...job,status:++reads===1?'running':'complete',revision:reads}));
 await h.client.restore(owner,{persist:()=>scopes.push(structuredClone(owner.buyerResearchJob.personIds))});
 assert.deepEqual(scopes,[['anna'],['anna']]);assert.ok(h.calls.every(c=>c.method==='GET'));
});
test('one-person Recheck cannot reuse a broader selected-person job',async()=>{
 const owner=candidate();owner.people.push(person('bob'));const old={...snapshot(owner),input:{scope:'selected_buyers',personIds:['anna','bob']}};
 const h=harness(call=>call.method==='POST'?{...snapshot(owner),id:'new-selected',input:{scope:'selected_buyers',personIds:['anna']}}:old);
 await h.client.research(owner,{personIds:['anna'],force:true});const post=h.calls.find(c=>c.method==='POST');assert.ok(post);assert.deepEqual(post.body.personIds,['anna']);assert.equal(post.body.paidResearch,false);assert.deepEqual(owner.buyerResearchJob.personIds,['anna']);
});


test('selected checkpoint cannot replace shared role context or other buyers research review',async()=>{
 const owner=candidate();owner.people.push(person('bob'));owner.buyerDiscovery={opportunityRoles:['COO'],researchIncomplete:false};owner.publicResearch={aiReview:{status:'complete',reviewedPersonIds:['anna','bob']},buyerAgent:{people:[{personId:'bob'}]},conflicts:[]};
 const before=structuredClone(owner.people[1]),shared=structuredClone(owner.buyerDiscovery),review=structuredClone(owner.publicResearch.aiReview);
 const job=snapshot(owner);job.input={scope:'selected_buyers',personIds:['anna']};job.candidate.buyerDiscovery={opportunityRoles:['Other']};job.candidate.publicResearch={aiReview:{reviewedPersonIds:['anna']},buyerAgent:{people:[]},conflicts:['unrelated']};job.candidate.people[1].name='Wrong';
 const h=harness(()=>job);await h.client.restore(owner);assert.deepEqual(owner.people[1],before);assert.deepEqual(owner.buyerDiscovery,shared);assert.deepEqual(owner.publicResearch.aiReview,review);assert.deepEqual(owner.publicResearch.conflicts,[]);
});

test('a selected click waits for another server-owned buyer job without replacing or applying it',async()=>{
 const owner=candidate();owner.people.push(person('bob'));const before=structuredClone(owner.people[0]);let reads=0;
 const other={...snapshot(owner),input:{scope:'selected_buyers',personIds:['anna']}};other.candidate.people[0].name='Must not apply';
 const h=harness(call=>call.method==='GET'?{...other,status:++reads<3?'running':'complete'}:{...snapshot(owner),input:{scope:'selected_buyers',personIds:['bob']}});
 await h.client.research(owner,{personIds:['bob'],force:true});assert.equal(reads,3);assert.equal(h.calls.filter(c=>c.method==='POST').length,1);assert.deepEqual(h.calls.at(-1).body.personIds,['bob']);assert.deepEqual(owner.people[0],before);
});

test('button busy state reflects a live scoped observer, not persisted loading flags',async()=>{
 const owner=candidate();owner.peopleStatus='loading';let finish;const h=harness(()=>new Promise(resolve=>finish=resolve));
 assert.equal(h.client.isObserving(owner),false);const pending=h.client.restore(owner);assert.equal(h.client.isObserving(owner),true);assert.equal(h.client.isObserving({...owner}),false);h.bridge.workspace.id='other';assert.equal(h.client.isObserving(owner),false);h.bridge.workspace.id='workspace-1';finish(snapshot(owner));await pending;assert.equal(h.client.isObserving(owner),false);
});
test('a failed status request releases the observable busy state for retry',async()=>{
 const owner=candidate(),h=harness(()=>{throw Error('offline');});const pending=h.client.research(owner);assert.equal(h.client.isObserving(owner),true);await assert.rejects(pending,/offline/);assert.equal(h.client.isObserving(owner),false);
});

test('explicit Resume keeps the saved paid intent and scoped job instead of replacing it with a free run',async()=>{
 const owner=candidate(),job={...snapshot(owner,'needs_review',7),resumePhase:'contacts',input:{scope:'all_buyers',paidResearch:true}};
 const h=harness(call=>call.method==='GET'?job:{...job,revision:8});
 await h.client.resume(owner,{profile:{decisionMakers:'COO'}});
 const writes=h.calls.filter(c=>c.method==='POST');assert.equal(writes.length,1);assert.deepEqual(writes[0].body,{action:'resume',jobId:'job-1',expectedRevision:7});assert.equal(owner.people[0].id,'anna');
});
test('a reloaded durable job retains real stage evidence and can be stopped without a Task Centre id',async()=>{
 const owner=candidate(),job={...snapshot(owner,'running',7),progress:{stages:{official:true,dossier:false,identities:true,contacts:false,review:false},completed:49,timing:{runWindow:{deadlineAt:new Date(Date.now()+60000).toISOString()}}}};
 let applied;const gate=new Promise(r=>applied=r),h=harness(call=>call.method==='POST'?{...job,status:'canceled',revision:8}:job);
 const work=h.client.restore(owner,{onProgress:()=>applied()}).catch(e=>{assert.equal(e.name,'AbortError');});await gate;
 assert.equal(owner.buyerResearchProgress.stages.dossier,false);assert.equal(owner.buyerResearchProgress.taskId,undefined);
 await h.client.cancel(owner);await work;
 assert.equal(owner.buyerResearchJob.status,'canceled');assert.equal(h.calls.filter(c=>c.method==='POST').length,1);assert.equal(h.calls.find(c=>c.method==='POST').body.action,'cancel');
});

test('validated matching progress clears an obsolete start error without changing the saved role choice',async()=>{
 const owner=candidate();owner.buyerDiscovery={lastError:{name:'BUYER_JOB_ROLES_MISMATCH',phase:'start',message:'Earlier start did not match'}};const job=snapshot(owner,'complete',3),h=harness(()=>job);await h.client.restore(owner,{profile:{decisionMakers:'COO'}});assert.equal(owner.buyerDiscovery.lastError,undefined);assert.equal(owner.buyerRoles,'COO');
});

test('a matching job needing evidence review clears a false start error while retaining its incomplete state',async()=>{
 const owner=candidate();owner.buyerDiscovery={lastError:{phase:'start',message:'Could not start'}};const h=harness(()=>snapshot(owner,'needs_review',3));await h.client.restore(owner,{profile:{decisionMakers:'COO'}});assert.equal(owner.buyerDiscovery.lastError,undefined);assert.equal(owner.buyerDiscovery.researchIncomplete,true);assert.equal(owner.buyerResearchJob.status,'needs_review');
});

test('Resume leaves a replacement job and a different buyer committee untouched',async()=>{
 const owner=candidate();owner.buyerResearchJob={id:'job-1',status:'needs_review'};
 const job=snapshot(owner,'needs_review',7);
 for(const [saved,error] of [
  [{...job,id:'replacement'},/replaced/],
  [{...job,input:{roles:['Engineering lead']}},/different buyer roles/],
  [{...job,input:{personIds:['anna']}},/selected buyers have changed/],
 ]){
  const h=harness(()=>saved);
  await assert.rejects(h.client.resume(owner,{profile:{decisionMakers:'COO'}}),error);
  assert.deepEqual(h.calls.map(call=>call.method),['GET']);
 }
});
test('the progress the page keeps carries the credit count the server sent, and none when it sent none',async()=>{
 const owner=candidate(),credits={used:258,reported:240,unreported:18,requests:41,unreportedRequests:1,expected:200,aboveExpected:true,total:258};
 const withCount=harness(()=>({...snapshot(owner,'needs_review',3),progress:{completed:1,total:1,label:'Public source checks',credits}}));
 await withCount.client.restore(owner,{profile:{decisionMakers:'COO'}});
 assert.deepEqual(owner.buyerResearchProgress.credits,credits);
 const other=candidate(),without=harness(()=>snapshot(other,'needs_review',3));
 await without.client.restore(other,{profile:{decisionMakers:'COO'}});
 assert.equal(other.buyerResearchProgress.credits,null);
});

// L59 (23 Nov 2026): one status read of a running job was answered by the proxy with the plain text "LeadIntel backend
// unavailable"; the page showed the parser's message, stopped asking and marked the company as failed while the job ran on.
// A status read that was not answered is asked again at the next turn; a refusal stays visible at once (the test above).
function statusHarness(poll,options={}){
 const calls=[],owner=candidate(),bridge={workspace:{id:'workspace-1'},session:{authenticated:true,user:{id:'user-1'}},conflict:false};
 const running=revision=>({...snapshot(owner,'running',revision)}),done=revision=>snapshot(owner,'complete',revision);
 const readable=job=>({ok:true,status:200,json:async()=>({job})});
 const unreadable=(status=502,text='LeadIntel backend unavailable')=>({ok:status>=200&&status<300,status,json:async()=>JSON.parse(text)});
 const client=createClient({getBridge:()=>bridge,pollMs:2,requestTimeoutMs:60,fetchImpl:async(url,init)=>{
  const call={url,method:init.method,job:/job_id=/.test(url),signal:init.signal,at:Date.now()};calls.push(call);
  if(init.method==='POST')return options.post?options.post({readable,unreadable,running}):readable(running(1));
  if(!call.job)return readable(null);
  return poll(calls.filter(c=>c.job).length,{readable,unreadable,running,done,call});
 },...options.client});
 return {client,owner,calls,pollCalls:()=>calls.filter(c=>c.job),polls:()=>calls.filter(c=>c.job).length,posts:()=>calls.filter(c=>c.method==='POST').length};
}
const watch=h=>h.client.research(h.owner,{profile:{decisionMakers:'COO'}});
test('a status read answered by a gateway with plain text is asked again and the research is followed to its end',async()=>{
 for(const status of [502,503,504]){
  const h=statusHarness((n,t)=>n===2?t.unreadable(status):n<4?t.readable(t.running(n+1)):t.readable(t.done(9)));
  const job=await watch(h);assert.equal(job.status,'complete',String(status));assert.equal(h.polls(),4);assert.equal(h.posts(),1);assert.equal(h.owner.buyerResearchProgress.connection,'connected');
 }
});
test('a status read that never reaches the server, gets no answer in time or is cut off is asked again',async()=>{
 const offline=statusHarness((n,t)=>{if(n===1)throw new TypeError('Failed to fetch');return t.readable(t.done(5));});
 assert.equal((await watch(offline)).status,'complete');assert.equal(offline.polls(),2);assert.equal(offline.posts(),1);
 const silent=statusHarness((n,t)=>n===1?new Promise(()=>{}):t.readable(t.done(5)));
 assert.equal((await watch(silent)).status,'complete');assert.equal(silent.polls(),2);assert.equal(silent.posts(),1);
 const cut=statusHarness((n,t)=>n===1?t.unreadable(200,'{"job":{"id":"job-1","sta'):n===2?{ok:true,status:200,json:async()=>null}:t.readable(t.done(5)));
 assert.equal((await watch(cut)).status,'complete');assert.equal(cut.polls(),3);assert.equal(cut.posts(),1);
});
test('an unanswered status read waits a whole turn before it is asked again',async()=>{
 const h=statusHarness((n,t)=>n<=3?t.unreadable():t.readable(t.done(9)),{client:{pollMs:40}});
 assert.equal((await watch(h)).status,'complete');const at=h.pollCalls().map(c=>c.at);assert.equal(at.length,4);
 for(let i=1;i<at.length;i++)assert.ok(at[i]-at[i-1]>=35,`turn ${i} came after ${at[i]-at[i-1]} ms`);
});
test('status reads that stay unanswered end the watching with the way out, and never start or resume anything',async()=>{
 const h=statusHarness((n,t)=>t.unreadable(),{client:{statusReadAttempts:4}});
 await assert.rejects(watch(h),error=>{
  assert.match(error.message,/may still be running/);assert.match(error.message,/Check research status/);assert.doesNotMatch(error.message,/Unexpected token|JSON|continues/);assert.equal(error.code,'BUYER_STATUS_UNAVAILABLE');return true;});
 assert.equal(h.polls(),4);assert.equal(h.posts(),1);assert.equal(h.client.isObserving(h.owner),false);
});
test('a readable status answer starts the count of unanswered ones again',async()=>{
 const h=statusHarness((n,t)=>n%2?t.unreadable():n<8?t.readable(t.running(n)):t.readable(t.done(20)),{client:{statusReadAttempts:2}});
 assert.equal((await watch(h)).status,'complete');assert.equal(h.polls(),8);
});
test('a refusal during the watching is shown at once and is not asked again, whatever form it comes in',async()=>{
 const answered=statusHarness(()=>({ok:false,status:503,json:async()=>({error:'Read unavailable'})}));
 await assert.rejects(watch(answered),/Read unavailable/);assert.equal(answered.polls(),1);
 // A sign-in page, a missing route or a rate limit answered as a page instead of as data. Only the statuses named
 // in statusReadMissed are asked again; any other status is a refusal, listed here or not.
 for(const status of [400,401,403,404,408,429,500,501]){
  const h=statusHarness((n,t)=>t.unreadable(status,'<!doctype html><title>Sign in</title>'));
  await assert.rejects(watch(h),error=>{assert.equal(error.code,'BUYER_ANSWER_UNREADABLE');assert.equal(error.status,status);assert.match(error.message,/could not be read/);return true;});assert.equal(h.polls(),1,String(status));
 }
 // An empty body is not an answer either, and with a refusal's status it is a refusal.
 const empty=statusHarness(()=>({ok:false,status:401,json:async()=>null}));
 await assert.rejects(watch(empty),error=>{assert.equal(error.code,'BUYER_ANSWER_UNREADABLE');assert.equal(error.status,401);return true;});assert.equal(empty.polls(),1);
 // The page's own guard refuses before any request is made (customer/account-cache.js): not a failure of the network.
 const guard=statusHarness(()=>{throw new Error('Workspace is not verified for this tab.');});
 await assert.rejects(watch(guard),/not verified for this tab/);assert.equal(guard.polls(),1);
 const account=statusHarness(()=>{throw Object.assign(new TypeError('Account changed'),{code:'account_context_changed'});});
 await assert.rejects(watch(account),/Account changed/);assert.equal(account.polls(),1);
});
test('the first status read is asked once, and an unreadable answer to it is said in words that hold without a job',async()=>{
 const owner=candidate(),bridge={workspace:{id:'w'},session:{authenticated:true}};let calls=0;
 const client=createClient({getBridge:()=>bridge,fetchImpl:async()=>{calls++;return {ok:false,status:502,json:async()=>JSON.parse('LeadIntel backend unavailable')};}});
 await assert.rejects(client.restore(owner),error=>{assert.match(error.message,/could not be read/);assert.match(error.message,/Reopen the company/);assert.doesNotMatch(error.message,/Unexpected token|JSON|Check research status/);assert.equal(error.code,'BUYER_ANSWER_UNREADABLE');assert.equal(error.status,502);return true;});
 assert.equal(calls,1);
});
test('an unreadable answer to a start is said in words and the start is never sent again',async()=>{
 const h=statusHarness(()=>{throw Error('no status read may follow a start that was not confirmed');},{post:t=>t.unreadable(502)});
 await assert.rejects(watch(h),error=>{assert.equal(error.code,'BUYER_ANSWER_UNREADABLE');assert.doesNotMatch(error.message,/Unexpected token|JSON/);return true;});
 assert.equal(h.posts(),1);assert.equal(h.polls(),0);
});
test('leaving while status reads are unanswered stops the asking at once',async()=>{
 const stop=new AbortController();const h=statusHarness((n,t)=>{if(n===2)stop.abort();return t.unreadable();},{client:{statusReadAttempts:50}});
 await assert.rejects(h.client.research(h.owner,{profile:{decisionMakers:'COO'},signal:stop.signal}),{name:'AbortError'});
 const seen=h.polls();await new Promise(resolve=>setTimeout(resolve,30));assert.equal(h.polls(),seen);assert.ok(seen<=3);
});

test('an updated full roster admits the newly ranked person and retains displaced research',async()=>{
 const D=require('../discovery-engine.js'),previous=globalThis.LeadIntelDiscovery;
 globalThis.LeadIntelDiscovery=D;
 try{
  const owner=candidate();owner.people=Array.from({length:10},(_,i)=>({...person('p'+i),name:'Buyer '+String.fromCharCode(65+i)+'lson'}));
  const job=snapshot(owner);job.input={scope:'all_buyers',fullResearch:true};job.candidate.people[9]={...person('new'),name:'Nora Berg'};
  const h=harness(()=>job);await h.client.restore(owner,{profile:{decisionMakers:'COO'}});
  assert.equal(owner.people.length,10);assert.ok(owner.people.some(p=>p.id==='new'));assert.ok(owner.buyerDiscovery.pool.some(p=>p.id==='p9'));
 }finally{globalThis.LeadIntelDiscovery=previous;}
});

// Reopening a page re-reads every saved run (boot restore). A finished run the
// workspace already merged at this exact id/revision/status must not merge,
// redraw or save again: repeating that per run froze page boot (~46 s live).
test('reopening a page does not re-merge or re-persist a finished run the workspace already holds',async()=>{
 const owner=candidate();
 const job=snapshot(owner,'complete',4);job.createdAt='2026-12-10T10:00:00.000Z';
 job.candidate.people[0].publicNameUrl='https://example.com/en/about-us/';
 owner.people[0].publicNameUrl='https://example.com/om-os/';
 owner.buyerResearchJob={id:'job-1',revision:4,status:'complete',startedAt:'2026-12-10T10:00:00.000Z'};
 const persisted=[],h=harness(()=>job);
 const result=await h.client.restore(owner,{profile:{decisionMakers:'COO'},persist:(_o,_j,detail)=>persisted.push(detail)});
 assert.equal(result.status,'complete');
 assert.deepEqual(persisted.map(d=>d?.unchanged),[true]);
 assert.equal(owner.people[0].publicNameUrl,'https://example.com/om-os/','an already-merged revision must not overwrite the local identity source');
 assert.equal(owner.buyerResearchJob.startedAt,'2026-12-10T10:00:00.000Z');
});
test('a newer server revision than the workspace holds still merges on reopen',async()=>{
 const owner=candidate();
 const job=snapshot(owner,'complete',5);job.candidate.people[0].publicPhone='+371 23456789';
 owner.buyerResearchJob={id:'job-1',revision:4,status:'complete',startedAt:'2026-12-10T10:00:00.000Z'};
 const persisted=[],h=harness(()=>job);
 await h.client.restore(owner,{profile:{decisionMakers:'COO'},persist:(_o,_j,detail)=>persisted.push(detail)});
 assert.equal(persisted[0]?.unchanged,false);
 assert.equal(owner.people[0].publicPhone,'+371 23456789');
});
test('a running job always refreshes even when the stored reference matches its revision',async()=>{
 const owner=candidate();let reads=0;
 owner.buyerResearchJob={id:'job-1',revision:1,status:'running',startedAt:'2026-12-10T10:00:00.000Z'};
 const persisted=[],h=harness(()=>({...snapshot(owner,'running',1),status:++reads===1?'running':'complete',revision:reads}));
 const result=await h.client.restore(owner,{profile:{decisionMakers:'COO'},persist:(_o,_j,detail)=>persisted.push(detail)});
 assert.equal(result.status,'complete');
 assert.equal(persisted[0]?.unchanged,false,'an active job must keep refreshing its live progress');
});
test('a reload after a restored finished run is a fixed point: loading keeps the run and saves nothing',async()=>{
 // Live 15 Dec: loading stripped the finished-run reference and the person fields Find buyers
 // writes (roleSourceQuote, companyChannels). CRM hydration saved the stripped copy, the restore
 // merged the run again (new assessment clock) and saved it back: a save on every page load.
 const D=require('../discovery-engine.js');
 const owner={...candidate(),crmId:'crm-1',company:'Example',domain:'example.com',website:'https://example.com/',peopleStatus:'complete',evidence:[]};
 owner.people=[{id:'anna',name:'Anna Buyer',publicName:'Anna Buyer',title:'COO',organization:'Example',publicNameUrl:'https://example.com/team',identitySource:'public',identityStatus:'confirmed',nameVerification:'confirmed',companyContactSource:'official_staff'}];
 const server=snapshot(owner,'needs_review');
 server.candidate.people[0].roleSourceQuote='Anna Buyer is COO of Example.';
 server.candidate.people[0].companyChannels=[{kind:'email',value:'sales@example.com',url:'https://example.com/team',status:'published_listing',type:'company_channel',purpose:'company_contact',sourceKind:'official_page',emailDomain:'example.com',quote:'sales@example.com'}];
 const first=uiHarness(owner,()=>structuredClone(server));
 await first.ctx.runDurableBuyerResearch(owner,{restore:true});first.flushTimers();
 assert.equal(first.saves,1);assert.equal(owner.buyerResearchJob.status,'needs_review');
 // What the browser stores, then what a reload reads back from it.
 const stored=JSON.stringify({selectedProspects:[owner]});
 const loaded=D.normalizeDiscoveryState(JSON.parse(stored)),reloaded=loaded.selectedProspects[0];
 assert.equal(reloaded.buyerResearchJob?.id,'job-1');
 assert.equal(reloaded.people[0].roleSourceQuote,'Anna Buyer is COO of Example.');
 assert.deepEqual(reloaded.people[0].companyChannels,server.candidate.people[0].companyChannels);
 // Loading twice changes nothing, so CRM hydration's save on load writes nothing.
 const once=JSON.stringify(loaded);assert.equal(JSON.stringify(D.normalizeDiscoveryState(JSON.parse(once))),once);
 const second=uiHarness(reloaded,()=>structuredClone(server));
 await second.ctx.runDurableBuyerResearch(reloaded,{restore:true});second.flushTimers();
 assert.equal(second.saves,0);assert.equal(JSON.stringify({...loaded,selectedProspects:[reloaded]}),once);
});
// 24 Dec, edgars-latvia: every page load wrote the 6.1 MB Companies section twice and uploaded once
// with no edit, and "Build company list" waited 25-40 s for that upload. The reopen read asks by
// company, and the real route flags every such answer retainedEvidenceRecovered (it says the server
// merged earlier runs in, not that anything changed). The tests above answer without the flag, which
// is how the 15 Dec skip passed here and never worked live.
test('a reopen read flagged as recovered merges once, then the same result is left alone on every later load',async()=>{
 const D=require('../discovery-engine.js');
 const owner={...candidate(),peopleStatus:'complete',evidence:[]};
 owner.buyerResearchJob={id:'job-1',revision:4,status:'needs_review',startedAt:'2026-12-10T10:00:00.000Z'};
 const server=()=>{const job=snapshot(candidate(),'needs_review',4);job.createdAt='2026-12-10T10:00:00.000Z';job.updatedAt='2026-12-10T10:30:00.000Z';job.retainedEvidenceRecovered=true;job.candidate.people[0].publicPhone='+371 23456789';return job;};
 const first=[],h=harness(server);
 await h.client.restore(owner,{profile:{decisionMakers:'COO'},persist:(_o,_j,detail)=>first.push(detail)});
 assert.equal(first[0]?.unchanged,false,'a result this company has never merged is merged');
 assert.equal(owner.people[0].publicPhone,'+371 23456789');
 assert.match(owner.buyerResearchJob.resultKey,/^[0-9a-z]+-[0-9a-z]+-[0-9a-z]+$/);
 // What the browser stores, and what the next page load reads back from it.
 const reloaded=D.normalizeDiscoveryState(JSON.parse(JSON.stringify({selectedProspects:[owner]}))).selectedProspects[0];
 assert.equal(reloaded.buyerResearchJob.resultKey,owner.buyerResearchJob.resultKey,'loading keeps the key');
 reloaded.people[0].publicPhone='+371 99999999';
 const second=[],again=harness(server);
 await again.client.restore(reloaded,{profile:{decisionMakers:'COO'},persist:(_o,_j,detail)=>second.push(detail)});
 assert.deepEqual(second.map(d=>d?.unchanged),[true],'the same recovered result is not merged again');
 assert.equal(reloaded.people[0].publicPhone,'+371 99999999','and it does not overwrite what the workspace holds');
 assert.equal(reloaded.buyerResearchJob.resultKey,owner.buyerResearchJob.resultKey);
});
test('a recovered result that differs at the same revision still merges on reopen',async()=>{
 const owner={...candidate(),peopleStatus:'complete'};
 const server=phone=>()=>{const job=snapshot(candidate(),'needs_review',4);job.retainedEvidenceRecovered=true;job.candidate.people[0].publicPhone=phone;return job;};
 await harness(server('+371 23456789')).client.restore(owner,{profile:{decisionMakers:'COO'}});
 const key=owner.buyerResearchJob.resultKey,persisted=[];delete owner.people[0].publicPhone;
 // An earlier run's evidence reached the server answer later: same run, same revision, new content.
 await harness(server('+371 55555555')).client.restore(owner,{profile:{decisionMakers:'COO'},persist:(_o,_j,detail)=>persisted.push(detail)});
 assert.equal(persisted[0]?.unchanged,false);assert.equal(owner.people[0].publicPhone,'+371 55555555');assert.notEqual(owner.buyerResearchJob.resultKey,key);
});
// 24 Dec, edgars-latvia, after the key went live: the server assesses each person again at every read, so two
// reads of one run a second apart differed only in the clocks of those assessments. Three companies got a new
// key each time and the page still saved on every load.
test('the moment the server read the run is not a new result, a changed assessment is',async()=>{
 const owner={...candidate(),peopleStatus:'complete'};
 const server=(at,status='supported')=>()=>{const job=snapshot(candidate(),'needs_review',4);job.retainedEvidenceRecovered=true;
  Object.assign(job.candidate.people[0],{buyerQualification:{version:4,eligible:true,total:80,assessedAt:at},roleReview:{version:1,status,reason:'Named role',checkedAt:at,sources:[]}});return job;};
 const read=async answer=>{const seen=[];await harness(answer).client.restore(owner,{profile:{decisionMakers:'COO'},persist:(_o,_j,detail)=>seen.push(detail?.unchanged)});return seen;};
 assert.deepEqual(await read(server('2026-12-24T12:27:00.000Z')),[false]);
 assert.deepEqual(await read(server('2026-12-24T12:27:01.000Z')),[true],'only the reading clock moved');
 assert.deepEqual(await read(server('2026-12-24T12:27:02.000Z','unconfirmed')),[false],'a different review is merged');
});
test('seven finished runs flagged as recovered reopen with no Companies save once they are merged',async()=>{
 const owners=Array.from({length:7},(_,i)=>({...candidate(),company:'Example '+i,domain:'example'+i+'.com',website:'https://example'+i+'.com/',peopleStatus:'complete'}));
 const server=call=>{const domain=new URL(call.url).searchParams.get('domain'),owner=owners.find(row=>row.domain===domain),job=snapshot(candidate(),'needs_review',3);Object.assign(job,{id:'job-'+domain,domain,retainedEvidenceRecovered:true,updatedAt:'2026-12-10T10:30:00.000Z',createdAt:'2026-12-10T10:00:00.000Z'});job.candidate={...job.candidate,company:owner.company,domain,website:owner.website};return job;};
 const first=uiHarness(owners[0],server);first.ctx.discovery.selectedProspects=owners;
 await Promise.all(owners.map(owner=>first.ctx.runDurableBuyerResearch(owner,{restore:true})));first.flushTimers();
 assert.equal(first.saves,1,'the first reopen merges them with one shared save');
 const second=uiHarness(owners[0],server);second.ctx.discovery.selectedProspects=owners;
 await Promise.all(owners.map(owner=>second.ctx.runDurableBuyerResearch(owner,{restore:true})));second.flushTimers();
 assert.equal(second.saves,0,'a later reopen saves nothing');
});
test('loading never keeps a running Find buyers reference, so a crashed run cannot hold the company busy',()=>{
 const D=require('../discovery-engine.js');
 const row={...candidate(),evidence:[],buyerResearchJob:{id:'job-9',revision:2,status:'running'},buyerResearchProgress:{phase:'people'}};
 const out=D.normalizeDiscoveryState({selectedProspects:[row],pipeline:[{...row,stage:'Discovered'}]});
 assert.equal(out.selectedProspects[0].buyerResearchJob,undefined);assert.equal(out.selectedProspects[0].buyerResearchProgress,undefined);
 assert.equal(out.pipeline[0].buyerResearchJob,undefined);
});

test('reopen automatically retries a timed-out first read without buying, restarting or duplicating saved evidence',async()=>{
 const owner=candidate(),job=snapshot(owner,'complete',8),lost=new Promise(()=>{});
 job.candidate.people[0].publicPhone='+371 23456789';
 let saves=0;
 const h=harness((call,n)=>n===1?lost:job,{requestTimeoutMs:15});
 const pending=h.client.restore(owner,{persist:()=>saves++});
 const concurrent=h.client.restore(owner);
 owner.people[0].localNote='keep';
 const results=await Promise.all([pending,concurrent]);
 assert.equal(results[0].id,job.id);assert.equal(results[1].revision,8);
 assert.deepEqual(h.calls.map(c=>c.method),['GET','GET']);
 assert.ok(h.calls[0].signal.aborted);assert.equal(h.calls[0].url,h.calls[1].url);
 assert.equal(saves,1);assert.equal(owner.people[0].publicPhone,'+371 23456789');
 assert.equal(owner.people[0].localNote,'keep');assert.equal(h.client.isObserving(owner),false);
});
test('reopen stops after two timed-out reads, releases busy state and preserves the exact saved buyer',async()=>{
 const owner=candidate(),before=structuredClone(owner),h=harness(()=>new Promise(()=>{}),{requestTimeoutMs:10});
 await assert.rejects(h.client.restore(owner),{code:'BUYER_JOB_REQUEST_TIMEOUT'});
 assert.equal(h.calls.length,2);assert.equal(h.client.isObserving(owner),false);assert.deepEqual(owner,before);
});
test('reopen cancels before another request if user, company or signal changes during recovery',async()=>{
 for(const mode of ['user','company','abort']){
  const owner=candidate(),stop=new AbortController();
  const h=harness(call=>new Promise(()=>call.signal.addEventListener('abort',()=>{
   if(mode==='abort')stop.abort();
   if(mode==='user')h.bridge.session.user.id='other';
   if(mode==='company')owner.domain='other.example';
  })),{requestTimeoutMs:10});
  await assert.rejects(h.client.restore(owner,{signal:stop.signal}),{name:'AbortError'});
  assert.equal(h.calls.length,1);
 }
});
test('reopen retry never repeats a write or an explicit start preflight, or retries a refusal',async()=>{
 for(const mode of ['refused','start','write']){
  const owner=candidate(),h=harness(call=>{
   if(mode==='refused')throw Object.assign(Error('forbidden'),{status:403,code:'BUYER_JOB_REQUEST_TIMEOUT'});
   if(mode==='write'&&call.method==='GET')return null;
   return new Promise(()=>{});
  },{requestTimeoutMs:10});
  await assert.rejects(mode==='refused'?h.client.restore(owner):h.client.research(owner));
  assert.deepEqual(h.calls.map(v=>v.method),mode==='write'?['GET','POST']:['GET']);
 }
});

test('startup checks seven saved companies with one redraw, including unchanged and absent jobs',async()=>{
 const rows=Array.from({length:7},(_,i)=>({...candidate(),domain:'row'+i+'.example',company:'Row '+i}));
 const jobs=rows.map((row,i)=>i===6?null:{...snapshot(row,'complete',5),id:'saved-'+i});
 for(let i=0;i<5;i++)rows[i].buyerResearchJob={id:jobs[i].id,status:'complete',revision:5};
 jobs[5].candidate.people[0].publicPhone='+371 12345678';
 const h=uiHarness(rows[0],call=>jobs[rows.findIndex(r=>call.url.includes(r.domain))]);
 h.state.selectedProspects=rows;
 h.ctx.scheduleSavedBuyerPublicChecks();h.ctx.scheduleSavedBuyerPublicChecks();
 await tick();h.flushTimers();
 assert.equal(h.calls.length,7);assert.ok(h.calls.every(c=>c.method==='GET'));
 assert.equal(rows[5].people[0].publicPhone,'+371 12345678');
 assert.equal(h.saves,1);assert.equal(h.renders,1);
});
test('a late read from a different account cannot redraw or save the startup batch',async()=>{
 const owner=candidate(),h=uiHarness(owner,()=>snapshot(owner));h.ctx.scheduleSavedBuyerPublicChecks();
 h.bridge.session.user.id='other';await tick();h.flushTimers();
 assert.equal(h.saves,0);assert.equal(h.renders,0);
});
test('a slow saved job cannot block its neighbours or publish a stale render after an account switch',async()=>{
 const one=candidate(),two={...candidate(),domain:'slow.example'};
 let resume;const delayed=new Promise(resolve=>{resume=resolve;});
 const h=uiHarness(one,call=>call.url.includes(two.domain)?delayed:snapshot(one));
 h.state.selectedProspects.push(two);h.ctx.scheduleSavedBuyerPublicChecks();await tick();
 h.flushTimers();assert.equal(h.renders,1);assert.equal(h.saves,1);
 assert.equal(one.buyerResearchJob.status,'complete');assert.equal(two.buyerResearchJob,undefined);
 h.bridge.workspace.id='different';resume(snapshot(two));await tick();h.flushTimers();
 assert.equal(h.renders,1);assert.equal(h.saves,1);assert.equal(two.buyerResearchJob,undefined);
});
test('staggered absent and already merged reads leave a reopened buyer card alone',async()=>{
 const rows=Array.from({length:6},(_,i)=>({...candidate(),domain:'slow'+i+'.example'}));
 const resolvers=[],h=uiHarness(rows[0],()=>new Promise(resolve=>resolvers.push(resolve)));
 for(const row of rows)row.buyerResearchJob={id:'job-1',revision:4,status:'complete'};
 h.state.selectedProspects=rows;h.ctx.scheduleSavedBuyerPublicChecks();await tick();
 for(const [i,release] of resolvers.entries()){
  release(i%2?snapshot(rows[i],'complete',4):null);await tick();h.flushTimers();
 }
 assert.equal(h.calls.length,6);assert.ok(h.calls.every(c=>c.method==='GET'));
 assert.equal(h.saves,0);assert.equal(h.renders,0);
});
test('a queued restore save cannot write into another workspace',async()=>{
 const owner=candidate(),h=uiHarness(owner,()=>snapshot(owner));h.ctx.scheduleSavedBuyerPublicChecks();
 await tick();assert.equal(h.renders,1);assert.equal(h.saves,0);
 h.bridge.workspace.id='different';h.flushTimers();assert.equal(h.saves,0);
});
test('a passive startup read only shows busy controls once live research is observed',async()=>{
 const owner=candidate(),running=snapshot(owner,'running',1);
 let start,finish,observed;
 const first=new Promise(resolve=>start=resolve),last=new Promise(resolve=>finish=resolve),live=new Promise(resolve=>observed=resolve);
 const h=harness(()=>h.calls.length===1?first:last);
 const busy=()=>h.client.isObserving(owner,{includePendingRestore:false});
 const read=h.client.restore(owner,{backgroundCheck:true,onProgress:observed});
 assert.equal(h.client.isObserving(owner),true);assert.equal(busy(),false);
 start(running);await live;assert.equal(busy(),true);
 finish(snapshot(owner,'complete',2));await read;
 assert.equal(busy(),false);assert.ok(h.calls.every(c=>c.method==='GET'));
});
test('a retained buyer missing from a merged revision still repairs, redraws and saves once',async()=>{
 const owner=candidate(),job=snapshot(owner,'complete',4);
 owner.buyerResearchJob={id:job.id,revision:4,status:'complete'};
 owner.people[0].localNote='keep';job.savedBuyerRoster=[person(),person('bob')];
 const h=uiHarness(owner,()=>job);h.ctx.scheduleSavedBuyerPublicChecks();await tick();h.flushTimers();
 assert.deepEqual(owner.people.map(p=>p.id),['anna','bob']);assert.equal(owner.people[0].localNote,'keep');
 assert.equal(h.saves,1);assert.equal(h.renders,1);assert.equal(h.calls[0].method,'GET');
});
