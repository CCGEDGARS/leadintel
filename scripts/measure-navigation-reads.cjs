// Run with Node from any directory. The input is synthetic and never leaves memory.
// Measure the actual navigation model in isolation. No browser, provider, storage
// latency, customer records or full company qualification is included.
// Each batch counts bytes returned by getItem, including repeat reads.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const isolation=require('../customer/workspace-isolation.js');
const src=fs.readFileSync(require.resolve('../customer/process-map.js'),'utf8');
const steps=src.slice(src.indexOf('const PROCESS_STORAGE_KEY='),src.indexOf('function journeyModel(')) + src.slice(src.indexOf('function journeyModel('),src.indexOf('\n}',src.indexOf('function journeyModel('))+2);
const main={website:'https://seller.example/',profile:{companyName:'Synthetic fixture'},approved:true,market:{strategyApproved:true},targetMarkets:['Denmark'],step:5};
const pieces=n=>'x'.repeat(n*1024*1024);
const records={
 [isolation.MAIN_KEY]:JSON.stringify(main),
 [isolation.DISCOVERY_KEY]:JSON.stringify({pipeline:[{domain:'buyer.example'}],rawResults:[{text:pieces(5)}]}),
 [isolation.OUTREACH_KEY]:JSON.stringify({items:[{domain:'buyer.example',dossier:{text:pieces(2)}}]}),
 [isolation.DELIVERY_KEY]:JSON.stringify({events:[{detail:pieces(1)}]}),
 [isolation.DISCOVERY_META_KEY]:JSON.stringify({website:'seller.example',activeJourneyStage:5})};
const big=[isolation.DISCOVERY_KEY,isolation.OUTREACH_KEY,isolation.DELIVERY_KEY];
let reads={},total=0;
const storage={getItem(k){reads[k]=(reads[k]||0)+1;total+=(records[k]||'').length; /* ASCII fixture */return records[k]||null;},removeItem(){throw Error('unexpected removal');},setItem(){throw Error('unexpected write');}};
const ctx={document:{querySelector:()=>({dataset:{step:5}}),getElementById:()=>null},window:{LeadIntelWebsiteActivation:{isCurrentWebsiteActive:()=>true},LeadIntelWorkspaceIsolation:isolation,LeadIntelJourneyProgress:require('../customer/journey-progress.js')},localStorage:storage};
vm.runInNewContext(steps+';this.refresh=()=>journeyModel(stageAvailability(),currentProcessStep())',ctx);
const base=JSON.stringify(ctx.refresh());assert.ok(base.length>30);
for(let n=0;n<3;n++){
 reads={};total=0;let start=performance.now();
 for(let i=0;i<20;i++)assert.equal(JSON.stringify(ctx.refresh()),base);
 console.log(JSON.stringify({ms:Math.round(performance.now()-start),MiB:Math.round(total/1048576),reads:big.map(k=>reads[k]||0),model:require('node:crypto').createHash('sha256').update(base).digest('hex').slice(0,12)}));
}
