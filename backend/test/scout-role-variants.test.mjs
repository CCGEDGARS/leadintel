import test from 'node:test';
import assert from 'node:assert/strict';
import {peopleQueries} from '../src/linkedin-people-search.js';
import {createBuyerSourceSearch} from '../src/buyer-source-search.js';

test('spare slots find a local project head in one people request without a page read',async()=>{
 const sent=[];
 const search=createBuyerSourceSearch({},'fixture',{credential:async()=>{throw Error('disabled');},perplexityCredential:async()=>({apiKey:'fixture'}),
  grounded:async()=>assert.fail('unexpected AI'),fetchImpl:async(url,init)=>{
   const body=JSON.parse(init.body);sent.push(body);
   assert.equal(body.search_type,'people');
   return Response.json({results:body.query.includes('Projektchef Fjordtest')?[{url:'https://dk.linkedin.com/in/fixture-linden',title:'Emma Linden | LinkedIn',snippet:'**Emma Linden**\n**Projektchef**\n### Experience\n- **Projektchef**\n**Fjordtest A/S**\nMarch 2020 - Present'}]:[]});
  }});
 const rows=await search('site:linkedin.com/in/ "Fjordtest A/S" ("Project Manager" OR "Projektleder" OR "Projektledelse")');
 assert.equal(sent.length,1);
 assert.deepEqual(sent[0].query,['Projektleder Fjordtest','Projektledelse Fjordtest','Project Manager Fjordtest','Projektchef Fjordtest','Senior Projektleder Fjordtest']);
 assert.equal(rows[0].title,'Emma Linden - Projektchef at Fjordtest A/S');
 assert.equal(rows[0].url,'https://dk.linkedin.com/in/fixture-linden');
});

test('named searches, ambiguous markets and full batches keep their original terms',()=>{
 const terms=(titles,name='')=>peopleQueries({name,company:'Fjordtest',titles});
 assert.deepEqual(terms(['Owner']),['Owner Fjordtest']);
 assert.deepEqual(terms(['Medejer'],'Emma Linden'),['Emma Linden Fjordtest']);
 assert.deepEqual(terms(['Medejer','CEO','CTO','COO','CFO']),['Medejer Fjordtest','CEO Fjordtest','CTO Fjordtest','COO Fjordtest','CFO Fjordtest']);
 for(const [role,alias] of [['Ejer','Co-owner'],['Projektleiter','Projektleitung'],['Prosjektleder','Prosjektsjef'],['Projektledare','Projektchef']]){
  const queries=terms([role]);
  assert.ok(queries.includes(alias+' Fjordtest'));
  assert.equal(new Set(queries).size,queries.length);
  assert.ok(queries.length<=5);
 }
});
