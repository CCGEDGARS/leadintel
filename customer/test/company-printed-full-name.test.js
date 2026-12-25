const test=require('node:test');
const assert=require('node:assert/strict');
const D=require('../discovery-engine.js');

// Live, 25 Dec 2026: LinkedIn shortens two names that the company prints in full with the address beside them. Both
// addresses were on pages the search had read, and both people were shown without one. Names here are invented.
const company='Nordjysk Stål A/S',host='nordjyskstaal.example';
const project=(who,at='/projekt/hal-4/')=>({url:'https://'+host+at,sourceRead:true,extractedAt:new Date().toISOString(),markdown:'| Arkitekt: | Fjord Tegnestue |\n| Projektansvarlig: | '+who+' |\n\n### Nøgletal'});
const mail=(name,local)=>name+' ['+local+'@'+host+'](mailto:'+local+'@'+host+')';
const person=(name,title,more={})=>({id:name,name,publicName:name,title,organization:company,identityStatus:'confirmed',nameVerification:'confirmed',publicLinkedinUrl:'https://www.linkedin.com/in/'+name.toLowerCase().replace(/\W+/g,'-'),...more});
const read=(who,rows)=>{const [p]=D.matchPublicBuyerDetails([who],rows,host,company);return [p.name,p.publicName,p.publicEmail||'',p.title];};

test('a shortened profile name takes the address the company prints beside the full name',()=>{
  assert.deepEqual(read(person('Mikkel Falk','Projektchef'),[project(mail('Mikkel Falk Jensen','mfj'))]),['Mikkel Falk','Mikkel Falk Jensen','mfj@'+host,'Projektchef']);
});

test('a dropped middle name needs the title beside the full name on the company\'s site, or the profile itself',()=>{
  const who=person('Jonas Lund','Afdelingschef'),card=project(mail('Jonas Bay Holt Lund','jbl'));
  assert.equal(read(who,[card])[2],'');
  const news={url:'https://'+host+'/nyheder/ny-leder/',sourceRead:true,markdown:'Vi styrker ledergruppen med Jonas Bay Holt Lund. Jonas indtræder som Afdelingschef.'};
  assert.deepEqual(read(who,[card,news]),['Jonas Lund','Jonas Bay Holt Lund','jbl@'+host,'Afdelingschef']);
  assert.equal(read(who,[card,{url:'https://www.linkedin.com/in/jonas-lund',markdown:'Jonas Lund. Fulde navn: Jonas Bay Holt Lund'}])[2],'jbl@'+host);
  assert.equal(read(who,[card,{url:'https://www.linkedin.com/in/another-lund',markdown:'Jonas Bay Holt Lund'}])[2],'');
});

test('two possible people, another site or an unread page give no address',()=>{
  const who=person('Mikkel Falk','Projektchef'),full=mail('Mikkel Falk Jensen','mfj');
  assert.equal(read(who,[project(full),project(mail('Mikkel Falk Holm','mfh'),'/projekt/bro-2/')])[2],'');
  assert.equal(read(who,[{...project(full),url:'https://andet-firma.example/projekt/'}])[2],'');
  assert.equal(read(who,[{...project(full),sourceRead:false}])[2],'');
  assert.equal(read(who,[project(mail('Mikkel Holm Jensen','mhj'))])[2],'');
  // An address the search already has is kept.
  assert.equal(read(person('Mikkel Falk','Projektchef',{publicEmail:'mf@'+host,publicEmailUrl:'https://'+host+'/kontakt/'}),[project(full)])[2],'mf@'+host);
});

test('initials linked right after the name on the company\'s own page are the person\'s confirmed address',()=>{
  const [p]=D.matchPublicBuyerDetails([person('Rasmus Dalgaard','Afdelingschef')],[project(mail('Rasmus Dalgaard','rkd'))],host,company);
  assert.equal(p.publicEmail,'rkd@'+host);assert.equal(D.acceptedOfficialBuyerEmail({company,domain:host},p),'rkd@'+host);
  const [other]=D.matchPublicBuyerDetails([person('Rasmus Dalgaard','Afdelingschef')],[project('Rasmus Dalgaard, tegninger hos '+mail('Peter Holm','ph'))],host,company);
  assert.equal(other.publicEmail||'','');
});
