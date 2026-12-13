const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('../market-customer-estimate.js');
const R=require('../research-report.js');

const scope=S.scopeFor({markets:['Latvia'],profile:{idealCustomer:'Metal fabrication companies',exclusions:'Exclude competitors'},models:[{listId:'x',fingerprint:'v1',markets:['Latvia'],dna:{dimensions:[{key:'industry',values:['Metal fabrication'],evidenceCount:4,confidence:'high'}]}}]});
const evidence=[
 {url:'https://data.stat.gov.lv/table/metal',title:'Official business table',text:'In Latvia, 440 active metal fabrication companies operated in 2025.',extractedAt:'2026-12-02'},
 {url:'https://www.firmas.lv/en/metal',title:'Business directory',text:'Latvia metal fabrication records show company status and industrial classification.',extractedAt:'2026-12-02'},
 {url:'https://industry-association.example/metal',title:'Industry association',text:'The Latvia metal fabrication directory covers domestic specialists.',extractedAt:'2026-12-02'}
];
function review(method='count',value=440,quote=evidence[0].text){
 return {method,full_scope:true,value,period:2025,claims:[{id:'size-1',role:'count',quote},{id:'size-2',role:'classification',quote:evidence[1].text},{id:'size-3',role:'crosscheck',quote:evidence[2].text}]};
}
test('uses actual count and exact passages, never the number of sources or uploaded sample',()=>{
 const rows=S.evidenceFor(evidence);
 const result=S.validate(scope,rows,review());
 assert.equal(result.status,'count');assert.equal(result.value,440);
 assert.deepEqual(result.sources.map(x=>x.role),['count','classification','crosscheck']);
 assert.equal(result.period,2025);assert.match(S.label(result),/440 companies/);
 assert.equal(S.validate(scope,rows,review('count',441)).status,'insufficient');
 assert.equal(S.validate(scope,rows,{...review(),full_scope:false}).status,'insufficient');
});
test('rejects snippets, size-inconsistent scope, ambiguous numbers and duplicated underlying sources',()=>{
 assert.equal(S.validate(scope,S.evidenceFor(evidence.map(x=>({...x,extractedAt:''}))),review()).status,'insufficient');
 const overlap=[evidence[0],evidence[1],{...evidence[2],url:'https://www.lursoft.lv/metal'}];
 assert.equal(S.validate(scope,S.evidenceFor(overlap),review()).status,'insufficient');
 const unscoped='In Latvia, 440,000 registered companies were listed in 2025.';
 assert.equal(S.validate(scope,S.evidenceFor([{...evidence[0],text:unscoped},...evidence.slice(1)]),review('count',440,unscoped)).status,'insufficient');
 assert.equal(S.scopeFor({markets:['Latvia'],profile:{idealCustomer:'Metal fabrication'},models:[]}),null);
 assert.doesNotMatch(JSON.stringify(scope),/listId|fingerprint|referenceProfiles/);
});
test('range and snapshot retain the cited evidence and do not activate downstream behavior',()=>{
 const range='In Latvia 420–560 active metal fabrication companies operated in 2025.';
 const rows=S.evidenceFor([{...evidence[0],text:range},...evidence.slice(1)]);
 const result=S.validate(scope,rows,{...review('range',null,range),low:420,high:560});
 assert.equal(result.status,'range');
 const market={researchMode:'deep',researchResults:evidence,researchExecution:{runId:'r1'},researchCustomerEstimate:{...result,runId:'r1'},strategyApproved:false};
 const report=JSON.parse(JSON.stringify(R.snapshot({market})));
 assert.deepEqual(report.customerEstimate.sources.map(s=>s.url),result.sources.map(s=>s.url));
 const html=R.documentHtml(report);
 assert.match(html,/Estimated potential customers/);assert.match(html,/420–560/);assert.match(html,/Official business table/);
 assert.equal(market.strategyApproved,false);
 assert.equal(R.snapshot({market:{...market,researchExecution:{runId:'r2'}}}).customerEstimate,null);
});

test('a range from a representative source sample is calculated, not copied from the model',()=>{
 const population='In Latvia, 440 active metal fabrication companies operated in 2025.';
 const sample='In Latvia, a random sample of metal fabrication companies found that 60 of 100 companies matched the recorded customer filters in 2025.';
 const rows=S.evidenceFor([{...evidence[0],text:population},{...evidence[1],text:sample},evidence[2]]);
 const input={method:'sample',full_scope:true,value:440,period:2025,matches:60,sampleSize:100,claims:[
  {id:'size-1',role:'count',quote:population},{id:'size-2',role:'sample',quote:sample},{id:'size-3',role:'crosscheck',quote:evidence[2].text}]};
 const result=S.validate(scope,rows,input);
 assert.equal(result.status,'sample');assert.deepEqual([result.low,result.high],[220,304]);assert.deepEqual([result.population,result.matches,result.sampleSize],[440,60,100]);
 assert.equal(S.validate(scope,rows,{...input,matches:61}).status,'insufficient');
 const nonrandom=sample.replace('random sample','directory convenience sample');
 assert.equal(S.validate(scope,S.evidenceFor([evidence[0],{...evidence[1],text:nonrandom},evidence[2]]),{...input,claims:[input.claims[0],{...input.claims[1],quote:nonrandom},input.claims[2]]}).status,'insufficient');
});

test('rejects a broad total that names the target industry only as one example',()=>{
 const mixed='In Latvia, 440 active companies operated in 2025, including metal fabrication companies.';
 const rows=S.evidenceFor([{...evidence[0],text:mixed},...evidence.slice(1)]);
 assert.equal(S.validate(scope,rows,review('count',440,mixed)).status,'insufficient');
});

test('which sources reach the reviewer does not depend on which search finished first',()=>{
 // Lessons 13 Dec 2026: "undefined !== 440" (7 sightings). Five company news
 // pages that arrived before the statistics search pushed the classification
 // and cross-check sources past the five-source cap, so the count could never
 // be corroborated and the estimate came back insufficient.
 const news=Array.from({length:5},(_,i)=>({url:`https://metal-${i}.example/news/expansion`,title:'News',query:'Latvia metal fabrication expansion news',text:`Metal${i} announces a metal fabrication workshop expansion in Latvia with new machinery.`,extractedAt:'2026-12-02'}));
 const sizingRows=evidence.map(row=>({...row,query:'Latvia official statistics sector output orders exports growth'}));
 const hosts=rows=>rows.map(row=>new URL(row.url).hostname).slice(0,3).sort();
 const newsFirst=S.evidenceFor([...news,...sizingRows],scope),sizingFirst=S.evidenceFor([...sizingRows,...news],scope);
 assert.deepEqual(hosts(newsFirst),hosts(sizingFirst));
 assert.deepEqual(hosts(newsFirst),['data.stat.gov.lv','industry-association.example','www.firmas.lv']);
 assert.equal(S.validate(scope,newsFirst,review()).value,440);
});

test('the review packet keeps the ids its sources were selected with',()=>{
 // Codex P2 on PR 1286: a source ranked by its search query lost that query on normalisation, so
 // re-selecting the packet for review swapped size-N ids and the reviewer's claims cited the wrong quotes.
 const association={url:'https://industry-association.example/metal',title:'Association',query:'Latvia official statistics sector output',text:'The Latvia metal fabrication directory covers domestic specialists.',extractedAt:'2026-12-02'};
 const statsPage={url:'https://metal-news.example/report',title:'Report',query:'Latvia metal fabrication news',text:'Latvia metal fabrication statistics are reported by the trade press.',extractedAt:'2026-12-02'};
 const selected=S.evidenceFor([evidence[0],association,statsPage],scope);
 const packet=S.reviewInput({scope,evidence:selected});
 assert.deepEqual(packet.evidence.map(row=>row.id+' '+row.url),selected.map(row=>row.id+' '+row.url));
});
