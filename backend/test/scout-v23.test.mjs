import test from 'node:test';
import assert from 'node:assert/strict';
import {researchExternal,extractReview,reconcileReview} from '../src/scout-external.js';
import {localQueries} from '../src/scout-local-search.js';
import {recoveryQuery} from '../src/scout-directory.js';
import {compactBuyerCheckpoint,readBuyerCheckpoint} from '../src/buyer-checkpoint.js';
const c={company:'Exempel AB',market:'Sweden',domain:'exempel.se',buyerRoles:['Procurement Manager','Project Manager'],people:[]};
const now=Date.parse('2026-12-21'),a='https://expo.se/show',b='https://association.se/events';
const line='Eva Lind | Inköpschef | Exempel AB | 2026-06-05';
const other='Exempel AB, Eva Lind, Inköpschef, 2026-10-10';
const read=(url,body)=>extractReview(c,url,body,now);
for(const [market,word,source] of [['Sweden','Inköpschef','utställare'],['Norway','Innkjøpssjef','utstiller'],['Denmark','Indkøbschef','udstiller'],['Germany','Einkaufsleiter','Aussteller'],['Finland','Hankintapäällikkö','näytteilleasettaja'],['Netherlands','Inkoopmanager','exposant']]){
 test(market+' uses local job and publication terms',()=>{
  const target={...c,market},queries=localQueries(target);
  assert.ok(queries[0].includes(word)&&queries[0].includes(source));
  assert.ok(recoveryQuery(target).includes(word.toLowerCase()));
  assert.ok(queries.every(q=>q.includes('"Exempel AB"')));
 });
}
test('discard unrelated, historical, redirected or protected evidence',()=>{
 for(const url of ['https://exempel.se/contact','https://expo.se/login','https://expo.se/a?token=x','https://localhost/a','https://linkedin.com/in/abc'])assert.deepEqual(read(url,line),[]);
 for(const text of [line.replace('Exempel','Other'),line.replace('2026','2023'),line.replace('2026','2027'),'former '+line,line.replace('Eva Lind','Contact Us'),line.replace('Inköpschef','Reception'),line+' | Other AB'])assert.deepEqual(read(a,text),[]);
});
test('reprints, same publisher, undated and billing documents cannot corroborate',()=>{
 for(const row of [read(b,line),read('https://news.expo.se/foo',other),read(b,other.split(', 20')[0]),read(b,'Invoice\n'+other)]){
  assert.equal(row.length,1);assert.equal(reconcileReview([...read(a,line),...row])[0].status,'unconfirmed');
 }
});
test('two attributed publications survive checkpoint, never supply buyer channels',async()=>{
 const review=await researchExternal(c,{now,index:async()=>[a,b],page:async url=>read(url,(url===a?line:other)+'\neva@example.org\n+46 123 456'),interrupt:()=>false});
 assert.equal(review.items[0].status,'corroborated');assert.equal(review.reads,2);
 assert.doesNotMatch(JSON.stringify(review),/@|123 456/);
 assert.deepEqual(c.people,[]);
 const restored=readBuyerCheckpoint(compactBuyerCheckpoint(JSON.stringify({...c,padding:'z'.repeat(50000),buyerDiscovery:{scoutReview:review}})));
 assert.deepEqual(restored.buyerDiscovery.scoutReview,review);
});
test('bounded reads, unavailable index and cancellation',async()=>{
 const opts={index:async()=>[a,b,'https://third.se/a','https://more.se/a'],page:async()=>[],interrupt:e=>e.message==='cancel'};
 assert.equal((await researchExternal(c,opts)).reads,3);
 assert.equal((await researchExternal(c,{...opts,index:async()=>{throw Error('offline')}})).failed,1);
 await assert.rejects(researchExternal(c,{...opts,page:async()=>{throw Error('cancel')}}),/cancel/);
});
import {scoutReviewPass} from '../src/scout-review-pass.js';
test('review receipts survive resume without re-reading or leaking a publication into official rows',async()=>{
 const saved=new Map();let calls=0;
 const options={task:async(kind,key,fn)=>{
  assert.equal(kind,'search');if(!saved.has(key))saved.set(key,await fn());return saved.get(key);
 },signal:new AbortController().signal,interrupt:()=>false,publicIndex:async()=>[{url:a},{url:b},{url:'https://expo.se/a?token=redacted'}],
 fetchPage:async(url,{allowRedirect})=>{calls++;assert.ok(!allowRedirect('https://other.se/'));return {data:{metadata:{sourceURL:url},markdown:'Eva Lind | Inköpschef | Exempel AB\nBankgiro 234567'}}}};
 const first=await scoutReviewPass(c,options);
 assert.deepEqual(await scoutReviewPass(c,options),first);
 assert.equal(first.items.length,1);assert.equal(calls,2);
 assert.doesNotMatch(JSON.stringify([...saved]),/234567|redacted|markdown|"rows"/);
});
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const ui=require('../../customer/company-dossier-ui.js');
test('company links independently work when the index is unavailable and are review-only on reopen',async()=>{
 const source='https://expo.se/exhibitor';
 const review=await scoutReviewPass(c,{task:async(kind,key,fn)=>fn(),signal:new AbortController().signal,interrupt:()=>false,publicIndex:async()=>{throw Error('offline')},
 evidence:[{scoutFirstParty:true,sourceRead:true,links:[source]}],
 fetchPage:async url=>({data:{metadata:{sourceURL:url},markdown:'Eva Lind | Inköpschef | Exempel AB'}})});
 assert.equal(review.items.length,1);assert.equal(review.failed,1);
 const D=globalThis.LeadIntelDiscovery;
 const candidate={...c,buyerSearchMode:'user_selected_target',website:'https://exempel.se/',buyerDiscovery:{scoutReview:review}};
 const saved=D.normalizeDiscoveryState({selectedProspects:[candidate]}).selectedProspects[0];
 assert.deepEqual(saved.buyerDiscovery.scoutReview,review);
 const html=ui.render(saved);
 assert.match(html,/Eva Lind/);assert.match(html,/Unconfirmed/);assert.match(html,/expo.se/);
 assert.doesNotMatch(ui.render({...saved,company:'New AB'}),/Eva Lind/);
 assert.deepEqual(saved.people,[]);
});
