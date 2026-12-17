const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');

test('both build roots include the customer runtime and omit tests, tools and previous build output',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'leadintel package '));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const here=(...parts)=>path.join(root,...parts);
 const write=(file,text='fixture')=>{
  fs.mkdirSync(path.dirname(here(file)),{recursive:true});
  fs.writeFileSync(here(file),text);
 };
 for(const name of ['scripts/build-vercel-static.sh','scripts/verify-discovery-deploy.mjs','scripts/fingerprint-static-assets.mjs','customer/scripts/build-vercel-static.sh','customer/discovery-ui.js','customer/app.js']){
  write(name,fs.readFileSync(path.join(__dirname,'../..',name)));
 }
 for(const file of ['index.html','LeadIntel.html','v2/index.html','demo/index.html','admin/index.html','customer/recovery.html','customer/test-email-ui.js','customer/assets/logo.svg'])write(file);
 write('customer/index.html','<script defer src="discovery-ui.js"></script><script defer src="test-email-ui.js"></script>');
 const excluded=['test/sample.test.js','api/backend.mjs','vercel.json','requirements.txt','scripts/build-vercel-static.sh','workspace-isolation.test.js','fixture.test.mjs','.vercel-static/stale.html'];
 for(const file of excluded)if(!fs.existsSync(here('customer',file)))write('customer/'+file);
 const env={...process.env,VERCEL_GIT_COMMIT_SHA:'a'.repeat(40),VERCEL_GIT_COMMIT_REF:'fixture'};
 for(const key of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR'])delete env[key];
 execFileSync('git',['init','-q'],{cwd:root,env});
 for(const mode of ['.','customer','customer']){
  const cwd=here(mode);
  execFileSync('bash',['scripts/build-vercel-static.sh'],{cwd,env});
  const out=path.join(cwd,'.vercel-static','customer');
  assert.match(fs.readFileSync(path.join(out,'index.html'),'utf8'),/test-email-ui\.js\?b=[a-f0-9]{12}/);
  assert.ok(fs.existsSync(path.join(out,'assets/logo.svg')));
  assert.deepEqual(excluded.filter(file=>fs.existsSync(path.join(out,file))),[]);
  assert.equal(fs.existsSync(path.join(out,'.vercel-static')),false);
  assert.ok(fs.existsSync(here('customer/scripts/build-vercel-static.sh')));
  assert.ok(fs.existsSync(here('customer/workspace-isolation.test.js')));
 }
});
