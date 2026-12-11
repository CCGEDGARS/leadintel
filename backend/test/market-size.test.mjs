import test from 'node:test';
import assert from 'node:assert/strict';
import {marketSizeEstimate,marketSizeDivisions} from '../src/market-size.js';

// Official market size (owner ask, 11 Dec 2026): Statistics Denmark's StatBank
// GF12 counts active enterprises by detailed DB07 activity. The fixture shape
// below is the live JSONSTAT answer of 11 Dec 2026 (78* query), cut down. The
// parser degrades to 'unavailable' on anything unexpected — never wrong data.

function jsonstat({codes,years,values}){
 return {dataset:{
  dimension:{
   BRANCHEDB0710TIL127:{label:'industry',category:{index:Object.fromEntries(codes.map((code,i)=>[code,i])),label:Object.fromEntries(codes.map(code=>[code,code]))}},
   ContentsCode:{label:'Indhold',category:{index:{GF12:0},label:{GF12:'General enterprise statistics'},unit:{GF12:{base:'Number',decimals:0}}}},
   Tid:{label:'time',category:{index:Object.fromEntries(years.map((year,i)=>[year,i]))}},
   id:['BRANCHEDB0710TIL127','ContentsCode','Tid'],size:[codes.length,1,years.length],role:{metric:['ContentsCode'],time:['Tid']}},
  label:'General enterprise statistics',source:'Statistics Denmark',updated:'2026-05-29T06:00:00Z',value:values}};
}

const estimate=(body,{status=200,market='Denmark',industries}={})=>marketSizeEstimate({market,industries},
 {fetch:async()=>new Response(typeof body==='string'?body:JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}})});

test('divisions are summed from detailed activities for the latest year, without double-counting grouping rows',async()=>{
 // 78: grouping 78000 plus its three detailed children (the live 2024 figures); the children must be used, once.
 // 43: a division that publishes only 5-digit grouping rows; their sum is the division.
 const body=jsonstat({codes:['78000','781000','782000','783000','43001','43009'],years:['2023','2024'],
  values:[1200,1281, 350,368, 700,726, 150,187, 90,100, 40,50]});
 const result=await estimate(body,{industries:['78','43','78','xx','7']});
 assert.equal(result.status,'found');
 assert.equal(result.year,2024,'the latest statistical year is used');
 assert.deepEqual(result.industries,[{code:'43',count:150},{code:'78',count:1281}]);
 assert.equal(result.total,1431);
 assert.equal(result.registry,'DST-GF12');
 assert.ok(result.source.url.includes('statbank'),'the figure names its official source');
});

test('a division with no usable cells makes the answer explicitly partial, never a silent understatement',async()=>{
 const body=jsonstat({codes:['781000','782000','25000'],years:['2024'],values:[368,726,null]});
 const result=await estimate(body,{industries:['78','25']});
 assert.equal(result.status,'found');
 assert.deepEqual(result.industries,[{code:'78',count:1094}],'division 25 has no usable count and is not invented');
 assert.equal(result.partial,true,'the caller is told the total is a floor (Codex P2, PR #1243)');
 assert.deepEqual(result.missing,['25'],'the uncovered division is named');
});

test('full coverage carries no partial marker',async()=>{
 const body=jsonstat({codes:['781000','782000'],years:['2024'],values:[368,726]});
 const result=await estimate(body,{industries:['78']});
 assert.equal(result.partial,undefined);
 assert.equal(result.missing,undefined);
});

test('unexpected answers degrade to unavailable, never to a number',async()=>{
 for(const [body,status] of [[{unexpected:'shape'},200],['not json',200],[jsonstat({codes:['781000'],years:['2024'],values:[368]}),500],
  [{dataset:{dimension:{id:['BRANCHEDB0710TIL127'],size:[2]},value:[1,2]}},200],
  [jsonstat({codes:['781000'],years:['dummy'],values:[368]}),200]]){
  assert.equal((await estimate(body,{status,industries:['78']})).status,'unavailable',JSON.stringify(body).slice(0,60));
 }
});

test('unsupported markets and empty industry selections never call the network',async()=>{
 const never=async()=>assert.fail('no request expected');
 assert.equal((await marketSizeEstimate({market:'Sweden',industries:['25']},{fetch:never})).status,'unsupported');
 assert.equal((await marketSizeEstimate({market:'Denmark',industries:[]},{fetch:never})).status,'no_industries');
 assert.equal((await marketSizeEstimate({market:'Denmark',industries:'nope,7,255'},{fetch:never})).status,'no_industries');
});

test('division input is parsed from arrays or comma lists, deduplicated and validated',()=>{
 assert.deepEqual(marketSizeDivisions('78, 25,78,xx,7,255'),['25','78']);
 assert.deepEqual(marketSizeDivisions(['43','43','01']),['01','43']);
});

test('the request asks StatBank for every selected division as a prefix wildcard across all years',async()=>{
 let asked='';
 await marketSizeEstimate({market:'Denmark',industries:['25','43']},{fetch:async url=>{asked=String(url);return new Response('{}',{status:500});}});
 assert.ok(asked.startsWith('https://api.statbank.dk/v1/data/GF12/JSONSTAT?'),asked);
 assert.ok(asked.includes(encodeURIComponent('25*,43*'))&&asked.includes('Tid=*'),asked);
});
