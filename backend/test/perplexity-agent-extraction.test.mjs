import test from 'node:test';
import assert from 'node:assert/strict';
import {extractPerplexityEvidence} from '../src/perplexity-request.js';

// Response shape recorded from a live POST https://api.perplexity.ai/v1/agent on 30 November 2026
// (model perplexity/sonar, no tools). Sonar Chat Completions (/chat/completions) answers HTTP 403
// "chat_completions_not_available" since its support ended on 27 September 2026.
const completed=text=>({id:'resp_test',object:'response',status:'completed',model:'perplexity/sonar',tools:[],incomplete_details:null,
 output:[{id:'msg_test',type:'message',role:'assistant',status:'completed',content:[{type:'output_text',annotations:[],text}]}],
 usage:{input_tokens:107,output_tokens:55,total_tokens:162}});
const recorder=reply=>{const calls=[];return {calls,fetchImpl:async(url,options)=>{calls.push({url:String(url),options,body:JSON.parse(options.body)});return reply();}};};

test('Perplexity dossier extraction calls the Agent API without web search and returns the model text',async()=>{
 const json='{"facts":[{"text":"Example Steel A/S employs 120 people.","passage":"P1"}]}';
 const {calls,fetchImpl}=recorder(()=>Response.json(completed(json)));
 const result=await extractPerplexityEvidence({apiKey:'pplx-test',model:'sonar',prompt:'Passages: [P1] Example Steel A/S employs 120 people.',fetchImpl});
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,'https://api.perplexity.ai/v1/agent');
 assert.equal(new Headers(calls[0].options.headers).get('Authorization'),'Bearer pplx-test');
 // The endpoint rejects unknown fields (HTTP 400), and a request with a model and no tools does not search.
 assert.deepEqual(Object.keys(calls[0].body).sort(),['input','instructions','max_output_tokens','model']);
 assert.equal(calls[0].body.model,'perplexity/sonar');
 assert.equal(calls[0].body.max_output_tokens,3000);
 assert.match(calls[0].body.instructions,/only from the supplied passages/);
 assert.match(calls[0].body.input,/Example Steel/);
 assert.deepEqual(result,{text:json,usage:{input_tokens:107,output_tokens:55}});
});

test('a provider/model identifier is sent unchanged',async()=>{
 const {calls,fetchImpl}=recorder(()=>Response.json(completed('{}')));
 await extractPerplexityEvidence({apiKey:'k',model:'anthropic/claude-haiku-5-5',prompt:'p',fetchImpl});
 assert.equal(calls[0].body.model,'anthropic/claude-haiku-5-5');
});

test('a refused request keeps its HTTP status for the dossier receipt',async()=>{
 const {fetchImpl}=recorder(()=>Response.json({error:{message:'Sonar is now the Agent API.',type:'chat_completions_not_available',code:403}},{status:403}));
 await assert.rejects(extractPerplexityEvidence({apiKey:'k',model:'sonar',prompt:'p',fetchImpl}),/Perplexity extraction request failed \(403\)/);
});

test('an unfinished or empty answer is not accepted as an extraction',async()=>{
 for(const payload of [{...completed('{}'),status:'incomplete',incomplete_details:{reason:'max_output_tokens'}},{...completed(''),output:[]},{...completed('')}]){
  const {fetchImpl}=recorder(()=>Response.json(payload));
  await assert.rejects(extractPerplexityEvidence({apiKey:'k',model:'sonar',prompt:'p',fetchImpl}),/Incomplete Perplexity extraction/);
 }
});
