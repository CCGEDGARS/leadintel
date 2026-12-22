import test from 'node:test';
import assert from 'node:assert/strict';
import {scoutPrimaryPlan} from '../src/scout-primary.js';
// Live Denmark list 22 Dec 2026 (edgars-latvia): the third active profile, "Past Customer Context",
// names no segment, so the whole Scout plan was empty and the list ran the ordinary route only.
const core='First priority: construction and industrial contractors in Denmark that hire in skilled workforce or subcontract steel work: main and general contractors, civil and infrastructure contractors, steel-building and industrial hall contractors.';
const criteria={markets:['Denmark'],count:30,profiles:[
 {name:'Core ICP',offers:'Steel fabrication and installation. Workforce rental.',description:core},
 {name:'Past Customer Context',offers:'Workforce rental and steel manufacturing.',description:'Past customer traits help identify possible buyers. Offer fit and verified demand signals determine opportunity priority.'},
 {name:'Trigger-led ICP',offers:'Steel fabrication and installation. Workforce rental.',description:'Companies that fit the core profile and are currently showing relevant buying signals. Customer definition: '+core}]};
test('a supporting profile without its own segment does not switch Scout off for the routed profiles',()=>{
 assert.deepEqual(scoutPrimaryPlan(criteria).map(t=>t.topic),['build','steelHall']);
});
test('steel manufacturing is a steel offer',()=>{
 const one={...criteria,profiles:[{offers:'Workforce rental and steel manufacturing.',description:'Danish general contractors and steel workshops.'}]};
 assert.deepEqual(scoutPrimaryPlan(one).map(t=>t.topic),['build','workshop']);
});
test('no routed profile at all still returns the brief to ordinary planning',()=>{
 assert.deepEqual(scoutPrimaryPlan({...criteria,profiles:[criteria.profiles[1]]}),[]);
});
