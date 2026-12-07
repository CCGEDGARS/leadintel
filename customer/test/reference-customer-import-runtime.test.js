const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

test('customer table detector publishes a stable browser API even before reference customers loads',()=>{
  const source=fs.readFileSync(path.join(__dirname,'..','reference-customer-table-detection.js'),'utf8');
  const context={globalThis:null};
  context.globalThis=context;
  vm.runInNewContext(source,context,{filename:'reference-customer-table-detection.js'});
  assert.equal(typeof context.LeadIntelReferenceCustomerTableDetection?.detectCustomerTable,'function');
});

test('smart importer accepts the standalone detector API instead of requiring it on LeadIntelReferenceCustomers',()=>{
  const source=fs.readFileSync(path.join(__dirname,'..','reference-customer-smart-import.js'),'utf8');
  assert.match(source,/LeadIntelReferenceCustomerTableDetection/);
  assert.doesNotMatch(source,/Customer table detector is not ready\. Reload and try again\./);
});

// Audit 7 Dec 2026, finding 4: switching the customer list while a workbook is read must not append its rows to
// the newly selected list; the import is refused and nothing is written.
async function runExcelImport({switchDuringRead}){
  const source=fs.readFileSync(path.join(__dirname,'..','reference-customer-smart-import.js'),'utf8');
  const store=new Map([['leadintel_customer_v2_state',JSON.stringify({referenceCustomerPortfolio:{selectedListId:'A'},referenceCustomers:{rows:[{companyName:'Kept',website:'https://kept.example'}]}})]]);
  const status={textContent:''},listeners=[];let release,writes=0;
  class HTMLInputElement{constructor(file){this.id='reference-file-input';this.files=[file];this.value='x';}}
  const context={HTMLInputElement,CustomEvent:class{constructor(type){this.type=type;}},
    document:{addEventListener:(type,fn)=>listeners.push(fn),getElementById:id=>id==='reference-import-status'?status:null},
    localStorage:{getItem:key=>store.get(key)??null,setItem:(key,value)=>{writes++;store.set(key,value);}},
    dispatchEvent(){},
    LeadIntelServerBridge:{workspace:{id:'w1'}},
    LeadIntelReferenceCustomerUploadMode:{consumeImportMode:()=>'append'},
    LeadIntelReferenceCustomerTableDetection:{detectCustomerTable:()=>({rows:[{Company:'New Co',Website:'https://new.example'}],sheetName:'Customers',headerRowIndex:0})},
    LeadIntelXlsx:{read:()=>({SheetNames:['Customers'],Sheets:{Customers:{}}}),utils:{sheet_to_json:()=>[]}},
    LeadIntelReferenceCustomers:{
      referenceWorkflowScope:root=>String(root.LeadIntelServerBridge.workspace.id),
      normalizeImportedRows:rows=>rows.map(row=>({companyName:row.Company||row.companyName,website:row.Website||row.website,domain:String(row.Website||row.website||'').replace(/^https?:\/\//,''),status:'ready',reviewed:false})),
      normalizeReferenceState:value=>({rows:[],...value})}};
  context.globalThis=context;
  vm.runInNewContext(source,context,{filename:'reference-customer-smart-import.js'});
  const file={name:'customers.xlsx',arrayBuffer:()=>new Promise(resolve=>{release=resolve;})};
  const event={target:new HTMLInputElement(file),stopImmediatePropagation(){}};
  listeners.forEach(fn=>fn(event));
  await new Promise(resolve=>setImmediate(resolve));
  if(switchDuringRead)store.set('leadintel_customer_v2_state',JSON.stringify({referenceCustomerPortfolio:{selectedListId:'B'},referenceCustomers:{rows:[]}}));
  release(new ArrayBuffer(1));
  for(let i=0;i<5;i++)await new Promise(resolve=>setImmediate(resolve));
  return {state:JSON.parse(store.get('leadintel_customer_v2_state')),status:status.textContent,writes};
}
test('an Excel import refuses to land in a list selected while the workbook was read',async()=>{
  const result=await runExcelImport({switchDuringRead:true});
  assert.equal(result.writes,0,'nothing is written');
  assert.deepEqual(result.state.referenceCustomers.rows,[],'list B stays empty');
  assert.match(result.status,/changed while the workbook was read/);
});
test('an Excel import without a switch still appends to the list it started in',async()=>{
  const result=await runExcelImport({switchDuringRead:false});
  assert.equal(result.writes,1);
  assert.deepEqual(result.state.referenceCustomers.rows.map(row=>row.companyName).sort(),['Kept','New Co']);
});
