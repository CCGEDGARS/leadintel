import test from 'node:test';
import assert from 'node:assert/strict';
import {answerReasoningEffort,runCopilotTurn} from '../src/copilot-service.js';
import {usageCostUsd} from '../src/company-list-spend.js';

const context={company:{name:'Acme',website:'https://acme.example'},markets:['Latvia'],screen:{step:4,label:'Market Strategy'}};

// Owner decision, 10 Dec 2026: analysis-grade questions get real reasoning; simple help keeps the fast no-reasoning path.
test('analysis skills and long or multi-part questions route to medium effort, simple help stays at none',()=>{
  assert.equal(answerReasoningEffort(['troubleshooting'],'Why did my run stop?'),'medium');
  assert.equal(answerReasoningEffort(['lead_qualification'],'Explain the fit score'),'medium');
  assert.equal(answerReasoningEffort(['market_intelligence'],'Interpret the Denmark evidence'),'medium');
  assert.equal(answerReasoningEffort(['product_help'],'What does this button do?'),'none');
  assert.equal(answerReasoningEffort(['business_adviser'],'What is positioning in sales?'),'none');
  assert.equal(answerReasoningEffort(['product_help'],'What does this do? And how do I undo it?'),'medium','two question marks mean a multi-part question');
  assert.equal(answerReasoningEffort(['product_help'],'x'.repeat(241)),'medium','a long brief deserves reasoning');
});

test('a troubleshooting turn generates its answer at medium effort with the larger output budget and reports estimated cost',async()=>{
  const generateOptions=[];
  const env={COPILOT_TEST_CONTEXT:context,COPILOT_TEST_MEMORIES:[],COPILOT_TEST_PROVIDER:{
    key:'anthropic:claude-sonnet-5-5',
    async search(){throw new Error('no research expected');},
    async generate(options){generateOptions.push({effort:options.reasoningEffort,maxOutputTokens:options.maxOutputTokens});return {provider:'anthropic',model:'claude-sonnet-5-5',text:JSON.stringify({answer:'The last run stopped at the provider step.',action_proposals:[],memory_candidates:[]}),usage:{input_tokens:1000,output_tokens:1000}};}
  }};
  const result=await runCopilotTurn(env,{workspaceId:'w1',userId:'u1',role:'owner',question:'Why did my last run stop with an error?',currentScreen:{step:5,label:'Companies'}});
  const answerCall=generateOptions.at(-1);
  assert.equal(answerCall.effort,'medium');
  assert.equal(answerCall.maxOutputTokens,3200);
  assert.equal(result.provider.effort,'medium');
  assert.equal(result.cost.estimated_usd,usageCostUsd('claude-sonnet-5-5',result.usage));
  assert.ok(result.cost.estimated_usd>0,'a priced model reports a positive estimate');
});

test('a simple product question keeps the no-reasoning path and the original output budget',async()=>{
  const generateOptions=[];
  const env={COPILOT_TEST_CONTEXT:context,COPILOT_TEST_MEMORIES:[],COPILOT_TEST_PROVIDER:{
    key:'openai:gpt-test',
    async search(){throw new Error('no research expected');},
    async generate(options){generateOptions.push({effort:options.reasoningEffort,maxOutputTokens:options.maxOutputTokens});return {provider:'openai',model:'gpt-test',text:JSON.stringify({research_query:'',answer:'It opens Market Strategy.',action_proposals:[],memory_candidates:[]}),usage:{input_tokens:10,output_tokens:10}};}
  }};
  const result=await runCopilotTurn(env,{workspaceId:'w1',userId:'u1',role:'owner',question:'What does this button do?',currentScreen:{step:4,label:'Market Strategy'}});
  const answerCall=generateOptions.at(-1);
  assert.equal(answerCall.effort,'none');
  assert.equal(answerCall.maxOutputTokens,2200);
  assert.equal(result.cost.estimated_usd,null,'an unpriced model reports null, never an invented price');
});

test('usageCostUsd prices recorded tokens at the configured rate and returns null for unknown models',()=>{
  assert.equal(usageCostUsd('claude-sonnet-5-5',{input_tokens:1000,output_tokens:1000}),0.012);
  assert.equal(usageCostUsd('gpt-test',{input_tokens:1000,output_tokens:1000}),null);
});
