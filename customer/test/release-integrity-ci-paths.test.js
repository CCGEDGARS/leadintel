const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'../..');
const customer=fs.readFileSync(path.join(root,'.github/workflows/customer-ci.yml'),'utf8');

test('Customer V2 CI is triggered by release integrity source and policy changes',()=>{
  for(const requiredPath of [
    'release-integrity.config.json',
    'scripts/release-integrity-core.mjs',
    'scripts/verify-release-integrity.mjs',
    '.github/workflows/release-integrity.yml',
    '.agents/skills/release-integrity/**',
    '.agents/skills/release-verification/SKILL.md',
    'docs/release-integrity-template.md',
    'docs/superpowers/specs/2026-08-31-release-provenance.md',
    'AGENTS.md'
  ])assert.match(customer,new RegExp(requiredPath.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
});

test('Customer V2 CI syntax-checks release integrity executables',()=>{
  assert.match(customer,/node --check scripts\/release-integrity-core\.mjs/);
  assert.match(customer,/node --check scripts\/verify-release-integrity\.mjs/);
});

const workflow=fs.readFileSync(path.join(root,'.github/workflows/release-integrity.yml'),'utf8');
const {spawnSync}=require('node:child_process');
function selectedBackendEvidence(runs){
 const line=workflow.split('\n').find(line=>line.includes('actions/workflows/backend-deploy.yml/runs')&&line.includes('.status == "completed"'));
 assert.ok(line,'the actual workflow must resolve completed backend runs');
 const expression=line.match(/jq -r --arg sha "\$\{EXPECTED_SHA\}" '([^']+)'/)[1];
 const result=spawnSync('jq',['-r','--arg','sha','expected',expression],{input:JSON.stringify({workflow_runs:runs}),encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);return result.stdout.trim().split('\n').filter(Boolean)[0]||'';
}
test('backend release evidence ignores skipped runs while retaining real failure and exact-SHA gates',()=>{
 const run=(id,conclusion,head_sha='expected',status='completed')=>({id,conclusion,head_sha,status});
 assert.equal(selectedBackendEvidence([run(3,'skipped'),run(2,'success'),run(1,'success','other')]),'2\texpected\tsuccess');
 assert.equal(selectedBackendEvidence([run(4,'skipped'),run(3,'failure'),run(2,'success')]),'3\texpected\tfailure','a real latest deployment failure must never fall back to older success');
 assert.equal(selectedBackendEvidence([run(3,'skipped'),run(2,'success','other'),run(1,null,'expected','in_progress')]),'','a skipped or unfinished run cannot prove deployment');
});
test('a skipped upstream workflow cannot initiate a failed production proof',()=>{
 assert.match(workflow,/prove-production:\s*\n\s*if:\s*\$\{\{ github\.event_name != 'workflow_run' \|\| github\.event\.workflow_run\.conclusion != 'skipped' \}\}/);
});

function importedCustomerPaths(){
 const queue=fs.readdirSync(path.join(root,'backend/src')).filter(name=>name.endsWith('.js')).map(name=>path.join(root,'backend/src',name)),visited=new Set(),customerFiles=new Set();
 while(queue.length){const file=queue.shift();if(visited.has(file))continue;visited.add(file);const text=fs.readFileSync(file,'utf8');
  for(const match of text.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*)['"](\.[^'"]+?\.js)(?:\?[^'"]*)?['"]/g)){const dependency=path.resolve(path.dirname(file),match[1]);if(dependency.startsWith(path.join(root,'customer')+path.sep)&&fs.existsSync(dependency)){customerFiles.add(path.relative(root,dependency));queue.push(dependency);}}
 }
 return [...customerFiles].sort();
}
function requiresBackend(filename){const line=workflow.split('\n').find(line=>line.trim().startsWith('changed_backend='));const expression=line.match(/jq -r '([^']+)'/)[1];const result=spawnSync('jq',['-r',expression],{input:JSON.stringify({files:[{filename}]}),encoding:'utf8'});assert.equal(result.status,0,result.stderr);return result.stdout.trim()==='true';}
test('every customer module imported by backend triggers exact backend deployment evidence',()=>{for(const file of importedCustomerPaths())assert.equal(requiresBackend(file),true,file);assert.equal(requiresBackend('customer/discovery-ui.js'),false,'a frontend-only UI change does not require an unrelated backend deployment');assert.equal(requiresBackend('backend/src/crm.js'),true);});
test('Backend CI runs for every imported shared module on both push and PR',()=>{const backend=fs.readFileSync(path.join(root,'.github/workflows/backend-ci.yml'),'utf8');for(const section of [backend.split('  push:')[1].split('  pull_request:')[0],backend.split('  pull_request:')[1].split('\njobs:')[0]]){const paths=[...section.matchAll(/^\s+- '([^']+)'/gm)].map(match=>match[1]);for(const file of importedCustomerPaths())assert.ok(paths.some(pattern=>new RegExp('^'+pattern.split('*').map(part=>part.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('.*')+'$').test(file)),file);}});

test('customer browser CI configuration changes trigger exact-SHA backend verification on push and PR',()=>{const backend=fs.readFileSync(path.join(root,'.github/workflows/backend-ci.yml'),'utf8');for(const section of [backend.split('  push:')[1].split('  pull_request:')[0],backend.split('  pull_request:')[1].split('\njobs:')[0]])assert.ok(section.includes("'.github/workflows/customer-ci.yml'"),'Exact-release gates need backend CI for browser workflow edits');});

test('an event proof reads the triggering run’s current conclusion, so a re-run cannot replay the frozen failure payload',()=>{
 assert.match(workflow,/event_current_conclusion="\$\(gh api "repos\/\$\{GITHUB_REPOSITORY\}\/actions\/runs\/\$\{EVENT_RUN_ID\}" --jq '\.conclusion'/);
 assert.match(workflow,/ci_conclusion="\$\{event_current_conclusion\}"/);
 assert.match(workflow,/backend_conclusion="\$\{event_current_conclusion\}"/);
 assert.ok(!/ci_conclusion="\$\{EVENT_CONCLUSION\}"/.test(workflow),'the frozen event conclusion must not feed the proof directly');
});

test('a completion event for a superseded commit defers instead of reporting the newer production as stale',()=>{
 assert.match(workflow,/compare\/\$\{EXPECTED_SHA\}\.\.\.\$\{tip_sha\}/);
 assert.match(workflow,/\[release-integrity\] SUPERSEDED sha=/);
 const defer=workflow.split('\n').find(line=>line.includes('Defer the proof while the sibling workflow'));
 assert.ok(defer,'sibling defer step stays');
 assert.match(workflow,/steps\.automatic_ci\.outputs\.superseded != 'true'/,'the sibling-defer message must not fire for a superseded commit');
});

test('a tip with no CI run gets real exact-SHA evidence dispatched instead of borrowed',()=>{
 assert.match(workflow,/actions\/workflows\/customer-ci\.yml\/dispatches" -f ref=main/,'the scheduled proof must dispatch Customer V2 CI for the uncovered tip');
 assert.match(workflow,/git\/refs\/heads\/main" --jq '\.object\.sha'.*= "\$\{EXPECTED_SHA\}"/,'dispatch only while the tip is still the commit being proven');
 assert.match(workflow,/CI_DISPATCHED sha=\$\{EXPECTED_SHA\}/,'the dispatch is named out loud');
 assert.match(workflow,/MISSING_CI_EVIDENCE sha=\$\{EXPECTED_SHA\}/,'a tip whose CI cannot be dispatched still fails with the missing evidence named');
 assert.ok(!/CI_EVIDENCE_EQUIVALENT/.test(workflow),'CI success for a different SHA never enters the proof');
 const scheduled=workflow.split('Resolve scheduled CI evidence')[1].split('Resolve manual CI')[0];
 assert.ok(/customer-ci\.yml\/runs\?branch=main&per_page=100/.test(scheduled),'scheduled evidence must also see dispatched runs');
 assert.match(workflow,/actions: write/,'dispatching needs actions write permission');
});
