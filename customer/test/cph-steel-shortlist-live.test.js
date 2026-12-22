const test=require('node:test'),assert=require('node:assert/strict');
const D=require('../discovery-engine.js');
// Live CPH Steel Find buyers, 22 Dec 2026 (job 3557157d): two faults on the company's own staff page.
const candidate={company:'CPH Steel A/S',domain:'cphsteel.dk'};
const roles={decisionMakers:['Executive leadership','Procurement Director','CEO','Managing Director','Operations Director','Production Manager','HR Director','Procurement Manager','Project Manager','Technical Manager']};
const staff=(name,title,email)=>({id:'p-'+email,name,publicName:name,title,organization:'CPH Steel A/S',publicNameUrl:'https://cphsteel.dk/kontakt-os/',identityStatus:'confirmed',nameVerification:'confirmed',identitySource:'public',publicEmail:email+'@cphsteel.dk',publicEmailUrl:'https://cphsteel.dk/kontakt-os/'});
const apollo=(id,name,title)=>({id,name,publicName:name,title,organization:'CPH Steel A/S',identityStatus:'confirmed',nameVerification:'confirmed',identitySource:'apollo'});
test('floor staff from a provider never take the last places from managers the company publishes',()=>{
 const pool=[staff('Morten Rosenberg','Direktør','mr'),staff('Dennis Stark','Projektchef','ds'),staff('Jens Buch Mikkelsen','Projektchef, partner','jbm'),staff('Lasse Hovmand','Projektleder','lho'),staff('Flemming Jensen','Projektleder','fj'),staff('Tom Larsen','Tilbudsansvarlig','tl'),
  apollo('a1','Allan Paaske Vesterdahl','Smed / Formand'),apollo('a2','Gorm Nielsen','klejnsmed'),apollo('a3','Lars Nielsen','Montagelinjearbejder'),staff('Chris Jensen','Projektassistent','cj'),staff('Jess Andersen','Salgs- og marketingchef','jess'),staff('Stinne Holm','Brand & Marketing Manager','stinne')];
 const kept=D.retainBuyerIdentities(pool,roles,candidate).map(p=>p.name);
 assert.ok(kept.includes('Jess Andersen'),kept.join(', '));assert.ok(kept.includes('Stinne Holm'),kept.join(', '));
 assert.ok(kept.indexOf('Jess Andersen')<kept.indexOf('Gorm Nielsen')||!kept.includes('Gorm Nielsen'));
 assert.equal(D.managementTitle('Salgs- og marketingchef'),true);assert.equal(D.managementTitle('klejnsmed'),false);assert.equal(D.managementTitle('Former Director'),false);
});
test('a published address stays accepted after the name gains a double-barrelled surname from another source',()=>{
 const now=Date.parse('2026-12-22T12:20:00Z');
 const person={...staff('Lasse Hovmand-olsen','Projektleder','lho'),publicEmailEvidence:{version:2,url:'https://cphsteel.dk/kontakt-os/',quote:'Lasse Hovmand Projektleder lho@cphsteel.dk',sourceKind:'official',sourceRead:true,checkedAt:'2026-12-22T12:16:16.226Z'}};
 assert.equal(D.acceptedOfficialBuyerEmail(candidate,person,{now}),'lho@cphsteel.dk');
 // A different person whose surname only starts the same way stays refused.
 assert.equal(D.acceptedOfficialBuyerEmail(candidate,{...person,name:'Lasse Hovmandsen',publicName:'Lasse Hovmandsen'},{now}),'');
});
test('a direct number printed only as an empty-label tel link belongs to its own card',()=>{
 const md='#### Tom Larsen\nTilbudsansvarlig\n[Send en mail til Tom](mailto:tl@cphsteel.dk)\n[](tel:4540562118)\n#### Carsten Skov\nØkonomichef\n[Send en mail til Carsten](mailto:cs@cphsteel.dk)\n#### Phillip Duong\nØkonomiansvarlig\n[Send en mail til Phillip](mailto:pd@cphsteel.dk)[](tel:4520906217)\nTelefontid: 9:00-12:00 (man-fre)\n';
 const people=D.discoverCompanyContacts([{url:'https://cphsteel.dk/kontakt-os/',markdown:md,sourceRead:true}],candidate),by=name=>people.find(p=>p.name===name);
 assert.equal(by('Tom Larsen').publicPhone,'4540562118');assert.equal(by('Phillip Duong').publicPhone,'4520906217');
 assert.equal(by('Carsten Skov').publicPhone||'','',"Carsten's card prints no number and must not borrow Phillip's");
});
