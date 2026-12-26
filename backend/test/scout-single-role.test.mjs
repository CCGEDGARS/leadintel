import test from 'node:test';
import assert from 'node:assert/strict';
import {profileSearchParts,peopleQueries,peopleRows} from '../src/linkedin-people-search.js';
const parse=s=>profileSearchParts('site:linkedin.com/in/ '+s);
test('a single quoted job is equivalent to a group of one',()=>{
 for(const title of ['Projektleder','Medejer','Head of Procurement','Project Manager','Indkøbschef']){
  const a=parse('"North Works A/S" "'+title+'"');
  assert.deepEqual(a,parse('"North Works A/S" ("'+title+'")'));
  assert.equal(peopleQueries(a)[0],title+' North Works');
  assert.deepEqual(peopleQueries(a),peopleQueries(parse('"North Works A/S" ("'+title+'")')));
  const hits=['Mia Birch - North Works A/S','Leo Pine - Project Manager at Other'].map((title,i)=>({title,url:'https://dk.linkedin.com/in/test-'+i}));
  assert.deepEqual(peopleRows(hits,a).map(x=>x.url),[hits[0].url]);
 }
});
test('preserve names and companies with job words or additional phrases',()=>{
 for(const firm of ['Project Manager Group','Builder ApS','Director Ltd','Owner']){
  assert.equal(parse('"Emma Birch" "'+firm+'"').name,'Emma Birch');
 }
 assert.equal(parse('"Emma Birch" "North Works A/S" "Projektleder"').name,'Emma Birch');
 assert.equal(parse('"Emma Birch" "North Works A/S" ("Projektleder")').name,'Emma Birch');
});
