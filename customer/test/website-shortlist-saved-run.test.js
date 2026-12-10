const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{JSDOM}=require('jsdom');
const D=require('../discovery-engine.js');
const source=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');
// Owner ask 10 Dec 2026: reopening a saved buyer run must say "Saved result from <date/time>";
// a run the click actually started shows the normal finished label. Find buyers always searches fresh.
function progress({job,message='',openedAt=Date.now(),startedAt=null}={}){
 const ctx={LeadIntelDiscovery:D,esc:v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')};
 vm.createContext(ctx);
 vm.runInContext(source.slice(source.indexOf('function shortlistDuration('),source.indexOf('function updateShortlistClock(')),ctx);
 const html=ctx.websiteShortlistProgress({openedAt,startedAt},job,message);
 const dom=new JSDOM(`<div id="host">${html}</div>`);
 return {dom,doc:dom.window.document,html};
}
const finishedJob=(agoMs,extra={})=>({status:'complete',createdAt:new Date(Date.now()-agoMs).toISOString(),updatedAt:new Date(Date.now()-agoMs+367000).toISOString(),candidate:{buyerDiscovery:{officialStaffRoster:[{name:'Jan Sørensen'}]}},...extra});
test('a reopened saved run is labelled with its date',()=>{
 const {dom,doc}=progress({job:finishedJob(2*3600000)});
 assert.match(doc.querySelector('.shortlist-progress strong').textContent,/^Saved result from /);
 dom.window.close();
});
test('a run started by this click shows the normal finished label',()=>{
 const now=Date.now();
 const {dom,doc}=progress({job:{status:'complete',createdAt:new Date(now-360000).toISOString(),updatedAt:new Date(now).toISOString(),candidate:{buyerDiscovery:{officialStaffRoster:[{name:'Jan Sørensen'}]}}},openedAt:now-367000,startedAt:now-367000});
 assert.equal(doc.querySelector('.shortlist-progress strong').textContent,'Search finished');
 dom.window.close();
});
test('a running search never shows the saved label',()=>{
 const {dom,doc}=progress({job:{status:'running',phase:'official',createdAt:new Date().toISOString()},startedAt:Date.now()});
 assert.doesNotMatch(doc.querySelector('.shortlist-progress strong').textContent,/Saved result/);
 dom.window.close();
});
test('an error message wins over the saved label',()=>{
 const {dom,doc}=progress({job:finishedJob(2*3600000),message:'Research service returned 503'});
 assert.match(doc.querySelector('.shortlist-progress strong').textContent,/503/);
 dom.window.close();
});
test('a saved run that needs review keeps its outcome beside the date',()=>{
 const {dom,doc}=progress({job:finishedJob(3600000,{status:'needs_review'})});
 assert.match(doc.querySelector('.shortlist-progress strong').textContent,/^Saved result from .*checks open/);
 dom.window.close();
});
// Owner screenshots 10 Dec 2026 (Nordisk Staal): the finished header must never claim "Shortlist saved"
// (saving is an explicit click now) and must tell apart a site that names nobody from an unread directory.
test('a finished run with no roster on a site that names nobody says so, not "unconfirmed"',()=>{
 const now=Date.now();
 const job={status:'complete',createdAt:new Date(now-360000).toISOString(),updatedAt:new Date(now).toISOString(),candidate:{buyerDiscovery:{officialStaffRoster:[]}},diagnostics:[{code:'staff_directory_checked',reason:'No readable staff cards were found on the official website.'}]};
 const {dom,doc}=progress({job,openedAt:now-367000,startedAt:now-367000});
 const text=doc.querySelector('.shortlist-progress strong').textContent;
 assert.equal(text,'Search finished · no staff names found on the readable website pages');
 assert.doesNotMatch(text,/Shortlist saved|unconfirmed/);
 dom.window.close();
});
test('a finished run whose staff directory was never read says "staff directory not read"',()=>{
 const now=Date.now();
 const job={status:'complete',createdAt:new Date(now-360000).toISOString(),updatedAt:new Date(now).toISOString(),candidate:{buyerDiscovery:{}}};
 const {dom,doc}=progress({job,openedAt:now-367000,startedAt:now-367000});
 assert.equal(doc.querySelector('.shortlist-progress strong').textContent,'Search finished · staff directory not read');
 dom.window.close();
});
test('a reopened saved run with no roster carries the honest suffix too',()=>{
 const {dom,doc}=progress({job:finishedJob(2*3600000,{candidate:{buyerDiscovery:{officialStaffRoster:[]}},diagnostics:[{code:'staff_directory_checked',reason:'No readable staff cards were found on the official website.'}]})});
 assert.match(doc.querySelector('.shortlist-progress strong').textContent,/^Saved result from .*· no staff names found on the readable website pages$/);
 dom.window.close();
});
