#!/usr/bin/env node
// Test-failure baseline (working-speed rule 4, owner 30 Nov 2026): the known
// failing suites live in backend/test-baseline.json; this script runs the
// backend suites SEQUENTIALLY (rule 5) and rejects new failures or incomplete runs, while
// reporting newly passing files so the baseline can shrink.
//
//   node scripts/test-baseline-check.mjs                 # full sequential run
//   node scripts/test-baseline-check.mjs test/a.test.mjs # subset
//   node scripts/test-baseline-check.mjs --update        # rewrite the baseline
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),'..','backend');
const baselinePath=path.join(root,'test-baseline.json');
const update=process.argv.includes('--update');
const picked=process.argv.slice(2).filter(a=>a!=='--update');
function incomplete(message){
 console.error('Baseline check incomplete: '+message);
 process.exit(2);
}
if(update&&picked.length)incomplete('a subset cannot replace the full baseline');
const available=fs.readdirSync(path.join(root,'test')).filter(f=>/\.test\.m?js$/.test(f)).map(f=>'test/'+f);
const files=(picked.length?[...new Set(picked.map(f=>f.replace(/^\.\//,'')))]:available).sort();
if(!files.length)incomplete('no backend tests found');
for(const file of files)if(!available.includes(file))incomplete('unknown test file '+file);
const baseline=JSON.parse(fs.readFileSync(baselinePath,'utf8'));
const results={};
let executed=0;
for(const file of files){
 // Node's default reporter depends on the runtime and terminal. A missing
 // TAP footer, killed worker or cancelled assertion cannot count as success.
 const run=spawnSync(process.execPath,['--import','./test/register-wasm-loader.mjs','--test','--test-reporter=tap',file],
  {cwd:root,encoding:'utf8',timeout:420000,maxBuffer:16*1024*1024,stdio:['ignore','pipe','pipe']});
 if(run.error||run.signal||![0,1].includes(run.status))incomplete(file+' failed to run ('+(run.error?.code||run.signal||run.status)+')');
 const count=label=>{
  const matches=[...run.stdout.matchAll(new RegExp('^# '+label+' ([0-9]+)\\r?$','gm'))];
  if(matches.length!==1)incomplete(file+' has no reliable '+label+' count');
  return Number(matches[0][1]);
 };
 const tests=count('tests'),pass=count('pass'),fail=count('fail'),cancelled=count('cancelled'),skipped=count('skipped'),todo=count('todo');
 if(!tests||cancelled||pass+fail+skipped+todo!==tests||run.status!==Number(fail>0))incomplete(file+' returned incomplete or contradictory results');
 executed+=pass+fail;
 results[file]={pass,fail,skipped,todo};
 process.stdout.write(file+' :: pass '+pass+' fail '+fail+' skipped '+skipped+' todo '+todo+'\n');
}
if(!executed)incomplete('no tests executed');
if(update){
 for(const file of Object.keys(baseline.files)){
  const result=results[file];
  if(!result||result.skipped||result.todo)incomplete('cannot retire an unverified baseline entry: '+file);
 }
 const failing=Object.fromEntries(Object.entries(results).filter(([,r])=>r.fail>0));
 fs.writeFileSync(baselinePath,JSON.stringify({generatedAt:new Date().toISOString(),note:'Known failing backend suites; the checker fails only on NEW failures. Shrink me: a newly passing file should be removed.',files:failing},null,1)+'\n');
 console.log(`\nBaseline rewritten: ${Object.keys(failing).length} known failing files.`);
 process.exit(0);
}
const fresh=[],healed=[];
for(const [file,r] of Object.entries(results)){
 const known=baseline.files[file]?.fail||0;
 if(r.fail>known)fresh.push(`${file}: ${r.fail} failing (baseline ${known})`);
 else if(!r.skipped&&!r.todo&&known>0&&r.fail<known)healed.push(`${file}: ${r.fail} failing (baseline ${known}) — shrink the baseline`);
}
if(healed.length)console.log('\nNewly passing (prune the baseline):\n'+healed.join('\n'));
if(fresh.length){console.error('\nNEW failures beyond the baseline:\n'+fresh.join('\n'));process.exit(1);}
console.log('\nNo new failures beyond the baseline.');
