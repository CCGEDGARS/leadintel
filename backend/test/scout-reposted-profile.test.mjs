import test from 'node:test';
import assert from 'node:assert/strict';
import '../../customer/discovery-engine.js';
import {unresolvedProfileUrls} from '../src/public-profile-people.js';
import {peopleRows} from '../src/linkedin-people-search.js';
const company='Fixture North A/S',candidate={company,domain:'fixture.example'};
const post='I am pleased to announce that our team at Fixture North A/S has completed its first major construction project in the region. We are particularly grateful to the engineers on site for their hard work.';
const row=(name,employer)=>({url:'https://dk.linkedin.com/in/'+name.toLowerCase(),title:name+' Linden - '+employer+' | LinkedIn',description:post,markdown:post,evidenceKind:'search_excerpt'});
const own=row('Emma',company),other=row('Otto','Other Works A/S');
const urls=rows=>unresolvedProfileUrls(rows,candidate,globalThis.LeadIntelDiscovery);
test('a shared post is not an independent employer match on a second profile',()=>{
 for(const rows of [[other,own],[own,other],peopleRows([other,own],{name:'',company})]){
  assert.deepEqual(urls(rows),[own.url]);
 }
 assert.deepEqual(urls([other]),[other.url]);
 assert.deepEqual(urls([other,{...other,url:other.url.replace('dk.','www.')}]),[other.url]);
});
test('independent attribution, dated evidence and direct reads stay eligible',()=>{
 for(const patch of [{title:'Otto Linden - CEO'},{markdown:post+'\nEmployer: '+company},{description:post+'\n'+company},{sourceRead:true},{title:'Otto Linden - COO at '+company}]){
  assert.deepEqual(urls([own,{...other,...patch}]),[own.url,other.url]);
 }
 const dated='Experience: '+post;
 assert.equal(urls([own,other].map(r=>({...r,description:dated,markdown:dated}))).length,2);
});
