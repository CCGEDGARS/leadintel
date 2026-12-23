import test from 'node:test';
import assert from 'node:assert/strict';
import '../../customer/discovery-engine.js';
import {localQueries} from '../src/scout-local-search.js';
const base={company:'Nordlys Advokater',market:'Denmark',buyerRoles:['Managing partner']};
test('a building or metalwork offer keeps the project word in the related-site search',()=>{
 for(const offers of [undefined,'',['Workforce rental and steel manufacturing.'],'Stålkonstruktioner og montage'])
  assert.match(localQueries({...base,offers})[1],/byggeprojekt/);
 assert.equal(localQueries({...base,offers:['Steel fabrication']})[1],localQueries(base)[1]);
});
test('an offer outside building drops the construction word and keeps the tender and supplier words',()=>{
 for(const [market,word] of [['Denmark','byggeprojekt'],['Germany','Bauprojekt'],['Sweden','byggprojekt'],['France','construction']]){
  const query=localQueries({...base,market,offers:['Legal advice for exporters']})[1];
  assert.doesNotMatch(query,new RegExp(word));
  assert.match(query,/udbud|Ausschreibung|upphandling|tender/);
 }
});
