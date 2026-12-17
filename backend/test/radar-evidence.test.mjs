import {test} from 'node:test';
import assert from 'node:assert/strict';
import Model from '../../customer/monitoring-model.js';
import {matchEvidence} from '../src/radar-evidence.js';

const workflow = Model.normalizeWorkflow({purpose:'custom', messageMode:'draft',
  queryTerms:['production facility'], radar:{version:1,writing:'personalized'}});
const line = 'Fixture Works announced a new production facility in Sweden.';
function notice(sentence) {
  return Model.extractEvents({url:'https://manufacturer.example/news',sourceRead:true,
    text:['# Investment update','Published: 2026-12-17','Company: Fixture Works',
      'Reference: A23',sentence,'Unrelated private text.'].join('\n')},workflow)[0];
}

test('custom expansion survives a generic headline and workflow reload',()=>{
  const event = notice(line);
  const reopened = Model.normalizeWorkflow(JSON.parse(JSON.stringify(workflow)));
  assert.equal(Model.assessEvent(event,reopened,'2026-12-17T13:00Z').relevant,true);
  assert.equal(event.title,'Investment update');
  assert.deepEqual(matchEvidence(event,reopened),{sourceSentence:line});
  const conditional = 'Fixture Works will open a production facility in the U.S. only if permits are approved.';
  assert.equal(matchEvidence(notice(conditional),reopened).sourceSentence,conditional);
  const negative = 'Fixture Works has not approved the production facility.';
  assert.equal(matchEvidence(notice(negative),reopened).sourceSentence,negative);
});

test('withhold ambiguous, long, contact-bearing and unreviewed evidence',()=>{
  for (const text of ['Other Company plans a production facility.',
    'Fixture Works plans a production facility, email a@example.test.',
    'Fixture Works plans a production facility, call +371 2222 2222.',
    'Fixture Works plans a production facility '+'x'.repeat(360)+'.']) {
    assert.deepEqual(matchEvidence(notice(text),workflow),{});
  }
  const event = notice(line);
  for (const patch of [{sensitive:true},{sourceRead:false},{access:'restricted'},
    {subjects:[...event.subjects,...event.subjects]}])
    assert.deepEqual(matchEvidence({...event,...patch},workflow),{});
  for (const patch of [{messageMode:'automatic'},{radar:{auto:true}},{purpose:'court'}])
    assert.deepEqual(matchEvidence(event,{...workflow,...patch}),{});
});
