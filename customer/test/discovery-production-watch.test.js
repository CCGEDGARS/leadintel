const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '../..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'release-integrity.config.json'), 'utf8'));
const workflow = fs.readFileSync(path.join(root, '.github/workflows/release-integrity.yml'), 'utf8');
const corePath = path.join(root, 'scripts/release-integrity-core.mjs');
const SHA = '0123456789abcdef0123456789abcdef01234567';
const saveOwnerEntries = fs.readFileSync(path.join(root,'customer/index.html'),'utf8').match(/<script[^>]+src="(?:workspace-sync|server-bridge|app|process-map)\.js\?[^"]+"[^>]*><\/script>/g).join('\n');

test('production proof rejects stale connected-experience assets and returning browsers receive their new versions',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),entry=fs.readFileSync(path.join(root,'customer/index.html'),'utf8');
 for(const file of ['process-map.js','my-flows-ui.js','step-action-guidance.js','app-shell.css']){
  const url=entry.match(new RegExp('(?:src|href)="('+file.replace('.', '\\.')+'\\?[^"\\n]+)"'))?.[1];assert.ok(url,file);assert.equal(new URL(url,'https://example.test/').searchParams.get('experience-polish'),'20261118-v1',file);
 }
 const normal=productionFetch({customerHtml:entry,discoveryUi:fs.readFileSync(path.join(root,'customer/discovery-ui.js'),'utf8')});
 for(const [pathname,token,id]of [['/customer/process-map.js','node.isEqualNode','connected-navigation-refresh-20261118'],['/customer/my-flows-ui.js','summaryFlight','bounded-workflow-selector-20261118'],['/customer/step-action-guidance.js','guide?.dataset.moduleStep','single-live-journey-guidance-20261118'],['/customer/app-shell.css','Keep the working screen close on phones','compact-mobile-stage-navigation-20261118']]){
  const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'connected-experience',fetchImpl:async url=>{const result=await normal(url);return new URL(String(url)).pathname===pathname?response({text:(await result.text()).replaceAll(token,'stale-experience')}):result;},nonce:'connected-experience'});
  assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK);assert.equal(proof.smokeChecks.find(row=>row.id===id).passed,false);
 }
});

test('Messages startup fixes reach returning browsers and stale initialization assets block release proof',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),entry=fs.readFileSync(path.join(root,'customer/index.html'),'utf8'),discovery=fs.readFileSync(path.join(root,'customer/discovery-ui.js'),'utf8');
 for(const file of ['app.js','discovery-ui.js']){
  const url=entry.match(new RegExp('src="('+file.replace('.', '\\.')+'\\?[^"\\n]+)"'))?.[1];assert.ok(url,file);assert.equal(new URL(url,'https://example.test/').searchParams.get('message-startup'),'20261118-v1');
 }
 assert.match(discovery,/outreach-ui\.js\?[^`\n]*&message-startup=20261118-v1/);
 const normal=productionFetch({customerHtml:entry,discoveryUi:discovery});
 for(const [pathname,token,id]of [['/customer/outreach-ui.js','function ensureCampaignStudio(){return campaignStudio();}','messages-defaults-readonly-20261118'],['/customer/app.js','migrate(saved,essentials)','sender-migration-owned-fields-20261118']]){
  const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'messages-startup',fetchImpl:async url=>{const result=await normal(url);return new URL(String(url)).pathname===pathname?response({text:(await result.text()).replaceAll(token,'stale-startup')}):result;},nonce:'messages-startup'});
  assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK);assert.equal(proof.smokeChecks.find(row=>row.id===id)?.passed,false);
 }
});

test('production proof rejects missing research checkpoints, extracted evidence preservation and company-only saves',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore();
 const normal=productionFetch({customerHtml:fs.readFileSync(path.join(root,'customer/index.html'),'utf8'),discoveryUi:fs.readFileSync(path.join(root,'customer/discovery-ui.js'),'utf8')});
 for(const [pathname,token,id] of [
  ['/customer/app.js','run.acceptResults(found.results)','research-evidence-checkpoints'],
  ['/customer/market-engine.js','nextExtracted&&!currentExtracted','research-extracted-evidence-preservation'],
  ['/customer/research-report.js',"r.status==='error'?'Research failed'",'research-failure-report-status'],
  ['/customer/server-bridge.js',"payload?.intelligence_scope==='company'?'/companies/company-research':'/companies'",'company-only-save-bridge'],
  ['/customer/','market-checkpoints=20261117-v1','research-company-save-cache']
 ]){
  const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'research-checkpoints',fetchImpl:async url=>{const result=await normal(url);return new URL(String(url)).pathname===pathname?response({text:(await result.text()).replaceAll(token,'stale-research-checkpoint')}):result;},nonce:'research-checkpoints'});
  assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK,id);assert.equal(proof.smokeChecks.find(row=>row.id===id).passed,false,id);
 }
});

test('production proof rejects either stale signature loader independently',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),entry=fs.readFileSync(path.join(root,'customer/index.html'),'utf8'),ui=fs.readFileSync(path.join(root,'customer/discovery-ui.js'),'utf8');
 for(const token of ['brand-signature=20261115-v1','outreach-signature=20261115-v1']){
  const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'signature-loader',fetchImpl:productionFetch({customerHtml:entry.replaceAll(token,'stale-signature-loader'),discoveryUi:ui}),nonce:'signature-loader'});
  assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK,token);assert.equal(proof.smokeChecks.find(row=>row.id==='brand-signature-cache-entry').passed,false);
 }
});

async function loadCore() {
  return import(`${pathToFileURL(corePath).href}?test=${Date.now()}-${Math.random()}`);
}

test('saved company list buttons, export status and returning-browser cache are required for release proof',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),entry=fs.readFileSync(path.join(root,'customer/index.html'),'utf8');
 for(const name of ['company-lists.js','company-lists-ui.js','company-lists.css','discovery-ui.js']){
  const match=entry.match(new RegExp('(?:src|href)="('+name.replaceAll('.','\\.')+'\\?[^"\\n]+)"'));assert.ok(match,name);assert.equal(new URL(match[1],'https://example.test/').searchParams.get('company-list-save-export'),'20261119-v1');
  if(['company-lists.js','company-lists-ui.js'].includes(name))assert.equal(new URL(match[1],'https://example.test/').searchParams.get('saved-list-export'),'20261120-v2');
 }
 const normal=productionFetch({customerHtml:entry,discoveryUi:fs.readFileSync(path.join(root,'customer/discovery-ui.js'),'utf8')});
 for(const [pathname,token,id]of [['/customer/company-lists-ui.js','export-company-search-list','company-search-list-buttons-20261119'],['/customer/company-lists.js',"'Rank','Company','Website','Company fit score'",'company-search-list-export-20261119']]){
  const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'company-search-list',fetchImpl:async url=>{const result=await normal(url);return new URL(String(url)).pathname===pathname?response({text:(await result.text()).replaceAll(token,'stale-snapshot')}):result;},nonce:'company-search-list'});
  assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK);assert.equal(proof.smokeChecks.find(row=>row.id===id).passed,false);
 }
});

function response({ status = 200, json, text } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return json; },
    async text() { return text ?? JSON.stringify(json ?? {}); }
  };
}

function productionFetch({ customerHtml, discoveryUi, diagnosticsStatus=401, sessionStatus=401, privateSettingsStatus=401,storageStatus=401, premiumCss }) {
  return async url => {
    const parsed = new URL(String(url));
    if(['/customer/company-lists.js','/customer/company-lists-ui.js','/customer/research-task-ui.js','/customer/research-task-model.js'].includes(parsed.pathname))return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if(parsed.pathname==='/customer/copilot-context.js')return response({text:fs.readFileSync(path.join(root,'customer/copilot-context.js'),'utf8')});
    if(['/customer/market-engine.js','/customer/research-report.js'].includes(parsed.pathname))return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if(['/customer/brand-identity.js','/customer/channel-scripts.js','/customer/event-campaigns.js','/customer/market-research-ux.js','/customer/evidence-view.js','/customer/website-contact-ui.js','/customer/website-scanning.css'].includes(parsed.pathname))return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if(['/customer/monitoring-model.js','/customer/monitoring-inbox.js','/customer/monitoring-inbox.css','/customer/monitoring-manager.js','/customer/monitoring-manager.css'].includes(parsed.pathname))return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if(parsed.pathname==='/customer/qualification-settings.js')return response({text:fs.readFileSync(path.join(root,'customer/qualification-settings.js'),'utf8')});
    if(parsed.pathname==='/customer/company-search-progress.js')return response({text:fs.readFileSync(path.join(root,'customer/company-search-progress.js'),'utf8')});
    if(['/customer/website-activation.js','/customer/company-materials.js','/customer/delivery-ui.js','/customer/delivery-engine.js','/customer/buyer-research-jobs.js','/customer/buyer-handoff-recovery.js'].includes(parsed.pathname))return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if(parsed.pathname==='/api/integrations/mail/delivery-status')return response({status:401,json:{error:'Authentication required'}});
    if(parsed.pathname==='/api/buyers/research')return response({status:401,json:{error:'Authentication required'}});
    if(['/customer/opportunity-led-icp.js','/customer/profile-engine.js','/customer/evidence-policy.js','/customer/strategy-integrity.js','/customer/market-conditions-engine.js','/customer/market.css','/customer/intelligence-profile-runtime.js','/customer/canonical-profile-runtime.js','/customer/reference-customers.js'].includes(parsed.pathname))return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if(['/customer/commercial-profile-adviser.js','/customer/profile-adviser.css','/customer/company-research-security.js'].includes(parsed.pathname))return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if(parsed.pathname==='/customer/market-research-guard.js')return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if(parsed.pathname==='/customer/targeting-policy.js')return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if(parsed.pathname==='/customer/reference-customer-library.js')return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if(parsed.pathname==='/customer/canonical-intelligence.js')return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if(parsed.pathname==='/customer/setup-operation-trace.js')return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if(['/customer/background-task-centre.js','/customer/additional-contact-services.js'].includes(parsed.pathname))return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if(parsed.pathname==='/customer/premium.css')return response({text:premiumCss ?? fs.readFileSync(path.join(root,'customer/premium.css'),'utf8')});
    if(parsed.pathname==='/customer/styles.css')return response({text:fs.readFileSync(path.join(root,'customer/styles.css'),'utf8')});
    if(parsed.pathname==='/customer/conversation-workflow-ui.js')return response({text:fs.readFileSync(path.join(root,'customer/conversation-workflow-ui.js'),'utf8')});
    if(parsed.pathname==='/api/conversation-workflows')return response({status:401,json:{error:'Authentication required'}});
    if(['/customer/step-action-guidance.js','/customer/app-shell.css','/customer/language-pack-catalogue.js','/customer/message-translation-ui.js','/customer/company-materials.js','/customer/storyselling-ui.js','/customer/storyselling-native.js','/customer/original-scripts.js','/customer/original-scripts-ui.js'].includes(parsed.pathname))return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if(['/api/language-packs','/api/integrations/translation/google','/api/company-materials','/api/company-materials/profile-context','/api/story-bank','/api/workspace-skills'].includes(parsed.pathname))return response({status:401,json:{error:'Authentication required'}});
    if(['/customer/rich-text.js','/customer/rich-text-editor.js','/customer/rich-text.css'].includes(parsed.pathname))return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if(['/api/integrations/google-calendar/status','/api/integrations/microsoft-calendar/status'].includes(parsed.pathname))return response({status:401,json:{error:'Sign in to connect your calendar'}});
    if(parsed.pathname==='/customer/message-draft-history.js')return response({text:fs.readFileSync(path.join(root,'customer/message-draft-history.js'),'utf8')});
    if(parsed.pathname==='/customer/message-meeting-options.js')return response({text:fs.readFileSync(path.join(root,'customer/message-meeting-options.js'),'utf8')});
    if(parsed.pathname==='/api/operations/diagnostics')return response({status:diagnosticsStatus,json:{error:'Authentication required'}});
    if(parsed.hostname==='apollo-proxy.edgars-7e7.workers.dev'&&parsed.pathname==='/api/health')return response({json:{billing:'customer_only'}});
    if(['/customer/content-language.js','/customer/delivery-engine.js','/customer/outreach-automation.css','/customer/conversation-ui.js','/customer/delivery-ui.js','/customer/qualification-worker.js','/customer/qualification-display.js','/customer/reference-customer-portfolio.js','/customer/workspace-codec-worker.js','/customer/website-scanning-ui.js','/customer/website-scanning.js','/customer/release-freshness.js','/customer/outreach-automation-ui.js','/customer/campaign-research.js','/customer/campaign-plan.js','/customer/email-campaign-ui.js','/customer/email-campaigns.js','/customer/app.js'].includes(parsed.pathname))return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});if((parsed.pathname==='/api/email-campaigns'||parsed.pathname==='/api/email-campaigns/companies'))return response({status:401,json:{error:'Authentication required'}});if(parsed.pathname==='/customer/firecrawl-workspace-router.js')return response({text:fs.readFileSync(path.join(root,'customer/firecrawl-workspace-router.js'),'utf8')});
    if(parsed.pathname==='/api/conversations')return response({status:401,json:{error:'Authentication required'}});
    if(['/api/storage/status','/api/storage/files','/api/storage/preferences'].includes(parsed.pathname))return response({status:storageStatus,json:{error:'Authentication required'}});
    if(['/api/storage/checkout','/api/webhooks/stripe/storage'].includes(parsed.pathname))return response({status:405,json:{error:'Method not allowed'}});
    if (['/api/customer/state','/api/integrations/calendly/status'].includes(parsed.pathname)) return response({status:privateSettingsStatus,json:{error:'Authentication required'}});
    if(['/api/follow-up-assistant/context','/api/follow-up-assistant/save'].includes(parsed.pathname))return response({status:401,json:{error:'Authentication required'}});
    if(parsed.pathname==='/api/flows')return response({status:401,json:{error:'Authenticated workspace membership required'}});
    if (parsed.pathname === '/api/session') return response({status:sessionStatus,json:{authenticated:false}});
    if (['/api/script-library/creator','/api/script-library/inmail-draft','/api/integrations/gmail/test-send','/api/script-library','/api/writing-references','/api/content-materials'].includes(parsed.pathname)) return response({status:401,json:{error:'Authentication required'}});
    if (['/customer/linkedin-inmail-ui.js','/customer/linkedin-inmail-engine.js','/customer/approved-linkedin-inmail.js','/customer/test-email-ui.js','/customer/test-email.css','/customer/creator-library.js','/customer/channel-scripts.js','/customer/channel-scripts.css'].includes(parsed.pathname)) return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if (parsed.pathname === '/customer/writing-references-loader.js') return response({text:fs.readFileSync(path.join(root,'customer/writing-references-loader.js'),'utf8')});
    if (parsed.pathname === '/customer/writing-references-ui.js') return response({text:fs.readFileSync(path.join(root,'customer/writing-references-ui.js'),'utf8')});
    if (parsed.pathname === '/customer/api-transport.js' || parsed.pathname === '/customer/account-cache.js') return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if (parsed.pathname === '/release.json') {
      return response({ json: { service: 'leadintel-customer', commit: SHA, ref: 'main' } });
    }
    if (parsed.hostname === 'leadintel-api.edgars-7e7.workers.dev') {
      return response({ json: { ...config.backendHealth.json,storyselling_version:'storyselling-v1',company_lists_version:'20261118-v1',copilot_tasks_version:'20261118-v1' } });
    }
    if (parsed.pathname === '/customer/website-input-sync.js') {
      return response({text:fs.readFileSync(path.join(root,'customer/website-input-sync.js'),'utf8')});
    }
    if (parsed.pathname === '/customer/approved-workflow-ui.js') { return response({text:fs.readFileSync(path.join(root,'customer/approved-workflow-ui.js'),'utf8')}); }
    if (parsed.pathname === '/customer/first-party-research.js') { return response({text:fs.readFileSync(path.join(root,'customer/first-party-research.js'),'utf8')}); }
    if (['/customer/additional-contact-policy.js','/customer/additional-contact-services.js'].includes(parsed.pathname))return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if(parsed.pathname==='/customer/lookalike-discovery.js')return response({text:fs.readFileSync(path.join(root,'customer/lookalike-discovery.js'),'utf8')});
    if (parsed.pathname === '/customer/attention-centre-model.js') return response({text:fs.readFileSync(path.join(root,'customer/attention-centre-model.js'),'utf8')});
    if (['/customer/discovery-engine.js','/customer/crm-engine.js','/customer/buyer-outcome-benchmark.js'].includes(parsed.pathname)) { return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')}); }
    if (['/customer/workspace-codec-worker.js','/customer/step2-readiness-engine.js','/customer/confirmation-dialog.js','/customer/confirmation-dialog.css','/customer/approved-reference-scripts.js','/customer/follow-up-assistant.js','/customer/follow-up-assistant-ui.js','/customer/follow-up-assistant.css','/customer/website-activation.js','/customer/company-research-ui.js','/customer/market-engine.js','/customer/event-campaign-ui.js','/customer/event-campaigns.js','/customer/event-campaigns.css','/customer/process-map.js','/customer/writing-assistant.js','/customer/writing-workspace.js','/customer/writing-assistant-ui.js','/customer/writing-assistant-context.js','/customer/writing-assistant.css','/customer/writing-references-ui.js','/customer/workspace-storage-ui.js','/customer/workspace-storage-management.js','/customer/workspace-storage.css','/customer/attention-centre.js','/customer/app.js','/customer/shell-support-loader.js','/customer/message-facts.js','/customer/tool-account-links.js','/customer/ai-settings.css','/customer/subject-editor.js','/customer/my-flows-ui.js','/customer/my-flows.js','/customer/message-evidence.js','/customer/company-research-engine.js','/customer/page-quality.js','/customer/page-quality-ui.js','/customer/page-quality.css','/customer/production-gmail-ui.js','/customer/crm-ui.js','/customer/content-materials.js','/customer/ai-settings.js','/customer/personal-linkedin.js','/customer/copilot-loader.js','/customer/copilot-ui.js','/customer/copilot-api.js','/customer/message-editor.js','/customer/message-translations.js','/customer/message-workspace.js','/customer/message-workspace.css','/customer/personal-template-library.js','/customer/message-studio.js','/customer/state-budget.js','/customer/journey-progress.js','/customer/outreach-engine.js','/customer/outreach-ui.js','/customer/contact-confirmation-policy.js','/customer/service-settings-extension.js','/customer/workspace-sync.js','/customer/workspace-persistence.js','/customer/server-bridge.js'].includes(parsed.pathname)) return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if(['/customer/translation-preview.js','/customer/outreach-automation-delivery-handoff.js','/customer/research-brief.js','/customer/company-dossier.js','/customer/company-dossier-ui.js'].includes(parsed.pathname))return response({text:fs.readFileSync(path.join(root,parsed.pathname.slice(1)),'utf8')});
    if(parsed.pathname==='/customer/discovery.css')return response({text:fs.readFileSync(path.join(root,'customer/discovery.css'),'utf8')});
    if (parsed.pathname === '/customer/discovery-ui.js') {
      return response({ text: discoveryUi });
    }
    if (parsed.pathname === '/customer/topbar.js') return response({ text: fs.readFileSync(path.join(root, 'customer/topbar.js'), 'utf8') });
    // The admin page (2026-10-25) is proven from the real files, like the production root.
    if (parsed.pathname === '/admin/') return response({ text: fs.readFileSync(path.join(root, 'admin/index.html'), 'utf8') });
    if (['/admin/admin.js','/admin/storage-plans.js','/admin/errors.js'].includes(parsed.pathname)) return response({ text: fs.readFileSync(path.join(root, parsed.pathname.slice(1)), 'utf8') });
    if (['/api/access/storage-plans','/api/access/errors'].includes(parsed.pathname)) return response({status:401,json:{error:'Authentication required'}});
    if (parsed.pathname === '/customer/') {
      return response({ text: customerHtml });
    }
    if (parsed.pathname === '/customer/access-gate.js') return response({ text: fs.readFileSync(path.join(root, 'customer/access-gate.js'), 'utf8') });
    if (parsed.pathname === '/') {
      // The production root is the invitation-only sign-in page; the proof reads the real file.
      return response({ text: fs.readFileSync(path.join(root, 'index.html'), 'utf8') });
    }
    return response({ status: 404, text: 'missing' });
  };
}

const storageEntries=['topbar.js','account-cache.js','ai-settings.js','attention-centre.js','api-transport.js','workspace-storage-management.js','research-report.js'].map(name=>fs.readFileSync(path.join(root,'customer/index.html'),'utf8').match(new RegExp('src="('+name.replaceAll('.','\\.')+'[^"]+)'))[0]).join('\n');
const workflowEntries=fs.readFileSync(path.join(root,'customer/index.html'),'utf8').split('\n').filter(line=>/conversation-workflow-ui\.js|conversation\.css|research-brief\.js/.test(line)).join('\n');
const step6EntryVersion=fs.readFileSync(path.join(root,'customer/index.html'),'utf8').match(/step6-journey=\d{8}-v\d+/)?.[0]||'';
const step1EntryVersion=fs.readFileSync(path.join(root,'customer/index.html'),'utf8').match(/step1-setup=\d{8}-v\d+/)?.[0]||'';
const step7EntryVersion=fs.readFileSync(path.join(root,'customer/index.html'),'utf8').match(/step7-delivery=\d{8}-v\d+/)?.[0]||'';
const buyerRefreshEntryVersion=fs.readFileSync(path.join(root,'customer/index.html'),'utf8').match(/buyer-refresh-recovery=\d{8}-v\d+/)?.[0]||'';
const creatorEntryVersion=fs.readFileSync(path.join(root,'customer/index.html'),'utf8').match(/creator-library=\d{8}-v\d+/)?.[0]||'';
const profileStageEntryVersion=fs.readFileSync(path.join(root,'customer/index.html'),'utf8').match(/profile-stage-deadlines=\d{8}-v\d+/)?.[0]||'';
const strategyRecoveryEntry='id="strategy-recovery-details" hidden Saved recovery copy This backup does not indicate a current cloud-save failure. opportunity-context-recovery=20261109-v1';
const companyProgressEntry='company-search-progress.js?v=20261109-v1 company-progress=20261109-v1';
const companyStrategyReopenEntry=fs.readFileSync(path.join(root,'customer/index.html'),'utf8').match(/company-strategy-reopen=\d{8}-v\d+/)?.[0]||'';
const buyerRetentionEntries = fs.readFileSync(path.join(root,'customer/index.html'),'utf8').match(/<script defer src="discovery-engine\.js[^"]*"><\/script>/)[0]+"\n<script defer src=\"discovery-ui.js?v=20260930-contact-suppression-v1&evidence-priority=20261101-v1&buyer-assessment-clock=20261114-v5\"></script>";
const radarEntry = fs.readFileSync(path.join(root,'customer/index.html'),'utf8').match(/<button id="open-opportunity-radar"[^>]*>[\s\S]*?<\/button>/)[0];
const setupSections = radarEntry + 'id="more-target-countries" id="add-country-toggle" id="project-brief-panel" id="save-project-brief" ';
const shell = setupSections + 'manual-company-search=20261120-v1 saved-list-export=20261120-v2 company-score-order=20261120-v1 company-list-save-export=20261119-v1 monitoring-ux=20261117-v1 id="refresh-monitoring" id="monitoring-refreshed-at" Next actions &amp; message preferences '+'market-checkpoints=20261117-v1 company-save-scope=20261117-v1 '+companyStrategyReopenEntry+' '+'root-proof=20261117-v1 byte-decode=20261117-v1 baseline-cache=20261117-v1 message-interaction=20261117-v1 recipient-view=20261117-v1 company-readability-ui=20261117-v1 company-ranking-engine=20261116-v1 company-ranking-ui=20261116-v1 company-ranking-css=20261116-v1 core-contact-wave=20261116-v1 brand-signature=20261115-v1 outreach-signature=20261115-v1 event-booking=20261115-v1 assistant-profile-review=20261115-v3 recipient-source-review=20261115-v1 recipient-refresh=20261115-v1 stand-optional=20261115-v1 messages-startup=20261115-v1 strategy-refresh=20261115-v1 offer-engine=20261114-v13 offer-display=20261114-v13 offer-review=20261114-v14 review-budget=20261114-v13 company-review-evidence=20261114-v11 save-progress=20261114-v9&budget-terminal=20261114-v10 company-stop=20261114-v9&budget-terminal=20261114-v10 company-stop=20261114-v9 snapshot-owner=20261114-v7&save-ack=20261114-v8&monitoring-filter=20261114-v2 presentation-fingerprint=20261114-v2&save-ack=20261114-v8&save-progress=20261114-v9 company-ranked-list=20261019-v1&company-settings=20261114-v8 official-email-linkedin=20261102-v1&company-settings=20261114-v8 snapshot-owner=20261114-v7&save-ack=20261114-v8 browser-recovery=20261114-v3&save-ack=20261114-v8 presentation-fingerprint=20261114-v2&save-ack=20261114-v8\n'+buyerRetentionEntries+'\n'+'research-preview=20261114-v4&snapshot-owner=20261114-v7 recovery-retention=20261114-v5 buyer-assessment-clock=20261114-v5 research-preview=20261114-v4 monitoring-manage monitoring-manager.css?v=20261111-categories-v1 monitoring-categories=20261111-v1 monitoring-model.js?v=20261110-universal-v1 monitoring-inbox.css?v=20261110-universal-v1 monitoring-purpose monitoring-message-mode universal-monitoring=20261110-v1 workspace-transfer=20261110-v1 ' + 'monitoring-return=20261110-v1 id="monitoring-approval-guide" id="cancel-monitoring-approval" id="strategy-handoff-purpose" ' + 'monitoring-reliability=20261110-v1 id="monitoring-review-strategy" Larger website lists rotate between runs. Findings appear in the Monitoring inbox. '+'buyer-review=20261110-v1 '+companyProgressEntry+' '+strategyRecoveryEntry+' '+profileStageEntryVersion+' '+creatorEntryVersion+' '+'automatic-paid-buyers=20261103-v1 buyer-request-size=20261103-v1 confirmed-four=20261103-v1 '+buyerRefreshEntryVersion+' '+step1EntryVersion+' '+step7EntryVersion+' '+step6EntryVersion+' '+ 'id="target-country" Add another country + Add country event-website=20261101-v1 event-setup=20261108-v2 discovery-ui.js?v=20260930-contact-suppression-v1&evidence-priority=20261101-v1 strategy-company-handoff=20261101-v1 buyer-buttons=20261031-v2 delivery-reliability=20261031-v1 messages-reliability=20261031-v1 buyers-audit=20261031-v1 companies-audit=20261031-v1 strategy-integrity.js?strategy-audit=20261030-v1 profile-audit=20261030-v1 setup-audit=20261030-v1 setup-operation-trace.js?v=20261030-v1 step5-audit=20261030-v1 buyer-routing=20261030-v1 status-recovery=20261030-v1 recording-review=20261030-v1 '+workflowEntries+'\n'+'book-skills=20261027-v1 mentor=20261027-v1 Company materials, references and success stories 5 PDFs + 10 images company-materials.js?v=20261026-v1 '+'data-target-market="Kazakhstan" kazakhstan-support=20261024-v1 admin-entry=20261026-v1 copilot-loader.js?v=20261011-business-research-v2&sidebar-flows=20261011-v1&classic-button=20261026-v4&history=20261027-v2&activity=20261117-v1&memory=20261026-v1&attention=20261026-v1&streaming=20261026-v1&research-tasks=20261118-v1 meeting-options=20261025-v1 rich-text.js?v=20261025-v1 rich-text-editor.js?v=20261025-v1 rich-text.css?v=20261025-v1&compact-controls=20261025-v2&link-actions=20261025-v1 delivery-records=20261024-v2 conversation-ui.js?v=20261023-v1 conversation.css?v=20261027-workflows-v1 writing-workspace=20261023-v1 sync-recovery-overflow=20261022-v1 research-brief.js?v=20261022-v4&evidence-priority=20261101-v1 shared-message-brief=20261022-v2 messages-audit=20261021-v1 company-dossier.js?v=20261021-v4 company-dossier-ui.js?v=20261021-v5&evidence-priority=20261101-v1 formula-execution=20261021-v2 buyer-polish=20261021-v2 buyer-polish=20261021-v1 confirm-contact-data=20261021-v1 company-assessment=20261021-v1 official-company-contacts=20261021-v4 buyer-force-refresh=20261021-v2 saved-buyer-resume=20261021-v1 '+'confirmation-dialog.js?v=20261021-v1 confirmation-dialog.css?v=20261021-v1 buyer-crm-close=20261021-v1 buyer-company-remove=20261021-v2 buyer-company-actions=20261021-v2 buyer-supervisor=20261021-v4&buyer-gmail=20261021-v2 buyer-email-button=20261021-v1 buyer-research-policy=20261021-v3 company-contact-record=20261020-v5 workspace-save=20261020-v1 buyer-runtime-recovery=20261020-v1 treg-paid-search=20261021-v1 paid-email-phone=20261021-v1 additional-contact-services.js?v=20261019-v1 '+fs.readFileSync(path.join(root,'customer/index.html'),'utf8').match(/<script src="state-budget\.js[^"]*"><\/script>/)[0]+'\n'+'audit-monitoring=20261015-v1 audit-delivery=20261015-v1 email-campaign-ui.js?v=20261014-v1 email-campaigns.css?v=20261014-v1 email-campaigns=20261014-v1\nassistant-window=20261015-v3 content-library=20261015-v2 step6-rescue=20261013-v11\n'+storageEntries+'\n'+'event-flow=20261012-v1 feature-focus monitoring-feature '+'id="account-recovery" Try again startup-recovery=20261011-v1 archive-storage=20261011-v2 indexed-snapshot=20261011-v1 id="account-recovery-message" placeholder="Your first and last name" sharing-privacy=20261011-v1 codec-loader=20261011-v1&snapshot-quota=20261011-v1 text-compression=20261011-v3 bundle-sync=20261011-v1 <script defer src="message-evidence.js?v=20261010-evidence-v3"></script> subject-evidence=20261010-v5 LeadIntel — Build Your Commercial Intelligence Strategy id="company-website" <script defer src="page-quality.js?v=20261010-v1"></script><script defer src="page-quality-ui.js?v=20261010-v1"></script> page-procedures=20261010-v1';
const boundedDiscoveryRuntime = [
 'core-style-speed=20261117-v1',
  (()=>{const ui=fs.readFileSync(path.join(root,'customer/discovery-ui.js'),'utf8');return ui.slice(ui.indexOf('function recoverUnchangedCompanyResearch('),ui.indexOf('function currentStrategyApproval('))+ui.slice(ui.indexOf('function sameStrategyFingerprint('),ui.indexOf('function restoreCheckedCompanyResearch('));})(),
  "message-interaction=20261117-v1",
  'function companyRankedCardBodyHtml( function rememberCompanyRows( function restoreCompanyRowFocus( company-row-summary companyStrategyReviewNoticeHtml(view) company-readability-css=20261117-v1',
  'function rankedCompanyResults() data-company-total companyDisplayPage(groups,0) view.rows.filter(row=>row.score!==null) handleCompanyReviewClick(event) company-ranking-css=20261116-v1',

  "if(row.status==='not_searched')",
  "const records=checks.flatMap",
  "Contact and source checks remain unfinished; use Recheck to continue.",
  "async function saveListedBuyerEmail",
  "email_status:'public_listed'",
  "Listed company email · Accepted Mailbox unverified",
  "assistant-profile-review=20261115-v3&outreach-signature=20261115-v1",
  "recoverRuntime?.();refreshed=true;return true;",
  "if(refreshed)window.dispatchEvent(new CustomEvent('leadintel:crm-refreshed',{detail:{workspaceId}}))",
  "recipient-source-review=20261115-v1",
  "Company scoring must not freeze the separately owned Buyers view. renderPipeline();refreshResearchBriefViews();\n  return;",
  'if(!discoveryMounted)ensureDiscoveryMounted({refreshCrm:false,preloadMessages:false}) if(preloadMessages)void loadOutreachModules()',
 'checkedCount?(["error","partial"].includes(discovery.status) budgetIncomplete,callsUsed:discoveryCallsUsed(),callLimit:discoveryCallLimit Evidence incomplete',
 'if(signal?.leadIntelSavedEvidenceOnly) if(plan.needsWeb&&!savedEvidenceOnly&&!rejectedFitFor(candidate)) data-review-action="saved-evidence" savedEvidenceOnly:true,targetDomain:key',
 'remainingBudgetInsufficient:!targetOnly&&!recheckOnly',
 "if(recheckOnly){ const retained=previousRawResults.filter(e=>e.sourceRead===true queries.push(...checks);discovery.queries=queries; runCandidates.filter(c=>!evaluated.has(canonicalDomain(c.domain))) Reviewed saved evidence and completed company checks before moving to the next company.",
 "if(budgetIncomplete)discovery.status='partial' canceled,budgetIncomplete checkedCount:runCandidates.length,websitesChecked:discovery.funnel.companySitesChecked const evidenceOwner=qualified||review if(partialCheckedTargets&&!qualified)continue",
 "stage:'Saving retained company evidence',total:2,completed:0,etaSeconds:null stage:'Confirming saved company evidence',completed:1,total:2",
 'function registerCompanySaveRetry( Retained evidence saved · research checks remain incomplete',
 'LeadIntelDiscovery.retainedBuyerQualification(person,',
  'Contact checks complete for Contact checks pending AI evidence review: (terminal||queued)&&progress.stages !terminal&&!queued&&index+1===active',
  'id="company-search-progress" function renderCompanySearchProgress() data-cancel-company-search discoveryProgress.completed=Math.floor(offset/16)+1 company-progress=20261109-v1',
  'function restoreDiscoveryNavigation() window.LeadIntelCustomerNavigation?.currentStep?.() (!current||current===5)',
  'function buyerContactResearchScope( data-buyer-contact-progress Up to 30 min for one person buyerRecheckOutcomes Recheck finished · aria-live="polite"',
  'channelOnly:true aria-pressed="${emailConfirmed}" const emailConfirmed=verified,linkedinConfirmed= const ready=verified&&crmAuthenticated() Confirm this person’s email to continue official pages read in this run',
  'inheritedDiscoveryRun inheritedRows?{rows:existingRows researchTaskId Checking retained buyer contacts',
  'rolesEvidenceChecked candidate.people=retainedPeople; dossierFailure LeadIntelDiscovery.retainBuyerIdentities(saved,profile,candidate)',
  'Official company email · Accepted progress(detail?.profilesReady===true||detail?.sourceRead===true)',
  'function armBuyerResearchDeadline( readMissing:false armDeadline(420000+DISCOVERY_REQUEST_TIMEOUT_MS)',
  'formulas:plan.dossierFormulas formulas:dossierPlan.dossierFormulas',
  'function refreshBuyerProgress(candidate) refreshBuyerProgress(candidate);buyerPulse=',
  'data-cancel-buyer-research Last completed check: readProgress:signal=>withDiscoveryDeadline clearTimeout(buyerPulse)',
  'const DEFAULT_DISCOVERY_TARGET=5; smallStartVersion:1 Waiting for search providers heartbeat=setTimeout(refreshWaiting,2000)',
  'function startManualCompanySearch() open:openDiscoveryFromHandoff Needs recheck No checked companies',
  'const reviewedMatches=verified.filter(matchesReviewed) reviewedCurrent() addBuyerToFlow(domain,index,{button,personId:String(person.id),reviewedRecipient}) The confirmed email changed. if(force)existingRows=officialResult?.freshRows||[] currentRows:evidence Retained/dossier quotes stay historical until a source read succeeds.',
  'paidOnly:true if(paidOnly&&!automatic&&!both) force:true,manualContact:true,researchOwner:candidate options={manualContact:true,...options,researchOwner}',
 "function buyerHydrationScope( function buyerHydrationSameIdentity( function buyerHydrationContact( Saved CRM buyer identity conflicts with retained local work.",
 "function captureBuyerAction( function buyerActionCurrent( selectionOwner:token data-person-id=",
 "async function confirmPublicBuyerSource( requireBuyerAction(owner) researchOwner",
 "saveHunter:async prepare:async accept:async",
 "function companyActionCandidate( function claimCompanySelection( data-company-key= function validateCompanySave(",
 "async function awaitDiscoveryRun( activeDiscoveryTaskId===taskId persistence:'failed'",
 "function companyStrategyCurrent( function retainDiscoveryEvidence( candidate.evidence=retainDiscoveryEvidence(candidate.evidence||[]",
 "function scheduleSavedBuyerPublicChecks(){ Opening retained work only reads their progress",
 "strategySignature:strategyStatus?.signature||window.LeadIntelStrategyIntegrity?.signature(main) strategyCurrent:strategyStatus?.current",
 "Array.isArray(main.referenceCustomerPortfolio?.lists)?null",
 "selectedInputKey()===expectedPeopleKey pending.owners",
 "manualContact:!automatic if(!manualContact&&ownerIsCurrent() personId:button.dataset.personId",
 "data-review-buyer-sync title:'CRM connection refreshed'",
  'writing-mentors=20261017-v1&messages-audit=20261021-v1',
  'buyer-public-summary data-contact-channel= View profile ↗ officialPageReads buyer-polish=20261021-v2 Checking public contact evidence public searches',
  'Building company dossier /api/ai/company-dossier companyDossier:',
  "discovery-assessment-gaps company assessments failure.detail|| buyerFitIssueCode:cachedFit(c)?.buyerFitIssueCode",
  'async function refreshOfficialCompanyContacts( data-refresh-company-contacts= published email routes inventoryRestored Read this source first Company contact sources company-published-routes Official linking page Resume company contacts data-official-contact-url if(candidate.people?.length&&LeadIntelDiscovery.buyerResearchCoveragePassed(candidate))continue;',
  "alternativeAction:'Save to CRM' choice==='alternative' Company saved to CRM · removed from the Buyers list Research changed during saving.",
  'function saveSelectedBuyerCompany( function removeSelectedBuyerCompany( applyBuyerCompanySelectionSnapshot(staged) Saved ✓ data-remove-buyer-company= Remove from Buyers',
 'Possible match · Unconfirmed Name-based Gmail patterns Gmail research ·',
 'function buyerQualitySupervisorHtml( priority buyers have confirmed contact data AI supervisor: checking research coverage',
  "channel==='gmail'?person.contactResearch?.checks?.gmail||{status:'not_searched'}",
  'function buyerResearchAccountabilityHtml( Mandatory depth: Adaptive deep researchTrace runMandatoryBuyerResearch(candidate,',
  'function prospectContactControls( Confirm data buyer-email-confirmed data-prospect-enrich-email function hydratePublishedCompanyEmails( function confirmPublishedCompanyContacts(',
  'function qualificationContext(){ previous.raw===raw qualificationContextCache={raw,scope,dependencies,profile,market:discoveryMarket(main)}',
  'CRM refresh request_timeout crm-refresh:',
  'const waitForRun=async operation=> BUYER_RESEARCH_CANCELED Cross-checking buyer evidence with grounded web research scopeIsCurrent',
  'function navigateBackFromDiscoveryStage() if(currentJourneyFocus()==="buyers"){setJourneyFocus("companies");renderAll();return;} $("back-to-strategy")?.addEventListener("click",navigateBackFromDiscoveryStage)',
  'async function discoverCampaign leadIntelScopeValid campaignPlan.results=runCandidates',
  'A new search does not replace your saved selections. No checked companies yet',
  'window.LeadIntelCampaignModuleLoader=async step outreach-ui.js?v=${OUTREACH_ASSET_VERSION}&style-application=20261011-v1&step6-recovery=20261011-v1&step6-subject=20261011-v1&writing-assistant=20261012-v1&message-startup=20261118-v1',
  'function buyerContinuationIssue( function pointToBuyerRequirement( guided-primary-action acquisitionFailed=false Completed buyer research stages',
  'const DISCOVERY_REQUEST_TIMEOUT_MS=25000;',
  'const DISCOVERY_RUN_TIMEOUT_MIN_MS=120000;',
  'function discoveryRunTimeoutMs(',
  'async function withDiscoveryDeadline( const firstPool= const fitCache=new Map(); Checking purchasing fit maxDurationMs:DISCOVERY_REQUEST_TIMEOUT_MS*2 Completed evidence was kept. company-verification=20261019-v3 discovery.lastSuccessfulRunAt=discovery.lastRunAt; company-ranked-list=20261019-v1 function restoreCheckedCompanyResearch() Checked · Manual review',
  'function ensureDiscoveryMounted(){}',
  'id="clear-company-results">Clear search results',
  'function clearCompanySearchResults(){}',
  'pipeline:discovery.pipeline',
  'delete meta.lastCompanyRun',
  'window.LeadIntelDiscoveryUI={open:openDiscoveryFromHandoff};',
  'openWebsiteBuyers renderWebsiteBuyerPanel pipelineClickHandler data-website-buyer-report data-open-scan-person Back to shortlist',
  'initDiscoveryWhenReady();',
  'companyResearchIncomplete=true;',
  'Research incomplete',
  'Buyer research saved locally',
  'Company website verification:',
  'buyer-contacts-v23-company-record Resume buyer research Identity discovery',
  'async function confirmResearchedPublicEmails await confirmResearchedPublicEmails(candidate,controller.signal,researchWorkspace,canContinue,owner,{readMissing:false}) contextGuard,researchOwner',
  'function buyerResearchCandidates( function buyerReviewEvidence( target:10,shortfall',
  "typeof response.text==='function'?response.text() Optional evidence review unavailable; individual source checks are retained timeoutMs:Math.min(DISCOVERY_REQUEST_TIMEOUT_MS,12000)",
  'const rolesRefreshBlocked= Saved people remain visible for review. candidate.people=retainedPeople;',
  'Buying committee coverage incomplete 2 + 2 buying committee represented data-research-executive 20261020-public-company-record-v1',
  'function companyReviewBatchPlan( async function reviewNextCompanyBatch( function renderCompanyReviewBatch( review-next-companies companies awaiting review batch-review=20261020-v1',
  'function rankedCheckedCompanies(){ function companyCandidateCardHtml( company-other-results Show other companies · shortlist-display=20261020-v1',
  'const deferredMentions= const followUpProfile= function renderSearchPreferences() company-search-preferences profileForQueries.searchFeedback= search-relevance=20261020-v1',
  'all-style-facts=20261022-v1',
  'buyer-actions=20261005-email-gate-v1 buyer-confirm-needed buyer-proceed-ready >Proceed data-recheck-buyer >Paid email >Paid phone Not found in checked sources Check incomplete async function recheckBuyerContact( Researching available free sources personIds:[String(person.id)],force:true Confirm an email for this person to enable Proceed',
  'buyer-selection=20261005-bridge-v1 function selectedEmailBuyer( Synchronization conflict: resolve the workspace versions above before selecting a recipient. scriptBuyer:choice,activeJourneyStage:6,visibleStep:6 data-buyer-selection-check await loadOutreachModules();',
  'const supplied=LeadIntelDiscovery.safeBuyerReviewEvidence(LeadIntelDiscovery.buyerSupervisorEvidence(candidate.people,rows)) buyerResearchCandidates automatic contact research for all retained people top 4 ranked recommendations Contact checks complete: data-research-buyer data-research-remaining Unverified email patterns Profile matched automatically Phone source needs rechecking function matchBuyerRoleEvidence( publicPhoneSourceCheck',
  "type:'contact.linkedin_confirmed' channel:'linkedin' async function recheckBuyerEmailSources("
  ,'function buyerAgentHtml( Recheck with Buyer Agent Identity / employer: Company trigger:',
 "Free discovery finished · Expand web research · uses credits shortlistGapHtml Show other contacts resumeIncomplete:refreshDossier",
].join('\n');

test('production proof accepts the bounded staged Discovery runtime', async () => {
  const { verifyRelease, VERDICTS } = await loadCore();
  const proof = await verifyRelease({
    config,
    expectedSha: SHA,
    ciConclusion: 'success',
    ciRunId: '199',
    fetchImpl: productionFetch({
      customerHtml: `${shell}${saveOwnerEntries}<script defer src="qualification-display.js?v=20261020-v1"></script><script defer src="discovery-ui.js?v=current&all-style-facts=20261022-v1&blank-preparation=20261011-v1&step6-recovery=20261011-v1&step6-subject=20261011-v1&search-relevance=20261020-v1&shortlist-display=20261020-v1&batch-review=20261020-v1&stage-back=20261020-v1&qualification-context=20261020-v3"></script>`,
      discoveryUi: boundedDiscoveryRuntime
    }),
    nonce: 'intended-timeout-contract'
  });

  assert.equal(proof.verdict, VERDICTS.PROVEN, proof.failures.join('\n'));
});

test('production proof blocks a missing Radar dashboard entry and a stale source picker',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore();
 const normal=productionFetch({customerHtml:fs.readFileSync(path.join(root,'customer/index.html'),'utf8'),discoveryUi:boundedDiscoveryRuntime});
 for(const [pathname,token,id] of [
  ['/customer/','open-opportunity-radar','radar-entry-20261217'],
  ['/customer/monitoring-manager.js','/monitors/suggest','radar-setup-20261217']
 ]){
  const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'radar',fetchImpl:async url=>{
   const result=await normal(url);
   return new URL(String(url)).pathname===pathname?response({text:(await result.text()).replaceAll(token,'removed')}):result;
  }});
  assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK);
  assert.equal(proof.smokeChecks.find(row=>row.id===id)?.passed,false);
 }
});

test('production proof rejects stale Ask LeadIntel reference coverage and control context',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),normal=productionFetch({customerHtml:fs.readFileSync(path.join(root,'customer/index.html'),'utf8'),discoveryUi:boundedDiscoveryRuntime});
 for(const [pathname,token,id] of [
  ['/customer/copilot-ui.js','reference websites read','copilot-durable-research-progress'],
  ['/customer/copilot-context.js','function currentCopilotControls(','copilot-visible-control-context'],
  ['/customer/copilot-loader.js','reference-research=20261117-v1','copilot-durable-research-assets']
 ]){const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'copilot-reference-context',fetchImpl:async url=>{const result=await normal(url);return new URL(String(url)).pathname===pathname?response({text:(await result.text()).replaceAll(token,'stale-copilot')}):result;},nonce:'copilot-reference-context'});assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK,id);assert.equal(proof.smokeChecks.find(row=>row.id===id).passed,false);}
});
test('production proof rejects a stale listed-email policy, handoff, serializer or cache owner',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),base=productionFetch({customerHtml:fs.readFileSync(path.join(root,'customer/index.html'),'utf8'),discoveryUi:fs.readFileSync(path.join(root,'customer/discovery-ui.js'),'utf8')});
 for(const [pathname,token,id] of [['/customer/contact-confirmation-policy.js',"contact.email_status==='public_listed'",'listed-company-email-policy'],['/customer/discovery-ui.js','async function saveListedBuyerEmail','listed-email-handoff'],['/customer/discovery-engine.js','function listedBuyerEmailSource','listed-email-reopen-preservation'],['/customer/','listed-company-email=20261116-v1','listed-email-cache-owners']]){
  const fetchImpl=async url=>{const result=await base(url);return new URL(String(url)).pathname===pathname?response({text:(await result.text()).replaceAll(token,'previous-listing-runtime')}):result;};
  const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'listed-email-regression',fetchImpl,nonce:'listed-email-regression'});
  assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK,id);assert.equal(proof.smokeChecks.find(row=>row.id===id).passed,false,id);
 }
});
test('production proof rejects a stale core contact scheduler, channel receipts or returning-browser cache',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),base=productionFetch({customerHtml:fs.readFileSync(path.join(root,'customer/index.html'),'utf8'),discoveryUi:fs.readFileSync(path.join(root,'customer/discovery-ui.js'),'utf8')});
 for(const [pathname,token,id] of [['/customer/discovery-engine.js','researchPerson(person,{coreOnly:true})','buyer-core-contact-wave'],['/customer/discovery-ui.js','const records=checks.flatMap','buyer-channel-receipt-recovery'],['/customer/','core-contact-wave=20261116-v1','buyer-core-contact-cache']]){
  const fetchImpl=async url=>{const result=await base(url);return new URL(String(url)).pathname===pathname?response({text:(await result.text()).replaceAll(token,'previous-contact-runtime')}):result;};
  const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'core-contact-regression',fetchImpl,nonce:'core-contact-regression'});
  assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK,id);assert.equal(proof.smokeChecks.find(row=>row.id===id).passed,false,id);
 }
});
test('both Companies scripts and the review layout refresh for returning browsers',()=>{
 const entry=fs.readFileSync(path.join(root,'customer/index.html'),'utf8');
 const sources=Array.from(entry.matchAll(/<script[^>]+src="([^"]+)"/g),match=>new URL(match[1],'https://example.test/'));
 for(const file of ['discovery-ui.js','company-search-progress.js'])
  assert.equal(sources.find(url=>url.pathname.endsWith('/'+file))?.searchParams.get('company-review-queue'),'20261119-v1',file);
 for(const file of ['discovery-ui.js','company-lists.js','company-lists-ui.js'])
  assert.equal(sources.find(url=>url.pathname.endsWith('/'+file))?.searchParams.get('company-score-order'),'20261120-v1',file);
 for(const file of ['discovery-ui.js','workspace-sync.js','attention-centre.js'])
  assert.equal(sources.find(url=>url.pathname.endsWith('/'+file))?.searchParams.get('company-sync-recovery'),'20261120-v1',file);
 const ui=fs.readFileSync(path.join(root,'customer/discovery-ui.js'),'utf8');
 assert.match(ui,/asset\("discovery\.css"\)\+"[^"]*company-review-queue=20261119-v1/);
});
test('production proof rejects an older cumulative ranking model, view, loader or score style',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),base=productionFetch({customerHtml:fs.readFileSync(path.join(root,'customer/index.html'),'utf8'),discoveryUi:fs.readFileSync(path.join(root,'customer/discovery-ui.js'),'utf8')});
 for(const [pathname,token,id] of [['/customer/discovery-engine.js','function rankCompanyResults(','cumulative-company-ranking-model'],['/customer/discovery-ui.js','view.rows.filter(row=>row.score!==null)','cumulative-company-ranking-view'],['/customer/','company-ranking-ui=20261116-v1','cumulative-company-ranking-cache'],['/customer/discovery.css','.company-review-score','cumulative-company-ranking-style']]){
  const fetchImpl=async url=>{const r=await base(url);return new URL(String(url)).pathname===pathname?response({text:(await r.text()).replaceAll(token,'previous-company-ranking')}):r;};
  const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'cumulative-ranking',fetchImpl,nonce:'cumulative-ranking'});
  assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK,id);assert.equal(proof.smokeChecks.find(c=>c.id===id).passed,false,id);
 }
});
test('production proof rejects a monitoring entry without its refreshed wrapper version',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore();
 const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'monitoring-cache',fetchImpl:productionFetch({customerHtml:shell.replace('monitoring-reliability=20261110-v1',''),discoveryUi:boundedDiscoveryRuntime}),nonce:'stale-monitoring-cache'});
 assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK);assert.equal(proof.smokeChecks.find(check=>check.id==='website-monitoring-controls-and-cache').passed,false);
});

test('production proof rejects the old stage back handler and a cached entry', async () => {
  const { verifyRelease, VERDICTS } = await loadCore();
  for (const stale of ['runtime', 'entry']) {
    const proof = await verifyRelease({
      config, expectedSha: SHA, ciConclusion: 'success', ciRunId: 'navigation',
      fetchImpl: productionFetch({
        customerHtml: `${stale==='entry'?shell.replaceAll('&stage-back=20261020-v1',''):shell}<script defer src="qualification-display.js?v=20261020-v1"></script><script defer src="discovery-ui.js?v=current&all-style-facts=20261022-v1&blank-preparation=20261011-v1&step6-recovery=20261011-v1&step6-subject=20261011-v1&search-relevance=20261020-v1&shortlist-display=20261020-v1&batch-review=20261020-v1${stale === 'entry' ? '' : '&stage-back=20261020-v1&qualification-context=20261020-v3'}"></script>`,
        discoveryUi: stale === 'runtime' ? boundedDiscoveryRuntime.replace('$("back-to-strategy")?.addEventListener("click",navigateBackFromDiscoveryStage)', '$("back-to-strategy")?.addEventListener("click",showStrategyStep)') : boundedDiscoveryRuntime
      }),
      nonce: `stale-stage-back-${stale}`
    });
    assert.equal(proof.verdict, VERDICTS.BLOCKED_SMOKE_CHECK);
    const gate = stale === 'runtime' ? 'company-stage-back-navigation' : 'company-stage-back-entry';
    assert.equal(proof.smokeChecks.find(check => check.id === gate).passed, false);
  }
});

test('production proof rejects anonymous access to private settings and workspace state',async()=>{
  const {verifyRelease,VERDICTS}=await loadCore();
  const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'privacy',fetchImpl:productionFetch({customerHtml:`${shell}<script defer src="discovery-ui.js?v=current&all-style-facts=20261022-v1&blank-preparation=20261011-v1&step6-recovery=20261011-v1&step6-subject=20261011-v1&search-relevance=20261020-v1&shortlist-display=20261020-v1&batch-review=20261020-v1"></script>`,discoveryUi:boundedDiscoveryRuntime,privateSettingsStatus:200}),nonce:'anonymous-access-regression'});
  assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK);
  for(const id of ['shared-link-anonymous-state-denied','shared-link-anonymous-booking-denied'])assert.equal(proof.smokeChecks.find(check=>check.id===id).passed,false);
});

test('production proof blocks the former module-graph Discovery bootstrap', async () => {
  const { verifyRelease, VERDICTS } = await loadCore();
  const proof = await verifyRelease({
    config,
    expectedSha: SHA,
    ciConclusion: 'success',
    ciRunId: '200',
    fetchImpl: productionFetch({
      customerHtml: `${shell}<script type="module" src="discovery-ui.js?v=old"></script>`,
      discoveryUi: `import "./content-variants.js";\n${boundedDiscoveryRuntime}`
    }),
    nonce: 'module-regression'
  });

  assert.equal(proof.verdict, VERDICTS.BLOCKED_SMOKE_CHECK);
  assert.match(proof.failures.join(' '), /discovery-bootstrap/i);
});

test('production proof blocks a Discovery runtime without a hard stop', async () => {
  const { verifyRelease, VERDICTS } = await loadCore();
  const proof = await verifyRelease({
    config,
    expectedSha: SHA,
    ciConclusion: 'success',
    ciRunId: '201',
    fetchImpl: productionFetch({
      customerHtml: `${shell}<script defer src="qualification-display.js?v=20261020-v1"></script><script defer src="discovery-ui.js?v=current&all-style-facts=20261022-v1&blank-preparation=20261011-v1&step6-recovery=20261011-v1&step6-subject=20261011-v1&search-relevance=20261020-v1&shortlist-display=20261020-v1&batch-review=20261020-v1"></script>`,
      discoveryUi: 'window.LeadIntelDiscoveryUI={open:openDiscoveryFromHandoff};\ninitDiscoveryWhenReady();'
    }),
    nonce: 'timeout-regression'
  });

  assert.equal(proof.verdict, VERDICTS.BLOCKED_SMOKE_CHECK);
  assert.match(proof.failures.join(' '), /discovery-runtime/i);
});

test('production proof blocks a Discovery runtime that performs hidden-stage startup work', async () => {
  const { verifyRelease, VERDICTS } = await loadCore();
  const proof = await verifyRelease({
    config,
    expectedSha: SHA,
    ciConclusion: 'success',
    ciRunId: '202',
    fetchImpl: productionFetch({
      customerHtml: `${shell}<script defer src="qualification-display.js?v=20261020-v1"></script><script defer src="discovery-ui.js?v=current&all-style-facts=20261022-v1&blank-preparation=20261011-v1&step6-recovery=20261011-v1&step6-subject=20261011-v1&search-relevance=20261020-v1&shortlist-display=20261020-v1&batch-review=20261020-v1"></script>`,
      discoveryUi: [
        'function buyerContinuationIssue( function pointToBuyerRequirement( guided-primary-action acquisitionFailed=false Completed buyer research stages',
  'const DISCOVERY_REQUEST_TIMEOUT_MS=25000;',
        'const DISCOVERY_RUN_TIMEOUT_MIN_MS=120000;',
        'function discoveryRunTimeoutMs(',
  'async function withDiscoveryDeadline( const firstPool= const fitCache=new Map(); Checking purchasing fit maxDurationMs:DISCOVERY_REQUEST_TIMEOUT_MS*2 Completed evidence was kept.',
        'window.LeadIntelDiscoveryUI={open:openDiscoveryFromHandoff};',
  'openWebsiteBuyers renderWebsiteBuyerPanel pipelineClickHandler data-website-buyer-report data-open-scan-person Back to shortlist',
        'initDiscoveryWhenReady();'
      ].join('\n')
    }),
    nonce: 'stage-isolation-regression'
  });

  assert.equal(proof.verdict, VERDICTS.BLOCKED_SMOKE_CHECK);
  assert.match(proof.failures.join(' '), /discovery-runtime/i);
});

test('release integrity re-verifies production automatically every fifteen minutes', () => {
  assert.match(workflow, /schedule:\s*\n\s*- cron:\s*['"]\*\/15 \* \* \* \*['"]/);
  assert.match(workflow, /id:\s*scheduled_ci/);
  assert.match(workflow, /github\.event_name == 'schedule'/);
  assert.match(workflow, /actions\/workflows\/customer-ci\.yml\/runs/);
});

 test('production proof blocks a missing first-party session proxy',async()=>{
  const {verifyRelease,VERDICTS}=await loadCore();
  const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'201',fetchImpl:productionFetch({customerHtml:`${shell}<script defer src="discovery-ui.js?v=current&all-style-facts=20261022-v1&blank-preparation=20261011-v1&step6-recovery=20261011-v1&step6-subject=20261011-v1&search-relevance=20261020-v1&shortlist-display=20261020-v1&batch-review=20261020-v1"></script>`,discoveryUi:boundedDiscoveryRuntime,sessionStatus:404}),nonce:'missing-session-proxy'});
  assert.notEqual(proof.verdict,VERDICTS.PROVEN);assert.ok(proof.failures.some(f=>f.includes('first-party-api-session')));
});

test('production proof blocks a missing controlled message editor asset',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),base=productionFetch({customerHtml:`${shell}<script defer src="discovery-ui.js?v=current&all-style-facts=20261022-v1&blank-preparation=20261011-v1&step6-recovery=20261011-v1&step6-subject=20261011-v1&search-relevance=20261020-v1&shortlist-display=20261020-v1&batch-review=20261020-v1"></script>`,discoveryUi:boundedDiscoveryRuntime});
 const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'203',fetchImpl:url=>new URL(url).pathname==='/customer/message-editor.js'?Promise.resolve(response({status:404,text:'missing'})):base(url),nonce:'missing-editor'});
 assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK);assert.match(proof.failures.join(' '),/controlled-message-editor/);
});

test('production proof blocks a missing mandatory page-check engine',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),normal=productionFetch({customerHtml:`${shell}<script defer src="discovery-ui.js?v=current&all-style-facts=20261022-v1&blank-preparation=20261011-v1&step6-recovery=20261011-v1&step6-subject=20261011-v1&search-relevance=20261020-v1&shortlist-display=20261020-v1&batch-review=20261020-v1"></script>`,discoveryUi:boundedDiscoveryRuntime});const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'201',fetchImpl:async url=>new URL(String(url)).pathname==='/customer/page-quality.js'?response({status:404,text:'missing'}):normal(url),nonce:'page-check-missing'});assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK);assert.ok(proof.failures.some(message=>message.includes('mandatory-page-checks-engine')));
});

test('production proof rejects anonymous access to script library',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),normal=productionFetch({customerHtml:shell,discoveryUi:boundedDiscoveryRuntime});
 const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'script-auth',fetchImpl:async url=>new URL(String(url)).pathname==='/api/script-library'?response({status:200,json:{core:[]}}):normal(url),nonce:'script-auth'});
 assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK);assert.equal(proof.smokeChecks.find(c=>c.id==='script-library-auth').passed,false);
});

// A cached visual asset must not be labelled as the intended production revision.
test('production proof rejects stale control styles and an unversioned entry', async () => {
  const { verifyRelease, VERDICTS } = await loadCore();
  for (const stale of ['styles', 'entry']) {
    const proof = await verifyRelease({
      config, expectedSha: SHA, ciConclusion: 'success', ciRunId: 'control-polish',
      fetchImpl: productionFetch({
        customerHtml: `${stale === 'entry' ? shell.replace('recording-review=20261030-v1', '') : shell}<script defer src="qualification-display.js?v=20261020-v1"></script><script defer src="discovery-ui.js?v=current&all-style-facts=20261022-v1&blank-preparation=20261011-v1&step6-recovery=20261011-v1&step6-subject=20261011-v1&search-relevance=20261020-v1&shortlist-display=20261020-v1&batch-review=20261020-v1&stage-back=20261020-v1&qualification-context=20261020-v3"></script>`,
        discoveryUi: boundedDiscoveryRuntime,
        ...(stale === 'styles' ? {premiumCss: '/* Cached stylesheet */'} : {})
      }), nonce: `stale-control-${stale}`
    });
    assert.equal(proof.verdict, VERDICTS.BLOCKED_SMOKE_CHECK);
    assert.equal(proof.smokeChecks.find(check => check.id === `recording-review-${stale}`).passed, false);
  }
});

test('production proof rejects anonymous operations diagnostics even if all other release artifacts match',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore();const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'operations-auth',fetchImpl:productionFetch({customerHtml:shell,discoveryUi:boundedDiscoveryRuntime,diagnosticsStatus:200}),nonce:'operations-auth'});
 assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK);assert.equal(proof.smokeChecks.find(check=>check.id==='operations-diagnostics-auth').passed,false);
});

test('production proof rejects an entry missing the offer-evidence policy cache version',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore();
 const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'199',fetchImpl:productionFetch({customerHtml:shell.replaceAll('research-brief.js?v=20261022-v4&evidence-priority=20261101-v1','research-brief.js?v=20261022-v4'),discoveryUi:boundedDiscoveryRuntime}),nonce:'missing-evidence-policy'});
 assert.notEqual(proof.verdict,VERDICTS.PROVEN);assert.ok(proof.failures.some(message=>message.includes('offer-evidence-priority-entry')));
});

test('production proof rejects an event entry without its website preparation cache version',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore();const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'201',fetchImpl:productionFetch({customerHtml:shell.replace('event-website=20261101-v1',''),discoveryUi:boundedDiscoveryRuntime}),nonce:'event-website-cache'});
 assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK);assert.ok(proof.failures.some(message=>message.includes('optional-event-website-entry')));
});


test('production proof rejects a stale Creator Library entry',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore();const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'201',fetchImpl:productionFetch({customerHtml:shell.replaceAll(creatorEntryVersion,'creator-library=20261101-v1'),discoveryUi:boundedDiscoveryRuntime}),nonce:'creator-library-cache'});
 assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK);assert.ok(proof.failures.some(message=>message.includes('creator-library-compact-entry')));
});


test('production proof rejects stale queued-review captions and missing review cache version',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore();
 for(const stale of ['runtime','entry']){
  const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'review-recovery',fetchImpl:productionFetch({customerHtml:shell.replaceAll(stale==='entry'?'buyer-review=20261110-v1':'unchanged-marker',''),discoveryUi:stale==='runtime'?boundedDiscoveryRuntime.replace('Contact checks complete for','Old review counter'):boundedDiscoveryRuntime}),nonce:'stale-review-'+stale});
  assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK);assert.equal(proof.smokeChecks.find(check=>check.id===(stale==='runtime'?'buyer-queued-review-coverage':'buyer-review-fresh-assets')).passed,false);
 }
});

test('production proof rejects missing contact button styles',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),normal=productionFetch({customerHtml:shell,discoveryUi:boundedDiscoveryRuntime});
 const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'contact-styles',fetchImpl:async url=>new URL(String(url)).pathname==='/customer/website-scanning.css'?response({status:404,text:'missing'}):normal(url),nonce:'missing-contact-styles'});
 assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK);assert.equal(proof.smokeChecks.find(c=>c.id==='website-contact-visible-button-borders').passed,false);
});


test('production proof rejects returning browsers without recovery storage v2 loader',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore();const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'archive-v2-cache',fetchImpl:productionFetch({customerHtml:shell.replaceAll('browser-recovery=20261114-v3','browser-recovery=old'),discoveryUi:boundedDiscoveryRuntime}),nonce:'stale-archive-v2'});assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK);assert.ok(proof.failures.some(message=>message.includes('browser-recovery-v2-returning-entry')));
});


test('production proof rejects a stale archive reference proof reader',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore();const normal=productionFetch({customerHtml:shell,discoveryUi:boundedDiscoveryRuntime});const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'archive-reference-v3',fetchImpl:async url=>new URL(String(url)).pathname==='/customer/account-cache.js'?response({text:fs.readFileSync(path.join(root,'customer/account-cache.js'),'utf8').replaceAll('leadintel-account-archive-v3-decoded-references-v3','old-reference-proof')}):normal(url),nonce:'stale-archive-reference-proof'});assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK);assert.ok(proof.failures.some(message=>message.includes('browser-recovery-v2-runtime')));
});

test('production proof rejects cached research preview authority and observer loaders',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore();for(const pathname of ['/customer/app.js','/customer/evidence-view.js','/customer/']){const normal=productionFetch({customerHtml:shell,discoveryUi:boundedDiscoveryRuntime});const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'preview-authority',fetchImpl:async url=>{const result=await normal(url);if(new URL(String(url)).pathname!==pathname)return result;return response({text:(await result.text()).replaceAll('research-preview=20261114-v4','old-preview')});},nonce:'stale-preview'});assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK,pathname);assert.ok(proof.failures.some(message=>message.includes('research-preview')),pathname);}
});

test('production proof blocks a stale retained buyer assessment implementation',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore();for(const pathname of ['/customer/discovery-engine.js','/customer/discovery-ui.js']){const normal=productionFetch({customerHtml:shell,discoveryUi:boundedDiscoveryRuntime});const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'retained-buyer-clock',fetchImpl:async url=>{const result=await normal(url);if(new URL(String(url)).pathname!==pathname)return result;return response({text:(await result.text()).replaceAll('retainedBuyerQualification','oldBuyerQualification')});},nonce:'stale-retained-buyer-clock'});assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK,pathname);assert.ok(proof.failures.some(message=>message.includes('retained-buyer-assessment-clock')),pathname);}
});

test('production proof rejects either cached buyer retention loader independently',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore();for(const file of ['discovery-engine','discovery-ui']){const stale=shell.replace(new RegExp('(<script defer src="'+file+'\\.js[^"\\n]*)\\&buyer-assessment-clock=20261114-v5'),'$1');assert.notEqual(stale,shell,file);const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'retained-buyer-loaders',fetchImpl:productionFetch({customerHtml:stale,discoveryUi:boundedDiscoveryRuntime}),nonce:'stale-buyer-loader'});assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK,file);assert.ok(proof.failures.some(message=>message.includes('retained-buyer-assessment-returning-loader-chain')),file);}
});

test('production proof rejects the cached local recovery reference decoder or its loader',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore();for(const stale of ['runtime','entry']){const normal=productionFetch({customerHtml:stale==='entry'?shell.replaceAll('decoded-local-references=20261114-v6','old-local-decoder'):shell,discoveryUi:boundedDiscoveryRuntime});const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'local-recovery-decoder',fetchImpl:async url=>{const result=await normal(url);if(stale!=='runtime'||new URL(String(url)).pathname!=='/customer/state-budget.js')return result;return response({text:(await result.text()).replaceAll('restoreLocalStorageValue','oldLocalDecoder')});},nonce:'stale-local-decoder'});assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK,stale);assert.ok(proof.failures.some(message=>message.includes(stale==='runtime'?'browser-recovery-local-section-decoder':'browser-recovery-v2-returning-entry')),stale);}
});

test('production proof blocks an app dependency that can replace the installed local decoder',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),normal=productionFetch({customerHtml:shell,discoveryUi:boundedDiscoveryRuntime});const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'app-local-decoder',fetchImpl:async url=>{const result=await normal(url);return new URL(String(url)).pathname==='/customer/app.js'?response({text:(await result.text()).replaceAll('decoded-local-references=20261114-v6','old-local-decoder')}):result;},nonce:'stale-app-decoder-dependency'});assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK);assert.ok(proof.failures.some(message=>message.includes('research-preview-draft-authority')));
});

test('the actual customer entry satisfies every mandatory release marker and preserves the offer-policy URL prefix',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),entry=fs.readFileSync(path.join(root,'customer/index.html'),'utf8');
 const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'actual-entry-markers',fetchImpl:productionFetch({customerHtml:entry,discoveryUi:fs.readFileSync(path.join(root,'customer/discovery-ui.js'),'utf8')}),nonce:'actual-customer-entry'});assert.equal(proof.verdict,VERDICTS.PROVEN,proof.failures.join('\n'));
 const broken=entry.replace('discovery-ui.js?v=20260930-contact-suppression-v1&evidence-priority=20261101-v1','discovery-ui.js?v=20260930-contact-suppression-v1&misordered-cache-marker=1&evidence-priority=20261101-v1');assert.notEqual(broken,entry);
 const rejected=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'actual-entry-misordered',fetchImpl:productionFetch({customerHtml:broken,discoveryUi:boundedDiscoveryRuntime}),nonce:'misordered-actual-entry'});assert.equal(rejected.verdict,VERDICTS.BLOCKED_SMOKE_CHECK);assert.equal(rejected.smokeChecks.find(row=>row.id==='offer-evidence-priority-entry').passed,false);
});

test('production proof blocks stale snapshot ownership, idempotence or module cache guards',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore();for(const [pathname,token]of [['/customer/account-cache.js','retirePublishedSnapshotPrevious'],['/customer/workspace-persistence.js','return finish(previous)'],['/customer/app.js','snapshot-owner=20261114-v7']]){const normal=productionFetch({customerHtml:shell,discoveryUi:boundedDiscoveryRuntime});const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'snapshot-owner-v4',fetchImpl:async url=>{const result=await normal(url);return new URL(String(url)).pathname===pathname?response({text:(await result.text()).replaceAll(token,'old-snapshot-owner')}):result;},nonce:'stale-snapshot-owner'});assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK,pathname);}
});

test('production proof rejects each stale company save boundary independently',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),entry=fs.readFileSync(path.join(root,'customer/index.html'),'utf8'),ui=fs.readFileSync(path.join(root,'customer/discovery-ui.js'),'utf8');
 for(const [pathname,token]of [['/customer/workspace-persistence.js','await rememberAcknowledgedWrite(workspaceId,version,next.payload,writeAccount,offThread?.ackHash||null)'],['/customer/server-bridge.js','async function recoverAcknowledgedCheckpoint('],['/customer/discovery-ui.js','function registerCompanySaveRetry('],['/customer/account-cache.js','localStorage:localStorageDiagnostics()'],['/customer/server-bridge.js','>64*1024'],['/customer/qualification-settings.js','workflow.openSettings()'],['/customer/approved-workflow-ui.js','openSettings:()=>openAutomation()'],['/customer/monitoring-inbox.js','rows.replaceChildren()'],['/customer/discovery-ui.js',"stage:'Saving retained company evidence',total:2,completed:0,etaSeconds:null"],['/customer/app.js','monitoring-filter=20261114-v2'],['/customer/company-search-progress.js',"['complete','no_results'].includes(status)&&!targetMet"],['/customer/','company-stop=20261114-v9'],['/customer/discovery-ui.js',"if(budgetIncomplete)discovery.status='partial'"],['/customer/discovery-ui.js','const evidenceOwner=qualified||review'],['/customer/','save-ack=20261114-v8']]){
  const normal=productionFetch({customerHtml:entry,discoveryUi:ui}),proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'company-save-boundary',fetchImpl:async url=>{const result=await normal(url);return new URL(String(url)).pathname===pathname?response({text:(await result.text()).replaceAll(token,'stale-save-boundary')}):result;},nonce:'stale-save-boundary'});
  assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK,pathname);
 }
});


test('production proof rejects a stale progressive company review, batch owner, headcount planner or returning loader',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),entry=fs.readFileSync(path.join(root,'customer/index.html'),'utf8'),ui=fs.readFileSync(path.join(root,'customer/discovery-ui.js'),'utf8');
 for(const [pathname,token]of [['/customer/discovery-ui.js','const retained=previousRawResults.filter(e=>e.sourceRead===true'],['/customer/discovery-ui.js','runCandidates.filter(c=>!evaluated.has(canonicalDomain(c.domain)))'],['/customer/discovery-engine.js','const attributed=index!==1'],['/customer/','company-review-evidence=20261114-v11']]){
  const normal=productionFetch({customerHtml:entry,discoveryUi:ui}),proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'company-review-evidence',fetchImpl:async url=>{const result=await normal(url);return new URL(String(url)).pathname===pathname?response({text:(await result.text()).replaceAll(token,'stale-review-evidence')}):result;},nonce:'stale-review-evidence'});
  assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK,pathname);
 }
});


test('production proof rejects stale company fact parsing, offer ownership and each returning policy loader',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),entry=fs.readFileSync(path.join(root,'customer/index.html'),'utf8'),ui=fs.readFileSync(path.join(root,'customer/discovery-ui.js'),'utf8');
 for(const [pathname,token]of [['/customer/discovery-engine.js',"assessmentPolicy:'independent-offer-application-v3'"],['/customer/discovery-engine.js','max:kind>0||m[1]||m[3]?Infinity:min'],['/customer/qualification-worker.js','offer-engine=20261114-v13'],['/customer/qualification-display.js','offer-worker=20261114-v13'],['/customer/discovery-ui.js','remainingBudgetInsufficient:!targetOnly&&!recheckOnly'],['/customer/company-search-progress.js',"run.scope!=='recheck'&&run.remainingBudgetInsufficient"],...['offer-engine','offer-display','offer-review','review-budget'].map(key=>['/customer/',key+'=20261114-'+(key==='offer-review'?'v14':'v13')])]){
  const normal=productionFetch({customerHtml:entry,discoveryUi:ui}),proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'company-fact-offer-policy',fetchImpl:async url=>{const result=await normal(url);return new URL(String(url)).pathname===pathname?response({text:(await result.text()).replaceAll(token,'stale-fact-offer-policy')}):result;},nonce:'stale-fact-offer-policy'});
  assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK,pathname+':'+token);
 }
});

test('production proof rejects a stale complete-read policy or a saved-only action without its web boundary',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),entry=fs.readFileSync(path.join(root,'customer/index.html'),'utf8'),ui=fs.readFileSync(path.join(root,'customer/discovery-ui.js'),'utf8');
 for(const [pathname,token]of [['/customer/discovery-engine.js','const extendsRead='],['/customer/discovery-ui.js','if(signal?.leadIntelSavedEvidenceOnly)'],['/customer/discovery-ui.js','if(plan.needsWeb&&!savedEvidenceOnly&&!rejectedFitFor(candidate))'],['/customer/discovery-ui.js','data-review-action="saved-evidence"']]){
  const normal=productionFetch({customerHtml:entry,discoveryUi:ui}),proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'complete-read-saved-only',fetchImpl:async url=>{const result=await normal(url);return new URL(String(url)).pathname===pathname?response({text:(await result.text()).replaceAll(token,'stale-complete-read-policy')}):result;},nonce:'stale-complete-read-policy'});assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK,pathname+':'+token);
 }
});

test('production proof rejects a stale retained-result label or last-run usage owner',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),entry=fs.readFileSync(path.join(root,'customer/index.html'),'utf8'),ui=fs.readFileSync(path.join(root,'customer/discovery-ui.js'),'utf8');
 for(const token of ['checkedCount?(["error","partial"].includes(discovery.status)','budgetIncomplete,callsUsed:discoveryCallsUsed(),callLimit:discoveryCallLimit']){const normal=productionFetch({customerHtml:entry,discoveryUi:ui}),proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'retained-status-owner',fetchImpl:async url=>{const result=await normal(url);return new URL(String(url)).pathname==='/customer/discovery-ui.js'?response({text:(await result.text()).replaceAll(token,'stale-retained-status-owner')}):result;},nonce:'retained-status-owner'});assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK,token);}
});

test('production proof rejects an old company comparison layout, stylesheet or returning-browser loader',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore(),base=productionFetch({customerHtml:fs.readFileSync(path.join(root,'customer/index.html'),'utf8'),discoveryUi:fs.readFileSync(path.join(root,'customer/discovery-ui.js'),'utf8')});
 for(const [pathname,token,id] of [['/customer/discovery-ui.js','function rememberCompanyRows(','company-list-readable-disclosure'],['/customer/discovery.css','minmax(0,1fr) 120px 170px 104px','company-list-readable-style'],['/customer/','company-readability-ui=20261117-v1','company-list-readable-cache']]){
  const fetchImpl=async url=>{const result=await base(url);return new URL(String(url)).pathname===pathname?response({text:(await result.text()).replaceAll(token,'old-company-comparison')}):result;};
  const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'company-comparison',fetchImpl,nonce:'company-comparison'});assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK,id);assert.equal(proof.smokeChecks.find(check=>check.id===id).passed,false,id);
 }
});


test('production proof rejects stale message interaction assets and returning-browser loaders',async()=>{
 const {verifyRelease,VERDICTS}=await loadCore();
 for(const [pathname,token,id] of [
  ['/customer/','baseline-cache=20261117-v1','workspace-acknowledged-cache-entry'],
  ['/customer/','root-proof=20261117-v1','workspace-root-reference-cache-entry'],
  ['/customer/account-cache.js','const rootReferenceProofs=new Map();','workspace-root-reference-proof-cache'],
  ['/customer/','byte-decode=20261117-v1','workspace-direct-byte-browser-loader'],
  ['/customer/workspace-codec-worker.js','byte-decode=20261117-v1','workspace-direct-byte-worker'],
  ['/customer/workspace-persistence.js','byte-decode=20261117-v1','workspace-direct-byte-worker-loader'],
  ['/customer/state-budget.js','const decoded=new Uint8Array(size);let offset=0;','workspace-direct-byte-decoder'],
  ['/customer/shell-support-loader.js','baseline-cache=20261117-v1','workspace-profile-answer-loader'],
  ['/customer/step2-readiness-engine.js',"typeof persistence?.syncedProfileAnswer==='function'",'workspace-profile-answer-receipt'],
  ['/customer/app.js','baseline-cache=20261117-v1','workspace-acknowledged-cache-import'],
  ['/customer/workspace-persistence.js','let decodedAcknowledgedBase=null','workspace-acknowledged-decode-cache'],
  ['/customer/','message-interaction=20261117-v1','message-interaction-cache-entry'],
  ['/customer/','recipient-view=20261117-v1','message-interaction-cache-entry'],
  ['/customer/discovery-ui.js','message-interaction=20261117-v1','message-interaction-dynamic-loader'],
  ['/customer/outreach-ui.js','function boundMessageCompanyId(','message-interaction-render-budget'],
  ['/customer/message-workspace.js','Checking your saved recipient before applying an approved template.','message-interaction-stable-controls'],
  ['/customer/message-workspace.css','.mw-style:disabled{opacity:.58;cursor:wait}','message-interaction-wait-state'],
  ['/customer/server-bridge.js','async function getCrmRecipient(','message-recipient-targeted-bridge']
 ]){
  const normal=productionFetch({customerHtml:shell,discoveryUi:boundedDiscoveryRuntime});
  const proof=await verifyRelease({config,expectedSha:SHA,ciConclusion:'success',ciRunId:'message-interaction',fetchImpl:async url=>{const result=await normal(url);return new URL(String(url)).pathname===pathname?response({text:(await result.text()).replaceAll(token,'stale-message-interaction')}):result;},nonce:'message-interaction'});
  assert.equal(proof.verdict,VERDICTS.BLOCKED_SMOKE_CHECK,pathname);assert.equal(proof.smokeChecks.find(row=>row.id===id).passed,false,pathname);
 }
});
