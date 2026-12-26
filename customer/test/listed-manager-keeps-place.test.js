const {test}=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// 26 Dec 2026, a contractor's run live: the managing director stood first after 17 seconds and tenth at the end, because a
// directory of board seats listed one more company; the production director lost the place to one failed search of five.
const now=()=>new Date().toISOString(),company='Prøvebyg A/S',domain='proevebyg.dk',page='https://proevebyg.dk/kontakt/',profile={decisionMakers:'Executive leadership; Procurement Director; Operations Director; Production Manager'};
const person=(name,title,email,status='complete')=>({id:email,name,publicName:name,title,organization:company,publicNameUrl:page,companyContactSource:'official_staff',identityStatus:'confirmed',nameVerification:'confirmed',publicEmail:email+'@'+domain,publicEmailUrl:page,emailResearch:{status,searches:5,failed:status==='complete'?0:1,checkedAt:now()}});
const people=()=>[person('Tage Testmand','Administrerende direktør','tt'),person('Per Prøvesen','Produktionsdirektør','pp','partial'),person('Mads Modelsen','Tilbudschef','mm'),person('Ida Fiktiva','Afdelingschef, entrepriser','if'),person('Ole Opdigt','Afdelingschef, entrepriser','oo'),person('Carl Kulisse','Controller, indkøb og lærlingeansvarlig','ck')];
const candidate=list=>({company,domain,market:'Denmark',people:list||people()});
const own={url:page,sourceRead:true,extractedAt:now(),markdown:'# Direktionen\n\nAdministrerende direktør **Tage Testmand** tt@proevebyg.dk'};
const seat=(markdown,more={})=>({url:'https://board-seats.example/insider/1',sourceRead:true,extractedAt:now(),markdown,...more});
const assess=(rows,c=candidate())=>D.assessBuyerAgent(c,rows).people[0];
test('a manager the company lists keeps the place among the four when one web search failed',()=>{
 const ranked=D.rankedBuyerShortlist(people(),profile,candidate());
 assert.deepEqual(ranked.priorityIds.slice(0,2),['tt','pp']);assert.ok(ranked.priorityIds.includes('ck'));
 assert.ok(!ranked.recommendedIds.includes('pp'),'An unfinished check still gives no recommendation');
});
test('a manager only another website names still waits for the finished check',()=>{
 const list=people();Object.assign(list[1],{companyContactSource:'public_identity',publicNameUrl:'https://news.example/item',publicEmail:'',publicEmailUrl:''});
 assert.ok(!D.rankedBuyerShortlist(list,profile,candidate(list)).priorityIds.includes('pp'));
});
test('a list of board seats that also names this company is no change of employer',()=>{
 const row=seat('**Tage Testmand** currently works at A, as Director from 2023 and Prøvebyg A, as Director & Production Director.');
 assert.notEqual(assess([row]).identity,'conflict');assert.equal(assess([row,own]).identity,'supported');
});
test('an undated line about a holding company does not outweigh the company\'s own staff page',()=>{
 const row=seat('Tage Testmand currently works at Testmand Holding ApS as Director.');
 assert.equal(assess([row,own]).identity,'supported');assert.equal(assess([row]).identity,'conflict');
});
test('a dated report, the own profile and a similar company name still count as another employer',()=>{
 const line='Tage Testmand currently works at Andet Firma as Director.';
 assert.equal(assess([own,seat(line,{publishedDate:now().slice(0,10),date:now().slice(0,10)})]).identity,'conflict');
 const c=candidate();c.people[0].publicLinkedinUrl='https://www.linkedin.com/in/tage-testmand-1';
 assert.equal(assess([own,seat(line,{url:'https://www.linkedin.com/in/tage-testmand-1'})],c).identity,'conflict');
 assert.equal(assess([seat('Tage Testmand currently works at Prøvebyg Marine as Director.')]).identity,'conflict');
});
