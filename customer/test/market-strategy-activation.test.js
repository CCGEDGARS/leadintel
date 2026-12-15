import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const app = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
const index = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const discovery = fs.readFileSync(new URL("../discovery-ui.js", import.meta.url), "utf8");
const marketCss = fs.readFileSync(new URL("../market.css", import.meta.url), "utf8");

test("Step 4 places optional monitoring before the final Company Discovery handoff", () => {
  const monitoring = index.indexOf('id="monitoring-panel"');
  const activation = index.indexOf('id="strategy-activation-card"');
  assert.ok(monitoring >= 0, "monitoring panel is present");
  assert.ok(activation > monitoring, "final handoff follows monitoring");
  assert.match(index, /Monitor settings/);
  assert.match(index, /id="activate-market-strategy"[^>]*>Review & Continue to Companies →<\/button>/);
});

test("Company Discovery handoff has a review dialog with explicit blockers and warnings", () => {
  assert.match(index, /id="strategy-handoff-dialog"/);
  assert.match(index, /id="strategy-handoff-summary"/);
  assert.match(index, /id="strategy-handoff-blockers"/);
  assert.match(index, /id="strategy-handoff-warnings"/);
  assert.match(index, /id="cancel-strategy-handoff"/);
  assert.match(index, /id="confirm-strategy-handoff"/);
  assert.match(app, /function strategyHandoffModel\(\)/);
  assert.match(app, /function openStrategyHandoff\(\)/);
  assert.match(app, /Monitoring is off/);
  assert.match(app, /Approval opens Companies without starting research/);
  assert.match(app, /No active ICP/);
  assert.match(app, /No active buying signal/);
  assert.match(app, /Market research is optional/);
  assert.doesNotMatch(app, /blockers.push\("Market research has not completed/);
});

test("pre-flight explains weak signal coverage and provides direct repair actions", () => {
  assert.match(index, /id="strategy-handoff-repair-actions"/);
  assert.match(index, /id="review-buying-signals"/);
  assert.match(index, /id="retry-signal-recommendations"/);
  assert.match(app, /Only one active buying signal/);
  assert.match(app, /At least 3 active signals are recommended/);
  assert.match(app, /function reviewBuyingSignalsFromHandoff\(\)/);
  assert.match(app, /function retrySignalRecommendationsFromHandoff\(\)/);
});

test("pre-flight blocks zero signals and explains partial research without implying a smaller company list", () => {
  assert.match(app, /No active buying signal[\s\S]{0,240}required/);
  assert.match(app, /Approve Strategy and open Companies/);
  assert.match(app, /Fewer than 3 evidence sources/);
  assert.match(app, /hasLimitedResults:lowSignalCoverage\|\|lowEvidenceCoverage\|\|incompleteResearch/);
  assert.doesNotMatch(app, /Some research checks were unavailable; your \$\{evidence.length\} saved sources will still be used/);
});

test("recommended tender signals are not silently disabled by research-source settings", () => {
  assert.doesNotMatch(app, /!tendersAllowed[\s\S]{0,180}active:false/);
  assert.match(app, /LeadIntelMarket\.normalizeSignals\(generatedSignals,state\.market\.signals,state\.market\.deletedSignalIds,\{suggestionsOnly:true\}\)/);
});

test("activation waits for the canonical Discovery API and recovers visibly on timeout", () => {
  assert.match(app, /async function openDiscoveryAfterActivation\(\)/);
  assert.match(app, /await waitForDiscoveryOpen/);
  assert.match(app, /Companies did not open\. Please try again\./);
  assert.match(app, /Try Companies Again →/);
  assert.match(app, /await openDiscoveryAfterActivation\(\)/);
  assert.doesNotMatch(app, /\[100,300,700,1200\]/);
  assert.match(app, /\$\("confirm-strategy-handoff"\)\.addEventListener/);
  assert.doesNotMatch(app, /\$\("activate-market-strategy"\)\.addEventListener\("click",event=>[\s\S]{0,180}activateMarketStrategy/);
  assert.match(discovery, /window\.LeadIntelDiscoveryUI=\{open:openDiscoveryFromHandoff\}/);
  assert.match(index, /app\.js\?v=20260928-signal-research-plan-v1&icp-data-gates=1/);
  assert.match(marketCss, /\.strategy-handoff-dialog/);
});


test("data-dependent ICP switches are disabled until their real prerequisites exist", () => {
  assert.match(app, /function icpActivationRequirement\(icp=\{\}\)/);
  assert.match(app, /profileOnly!==true/);
  assert.match(app, /Array\.isArray\(item\?\.evidence\)&&item\.evidence\.length>0/);
  assert.match(app, /getCombinedActiveModel\?\.\(portfolio\.migrateLegacy\(saved\)\)/);
  assert.match(app, /<fieldset class="icp-edit-fields" \$\{icp\.active\?"":"disabled"\}/);
  assert.match(app, /function enforceIcpActivationRequirements\(\)/);
  assert.match(app, /const statusTitle=.*Setup required/);
  assert.match(app, /icp-state-notice/);
  assert.match(app, /leadintel:reference-customers-updated/);
  assert.match(app, /data-icp-unlock/);
  assert.match(marketCss, /\.market-toggle input:disabled\+span/);
  assert.match(marketCss, /\.icp-requirement/);
  assert.match(marketCss, /\.icp-unlock-hint/);
});

test('company discovery blocks unrelated seller signals and keeps earlier research out of active approval',()=>{
  assert.match(app,/LeadIntelCompanyBrain\?\.unrelatedSignals|LeadIntelCompanyBrain\?\.recommendSignals/);
  assert.match(app,/unrelatedSignals\?\.\(state\.profile\|\|\{\},signals\)/);
  assert.match(app,/earlierResearch\?\[\]:savedEvidence/);
  assert.match(app,/Approve Strategy and open Companies/);
  assert.match(app,/state\.market\.researchContextStale=true/);
  assert.match(app,/state\.market\.researchContextStale=false/);
});

test('buyer-role mismatch offers a no-research repair directly in the review dialog',()=>{
  assert.match(index,/id="repair-buyer-roles"[^>]*>Use industrial buyer roles · keep research/);
  assert.match(app,/async function repairBuyerRolesFromHandoff\(\)/);
  assert.match(app,/state=repair\(state\)/);
  assert.match(app,/renderStrategyHandoff\(\);\s*const saved=await window\.LeadIntelWorkspacePersistence\?\.saveWorkspace\?\.\(\)/);
  assert.match(app,/repairRoles\.hidden=!model\.actions\.includes\("repair-buyer-roles"\)/);
});

test('company handoff accepts configured strategy without optional market research',async()=>{
 const vm=await import('node:vm');
 const start=app.indexOf('function strategyHandoffModel(){');
 const end=app.indexOf('function renderStrategyHandoff',start);
 const fn=app.slice(start,end);
 const state={profile:{companyName:'Legal firm',priorityOffers:'Legal support'},market:{icps:[{active:true,name:'Business customers'}],signals:[{active:true,name:'Legal dispute'}],opportunities:[],researchResults:[],researchSourceStatus:{},researchStatus:'idle',monitoring:{}}};
 const context={syncResearchContextStale:()=>false,state,LeadIntelMarket:{normalizeMonitoring:()=>({enabled:false})},globalThis:{}};
 const result=vm.runInNewContext(fn+';strategyHandoffModel()',context);
 assert.equal(result.blockers.length,0);assert.ok(result.warnings.some(x=>x.includes('Market research is optional')));
 state.market.signals=[];
 assert.ok(vm.runInNewContext(fn+';strategyHandoffModel()',context).blockers.some(x=>x.includes('No active buying signal')));
});

test('a stale opportunity-led block says the profile changed since research ran and that a rerun reconnects automatically',()=>{
  // Owner request, 15 Dec 2026: the banner told users to run research without
  // saying why two finished reports no longer counted.
  assert.match(app,/changed after market research ran/);
  assert.match(app,/reconnects and activates automatically/);
  assert.match(app,/state\.market\.lastResearchAt/);
  assert.match(app,/no active opportunity with a public evidence source yet/);
  assert.match(app,/Run Market Research in Profile, then select an opportunity with a public evidence source\./);
});
