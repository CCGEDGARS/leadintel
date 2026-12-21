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
import {publicationIndex} from '../src/scout-review-pass.js';
import {scoutAllowedPage} from '../src/scout-buyer-evidence.js';
test('unavailable index pauses only this workspace, expires and never serves another result',async()=>{
 const signal=new AbortController().signal;
 let calls=0;
 const index=async q=>{calls++;if(q==='bad')throw Error('Public web index unavailable. Company sources were checked.');return [q]};
 await assert.rejects(publicationIndex('w','bad',signal,index,100),{code:'SCOUT_INDEX_PAUSED'});
 await assert.rejects(publicationIndex('w','later',signal,index,200),{code:'SCOUT_INDEX_PAUSED'});
 assert.deepEqual(await publicationIndex('other','open',signal,index,200),['open']);
 assert.deepEqual(await publicationIndex('w','fresh',signal,index,120101),['fresh']);
 assert.equal(calls,3);
});
test('domain-backed standalone Danish employer names cannot authorize another subsidiary',()=>{
 const candidate={domain:'examplesteel.dk',market:'Denmark',company:'Example Steel'};
 const page={url:'https://examplesteel.dk/kontakt-os/',sourceRead:true,markdown:'Example Steel A/S\n#### Eva Lind\nProjektleder'};
 assert.equal(scoutAllowedPage(page,candidate).scoutFirstParty,true);
 for(const heading of ['West Example Steel A/S','Example Steel ApS','Example Steel Service A/S']){
  assert.equal(scoutAllowedPage({...page,markdown:page.markdown+'\n'+heading},candidate).scoutHold,'employer_conflict');
 }
 assert.equal(scoutAllowedPage({...page,url:'https://other.dk/'},{...candidate,domain:'other.dk'}).scoutHold,'employer_conflict');
});
test('contact headings format bold Norwegian manager labels after employer checks',()=>{
 const candidate={domain:'example.no',market:'Norway',company:'Example Steel AS'};
 const page={url:'https://example.no/kontakt-oss/',sourceRead:true,markdown:'EXAMPLE Steel AS\n**Eva Lind:** Prosjektleder/Ingeniør\neva@example.no'};
 const accepted=scoutAllowedPage(page,candidate);
 assert.match(accepted.markdown,/#### Eva Lind\nProsjektleder\/Ingeniør/);
 assert.ok(page.markdown.includes('**Eva Lind:**'));
 assert.equal(scoutAllowedPage({...page,markdown:page.markdown+'\nExample Service AS'},candidate).scoutHold,'employer_conflict');
});
test('Danish repeated staff require matching printed channels, role and heading',()=>{
 const candidate={domain:'examplesteel.dk',market:'Denmark',company:'Example Steel A/S'};
 const card='#### Eva Lind\nProjektleder\n[22 33 44 55](tel:+45%2022%2033%2044%2055)\n[eva@examplesteel.dk](mailto:eva@examplesteel.dk)';
 const count=other=>scoutAllowedPage({url:'https://examplesteel.dk/kontakt-os/',sourceRead:true,markdown:'Example Steel A/S\n'+card+'\n#'+other},candidate).markdown.match(/Eva Lind/g).length;
 assert.equal(count(card),1);
 for(const other of [card.replace('Projektleder','Indkøbschef'),card.replaceAll('eva@','el@'),card.replace('2055','2066'),card+'\n## Tidligere ledelse'])assert.equal(count(other),2);
});
import {memberLinks,associationIndex} from '../src/scout-associations.js';
test('public directory selects only published paths and does not cache buyer-specific results',async()=>{
 const root=associationIndex('Sweden','steel fabrication'),signal=new AbortController().signal;
 assert.equal(associationIndex('Sweden','software'),'');
 assert.equal(associationIndex('Germany','steel'),'');
 let reads=0;
 const read=async u=>{reads++;assert.equal(root,u);return {data:{metadata:{sourceURL:root},links:[root+'exempel-ab/',root+'other-brand/',root+'exempel/?session=private',root+'exempel/secret/',root+'exempels/', 'https://other.example/exempel/']}}};
 assert.deepEqual(await memberLinks(root,c,read,signal,1000),[root+'exempel-ab/']);
 assert.deepEqual(await memberLinks(root,{company:'Other Brand'},read,signal,2000),[root+'other-brand/']);
 assert.equal(reads,1);
 await memberLinks(root,c,read,signal,700000);assert.equal(reads,2);
});
test('a failed directory pauses only that public route, expires and ignores user cancellations',async()=>{
 const root=associationIndex('Denmark','steel');
 let hits=0;
 const read=async()=>{hits++;throw Error('unavailable')};
 const run=(time,signal=new AbortController().signal)=>memberLinks(root,c,read,signal,time);
 await assert.rejects(run(100,AbortSignal.abort()),/unavailable/);
 await assert.rejects(run(200),/unavailable/);
 await assert.rejects(run(300),/temporarily/);
 assert.equal(hits,2);
 await assert.rejects(run(120201),/unavailable/);
 assert.equal(hits,3);
});
