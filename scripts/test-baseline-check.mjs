#!/usr/bin/env node
// Test-failure baseline (working-speed rule 4, owner 30 Nov 2026): the known
// failing suites live in backend/test-baseline.json; this script runs the
// backend suites SEQUENTIALLY (rule 5) and fails ONLY on new failures, while
// reporting newly passing files so the baseline can shrink.
//
//   node scripts/test-baseline-check.mjs                 # full sequential run
//   node scripts/test-baseline-check.mjs test/a.test.mjs # subset
//   node scripts/test-baseline-check.mjs --update        # rewrite the baseline
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const root=path.join(path.dirname(new URL(import.meta.url).pathname),'..','backend');
const baselinePath=path.join(root,'test-baseline.json');
const update=process.argv.includes('--update');
const picked=process.argv.slice(2).filter(a=>a!=='--update');
const files=(picked.length?picked:fs.readdirSync(path.join(root,'test')).filter(f=>f.endsWith('.test.mjs')).map(f=>'test/'+f)).sort();
const baseline=fs.existsSync(baselinePath)?JSON.parse(fs.readFileSync(baselinePath,'utf8')):{files:{}};
const results={};
for(const file of files){
 let out='';
 try{out=execFileSync(process.execPath,['--import','./test/register-wasm-loader.mjs','--test',file],{cwd:root,encoding:'utf8',timeout:420000,stdio:['ignore','pipe','pipe']});}
 catch(error){out=String(error.stdout||'')+String(error.stderr||'');}
 const pass=Number((out.match(/^# pass (\d+)/m)||[])[1]||0),fail=Number((out.match(/^# fail (\d+)/m)||[])[1]||0);
 results[file]={pass,fail};
 process.stdout.write(`${file} :: pass ${pass} fail ${fail}\n`);
}
if(update){
 const failing=Object.fromEntries(Object.entries(results).filter(([,r])=>r.fail>0));
 fs.writeFileSync(baselinePath,JSON.stringify({generatedAt:new Date().toISOString(),note:'Known failing backend suites; the checker fails only on NEW failures. Shrink me: a newly passing file should be removed.',files:failing},null,1)+'\n');
 console.log(`\nBaseline rewritten: ${Object.keys(failing).length} known failing files.`);
 process.exit(0);
}
const fresh=[],healed=[];
for(const [file,r] of Object.entries(results)){
 const known=baseline.files[file]?.fail||0;
 if(r.fail>known)fresh.push(`${file}: ${r.fail} failing (baseline ${known})`);
 else if(known>0&&r.fail<known)healed.push(`${file}: ${r.fail} failing (baseline ${known}) — shrink the baseline`);
}
if(healed.length)console.log('\nNewly passing (prune the baseline):\n'+healed.join('\n'));
if(fresh.length){console.error('\nNEW failures beyond the baseline:\n'+fresh.join('\n'));process.exit(1);}
console.log('\nNo new failures beyond the baseline.');
