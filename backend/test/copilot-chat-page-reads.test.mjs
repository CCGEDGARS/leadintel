import test from 'node:test';
import assert from 'node:assert/strict';
import {shouldUseExternalResearch,runCopilotTurn} from '../src/copilot-service.js';

const context={company:{name:'Acme',website:'https://acme.example'},markets:['Latvia'],screen:{step:5,label:'Companies'}};
const answer=text=>JSON.stringify({answer:text,action_proposals:[],memory_candidates:[]});

// Audit 10 Dec 2026: "why did my Find buyers run fail" burned a web search on unrelated SEO pages.
test('a question about the user\'s own failed run never triggers web research',()=>{
  assert.equal(shouldUseExternalResearch({question:'Why did my last Find buyers run fail?',skillIds:['troubleshooting'],knowledge:{freshness:'stable'}}),false);
  assert.equal(shouldUseExternalResearch({question:'My company search stopped with an error, what went wrong?',skillIds:['troubleshooting'],knowledge:{freshness:'stable'}}),false);
  assert.equal(shouldUseExternalResearch({question:'Find Danish steel companies for research',skillIds:[],knowledge:{freshness:'stable'}}),true,'outward research stays allowed');
});

test('a failed-run question is answered from the workspace without a search call',async()=>{
  const env={COPILOT_TEST_CONTEXT:context,COPILOT_TEST_MEMORIES:[],COPILOT_TEST_PROVIDER:{
    key:'anthropic:claude-sonnet-5-5',
    async search(){throw new Error('no web search expected for a workspace failure question');},
    async generate(){return {provider:'anthropic',model:'claude-sonnet-5-5',text:answer('No failed run is recorded in the saved workspace.'),usage:{input_tokens:5,output_tokens:5}};}
  }};
  const result=await runCopilotTurn(env,{workspaceId:'w1',userId:'u1',role:'owner',question:'Why did my last Find buyers run fail?',currentScreen:{step:5,label:'Companies'}});
  assert.equal(result.search_calls,0);
  assert.equal(result.research_used,false);
  assert.equal(result.provider.effort,'medium','a failure question is analysis-grade');
});

test('an analysis-grade research question reads the top results and upgrades them to page extracts',async()=>{
  const reads=[];
  const env={COPILOT_TEST_CONTEXT:context,COPILOT_TEST_MEMORIES:[],
    COPILOT_TEST_PAGE_READER:async url=>{reads.push(url);return {url,markdown:'Official market report: Danish structural steel output grew in 2026. '.repeat(3)};},
    COPILOT_TEST_PROVIDER:{
      key:'anthropic:claude-sonnet-5-5',
      async search(){return {provider:'anthropic',model:'claude-sonnet-5-5',web_search:true,results:[{title:'Market report',url:'https://stats.example/steel-2026',description:'Summary only',date:'2026-11-01'},{title:'Industry news',url:'https://news.example/steel',description:'Summary only'}],usage:{input_tokens:2,output_tokens:2}};},
      async generate(options){if(/research_query/.test(options.system||''))return {provider:'anthropic',model:'claude-sonnet-5-5',text:JSON.stringify({research_query:'',answer:'',memory_candidates:[]}),usage:{input_tokens:1,output_tokens:1}};return {provider:'anthropic',model:'claude-sonnet-5-5',text:answer('Danish structural steel grew in 2026 [1].'),usage:{input_tokens:10,output_tokens:10}};}
    }};
  const result=await runCopilotTurn(env,{workspaceId:'w1',userId:'u1',role:'owner',question:'What are the current market growth statistics for structural steel in Denmark?',currentScreen:{step:4,label:'Market Strategy'}});
  assert.equal(reads.length,2,'both top sources are read');
  assert.equal(result.sources.filter(source=>source.evidenceKind==='page_extract').length,2);
  assert.ok(result.sources.every(source=>source.accessed_at||source.evidenceKind!=='page_extract'));
  const pageTools=result.research_tools.filter(tool=>tool.operation==='read_public_page');
  assert.equal(pageTools.length,2);
  assert.ok(pageTools.every(tool=>tool.status==='succeeded'&&tool.provider==='assistant_page_read'));
});

test('a failed page read keeps the search summary and records the failure honestly',async()=>{
  const env={COPILOT_TEST_CONTEXT:context,COPILOT_TEST_MEMORIES:[],
    COPILOT_TEST_PAGE_READER:async()=>{throw new Error('unreachable');},
    COPILOT_TEST_PROVIDER:{
      key:'anthropic:claude-sonnet-5-5',
      async search(){return {provider:'anthropic',model:'claude-sonnet-5-5',web_search:true,results:[{title:'Market report',url:'https://stats.example/steel-2026',description:'Summary only'}],usage:{input_tokens:2,output_tokens:2}};},
      async generate(options){if(/research_query/.test(options.system||''))return {provider:'anthropic',model:'claude-sonnet-5-5',text:JSON.stringify({research_query:'',answer:'',memory_candidates:[]}),usage:{input_tokens:1,output_tokens:1}};return {provider:'anthropic',model:'claude-sonnet-5-5',text:answer('Growth is reported but unverified.'),usage:{input_tokens:4,output_tokens:4}};}
    }};
  const result=await runCopilotTurn(env,{workspaceId:'w1',userId:'u1',role:'owner',question:'What are the current market growth statistics for structural steel in Denmark?',currentScreen:{step:4,label:'Market Strategy'}});
  assert.equal(result.sources[0].evidenceKind,'search_summary');
  const pageTools=result.research_tools.filter(tool=>tool.operation==='read_public_page');
  assert.equal(pageTools.length,1);
  assert.equal(pageTools[0].status,'failed');
});

test('simple no-reasoning turns never spend page reads',async()=>{
  const env={COPILOT_TEST_CONTEXT:context,COPILOT_TEST_MEMORIES:[],
    COPILOT_TEST_PAGE_READER:async()=>{throw new Error('no page read expected');},
    COPILOT_TEST_PROVIDER:{
      key:'anthropic:claude-sonnet-5-5',
      async search(){return {provider:'anthropic',model:'claude-sonnet-5-5',web_search:true,results:[{title:'Docs',url:'https://docs.example/current',description:'Summary'}],usage:{input_tokens:1,output_tokens:1}};},
      async generate(){return {provider:'anthropic',model:'claude-sonnet-5-5',text:answer('Check the settings page.'),usage:{input_tokens:1,output_tokens:1}};}
    }};
  const result=await runCopilotTurn(env,{workspaceId:'w1',userId:'u1',role:'owner',question:'What is the latest news in Danish industry?',currentScreen:{step:1,label:'Company & Market'}});
  assert.equal(result.research_tools.filter(tool=>tool.operation==='read_public_page').length,0);
  assert.equal(result.sources[0]?.evidenceKind,'search_summary');
});

// Codex P2 on PR 1227: failed page reads left research_status 'complete' while every source stayed a summary.
test('failed page reads mark the research incomplete and warn about unverified facts',async()=>{
  const env={COPILOT_TEST_CONTEXT:context,COPILOT_TEST_MEMORIES:[],
    COPILOT_TEST_PAGE_READER:async()=>{throw new Error('extraction unavailable');},
    COPILOT_TEST_PROVIDER:{
      key:'anthropic:claude-sonnet-5-5',
      async search(){return {provider:'anthropic',model:'claude-sonnet-5-5',web_search:true,results:[{title:'Market report',url:'https://stats.example/steel-2026',description:'Summary only'}],usage:{input_tokens:2,output_tokens:2}};},
      async generate(options){if(/research_query/.test(options.system||''))return {provider:'anthropic',model:'claude-sonnet-5-5',text:JSON.stringify({research_query:'',answer:'',memory_candidates:[]}),usage:{input_tokens:1,output_tokens:1}};return {provider:'anthropic',model:'claude-sonnet-5-5',text:answer('Growth continued in 2026 [1].'),usage:{input_tokens:10,output_tokens:10}};}
    }};
  const result=await runCopilotTurn(env,{workspaceId:'w1',userId:'u1',role:'owner',question:'What are the current market growth statistics for structural steel in Denmark?',currentScreen:{step:4,label:'Market Strategy'}});
  assert.equal(result.research_status,'incomplete');
  assert.match(result.answer,/external verification is incomplete/i);
  assert.ok(result.sources.every(source=>source.evidenceKind!=='page_extract'));
});
