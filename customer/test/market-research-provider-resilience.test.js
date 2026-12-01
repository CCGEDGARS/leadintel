const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const customerRoot=path.join(__dirname,'..');
const resiliencePath=path.join(customerRoot,'market-research-provider-resilience.js');
const evidenceViewPath=path.join(customerRoot,'evidence-view.js');
const appPath=path.join(customerRoot,'app.js');
const indexPath=path.join(customerRoot,'index.html');
const marketCssPath=path.join(customerRoot,'market.css');
const firecrawlRouterPath=path.join(customerRoot,'firecrawl-workspace-router.js');
const processMapPath=path.join(customerRoot,'process-map.js');

async function loadResilienceModule(){
  const source=fs.readFileSync(resiliencePath,'utf8');
  const encoded=Buffer.from(source).toString('base64');
  return import(`data:text/javascript;base64,${encoded}#${Date.now()}-${Math.random()}`);
}

test('Market Research caps OpenAI wait time and collapses repeated provider failures',()=>{
  assert.equal(fs.existsSync(resiliencePath),true,'provider resilience module must exist');
  const source=fs.readFileSync(resiliencePath,'utf8');
  assert.doesNotMatch(source,/OPENAI_TIMEOUT_FLOOR_MS\s*=\s*75000/,'OpenAI must not turn a 30s budget into a 75s attempt');
  assert.match(source,/dedupeFailureRows/,'repeated provider failures must be collapsed in the run report');
  assert.match(source,/MutationObserver/,'late research report renders must also be normalized');
});

test('provider resilience is loaded before research starts and wraps the OpenAI request',()=>{
  const evidenceView=fs.readFileSync(evidenceViewPath,'utf8');
  const app=fs.readFileSync(appPath,'utf8');
  assert.match(evidenceView,/market-research-provider-resilience\.js\?v=20260916-latency-fix-v2/);
  assert.match(app,/import\s*{\s*withOpenAiRetry\s*,\s*cleanOpenAiResearchQuery\s*}\s*from\s*['"]\.\/market-research-provider-resilience\.js\?v=20260916-latency-fix-v2&diagnostics=20261001-v1&timing=20261001-v1&market-provider-routing=20261119-v1['"]/);
  assert.match(app,/withOpenAiRetry\(attempt=>\{assertMarketResearchRun\(run\)/);
  assert.match(app,/marketResearchRequest\(run,signal=>searchOpenAiWeb/);
});

test('provider failures cannot trigger owner-funded retry routes',()=>{
 const router=fs.readFileSync(firecrawlRouterPath,'utf8');const routed=router.slice(router.indexOf('async function routedFetch'));
 assert.match(routed,/CUSTOMER_ONLY_BILLING/);assert.doesNotMatch(routed,/return mode==='saving'\?response:originalFetch/);
});

test('Scrapling extraction fallback is exposed to the evidence pipeline',()=>{
  const router=fs.readFileSync(firecrawlRouterPath,'utf8');
  const app=fs.readFileSync(appPath,'utf8');
  assert.match(router,/X-LeadIntel-Extractor/);
  assert.match(router,/scrapling/);
  assert.match(app,/extractResearchPages/);
  assert.match(app,/buildAdaptivePlan/);
  assert.match(app,/buildQualityGate/);
});

test('OpenAI discovery automatically retries a timeout once',async()=>{
  const resilience=await loadResilienceModule();
  let attempts=0;
  await assert.rejects(()=>resilience.withOpenAiRetry(async()=>{
    attempts++;
    throw new Error('OpenAI search timed out');
  },{sleep:async()=>{}}),/remained unavailable after 2 attempts/i);

  assert.equal(attempts,2);
});

test('OpenAI research queries are concise, deduplicated and use one language',async()=>{
  const resilience=await loadResilienceModule();
  const cleaned=resilience.cleanOpenAiResearchQuery('Sweden Drawing development and mechanical engineering Swedish industrial manufacturers, Swedish industrial manufacturers, engineering Facility expansion ziņas paziņojums paplašināšanās');
  assert.equal(cleaned,'Sweden Drawing development and mechanical engineering Swedish industrial manufacturers engineering Facility expansion');
  assert.ok(cleaned.length<=180);
});
test('market search does not restart a timed out paid request',async()=>{
 const resilience=await loadResilienceModule();let calls=0;
 await assert.rejects(()=>resilience.withOpenAiRetry(async()=>{calls++;throw new Error('OpenAI search timed out');},{retryTimeouts:false,sleep:async()=>{throw new Error('Unexpected retry');}}),error=>error.message==='OpenAI search timed out'&&error.attempts===1);
 assert.equal(calls,1);
});
test('all OpenAI market search paths use provider budget and bounded timeout retries',()=>{
 const app=fs.readFileSync(appPath,'utf8');
 assert.equal((app.match(/runtime\.openAiTimeoutMs,"AI discovery"/g)||[]).length,1);
 assert.equal((app.match(/retryTimeouts:true/g)||[]).length,1);
 assert.doesNotMatch(app,/runtime\.requestTimeoutMs,"AI discovery"/);
 assert.match(app,/runtime\.requestTimeoutMs,"Firecrawl search"/);
});

test('OpenAI discovery does not retry configuration or validation failures',async()=>{
  const resilience=await loadResilienceModule();
  let attempts=0;

  await assert.rejects(()=>resilience.withOpenAiRetry(async()=>{
    attempts++;
    throw new Error('OpenAI integration is required for web search');
  },{sleep:async()=>{}}),/integration is required/i);

  assert.equal(attempts,1);
});

test('OpenAI discovery reports a clear terminal message after both transient attempts fail',async()=>{
  const resilience=await loadResilienceModule();
  let attempts=0;

  await assert.rejects(()=>resilience.withOpenAiRetry(async()=>{
    attempts++;
    throw new Error('OpenAI request failed (502)');
  },{sleep:async()=>{}}),error=>{
    assert.match(error.message,/remained unavailable after 2 attempts · Last error: OpenAI request failed \(502\)/);
    assert.equal(error.attempts,2);
    assert.equal(error.cause.message,'OpenAI request failed (502)');
    return true;
  });

  assert.equal(attempts,2);
});
test('terminal retry diagnostics preserve timeout reason and redact credential patterns',async()=>{
  const resilience=await loadResilienceModule();
  await assert.rejects(()=>resilience.withOpenAiRetry(async()=>{throw new Error('OpenAI search timed out sk-sensitive Bearer private-token');},{sleep:async()=>{}}),error=>{assert.match(error.message,/Last error: OpenAI search timed out/);assert.doesNotMatch(error.message,/sk-sensitive|private-token/);return true;});
});

test('partial OpenAI coverage explains that Firecrawl evidence was preserved and how to recover',async()=>{
  const resilience=await loadResilienceModule();
  const copy=resilience.describePartialCoverage({modeLabel:'Quick Overview',count:5,openAiStatus:'error',firecrawlStatus:'complete'});

  assert.deepEqual(copy,{
    status:'Quick Overview completed with 5 evidence sources. Firecrawl succeeded; AI page discovery was unavailable within the research time limit.',
    title:'Research completed with limited coverage',
    intro:'5 public evidence sources were saved. Retry only AI page discovery without losing these results.'
  });
  assert.equal(resilience.describePartialCoverage({modeLabel:'Quick Overview',count:0,openAiStatus:'error',firecrawlStatus:'error'}),null);
});

test('research completion is prominent while provider gaps remain explicit',()=>{
  const index=fs.readFileSync(indexPath,'utf8');
  const css=fs.readFileSync(marketCssPath,'utf8');
  const app=fs.readFileSync(appPath,'utf8');
  assert.match(index,/market\.css\?v=20260924-completion-status-space-v1/);
  assert.match(index,/app\.js\?v=20260928-signal-research-plan-v1/);
  assert.match(index,/id="market-research-status" role="status" aria-live="polite"/);
  assert.match(app,/outcome==="ready"\?"complete":status/);
  assert.match(app,/research-status-icon/);
  assert.match(app,/outcome==="ready"\?"saved":"available"/);
  assert.match(css,/\.research-panel>\.research-status\[data-status="complete"\]/);
  assert.match(css,/min-height:112px/);
  assert.match(css,/margin:24px 0 16px/);
  assert.match(css,/@media\(max-width:680px\)[\s\S]*?min-height:0/);
  assert.match(css,/\.research-status-icon/);
  assert.match(css,/\.research-status-copy em/);
  assert.match(app,/const show=.*includes\(status\)&&!count/);
});

test('partial coverage offers an OpenAI-only recovery that preserves Firecrawl evidence',()=>{
  const app=fs.readFileSync(appPath,'utf8');
  assert.match(app,/async function retryOpenAiDiscovery\(/);
  assert.match(app,/runMarketResearch\(state\.market\.researchMode,\{retryOnly:true\}\)/);
  assert.match(app,/mergeRetainedResearchEvidence\(previous.results,state.market.researchResults\)/);
  assert.match(fs.readFileSync(require.resolve("../research-report.js"),"utf8"),/data-extend-openai/);
  assert.match(fs.readFileSync(require.resolve("../research-report.js"),"utf8"),/Retry incomplete checks/);
  assert.match(app,/openAiRetryStatus/);
});


test('partial research offers one inline OpenAI extension action with live countdown progress',()=>{
  const app=fs.readFileSync(appPath,'utf8');
  assert.match(fs.readFileSync(require.resolve("../research-report.js"),"utf8"),/Retry incomplete checks/);
  assert.match(fs.readFileSync(require.resolve("../research-report.js"),"utf8"),/data-extend-openai/);
  assert.match(app,/function openAiRetryStatus/);
  assert.match(app,/s remaining/);
  assert.match(app,/AI discovery \${current}\/\${total} queries/);
  assert.match(app,/startOpenAiCountdown/);
  assert.doesNotMatch(app,/Extend with OpenAI/);
});
