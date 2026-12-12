import test from 'node:test';
import assert from 'node:assert/strict';
import {payloadRecordCleanup} from '../src/workspace-record-store.js';

// Cloudflare D1 rejects a compound SELECT with more than five terms
// ("too many terms in compound SELECT"), while local SQLite allows 500, so
// tests on node:sqlite cannot catch it. Check the generated SQL directly.
const D1_MAX_COMPOUND_TERMS=5;
function compoundTerms(sql){
 // Split into parenthesised scopes; count UNION/INTERSECT/EXCEPT per scope.
 const counts=[0];const stack=[0];let max=1;
 const tokens=sql.match(/\(|\)|\bUNION(?:\s+ALL)?\b|\bINTERSECT\b|\bEXCEPT\b/gi)||[];
 for(const token of tokens){
  if(token==='('){counts.push(0);stack.push(counts.length-1);}
  else if(token===')'){stack.pop();}
  else{const i=stack[stack.length-1];counts[i]++;max=Math.max(max,counts[i]+1);}
 }
 return max;
}
test('workspace record cleanup stays within D1 compound SELECT limit',()=>{
 const seen=[];const env={DB:{prepare:sql=>{seen.push(sql);return {bind:()=>({})};}}};
 payloadRecordCleanup(env,'w');payloadRecordCleanup(env,'w','snap');
 assert.equal(seen.length,2);
 for(const sql of seen)assert.ok(compoundTerms(sql)<=D1_MAX_COMPOUND_TERMS,`compound SELECT has ${compoundTerms(sql)} terms: ${sql.slice(0,200)}`);
});
test('the compound counter catches the six-term statement that broke production saves',()=>{
 assert.equal(compoundTerms('SELECT 1 WHERE x NOT IN (SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6)'),6);
 assert.equal(compoundTerms('SELECT 1 WHERE x NOT IN (SELECT 1 UNION SELECT 2) AND x NOT IN (SELECT 3 UNION SELECT 4)'),2);
});
