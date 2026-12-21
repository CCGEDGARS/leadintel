import test from 'node:test';
import assert from 'node:assert/strict';
import {scoutPrimaryPlan,rankScoutSources} from '../src/scout-primary.js';
import {scoutAllowedPage,retainScoutBuyers} from '../src/scout-buyer-evidence.js';
import {searchWeb} from '../src/ai-provider.js';
const D=globalThis.LeadIntelDiscovery;

test('Swedish contractor and manufacturing plans are name blind and bounded',()=>{
 const plan=scoutPrimaryPlan({markets:['Sweden'],count:10,profile:{offers:'Structural steel fabrication and workforce rental'},
 profiles:[{description:'Industrial construction contractors, steel workshops, industrial installation contractors, machinery manufacturers. Secret Example site:bad.test'}]});
 assert.deepEqual(plan.map(t=>t.topic),['build','workshop','installation','contractProduction']);
 assert.ok(plan.every(t=>!/[.:]|secret|example/i.test(t.query)));
 const rows=Array.from({length:28},(_,n)=>({url:'https://site'+n+'.se/'}));
 assert.equal(rankScoutSources(rows,plan[0],{expanded:true}).length,20);
 assert.equal(rankScoutSources(rows,plan[0]).length,10);
});
test('source-only search ignores unsupported text, failed actions and message annotations',async()=>{
 const good='https://good.example/stal',bad='https://bad.example/stal';
 const result=await searchWeb({apiKey:'fixture-only',model:'gpt-6.1-sol',query:'stålhallar Sverige',scoutDiscovery:true,sourceOnly:true,fetchImpl:async()=>Response.json({
  output:[{type:'web_search_call',status:'completed',action:{type:'search',sources:[{url:good}]},content:[{annotations:[{url:bad}]}]},
   {type:'web_search_call',status:'failed',action:{type:'search',sources:[{url:bad}]}}],output_text:bad})});
 assert.deepEqual(result.results.map(r=>r.url),[good]);assert.equal(result.webReceipt.tools.length,2);
});
test('same-level Swedish staff headings require the same named mailbox, current employer and role',()=>{
 const candidate={domain:'stal.example',company:'Exempel Stål AB',market:'Sweden'};
 const url='https://stal.example/kontakt/',title='Projekt- & Montageledning';
 const card='###### Anna Eriksson @ (anna.eriksson@stal.example)\n###### '+title+'\n\nanna.eriksson@stal.example';
 const run=body=>{
  const page={url,sourceRead:true,markdown:'# Exempel Stål AB\n'+body,extractedAt:new Date().toISOString()};
  const people=D.discoverCompanyContacts([page],candidate);
  const c={...candidate,people};retainScoutBuyers(c,[scoutAllowedPage(page,candidate)]);
  assert.equal(page.markdown,'# Exempel Stål AB\n'+body);
  return c.people;
 };
 assert.deepEqual(run(card).map(p=>[p.name,p.title]),[['Anna Eriksson',title]]);
 for(const body of ['## Tidigare medarbetare\n'+card,card+'\nOther Employer AB',card.replace('anna.eriksson','info'),card.replaceAll('anna.eriksson','someone.else'),card+'\n'+card])assert.deepEqual(run(body),[]);
 assert.equal(D.hasFullBuyerName('Projektledare Bygg'),false);
});

test('Sweden at eight lanes saves, reopens and hands off a scoped named buyer',async t=>{
 const {runScoutPair}=await import('./scout-pair-replay-fixture.mjs');
 const [ordinary,scout]=await runScoutPair(t,'native-provider-route',{lanes:8,sweden:true});
 assert.deepEqual(ordinary.providerCalls,['firecrawl']);
 assert.deepEqual(scout.providerCalls,['openai']);
 assert.equal(scout.scoped,true);
 assert.deepEqual(scout.people.map(p=>[p.name,p.title]),[['Robert Lund','Inköpschef']]);
 assert.deepEqual(scout.paidOrDelivery,[0,0,0]);
 assert.deepEqual(scout.unexpectedRequests,[]);
});
