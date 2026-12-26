import test from 'node:test';
import assert from 'node:assert/strict';
import {replayDirect} from '../../scripts/scout-shadow/replay-direct.mjs';
const url='https://dk.linkedin.com/in/example-linden';
const row={url,title:'Emma Linden | LinkedIn',evidenceKind:'search_excerpt',searchProvider:'perplexity',
 markdown:'**Emma Linden**\n**Project Manager**\n### Experience\n- **Projektleder**\n**Fjordtest A/S**\n2020 - Present'};
const query='site:linkedin.com/in/ "Fjordtest A/S" ("Projektleder")';
const page={url:'https://fixture.dk/team',sourceRead:true,metadata:{source:'direct-fallback'},
 markdown:'## Emma Linden\n### Project Manager',extractedAt:'2026-12-25T10:00:00Z'};
const run=(updates={},workspace='sample')=>replayDirect({workspace,cases:[{company:'Fjordtest A/S',domain:'fixture.dk',pages:[page],expected:[url],...updates}]})[0];
test('labels cannot supply missing people and former and ambiguous profiles are separate',t=>{
 t.mock.method(globalThis,'fetch',()=>assert.fail('offline only'));
 assert.deepEqual(run().comparisons,['not_processed']);
 const compare=rows=>run({searches:[{query,rows}]}).comparisons;
 assert.deepEqual(compare([]),['absent_from_index_results']);
 assert.deepEqual(compare([row]),['matched']);
 assert.deepEqual(compare([{...row,markdown:row.markdown.replace('Present','2022')}]),['rejected_former']);
 assert.deepEqual(compare([{...row,markdown:row.markdown.replace('Fjordtest','Fjordtest Rail')}]),['unresolved']);
 assert.throws(()=>run({searches:[{query,rows:[{...row,searchProvider:'firecrawl'}]}]}));
 assert.throws(()=>run({pages:[{...page,metadata:{source:'firecrawl'}}]}));
 assert.throws(()=>run({expected:[url,url]}));
});
test('reopen has stable versions scoped to evidence and workspace, without publishing names',()=>{
 const first=run();
 assert.deepEqual(run(),first);
 assert.equal(JSON.stringify(first).includes('Linden'),false);
 assert.notDeepEqual(run({},'other').versions,first.versions);
 assert.notDeepEqual(run({pages:[{...page,markdown:page.markdown+'!'}]}).versions,first.versions);
 assert.equal(first.roster.length,1);
});
