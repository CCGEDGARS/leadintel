const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const newer='a'.repeat(40),older='b'.repeat(40),other='c'.repeat(40);
const load=()=>import('../../scripts/backend-deploy-order.mjs');
const health=sha=>async()=>Response.json({status:'ok',release_sha:sha});
// 23 Dec 2026: Backend CI for an older main commit finished after the run for a newer one and its deploy replaced the newer backend.
test('a verified commit that production already contains is not deployed over the newer release',async()=>{
 const {backendDeployOrder}=await load();
 const result=await backendDeployOrder({url:'https://worker.example/api/health',verifiedSha:older,fetchImpl:health(newer),isAncestor:(a,b)=>a===older&&b===newer});
 assert.equal(result.deploy,false);assert.equal(result.liveSha,newer);
});
test('a newer commit, the same commit again and an unrelated live release are deployed',async()=>{
 const {backendDeployOrder}=await load();const isAncestor=(a,b)=>a===older&&b===newer;
 assert.equal((await backendDeployOrder({url:'https://worker.example/api/health',verifiedSha:newer,fetchImpl:health(older),isAncestor})).deploy,true);
 assert.equal((await backendDeployOrder({url:'https://worker.example/api/health',verifiedSha:newer,fetchImpl:health(newer),isAncestor:()=>true})).deploy,true);
 assert.equal((await backendDeployOrder({url:'https://worker.example/api/health',verifiedSha:newer,fetchImpl:health(other),isAncestor})).deploy,true);
});
test('an unreadable live release or a failed comparison never blocks a deploy',async()=>{
 const {backendDeployOrder}=await load();
 for(const fetchImpl of [async()=>{throw Error('down');},async()=>new Response('',{status:503}),health('main'),health('')])
  assert.equal((await backendDeployOrder({url:'https://worker.example/api/health',verifiedSha:older,fetchImpl,isAncestor:()=>true})).deploy,true);
 assert.equal((await backendDeployOrder({url:'https://worker.example/api/health',verifiedSha:older,fetchImpl:health(newer),isAncestor:()=>{throw Error('unknown commit');}})).deploy,true);
 await assert.rejects(backendDeployOrder({url:'https://worker.example/api/health',verifiedSha:'main',fetchImpl:health(newer),isAncestor:()=>true}),/exact verified SHA/);
});
test('the deploy workflow asks before it migrates or deploys, with full history, and every later step obeys the answer',()=>{
 const workflow=fs.readFileSync(path.join(__dirname,'../../.github/workflows/backend-deploy.yml'),'utf8');
 const job=workflow.split('\n  deploy:')[1].split('\n  inspect-buyer-recovery:')[0];
 assert.match(job,/fetch-depth: 0/);
 const steps=job.split('\n      - name: ').slice(1),order=steps.findIndex(step=>step.includes('scripts/backend-deploy-order.mjs'));
 assert.equal(order,1,'the order check follows the checkout');
 assert.match(steps[order],/id: order/);
 for(const step of steps.slice(order+1))assert.match(step,/if: steps\.order\.outputs\.deploy == 'true'/,step.split('\n')[0]);
 assert.ok(job.indexOf('backend-deploy-order.mjs')<job.indexOf('npm run db:remote'));
});
