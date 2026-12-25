import test from 'node:test';
import assert from 'node:assert/strict';
import {readPublicBuyerPage} from '../src/service-integrations.js';
// A company's site that answers only at another of its addresses. Read on 25 Dec 2026 with the live Worker: 26 of 470
// public contract winners opened at www or at plain http and not at https://<domain>/, most with a certificate fault
// (Cloudflare 525 and 526). No reader after the direct one may be needed for them.
const TEXT='<title>Metallbau Muster</title><p>'+'Wir bauen Hallen und Treppen aus Stahl. '.repeat(4)+'</p>';
const page=()=>new Response(TEXT,{headers:{'content-type':'text/html'}}),status=code=>()=>new Response('no',{status:code});
const never=signal=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
const LIST={purpose:'company_list',totalTimeoutMs:1800,directTimeoutMs:300,respectPublisherRefusal:true};
async function read(url,answers,options=LIST){
 const original=globalThis.fetch,alive=setInterval(()=>{},50),asked=[],env={DB:{prepare:()=>({bind(){return this;},first:async()=>null,run:async()=>({})})}};
 globalThis.fetch=async(target,{signal}={})=>{asked.push(String(target));const answer=answers[String(target)];if(!answer)throw new TypeError('fetch failed');return answer(signal);};
 try{return {asked,result:await readPublicBuyerPage(env,'w1',url,options)};}catch(error){return {asked,error};}finally{clearInterval(alive);globalThis.fetch=original;}
}
test('a broken certificate: the page is read at the address where the site answers',async()=>{
 for(const good of ['https://www.muster-metall.de/','http://muster-metall.de/','http://www.muster-metall.de/']){
  const {result,asked}=await read('https://muster-metall.de/',{'https://muster-metall.de/':status(526),[good]:page});
  assert.match(result.data.markdown,/Hallen und Treppen/);assert.equal(result.data.metadata.url,good);
  assert.deepEqual(result.researchTrace.map(t=>[t.provider,t.status,t.address||'']).slice(0,2),[['direct','failed',''],['direct','succeeded',good]]);
  assert.equal(new Set(asked).size,4);
 }
});
test('a front page that does not answer in time or is not found is looked for at the other addresses, without waiting for the silent ones',async()=>{
 for(const first of [never,status(404)]){
  const began=Date.now(),{result}=await read('https://muster-metall.de/',{'https://muster-metall.de/':first,'https://www.muster-metall.de/':never,'http://muster-metall.de/':page,'http://www.muster-metall.de/':never});
  assert.equal(result.data.metadata.url,'http://muster-metall.de/');assert.ok(Date.now()-began<550,'took '+(Date.now()-began)+' ms');
 }
});
test('a refusal is final, at the first address and at any other',async()=>{
 const first=await read('https://muster-metall.de/',{'https://muster-metall.de/':status(403),'http://muster-metall.de/':page});
 assert.equal(first.error.code,'SCOUT_SOURCE_REFUSED');assert.deepEqual(first.asked,['https://muster-metall.de/']);
 const other=await read('https://muster-metall.de/',{'https://muster-metall.de/':status(525),'http://muster-metall.de/':status(403)});
 assert.equal(other.error.code,'SCOUT_SOURCE_REFUSED');assert.equal(other.error.status,403);assert.equal(other.asked.length,4);
});
test('a missing page further inside a site, an empty page and a good page ask no other address',async()=>{
 for(const [url,answer] of [['https://muster-metall.de/team/',status(404)],['https://muster-metall.de/team/',status(500)],['https://muster-metall.de/',()=>new Response('<p>Bald hier</p>',{headers:{'content-type':'text/html'}})],['https://muster-metall.de/',page]])
  assert.deepEqual((await read(url,{[url]:answer})).asked,[url]);
 const inside=await read('https://muster-metall.de/team/',{'https://muster-metall.de/team/':status(526),'http://muster-metall.de/team/':page});
 assert.equal(inside.result.data.metadata.url,'http://muster-metall.de/team/');
});
