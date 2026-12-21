const test=require('node:test');
const assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const budget=require('../state-budget.js');

test('large multilingual workspace keeps the exact pre-optimization v2 code stream after dictionary saturation',()=>{
  let seed=42,text='';
  for(let i=0;i<180000;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    text+=String.fromCharCode(65+(seed>>>16)%26);
  }
  const input={main:{notes:'Rīga 🛠️ 漢字 '+text+text}};
  const {payload}=budget.prepareForSync(input,{allowCompressionPacking:true});
  assert.equal(createHash('sha256').update(payload.main.data).digest('hex'),
    'c04c2c60dd50a693576637ad30ee50c019f9869beda66331d2cddcf3f03b2598');
  assert.deepEqual(budget.restoreFromSync(payload),input);
});
