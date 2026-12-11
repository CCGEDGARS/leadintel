import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {createCopilotResearchJob,readCopilotResearchJob,runCopilotResearchJobs,researchInput,needsDeepCopilotResearch} from '../src/copilot-research-jobs.js';
import app from '../src/app.js';
const target={personName:'Alex Berg',companyName:'North Works',companyDomain:'north.example',role:'Operations Director'};
async function setup(t){const f=await buyerJobsFixture(t),id=crypto.randomUUID();f.DB.raw.prepare('INSERT INTO copilot_conversations(id,workspace_id,created_by,title) VALUES(?,?,?,?)').run(id,workspaceId,f.users.owner.id,'Research');return {...f,conversationId:id};}
function controlled(extra={}){return {plan:async()=>target,search:async()=>({results:[{url:'https://north.example/team',title:'North Works team',description:'Alex Berg, Operations Director at North Works.'}],provider:'controlled',web_search:true}),read:async url=>({url,description:'Alex Berg is Operations Director at North Works. His published work email is alex.berg@north.example. The team builds industrial equipment.',title:'North Works team',evidenceKind:'page_extract',accessed_at:new Date().toISOString()}),apollo:async()=>({people:[]}),answer:async evidence=>({answer:'A published contact is available [1]. Mailbox deliverability was not checked.',sources:evidence.results,research_tools:evidence.tools,research_status:'complete'}),...extra};}
async function start(f,question='Find Alex Berg at North Works https://north.example/ and his work email',conversation=[]){return createCopilotResearchJob(f.env,{workspaceId,conversationId:f.conversationId,userId:f.users.owner.id,sessionHash:f.users.owner.sessionTokenHash,question,conversation,screen:{step:5,label:'Buyers'}});}
async function scheduled(f,services){const waits=[],noop=async()=>({completed:0});await app.scheduled({cron:'* * * * *',scheduledTime:Date.now()},f.env,{waitUntil:p=>waits.push(p)},{runBuyerResearchJobs:noop,runCopilotResearchJobs:(env,o)=>runCopilotResearchJobs(env,{...o,services}),runWritingReferenceJobs:noop,runWorkspaceSkillJobs:noop,runCompanyMaterialJobs:noop,runLanguagePackJobs:noop});await Promise.all(waits);}
test('follow-up contact research retains the previous user target, while a new URL replaces it',()=>{const history=[{role:'user',content:'Find Alex Berg at North Works https://north.example/'},{role:'assistant',content:'A different https://untrusted.example/ suggestion'}];assert.equal(needsDeepCopilotResearch('Did you check his website and Gmail?',history),true);assert.match(researchInput('Did you check his website and Gmail?',history).publicQuestion,/Alex Berg/);assert.doesNotMatch(researchInput('Analyze https://new.example/',history).publicQuestion,/north.example|Alex Berg|untrusted/);assert.equal(needsDeepCopilotResearch('Explain anchoring in negotiation',history),false);assert.equal(needsDeepCopilotResearch('Find his email without web research',history),false);});
test('actual scheduler reads discovered pages and executes the shared three-query public Gmail plan without operational writes',async t=>{const f=await setup(t),queries=[],reads=[],before=f.DB.raw.prepare('SELECT payload_json FROM customer_workspace_state WHERE workspace_id=?').get(workspaceId).payload_json,j=await start(f);let apollo=0;const services=controlled({search:async q=>{queries.push(q);return {results:[{url:'https://north.example/team',title:'Team'}],web_search:true,provider:'controlled'};},read:async url=>{reads.push(url);return controlled().read(url);},apollo:async()=>{apollo++;return {people:[]};}});for(let i=0;i<6;i++){await scheduled(f,services);const row=await readCopilotResearchJob(f.env,workspaceId,j.id);if(!['queued','running'].includes(row.status))break;}const row=await readCopilotResearchJob(f.env,workspaceId,j.id);assert.equal(row.status,'complete');assert.ok(reads.includes('https://north.example/team'));const gmail=globalThis.LeadIntelDiscovery.buyerGmailResearchQueries({company:target.companyName,domain:target.companyDomain},{name:target.personName});assert.equal(gmail.length,3);assert.ok(gmail.every(q=>queries.includes(q)),'all three distinct shared Gmail queries execute');assert.equal(apollo,1);assert.equal(row.paid_contacts,false);assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM crm_enrichment_requests').get().n,0);assert.equal(f.DB.raw.prepare('SELECT payload_json FROM customer_workspace_state WHERE workspace_id=?').get(workspaceId).payload_json,before);assert.equal(f.DB.raw.prepare("SELECT count(*) n FROM copilot_messages WHERE conversation_id=? AND role='assistant'").get(f.conversationId).n,1);});
test('provider failures preserve source checkpoints, report incomplete coverage and never become an empty-success result',async t=>{const f=await setup(t),j=await start(f);const services=controlled({search:async()=>{throw Error('controlled unavailable');}});for(let i=0;i<6;i++)await runCopilotResearchJobs(f.env,{jobId:j.id,services});const row=await readCopilotResearchJob(f.env,workspaceId,j.id);assert.equal(row.status,'incomplete');assert.ok(row.sources.some(s=>s.evidenceKind==='page_extract'));assert.ok(row.report.failed>0);assert.equal(row.paid_contacts,false);});
test('membership revocation during a source response prevents late evidence and final answer writes',async t=>{const f=await setup(t),j=await start(f);let reads=0;await runCopilotResearchJobs(f.env,{jobId:j.id,services:controlled({read:async url=>{reads++;f.DB.raw.prepare("UPDATE workspace_members SET role='viewer' WHERE workspace_id=? AND user_id=?").run(workspaceId,f.users.owner.id);return controlled().read(url);}})});const row=await readCopilotResearchJob(f.env,workspaceId,j.id);assert.equal(reads,1);assert.equal(row.status,'canceled');assert.equal(row.sources.length,0);});

test('authenticated chat acknowledges a durable job, foreign access is denied and conversation deletion prevents continuation',async t=>{
 const f=await setup(t),request=(path,method='GET',body,token=f.users.owner.token)=>new Request('https://app.fixture.test'+path,{method,headers:{Cookie:'leadintel_session='+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 const response=await app.fetch(request('/api/copilot/chat?workspace_id='+workspaceId,'POST',{message:'Find Alex Berg email at https://north.example/',conversation_id:f.conversationId,research_mode:'thorough'}),f.env,{});assert.equal(response.status,202);const result=await response.json(),id=result.research_job.id;
 const read=await app.fetch(request('/api/copilot/research/'+id+'?workspace_id='+workspaceId),f.env,{});assert.equal(read.status,200);assert.equal((await read.json()).job.id,id);
 const foreign=await app.fetch(request('/api/copilot/research/'+id+'?workspace_id='+workspaceId,'GET',null,f.users.foreign.token),f.env,{});assert.equal(foreign.status,403);
 const reopened=await app.fetch(request('/api/copilot/conversations/'+f.conversationId+'?workspace_id='+workspaceId),f.env,{});assert.equal((await reopened.json()).messages.find(m=>m.role==='assistant').metadata.research_job.id,id);
 const deleted=await app.fetch(request('/api/copilot/conversations/'+f.conversationId+'?workspace_id='+workspaceId,'DELETE'),f.env,{});assert.equal(deleted.status,200);assert.deepEqual(await runCopilotResearchJobs(f.env,{jobId:id,services:controlled({search:()=>assert.fail('deleted conversation cannot dispatch')})}),[]);
});

test('the existing encrypted Firecrawl fallback and Apollo identity adapter run without any paid endpoint or leaked reveal data',async t=>{
 const f=await setup(t),{encryptSecret,importAesKey}=await import('../src/oauth.js');f.env.OAUTH_TOKEN_ENCRYPTION_KEY=Buffer.alloc(32,21).toString('base64');
 for(const provider of ['firecrawl','apollo'])f.DB.raw.prepare('INSERT INTO workspace_service_integrations(workspace_id,provider,encrypted_api_key,key_hint,metadata_json) VALUES(?,?,?,?,?)').run(workspaceId,provider,await encryptSecret('controlled-'+provider,await importAesKey(f.env.OAUTH_TOKEN_ENCRYPTION_KEY)),'test',JSON.stringify({discovery_enabled:true,email_enrichment_enabled:true,phone_enrichment_enabled:true}));
 const calls=[],original=globalThis.fetch;globalThis.fetch=async(url,options={})=>{const u=new URL(url);calls.push(u.hostname+u.pathname);if(u.hostname==='north.example')return new Response('Blocked',{status:403});if(u.hostname==='api.firecrawl.dev'&&u.pathname==='/v2/search')return Response.json({success:true,data:{web:[{url:'https://north.example/team',title:'North Works team'}]}});if(u.hostname==='api.firecrawl.dev'&&u.pathname==='/v2/scrape')return Response.json({success:true,data:{url:JSON.parse(options.body).url,markdown:'### Alex Berg\nOperations Director at North Works\n[alex.berg@north.example](mailto:alex.berg@north.example)',metadata:{sourceURL:JSON.parse(options.body).url}}});if(u.hostname==='api.apollo.io'&&u.pathname.endsWith('/mixed_people/api_search')){assert.equal(JSON.parse(options.body).reveal_phone_number,undefined);return Response.json({people:[{name:'Alex Berg',title:'Operations Director',organization:{name:'North Works'},linkedin_url:'https://www.linkedin.com/in/alex-berg',email:'do-not-import@north.example',phone_number:'+11111111111'}]});}throw Error('Unexpected network endpoint '+u.hostname+u.pathname);};t.after(()=>globalThis.fetch=original);
 const j=await start(f);for(let i=0;i<8;i++){await scheduled(f,{plan:controlled().plan,answer:controlled().answer});if(!['queued','running'].includes((await readCopilotResearchJob(f.env,workspaceId,j.id)).status))break;}
 const job=await readCopilotResearchJob(f.env,workspaceId,j.id);assert.equal(job.status,'complete');assert.ok(job.tools.some(t=>t.provider==='firecrawl'&&t.operation==='extract'&&t.status==='succeeded'));assert.ok(job.tools.some(t=>t.provider==='apollo'&&t.status==='succeeded'));assert.ok(job.findings.some(f=>f.value==='alex.berg@north.example'));assert.equal(calls.filter(u=>u.includes('api.apollo.io')).length,1);assert.doesNotMatch(JSON.stringify(job),/do-not-import|11111111111|controlled-apollo|controlled-firecrawl/);assert.equal(f.DB.raw.prepare('SELECT count(*) n FROM crm_enrichment_requests').get().n,0);
});

test('long sources retain the target passage and never assign another staff member’s address',async t=>{
 const f=await setup(t),j=await start(f),body='### Other Person\nOther Person at North Works other@north.example\n'+('Public company information. '.repeat(1800))+'\n### Alex Berg\nOperations Director at North Works\n[alex.berg@north.example](mailto:alex.berg@north.example)';for(let i=0;i<6;i++)await runCopilotResearchJobs(f.env,{jobId:j.id,services:controlled({read:async url=>({url,markdown:body}),answer:async()=>({answer:'Alex: invented@north.example. Other: other@north.example. Actual: alex.berg@north.example.'})})});const result=await readCopilotResearchJob(f.env,workspaceId,j.id);assert.equal(result.status,'complete');assert.ok(result.findings.some(f=>f.value==='alex.berg@north.example'));assert.ok(result.findings.every(f=>f.value!=='other@north.example'));assert.doesNotMatch(result.answer,/invented@|other@/);assert.match(result.answer,/alex.berg@north.example/);
});

test('an explicit continuation retries only failures, retaining successful source reads and the same research identity',async t=>{
 const f=await setup(t),j=await start(f);let reads=0,fail=true;const services=controlled({search:async q=>{if(fail)throw Error('controlled search outage');return {web_search:true,results:[]};},read:async url=>{reads++;return controlled().read(url);}});for(let i=0;i<6;i++)await runCopilotResearchJobs(f.env,{jobId:j.id,services});const paused=await readCopilotResearchJob(f.env,workspaceId,j.id),before=reads;assert.equal(paused.status,'incomplete');const {commandCopilotResearchJob}=await import('../src/copilot-research-jobs.js');const resumed=await commandCopilotResearchJob(f.env,{workspaceId,id:j.id,userId:f.users.owner.id,sessionHash:f.users.owner.sessionTokenHash,action:'resume',revision:paused.revision});assert.equal(resumed.id,j.id);fail=false;for(let i=0;i<6;i++)await runCopilotResearchJobs(f.env,{jobId:j.id,services});const done=await readCopilotResearchJob(f.env,workspaceId,j.id);assert.equal(done.status,'complete');assert.equal(reads,before,'completed page receipts are not purchased/read again');
});

test('the short HTTP wake does not dispatch a model into an insufficient deadline',async t=>{const f=await setup(t),j=await start(f);let calls=0;await runCopilotResearchJobs(f.env,{jobId:j.id,windowMs:18000,services:controlled({plan:async()=>{calls++;return target;}})});assert.equal(calls,0);assert.equal((await readCopilotResearchJob(f.env,workspaceId,j.id)).status,'queued');});

test('cancel during a noncooperative source read blocks late commits and persists the current command revision in history',async t=>{
 const f=await setup(t),j=await start(f),{commandCopilotResearchJob}=await import('../src/copilot-research-jobs.js');let release,entered;const reading=new Promise(r=>entered=r),source=new Promise(r=>release=r);const worker=runCopilotResearchJobs(f.env,{jobId:j.id,services:controlled({read:async()=>{entered();return source;}})});await reading;const running=await readCopilotResearchJob(f.env,workspaceId,j.id);await assert.rejects(commandCopilotResearchJob(f.env,{workspaceId,id:j.id,userId:f.users.owner.id,action:'cancel',revision:running.revision-1}),e=>e.status===409);const stopped=await commandCopilotResearchJob(f.env,{workspaceId,id:j.id,userId:f.users.owner.id,action:'cancel',revision:running.revision});release(await controlled().read('https://north.example/'));await worker;const result=await readCopilotResearchJob(f.env,workspaceId,j.id);assert.equal(result.status,'canceled');assert.equal(result.sources.length,0);const metadata=JSON.parse(f.DB.raw.prepare('SELECT metadata_json FROM copilot_messages WHERE id=?').get(j.message_id).metadata_json);assert.equal(metadata.research_job.status,'canceled');assert.equal(metadata.research_job.revision,stopped.revision);
});

test('continuation and chat metadata roll back together on storage failure',async t=>{
 const f=await setup(t),j=await start(f),{commandCopilotResearchJob}=await import('../src/copilot-research-jobs.js');for(let i=0;i<4;i++)await runCopilotResearchJobs(f.env,{jobId:j.id,services:controlled({search:async()=>{throw Error('outage');}})});const paused=await readCopilotResearchJob(f.env,workspaceId,j.id);assert.equal(paused.status,'incomplete');const metadata=JSON.parse(f.DB.raw.prepare('SELECT metadata_json FROM copilot_messages WHERE id=?').get(j.message_id).metadata_json);assert.equal(metadata.research_job.revision,paused.revision);assert.equal(metadata.research_job.can_resume,true);f.DB.raw.exec("CREATE TRIGGER fail_research_card BEFORE UPDATE OF metadata_json ON copilot_messages BEGIN SELECT RAISE(ABORT,'WORKSPACE_STORAGE_FULL'); END;");await assert.rejects(commandCopilotResearchJob(f.env,{workspaceId,id:j.id,userId:f.users.owner.id,sessionHash:f.users.owner.sessionTokenHash,action:'resume',revision:paused.revision}),/WORKSPACE_STORAGE_FULL/);const unchanged=await readCopilotResearchJob(f.env,workspaceId,j.id);assert.equal(unchanged.status,'incomplete');assert.equal(unchanged.revision,paused.revision);f.DB.raw.exec('DROP TRIGGER fail_research_card');const resumed=await commandCopilotResearchJob(f.env,{workspaceId,id:j.id,userId:f.users.owner.id,sessionHash:f.users.owner.sessionTokenHash,action:'resume',revision:paused.revision});const refreshed=JSON.parse(f.DB.raw.prepare('SELECT metadata_json FROM copilot_messages WHERE id=?').get(j.message_id).metadata_json);assert.equal(refreshed.research_job.status,'queued');assert.equal(refreshed.research_job.revision,resumed.revision);
});

test('AI synthesis failure keeps the research resumable and reuses every completed source operation',async t=>{
 const f=await setup(t),j=await start(f);let retry=false,reads=0;const services=controlled({read:async url=>{reads++;return controlled().read(url);},answer:async()=>({answer:retry?'Source-backed answer [1].':'AI reasoning unavailable; sources retained.',research_status:retry?'complete':'incomplete'})});for(let i=0;i<4;i++)await runCopilotResearchJobs(f.env,{jobId:j.id,services});const partial=await readCopilotResearchJob(f.env,workspaceId,j.id);assert.equal(partial.status,'incomplete');assert.equal(partial.can_resume,true);assert.equal(partial.phase,'answering');const before=reads;retry=true;const {commandCopilotResearchJob}=await import('../src/copilot-research-jobs.js');await commandCopilotResearchJob(f.env,{workspaceId,id:j.id,userId:f.users.owner.id,sessionHash:f.users.owner.sessionTokenHash,action:'resume',revision:partial.revision});await runCopilotResearchJobs(f.env,{jobId:j.id,services});assert.equal((await readCopilotResearchJob(f.env,workspaceId,j.id)).status,'complete');assert.equal(reads,before);
});

test('the durable worker uses the actual Copilot answer pipeline with saved evidence and no second shallow search',async t=>{
 const f=await setup(t),j=await start(f),{answer,...services}=controlled();let calls=0;f.env.COPILOT_TEST_PROVIDER={generate:async options=>{calls++;const p=JSON.parse(options.prompt);assert.ok(p.external_research.results.some(s=>s.evidenceKind==='page_extract'));assert.equal(p.external_research.paid_contacts,false);assert.ok(p.external_research.findings.some(f=>f.value==='alex.berg@north.example'));return {text:JSON.stringify({answer:'Published email alex.berg@north.example [1]. Deliverability was not checked.',memory_candidates:[],used_skill_ids:[]}),usage:{}};},search:()=>assert.fail('Saved research must not restart shallow searches')};for(let i=0;i<5;i++)await scheduled(f,services);const result=await readCopilotResearchJob(f.env,workspaceId,j.id);assert.equal(result.status,'complete');assert.equal(calls,1);assert.match(result.answer,/alex.berg@north.example/);assert.match(result.answer,/Deliverability was not checked/);
});

test('source attribution accepts the same site’s www redirect and rejects a different site',async t=>{
 for(const different of [false,true]){const f=await setup(t),j=await start(f),services=controlled({read:async url=>({...await controlled().read(url),url: url.replace('north.example',different?'unrelated.example':'www.north.example')})});for(let i=0;i<5;i++)await runCopilotResearchJobs(f.env,{jobId:j.id,services});const result=await readCopilotResearchJob(f.env,workspaceId,j.id);assert.equal(result.status,different?'incomplete':'complete');assert.equal(result.sources.some(s=>s.evidenceKind==='page_extract'),!different);}
});

test('spend over the budget checkpoints the job as incomplete, and a resume approves another increment',async t=>{
 const f=await setup(t),j=await start(f);
 const state=JSON.parse(f.DB.raw.prepare('SELECT state_json FROM copilot_research_jobs WHERE id=?').get(j.id).state_json);
 state.spend={estimated_usd:5.21,model_calls:9,budget_usd:5};
 f.DB.raw.prepare('UPDATE copilot_research_jobs SET state_json=? WHERE id=?').run(JSON.stringify(state),j.id);
 await runCopilotResearchJobs(f.env,{jobId:j.id,services:controlled({plan:async()=>assert.fail('no model call past the budget checkpoint')})});
 const paused=await readCopilotResearchJob(f.env,workspaceId,j.id);
 assert.equal(paused.status,'incomplete');
 assert.match(paused.answer,/budget checkpoint/);
 assert.equal(paused.spend.estimated_usd,5.21);
 const {commandCopilotResearchJob}=await import('../src/copilot-research-jobs.js');
 const resumed=await commandCopilotResearchJob(f.env,{workspaceId,id:j.id,userId:f.users.owner.id,sessionHash:f.users.owner.sessionTokenHash,action:'resume',revision:paused.revision});
 assert.equal(resumed.spend.budget_usd,10,'a resume approves one more $5 increment');
 for(let i=0;i<6;i++)await runCopilotResearchJobs(f.env,{jobId:j.id,services:controlled()});
 const done=await readCopilotResearchJob(f.env,workspaceId,j.id);
 assert.equal(done.status,'complete');
});

test('the final answer cost is added to the job spend and reported on the job',async t=>{
 const f=await setup(t),j=await start(f);
 const services=controlled({answer:async evidence=>({...await controlled().answer(evidence),cost:{estimated_usd:0.12}})});
 for(let i=0;i<6;i++)await runCopilotResearchJobs(f.env,{jobId:j.id,services});
 const done=await readCopilotResearchJob(f.env,workspaceId,j.id);
 assert.equal(done.status,'complete');
 assert.equal(done.spend.estimated_usd,0.12);
 assert.equal(done.spend.budget_usd,5);
});

test('grounded search attempts join the job spend ledger: measured usage when present, worst case otherwise',async()=>{
 const {groundedSpendHook}=await import('../src/copilot-research-jobs.js');
 const state={};
 await groundedSpendHook(state)([
  {provider:'anthropic',model:'claude-sonnet-5-5',usage:{input_tokens:1000000,output_tokens:0}},
  {provider:'openai',model:'unpriced-model'}
 ]);
 assert.equal(state.spend.estimated_usd>2.03,true,'the measured attempt alone is about $2.035');
 assert.equal(state.spend.estimated_usd>3,true,'the unmeasured attempt reserves its worst case');
 assert.equal(state.spend.budget_usd,5);
});

// 11 Dec 2026: the chat's Research deeper button sends deep_research for a market question the keyword gate would skip.
test('Research deeper starts a durable job for a question the keyword gate does not match; workspace questions stay in chat',async t=>{
 const f=await setup(t),request=body=>new Request('https://app.fixture.test/api/copilot/chat?workspace_id='+workspaceId,{method:'POST',headers:{Cookie:'leadintel_session='+f.users.owner.token,'Content-Type':'application/json'},body:JSON.stringify(body)});
 const question='Danish structural steel market growth 2026';assert.equal(needsDeepCopilotResearch(question,[]),false,'the keyword gate alone would not start deep research');
 const response=await app.fetch(request({message:question,conversation_id:f.conversationId,research_mode:'thorough',deep_research:true}),f.env,{});
 assert.equal(response.status,202);const result=await response.json();assert.ok(result.research_job?.id);assert.equal(result.research_status,'running');
 const rejected=await app.fetch(request({message:question,conversation_id:f.conversationId,deep_research:'yes',extra:1}),f.env,{});assert.equal(rejected.status,400,'unknown keys stay rejected');
});

test('a saved chat answer keeps its Research deeper offer with the original question after reopening',async t=>{
 const f=await setup(t),req=(path,method='GET',body)=>new Request('https://app.fixture.test'+path,{method,headers:{Cookie:'leadintel_session='+f.users.owner.token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 const generate=async options=>/research_query/.test(options.system||'')?{provider:'anthropic',model:'claude-sonnet-5-5',text:JSON.stringify({research_query:'',answer:'',memory_candidates:[]}),usage:{input_tokens:1,output_tokens:1}}:{provider:'anthropic',model:'claude-sonnet-5-5',text:JSON.stringify({answer:'Unverified.',memory_candidates:[]}),usage:{input_tokens:1,output_tokens:1}};
 const env=Object.assign(Object.create(f.env),{COPILOT_TEST_CONTEXT:{company:{name:'Acme'},screen:{step:4}},COPILOT_TEST_MEMORIES:[],COPILOT_TEST_PROVIDER:{key:'anthropic:claude-sonnet-5-5',async search(){throw Error('ai unavailable');},async searchFallback(){throw Error('Firecrawl search HTTP 402');},generate}});
 const question='What are the current market growth statistics for structural steel in Denmark?';
 const response=await app.fetch(req('/api/copilot/chat?workspace_id='+workspaceId,'POST',{message:question,conversation_id:f.conversationId}),env,{});
 assert.equal(response.status,200);const turn=await response.json();assert.equal(turn.research_offer?.kind,'deep_research');
 const reopened=await (await app.fetch(req('/api/copilot/conversations/'+f.conversationId+'?workspace_id='+workspaceId),env,{})).json();
 const saved=reopened.messages.filter(m=>m.role==='assistant').at(-1).metadata.research_offer;
 assert.deepEqual(saved,{kind:'deep_research',budget_usd:5,question});
});
