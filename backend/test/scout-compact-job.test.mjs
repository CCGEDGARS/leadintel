import test from 'node:test';
import assert from 'node:assert/strict';
import '../../customer/discovery-engine.js';
import {readPublicProfilePeople,unresolvedProfileUrls} from '../src/public-profile-people.js';
const company='Fixture North A/S',candidate={company,domain:'fixture.example'};
const job='Experience · Projektleder. Fixture North A/S Dec 2024 - Present';
const row={url:'https://dk.linkedin.com/in/example-linden',title:'Emma Linden - Projektleder - Fixture ...',description:job+' 2 years. Denmark · Other ApS 3 years',evidenceKind:'search_excerpt'};
const read=r=>readPublicProfilePeople([r],candidate,{now:'2026-12-26'}).people;
test('the first compact job carries an exact title and current employment, never a contact channel',()=>{
 const [person]=read(row);
 assert.equal(person.publicLinkedinUrl,row.url);
 assert.equal(person.title,'Projektleder');
 assert.equal(person.identityEvidence.quote,job);
 assert.equal(person.publicEmail,undefined);
 assert.deepEqual(unresolvedProfileUrls([row],candidate,globalThis.LeadIntelDiscovery),[]);
 assert.equal(read({...row,description:'Erfaring · Projektleder. Fixture North A/S 2023 – Nu'}).length,1);
});
test('surname, past or future work, sister company, mentions, mismatched role and undated text cannot establish employment',()=>{
 for(const description of ['Our customer '+job,job.replace('2024','2029'),job.replace('North','North Rail'),job.replace('A/S','ApS'),job.replace('Present','2025'),job.replace('Projektleder','CEO'),job.split(' Dec')[0]]){
  assert.deepEqual(read({...row,description}),[]);
 }
});
test('a Danish dated job agrees with one explicit function and the exact employer',()=>{
 const local={...row,title:'Emma Linden - Ingeniør / Projektleder hos Fixture North A/S',description:'Projektleder. Fixture North A/S. mar. 2022 – nu 4 år 10 måneder.'};
 assert.equal(read(local)[0].title,'Projektleder');
 for(const title of ['Emma Linden - Projektleder - Another ApS','Emma Linden - Projektleder hos Fixture North Rail','Emma Linden - Sælger hos Fixture North A/S']){
  assert.deepEqual(read({...local,title}),[]);
 }
});
