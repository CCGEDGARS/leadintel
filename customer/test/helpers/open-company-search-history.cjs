module.exports=async function openCompanySearchHistory(page){
 for(const selector of ['#prior-company-search','#cl-previous-search']){
  const details=page.locator(selector);
  await details.locator(':scope > summary').waitFor();
  if(!await details.evaluate(element=>element.open))await details.locator(':scope > summary').click();
 }
};
// The CRM-only Companies journey timed out twice on CI (6127242 and ac41ed4, 23 Dec 2026) waiting to click a company row
// that never became clickable, and passed locally every time. A timeout alone cannot say whether the row was never
// drawn, the saved-search panels closed again, or the candidate was missing from the page's state. This wait reports
// which, so the next sighting names its cause instead of asking for a re-run.
module.exports.companyRowReady=async function companyRowReady(page,key,timeout=20000){
 const select=page.locator('[data-action="select-qualified-buyers"][data-company-key="'+key+'"]');
 const summary=select.locator('xpath=ancestor::details[contains(@class,"company-result-row")]').locator(':scope > summary');
 try{await summary.waitFor({state:'visible',timeout});}
 catch(error){
  const seen=await page.evaluate(wanted=>({
   panels:Object.fromEntries(['#prior-company-search','#cl-previous-search'].map(id=>[id,document.querySelector(id)?document.querySelector(id).open:null])),
   selectAttached:Boolean(document.querySelector('[data-action="select-qualified-buyers"][data-company-key="'+wanted+'"]')),
   rows:[...document.querySelectorAll('[data-company-row-key]')].map(row=>row.dataset.companyRowKey).slice(0,20),
   selectKeys:[...document.querySelectorAll('[data-action="select-qualified-buyers"]')].map(node=>node.dataset.companyKey).slice(0,20),
   candidates:typeof discovery==='undefined'?null:(discovery.candidates||[]).map(c=>[c.domain,Boolean(c.qualified),Boolean(c.needsRecheck)]).slice(0,20),
   status:typeof discovery==='undefined'?null:discovery.status,
   stage:document.querySelector('.steps [aria-current]')?.dataset?.workflowStage||null,
   sync:document.querySelector('#sync-status,[data-sync-status]')?.textContent?.trim().slice(0,80)||null
  }),key).catch(inner=>({unreadable:String(inner.message||inner)}));
  throw new Error('Company row '+key+' not clickable after '+timeout+' ms. Page state: '+JSON.stringify(seen),{cause:error});
 }
 return select;
};
