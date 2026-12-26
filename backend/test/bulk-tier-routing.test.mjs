import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {bulkTierModel} from '../src/copilot-service.js';

// Owner cost decision, 4 Dec 2026, extended to Steps 2 and 5 the same evening:
// extraction and planning are copy-work and run on the connected provider's
// small tier; final judgments (contact-evidence review, Step 4 evidence review)
// keep the workspace-selected model.
test('bulkTierModel routes flagship engines to their small tier and leaves judgments and cheap selections alone',()=>{
 assert.deepEqual(bulkTierModel({key:'openai:gpt-6-astra'}),{model:'gpt-6-luna'});
 assert.deepEqual(bulkTierModel({key:'anthropic:claude-opus-5-5'}),{model:'claude-haiku-5-5'});
 assert.deepEqual(bulkTierModel({key:'gemini:gemini-3.1-pro-preview'}),{model:'gemini-3.8-flash'});
 assert.deepEqual(bulkTierModel({key:'openai:gpt-6-luna'}),{},'an already-cheap selection is never rerouted');
 assert.deepEqual(bulkTierModel({key:'openai:gpt-6-astra'},'review'),{},'a review stage keeps the selected model');
 assert.deepEqual(bulkTierModel(null),{},'no engine, no override');
});

test('the Step 2/5 extraction and planning sites all route through the small tier; the evidence review does not',()=>{
 const read=path=>fs.readFileSync(new URL(path,import.meta.url),'utf8');
 assert.match(read('../src/website-scan.js'),/S\.MAX_COMPANIES\),maxOutputTokens:10000,signal,\.\.\.routed\}/,'page extraction (the 10k-token call) is routed');
 assert.match(read('../src/website-scan.js'),/const routed=bulkTierModel\(ai\);/,'the scan route comes from bulkTierModel');
 assert.match(read('../src/website-company-brief.js'),/maxOutputTokens:2500,signal:budget,\.\.\.override\}/,'the company brief is routed through the attempt helper');
 assert.match(read('../src/buyer-search-plan.js'),/maxOutputTokens:PLAN_OUTPUT_TOKENS,reasoningEffort:'low',thinking:'off',signal,\.\.\.routed\}/,'buyer search planning is routed');
 assert.match(read('../src/buyer-search-plan.js'),/routed=bulkTierModel\(engine\);/,'the planning route comes from bulkTierModel');
 assert.ok(!read('../src/contact-evidence-review.js').includes('bulkTierModel'),'the contact-evidence review stays on the selected model');
});

test('an unusable small-tier answer escalates once to the selected model (outcome guarantee, 5 Dec 2026)',()=>{
 const scan=fs.readFileSync(new URL('../src/website-scan.js',import.meta.url),'utf8');
 assert.match(scan,/catch\(cause\)\{\s*if\(!routed\.model\)throw cause;/,'scan extraction retries on the selected model only when it was routed');
 const brief=fs.readFileSync(new URL('../src/website-company-brief.js',import.meta.url),'utf8');
 assert.match(brief,/if\(!Object\.keys\(fields\)\.length&&routed\.model\)fields=await attempt\(\{\}\);/,'an empty routed brief gets one selected-model attempt');
 assert.match(brief,/catch\(cause\)\{if\(!routed\.model\)throw cause;fields=await attempt\(\{\}\);\}/,'an unusable routed brief gets one selected-model attempt');
});
