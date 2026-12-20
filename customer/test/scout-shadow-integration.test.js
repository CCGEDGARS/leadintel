const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {fileURLToPath}=require('node:url');
async function load(){return await import('../../scripts/scout-shadow/run.mjs');}
const ws='fixture-workspace',runId='fixture-run';
const quote='Acme Industrial fabricates heavy process equipment and installs systems at industrial wastewater plants.';
const website='https://acme.example/',url=website+'services';
function record(value){return {...value,scope:{workspaceId:ws,runId}};}
function make(){
 const rolePlan=[{id:'purchasing',terms:['Head of Procurement']}];
 const options={scope:{workspaceId:ws,runId},asOf:'2026-12-17',profiles:[record({key:'profile-a',data:{priorityOffers:'Drive systems',idealCustomer:'Industrial equipment manufacturers'}})],rows:[record({
  id:'row-a',profileKey:'profile-a',company:{name:'Acme Industrial',domain:'acme.example'},
  scan:{name:'Acme Industrial',website,identityStatus:'verified',identityUrl:website,officialText:''},
  baseline:{decision:'qualified',companyFit:82,people:1,directWork:0,sharedRoutes:0},
  companyGate:'qualified',fields:[{id:'fabrication',terms:['fabricates']}],seedUrls:[url],rolePlan,
  companyPages:[record({url,text:quote,sourceRead:true})],
  buyerPages:[record({url:website+'contact',sourceRead:true,text:'### Ada Analyst\nHead of Procurement\nada@acme.example'})],
  fitReply:record({origin:'simulation',json:{companies:[{domain:'acme.example',fit:84,relationship:'buyer',needStatus:'inferred',evidenceStatus:'sufficient',offerId:'offer-0',reason:'Drive systems are a plausible input for equipment at industrial plants.',buyerRole:'Industrial equipment OEM',evidence:[{url,quote}]}]}})
 })]};
 return options;
}
test('without the explicit operator switch no input is read and no replay is started',async()=>{
 const {runShadow}=await load();const bad={get scope(){throw Error('must not inspect any input');}};
 assert.deepEqual(await runShadow(bad),{status:'off',providerCalls:0});
});
test('private replay exercises the actual Step 2 scorer and contact pass without provider calls or contact disclosure',async()=>{
 const {runShadow}=await load(),data=make(),before=JSON.stringify(data);
 const x=await runShadow(data,{enabled:true});assert.equal(JSON.stringify(data),before);
 assert.equal(x.cases[0].scoutFit,84);assert.equal(x.cases[0].baseline.companyFit,82);
 assert.equal(x.cases[0].buyer.directWork,1);assert.equal(x.cases[0].buyer.candidates,1);assert.equal(x.providerCalls,0);
 assert.equal(x.cases[0].scoreBasis,'simulation');assert.doesNotMatch(JSON.stringify(x),/Ada|@acme|fixture-workspace|Acme Industrial|https:\/\//);
 assert.equal(x.cases[0].fitReceiptCount,1);
});
test('a different workspace or run rejects the batch before reading any sources',async()=>{
 const {runShadow}=await load();
 for(const target of ['profile','contact','score','row']){
  const input=make(), row=input.rows[0];
  const subject={profile:input.profiles[0],contact:row.buyerPages[0],score:row.fitReply,row}[target];
  subject.scope={workspaceId:ws,runId:'another-run'};
  await assert.rejects(runShadow(input,{enabled:true}),/scope/i);
 }
});
test('missing score replay stays unknown; rejected or unknown company never enters Buyer Pass',async()=>{
 const {runShadow}=await load();let i=make();delete i.rows[0].fitReply;
 const x=await runShadow(i,{enabled:true});assert.equal(x.cases[0].scoutFit,null);assert.equal(x.cases[0].buyer,null);
 i=make();i.rows[0].companyGate='unknown';assert.equal((await runShadow(i,{enabled:true})).cases[0].buyer,null);
});
test('a scorer response citing foreign evidence is rejected by the existing engine',async()=>{
 const {runShadow}=await load(),i=make();
 i.rows[0].fitReply.json.companies[0].evidence[0].url='https://other.example/';
 const x=await runShadow(i,{enabled:true});assert.equal(x.cases[0].scoutFit,null);assert.equal(x.cases[0].buyer,null);
});
test('a group staff page is not treated as a subsidiary contact without a reviewed branch scope',async()=>{
 const {runShadow}=await load();const i=make();i.rows[0].buyerPages[0].entityScope='group';
 const x=await runShadow(i,{enabled:true});assert.equal(x.cases[0].buyer.directWork,0);
 assert.ok(x.cases[0].flags.includes('group_roster_held'));
});
test('only approved corrections bound to the exact run, case and evidence digest become review fixtures',async()=>{
 const {runShadow,reviewedRegressions}=await load(),i=make(),x=await runShadow(i,{enabled:true});
 const c=x.cases[0], correction={scope:i.scope,caseKey:c.caseKey,reportKey:x.reportKey,evidenceKey:c.evidenceKey,approved:true,reason:'wrong_subsidiary',expected:'hold'};
 const rows=reviewedRegressions(i.scope,x,[correction,{...correction,approved:false},{...correction,evidenceKey:'anything'},{...correction,scope:{...i.scope,workspaceId:'other'}},{...correction,expected:'info@acme.example'}]);
 assert.equal(rows.length,1);assert.equal(rows[0].expected,'hold');assert.doesNotMatch(JSON.stringify(rows),/fixture-workspace|@acme|Ada/);
 assert.equal(reviewedRegressions(i.scope,{...x,reportKey:'0'.repeat(64)},[correction]).length,0);
});
test('the executable replay is opt-in and accepts a reproducible repository fixture',async()=>{
 const {spawnSync}=require('node:child_process'),path=require('node:path');
 const cli=path.resolve(__dirname,'../../scripts/scout-shadow/cli.mjs');
 const disabled=spawnSync(process.execPath,[cli,'/no/read/without/authorization.json'],{encoding:'utf8'});
 assert.equal(disabled.status,0);assert.equal(JSON.parse(disabled.stdout).status,'off');
 const fixture=path.resolve(__dirname,'../../scripts/scout-shadow/fictional-example.json');
 const result=spawnSync(process.execPath,[cli,'--offline',fixture],{encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);assert.equal(JSON.parse(result.stdout).cases[0].scoutFit,84);
});
test('a later run can replay an approved correction within the same workspace, without sharing it across workspaces',async()=>{
 const {runShadow,reviewedRegressions,evaluateReviewedRegressions}=await load(),i=make();
 const prior=await runShadow(i,{enabled:true}),c=prior.cases[0];
 const [fix]=reviewedRegressions(i.scope,prior,[{scope:i.scope,caseKey:c.caseKey,evidenceKey:c.evidenceKey,reportKey:prior.reportKey,approved:true,reason:'wrong_subsidiary',expected:'hold'}]);
 const sameRun=evaluateReviewedRegressions(i.scope,prior,[fix]);assert.equal(sameRun.passed,0);assert.equal(sameRun.failed,1);
 const later=JSON.parse(JSON.stringify(i).replaceAll('fixture-run','later-run'));later.rows[0].buyerPages[0].entityScope='group';
 const next=await runShadow(later,{enabled:true});assert.equal(evaluateReviewedRegressions(later.scope,next,[fix]).passed,1);
 const other=JSON.parse(JSON.stringify(later).replaceAll('fixture-workspace','other-workspace'));
 const foreign=await runShadow(other,{enabled:true});assert.equal(evaluateReviewedRegressions(other.scope,foreign,[fix]).unmatched,1);
});
