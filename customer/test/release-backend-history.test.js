const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
test('the static release identifies the push that deployed the Worker across merges and shallow history',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'release-history-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const root=path.resolve(__dirname,'../..');
 const run=(cmd,...args)=>execFileSync(cmd,args,{cwd:dir,encoding:'utf8'}).trim();
 const git=(...args)=>run('git',...args);
 const write=(file,body='')=>fs.writeFileSync(path.join(dir,file),body);
 for(const d of ['customer','backend','api','.github/workflows','scripts','v2','demo','admin'])fs.mkdirSync(path.join(dir,d),{recursive:true});
 for(const p of ['scripts/build-vercel-static.sh','.github/workflows/backend-ci.yml'])fs.copyFileSync(path.join(root,p),path.join(dir,p));
 for(const file of ['scripts/verify-discovery-deploy.mjs','scripts/fingerprint-static-assets.mjs','index.html','LeadIntel.html'])write(file);
 write('customer/index.html','__LEADINTEL_RELEASE_SHA__');
 git('init','-q','-b','main');git('config','user.email','fixture@example.test');git('config','user.name','Local Fixture');
 const commit=message=>{git('add','customer','backend','api','.github','scripts');git('commit','-qm',message);return git('rev-parse','HEAD');};
 function build(cwd=dir){
  execFileSync('bash',['scripts/build-vercel-static.sh'],{cwd,env:{PATH:process.env.PATH}});
  return JSON.parse(fs.readFileSync(path.join(cwd,'.vercel-static/release.json'),'utf8'));
 }
 write('backend/base','base');const first=commit('baseline');assert.equal(build().backend_commit,first);
 git('switch','-qc','feature');write('backend/handler.js','updated');const feature=commit('worker change');
 git('switch','-q','main');git('merge','-q','--no-ff','feature','-m','integrate worker');
 const merge=git('rev-parse','HEAD');assert.notEqual(merge,feature);
 assert.equal(build().backend_commit,merge);
 write('customer/page.js','app');const ui=commit('frontend only');
 const manifest=build();assert.equal(manifest.commit,ui);assert.equal(manifest.backend_commit,merge);
 git('clone','-q','--depth=2','file://'+dir,'shallow');
 for(const p of ['v2','demo','admin'])fs.mkdirSync(path.join(dir,'shallow',p));
 for(const file of ['index.html','LeadIntel.html'])write('shallow/'+file);
 assert.equal(build(path.join(dir,'shallow')).backend_commit,undefined);
 write('api/proxy.js','proxy');const proxy=commit('proxy update');assert.equal(build().backend_commit,proxy);
 fs.unlinkSync(path.join(dir,'backend/handler.js'));
 const deletion=commit('remove backend file');assert.equal(build().backend_commit,deletion);
});
