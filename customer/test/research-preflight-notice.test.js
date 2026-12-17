const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
test('the market-research plan screen has a provider pre-flight line fed by the attention model',()=>{
 const html=read('index.html'),app=read('app.js');
 assert.match(html,/<p id="research-preview-providers" class="research-preview-providers" hidden><\/p>/);
 assert.match(app,/LeadIntelAttentionModel\?\.researchProviderNotice\?\.\(globalThis\.LeadIntelAttention\?\.providerStatus\?\.\(\)/);
 assert.match(app,/providerNode\.hidden=!providerNotice/);
 assert.match(read('market.css'),/\.research-preview-providers\{/);
});
test('the Companies review names Apollo and discovery providers that are not connected',()=>{
 const app=read('app.js');
 assert.match(app,/providerConnected\("apollo"\)\)warnings\.push\("Apollo is not connected/);
 assert.match(app,/!providerConnected\("openai"\)&&!providerConnected\("anthropic"\)&&!providerConnected\("gemini"\)\&\&!providerConnected\("perplexity"\)\)warnings\.push\("No AI research provider is connected/);
});
test('the attention centre exposes the last verified status only to its active account and workspace',async()=>{
 const f=require('./helpers/provider-status-fixture.cjs')();
 assert.equal(f.api.providerStatus(),null);
 const start=Date.now();
 await f.answer(0,[{provider:'openai',configured:true}],[{provider:'apollo',configured:true}]);
 const status=f.api.providerStatus();
 assert.equal(status.workspaceId,'w1');
 assert.ok(status.checkedAt>=start&&status.checkedAt<=Date.now());
 assert.equal(status.ai.providers[0].provider,'openai');
 assert.equal(status.services.providers[0].provider,'apollo');
 assert.equal(f.notices[0],status);
 f.bridge.session.authenticated=false;
 assert.equal(f.api.providerStatus(),null);
 f.bridge.session.authenticated=true;
 f.bridge.workspace.id='w2';
 assert.equal(f.api.providerStatus(),null);
});
