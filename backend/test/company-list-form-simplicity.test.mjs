import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Owner delegation, 4 Dec 2026: the Build-list form must not re-ask what the
// approved Strategy already answered. Profiles and signals collapse into one
// summary line; the detailed controls stay one click away, unchanged.
const ui=fs.readFileSync(path.join(process.cwd(),'..','customer','company-lists-ui.js'),'utf8');
const app=fs.readFileSync(path.join(process.cwd(),'..','customer','app.js'),'utf8');

test('profiles and signals sit behind one approved-Strategy summary with the controls intact',()=>{
 assert.match(ui,/id="company-list-strategy-details"/,'the summary wrapper exists');
 assert.match(ui,/Using your approved Strategy:/,'the summary names the source of truth');
 const summaryStart=ui.indexOf('id="company-list-strategy-details"');
 const detailsEnd=ui.indexOf('</details>',ui.indexOf('Signal importance'));
 const wrapped=ui.slice(summaryStart,detailsEnd);
 for(const control of ['name="profile"','name="profileMode"','name="signalMode"','name="signal"','name="mode"'])
  assert.ok(wrapped.includes(control),control+' stays available inside the summary');
 assert.equal(ui.includes('<legend>1. Targeting profiles</legend>'),false,'no stale section numbering');
});

test('the allowance copy matches the run-to-target rule (supersedes the 3 Dec standard-allowance copy, owner decision 4 Dec 2026)',()=>{
 assert.match(ui,/Leave blank to continue while the search finds useful leads\. Your connected providers bill for their usage; AI reasoning asks for your OK at each \$5\./);
 assert.equal(ui.includes('Blank uses the standard allowance'),false,'the superseded cap copy is gone');
});

test('the review modal speaks in research operations, not Firecrawl calls, and states the run-to-target rule',()=>{
 assert.equal(app.includes('Firecrawl calls. You can adjust both before searching.'),false);
 assert.match(app,/research operations\. Adjust both before searching; a blank limit runs to the target, pausing only at each \$5 of AI reasoning\./);
});
