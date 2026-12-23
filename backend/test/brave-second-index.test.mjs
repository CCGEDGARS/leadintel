import test from 'node:test';
import assert from 'node:assert/strict';
import {secondIndexRead,dropUnreadSecondIndex,braveCountry,braveSearchOn,searchBrave,withBraveSearch,BRAVE_LIST_CAP,BRAVE_SEARCH_PRICE_USD_MICROS} from '../src/brave-request.js';

const db=()=>{const rows=[];return {rows,prepare:()=>({bind:(...values)=>({run:async()=>{rows.push(values);return {meta:{changes:1}};}})})};};
const on=()=>({SCOUT_SECOND_INDEX:'brave',BRAVE_SEARCH_API_KEY:'test-key',DB:db()});
const answer=urls=>async(url,init)=>{answer.calls.push({url:String(url),token:init.headers['X-Subscription-Token']});return Response.json({web:{results:urls.map(u=>({url:u,title:'<strong>Name</strong>',description:'text'}))}});};
answer.calls=[];

test('the second index is off without the switch or without the key',async()=>{
 assert.equal(braveSearchOn({SCOUT_SECOND_INDEX:'brave'}),false);
 assert.equal(braveSearchOn({BRAVE_SEARCH_API_KEY:'k'}),false);
 const base=async()=>['unchanged'];
 assert.equal(withBraveSearch(base,{env:{SCOUT_SECOND_INDEX:'brave'}}),base);
 const sent=[];
 assert.deepEqual(await searchBrave({DB:db()},'w',{query:'q',fetchImpl:async()=>{sent.push(1);}}),{status:'off',results:[],micros:0});
 assert.equal(sent.length,0);
});

test('country names become two-letter codes',()=>{
 assert.equal(braveCountry('Denmark'),'DK');assert.equal(braveCountry('germany'),'DE');assert.equal(braveCountry('Nowhere'),'');
});

test('one search sends the key in the header, the country code, and records one priced receipt',async()=>{
 const env=on();answer.calls=[];
 const found=await searchBrave(env,'workspace-a',{query:'steel halls',country:'Denmark',fetchImpl:answer(['https://alpha.example/','http://plain.example/'])});
 assert.equal(found.status,'succeeded');assert.equal(found.micros,BRAVE_SEARCH_PRICE_USD_MICROS);
 assert.deepEqual(found.results.map(r=>r.url),['https://alpha.example/']);
 assert.deepEqual(found.results[0],{url:'https://alpha.example/',searchProvider:'brave'},'no Brave title or description is kept');
 const call=new URL(answer.calls[0].url);
 assert.equal(call.searchParams.get('country'),'DK');assert.equal(call.searchParams.get('q'),'steel halls');
 assert.equal(answer.calls[0].token,'test-key');assert.ok(!answer.calls[0].url.includes('test-key'));
 assert.equal(env.DB.rows.length,1);
 const saved=JSON.parse(env.DB.rows[0][5]);
 assert.equal(saved.outcome,'succeeded');assert.equal(saved.listPriceUsdMicros,BRAVE_SEARCH_PRICE_USD_MICROS);
 assert.ok(!JSON.stringify(env.DB.rows).includes('test-key'));
});

test('a refusal or a network failure costs nothing and never throws',async()=>{
 const env=on();
 assert.deepEqual(await searchBrave(env,'w',{query:'q',fetchImpl:async()=>Response.json({error:'no'},{status:429})}),{status:'failed',httpStatus:429,results:[],micros:0});
 assert.deepEqual(await searchBrave(env,'w',{query:'q',fetchImpl:async()=>{throw Error('network');}}),{status:'failed',results:[],micros:0});
 assert.deepEqual(env.DB.rows.map(r=>JSON.parse(r[5]).outcome),['rate_limited_upstream','network_error']);
});

test('a list search keeps the first index rows first, adds new websites, counts cost and stops at the cap',async()=>{
 const env=on(),state={},ledger={used:0},seen=[];
 const first=async q=>{seen.push(q);return [{url:'https://www.alpha.example/about',searchProvider:'openai'}];};
 const search=withBraveSearch(first,{env,workspaceId:'w',state,market:'Denmark',spend:()=>ledger,fetchImpl:answer(['https://alpha.example/','https://beta.example/'])});
 const rows=await search('hall builders');
 assert.deepEqual(rows.map(r=>r.url),['https://www.alpha.example/about','https://beta.example/']);
 assert.deepEqual(rows.searchProviders,['openai','brave']);
 assert.equal(ledger.used,BRAVE_SEARCH_PRICE_USD_MICROS);
 assert.deepEqual(state.secondIndex,{provider:'brave',calls:1,micros:BRAVE_SEARCH_PRICE_USD_MICROS,added:1,hosts:['beta.example']});
 answer.calls=[];
 assert.deepEqual((await search('"Alpha A/S" Denmark (site:datacvr.virk.dk OR site:proff.dk) employees')).map(r=>r.url),['https://www.alpha.example/about']);
 assert.equal(answer.calls.length,0,'register lookups stay on the first index');
 for(let i=1;i<BRAVE_LIST_CAP;i++)await search('query '+i);
 assert.equal(state.secondIndex.calls,BRAVE_LIST_CAP);
 answer.calls=[];await search('one more');
 assert.equal(answer.calls.length,0,'nothing is sent past the cap');
});

test('a failing second index leaves the first result untouched',async()=>{
 const env=on(),result=Object.assign([{url:'https://alpha.example/'}],{marker:true});
 const search=withBraveSearch(async()=>result,{env,workspaceId:'w',state:{},fetchImpl:async()=>{throw Error('down');}});
 assert.equal(await search('q'),result);
});

test('when a list ends, addresses only Brave supplied and nobody read are removed; a read company stays',()=>{
 const state={secondIndex:{provider:'brave',calls:2,micros:10000,added:3,hosts:['beta.example','gamma.example','delta.example']},
  pending:[{url:'https://www.beta.example/'},{url:'https://own.example/'}],
  seen:['https://beta.example/','https://www.gamma.example/about','https://delta.example/','https://own.example/'],
  reviews:[{url:'https://gamma.example/about',reason:'could not be read'},{url:'https://delta.example/',reason:'refused'}]};
 secondIndexRead(state,'https://www.delta.example/company');
 assert.equal(dropUnreadSecondIndex(state),4);
 assert.deepEqual(state.pending,[{url:'https://own.example/'}]);
 assert.deepEqual(state.seen,['https://delta.example/','https://own.example/']);
 assert.deepEqual(state.reviews,[{url:'https://delta.example/',reason:'refused'}]);
 assert.equal(state.secondIndex.hosts,undefined);assert.equal(state.secondIndex.removed,4);
 assert.ok(!JSON.stringify(state).includes('beta.example')&&!JSON.stringify(state).includes('gamma.example'));
 assert.equal(dropUnreadSecondIndex(state),0);assert.equal(dropUnreadSecondIndex({}),0);
});
