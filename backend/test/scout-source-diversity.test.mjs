import test from 'node:test';
import assert from 'node:assert/strict';
import {rankScoutSources} from '../src/scout-primary.js';

const task={market:'Norway',topic:'build',query:'totalentreprenør næringsbygg stålhaller referanser Norge'};
const rows=[
 {url:'https://references.no/prosjekt/a'},
 {url:'https://www.references.no/prosjekt/b'},
 {url:'https://references.no/prosjekt/c'},
 {url:'https://independent.no/kompetanse'},
 {url:'https://another.no/om'},
 {url:'https://directory.example.no/'},
 {url:'http://untrusted.no/'}
];
test('a publisher with many reference pages cannot fill the first read slots',()=>{
 const ranked=rankScoutSources(rows,task);
 assert.deepEqual(ranked.slice(0,3),[rows[0],rows[3],rows[4]]);
 assert.deepEqual(ranked.slice(3),[rows[1],rows[2],rows[5],rows[6]]);
 assert.equal(new Set(ranked).size,rows.length);
});
test('existing quality and query caps still hold; this is ordering, not identity or new reads',()=>{
 const extra=Array.from({length:10},(_,i)=>({url:'https://other'+i+'.no/'}));
 const ranked=rankScoutSources([...rows,...extra],task);
 assert.equal(ranked.length,10);
 assert.ok(ranked.every(hit=>[...rows,...extra].slice(0,10).includes(hit)));
 assert.equal(ranked.at(-2),rows[5]);
 assert.equal(ranked.at(-1),rows[6]);
 assert.equal(rankScoutSources(rows,{...task,market:'Not configured'}),rows);
});
