const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),D=require('../discovery-engine.js');
// The foreign word library (docs/word-library/). Every local word that once caused a mistake is a case in
// cases.json and is run here through the same ranking and page-address checks the product uses, so the mistake cannot
// come back unnoticed. A "waiting" case is a measured miss that is not fixed yet: it must still miss, so the day the
// word is added this test asks for the case to be marked live (and the register never claims a fix that is not there).
const library=require('../../docs/word-library/cases.json');
const profile={decisionMakers:library.profileRoles};
const role=title=>D.selectDecisionMakers([{id:'p',name:'Anna Eksempel',title}],profile,20)[0]?.matchedBuyerRole||'';
const families={Executive:/Executive leadership/,Procurement:/Procurement/,Operations:/Operations|Production|Workshop/,Project:/Project|Site|Installation/,Technical:/Technical/};
const page={'staff-page':pathname=>D.localStaffPath(pathname)?'staff':'none','contact-page':pathname=>D.localContactPath(pathname)?'contact':'none'};
const reads=(entry,example)=>{
  if(entry.kind==='title'){const got=role(example);return entry.expect==='none'?!got:families[entry.expect].test(got);}
  return page[entry.kind](example)===entry.expect;
};

test('every case in the word library is complete and names no person or contact',()=>{
  const ids=new Set();
  for(const entry of library.cases){
    assert.match(entry.id||'',/^[a-z0-9-]{3,60}$/,'id: '+entry.id);assert.ok(!ids.has(entry.id),'duplicate id '+entry.id);ids.add(entry.id);
    assert.ok(['title','staff-page','contact-page'].includes(entry.kind),entry.id+': kind');
    assert.ok(['live','waiting'].includes(entry.status),entry.id+': status');
    assert.ok(entry.kind==='title'?entry.expect==='none'||families[entry.expect]:['staff','contact','none'].includes(entry.expect),entry.id+': expect');
    assert.ok(Array.isArray(entry.examples)&&entry.examples.length,entry.id+': examples');
    for(const field of ['language','seen','mistake'])assert.ok(String(entry[field]||'').trim(),entry.id+': '+field);
    if(entry.status==='live')assert.ok(String(entry.fixedIn||'').trim(),entry.id+': a live case names the change that fixed it');
    // General words only. An e-mail address, a phone number or a web address in an example is a leaked contact.
    for(const example of entry.examples)assert.doesNotMatch(example,/@|\d{4,}|https?:|www\./i,entry.id+': '+example);
  }
});

for(const entry of library.cases.filter(item=>item.status==='live'))test('word library, live: '+entry.id,()=>{
  for(const example of entry.examples)assert.ok(reads(entry,example),entry.language+' "'+example+'" must read as '+entry.expect+' (case '+entry.id+': '+entry.mistake+')');
});

for(const entry of library.cases.filter(item=>item.status==='waiting'))test('word library, waiting: '+entry.id,()=>{
  const fixed=entry.examples.filter(example=>reads(entry,example));
  assert.equal(fixed.length<entry.examples.length,true,'case '+entry.id+' now reads correctly: set its status to "live" and name the change in "fixedIn" (docs/word-library/cases.json)');
});
