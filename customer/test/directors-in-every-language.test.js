const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// A Danish contractor, 25 Dec 2026: the technical director and a department head, both printed with direct phones on the
// contact page, fell out of the ten while five project managers got in. Names here are invented.
const profile={decisionMakers:'Executive leadership; Procurement Director; CEO; Operations Director; Production Manager; Procurement Manager; Project Manager; Technical Manager'};
const candidate={company:'Lind & Holm A/S',domain:'lindholm.example',market:'Denmark'};
const person=(name,title,extra={})=>({id:name,name,publicName:name,title,organization:candidate.company,identityStatus:'confirmed',nameVerification:'confirmed',identitySource:'public',publicNameUrl:'https://lindholm.example/kontakt/',...extra});
const authority=title=>D.qualifyBuyer(person('Bo Krogh',title),profile,candidate).breakdown.authority.points;
test('a director is a director in every language Scout reads',()=>{
 for(const title of ['Teknisk direktør','CTO, Teknisk direktør','Teknisk direktör','Technischer Direktor','Technical Director','Technischer Leiter'])assert.equal(authority(title),19,title);
 for(const title of ['Indkøbsdirektør','Purchasing Director','Einkaufsleiter'])assert.equal(authority(title),24,title);
 assert.equal(authority('Strategisk indkøber'),authority('Strategisk inköpare'));
 for(const title of ['Projektleder','Projektleiter'])assert.ok(authority(title)<authority('Projektchef'),title);
});
test('the technical director keeps a place beside many project managers',()=>{
 const names=['Anders Juhl','Bent Riis','Claus Toft','Dorte Friis','Erik Bruun','Finn Dahl','Gitte Lund','Hans Munk','Ivan Bech','Jens Skov','Karl Vang'];
 const people=[...names.map(name=>person(name,'Projektchef')),person('Mogens Kjær','CTO (Teknisk direktør)')];
 assert.ok(D.retainBuyerIdentities(people,profile,candidate).some(row=>row.name==='Mogens Kjær'));
});
const profileUrl='https://www.linkedin.com/in/mogens-kjaer-1';
const row=(title,description)=>({url:profileUrl,title,description});
test('the regional branch of the company is not another employer',()=>{
 const said='**Mogens Kjær**\n**Afdelingschef at Lind & Holm A/S**\n### Experience\n- **Afdelingschef**\n**Lind & Holm Øst A/S**\nApril 2016 - Present';
 const rows=[row('Mogens Kjær | LinkedIn',said),row('Mogens Kjær - Afdelingschef at Lind & Holm Øst A/S',said)];
 const kept=D.matchPublicLinkedInProfiles([person('Mogens Kjær','Afdelingschef Øst')],rows,candidate.company)[0];
 assert.notEqual(kept.opportunityScope?.status,'review_required');assert.equal(kept.publicLinkedinUrl,profileUrl);
});
test('another company, or a branch on a profile that never names the company itself, stays a conflict',()=>{
 const plain='Mogens Kjær. Afdelingschef, Lind & Holm A/S fra 2016.',known={publicLinkedinUrl:profileUrl};
 for(const [title,text] of [['Mogens Kjær - Afdelingschef at Lind & Holm Øst A/S',plain],['Mogens Kjær - Afdelingschef at Lind & Holm Ejendomme A/S','Afdelingschef at Lind & Holm A/S'],['Mogens Kjær - Owner at Krogh Byg','Afdelingschef at Lind & Holm A/S']])
  assert.equal(D.matchPublicLinkedInProfiles([person('Mogens Kjær','Afdelingschef Øst',known)],[row(title,text)],candidate.company)[0].opportunityScope?.status,'review_required',title);
});
const page=name=>({url:'https://lindholm.example/kontakt/',sourceRead:true,markdown:`## Kontakt\n### ${name}\nProduktionschef\n+45 20 10 64 63\nnj@lindholm.example\n`});
test('answers of a cookie question and project page headings are no people',()=>{
 for(const value of ['Yes No','Ja Nej','Byggeriets Nøgletal','Nordby Bymidte'])assert.equal(D.hasFullBuyerName(value)&&D.discoverCompanyContacts([page(value)],candidate).some(row=>row.name===value),false,value);
 assert.ok(D.discoverCompanyContacts([page('Noah Jansen')],candidate).some(row=>row.name==='Noah Jansen'));
});
