import test from 'node:test';
import assert from 'node:assert/strict';
import {investigate,review} from '../../scripts/scout-shadow/scout-v011/pilot.mjs';
import {prepareFitCandidate} from '../../scripts/scout-shadow/scout-v011/fit-bridge.mjs';

const url='https://verksted.example.no/kvalitet';
const company={name:'Eksempel Stål',domain:'verksted.example.no'};
const field={id:'standard',terms:['sertifisert','EN1090-1']};
async function run(text,{title='Eksempel Stål | Kvalitet',requirements=field}={}){
 return investigate({company,fields:[requirements],seedUrls:[url],maxReads:1,maxSearches:0,asOf:'2026-12-17'},
  {discover:async()=>{throw Error('Replay cannot search');},read:async()=>({url,title,text})});
}

test('direct reader Markdown links do not make a visibly identical quote unsupported',async()=>{
 const source='Eksempel Stål er [sertifisert etter NS-EN 1090-1](https://verksted.example.no/sertifikater).';
 const r=await run(source);
 assert.equal(r.decision,'stop');
 assert.equal(review(r.fields,{standard:[{url,contains:'Eksempel Stål er sertifisert'}]}).found,1);
});
test('a standard split across a hyperlink and its trailing part is recognized without losing the source line',async()=>{
 const source='Eksempel Stål er sertifisert i henhold til [NS EN ISO 3834-2](https://verksted.example.no/sveis.pdf) og [NS EN 1090\u00ad-](https://verksted.example.no/1090.pdf)1 for stålkonstruksjoner.';
 const r=await run(source);
 assert.equal(r.decision,'stop');
 assert.equal(r.fields.standard[0]?.sourceMarkup,source);
 assert.match(r.fields.standard[0].quote,/1090\u00ad-1/u);
});
test('the same-page first-party certification card preserves the old Norwegian proof',async()=>{
 const source='[3rd Party <Code> NS-EN 1090-1 (CE-merking) Vi er sertifisert for utførelse av stålkonstruksjoner i samsvar med EN 1090-1. Mer info](https://verksted.example.no/kvalitet#)';
 const r=await run('### Sertifiseringer\n'+source);
 assert.equal(r.decision,'stop');
 assert.equal(r.fields.standard[0]?.sourceMarkup,source);
 assert.match(r.fields.standard[0].quote,/^Vi er sertifisert/u);
 for(const line of [
   '### Referanser\n'+source,
   '### Sertifiseringer\n'+source.replace('https://verksted.example.no/kvalitet#','https://other.example.no/#'),
   '### Sertifiseringer\n'+source.replace('Vi er sertifisert','Vi er ikke sertifisert'),
   '### Sertifiseringer\n'+source.replaceAll('1090-1','1090-2'),
   '### Sertifiseringer\n'+source.replace('3rd Party <Code>','Vår kunde <Code>')
 ]){
  assert.equal((await run(line)).decision,'fallback',line);
 }
 assert.equal((await run(source,{title:'A different employer'})).decision,'fallback');
 assert.equal((await run(source,{requirements:{...field,freshnessDays:90}})).decision,'fallback');
});

test('LeadIntel fit accepts a visible certificate quote only when its original Markdown is anchored',async()=>{
 const source='Eksempel Stål er sertifisert etter [NS EN 1090-](https://verksted.example.no/1090.pdf)1 for stålkonstruksjoner.';
 const scout=await run(source);
 const page={url,title:'Eksempel Stål',text:source,sourceRead:true};
 const scanner={fitCandidate:r=>r};
 const row={...company,company:company.name,evidence:[]};
 const out=prepareFitCandidate({row,pages:[page],scout},scanner);
 assert.equal(out.receipts.length,1);
 assert.equal(out.receipts[0].sourceMarkup,source);
 assert.ok(out.candidate.evidence[0].text.includes(source));
 const forged={fields:{standard:[{...scout.fields.standard[0],quote:'Eksempel Stål er sertifisert etter NS EN 1090-3.'}]}};
 assert.equal(prepareFitCandidate({row,pages:[page],scout:forged},scanner).receipts.length,0);
 assert.equal(prepareFitCandidate({row,pages:[{...page,sourceRead:false}],scout},scanner).receipts.length,0);
});
