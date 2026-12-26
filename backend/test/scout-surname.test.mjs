import test from 'node:test';
import assert from 'node:assert/strict';
import '../../customer/discovery-engine.js';
import {unresolvedProfileUrls} from '../src/public-profile-people.js';
import {namedProfileSearch} from '../src/buyer-source-search.js';
const D=globalThis.LeadIntelDiscovery;
const row=(i,name,job)=>({url:'https://dk.linkedin.com/in/'+i,title:name+' - '+job,description:name+' | '+job});
const wrong=row(1,'Anne Ember','HR Director at Other Works');
const right=row(2,'Ada Noren','CEO at Ember A/S');
const family=row(3,'Bo Ember','Manager hos Ember A/S');
test('the company name must occur outside the name in both profile read queues',()=>{
 const rows=[wrong,right,family],candidate={company:'Ember A/S',domain:'ember.example'};
 const urls=unresolvedProfileUrls(rows,candidate,D);
 const choose=namedProfileSearch('site:linkedin.com/in/ "Mia Dane" "Ember"');
 console.log('identity and fallback reads',urls.length,choose(rows).length);
 assert.deepEqual(urls,[right.url,family.url]);
 assert.deepEqual(choose(rows),[right,family]);
 assert.deepEqual(choose([{...wrong,description:'Anne Ember, HR Director at Other Works'}]),[]);
 assert.deepEqual(choose([{...wrong,description:'Employer: Ember'}]).length,1);
});
test('four surname collisions cannot crowd the genuine employer out of the read budget',()=>{
 const rows=[1,2,3,4].map(i=>row(i+10,'Lia Ember','HR Director at Other Works'));
 assert.deepEqual(unresolvedProfileUrls([...rows,right],{company:'Ember'},D),[right.url]);
});
