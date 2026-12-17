import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,mkdirSync,copyFileSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';

function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'leadintel baseline '));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 mkdirSync(join(dir,'backend/test'),{recursive:true});
 mkdirSync(join(dir,'scripts'));
 const file=join(dir,'scripts/test-baseline-check.mjs');
 copyFileSync(new URL('../../scripts/test-baseline-check.mjs',import.meta.url),file);
 const baseline=join(dir,'backend/test-baseline.json');
 writeFileSync(baseline,JSON.stringify({files:{}}));
 const write=(name,body)=>writeFileSync(join(dir,'backend/test',name),body);
 write('register-wasm-loader.mjs','');
 const run=(...args)=>{
  const env={...process.env};delete env.NODE_TEST_CONTEXT;
  const r=spawnSync(process.execPath,[file,...args],{env,encoding:'utf8',timeout:15000});
  assert.ifError(r.error);
  return {status:r.status,text:r.stdout+r.stderr};
 };
 return {run,write,baseline};
}

test('baseline command counts real tests in both backend extensions, even in a path with spaces',t=>{
 const {write,run}=fixture(t);
 write('one.test.mjs',"import test from 'node:test';test('real',()=>{});");
 write('two.test.js',"require('node:test')('broken',()=>{throw Error('controlled')});");
 const result=run();
 assert.equal(result.status,1,result.text);
 assert.match(result.text,/one.test.mjs :: pass 1 fail 0/);
 assert.match(result.text,/two.test.js :: pass 0 fail 1/);
 const subset=run('test/one.test.mjs');
 assert.equal(subset.status,0,subset.text);
 assert.match(subset.text,/pass 1 fail 0/);
});

test('missing files, cancelled tests and partial updates cannot produce a clean baseline',t=>{
 const {write,run,baseline}=fixture(t);
 const original=readFileSync(baseline,'utf8');
 write('one.test.mjs',"import test from 'node:test';test('real',()=>{});");
 write('cancel.test.mjs',"import test from 'node:test';test('unfinished',{timeout:10},()=>new Promise(resolve=>setTimeout(resolve,100)));");
 for(const args of [['test/missing.test.mjs'],['--update','test/one.test.mjs'],['--update'],['test/cancel.test.mjs']]){
  const result=run(...args);
  assert.equal(result.status,2,result.text);
  assert.doesNotMatch(result.text,/No new failures|Baseline rewritten/);
  assert.equal(readFileSync(baseline,'utf8'),original);
 }
});

test('an entirely skipped selection never proves the selected behavior',t=>{
 const {write,run}=fixture(t);
 write('skip.test.mjs',"import test from 'node:test';test.skip('no browser',()=>{});");
 assert.equal(run().status,2);
 write('pass.test.mjs',"import test from 'node:test';test('ok',()=>{});");
 const result=run();
 assert.equal(result.status,0,result.text);
 assert.match(result.text,/skipped 1/);
});

test('skipping a previously failing suite never counts as recovery',t=>{
 const {write,run,baseline}=fixture(t);
 const saved=JSON.stringify({files:{'test/skip.test.mjs':{pass:0,fail:1}}});
 writeFileSync(baseline,saved);
 write('skip.test.mjs',"import test from 'node:test';test.skip('missing dependency',()=>{});");
 write('pass.test.mjs',"import test from 'node:test';test('real',()=>{});");
 const check=run();
 assert.equal(check.status,0,check.text);
 assert.doesNotMatch(check.text,/Newly passing/);
 assert.equal(run('--update').status,2);
 assert.equal(readFileSync(baseline,'utf8'),saved);
});
