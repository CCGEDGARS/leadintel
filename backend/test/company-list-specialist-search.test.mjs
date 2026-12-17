import test from 'node:test';
import assert from 'node:assert/strict';
import {specialistSearches} from '../src/company-list-specialist-search.js';

const seeds = ['construction','specialised construction','mining','basic metals'];
const core = {type:'core', description:'Construction contractors', offers:'Steel fabrication and installation'};
const criteria = {markets:['Denmark'], profiles:[core], target:{industries:['08','24','25','41','43']}};
test('replace two broad tails without extending the plan or copying source names', () => {
  const result = specialistSearches(criteria,seeds);
  assert.deepEqual(result.slice(0,2),seeds.slice(0,2));
  assert.equal(result.length,4);
  assert.match(result[2],/stålhaller/);
  assert.match(result[3],/værksted/);
  assert.deepEqual(specialistSearches({...criteria,target:{industries:['08','24','41']}},seeds).slice(0,3),seeds.slice(0,3));
});
test('leave other offers, markets, inactive profiles and small plans alone', () => {
  for (const patch of [{markets:['Norway']},{markets:['Denmark','Sweden']},
    {profiles:[{...core,active:false}]},{profiles:[{...core,type:'trigger-led'}]},
    {profiles:[{...core,offers:'Steel kitchen appliances'}]},
    {profiles:[{...core,description:'Automotive workshops'}]},
    {target:{industries:['08','24','28','33']}}]) {
    assert.deepEqual(specialistSearches({...criteria,...patch},seeds),seeds);
  }
  assert.deepEqual(specialistSearches(criteria,seeds.slice(0,2)),seeds.slice(0,2));
});
