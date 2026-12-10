const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{JSDOM}=require('jsdom');
const D=require('../discovery-engine.js');
const source=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');
// Owner ask 10 Dec 2026: reopening a saved buyer run must say "Saved result from <date/time>"
// and offer a free Run again button; a run the click actually started shows neither.
function progress({job,message='',openedAt=Date.now(),startedAt=null}={}){
 const ctx={LeadIntelDiscovery:D,esc:v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')};
 vm.createContext(ctx);
 vm.runInContext(source.slice(source.indexOf('function shortlistDuration('),source.indexOf('function updateShortlistClock(')),ctx);
 const html=ctx.websiteShortlistProgress({openedAt,startedAt},job,message);
 const dom=new JSDOM(`<div id="host">${html}</div>`);
 return {dom,doc:dom.window.document,html};
}
const finishedJob=(agoMs,extra={})=>({status:'complete',createdAt:new Date(Date.now()-agoMs).toISOString(),updatedAt:new Date(Date.now()-agoMs+367000).toISOString(),candidate:{buyerDiscovery:{officialStaffRoster:[{name:'Jan Sørensen'}]}},...extra});
test('a reopened saved run is labelled with its date and offers a free Run again button',()=>{
 const {dom,doc}=progress({job:finishedJob(2*3600000)});
 const label=doc.querySelector('.shortlist-progress strong').textContent;
 assert.match(label,/^Saved result from /);
 const button=doc.querySelector('[data-scan-action="rerun-buyers"]');
 assert.ok(button,'Run again button rendered');
 assert.match(doc.querySelector('.shortlist-rerun small').textContent,/fresh free search/);
 dom.window.close();
});
test('a run started by this click shows the normal finished label and no Run again button',()=>{
 const now=Date.now();
 const {dom,doc}=progress({job:{status:'complete',createdAt:new Date(now-360000).toISOString(),updatedAt:new Date(now).toISOString(),candidate:{buyerDiscovery:{officialStaffRoster:[{name:'Jan Sørensen'}]}}},openedAt:now-367000,startedAt:now-367000});
 assert.equal(doc.querySelector('.shortlist-progress strong').textContent,'Search finished');
 assert.equal(doc.querySelector('[data-scan-action="rerun-buyers"]'),null);
 dom.window.close();
});
test('a running search never shows the saved label or Run again',()=>{
 const {dom,doc}=progress({job:{status:'running',phase:'official',createdAt:new Date().toISOString()},startedAt:Date.now()});
 assert.doesNotMatch(doc.querySelector('.shortlist-progress strong').textContent,/Saved result/);
 assert.equal(doc.querySelector('[data-scan-action="rerun-buyers"]'),null);
 dom.window.close();
});
test('an error message wins over the saved label and hides Run again',()=>{
 const {dom,doc}=progress({job:finishedJob(2*3600000),message:'Research service returned 503'});
 assert.match(doc.querySelector('.shortlist-progress strong').textContent,/503/);
 assert.equal(doc.querySelector('[data-scan-action="rerun-buyers"]'),null);
 dom.window.close();
});
test('a saved run that needs review keeps its outcome beside the date',()=>{
 const {dom,doc}=progress({job:finishedJob(3600000,{status:'needs_review'})});
 assert.match(doc.querySelector('.shortlist-progress strong').textContent,/^Saved result from .*checks open/);
 dom.window.close();
});
