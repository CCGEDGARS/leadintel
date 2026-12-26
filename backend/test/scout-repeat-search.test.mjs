import test from 'node:test';
import assert from 'node:assert/strict';
import {createBuyerSourceSearch} from '../src/buyer-source-search.js';
import {readPublicProfilePeople} from '../src/public-profile-people.js';

test('later title variants send the same people request, preserve all rows, and cannot share across jobs',async()=>{
 const sent=[],trace=[];
 const make=()=>createBuyerSourceSearch({},'fixture',{savedProfiles:async()=>[],observe:e=>trace.push(e),
  perplexityCredential:async()=>({apiKey:'fixture'}),fetchImpl:async(url,init)=>{
   sent.push(JSON.parse(init.body));
   return Response.json({results:['Ada Noren','Bo Velde','Mia Voss','Kim Roen'].map((name,i)=>({
    url:'https://www.linkedin.com/in/'+name.replace(' ','-'),title:name,
    snippet:'**'+name+'**\n### Experience\n- **'+['Procurement Manager','CEO','COO','HR Manager'][i]+'**\n**Ember Quay**\n2024 - Present'
   }))});
  }});
 const search=make(),query='site:linkedin.com/in/ "Ada Noren" "Ember Quay"';
 const rows=await search(query),saved=structuredClone([...rows]);
 assert.equal(readPublicProfilePeople(rows,{company:'Ember Quay'}).people.length,4);
 rows[0].title='mutated';
 const again=await search(query+' ("Manager")');
 assert.deepEqual([...again],saved);
 console.log('requests',sent.length,'unique',new Set(sent.map(JSON.stringify)).size);
 assert.equal(sent.length,1);
 assert.deepEqual(trace.map(e=>e.status),['succeeded','skipped']);
 await make()(query);
 await search(query.replace('Ada Noren','Bo Velde'));
 assert.equal(sent.length,3);
});

import {DatabaseSync} from 'node:sqlite';
import {searchYield} from '../scripts/scout-search-yield.mjs';
import {PRUNED_TASK_BODY} from '../src/buyer-task-retention.js';
test('archive-aware attribution retains late contacts, tied sources and unknown coverage',()=>{
 const db=new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE buyer_research_jobs(workspace_id,id,result_json);
 CREATE TABLE buyer_research_tasks(job_id,task_key,kind,phase,status,updated_at,result_json);
 CREATE TABLE buyer_research_task_archive(job_id,task_key,result_json);`);
 const url='https://ember.example/staff',profile='https://www.linkedin.com/in/ada-noren';
 const person={name:'Ada Noren',publicNameUrl:url,publicEmail:'ada@ember.example',publicEmailUrl:url,publicLinkedinUrl:profile};
 db.prepare('INSERT INTO buyer_research_jobs VALUES(?,?,?)').run('w','j',JSON.stringify({people:[person]}));
 const add=db.prepare("INSERT INTO buyer_research_tasks VALUES('j',?,?,'contacts','complete',?,?)");
 add.run('a','read',1,JSON.stringify({url,sourceRead:true}));
 add.run('b','search',2,PRUNED_TASK_BODY);
 db.prepare("INSERT INTO buyer_research_task_archive VALUES('j','b',?)").run(JSON.stringify({rows:[{url},{url:profile}]}));
 add.run('c','search',2,JSON.stringify({rows:[{url:profile}]}));
 add.run('d','search',3,PRUNED_TASK_BODY);
 assert.throws(()=>searchYield(db,'another','j'));
 const {tasks}=searchYield(db,'w','j');
 assert.deepEqual(tasks[1].repeated,['1.identity','1.email']);
 assert.deepEqual(tasks[1].earliest,['1.linkedin_candidate']);
 assert.deepEqual(tasks[2].earliest,tasks[1].earliest);
 assert.equal(tasks[3].available,false);
 assert.ok(!JSON.stringify(tasks).includes('ada'));
 db.close();
});
