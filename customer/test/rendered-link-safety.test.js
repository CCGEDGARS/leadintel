const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

// Security review, 5 Dec 2026. Two invariants for links rendered from
// researched content: (1) every string-built href goes through esc(), so
// quotes cannot break out of the attribute; (2) the app carries a capture-
// phase click guard that refuses script URLs, so a future validation miss
// upstream cannot execute.
test('every string-built href is escaped',()=>{
 const offenders=[];
 for(const file of fs.readdirSync(path.join(__dirname,'..')).filter(f=>f.endsWith('.js'))){
  const src=fs.readFileSync(path.join(__dirname,'..',file),'utf8');
  for(const m of src.matchAll(/href="'\+(?!esc\(|escape\()/g))offenders.push(file+':'+(src.slice(0,m.index).split('\n').length));
  for(const m of src.matchAll(/href='"\+(?!esc\()/g))offenders.push(file+':'+(src.slice(0,m.index).split('\n').length));
 }
 assert.deepEqual(offenders,[],'wrap the interpolation in esc(…): '+offenders.join(', '));
});
test('the capture-phase script-URL click guard stays in place',()=>{
 const app=fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8');
 assert.match(app,/javascript\|vbscript\|data/,'the guard covers the three script schemes');
 assert.match(app,/addEventListener\('click',[\s\S]{0,400}stopImmediatePropagation[\s\S]{0,80}\},true\)/,'capture phase, so it runs before every delegated handler');
});
