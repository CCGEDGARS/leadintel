import test from 'node:test';
import assert from 'node:assert/strict';
import {peopleRows} from '../src/linkedin-people-search.js';
import {readPublicProfilePeople} from '../src/public-profile-people.js';
const company='Fjordtest A/S';
const sparse={url:'https://www.linkedin.com/in/fixture-linden/',title:'Emma Linden | LinkedIn',markdown:'**Emma Linden**\n**Project Manager**'};
const dated={url:'https://dk.linkedin.com/in/fixture-linden?trk=abc',title:sparse.title,markdown:sparse.markdown+'\n### Experience\n- **Projektleder**\n**Fjordtest A/S**\n2020 - Present'};
const search=rows=>peopleRows(rows,{name:'',company});

test('both regional orders retain one dated employer record and its own URL',()=>{
 for(const rows of [[sparse,dated],[dated,sparse]]){
  const found=search(rows);
  assert.equal(found.length,1);
  assert.equal(found[0].url,dated.url);
  assert.equal(found[0].markdown,dated.markdown);
  const {people}=readPublicProfilePeople(found,{company});
  assert.deepEqual(people.map(p=>[p.name,p.title]),[['Emma Linden','Projektleder']]);
 }
});
test('another name, employer, historical job or conflicting first copy cannot upgrade a snippet',()=>{
 for(const markdown of [dated.markdown.replace('Emma','Emil'),dated.markdown.replace('Fjordtest','Fjordtest Rail'),dated.markdown.replace('Present','2023')]){
  assert.equal(search([sparse,{...dated,markdown}])[0].url,sparse.url);
 }
 for(const first of [{...dated,markdown:dated.markdown.replace('Present','2023')},{...sparse,publicPhone:'fixture'}]){
  assert.equal(search([first,dated])[0].markdown,first.markdown);
 }
});
