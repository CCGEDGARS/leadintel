import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerJobsFixture,workspaceId} from './buyer-research-jobs-fixture.mjs';
import {transferHints} from '../src/scout-transfer.js';

test('route outcomes follow the saved offer and seller through reopen and correction',async t=>{
 const {DB,users}=await buyerJobsFixture(t);
 const target={crmId:'test',domain:'target.example',buyerRoles:['Project Manager']};
 const scope=(priorityOffers,website='fixture.example')=>JSON.stringify({profile:{priorityOffers,website}});
 const who=input_json=>({workspace_id:workspaceId,domain:target.domain,input_json});
 const hints=async input=>[...await transferHints(DB,who(input),target)];
 const strategy='project/staff/flat';
 const diagnostic=hit=>JSON.stringify([{code:'scout_transfer_v1',signals:[[strategy,hit]]}]);
 const put=(id,input,hit)=>DB.raw.prepare(`INSERT INTO buyer_research_jobs
  (id,workspace_id,requested_by,session_hash,domain,context_key,input_json,result_json,status,diagnostic_json)
  VALUES(?,?,?,?,?,?,?,'{}','complete',?)`).run(id,workspaceId,users.owner.id,users.owner.sessionTokenHash,id+'.example',id,input,diagnostic(hit));
 const first=scope('Structural steel'),second=scope('Staff training');
 put('a',first,1);put('b',first,1);
 assert.deepEqual(await hints(first),[[strategy,1]]);
 assert.deepEqual(await hints(second),[]);
 assert.deepEqual(await hints(scope('Structural steel','other.example')),[]);
 assert.deepEqual(await hints('{}'),[]);
 put('c',second,0);put('d',second,0);put('e',second,0);
 assert.deepEqual(await hints(second),[[strategy,-1]]);
 assert.deepEqual(await hints(first),[[strategy,1]]);
 DB.raw.prepare('UPDATE buyer_research_jobs SET diagnostic_json=? WHERE id=?').run(diagnostic(0),'b');
 assert.deepEqual(await hints(first),[]);
 assert.deepEqual(await hints(second),[[strategy,-1]]);
});
