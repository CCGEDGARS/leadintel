const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// One shared list of staff-page and contact-page address words. Before it, five readers each had their own list
// (23 Dec 2026): Danish words were in all five, Finnish, Polish, French and Baltic words in almost none.
const staff=['/staff','/company/management/','/about-us/leadership/','/company/contact-persons','/vilka-vi-ar/var-organisation/koncernledning/','/om-os/bestyrelse','/b%C3%BCro/','/buero/','/team/','/employees','/om-os/medarbejdere/','/ledelsen','/ansatte/','/om-oss/medarbeidere','/tilsette','/kontaktpersoner/','/medarbetare','/ledning','/yritys/henkilosto.html','/henkil%C3%B6st%C3%B6/','/yhteyshenkilot','/over-ons/medewerkers/','/mitarbeiter/','/ansprechpartner.php','/unser-team/','/o-nas/zesp%C3%B3%C5%82','/kadra','/notre-equipe/','/%C3%A9quipe','/par-mums/komanda','/vadiba','/darbinieki','/darbuotojai','/vadovai','/meeskond','/tootajad'];
const contact=['/contact','/contact-us/','/kontakt/','/kontakt-os','/kontakt-oss/','/kontakta-oss','/yhteystiedot','/ota-yhteytta/','/kontakti','/kontaktai/','/kontaktid','/contactez-nous','/contacto','/contatti.html'];
test('staff-page words of every supported language are recognised as a whole path segment',()=>{
  for(const path of staff){assert.equal(D.localStaffPath(path),true,path);assert.equal(D.localStaffPath(path,{last:true}),true,path);assert.equal(D.localContactPath(path),false,path);}
});
test('contact-page words of every supported language are recognised as a whole path segment',()=>{
  for(const path of contact){assert.equal(D.localContactPath(path),true,path);assert.equal(D.localStaffPath(path),false,path);}
});
test('a word inside a longer segment, or an unrelated page, is not a staff or contact page',()=>{
  for(const path of ['/teamwork/','/steam-cleaning','/produkter/staffeli','/quality-management/','/kontaktlinser','/teambuilding-events','/news/team-wins-award','/','/products/%E0%A4%A','/karriere'])
    assert.equal(D.localStaffPath(path)||D.localContactPath(path),false,path);
});
test('last: only the final segment counts',()=>{
  assert.equal(D.localContactPath('/kontakt/presse/'),true);
  assert.equal(D.localContactPath('/kontakt/presse/',{last:true}),false);
  assert.equal(D.localStaffPath('/team/anna-eksempel',{last:true}),false);
  assert.equal(D.localStaffPath('/yritys/henkilosto/',{last:true}),true);
});
