import test from 'node:test';
import assert from 'node:assert/strict';
import '../../customer/discovery-engine.js';
import {managementDirectoryPeople} from '../src/website-management.js';

const input={company:'Eksempel Gruppen a/s',domain:'eksempelgruppen.example'};
const hint=(first,last,title)=>({id:first+title,first_name:first,last_name_obfuscated:last,title,organization:{name:input.company}});
const profile=(name,title)=>({url:'https://dk.linkedin.com/in/'+encodeURIComponent(name.toLowerCase().replace(/ /g,'-')),title:name+' - '+title+' hos '+input.company+' | LinkedIn',description:name+'. '+title+' hos '+input.company,evidenceKind:'search_excerpt'});
const run=async(people,rows)=>{
 const queries=[];
 const found=await managementDirectoryPeople(input,people,{index:async query=>{queries.push(query);return query.includes('linkedin.com/company')?[]:rows;},read:async()=>null,sourceRows:()=>[]});
 return {names:found.map(person=>person.name),queries};
};

test('a directory hint with a one-letter surname is looked up in the website scan, like the older masked form',async()=>{
 for(const surname of ['H.','Ho***m'])
  assert.deepEqual((await run([hint('Karla',surname,'Produktionschef')],[profile('Karla Holm','Produktionschef')])).names,['Karla Holm'],surname);
});
test('another surname letter gives no person, and a hint without a management title is not searched',async()=>{
 assert.deepEqual((await run([hint('Karla','B.','Produktionschef')],[profile('Karla Holm','Produktionschef')])).names,[]);
 const other=await run([hint('Karla','H.','Receptionist')],[profile('Karla Holm','Receptionist')]);
 assert.deepEqual(other.names,[]);assert.deepEqual(other.queries,[]);
});
