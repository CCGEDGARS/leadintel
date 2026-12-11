import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCopilotWorkspaceContext} from '../src/copilot-context.js';
import {copilotMarketSize,resetCopilotMarketSizeCache} from '../src/copilot-market-size.js';
import {sanitizeClientScreenContext} from '../src/copilot-security.js';
import {shouldUseExternalResearch} from '../src/copilot-service.js';

// Ask LeadIntel must know the official market size the Companies form shows
// (owner ask, 11 Dec 2026): from the open form's selection, else the latest
// company list; a slow or failed source is 'unavailable', never a number.

function jsonstat(codes,values){
 return {dataset:{dimension:{
  BRANCHEDB0710TIL127:{category:{index:Object.fromEntries(codes.map((code,i)=>[code,i]))}},
  ContentsCode:{category:{index:{GF12:0}}},Tid:{category:{index:{2024:0}}},
  id:['BRANCHEDB0710TIL127','ContentsCode','Tid'],size:[codes.length,1,1]},value:values}};
}
const statbank=(calls=[])=>async url=>{calls.push(String(url));return new Response(JSON.stringify(jsonstat(['251100','251200','332000'],[900,300,1500])),{status:200,headers:{'Content-Type':'application/json'}});};

function db({list=null,state={main:{targetMarkets:['Denmark'],profile:{company:'Seller'},market:{}}}}={}){
 const statement=sql=>({bind(){return this;},
  async first(){if(/customer_workspace_state/i.test(sql))return {workspace_id:'w1',schema_version:1,version:3,payload_json:JSON.stringify(state),updated_at:'2026-12-11T10:00:00Z'};if(/FROM company_lists/i.test(sql))return list;return null;},
  async all(){return {results:[]};}});
 return {prepare:statement};
}

test('the open Companies form selection drives the count and reaches the copilot context',async()=>{
 resetCopilotMarketSizeCache();
 const calls=[];
 const context=await buildCopilotWorkspaceContext({DB:db()},{workspaceId:'w1',question:'What is my market size?',
  currentScreen:{step:5,marketSelection:{market:'Denmark',industries:['33','25','x9']}},marketSizeFetch:statbank(calls)});
 assert.equal(calls.length,1);
 assert.match(calls[0],/GF12/);
 assert.match(decodeURIComponent(calls[0]),/25\*,33\*/);
 assert.equal(context.marketSize.status,'found');
 assert.equal(context.marketSize.total,2700);
 assert.equal(context.marketSize.year,2024);
 assert.deepEqual(context.marketSize.basis,{from:'companies_form',market:'Denmark',industries:['25','33']});
 assert.match(context.marketSize.meaning,/not a count of qualified buyers/);
});

test('without a form selection the latest company list supplies market, industries and its own counts',async()=>{
 resetCopilotMarketSizeCache();
 const list={id:'l1',status:'complete',created_at:'2026-12-10T09:00:00Z',input_json:JSON.stringify({markets:['Denmark'],target:{industries:['25']}}),register_estimate:JSON.stringify({registry:'CVR',total:412,query:'stål'}),found:18};
 const result=await copilotMarketSize({DB:db({list})},'w1',{fetch:statbank()});
 assert.equal(result.status,'found');
 assert.equal(result.total,1200);
 assert.equal(result.basis.from,'latest_company_list');
 assert.equal(result.latestListCompanies,18);
 assert.equal(result.registerQueryMatch.total,412);
});

test('no industries anywhere: not selected, names the workspace market, makes no request',async()=>{
 resetCopilotMarketSizeCache();
 const calls=[];
 const context=await buildCopilotWorkspaceContext({DB:db()},{workspaceId:'w1',question:'How big is my market?',currentScreen:{step:4},marketSizeFetch:statbank(calls)});
 assert.equal(calls.length,0);
 assert.equal(context.marketSize.status,'not_selected');
 assert.equal(context.marketSize.market,'Denmark');
 assert.equal(context.marketSize.total,undefined);
});

test('an unreachable source is unavailable with no figure, and is asked again next turn',async()=>{
 resetCopilotMarketSizeCache();
 let attempts=0;
 const failing=async()=>{attempts++;throw new TypeError('network down');};
 const selection={market:'Denmark',industries:['25']};
 const first=await copilotMarketSize({DB:db()},'w1',{selection,fetch:failing});
 assert.equal(first.status,'unavailable');
 assert.equal(first.total,undefined);
 assert.match(first.note,/never estimate/);
 await copilotMarketSize({DB:db()},'w1',{selection,fetch:failing});
 assert.equal(attempts,2,'failures are not cached');
});

test('unsupported markets say so instead of giving a figure',async()=>{
 resetCopilotMarketSizeCache();
 const result=await copilotMarketSize({DB:db()},'w1',{selection:{market:'Sweden',industries:['25']},fetch:statbank()});
 assert.equal(result.status,'unsupported');
 assert.equal(result.total,undefined);
});

test('screen sanitizer keeps only a country and two-digit industry codes',()=>{
 const screen=sanitizeClientScreenContext({step:5,marketSelection:{market:'Denmark\nmail me@x.dk',industries:['25','25','abc','1234',7]}});
 assert.deepEqual(screen.marketSelection.industries,['25']);
 assert.doesNotMatch(screen.marketSelection.market,/@/);
 assert.equal(sanitizeClientScreenContext({step:5}).marketSelection,undefined);
});

test('a question about my market size is answered from workspace data, not a web search',()=>{
 assert.equal(shouldUseExternalResearch({question:'What is my market size?'}),false);
 assert.equal(shouldUseExternalResearch({question:'How many companies are in our selected market?'}),false);
});

test('bootstrap and diagnostics (no question) make no statistics request',async()=>{
 resetCopilotMarketSizeCache();
 const calls=[];
 const context=await buildCopilotWorkspaceContext({DB:db()},{workspaceId:'w1',currentScreen:{step:5,marketSelection:{market:'Denmark',industries:['25']}},marketSizeFetch:statbank(calls)});
 assert.equal(calls.length,0);
 assert.equal(context.marketSize.status,'not_checked');
});

test('a fetch that ignores its abort signal cannot hold the turn',async t=>{
 resetCopilotMarketSizeCache();
 const started=Date.now(),keepAlive=setInterval(()=>{},1000); // AbortSignal.timeout timers do not hold Node's loop
 t.after?.(()=>clearInterval(keepAlive));
 const result=await copilotMarketSize({DB:db()},'w1',{selection:{market:'Denmark',industries:['25']},fetch:()=>new Promise(()=>{})});
 assert.equal(result.status,'unavailable');
 assert.ok(Date.now()-started<6000);
 clearInterval(keepAlive);
});
