import test from 'node:test';
import assert from 'node:assert/strict';
import {generateText,generateTextStream} from '../src/ai-provider.js';
import {reserveReasoning,sharedResearchPrefix,usageCostUsd} from '../src/company-list-spend.js';

// 24 Dec 2026: the final check was 70 to 80% of a list's AI cost, and about a third of each check was the customer's
// brief, sent again and paid in full for every company. Anthropic reuses a marked opening part at a small share of the
// price. These tests hold three things: the model reads the same text, only a truly shared part is marked, and the
// ledger prices written and reused tokens as the provider does.
const criteria={markets:['Denmark'],profile:{name:'Stålværk "A"'},references:['Søren & Co']};
const page=n=>({stage:'review',criteria,pages:[{url:'https://firm-'+n+'.example/',text:'Side '+n}],candidate:{company:'Firm '+n},instructions:'Check.'});
const base={provider:'anthropic',apiKey:'k',model:'claude-sonnet-5-5',system:'Rules',maxOutputTokens:100};
const reported={input_tokens:9000,cache_creation_input_tokens:0,cache_read_input_tokens:6000,output_tokens:700};

test('two companies share the same marked opening and the model reads the unchanged prompt',async()=>{
 const sent=[];
 const fetchImpl=async(_,init)=>{sent.push(JSON.parse(init.body));return Response.json({content:[{type:'text',text:'{}'}],usage:reported});};
 for(const n of [1,2]){
  const payload=JSON.stringify(page(n)),sharedPrefix=sharedResearchPrefix(page(n),payload);
  const result=await generateText({...base,prompt:payload,sharedPrefix,fetchImpl});
  const content=sent.at(-1).messages[0].content;
  assert.equal(content.map(part=>part.text).join(''),payload);
  assert.deepEqual(content.map(part=>part.cache_control),[{type:'ephemeral'},undefined]);
  assert.deepEqual(result.usage,{input_tokens:15000,output_tokens:700,cache_write_tokens:0,cache_read_tokens:6000});
 }
 assert.equal(sent[0].messages[0].content[0].text,sent[1].messages[0].content[0].text);
 assert.doesNotMatch(sent[0].messages[0].content[0].text,/firm-1|Firm 1/);
});

test('a prompt without a shared opening, or with one that does not match, is sent as before',async()=>{
 let body;const fetchImpl=async(_,init)=>{body=JSON.parse(init.body);return Response.json({content:[{type:'text',text:'ok'}],usage:{input_tokens:5,output_tokens:2}});};
 for(const sharedPrefix of [undefined,'','Other text']){
  const result=await generateText({...base,prompt:'Prompt text',sharedPrefix,fetchImpl});
  assert.equal(body.messages[0].content,'Prompt text');
  assert.deepEqual(result.usage,{input_tokens:5,output_tokens:2});
 }
 const plan={stage:'plan',criteria,previousQueries:[]};
 assert.equal(sharedResearchPrefix(plan,JSON.stringify(plan)),'');
});

test('a streamed answer reports written and reused tokens too',async()=>{
 const events=[
  ['message_start',{type:'message_start',message:{usage:{input_tokens:9000,cache_creation_input_tokens:6000,cache_read_input_tokens:0,output_tokens:1}}}],
  ['content_block_delta',{type:'content_block_delta',delta:{type:'text_delta',text:'ok'}}],
  ['message_delta',{type:'message_delta',delta:{stop_reason:'end_turn'},usage:{output_tokens:700}}]
 ].map(([name,data])=>'event: '+name+'\ndata: '+JSON.stringify(data)+'\n\n').join('');
 let body;const fetchImpl=async(_,init)=>{body=JSON.parse(init.body);return new Response(events,{headers:{'Content-Type':'text/event-stream'}});};
 const payload=JSON.stringify(page(1));
 const result=await generateTextStream({...base,prompt:payload,sharedPrefix:sharedResearchPrefix(page(1),payload),fetchImpl});
 assert.equal(body.messages[0].content[0].cache_control.type,'ephemeral');
 assert.deepEqual(result.usage,{input_tokens:15000,output_tokens:700,cache_write_tokens:6000,cache_read_tokens:0});
});

test('the ledger pays 5% for reused Sonnet input, 10% for Haiku and 125% for the first writing',()=>{
 const used=(model,usage)=>{const state={reasoningSpend:{used:0,limit:5e6}};reserveReasoning(state,model,'x'.repeat(40000),3500,{scout:true})(usage);return state.reasoningSpend.used;};
 const reused={input_tokens:15000,output_tokens:700,cache_read_tokens:6000,cache_write_tokens:0};
 const written={input_tokens:15000,output_tokens:700,cache_read_tokens:0,cache_write_tokens:6000};
 assert.equal(used('claude-sonnet-5-5',{input_tokens:15000,output_tokens:700}),37000);
 assert.equal(used('claude-sonnet-5-5',reused),9000*2+6000*.1+7000);
 assert.equal(used('claude-sonnet-5-5',written),9000*2+6000*2.5+7000);
 assert.equal(used('claude-haiku-5-5',reused),Math.ceil(900+60+350));
 // A model whose cached price is not listed is charged in full, never too little.
 assert.equal(used('gemini-3.8-flash',reused),used('gemini-3.8-flash',{input_tokens:15000,output_tokens:700}));
 assert.equal(usageCostUsd('claude-sonnet-5-5',reused),.0256);
});
