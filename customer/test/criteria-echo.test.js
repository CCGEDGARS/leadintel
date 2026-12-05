const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const M=require('../company-lists.js');

// 5 Dec 2026, the owner. The engine reads hard rules out of the customer's own criteria text and judges every
// company against them, but never showed which rules it had read: a correct size exclusion looked like a bug
// (3 Dec, the "too large" parking). Every list now echoes what the engine understood — at the preview, before
// any money is spent, and in the saved list's criteria details — or says plainly that it read no such limits.

function criteria(campaignRequirements,answers={}){
 const options=M.options({targetMarkets:['Denmark'],answers:{ideal_customer:'Steel fabricators',...answers},market:{campaignRequirements,icps:[{id:'core',type:'core',active:true}],signals:[]}});
 return M.configuration({name:'Test',profileIds:['core'],signalMode:'off',count:10,markets:['Denmark']},options);
}

test('a size requirement read from the brief is echoed with its effect',()=>{
 const c=criteria('Buyers must have between 20 and 200 employees.');
 const lines=M.understoodCriteria(c);
 assert.equal(lines.length,1);
 assert.match(lines[0],/^Company size: 20–200 employees \(required/);
 assert.match(lines[0],/set aside/);
});

test('a preference is labelled as never excluding',()=>{
 const lines=M.understoodCriteria(criteria('We prefer companies with at least 50 employees.'));
 assert.equal(lines.length,1);
 assert.match(lines[0],/^Company size: at least 50 employees \(preferred — counts toward fit, never excludes a company\)$/);
});

test('a turnover requirement echoes the compact amount and currency',()=>{
 const lines=M.understoodCriteria(criteria('Only companies with minimum EUR 5 million annual turnover.'));
 assert.equal(lines.length,1);
 assert.match(lines[0],/^Turnover: at least EUR 5M annual turnover \(required/);
});

test('an exclusion range says such companies are set aside',()=>{
 const lines=M.understoodCriteria(criteria('Exclude companies with more than 500 employees.'));
 assert.equal(lines.length,1);
 assert.match(lines[0],/^Company size: more than 500 employees \(excluded — such companies are set aside\)$/);
});

test('an ownership preference is echoed',()=>{
 const lines=M.understoodCriteria(criteria('We prefer family-owned manufacturers.'));
 assert.equal(lines.length,1);
 assert.match(lines[0],/^Ownership: family owned \(preferred/);
});

test('a lookup request is echoed as report-only, no limit',()=>{
 const lines=M.understoodCriteria(criteria('Please check the employee count of each company.'));
 assert.equal(lines.length,1);
 assert.match(lines[0],/^Company size: looked up and shown for each company — no limit applied$/);
});

test('no rules read: the list says so instead of staying silent',()=>{
 const lines=M.understoodCriteria(criteria(''));
 assert.equal(lines.length,1);
 assert.match(lines[0],/^No size, turnover or ownership limits were read from your criteria/);
});

test('a legacy list without a parsed profile shows nothing rather than a false reassurance',()=>{
 assert.deepEqual(M.understoodCriteria({markets:['Denmark'],signals:[],mode:'any'}),[]);
 assert.deepEqual(M.understoodCriteria(null),[]);
});

test('the echo is rendered at the preview and in the saved list details',()=>{
 const ui=fs.readFileSync(path.join(__dirname,'..','company-lists-ui.js'),'utf8');
 const calls=ui.split('understoodHtml(').length-1;
 assert.ok(calls>=3,'helper defined and called at both render sites, found '+calls);
 assert.match(ui,/What LeadIntel understood from your criteria/);
 // Both sites: the preview block and the criteria details block.
 assert.match(ui,/criteriaSummary\(c\)\)\+'<\/p>'\+(?:\w+\(\)\+)?understoodHtml\(c\)/);
 assert.match(ui,/markets\.join\(', '\)\)\+'<\/p>'\+understoodHtml\(l\.criteria\)/);
});
