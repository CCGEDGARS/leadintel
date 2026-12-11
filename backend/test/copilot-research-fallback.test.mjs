import test from 'node:test';
import assert from 'node:assert/strict';
import {runCopilotTurn} from '../src/copilot-service.js';

// 11 Dec 2026, Edgars: "make additional research if needed using AI first and Firecrawl if needed".
const context={company:{name:'Acme',website:'https://acme.example'},markets:['Latvia'],screen:{step:4,label:'Market Strategy'}};
const answer=text=>JSON.stringify({answer:text,action_proposals:[],memory_candidates:[]});
const question='What are the current market growth statistics for structural steel in Denmark?';
const generate=async options=>/research_query/.test(options.system||'')
  ?{provider:'anthropic',model:'claude-sonnet-5-5',text:JSON.stringify({research_query:'',answer:'',memory_candidates:[]}),usage:{input_tokens:1,output_tokens:1}}
  :{provider:'anthropic',model:'claude-sonnet-5-5',text:answer('Danish steel output grew [1].'),usage:{input_tokens:4,output_tokens:4}};
const firecrawlRows={provider:'firecrawl',model:'',web_search:true,results:[{title:'Statistics Denmark',url:'https://dst.example/steel',description:'Output index 2026'}]};

test('AI search runs first; Firecrawl is not called when AI search finds sources',async()=>{
  const order=[];
  const env={COPILOT_TEST_CONTEXT:context,COPILOT_TEST_MEMORIES:[],COPILOT_TEST_PAGE_READER:async url=>({url,markdown:'Official page text about Danish steel output in 2026. '.repeat(2)}),COPILOT_TEST_PROVIDER:{key:'anthropic:claude-sonnet-5-5',
    async search(){order.push('ai');return {provider:'anthropic',model:'claude-sonnet-5-5',web_search:true,results:[{title:'Report',url:'https://stats.example/a',description:'Summary'}]};},
    async searchFallback(){order.push('firecrawl');return firecrawlRows;},generate}};
  const result=await runCopilotTurn(env,{workspaceId:'w1',userId:'u1',role:'owner',question,currentScreen:context.screen});
  assert.deepEqual(order,['ai']);
  assert.equal(result.research_status,'complete');
  assert.equal(result.research_offer,undefined,'no deep research offer when evidence was found');
});

test('Firecrawl search runs only when the AI search fails, and its sources reach the answer',async()=>{
  const order=[];
  const env={COPILOT_TEST_CONTEXT:context,COPILOT_TEST_MEMORIES:[],COPILOT_TEST_PAGE_READER:async url=>({url,markdown:'Official page text about Danish steel output in 2026. '.repeat(2)}),COPILOT_TEST_PROVIDER:{key:'anthropic:claude-sonnet-5-5',
    async search(){order.push('ai');throw new Error('anthropic search unavailable');},
    async searchFallback(){order.push('firecrawl');return firecrawlRows;},generate}};
  const result=await runCopilotTurn(env,{workspaceId:'w1',userId:'u1',role:'owner',question,currentScreen:context.screen});
  assert.equal(order[0],'ai');assert.equal(order[1],'firecrawl');
  assert.ok(result.sources.some(source=>source.url==='https://dst.example/steel'));
  const searches=result.research_tools.filter(tool=>tool.operation==='web_search');
  assert.equal(searches[0].status,'failed');
  assert.equal(searches[1].routing.role,'firecrawl_fallback');
  assert.equal(searches[1].provider,'firecrawl');
});

test('Firecrawl search also covers an AI search that returned nothing',async()=>{
  const order=[];
  const env={COPILOT_TEST_CONTEXT:context,COPILOT_TEST_MEMORIES:[],COPILOT_TEST_PAGE_READER:async url=>({url,markdown:'Official page text about Danish steel output in 2026. '.repeat(2)}),COPILOT_TEST_PROVIDER:{key:'anthropic:claude-sonnet-5-5',
    async search(){order.push('ai');return {provider:'anthropic',web_search:true,results:[]};},
    async searchFallback(){order.push('firecrawl');return firecrawlRows;},generate}};
  const result=await runCopilotTurn(env,{workspaceId:'w1',userId:'u1',role:'owner',question,currentScreen:context.screen});
  assert.deepEqual(order.slice(0,2),['ai','firecrawl']);
  assert.ok(result.sources.some(source=>source.url==='https://dst.example/steel'));
  assert.equal(result.research_tools.find(tool=>tool.operation==='web_search').status,'no_results');
});

test('when AI and Firecrawl both find nothing, the answer offers deep research with its $5 checkpoint',async()=>{
  const env={COPILOT_TEST_CONTEXT:context,COPILOT_TEST_MEMORIES:[],COPILOT_TEST_PROVIDER:{key:'anthropic:claude-sonnet-5-5',
    async search(){throw new Error('ai search unavailable');},
    async searchFallback(){throw new Error('firecrawl unavailable');},generate}};
  const result=await runCopilotTurn(env,{workspaceId:'w1',userId:'u1',role:'owner',question,currentScreen:context.screen});
  assert.equal(result.research_status,'incomplete');
  assert.deepEqual(result.research_offer,{kind:'deep_research',budget_usd:5});
  assert.match(result.answer,/Research deeper/);
});

test('a provider without a fallback keeps the old behaviour',async()=>{
  const env={COPILOT_TEST_CONTEXT:context,COPILOT_TEST_MEMORIES:[],COPILOT_TEST_PROVIDER:{key:'anthropic:claude-sonnet-5-5',
    async search(){throw new Error('ai search unavailable');},generate}};
  const result=await runCopilotTurn(env,{workspaceId:'w1',userId:'u1',role:'owner',question,currentScreen:context.screen});
  assert.equal(result.research_status,'incomplete');
  assert.equal(result.research_tools.filter(tool=>tool.operation==='web_search').length,1);
});
