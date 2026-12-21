import test from 'node:test';
import assert from 'node:assert/strict';
import * as spend from '../src/company-list-spend.js';
import {generateText} from '../src/ai-provider.js';

const astra='gpt-6.3-astra';
const setup={enabled:true,hasLocalPlan:true,configured:astra,provider:'openai',stage:'review',model:'gpt-6.1-sol'};
test('Astra is explicit opt-in for Scout reviews only, with unchanged bulk and workspace defaults',()=>{
 assert.equal(spend.scoutReviewModel?.(setup),astra);
 for(const variant of [{enabled:false},{hasLocalPlan:false},{configured:''},{configured:'unregistered'},{stage:'assess'},{stage:'plan'}])
  assert.equal(spend.scoutReviewModel?.({...setup,...variant}),setup.model);
 assert.throws(()=>spend.scoutReviewModel?.({...setup,provider:'anthropic'}),{code:'provider_missing'});
});
test('Astra charges standard or long-context rates and reserves before dispatch',()=>{
 assert.equal(spend.usageCostUsd(astra,{input_tokens:1000,output_tokens:1000}),null);
 assert.equal(spend.usageCostUsd(astra,{input_tokens:1000,output_tokens:1000},{scout:true}),0.048);
 assert.equal(spend.usageCostUsd(astra,{input_tokens:272001,output_tokens:1000},{scout:true}),4.412);
 const short={reasoningSpend:{used:0,limit:1000000}};
 const settle=spend.reserveReasoning(short,astra,'sample',3500,{scout:true});
 assert.equal(short.reasoningSpend.used,142620);
 assert.throws(()=>settle({input_tokens:1000,output_tokens:1000}),{code:'scout_spend_unknown'});
 assert.equal(short.reasoningSpend.used,142620);
 settle({input_tokens:100,output_tokens:1000});
 assert.equal(short.reasoningSpend.used,41000);
 const long={reasoningSpend:{used:0,limit:1000000}};
 assert.throws(()=>spend.reserveReasoning(long,astra,'x'.repeat(272000),3500,{scout:true}),{code:'research_spend'});
 assert.equal(long.reasoningSpend.used,0);
});
test('OpenAI review dispatch uses Astra and low effort without sending a network request',async()=>{
 let request;
 const result=await generateText({provider:'openai',model:astra,apiKey:'fixture-only',prompt:'Review this test lead.',reasoningEffort:'low',
  fetchImpl:async(url,init)=>{request={url,body:JSON.parse(init.body)};return Response.json({output:[{type:'message',content:[{type:'output_text',text:'fixture review'}]}],usage:{input_tokens:12,output_tokens:8}});}});
 assert.equal(request.url,'https://api.openai.com/v1/responses');
 assert.equal(request.body.model,astra);
 assert.equal(request.body.reasoning.effort,'low');
 assert.equal(result.text,'fixture review');
});
