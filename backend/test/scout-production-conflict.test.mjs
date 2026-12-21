import test from 'node:test';
import assert from 'node:assert/strict';
import {scoutProductionConflict} from '../src/scout-company-evidence.js';
const url='https://works.example/production',quote='We offer in-house manufacturing.';
const profile={id:'a',description:'Industrial suppliers with own production'};
const criteria={profiles:[profile],profileMode:'any'};
const result={matches:[{kind:'profile',profileId:'a',url,quote}]};
function captured(text){return [{url,text:quote+'\n'+text,receipt:{operation:'page_read'}}];}
for(const text of [
 'Die gesamte Produktion erfolgt durch einen externen Partner im Ausland.',
 'Produktion mit Partner in Europa.', 'All production is outsourced.',
 'We outsource all manufacturing.', 'Hela produktionen sker hos en extern partner.',
 'Produksjonen foregår hos vår partner.', 'De gehele productie is uitbesteed.', 'Tuotanto on ulkoistettu.'
])test('an immediate outsourcing qualification holds the cited in-house statement · '+text,()=>{
 assert.ok(scoutProductionConflict(criteria,result,captured(text)));
});
test('a different claim, search hit, mixed supply or customer reference cannot override a match',()=>{
 const external='All manufacturing is outsourced.';
 for(const text of ['Our partners install completed structures.','We outsource part of packaging.','We do not outsource all manufacturing.','Not all production is outsourced.',
  'Products made in-house with components from our partners.','Wir liefern an internationale Partner.','A'.repeat(500)+' '+external]){
  assert.equal(scoutProductionConflict(criteria,result,captured(text)),false);
 }
 const pages=captured(external);
 assert.equal(scoutProductionConflict(criteria,result,[{...pages[0],url:'https://other.example/'}]),false);
 assert.equal(scoutProductionConflict(criteria,result,[{...pages[0],receipt:{operation:'search'}}]),false);
 assert.equal(scoutProductionConflict({profiles:[{id:'a',description:'Companies buying packaging materials'}]},result,pages),false);
 const any={...result,matches:[...result.matches,{kind:'profile',profileId:'another',url,quote}]};
 assert.equal(scoutProductionConflict(criteria,any,pages),false);
 assert.equal(scoutProductionConflict({...criteria,profileMode:'all'},any,pages),true);
});
