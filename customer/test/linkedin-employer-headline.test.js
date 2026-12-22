const test=require('node:test'),assert=require('node:assert/strict');
const D=require('../discovery-engine.js');
// Live Vesti Olsen run, 22 Dec 2026: the owner's own LinkedIn headline "Medejer/projektleder hos Vesti Olsen a/s ..."
// (search titles cut with "...", the legal form written "a/s", a "(vesti-olsen.dk)" note) was read as a different
// employer, so a co-owner published on the company's staff page dropped out of the top ten.
const person=()=>({id:'cvo',name:'Claus Vesti Olsen',publicName:'Claus Vesti Olsen',title:'Projektering Salg & tilbud',organization:'Vesti Olsen',publicNameUrl:'https://www.vesti-olsen.dk/kontakt/',identityStatus:'confirmed',publicLinkedinUrl:'https://www.linkedin.com/in/claus-vesti-olsen-091b797b'});
const row=title=>({url:'https://www.linkedin.com/in/claus-vesti-olsen-091b797b',title,description:'Claus Vesti Olsen. Medejer/projektleder hos Vesti Olsen a/s (vesti-olsen.dk). Projektering Salg & tilbud.'});
test('a truncated, legal-form or domain-annotated headline naming the target company is not an employer conflict',()=>{
 for(const title of ['Claus Vesti Olsen - Medejer/projektleder hos Vesti Olsen a/s ...','Claus Vesti Olsen - Medejer/projektleder hos ...','Claus Vesti Olsen - Medejer/projektleder hos Vesti Olsen a/s (vesti-olsen.dk)','Claus Vesti Olsen - Medejer/projektleder hos Vesti …','Claus Vesti Olsen - Projektering hos Vesti Olsen A/S']){
  const result=D.matchPublicLinkedInProfiles([person()],[row(title)],'Vesti Olsen')[0];
  assert.notEqual(result.opportunityScope?.status,'review_required',title);
  assert.ok(!/different current employer/.test(result.linkedinProfileReview?.reason||''),title);
 }
});
test('a headline naming another company stays a conflict, truncated or not',()=>{
 for(const title of ['Claus Vesti Olsen - Projektleder hos Other Byg A/S','Claus Vesti Olsen - Projektleder hos Other Byg ...','Claus Vesti Olsen - Projektleder hos Vesti Olsen Holding ApS']){
  const result=D.matchPublicLinkedInProfiles([person()],[row(title)],'Vesti Olsen')[0];
  assert.equal(result.opportunityScope?.status,'review_required',title);
 }
});
