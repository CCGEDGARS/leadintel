import test from 'node:test';
import assert from 'node:assert/strict';
import {namedStaff} from '../src/scout-named-staff.js';
const page={url:'https://forge.example/team',sourceRead:true};
const names=['Emma Linden','Erik Birch','Otto Kline','Anna Berg','Leo Lange'];
const people=names.map(name=>({name,title:'Director',publicNameUrl:page.url,identityStatus:'confirmed'}));
const candidate={company:'Forge',domain:'forge.example',people};
const hit=name=>({title:name+' - Forge',url:'https://dk.linkedin.com/in/'+name.toLowerCase().replace(' ','-'),sourceRead:true,
 extractedAt:new Date().toISOString(),markdown:'# '+name+'\n## Websites\nhttps://forge.example/'});
test('reuse across the roster and limit outbound work to two at once and four positions',async()=>{
 const calls=[];let active=0,peak=0;
 const lookup=async n=>{calls.push(n);peak=Math.max(peak,++active);await Promise.resolve();active--;return [hit(n)]};
 const out=await namedStaff(candidate,[page,hit(names[0]),hit(names[4])],{lookup,guard:async()=>{}});
 assert.deepEqual(calls,names.slice(1,4));assert.equal(peak,2);
 assert.deepEqual(out.map(p=>p.name),names);
 assert.ok(out.every(p=>p.title==='Director'&&p.publicLinkedinUrl===hit(p.name).url));
});
test('check authority between pairs and never reuse a stale record',async()=>{
 let count=0;const calls=[];
 await assert.rejects(namedStaff(candidate,[page,{...hit(names[0]),extractedAt:'2000-01-01'}],{guard:async()=>{if(++count===2)throw Error('cancel')},lookup:async n=>{calls.push(n);return []}}),/cancel/);
 assert.deepEqual(calls,names.slice(0,2));
});
test('held sources and previously associated URLs cannot grant identity',async()=>{
 const no=async()=>assert.fail();
 assert.deepEqual(await namedStaff(candidate,[{...page,scoutHold:'blocked'}],{lookup:no,guard:no}),[]);
 const c={...candidate,people:[people[0],{...people[1],publicLinkedinUrl:hit(names[0]).url}]};
 assert.deepEqual(await namedStaff(c,[page],{lookup:async()=>[hit(names[0])],guard:async()=>{}}),[]);
});
