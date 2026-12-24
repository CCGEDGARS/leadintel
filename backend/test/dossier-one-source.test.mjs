import test from 'node:test';import assert from 'node:assert/strict';
import {runDossierResearch} from '../src/company-dossier.js';
const company={company:'Example Industrial',domain:'example.com'},connections=['openai','anthropic','perplexity'].map(provider=>({provider,model:'fixture'}));
const url='https://example.com/news',text='Example Industrial opens a new workshop in Aarhus.';
const base={company,connections,maxProvidersPerRequest:1,passesNeeded:1,read:async()=>({text}),extract:async()=>({people:[],channels:[],facts:[{kind:'project',text:'Opens a new workshop in Aarhus',sourceUrl:url,quote:text}]})};
const found={web_search:true,results:[{url}]};
const run=async(options,times)=>{const used=[];let result;for(let i=0;i<times;i++){result=await runDossierResearch({...base,...options,prior:result,search:async(c,...args)=>{used.push(c.provider);return options.search?options.search(c,...args):found;}});if(!result.continuation)break;}return {result,used:[...new Set(used)],calls:used.length};};

test('a full buyer search asks one source for company background and says the second is missing',async()=>{
 const {result,used}=await run({},5);
 assert.deepEqual(used,['perplexity'],'the cheapest source goes first when no main researcher is chosen');
 assert.equal(result.facts.length,1);assert.equal(result.continuation,false);
 assert.equal(result.status,'partial','one source is never shown as two');
 assert.ok(result.gaps.some(gap=>/two different providers has not completed/.test(gap)));
});
test('a chosen main researcher stays first',async()=>{
 assert.deepEqual((await run({settings:{primary:'anthropic'}},5)).used,['anthropic']);
});
test('a source cut off half way is continued, not replaced by the next one',async()=>{
 let cut=true;
 const {result,used}=await run({timeoutMs:60,extract:async()=>{if(cut){cut=false;await new Promise(resolve=>setTimeout(resolve,150));}return base.extract();}},5);
 assert.deepEqual(used,['perplexity']);assert.equal(result.facts.length,1);
});
test('a source that fails hands over to the next one',async()=>{
 const {result,used}=await run({search:async c=>{if(c.provider==='perplexity')throw Error('Search failed (401)');return found;}},5);
 assert.deepEqual(used,['perplexity','openai']);assert.equal(result.facts.length,1);assert.equal(result.continuation,false);
});
test('pages nobody can read are not searched for again by the other sources',async()=>{
 const {result,used}=await run({read:async()=>({text:''})},5);
 assert.deepEqual(used,['perplexity']);assert.equal(result.continuation,false);
});
test('one search that keeps failing ends after a second try',async()=>{
 const {result,used,calls}=await run({search:async(c,query,signal,family)=>{if(family.kind==='contacts')throw Error('Search failed (500)');return found;}},6);
 assert.deepEqual(used,['perplexity']);assert.equal(result.continuation,false);assert.equal(result.facts.length,1);assert.ok(calls<=8,String(calls));
});
test('without the limit two sources are still required',async()=>{
 const {result,used}=await run({passesNeeded:2},5);
 assert.equal(result.status,'complete');assert.equal(used.length,2);
});
