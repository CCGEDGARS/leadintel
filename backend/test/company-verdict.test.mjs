import test from 'node:test';
import assert from 'node:assert/strict';

const company='Havnfixture ApS', domain='havnfixture.example';
const url='https://www.havnfixture.example/arbejde';
const market={id:'market',label:'Active in Denmark',met:['udfører projekter i Danmark'],notMet:['har ingen aktivitet i Danmark']};
const steel={id:'steel',label:'Buys steel packages',met:['køber stålkonstruktioner fra eksterne værksteder'],
 notMet:['fremstiller alle stålkonstruktioner selv']};
const crew={id:'crew',label:'Rents industrial crews',met:['lejer eksterne svejsere'],notMet:['bruger kun egne svejsere']};
const local=company+' udfører projekter i Danmark.';
const bought=company+' køber stålkonstruktioner fra eksterne værksteder.';
const page=(text,extra={})=>({url,text,sourceRead:true,...extra});
const run=async (pages,conditions=[market,steel],options={})=>{
 const {companyVerdict}=await import('../src/company-verdict.js');
 return companyVerdict({company,domain,pages,conditions,processed:true,...options});
};

test('one saved page qualifies for steel and stays unresolved for rental without using a score',async()=>{
 const quote=bought.replace('køber ','køber  ');
 const pages=[page(local+' '+quote)];
 const a=await run(pages,[market,steel],{score:20});
 const b=await run(pages,[market,crew],{score:100});
 assert.equal(a.status,'matched');
 assert.equal(a.conditions[1].status,'met');
 assert.deepEqual(a.conditions[1].evidence,[{quote,url,status:'met'}]);
 assert.equal(b.status,'unresolved');
 assert.equal(b.conditions[1].status,'unclear');
 assert.deepEqual(b.conditions[1].evidence,[]);
 assert.match(b.reason,/crew/);
 assert.equal('score' in a,false);
 assert.deepEqual(a,await run(pages,[market,steel],{score:100}));
});

test('only an explicit contradiction can reject, including when another condition is unknown',async()=>{
 const quote=company+' fremstiller alle stålkonstruktioner selv.';
 const r=await run([page(quote)]);
 assert.equal(r.status,'rejected');
 assert.match(r.reason,/steel/);
 assert.deepEqual(r.conditions[1].evidence,[{quote,url,status:'not_met'}]);
 assert.equal(r.conditions[0].status,'unclear');
 assert.equal((await run([page(local+' '+company+' fremstiller stålkonstruktioner.')])).status,'unresolved');
});

test('conflicting evidence is unresolved, preserved and deduplicated independently of page order',async()=>{
 const neg=page(company+' fremstiller alle stålkonstruktioner selv.',{url:url+'/produktion'});
 const pos=page(local+' '+bought);
 const a=await run([pos,neg,pos]);
 assert.deepEqual(a,await run([neg,pos]));
 assert.equal(a.status,'unresolved');
 assert.equal(a.conditions[1].status,'unclear');
 assert.match(a.conditions[1].reason,/conflict/i);
 assert.equal(a.conditions[1].evidence.length,2);
});

test('an unstarted search differs from an attempted read with no usable evidence',async()=>{
 const r=await run([page(local+' '+bought)],undefined,{processed:false,stopReason:'Budget stopped before reading'});
 assert.equal(r.status,'not_processed');
 assert.match(r.reason,/Budget/);
 assert.ok(r.conditions.every(c=>c.status==='unclear'&&!c.evidence.length));
 for(const pages of [[],[page('',{status:403})],[page(bought,{sourceRead:false})]]){
  const u=await run(pages);
  assert.equal(u.status,'unresolved');
  assert.match(u.reason,/evidence|read/i);
 }
});

test('third parties, testimonials, rejected sources and near matches are never proof',async()=>{
 const text=local+' '+bought;
 for(const patch of [{url:'https://havnfixture.example.other.example/'},{url:'https://user@havnfixture.example/'},
  {url:'javascript:skip'},{status:403},{blocked:true},{sourceRead:false},{sourceRead:undefined},{stale:true},
  {text:'Kundeudtalelse\n'+text},{text:'“'+text+'”'},{text:text.replaceAll(company,company+' Service')},
  {text:bought.replace('køber','køber ikke')},{text:'Andre selskaber: '+bought},{text:company+' planlægger at købe stålkonstruktioner.'}]){
   const r=await run([page(text,patch)],[steel]);
   assert.equal(r.status,'unresolved',JSON.stringify(patch));
   assert.deepEqual(r.conditions[0].evidence,[]);
 }
});

test('headcount, turnover and seller preferences cannot block an independently confirmed requirement',async()=>{
 const extra={...crew,mandatory:false};
 for(const field of ['employees','turnover','revenue','headcount']){
  const r=await run([page(local+' '+company+' bruger kun egne svejsere.')],
   [market,extra,{...crew,id:'reference',field,mandatory:true}]);
  assert.equal(r.status,'matched');
  assert.deepEqual(r.conditions.map(x=>x.mandatory),[true,false,false]);
  assert.deepEqual(r.conditions.map(x=>x.status),['met','not_met','not_met']);
 }
 assert.equal((await run([page(local)],[])).status,'unresolved');
 assert.equal((await run([page(local)],[{...market,mandatory:false}])).status,'unresolved');
});

test('reviewed seller phrases work outside construction and first person needs confirmed authorship',async()=>{
 const rule={id:'cold',label:'External refrigerated transport',met:['beauftragen externe Kühltransporte']};
 const text='Wir beauftragen externe Kühltransporte.';
 assert.equal((await run([page(text)],[rule])).status,'unresolved');
 const r=await run([page(text,{companyAuthored:true})],[rule]);
 assert.equal(r.status,'matched');
 assert.equal(r.conditions[0].evidence[0].quote,text);
 assert.equal((await run([page(text,{companyAuthored:true})],[{id:'unknown',label:'Other demand'}])).status,'unresolved');
});

test('ambiguous configurations fail explicitly and repeated runs cannot share evidence',async()=>{
 for(const bad of [[market,market],[{...market,met:'steel'}],[{...market,met:['']}],[{...market,notMet:market.met}],[{...market,mandatory:'false'}]])
  await assert.rejects(run([],bad),/condition/i);
 await assert.rejects(run([],undefined,{processed:undefined}),/processed/);
 const first=await run([page(local+' '+bought)]);
 assert.equal(first.status,'matched');
 assert.equal((await run([])).status,'unresolved');
});

test('historic headings, other company records and non-success receipts cannot prove current demand',async()=>{
 for(const patch of [{text:'Tidligere projekter\n'+bought},{text:'Previous projects\n'+bought},
  {company:'Differentfixture ApS'}, {receipt:{status:'failed'}},{metadata:{statusCode:403}},
  {metadata:{sourceURL:'https://anotherfixture.example/'}},{text:'Kundenzitate\n'+bought}]){
  const r=await run([page(bought,patch)],[steel]);
  assert.equal(r.status,'unresolved',JSON.stringify(patch));
 }
});

test('a completed Scout page_read receipt can establish a read but cannot override explicit refusal',async()=>{
 const saved={url,text:local+' '+bought,readAt:'2026-03-07T08:15:00Z',receipt:{operation:'page_read',status:'complete'}};
 assert.equal((await run([saved])).status,'matched');
 for(const patch of [{sourceRead:false},{receipt:{operation:'analysis',status:'complete'}},{receipt:{operation:'page_read',status:'started'}}])
  assert.equal((await run([{...saved,...patch}])).status,'unresolved');
});
