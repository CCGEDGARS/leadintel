import test from 'node:test';
import assert from 'node:assert/strict';
import {releaseGate} from '../../scripts/scout-shadow/legacy-parity-gate.mjs';
function good(){
 return [['norway-retest','N'],['norway-holdout','P'],['sweden','S']].flatMap(([group,p])=>Array.from({length:10},(_,i)=>{
 const id=p==='S'?p+(i+1):p+String(i+1).padStart(2,'0'),ok=i!==0||p==='S';
 return {group,id,pageHash:'a'.repeat(64),status:'paired',old:{pass:ok,expected:1,verified:ok?1:0,unsupported:0,decision:ok?'stop':'fallback',readAttempts:1},current:{pass:true,expected:1,verified:1,unsupported:0,decision:'stop',readAttempts:1}};
 }));
}
test('exact Norwegian and Swedish comparison retains all 30 cases and improves on ≥1 miss',()=>{
 const r=releaseGate(good(),{requireImprovement:true});
 assert.equal(r.pass,true);
 assert.equal(r.improved,2);
});
test('a different winning case cannot offset a regression on a formerly correct case',()=>{
 const rows=good();
 rows[1].current={...rows[1].current,pass:false,decision:'fallback',verified:0};
 assert.equal(releaseGate(rows,{requireImprovement:true}).pass,false);
});
test('zero unsupported passes and unchanged per-case allowance are required',()=>{
 for(const patch of [{unsupported:1},{readAttempts:2},{decision:'fallback'},{expected:0}]){
  const rows=good();Object.assign(rows[0].current,patch);
  assert.equal(releaseGate(rows).pass,false);
 }
});
test('unreadable, missing or duplicate rows do not silently shrink the comparator',()=>{
 const rows=good();
 assert.equal(releaseGate(rows.slice(1)).pass,false);
 assert.equal(releaseGate([...rows,rows[0]]).pass,false);
 rows[0].status='unreadable';
 assert.equal(releaseGate(rows).pass,false);
});
test('parity is a separate verdict from improvement',()=>{
 const rows=good().map(x=>({...x,old:{...x.current}}));
 assert.equal(releaseGate(rows).pass,true);
 assert.equal(releaseGate(rows,{requireImprovement:true}).pass,false);
});
