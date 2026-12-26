const {test}=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// 26 Dec 2026, a shipyard run live: its contact page calls the former chief executive "Shipbuilder", a forgotten page with
// three names and an old telephone list still say "CEO". The customer was shown the wrong chief executive in place 2.
const base='https://proeveskib.dk',now=new Date().toISOString(),company='Prøveskib A/S',domain='proeveskib.dk';
const card=([name,title,local],n)=>`**${name}**\n\n${title}\n\nMobile [+45 0000 00${10+n}](tel:+45000000${10+n})\n\n[${local}@${domain}](mailto:${local}@${domain})\n`;
const page=(path,cards)=>({url:base+path,sourceRead:true,extractedAt:now,markdown:'# Contact\n\n#### Staff\n\n'+cards.map(card).join('\n')});
const staff=[['Mads Testholm','CEO','mt'],['Karl Prøvesen','COO','kp'],['Tage Gammelby','Shipbuilder','tg'],['Ida Fiktiva','CCO','if'],['Jens Prøvelund','CTO','jp'],['Sofie Eksempel','CFO','se'],['Niels Modelsen','Head of Procurement','nm'],
 ['Lone Attrap','HR Manager','la'],['Per Opdigt','IT Manager','po'],['Finn Skabelon','Maintenance Manager','fs'],['Rie Papmand','Project Manager','rp'],['Ole Kulisse','Project Manager','ok']];
const contact=page('/contact-us/',staff),old=page('/digital/',[['Tage Gammelby','CEO','tg'],['Karl Prøvesen','COO','kp'],['Ida Fiktiva','CCO','if']]);
const candidate=()=>({company,domain,website:base+'/',people:[],buyerDiscovery:{}});
const title=(people,name)=>people.find(person=>person.name===name)?.title;
test('the page that lists the most people decides a title, in whatever order the pages are read',()=>{
 for(const rows of [[contact,old],[old,contact]]){
  const people=D.discoverCompanyContacts(rows,candidate(),[]);
  assert.equal(title(people,'Tage Gammelby'),'Shipbuilder');assert.equal(title(people,'Mads Testholm'),'CEO');
  assert.equal(title(D.officialCompanyContactInventory(rows,candidate()).contacts,'Tage Gammelby'),'Shipbuilder');
 }
});
test('a page read later does not bring the old title back',()=>{
 for(const [first,second] of [[contact,old],[old,contact]]){
  const people=D.discoverCompanyContacts([second],candidate(),D.discoverCompanyContacts([first],candidate(),[]));
  assert.equal(title(people,'Tage Gammelby'),'Shipbuilder');
 }
});
const buyer=(name,role,url,extra={})=>({id:name,name,publicName:name,title:role,organization:company,publicNameUrl:url,companyContactSource:'official_staff',identityStatus:'confirmed',nameVerification:'confirmed',...extra});
const profile={decisionMakers:'CEO, COO, Head of Procurement'};
const known=()=>({...candidate(),buyerDiscovery:{companyContacts:D.discoverCompanyContacts([contact],candidate(),[])}});
const oldList=base+'/wp-content/uploads/2015/12/Telephone-list.pdf';
test('the buyers show the title the staff page prints today',()=>{
 const people=D.retainBuyerIdentities([buyer('Tage Gammelby','CEO',oldList),buyer('Mads Testholm','Direktør',base+'/contact-us/'),buyer('Niels Modelsen','Head of Procurement',base+'/contact-us/')],profile,known());
 assert.equal(title(people,'Mads Testholm'),'CEO');assert.notEqual(title(people,'Tage Gammelby'),'CEO');
 assert.ok(people.findIndex(p=>p.name==='Mads Testholm')<people.findIndex(p=>p.name==='Tage Gammelby'));
 assert.equal(people.find(p=>p.name==='Mads Testholm').publicNameUrl,base+'/contact-us/');
});
test('a person known only from an old document of a company that lists its staff is not shown',()=>{
 const pool=[buyer('Bent Forhenværk','Project Manager',oldList),buyer('Niels Modelsen','Head of Procurement',base+'/contact-us/')];
 assert.deepEqual(D.retainBuyerIdentities(pool,profile,known()).map(p=>p.name),['Niels Modelsen']);
 // Without a staff page the old document is all there is, and what the customer kept is not touched.
 assert.equal(D.retainBuyerIdentities(pool,profile,candidate()).length,2);
 assert.equal(D.retainBuyerIdentities([{...pool[0],kept:true},pool[1]],profile,known()).length,2);
});
test('two pages of similar size are left as they were',()=>{
 const two=page('/ledelse/',staff.slice(0,8).map(([name,role,local])=>[name,name==='Karl Prøvesen'?'Operations Manager':role,local]));
 assert.equal(title(D.discoverCompanyContacts([contact,two],candidate(),[]),'Karl Prøvesen'),'Operations Manager');
});
