import test from 'node:test';
import assert from 'node:assert/strict';
import {createBuyerSourceSearch} from '../src/buyer-source-search.js';
import {readPublicProfilePeople} from '../src/public-profile-people.js';

test('later title variants send the same people request, preserve all rows, and cannot share across jobs',async()=>{
 const sent=[],trace=[];
 const make=()=>createBuyerSourceSearch({},'fixture',{savedProfiles:async()=>[],observe:e=>trace.push(e),
  perplexityCredential:async()=>({apiKey:'fixture'}),fetchImpl:async(url,init)=>{
   sent.push(JSON.parse(init.body));
   return Response.json({results:['Ada Noren','Bo Velde','Mia Voss','Kim Roen'].map((name,i)=>({
    url:'https://www.linkedin.com/in/'+name.replace(' ','-'),title:name,
    snippet:'**'+name+'**\n### Experience\n- **'+['Procurement Manager','CEO','COO','HR Manager'][i]+'**\n**Ember Quay**\n2024 - Present'
   }))});
  }});
 const search=make(),query='site:linkedin.com/in/ "Ada Noren" "Ember Quay"';
 const rows=await search(query),saved=structuredClone([...rows]);
 assert.equal(readPublicProfilePeople(rows,{company:'Ember Quay'}).people.length,4);
 rows[0].title='mutated';
 const again=await search(query+' ("Manager")');
 assert.deepEqual([...again],saved);
 console.log('requests',sent.length,'unique',new Set(sent.map(JSON.stringify)).size);
 assert.equal(sent.length,1);
 assert.deepEqual(trace.map(e=>e.status),['succeeded','skipped']);
 await make()(query);
 await search(query.replace('Ada Noren','Bo Velde'));
 assert.equal(sent.length,3);
});
