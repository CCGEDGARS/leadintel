'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
require('../discovery-engine.js');
const D=globalThis.LeadIntelDiscovery;
// The page shape is that of a Danish shipyard's English contact page. The company, its people and all numbers are invented.
const url='https://nordyard.example/contact/',candidate=()=>({company:'Nordyard A/S',domain:'nordyard.example',website:'https://nordyard.example/',people:[]});
const card=(name,title,phone,mail,extra='')=>`**${name}**\n${title}\nMobile [${phone}](tel:${phone})\n${extra}[${mail}](mailto:${mail})\n`;
const project=(name,n)=>card(name,'Project Manager',`+45 1111 114${n}`,`${name.split(' ').map(part=>part[0]).join('').toLowerCase()}@nordyard.example`);
const page=['## Contact','#### Management',
 card('Mads Møller Birk','CEO','+45 1111 1130','mmb@nordyard.example'),
 card('Kaja Elmsted Birk','COO','+45 1111 1136','keb@nordyard.example'),
 card('Jon Lomberg','CTO','+45 1111 1137','jl@nordyard.example'),
 card('Carl Dahl','Senior Manager Retrofits','+45 1111 1120','cd@nordyard.example','[](mailto:kt@nordyard.example)\n'),
 '#### Projects',...['Ken Clavsen','Kasper Sorring','Tue Hanfeld','Lars Mollerup','Bo Jorgsen','Ras Brunfeld','Per Vestrup'].map(project),
 '#### Purchase and stock',
 card('Niels B. Aagesen','Head of Procurement','+45 1111 1127','na@nordyard.example'),
 card('Thorkil Pilgaard','Warehouse Responsible','+45 1111 1129','tp@nordyard.example'),
 '#### Production',
 card('Tomas Anker','Shipbuilder','+45 1111 1150','ta@nordyard.example'),
 card('Mikkel Pedholt','Dock Foreman','+45 1111 1151','mp@nordyard.example')].join('\n');
const profile={decisionMakers:['CEO','Operations Director','Production Manager','Procurement Manager','Project Manager','Technical Manager']};
const read=markdown=>{const own=candidate();return D.discoverCompanyContacts([{url,title:'Contact',markdown,sourceRead:true}],own,[]);};
const named=(people,name)=>people.find(person=>(person.publicName||person.name)===name);

test('English "Mobile" cards give every person the address and phone printed on the own card',()=>{
 const people=read(page);
 for(const [name,title,mail,phone] of [['Niels B. Aagesen','Head of Procurement','na@nordyard.example','+45 1111 1127'],['Carl Dahl','Senior Manager Retrofits','cd@nordyard.example','+45 1111 1120'],['Mikkel Pedholt','Dock Foreman','mp@nordyard.example','+45 1111 1151']]){
  const person=named(people,name);
  assert.ok(person,name+' was not read');
  assert.deepEqual([person.title,person.publicEmail,person.publicPhone],[title,mail,phone],name);
 }
});
test('a Danish number joined with the rest of its link is not shown',()=>{
 const people=read(page.replace('Mobile [+45 1111 1129](tel:+45 1111 1129)','Mobile [+45 1111](tel:+45 1111 1127)0029'));
 assert.ok(!people.some(person=>/11270029/.test(String(person.publicPhone||'').replace(/\D/g,''))));
});
const outside=[
 {id:'a1',name:'Tomas Anker',title:'CEO',identitySource:'apollo',publicNameUrl:'https://nordyard.example/brochure-2015.pdf'},
 {id:'a2',name:'Mads Moller Birk',title:'CEO',publicNameUrl:'https://www.linkedin.com/in/madsinvented',publicLinkedinUrl:'https://www.linkedin.com/in/madsinvented'},
 {id:'a3',name:'Mikkel Pedholt',title:'Operations Manager',identitySource:'apollo',publicNameUrl:'https://www.linkedin.com/in/mikkelinvented',publicLinkedinUrl:'https://www.linkedin.com/in/mikkelinvented'}
].map(person=>({...person,publicName:person.name,organization:'Nordyard A/S',identityStatus:'confirmed',nameVerification:'confirmed',companyContactSource:'public_identity'}));
test('the company\'s own staff page decides who holds which role; a directory only adds its profile',()=>{
 const own=read(page),pool=D.mergeBuyerPool(D.mergeBuyerPool(outside,own,profile),own,profile);
 const leaders=pool.filter(person=>person.title==='CEO');
 assert.deepEqual(leaders.map(person=>person.name),['Mads Møller Birk'],'one chief executive, once');
 assert.equal(leaders[0].publicLinkedinUrl,'https://www.linkedin.com/in/madsinvented');
 assert.equal(leaders[0].publicNameUrl,url);
 assert.ok(!pool.some(person=>/Operations Manager/.test(person.title)),'the dock foreman keeps the title the company prints');
});
test('a directory person the staff page does not name stays, and so does one with another profile',()=>{
 const own=read(page),stranger={...outside[0],id:'b1',name:'Signe Ukendt',publicName:'Signe Ukendt',title:'Technical Manager'};
 assert.ok(named(D.mergeBuyerPool([stranger],own,profile),'Signe Ukendt'));
});
test('two outside rows with different profiles for one staff card are not joined to it',()=>{
 const own=read(page),twin=(id,slug)=>({...outside[2],id,title:'Dock Foreman '+id.toUpperCase(),publicNameUrl:'https://www.linkedin.com/in/'+slug,publicLinkedinUrl:'https://www.linkedin.com/in/'+slug});
 const pool=D.mergeBuyerPool([twin('t1','mikkel-one'),twin('t2','mikkel-two')],own,profile);
 assert.equal(pool.filter(person=>person.publicName==='Mikkel Pedholt'||person.name==='Mikkel Pedholt').length,3);
 assert.ok(!pool.find(person=>person.publicNameUrl===url&&person.name==='Mikkel Pedholt').publicLinkedinUrl);
});
test('the four are purchasing, the two leaders and one more; the technical head is among the ten',()=>{
 const own=read(page),pool=D.mergeBuyerPool(outside,own,profile),company={...candidate(),buyerDiscovery:{companyContacts:own}};
 const shortlist=D.rankedBuyerShortlist(pool,profile,company),four=shortlist.priorityIds.map(id=>shortlist.people.find(person=>person.id===id).name);
 for(const name of ['Niels B. Aagesen','Mads Møller Birk','Kaja Elmsted Birk'])assert.ok(four.includes(name),name+' missing in '+four);
 assert.equal(shortlist.people.length,10);
 assert.ok(named(shortlist.people,'Jon Lomberg'),'CTO cut behind project managers');
});
test('a people site that repeats the title does not replace the company\'s own page as the source of the name',()=>{
 const own=read(page),card=named(own,'Kaja Elmsted Birk'),listing={...card,id:'p1',companyContactSource:'public_identity',publicNameUrl:'https://aaa-people.example/person/kaja',publicEmail:'',publicEmailUrl:'',publicPhone:'',publicPhoneUrl:''};
 for(const [first,second] of [[own,[listing]],[[listing],own]]){
  const person=named(D.mergeBuyerPool(first,second,profile),'Kaja Elmsted Birk');
  assert.deepEqual([person.publicNameUrl,person.companyContactSource,person.publicEmail],[url,'official_staff','keb@nordyard.example']);
 }
});
