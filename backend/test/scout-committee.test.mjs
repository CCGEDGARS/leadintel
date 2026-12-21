import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {committeeRows,expandCommittee,scopedCard} from '../src/scout-committee.js';
const ui=createRequire(import.meta.url)('../../customer/company-dossier-ui.js');
const D=globalThis.LeadIntelDiscovery;
const c={company:'Example Stahl GmbH',domain:'example.de',website:'https://example.de/',market:'Germany',buyerSearchMode:'user_selected_target',people:[]};
const url=c.website+'impressum';
const page=markdown=>({url,markdown,sourceRead:true});
test('legal roles are scoped to one employer with names separated by title, comma or conjunction',()=>{
 const rows=committeeRows(c,page('Anbieter Example Stahl\nGmbH\nVertretungsberechtigte Geschäftsführer: Eva Lang, Tom Müller und Leo Kurz'));
 assert.deepEqual(rows.map(r=>r.name),['Eva Lang','Tom Müller','Leo Kurz']);
 assert.equal(committeeRows(c,page(c.company+'\nVertreten durch die Geschäftsführer Eva Lang\nTom Müller\nKontakt')).length,2);
 for(const line of ['Eva Lang, Geschäftsführerin','GF: Eva Lang','Geschäftsführer:\nDipl.-Ing. Eva Lang']){
  assert.equal(committeeRows(c,page(c.company+'\n'+line))[0].kind,'executive');
 }
});
test('technical, operations and construction titles remain distinct from executive roles',()=>{
 for(const title of ['Technischer Leiter','Bauleiter','Betriebsleiterin','Technical Director','Operations Manager','Construction Manager']){
  assert.equal(committeeRows(c,page(c.company+'\n'+title+'\nEva Lang'))[0].kind,'operational');
 }
});
test('no inherited entity, historical, publisher-blocked or generic representative credit',()=>{
 for(const line of ['Vertreten durch: Eva Lang','Former CEO\nEva Lang','Andere GmbH\nGF: Eva Lang','Geschäftsführer: Max M','GF: Legal Notice','Geschäftsführer gesucht','Access denied\nGF: Eva Lang','Ehemalige Mitarbeiter\nGF: Eva Lang']){
  assert.deepEqual(committeeRows(c,page(c.company+'\n'+line)),[]);
 }
 const p=page(c.company+'\nGF: Eva Lang');
 for(const diff of [{url:'https://other.de/impressum'},{sourceRead:false},{scoutHold:'publisher_refused'}])assert.deepEqual(committeeRows(c,{...p,...diff}),[]);
});
test('mixed-page card needs the complete employer, adjacent name and title',()=>{
 const p=page('### Your personal contact to Example Stahl GmbH\n#### Eva Lang\n##### CEO\nOther GmbH');
 assert.equal(scopedCard(c,p)[0].name,'Eva Lang');
 assert.deepEqual(scopedCard({...c,company:'Other GmbH'},p),[]);
 assert.deepEqual(scopedCard(c,page(p.markdown.replace('CEO','Former CEO'))),[]);
 assert.deepEqual(scopedCard(c,page('Example Stahl GmbH\nEva Lang\nCEO')),[]);
});
test('one bounded first-party lookup with an explicit failure, cancellation and no refused-source retry',async()=>{
 let reads=0,status;
 const opts={task:(kind,key,op)=>op(),signal:new AbortController().signal,interrupt:e=>e.code==='CANCELED',guard:async()=>{},report:v=>status=v,
 evidence:[{url:c.website,scoutFirstParty:true,links:[url]}],fetchPage:async(u,{allowRedirect})=>{
  reads++;assert.equal(u,url);assert.equal(allowRedirect('https://other.de/impressum'),false);
  return {data:{metadata:{sourceURL:url},markdown:c.company+'\nGF: Eva Lang'}};
 }};
 assert.equal((await expandCommittee(c,opts)).length,1);assert.equal(status,'routes');
 assert.deepEqual(await expandCommittee(c,{...opts,evidence:[...opts.evidence,{scoutHold:'publisher_refused'}]}),[]);
 assert.equal(reads,1);
 await expandCommittee(c,{...opts,fetchPage:async()=>{throw Error('offline')}});assert.equal(status,'unavailable');
 await assert.rejects(expandCommittee(c,{...opts,guard:async()=>{throw Object.assign(Error('stop'),{code:'CANCELED'})}}),/stop/);
});
test('normalized committee survives reopening, stays out of outreach and disappears on identity change',()=>{
 const row={title:'Geschäftsführer',name:'Eva Lang',url};
 const review={company:c.company,domain:c.domain,market:c.market,items:[],committee:[row,row,{...row,name:'Foo Bar',url:'https://other.de/'}]};
 const state={selectedProspects:[{...c,buyerDiscovery:{scoutReview:review}}]};
 const saved=D.normalizeDiscoveryState(JSON.parse(JSON.stringify(state))).selectedProspects[0];
 assert.equal(saved.buyerDiscovery.scoutReview.committee.length,1);assert.equal(saved.people.length,0);
 assert.match(ui.render(saved),/Eva Lang/);assert.doesNotMatch(ui.render(saved),/mailto:|Foo Bar/);
 assert.doesNotMatch(ui.render({...saved,company:'Other GmbH'}),/Eva Lang/);
});
