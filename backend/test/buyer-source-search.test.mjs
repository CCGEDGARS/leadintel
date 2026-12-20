import test from 'node:test';
import assert from 'node:assert/strict';
import {createBuyerSourceSearch} from '../src/buyer-source-search.js';
test('a per-query abort stops that request without poisoning the shared search owner',async()=>{
 let calls=0,fallback=0;const aborted=new AbortController();aborted.abort(Error('Source operation expired'));
 const search=createBuyerSourceSearch({},'w',{credential:async()=>({apiKey:'fixture'}),fetchImpl:async()=>{calls++;return Response.json({success:true,data:[{url:'https://company.example/team'}]});},grounded:async()=>{fallback++;return {status:'complete',results:[]};}});
 await assert.rejects(search('expired',{signal:aborted.signal}),/Source operation expired/);assert.equal(calls,0);assert.equal(fallback,0);
 assert.equal((await search('next'))[0].url,'https://company.example/team');assert.equal(calls,1);
});
test('a per-query signal cannot override cancellation of the shared search scope',async()=>{
 const parent=new AbortController(),query=new AbortController();parent.abort(Error('Research scope ended'));
 const search=createBuyerSourceSearch({},'w',{signal:parent.signal,credential:async()=>assert.fail('Canceled scopes cannot request a credential'),grounded:async()=>assert.fail('Canceled scopes cannot start a fallback')});
 await assert.rejects(search('person',{signal:query.signal}),/Research scope ended/);
});
test('automatic public search falls back when Firecrawl is missing and records the actual source',async()=>{
 const trace=[],queries=[];const search=createBuyerSourceSearch({},'workspace',{observe:r=>trace.push(r),credential:async()=>{throw Error('not configured');},grounded:async(e,w,q)=>{queries.push([w,q]);return {status:'complete',results:[{url:'https://industry.example/event',description:'Anna Buyer at Example'}]};},fetchImpl:()=>{throw Error('No extractor call expected');}});
 const rows=await search('"Anna Buyer" "Example"');assert.equal(rows[0].searchProvider,'grounded');assert.equal(queries[0][0],'workspace');assert.ok(trace.some(r=>r.provider==='firecrawl'&&r.status==='skipped'));assert.ok(trace.some(r=>r.provider==='grounded'&&r.status==='succeeded'));
});
test('an exhausted Firecrawl account is not retried for every person; source failures do not become empty successes',async()=>{
 let calls=0;const search=createBuyerSourceSearch({},'w',{credential:async()=>({apiKey:'fixture'}),fetchImpl:async()=>{calls++;return new Response('{}',{status:402});},grounded:async()=>{throw Error('Grounded unavailable');}});
 await assert.rejects(search('first'),/unavailable/i);await assert.rejects(search('second'),/unavailable/i);assert.equal(calls,1);
});
test('successful empty public searches remain distinct from provider failure and cancellation blocks fallback',async()=>{
 let fallback=0,canceled=false;const search=createBuyerSourceSearch({},'w',{guard:async()=>{if(canceled)throw Error('Canceled');},credential:async()=>({apiKey:'fixture'}),fetchImpl:async()=>{canceled=true;return new Response('{}',{status:503});},grounded:async()=>{fallback++;return {status:'complete',results:[]};}});
 await assert.rejects(search('person'),/Canceled/);assert.equal(fallback,0);
 const empty=createBuyerSourceSearch({},'w',{credential:async()=>({apiKey:'fixture'}),fetchImpl:async()=>new Response(JSON.stringify({success:true,data:[]})),grounded:async()=>{throw Error('offline');}});assert.deepEqual(await empty('person'),[]);
});
test('a blocked AI search never calls the provider and preserves any primary results',async()=>{
 const options={beforeGrounded:async()=>{throw Error('Search allowance reached');},grounded:async()=>assert.fail('Unexpected paid call')};
 const fallback=createBuyerSourceSearch({},'w',{...options,credential:async()=>{throw Error('Missing');}});
 await assert.rejects(fallback('next'),/allowance/);
 const primary=createBuyerSourceSearch({},'w',{...options,credential:async()=>({apiKey:'fixture'}),fetchImpl:async()=>Response.json({success:true,data:[{url:'https://example.org'}]})});
 assert.equal((await primary('next',{diversify:true}))[0].url,'https://example.org');
});
test('a website lookup asks only the Firecrawl web index and never an AI web search',async()=>{
 const asked=[];let grounded=0,fail=false;
 const search=createBuyerSourceSearch({},'w',{purpose:'company_list',preferGrounded:true,scrapeResults:false,credential:async()=>({apiKey:'fixture'}),perplexityCredential:async()=>({apiKey:'fixture'}),
  fetchImpl:async url=>{asked.push(String(url).includes('perplexity')?'perplexity':'firecrawl');if(fail)return new Response('{}',{status:503});return Response.json({success:true,data:{web:[{url:'https://www.ncc.com/'}]}});},
  grounded:async()=>{grounded++;return {status:'complete',results:[{url:'https://directory.example/ncc'}]};}});
 const rows=await search('NCC DANMARK A/S Denmark',{limit:5,websiteLookup:true});
 assert.equal(rows[0].url,'https://www.ncc.com/');assert.deepEqual(rows.searchProviders,['firecrawl']);assert.deepEqual(asked,['firecrawl']);assert.equal(grounded,0);
 fail=true;const none=await search('Elcon A/S Denmark',{limit:5,websiteLookup:true});
 assert.equal(none.length,0);assert.equal(grounded,0,'a failed lookup must not spend the AI budget on a web search');
});

test('Scout company seeds put Firecrawl last without widening LinkedIn or ordinary routing',async()=>{
 const calls=[];let result='grounded';
 const search=createBuyerSourceSearch({},'w',{purpose:'company_list',scrapeResults:false,
  perplexityCredential:async()=>({apiKey:'fixture'}),credential:async()=>({apiKey:'fixture'}),scoutGroundedAvailable:async()=>true,
  beforeGrounded:async()=>{calls.push('reserve');return 3;},afterGrounded:async(_,ticket)=>{assert.equal(ticket,3);calls.push('settle');},
  grounded:async()=>{calls.push('grounded');return {status:'complete',provider:'openai',web_search:true,results:result==='grounded'?[{url:'https://manufacturer.example/'}]:[]};},
  fetchImpl:async url=>{if(String(url).includes('perplexity')){calls.push('perplexity');return Response.json({results:result==='perplexity'?[{url:'https://index.example/'}]:[]});}
   calls.push('firecrawl');return Response.json({success:true,data:{web:[{url:'https://fallback.example/'}]}});}});
 assert.equal((await search('Norwegian manufacturers',{scoutFirst:true}))[0].searchProvider,'openai');
 assert.deepEqual(calls.splice(0),['perplexity','reserve','grounded','settle']);
 result='perplexity';assert.equal((await search('Norwegian manufacturers',{scoutFirst:true}))[0].searchProvider,'perplexity');assert.deepEqual(calls.splice(0),['perplexity']);
 result='empty';assert.equal((await search('Norwegian manufacturers',{scoutFirst:true}))[0].searchProvider,'firecrawl');
 assert.deepEqual(calls.splice(0),['perplexity','reserve','grounded','settle','firecrawl']);
 assert.equal((await search('Norwegian manufacturers'))[0].searchProvider,'firecrawl');assert.deepEqual(calls.splice(0),['perplexity','firecrawl']);
 assert.equal((await search('site:linkedin.com/in/ "Example"',{scoutFirst:true}))[0].searchProvider,'firecrawl');assert.deepEqual(calls.splice(0),['firecrawl']);
});

test('Scout tries no unconfigured grounded route, and does not route around the existing spend stop',async()=>{
 let configured=false,firecrawl=0;
 const search=createBuyerSourceSearch({},'w',{purpose:'company_list',scoutGroundedAvailable:async()=>configured,perplexityCredential:async()=>{throw Error('Missing test credential');},credential:async()=>({apiKey:'fixture'}),
  beforeGrounded:async()=>{throw Error('Search allowance reached');},grounded:async()=>assert.fail('Unapproved provider cannot run'),fetchImpl:async()=>{firecrawl++;return Response.json({success:true,data:{web:[{url:'https://fallback.example/'}]}});}});
 assert.equal((await search('Scout seed',{scoutFirst:true}))[0].searchProvider,'firecrawl');
 configured=true;await assert.rejects(search('Scout seed',{scoutFirst:true}),/allowance/);assert.equal(firecrawl,1);
});
