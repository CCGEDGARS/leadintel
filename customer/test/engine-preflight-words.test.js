const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const M=require('../company-lists.js');

// 5 Dec 2026, the owner (Layer-2 process rule). The preview warns about an engine whose last known state is
// out-of-credits before any spend, in the customer's words, and names the configured alternatives so the
// three-driver work (4 Dec) becomes an offered way out, not a hidden capability. Advisory only: the Start
// button stays live, because only the next real call can prove whether credits were added since.

test('a credits preflight names the engine and the connected alternatives',()=>{
 const text=M.enginePreflightNotice({status:'credits',provider:'openai',alternatives:['anthropic','gemini']});
 assert.match(text,/^Your main AI engine \(OpenAI\) last reported it was out of credits\./);
 assert.match(text,/pause immediately unless credits were added since/);
 assert.match(text,/Anthropic and Google Gemini are already connected — you can switch the main engine in AI settings\.$/);
});

test('one alternative reads singular; none offers connecting another engine',()=>{
 assert.match(M.enginePreflightNotice({status:'credits',provider:'openai',alternatives:['anthropic']}),/Anthropic is already connected/);
 assert.match(M.enginePreflightNotice({status:'credits',provider:'openai',alternatives:[]}),/Add credits, or connect another engine in AI settings\.$/);
});

test('a missing engine is said plainly; a healthy or unknown state says nothing',()=>{
 assert.equal(M.enginePreflightNotice({status:'missing'}),'No main AI engine is connected. Connect one in AI settings before starting research.');
 assert.equal(M.enginePreflightNotice({status:'ok',provider:'openai'}),'');
 assert.equal(M.enginePreflightNotice(null),'');
 assert.equal(M.enginePreflightNotice(undefined),'');
});

test('an unmapped provider name passes through rather than disappearing',()=>{
 assert.match(M.enginePreflightNotice({status:'credits',provider:'somefuture',alternatives:[]}),/\(somefuture\)/);
});

test('the preview renders the preflight and the credits pause carries the alternatives hint',()=>{
 const ui=fs.readFileSync(path.join(__dirname,'..','company-lists-ui.js'),'utf8');
 assert.match(ui,/criteriaSummary\(c\)\)\+'<\/p>'\+preflightHtml\(\)\+understoodHtml\(c\)/,'preview shows the preflight before the understood-criteria block');
 assert.match(ui,/Add credit in the '\+p\+' console, then resume\. Your results are kept\.'\+alternativesHint\(p\)/,'the credits pause sentence gains the switch-engine hint');
 assert.match(ui,/role="alert"/);
});

test('a web-provider credit issue speaks beside, or instead of, the engine warning',()=>{
 const both=M.enginePreflightNotice({status:'credits',provider:'openai',alternatives:[],web:{provider:'firecrawl',status:'credits'}});
 assert.match(both,/out of credits.*Firecrawl.*Company pages cannot be read until credits are added/s);
 const webOnly=M.enginePreflightNotice({status:'ok',provider:'openai',web:{provider:'firecrawl',status:'credits'}});
 assert.match(webOnly,/^Your web research provider \(Firecrawl\) last reported it was out of credits\./);
 assert.doesNotMatch(webOnly,/main AI engine/);
});
