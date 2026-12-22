import test from 'node:test';import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId,foreignWorkspaceId} from './buyer-research-jobs-fixture.mjs';
import {putCustomerState} from '../src/customer-state.js';import {handleCopilotRoute} from '../src/copilot-routes.js';
import {requestedMinScore} from '../src/copilot-tasks.js';

// Live, 15 Dec 2026 (Alberts' workspace): "give me 5 companies with score more than 80" got only an offer of new
// paid research, while his list from that morning held 10 companies scoring 80-85. Ask LeadIntel now names the
// companies its recent lists already hold, then still offers the research task as the next step.
async function setup(t){
 const f=await buyerJobsFixture(t);
 await putCustomerState(f.env,{workspaceId,userId:f.users.owner.id,expectedVersion:1,payload:f.payload});
 f.DB.raw.prepare('INSERT INTO saved_flows(id,workspace_id,name,payload_json) VALUES(?,?,?,?)').run('flow-one',workspaceId,'Flow 1',JSON.stringify(f.payload));
 return f;
}
function addList(f,ws,id,name,status,results){
 f.DB.raw.prepare('INSERT INTO company_lists(id,workspace_id,requested_by,session_hash,input_json,state_json,status) VALUES(?,?,?,?,?,?,?)')
  .run(id,ws,f.users.owner.id,'h',JSON.stringify({name,count:results.length}),JSON.stringify({phase:'done',results}),status);
}
const row=(company,domain,score)=>({company,domain,website:'https://'+domain+'/',score,matches:[]});
async function ask(f,message){
 const r=await handleCopilotRoute(new Request('https://app.fixture.test/api/copilot/chat?workspace_id='+workspaceId,{method:'POST',headers:{Cookie:'leadintel_session='+f.users.owner.token,'Content-Type':'application/json'},body:JSON.stringify({message})}),f.env,{},{waitUntil(){}});
 assert.equal(r.status,200);return r.json();
}

test('the minimum score is read from the request',()=>{
 assert.deepEqual(requestedMinScore('give me 5 companies with score more than 80'),{value:80,strict:true});
 assert.deepEqual(requestedMinScore('companies scoring at least 75'),{value:75,strict:false});
 assert.deepEqual(requestedMinScore('give me 5 companies scoring 80 and above'),{value:80,strict:false});
 assert.deepEqual(requestedMinScore('companies with score above 80'),{value:80,strict:true});
 assert.deepEqual(requestedMinScore('10 companies 80 or higher'),{value:80,strict:false});
 assert.equal(requestedMinScore('give me 5 companies'),null);
});

test('a request the saved lists already cover is answered from them first, and research stays the next step',async t=>{
 const f=await setup(t);
 addList(f,workspaceId,'l-dec','My company list','complete',[row('Uni-Tek','uni-tek.dk',85),row('BSB Industry','bsb-industry.dk',85),row('Nordisk Staal','nordisk-staal.dk',85),row('Sterke','sterke.dk',84),row('Areco','arecoprofiles.dk',84),row('JB Metal','jbmetal.dk',82),row('Rustek','rustek.dk',80)]);
 addList(f,workspaceId,'l-old','Older list','canceled',[row('Canceled Co','canceled.example',99)]);
 addList(f,foreignWorkspaceId,'l-foreign','Foreign','complete',[row('Foreign Co','foreign.example',99)]);
 const v=await ask(f,'give me 5 companies with score more than 80');
 assert.ok(v.research_task,'research is still offered');
 assert.match(v.answer,/already have 6 companies scoring more than 80/);
 for(const name of ['Uni-Tek (85)','BSB Industry (85)','Nordisk Staal (85)','Sterke (84)','Areco (84)'])assert.ok(v.answer.includes(name),name);
 assert.ok(!v.answer.includes('Rustek'),'80 is not more than 80');
 assert.ok(!v.answer.includes('JB Metal'),'only the 5 asked for are listed');
 assert.ok(!/Canceled Co|Foreign Co/.test(v.answer),'canceled lists and other workspaces are never read');
 assert.match(v.answer,/My company list/);
 assert.match(v.answer,/Review this research task if you want more companies/);
});

test('fewer saved matches than asked says so; no matches keeps the old reply; a named market is not answered from lists',async t=>{
 const f=await setup(t);
 addList(f,workspaceId,'l1','List A','complete',[row('Only One','one.dk',90),row('Low','low.dk',60)]);
 let v=await ask(f,'give me 5 companies with score at least 80');
 assert.match(v.answer,/have 1 company scoring at least 80, fewer than the 5 you asked for/);
 v=await ask(f,'give me 5 companies with score more than 95');
 assert.match(v.answer,/^Review this research task and answer/);
 for(const targeted of ['find 5 companies in Sweden with score more than 80','find 5 lookalike companies with score more than 80','find 5 companies with score more than 80 using Flow 1','find 5 companies with score more than 80 and 2 decision makers each']){
  v=await ask(f,targeted);
  assert.match(v.answer,/^Review this research task and answer/,targeted);
 }
});
