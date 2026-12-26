import test from 'node:test';
import assert from 'node:assert/strict';
import '../../customer/discovery-engine.js';
import {unheldProfilePeople,unresolvedProfileUrls} from '../src/public-profile-people.js';
const D=globalThis.LeadIntelDiscovery;
const company='Ember Quay',candidate={company,domain:'emberquay.example'};
const url='https://dk.linkedin.com/in/ada-noren';
const quote='Procurement Manager at Ember Quay A/S · March 2023 – Present';
const hit={url,title:'Ada Noren - Procurement Manager at Ember Quay',searchProvider:'perplexity',evidenceKind:'search_excerpt',
 markdown:'**Ada Noren**\n### Experience\n'+quote};
const needs=row=>unresolvedProfileUrls([row],candidate,D);
test('saved current experience answers identity with the original quote and no profile fetch',()=>{
 const rows=JSON.parse(JSON.stringify([hit]));
 const reads=needs(rows[0]);
 console.log('profile reads queued',reads.length);
 if(reads.length)rows.push({url,sourceRead:true,markdown:'# Ada Noren\n## Employment History\n### [Ember Quay](https://linkedin.com/company/ember)\n- 2023 - now: Procurement Manager'});
 const people=unheldProfilePeople(rows,candidate,{D});
 assert.deepEqual(people.map(p=>[p.name,p.title,p.publicLinkedinUrl]),[['Ada Noren','Procurement Manager',url]]);
 assert.deepEqual(reads,[]);
 assert.equal(people[0].identityEvidence.quote,quote);
 assert.equal(people[0].publicEmail,undefined);
 const staff={name:'Ada Noren',title:'Head of Purchasing',publicEmail:'ada@emberquay.example',publicPhone:'+12025550129'};
 assert.deepEqual(unheldProfilePeople(rows,{...candidate,people:[staff]},{D}),[]);
});
test('a bare headline, ambiguous identity, wrong employer, ended job or undated role never confirms',()=>{
 for(const markdown of ['',hit.markdown.replace('Ada','Mia'),hit.markdown.replace('Quay','Quay Services'),hit.markdown.replace('Present','2025'),hit.markdown.split(' ·')[0],hit.markdown.replace('Present','Presently')]){
  assert.deepEqual(unheldProfilePeople([{...hit,markdown}],candidate,{D}),[]);
 }
 assert.deepEqual(needs({...hit,markdown:''}),[url]);
});
