import test from 'node:test';
import assert from 'node:assert/strict';
import {handleAiRoute} from '../src/ai-routes.js';
import {encryptSecret,importAesKey} from '../src/oauth.js';

const WORKSPACE='workspace-1';
const ENCRYPTION_KEY='AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

class FakeD1{
  constructor(integrations){this.integrations=integrations;this.lastUsed=[];this.audits=[];}
  prepare(sql){
    const database=this;let values=[];
    return {
      bind(...args){values=args;return this;},
      async first(){
        if(sql.includes('JOIN users ON users.id=sessions.user_id'))return {id:'user-1',email:'owner@example.com',display_name:'Owner',role:'owner',expires_at:'2099-01-01T00:00:00Z'};
        if(sql.includes('SELECT role FROM workspace_members'))return {role:'owner'};
        if(sql.includes('FROM workspace_research_settings'))return database.settings||{primary_provider:database.integrations.active.provider,secondary_provider:'gemini'};
        if(sql.includes('FROM workspace_service_integrations'))return database.services?.[values[1]]||null;
        if(sql.includes('FROM workspace_ai_integrations')&&sql.includes('provider=?'))return database.integrations[values[1]]||null;
        if(sql.includes("provider='openai'"))return database.integrations.openai||null;
        if(sql.includes('active=1 LIMIT 1'))return database.integrations.active||database.integrations.openai;
        if(sql.includes("provider='gemini'"))return database.integrations.gemini||null;
        return null;
      },
      async all(){return {results:sql.includes('FROM workspace_ai_integrations')?Object.entries(database.integrations).filter(([id])=>id!=='active').map(([,row])=>row):[]};},
      async run(){
        if(sql.includes('UPDATE workspace_ai_integrations SET last_used_at'))database.lastUsed.push(values[1]);
        if(sql.includes('INSERT INTO audit_events'))database.audits.push({provider:values[5],metadata:JSON.parse(values[6])});
        return {meta:{changes:1}};
      }
    };
  }
  async batch(){return {success:true};}
}

async function makeEnv(activeProvider='openai',{openaiModel='gpt-5.6'}={}){
  const key=await importAesKey(ENCRYPTION_KEY);
  const openai={provider:'openai',encrypted_api_key:await encryptSecret('openai-test-key',key),model:openaiModel,active:activeProvider==='openai'?1:0};
  const gemini={provider:'gemini',encrypted_api_key:await encryptSecret('gemini-test-key',key),model:'gemini-3.7-flash',active:activeProvider==='gemini'?1:0};
  const anthropic={provider:'anthropic',encrypted_api_key:await encryptSecret('anthropic-test-key',key),model:'claude-sonnet-4-6',active:activeProvider==='anthropic'?1:0};
  return {
    OAUTH_TOKEN_ENCRYPTION_KEY:ENCRYPTION_KEY,
    DB:new FakeD1({openai,gemini,anthropic,active:{openai,gemini,anthropic}[activeProvider]})
  };
}

function generationRequest(task='company-extraction',signal){
  return new Request(`https://leadintel-api.example/api/ai/generate?workspace_id=${WORKSPACE}`,{
    method:'POST',signal,headers:{'Content-Type':'application/json','Cookie':'leadintel_session=test-session'},
    body:JSON.stringify({task,fallback_provider:'gemini',system:'Extract named companies from supplied evidence.',prompt:'E1 https://evidence.example/northstar-expansion',max_output_tokens:1800})
  });
}

test('bounded research tasks run on the provider small tier; non-research tasks keep the selected model (owner cost decision, 4 Dec 2026)',async()=>{
 const originalFetch=globalThis.fetch,calls=[],env=await makeEnv('openai',{openaiModel:'gpt-6-astra'});
 globalThis.fetch=async(url,options)=>{calls.push(JSON.parse(options.body));return Response.json({output_text:'{"companies":[]}'});};
 try{
  assert.equal((await handleAiRoute(generationRequest('company-extraction'),env,{})).status,200);
  assert.equal(calls[0].model,'gpt-6-luna','extraction is copy-work and routes to the small tier');
  assert.equal((await handleAiRoute(generationRequest('buyer-fit'),env,{})).status,200);
  assert.equal(calls[1].model,'gpt-6-luna','buyer-fit triage routes to the small tier');
 }finally{globalThis.fetch=originalFetch;}
});

test('bounded company assessments request low reasoning effort to fit the provider deadline',async()=>{
 const originalFetch=globalThis.fetch,calls=[],env=await makeEnv();
 globalThis.fetch=async(url,options)=>{calls.push(JSON.parse(options.body));return Response.json({output_text:'{"companies":[]}'});};
 try{
  const response=await handleAiRoute(generationRequest('buyer-fit'),env,{});
  assert.equal(response.status,200);assert.deepEqual(calls[0].reasoning,{effort:'low'});
 }finally{globalThis.fetch=originalFetch;}
});

test('buyer-fit bounds a stalled primary and reuses the identical evidence with configured Gemini',async()=>{
  const originalFetch=globalThis.fetch,originalTimeout=globalThis.setTimeout,calls=[];
  const env=await makeEnv(),controller=new AbortController();
  const watchdog=originalTimeout(()=>controller.abort(),250);
  globalThis.setTimeout=(fn,ms,...args)=>originalTimeout(fn,ms===20000?5:ms,...args);
  globalThis.fetch=async(url,options)=>{
    calls.push({url:String(url),body:JSON.parse(options.body)});
    if(String(url).includes('api.openai.com'))return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('Timeout','AbortError')),{once:true}));
    return Response.json({candidates:[{content:{parts:[{text:'{"companies":[{"domain":"northstar.example","fit":20}]}'}]}}]});
  };
  try{
    const response=await handleAiRoute(generationRequest('buyer-fit',controller.signal),env,{}),payload=await response.json();
    assert.equal(response.status,200,JSON.stringify(payload));
    assert.equal(payload.provider,'gemini');assert.equal(payload.fallback.reason,'timeout');
    assert.equal(calls.length,2);assert.equal(calls[0].body.input,calls[1].body.contents[0].parts[0].text);
    assert.deepEqual(env.DB.lastUsed,['gemini']);
  }finally{clearTimeout(watchdog);globalThis.fetch=originalFetch;globalThis.setTimeout=originalTimeout;}
});

test('canceling buyer-fit never starts a fallback provider request',async()=>{
  const originalFetch=globalThis.fetch,calls=[],controller=new AbortController(),env=await makeEnv();
  globalThis.fetch=async(url,options)=>{
    calls.push(String(url));controller.abort();throw new DOMException('Canceled','AbortError');
  };
  try{
    const response=await handleAiRoute(generationRequest('buyer-fit',controller.signal),env,{});
    assert.equal(response.status,499);assert.equal(calls.length,1);assert.deepEqual(env.DB.lastUsed,[]);
  }finally{globalThis.fetch=originalFetch;}
});

test('AI generation retries the same company evidence with configured Gemini after OpenAI quota failure',async()=>{
  const originalFetch=globalThis.fetch;const calls=[];
  const env=await makeEnv();
  globalThis.fetch=async(url,options)=>{
    const body=JSON.parse(options.body);calls.push({url:String(url),options,body});
    if(String(url).includes('api.openai.com'))return new Response(JSON.stringify({error:{status:'RESOURCE_EXHAUSTED',code:'insufficient_quota'}}),{status:429,headers:{'Content-Type':'application/json'}});
    return new Response(JSON.stringify({candidates:[{content:{parts:[{text:'{"companies":[{"company":"Northstar AB","sourceUrl":"https://evidence.example/northstar-expansion"}]}'}]}}],usageMetadata:{promptTokenCount:90,candidatesTokenCount:22}}),{status:200,headers:{'Content-Type':'application/json'}});
  };
  try{
    const response=await handleAiRoute(generationRequest(),env,{});
    const payload=await response.json();
    assert.equal(response.status,200);
    assert.equal(payload.provider,'gemini');
    assert.equal(payload.fallback.used,true);
    assert.equal(payload.fallback.from,'openai');
    assert.deepEqual(calls.map(call=>call.url.includes('api.openai.com')?'openai':'gemini'),['openai','gemini']);
    assert.equal(calls[0].body.input,calls[1].body.contents[0].parts[0].text,'Gemini must receive the same evidence prompt');
    assert.equal(calls[0].body.instructions,calls[1].body.systemInstruction.parts[0].text,'Gemini must receive the same extraction rules');
    assert.deepEqual(env.DB.lastUsed,['gemini']);
    assert.equal(env.DB.audits.find(row=>row.metadata.fallback_used)?.provider,'gemini');
    assert.equal(env.DB.audits.find(row=>row.metadata.fallback_used)?.metadata.fallback_used,true);
    assert.doesNotMatch(JSON.stringify(payload),/openai-test-key|gemini-test-key/);
  }finally{globalThis.fetch=originalFetch;}
});

test('AI generation does not spend on Gemini when OpenAI returns a valid empty company list',async()=>{
  const originalFetch=globalThis.fetch;const calls=[];
  const env=await makeEnv();
  globalThis.fetch=async(url,options)=>{
    calls.push(String(url));
    return new Response(JSON.stringify({output:[{type:'message',content:[{type:'output_text',text:'{"companies":[]}'}]}]}),{status:200,headers:{'Content-Type':'application/json'}});
  };
  try{
    const response=await handleAiRoute(generationRequest(),env,{});
    const payload=await response.json();
    assert.equal(response.status,200);
    assert.equal(payload.provider,'openai');
    assert.equal(payload.fallback.used,false);
    assert.equal(calls.length,1);
    assert.match(calls[0],/api\.openai\.com/);
    assert.deepEqual(env.DB.lastUsed,['openai']);
  }finally{globalThis.fetch=originalFetch;}
});

test('company extraction uses the selected Claude main engine',async()=>{
  const originalFetch=globalThis.fetch;const calls=[];
  const env=await makeEnv('anthropic');
  globalThis.fetch=async url=>{
    calls.push(String(url));
    return new Response(JSON.stringify({content:[{type:'text',text:'{"companies":[]}'}]}),{status:200,headers:{'Content-Type':'application/json'}});
  };
  try{
    const response=await handleAiRoute(generationRequest(),env,{});
    const payload=await response.json();
    assert.equal(response.status,200);
    assert.equal(payload.provider,'anthropic');
    assert.equal(payload.fallback.used,false);
    assert.equal(calls.length,1);
    assert.match(calls[0],/api\.anthropic\.com/);
    assert.deepEqual(env.DB.lastUsed,['anthropic']);
  }finally{globalThis.fetch=originalFetch;}
});

test('Perplexity reviews passages and searches buyer sources using separate APIs with Gemini disconnected',async()=>{
  const env=await makeEnv(),db=env.DB;
  delete db.integrations.gemini;
  db.settings={primary_provider:'openai',secondary_provider:'perplexity'};
  db.services={perplexity:{provider:'perplexity',encrypted_api_key:await encryptSecret('perplexity-test-key',await importAesKey(ENCRYPTION_KEY))}};
  const calls=[],original=globalThis.fetch;
  const post=async(path,body)=>{
    const response=await handleAiRoute(new Request('https://api.example/api/ai/'+path+'?workspace_id='+WORKSPACE,{
      method:'POST',headers:{Cookie:'leadintel_session=test-session','Content-Type':'application/json'},body:JSON.stringify(body)
    }),env,{});
    assert.equal(response.status,200);return response.json();
  };
  const page={url:'https://manufacturer.example/team',text:'Jane Doe is the production director.'};
  const person={id:'jane',name:'Jane Doe',title:'Production director'};
  const contact={company:'Manufacturer',domain:'manufacturer.example',person};
  const verification={mode:'deep',evidence:[{...page,id:'evidence-1'}]};
  const reviewResponse=text=>Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text}]}]});
  globalThis.fetch=async(url,options)=>{
    const {hostname,pathname}=new URL(url);
    assert.equal(hostname,'api.perplexity.ai');
    const body=JSON.parse(options.body);calls.push(pathname);
    if(pathname==='/search')return Response.json({results:[{...page,title:'Company team',snippet:page.text},{url:'https://unrelated.example',title:'Other'}]});
    assert.equal(pathname,'/v1/agent');assert.equal(body.tools,undefined);assert.equal(body.model,'perplexity/sonar');
    if(body.input.includes('Cross-check the supplied evidence'))return reviewResponse(JSON.stringify({verdicts:[{evidence_id:'evidence-1',relevance:'strong',commercial_fit:'strong'}]}));
    return reviewResponse(JSON.stringify({reviewed_person_ids:['jane']}));
  };
  try{
    const market=await post('research-verification',verification);
    assert.equal(market.status,'complete');assert.equal(market.provider,'perplexity');assert.equal(market.web_search,false);
    const buyer=await post('contact-evidence-review',{...contact,people:[person],evidence:[{...page,excerpt:page.text}]});
    assert.equal(buyer.provider,'perplexity');assert.equal(buyer.supervisor.status,'complete');
    const grounded=await post('grounded-contact-search',contact);
    assert.equal(grounded.provider,'perplexity');assert.equal(grounded.web_search,true);assert.deepEqual(grounded.results.map(r=>r.url),[page.url]);
    delete db.services.perplexity;
    const disconnected=await post('research-verification',verification);
    assert.equal(disconnected.status,'unavailable');assert.equal(disconnected.provider,'perplexity');
    assert.deepEqual(calls,['/v1/agent','/v1/agent','/search']);
  }finally{globalThis.fetch=original;}
});

// 26 Dec 2026: the main researcher refused every request with 401 and the website scan ended without a score.
async function refusedPerplexityEnv(){
  const env=await makeEnv('anthropic'),db=env.DB;
  delete db.integrations.gemini;
  db.settings={primary_provider:'perplexity',secondary_provider:null};
  db.services={perplexity:{provider:'perplexity',encrypted_api_key:await encryptSecret('perplexity-test-key',await importAesKey(ENCRYPTION_KEY))}};
  return env;
}
const hosts=calls=>calls.map(url=>new URL(url).hostname);

test('a main researcher that refuses the key hands the fit score to the next connected engine',async()=>{
  for(const status of [401,402,403]){
    const originalFetch=globalThis.fetch,calls=[],env=await refusedPerplexityEnv();
    globalThis.fetch=async url=>{
      calls.push(String(url));
      if(String(url).includes('perplexity'))return new Response('{}',{status});
      return Response.json({output_text:'{"companies":[{"domain":"northstar.example","fit":62}]}'});
    };
    try{
      const response=await handleAiRoute(generationRequest('buyer-fit'),env,{}),payload=await response.json();
      assert.equal(response.status,200,JSON.stringify(payload));
      assert.match(payload.text,/62/);
      assert.deepEqual(payload.fallback,{status:'used',used:true,from:'perplexity',provider:'openai',reason:'provider_refused'});
      assert.deepEqual(hosts(calls),['api.perplexity.ai','api.openai.com']);
    }finally{globalThis.fetch=originalFetch;}
  }
});

test('a third connected engine answers when the first two are refused, and "none" asks nobody else',async()=>{
  const originalFetch=globalThis.fetch,calls=[],env=await refusedPerplexityEnv();
  globalThis.fetch=async url=>{
    calls.push(String(url));
    if(String(url).includes('perplexity'))return new Response('{}',{status:401});
    if(String(url).includes('openai'))return Response.json({error:{code:'insufficient_quota'}},{status:429});
    return Response.json({content:[{type:'text',text:'{"companies":[]}'}],stop_reason:'end_turn'});
  };
  try{
    const response=await handleAiRoute(generationRequest('buyer-fit'),env,{}),payload=await response.json();
    assert.equal(response.status,200,JSON.stringify(payload));
    assert.equal(payload.provider,'anthropic');
    assert.deepEqual([...new Set(hosts(calls))],['api.perplexity.ai','api.openai.com','api.anthropic.com']);
    calls.length=0;env.DB.settings={primary_provider:'perplexity',secondary_provider:'none'};
    const refused=await handleAiRoute(generationRequest('buyer-fit'),env,{});
    assert.equal(refused.status,502);assert.deepEqual(hosts(calls),['api.perplexity.ai']);
  }finally{globalThis.fetch=originalFetch;}
});
