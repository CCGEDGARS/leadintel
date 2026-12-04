const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

// Owner audit, 4 Dec 2026 (overnight): the client's Treg-gated bulk email flow
// (paidEmailLimit) had no caller left — paid email and phone are per-person
// clicks, Apollo first with Treg only after a completed miss (owner decision,
// 3 Dec 2026). The dead branch carried a misleading toast demanding Treg as
// the email provider; nothing client-side may resurrect it.
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
test('the dead Treg-gated bulk email flow stays gone from the client',()=>{
 for(const f of ['discovery-ui.js','buyer-research-jobs.js']){
  assert.equal(read(f).includes('paidEmailLimit'),false,f+' no longer threads the dead option');
 }
 assert.equal(read('discovery-ui.js').includes('Enable Treg work-email lookup'),false,'the misleading Treg-primary toast is gone');
});
test('the per-person paid buttons state the Apollo-first order',()=>{
 assert.match(read('discovery-ui.js'),/Paid work phone lookup with Apollo and, after a completed miss, Treg\./);
});
