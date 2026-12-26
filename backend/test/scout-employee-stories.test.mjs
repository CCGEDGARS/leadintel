import test from 'node:test';
import assert from 'node:assert/strict';
import {officialStaffRoster,readPublishedRoster} from '../src/website-contact-staff.js';

test('employee stories retain published role pairs without promoting navigation or inventing channels',async()=>{
 const candidate={domain:'fixture.dk',company:'Fixture A/S'};
 const url='https://fixture.dk/career/meet-our-employees';
 const markdown='# Meet our employees\n## Main Office\n### Contact\n## Emma Linden\n\n### Project Manager\n## Otto Bergman\n### IT Project Manager';
 const seen=[];
 const {roster,people}=await readPublishedRoster(candidate,async href=>{
  seen.push(href);
  return {metadata:{sourceURL:href},markdown:href===url?markdown:'[Stories]('+url+'#staff) [More]('+url+') [Contact](/contact)'};
 });
 assert.deepEqual(seen,['https://fixture.dk/','https://fixture.dk/contact',url]);
 assert.deepEqual(roster.map(p=>[p.name,p.title,p.url]),[['Emma Linden','Project Manager',url],['Otto Bergman','IT Project Manager',url]]);
 const page={url,markdown,sourceRead:true};
 for(const changed of [{sourceRead:false},{url:'https://external.dk/meet-our-employees'},{markdown:markdown.replaceAll('Project Manager','Director')}]){
  assert.deepEqual(officialStaffRoster([{...page,...changed}],candidate,[],people),[]);
 }
 assert.deepEqual(officialStaffRoster([page],candidate,roster,[]),[]);
});
