import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const targeting=require('../../customer/targeting-policy.js');

function dom(){
 const doc={nodes:{},getElementById(id){return this.nodes[id]||null;},querySelector(){return null;},
  createElement(){const el={dataset:{},listeners:{},removed:false,
   setAttribute(name,value){el[name]=value;},
   addEventListener(name,fn){el.listeners[name]=fn;},
   remove(){el.removed=true;if(doc.nodes[el.id]===el)delete doc.nodes[el.id];}};
  return el;}};
 return doc;
}
function targetControl(doc,id){
 const el={id,listeners:{},closest:()=>null,parentNode:{insertBefore(node){doc.nodes[node.id]=node;}},
  classList:{add(){}},scrollIntoView(){},focus(){},
  addEventListener(name,fn){el.listeners[name]=fn;}};
 doc.nodes[id]=el;return el;
}

test('the pointer notice names its step and goes away when the step is taken or it is clicked',()=>{
 const doc=dom(),target=targetControl(doc,'run-market-research');
 const root={document:doc,requestAnimationFrame:fn=>fn()};
 targeting.focusControl(root,{step:2,id:'run-market-research',message:'Run Market Research in Profile, then select an opportunity with a public evidence source.'});
 const notice=doc.getElementById('required-action-notice');
 assert.ok(notice,'the notice renders');
 assert.equal(notice.dataset.requiredFor,'run-market-research','the notice records which step it waits for');
 assert.equal(notice.title,'Click to dismiss');
 // Taking the pointed step removes the notice instead of leaving a standing error.
 target.listeners.click();
 assert.equal(notice.removed,true,'clicking the pointed control clears the notice');

 // A fresh notice can also be dismissed directly.
 targeting.focusControl(root,{step:2,id:'run-market-research',message:'again'});
 const second=doc.getElementById('required-action-notice');
 second.listeners.click();
 assert.equal(second.removed,true,'clicking the notice dismisses it');
});

test('the research status renderer clears a satisfied research pointer',()=>{
 const app=fs.readFileSync(path.join(process.cwd(),'..','customer','app.js'),'utf8');
 assert.match(app,/status==="running"\|\|outcome==="ready"/,'running and ready both clear the pointer');
 assert.match(app,/dataset\.requiredFor==="run-market-research"\)stale\.remove\(\)/,'only the market-research pointer is cleared, other required notices stay');
});
