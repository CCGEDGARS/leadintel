import test from 'node:test';
import assert from 'node:assert/strict';
import '../../customer/discovery-engine.js';
import {createBuyerSourceSearch} from '../src/buyer-source-search.js';
const profile=(i,work)=>({url:'https://dk.linkedin.com/in/fixture-'+i,title:'Emma Birch - '+work+' | LinkedIn',snippet:'A project for Fixture Works'});
const query='site:linkedin.com/in/ "Fixture Works" ("Projektleder")';
async function run(q,results){
 const requests=[];
 const search=createBuyerSourceSearch({},'w',{credential:async()=>{throw Error('offline')},perplexityCredential:async()=>({apiKey:'fixture'}),grounded:async()=>assert.fail(),fetchImpl:async(url,init)=>{
  requests.push(JSON.parse(init.body));return Response.json({results:results.slice(0,requests.at(-1).max_results)});
 }});
 const rows=await search(q);
 assert.equal(requests.length,1);
 return [rows,requests[0].max_results];
}
test('retain original order and append employer headings from the same role request',async()=>{
 const first=Array.from({length:20},(_,i)=>profile(i,i?'Other':'Fixture Works'));
 const late=profile(37,'Fixture Works');
 const [rows,size]=await run(query,[...first,profile(25,'Other'),first[0],profile(30,'formerly CEO at Fixture Works'),late]);
 assert.equal(size,50);
 assert.deepEqual(rows.map(r=>r.url),[...first,late].map(r=>r.url));
 const [many]=await run(query,Array.from({length:60},(_,i)=>profile(i,'Fixture Works')));
 assert.equal(many.length,30);
});
test('named and grouped lookups keep original window and a weak prefix cannot suppress fallback',async()=>{
 for(const q of ['site:linkedin.com/in/ "Emma Birch" "Fixture Works"',query.replace('")','" OR "Manager")')]){
  assert.equal((await run(q,[profile(0,'Fixture Works')]))[1],20);
 }
 const first=Array.from({length:20},(_,i)=>profile(i,'Other'));
 const [rows]=await run(query,[...first,profile(21,'Fixture Works')]);
 assert.deepEqual(rows.map(r=>r.url),first.map(r=>r.url));
});
