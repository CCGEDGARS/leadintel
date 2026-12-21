import test from 'node:test';
import assert from 'node:assert/strict';
import {scoutPrimaryPlan} from '../src/scout-primary.js';
const plan=(market,description,offers='automation')=>scoutPrimaryPlan({profiles:[{description,offers}],markets:[market],count:2});
for(const [country,en,local,needle,wrong] of [
 ['Germany','Window manufacturers using their own factory','Fensterhersteller mit eigener Produktion',/Fensterhersteller.*eigene Fertigung/, 'Window installers who obtain frames from a manufacturer'],
 ['Germany','Structural steel fabricators with own production and installation','Stahlbau mit eigener Fertigung und Montage',/Stahlbau.*Montage/, 'Steel frames from partners, not manufacturers'],
 ['Netherlands','Manufacturers of industrial packaging','Fabrikanten van industriële verpakkingen',/industriële verpakkingen.*eigen productie/, 'Industrial packaging distributors for manufacturers'],
 ['Finland','Industrial equipment manufacturers','Teollisuuslaitteiden valmistajat',/valmistaja.*oma tuotanto/, 'Industrial equipment importers representing a manufacturer']
]){
 test(country+' '+needle.source+' starts a reviewed local query only for the specified production role',()=>{
  const [a]=plan(country,en+' PrivateName example.com pro.example'),[b]=plan(country,local);
  assert.match(a.query,needle);
  assert.equal(a.query,b?.query);
  assert.doesNotMatch(a.query,/PrivateName|example/);
  assert.deepEqual(plan(country,wrong),[]);
  assert.deepEqual(plan(country,'Exclude '+en),[]);
  assert.deepEqual(plan('France',en),[]);
 });
}
test('a missing locale or unmatched market in a combined brief returns the complete brief to ordinary planning',()=>{
 const profiles=[{description:'Manufacturers of industrial packaging',offers:'production equipment'}];
 for(const markets of [['Finland','Netherlands'],['Denmark','Germany'],['France','Netherlands'],[]])
  assert.deepEqual(scoutPrimaryPlan({profiles,markets,count:2}),[]);
});
