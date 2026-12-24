import test from 'node:test';
import assert from 'node:assert/strict';
import {readModelJson} from '../src/model-json.js';

const answer={company:'Søren "Stål" A/S',gaps:['a } brace','a { brace'],nested:{score:82}},json=JSON.stringify(answer,null,1);
test('one complete answer is read, alone, fenced, or with a remark before or after it',()=>{
 assert.deepEqual(readModelJson(json),{value:answer,shape:'json'});
 assert.deepEqual(readModelJson('```json\n'+json+'\n```'),{value:answer,shape:'json'});
 for(const reply of ['The page is a trade body.\n\n'+json,json+'\n\nNote: no address was found.','```json\n'+json+'\n```\nThe register was not read.','Here it is:\n```json\n'+json+'\n```'])
  assert.deepEqual(readModelJson(reply),{value:answer,shape:'json_with_text'},reply);
});
test('nothing is guessed from a reply without exactly one complete answer',()=>{
 const shape=reply=>{const read=readModelJson(reply);assert.equal('value' in read,false,reply);return read.shape;};
 assert.equal(shape(''),'empty_answer');
 assert.equal(shape('No company pages were supplied.'),'no_json');
 assert.equal(shape(json.slice(0,-3)),'unfinished_json');
 assert.equal(shape('{"quote":"he said "yes" today"}'),'broken_json');
 assert.equal(shape(json+'\nCorrection:\n'+json),'several_answers');
 assert.equal(shape('[{"a":1},'),'broken_json');
});
test('a whole list stays a list, so the caller can refuse it',()=>assert.deepEqual(readModelJson('[{"a":1}]').value,[{a:1}]));
