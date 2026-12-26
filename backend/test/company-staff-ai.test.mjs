import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {importAesKey,encryptSecret} from '../src/oauth.js';
import {usageCostUsd} from '../src/company-list-spend.js';
import {aiTestAllowance,pageText,provenPeople,runStaffAiTest} from '../src/company-staff-ai.js';
import {d1Counted} from './d1-change-count.mjs';

// The company and its people are invented.
const NOW=Date.parse('2026-12-26T12:00:00Z'),url='https://hal.example/om-os';
const markdown=`# Om os\n\nHal A/S er ejet og drevet af smedemester **Mette Hallager** og ![Foto](https://hal.example/m.jpg) [Skriv](mailto:meha@hal.example?subject=x). Ring 11 22 33 44.\n\n${'Vi bygger haller i hele landet. '.repeat(20)}\n\nJens Hallager er med.`;
const answer=JSON.stringify({people:[
 {name:'Mette Hallager',title:'smedemester',email:'meha@hal.example',phone:'+45 11 22 33 44',page:1},
 {name:'Mette Hallager',title:'smedemester',page:1},
 {name:'Jens Hallager',title:'smedemester',email:'jeha@hal.example',phone:'11 22 33 44',page:1},
 {name:'Bent Opdigtet',title:'Direktør',page:1},{name:'Mette',title:'',page:1},{name:'Jens Hallager',page:7}]});

test('only what the page prints beside the name is kept',()=>{
 const pages=[{url,text:pageText(markdown)}];
 assert.match(pages[0].text,/Mette Hallager og Skriv meha@hal\.example/);assert.ok(!pages[0].text.includes('m.jpg'));
 const found=provenPeople('```json\n'+answer+'\n```',pages);
 // The page prints no country code, so the number with one is not word for word.
 assert.deepEqual(found.people,[{name:'Mette Hallager',title:'smedemester',email:'meha@hal.example',phone:'',url},{name:'Jens Hallager',title:'',email:'',phone:'',url}]);
 assert.equal(found.dropped,3);
 assert.equal(provenPeople('no people here',pages).unreadable,true);
 assert.equal(pageText('_Mette_ **_Hallager_** [me_ha@hal.example](mailto:me_ha@hal.example) je\\_ha@hal.example [Skriv](mailto:so_ha@hal.example)'),'Mette Hallager me_ha@hal.example je_ha@hal.example Skriv so_ha@hal.example');
});

test('each company is asked once, inside the dollars the owner allowed, and nothing is shown',async t=>{
 const f=await buyerJobsFixture(t),key=Buffer.alloc(32,7).toString('base64'),secret=await encryptSecret('test-key',await importAesKey(key));
 f.DB.raw.prepare("INSERT INTO workspace_ai_integrations(workspace_id,provider,model,encrypted_api_key,key_hint,active) VALUES(?,'openai','gpt-6.1-sol',?,'test',1)").run(workspaceId,secret);
 const add=(domain,row,next='2027-01-20T00:00:00.000Z')=>f.DB.raw.prepare('INSERT INTO company_staff_pages(workspace_id,domain,next_at,credits,row_json) VALUES(?,?,?,0,?)').run(workspaceId,domain,next,JSON.stringify({v:11,people:[],pages:'x',status:'read',...row}));
 add('a.example',{});add('b.example',{pages:'long'});add('c.example',{});
 add('named.example',{people:[{name:'Karin Hallager'}]});add('old.example',{v:10});add('due.example',{},'2026-12-26T11:00:00.000Z');add('empty.example',{pages:''});
 const asked=[],unpack=async packed=>[{url,markdown:markdown+(packed==='long'?' '+'ø'.repeat(15000):'')}];
 const generate=async input=>{asked.push(input);if(asked.length===2)throw new Error('cut off');return {text:answer,usage:{input_tokens:3000,output_tokens:400}};};
 const env={...f.env,DB:f.env.DB,OAUTH_TOKEN_ENCRYPTION_KEY:key},run=dollars=>runStaffAiTest({...env,STAFF_AI_TEST:dollars},{now:NOW,version:11,unpack,generate});
 const rows=()=>Object.fromEntries(f.DB.raw.prepare('SELECT domain,row_json FROM company_staff_pages').all().map(r=>[r.domain,JSON.parse(r.row_json)]));
 assert.deepEqual(await run(''),{asked:0,named:0});assert.deepEqual(await run('another-workspace:5'),{asked:0,named:0});
 assert.equal((await run(workspaceId+':0.0001')).stopped,'limit');assert.equal(asked.length,0,'no call that could cost more than is left');
 // The second call is cut off: its highest price stays counted and it is not asked again.
 assert.deepEqual(await run(workspaceId+':0.10'),{asked:3,named:2});
 assert.equal(asked[0].model,'gpt-6-luna','the small model reads');assert.match(asked[0].prompt,/^Company: a\.example/);
 const after=rows();
 assert.deepEqual([after['a.example'].ai.status,after['a.example'].ai.usd,after['a.example'].ai.people[0].name],['read',.0005,'Mette Hallager']);
 assert.equal(after['b.example'].ai.status,'failed');assert.ok(after['b.example'].ai.usd>=.001);
 assert.deepEqual(after['a.example'].people,[],'the answer is not shown as staff');
 for(const domain of ['named.example','old.example','due.example','empty.example'])assert.equal(after[domain].ai,undefined,domain);
 assert.equal((await run(workspaceId+':0.10')).asked,0);assert.equal(asked.length,3);
 // Two runs at once: what is left pays for one more call, so one call is made.
 add('d.example',{});add('e.example',{});
 const left=Object.values(rows()).reduce((sum,row)=>sum+(row.ai?.usd||0),0)+.0015;
 assert.ok(after['b.example'].ai.usd>=usageCostUsd('gpt-6-luna',{input_tokens:new TextEncoder().encode(asked[1].prompt+asked[1].system).length,output_tokens:2000}),'one token a byte is held');
 const both=await Promise.all([run(workspaceId+':'+left),run(workspaceId+':'+left)]);
 assert.equal(both[0].asked+both[1].asked,1);assert.equal(asked.length,4);
 assert.equal(aiTestAllowance({STAFF_AI_TEST:'x:1, '+workspaceId+':0.10'},workspaceId),.1);
});

test('a marked company is asked when the database also counts the storage trigger\'s write, as live D1 does',async t=>{
 const f=await buyerJobsFixture(t),key=Buffer.alloc(32,7).toString('base64'),secret=await encryptSecret('test-key',await importAesKey(key));
 f.DB.raw.prepare("INSERT INTO workspace_ai_integrations(workspace_id,provider,model,encrypted_api_key,key_hint,active) VALUES(?,'openai','gpt-6.1-sol',?,'test',1)").run(workspaceId,secret);
 for(const domain of ['a.example','c.example'])f.DB.raw.prepare('INSERT INTO company_staff_pages(workspace_id,domain,next_at,credits,row_json) VALUES(?,?,?,0,?)').run(workspaceId,domain,'2027-01-20T00:00:00.000Z',JSON.stringify({v:11,people:[],pages:'x',status:'read'}));
 const asked=[],DB=d1Counted(f.DB.raw,f.env.DB);
 const marked=await DB.prepare("UPDATE company_staff_pages SET row_json=json_set(row_json,'$.probe',1) WHERE workspace_id=? AND domain='c.example'").bind(workspaceId).run();
 assert.equal(marked.meta.changes,2,'the fixture counts the trigger\'s write as live D1 does');
 const result=await runStaffAiTest({...f.env,DB,OAUTH_TOKEN_ENCRYPTION_KEY:key,STAFF_AI_TEST:workspaceId+':0.10'},{now:NOW,version:11,unpack:async()=>[{url,markdown}],generate:async input=>{asked.push(input);return {text:answer,usage:{input_tokens:3000,output_tokens:400}};}});
 assert.equal(result.asked,2);assert.equal(asked.length,2);assert.equal(result.stopped,undefined);
 const row=JSON.parse(f.DB.raw.prepare("SELECT row_json FROM company_staff_pages WHERE domain='a.example'").get().row_json);
 assert.equal(row.ai.status,'read');
});
