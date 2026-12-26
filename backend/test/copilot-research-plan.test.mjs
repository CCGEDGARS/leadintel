import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {createCopilotResearchJob,readCopilotResearchJob,runCopilotResearchJobs,commandCopilotResearchJob} from '../src/copilot-research-jobs.js';
import {runCopilotTurn,shouldUseExternalResearch} from '../src/copilot-service.js';
import * as P from '../src/copilot-research-plan.js';
import {encryptSecret,importAesKey} from '../src/oauth.js';
import app from '../src/app.js';

const QUESTION='Which US trade show should Nordic Radio attend in 2027, who exhibits there, and which public buyers outside the hall should they meet?';
const PARTS=[
 {question:'Which US trade show in 2027 fits microwave radio links?',queries:['Radio Expo 2027 dates venue','US utility telecom trade show 2027']},
 {question:'Who exhibits at Radio Expo 2027?',queries:['Radio Expo 2027 exhibitor list booth']},
 {question:'Which counties plan to buy microwave radio links?',queries:['county 2027 budget microwave radio replacement']}
];
// The planner names a company, as it does for a real question: the question must survive that.
const PLAN={personName:'',companyName:'Nordic Radio',companyDomain:'nordic.example',role:'',parts:PARTS};
async function setup(t){const f=await buyerJobsFixture(t),id=crypto.randomUUID();f.DB.raw.prepare('INSERT INTO copilot_conversations(id,workspace_id,created_by,title) VALUES(?,?,?,?)').run(id,workspaceId,f.users.owner.id,'Research');return {...f,conversationId:id};}
const start=(f,question=QUESTION)=>createCopilotResearchJob(f.env,{workspaceId,conversationId:f.conversationId,userId:f.users.owner.id,sessionHash:f.users.owner.sessionTokenHash,question,conversation:[],screen:{step:1}});
async function finish(f,job,services,limit=14){for(let i=0;i<limit;i++){await runCopilotResearchJobs(f.env,{jobId:job.id,services});const row=await readCopilotResearchJob(f.env,workspaceId,job.id);if(!['queued','running'].includes(row.status))return row;}return readCopilotResearchJob(f.env,workspaceId,job.id);}
function world(extra={}){
 const log={searches:[],reads:[],reviews:[],extracts:[],evidence:null};let n=0,active=0;log.parallel=0;
 return {log,services:{
  plan:async()=>PLAN,
  search:async query=>{log.searches.push(query);return {web_search:true,provider:'controlled',results:Array.from({length:4},()=>({url:`https://source${++n}.example/page`,title:'Source '+n,description:'Search text about '+query}))};},
  read:async url=>{log.reads.push(url);active++;log.parallel=Math.max(log.parallel,active);await new Promise(done=>setTimeout(done,2));active--;return {url,title:'Page',links:[url.replace('/page','/exhibitors')],markdown:'# Menu\nRadio Expo runs 8-11 March 2027 in Las Vegas.\nNorth Tower exhibits at booth 1128.\nThe county plans $1,890,000 for microwave radios.'};},
  extract:async prompt=>{log.extracts.push(prompt);return {quotes:['Radio Expo runs 8-11 March 2027 in Las Vegas.','An invented passage that is not on the page.'],links:[prompt.links[0],'https://not-on-the-page.example/x']};},
  review:async prompt=>{log.reviews.push(prompt);const last=log.reviews.length>1;return {parts:prompt.parts.map(part=>({id:part.id,status:last||part.id<3?'answered':'open',missing:'amount and date'})),queries:last?[]:[{part:3,query:'microwave backhaul RFP county 2026'}],reads:last?[]:[1]};},
  answer:async evidence=>{log.evidence=evidence;return {answer:'Attend Radio Expo, 8-11 March 2027 [4]. North Tower is at booth 1128 [2].',research_status:'complete',synthesis_completed:true};},
  ...extra}};
}

test('a question with several parts is searched part by part, reviewed, and searched again for what is missing',async t=>{
 const f=await setup(t),job=await start(f),{log,services}=world(),done=await finish(f,job,services);
 assert.equal(done.status,'complete');
 for(const part of PARTS)for(const query of part.queries)assert.ok(log.searches.includes(query),query);
 assert.ok(!log.searches.some(query=>query==='Nordic Radio nordic.example'),'the company name never replaces the question');
 assert.ok(log.searches.includes('microwave backhaul RFP county 2026'),'the gap named by the review is searched');
 assert.equal(log.reviews.length,2);assert.ok(log.reads.length>=9);assert.ok(log.parallel>1&&log.parallel<=P.PLAN_LIMITS.parallel);
 assert.deepEqual(done.plan.parts.map(part=>part.status),['answered','answered','answered']);
 const metadata=JSON.parse(f.DB.raw.prepare('SELECT metadata_json FROM copilot_messages WHERE id=?').get(job.message_id).metadata_json);
 assert.equal(metadata.research_job.plan.parts.length,3);
});

test('evidence holds only passages that are on the page, and a link is followed only when the page has it',async t=>{
 const f=await setup(t),job=await start(f),{log,services}=world();await finish(f,job,services);
 const read=log.evidence.results.filter(source=>source.evidenceKind==='page_extract');assert.ok(read.length);
 assert.deepEqual(read.map(source=>source.description).filter(value=>value!=='Radio Expo runs 8-11 March 2027 in Las Vegas.'),[]);assert.ok(read.every(source=>source.description==='Radio Expo runs 8-11 March 2027 in Las Vegas.'));
 const unread=log.reviews.flatMap(review=>review.unread.map(item=>item.url));
 assert.ok(unread.some(url=>url.endsWith('/exhibitors')));assert.ok(!unread.some(url=>url.includes('not-on-the-page')));
});

test('the finished answer lists exactly the sources it cites, in order, and names figures no source carries',async t=>{
 const f=await setup(t),job=await start(f),{services}=world({answer:async()=>({answer:'Go [4]. Booth 1128 [2]. A contract of $7,654,321 [4].',research_status:'complete',synthesis_completed:true})}),done=await finish(f,job,services);
 assert.match(done.answer,/Go \[1\]\. Booth 1128 \[2\]/);assert.equal(done.sources.length,2);
 assert.match(done.answer,/not in the saved sources: .*7654321/);
 const saved=JSON.parse(f.DB.raw.prepare('SELECT state_json FROM copilot_research_jobs WHERE id=?').get(job.id).state_json);assert.ok(saved.sources.length>2,'the other evidence stays saved');
});

test('a part nobody could answer leaves the job incomplete with the gap named, and Continue tries again',async t=>{
 const f=await setup(t),job=await start(f);let open=true,reviews=0;
 const {log,services}=world({review:async prompt=>{reviews++;return {parts:prompt.parts.map(part=>({id:part.id,status:open&&part.id===3?'open':'answered',missing:'no county budget found'})),queries:[{part:3,query:'county radio plan '+reviews}],reads:[]};}});
 const paused=await finish(f,job,services);
 assert.equal(paused.status,'incomplete');assert.equal(reviews,P.PLAN_LIMITS.rounds,'review rounds are bounded');assert.equal(paused.plan.parts[2].missing,'no county budget found');assert.equal(paused.can_resume,true);assert.ok(paused.answer);
 const before=log.reads.length;open=false;
 await commandCopilotResearchJob(f.env,{workspaceId,id:job.id,userId:f.users.owner.id,sessionHash:f.users.owner.sessionTokenHash,action:'resume',revision:paused.revision});
 const done=await finish(f,job,services);assert.equal(done.status,'complete');assert.ok(reviews>P.PLAN_LIMITS.rounds);assert.ok(log.reads.length-before<=6,'saved pages are not read again');
});

test('refused pages, an empty page and a failing reader model do not stop the job',async t=>{
 const f=await setup(t),job=await start(f);let page=0,note=0;const {log,services}=world();const read=services.read,extract=services.extract;
 services.read=async url=>{if(page++%4===0)throw Error('refused');return read(url);};
 services.extract=async prompt=>{note++;if(note===1)throw Error('model down');if(note===2)return {quotes:[],links:[]};return extract(prompt);};
 const done=await finish(f,job,services);assert.equal(done.status,'complete');assert.ok(done.report.failed>0);
 assert.equal(new Set(log.reads).size,log.reads.length,'a refused page is not asked twice');
 assert.ok(log.evidence.results.some(source=>/North Tower exhibits at booth 1128/.test(source.description)),'without the model the relevant lines are kept');
});

test('a dead review model ends in an answer with open parts, not in an endless loop',async t=>{
 const f=await setup(t),job=await start(f);let reviews=0;const {services}=world({review:async()=>{reviews++;throw Error('down');}});
 const done=await finish(f,job,services);assert.equal(done.status,'incomplete');assert.equal(reviews,2);assert.ok(done.answer);
});

test('the $5 checkpoint stops a planned job between operations',async t=>{
 const f=await setup(t),job=await start(f),{log,services}=world();await runCopilotResearchJobs(f.env,{jobId:job.id,services});
 const state=JSON.parse(f.DB.raw.prepare('SELECT state_json FROM copilot_research_jobs WHERE id=?').get(job.id).state_json);assert.ok(state.plan);state.spend.estimated_usd=5.01;
 f.DB.raw.prepare('UPDATE copilot_research_jobs SET state_json=? WHERE id=?').run(JSON.stringify(state),job.id);const before=log.searches.length+log.reads.length;
 const paused=await finish(f,job,services);assert.equal(paused.status,'incomplete');assert.match(paused.answer,/\$5 AI budget checkpoint/);assert.equal(log.searches.length+log.reads.length,before);
});

test('one person\'s contact details keep the fixed contact plan',async t=>{
 const f=await setup(t),job=await start(f,'Find Alex Berg at North Works and his work email'),{log,services}=world({plan:async()=>({personName:'Alex Berg',companyName:'North Works',companyDomain:'north.example',role:'',parts:PARTS}),review:()=>assert.fail('no parts to review')});
 await finish(f,job,services);const row=await readCopilotResearchJob(f.env,workspaceId,job.id);assert.equal(row.plan,null);assert.ok(log.searches.every(query=>/Alex Berg/.test(query)));
});

test('the real provider path: planner, small model for pages, review and a long report on the selected model',async t=>{
 const f=await setup(t);f.env.OAUTH_TOKEN_ENCRYPTION_KEY=Buffer.alloc(32,21).toString('base64');
 f.DB.raw.prepare("INSERT OR REPLACE INTO workspace_ai_integrations(workspace_id,provider,encrypted_api_key,key_hint,model,active) VALUES(?,'anthropic',?,'test','claude-sonnet-5-5',1)").run(workspaceId,await encryptSecret('controlled-key',await importAesKey(f.env.OAUTH_TOKEN_ENCRYPTION_KEY)));
 const calls=[],original=globalThis.fetch;t.after(()=>{globalThis.fetch=original;});
 globalThis.fetch=async(url,options={})=>{
  if(new URL(url).hostname!=='api.anthropic.com')throw Error('unexpected '+url);
  const body=JSON.parse(options.body),raw=JSON.stringify(body);let kind,out;
  if(raw.includes('Plan public professional research')){kind='plan';out=PLAN;}
  else if(raw.includes('Copy evidence from one public web page')){kind='extract';out={quotes:['Radio Expo runs 8-11 March 2027 in Las Vegas.'],links:[]};}
  else if(raw.includes('Review public research before')){kind='review';out={parts:[1,2,3].map(id=>({id,status:'answered',missing:''})),queries:[],reads:[]};}
  else {kind='report';out={answer:'Attend Radio Expo [1].',memory_candidates:[],used_skill_ids:[]};}
  calls.push({kind,model:body.model,max:body.max_tokens,raw});
  return Response.json({id:'m',type:'message',role:'assistant',model:body.model,stop_reason:'end_turn',content:[{type:'text',text:JSON.stringify(out)}],usage:{input_tokens:1000,output_tokens:100}});
 };
 const job=await start(f),{services}=world(),done=await finish(f,job,{search:services.search,read:services.read});
 assert.equal(done.status,'complete',JSON.stringify([done.label,done.answer]));assert.match(done.answer,/Attend Radio Expo \[1\]/);assert.equal(done.sources.length,1);
 assert.deepEqual([...new Set(calls.map(call=>call.kind))],['plan','extract','review','report']);
 assert.ok(calls.filter(call=>call.kind==='extract').every(call=>call.model==='claude-haiku-5-5'));
 const report=calls.find(call=>call.kind==='report');assert.equal(report.model,'claude-sonnet-5-5');assert.equal(report.max,8192);assert.match(report.raw,/decision report of at most 900 words/);
 assert.ok(done.spend.estimated_usd>0&&done.spend.model_calls===calls.length,JSON.stringify([done.spend,calls.length]));
});

test('we, our and us give the planner the company name and markets, other questions do not',async t=>{
 const f=await setup(t),read=id=>JSON.parse(f.DB.raw.prepare('SELECT input_json FROM copilot_research_jobs WHERE id=?').get(id).input_json);
 assert.equal(read((await start(f)).id).seller,undefined);
 const seller=read((await start(f,'Which trade show should we attend in 2027 and who exhibits there?')).id).seller;
 if(seller)assert.deepEqual(Object.keys(seller).sort(),['company','markets','website']);
});

test('a chat answer to a big question offers the deep job; a finished deep job does not offer another',async t=>{
 assert.equal(P.bigResearchQuestion(QUESTION),true);assert.equal(P.bigResearchQuestion('What is anchoring?'),false);assert.equal(shouldUseExternalResearch({question:QUESTION}),true);
 assert.equal(shouldUseExternalResearch({question:'How do I create a trade show campaign and what does it send to whom?'}),false);
 const f=await setup(t);f.env.COPILOT_TEST_PROVIDER={generate:async options=>({text:JSON.stringify(/bounded public research/.test(options.system)?{research_query:'radio expo 2027',answer:'',memory_candidates:[]}:{answer:'Radio Expo [1].',memory_candidates:[],used_skill_ids:[]}),usage:{}}),search:async()=>({results:[{url:'https://expo.example/',title:'Expo',description:'Radio Expo 2027'}]})};
 const turn=await runCopilotTurn(f.env,{workspaceId,userId:f.users.owner.id,role:'owner',question:QUESTION,currentScreen:{step:1}});
 assert.equal(turn.research_offer?.kind,'deep_research');assert.match(turn.answer,/Choose Research deeper/);
 const report=await runCopilotTurn(f.env,{workspaceId,userId:f.users.owner.id,role:'owner',question:QUESTION,currentScreen:{step:1},researchEvidence:{results:[{url:'https://expo.example/',title:'Expo',description:'Radio Expo 2027',evidenceKind:'page_extract'}],tools:[],status:'complete',plan:{parts:[]}}});
 assert.equal(report.research_offer,undefined);assert.doesNotMatch(report.answer,/Research deeper/);
});

test('Research deeper on a "find companies" question starts the research, and a trade show question is not turned into a company list',async t=>{
 const f=await setup(t),ask=body=>app.fetch(new Request('https://app.fixture.test/api/copilot/chat?workspace_id='+workspaceId,{method:'POST',headers:{Cookie:'leadintel_session='+f.users.owner.token,'Content-Type':'application/json'},body:JSON.stringify(body)}),f.env,{});
 const deeper=await ask({message:'Find companies that buy steel frames in Denmark',deep_research:true});assert.equal(deeper.status,202);assert.ok((await deeper.json()).research_job.id);
 f.env.COPILOT_TEST_PROVIDER={generate:async()=>({text:JSON.stringify({answer:'Expo [1].',memory_candidates:[],used_skill_ids:[]}),usage:{}}),search:async()=>({results:[{url:'https://expo.example/',title:'Expo',description:'Expo'}]})};
 const show=await (await ask({message:'Find companies exhibiting at Radio Expo 2027 that we should meet'})).json();assert.equal(show.research_task,undefined);assert.equal(show.research_offer?.kind,'deep_research');
 const list=await (await ask({message:'Find 10 companies in Denmark'})).json();assert.ok(list.research_task);
});

test('quotes are matched through markdown and spacing, figures through thousands separators',()=>{
 assert.deepEqual(P.verifiedQuotes(['North Tower exhibits at **booth 1128**','not there at all'],'| [North  Tower](https://a.example) exhibits at booth\n1128 |'),['North Tower exhibits at **booth 1128**']);
 assert.deepEqual(P.unsourcedFigures('It costs $1,890,000 [12] or 240 000, not 555,000.','budget 1890000 and 240,000'),['555000']);
 // SAF exam, 25 Dec 2026: four sourced figures were printed as unsourced.
 assert.deepEqual(P.unsourcedFigures('168 listed; Inland $245.4M, Hot Spot $56.9 million, Inventive $100.3M','March 8-11, 2027\n168 exhibitors · $56,942,813.04 · $245,423,481.58 · $100,343,025.82'),[]);
 assert.deepEqual(P.unsourcedFigures('Inland $245.9M','$245,423,481.58'),['245.9']);
 assert.deepEqual(P.unsourcedFigures('a budget of 16.3 million','totals $16.3 million'),[]);
 assert.match(P.PLANNER_SYSTEM,/distributors, resellers and partners it already has/);
 const plan=P.readPlan({parts:[{question:'A question',queries:[]},{question:'A question',queries:['x']},...Array.from({length:9},(_,i)=>({question:'Part '+i,queries:['a'+i,'b'+i,'c'+i]}))]});
 assert.equal(plan.parts.length,P.PLAN_LIMITS.parts);assert.deepEqual(plan.parts[0].queries,['A question']);assert.equal(plan.parts[1].queries.length,2);assert.equal(P.readPlan({personName:'x'}),null);
});

test('several sources in one bracket follow the new order of the source list',async()=>{
 const {citedFirst}=await import('../src/copilot-research-plan.js');
 const sources=['a','b','c','d','e','f'].map(name=>({url:`https://example.test/${name}`,title:name}));
 // Old behaviour kept "[5, 2]" and "[2-4]" as written while the list was put in a new order.
 const out=citedFirst('First [6]. Then two [5, 2]. A range [2-4]. Words [3 and 6]. Staff of [5, 10] people. Unknown [9].',sources);
 assert.equal(out.answer,'First [1]. Then two [2][3]. A range [3][4][5]. Words [4][1]. Staff of [5, 10] people. Unknown [9].');
 assert.deepEqual(out.sources.map(source=>source.title),['f','e','b','c','d','a']);
 assert.equal(out.cited,5);
 // Every number in the answer names the source it named before.
 const before={1:'f',2:'e',3:'b',4:'c',5:'d'};
 for(const [,id] of out.answer.matchAll(/\[(\d)\]/g))if(before[id])assert.equal(out.sources[id-1].title,before[id]);
});
