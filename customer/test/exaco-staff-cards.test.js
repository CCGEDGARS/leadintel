const test=require('node:test'),assert=require('node:assert/strict');
const D=require('../discovery-engine.js'),fixture=require('./fixtures/exaco-staff-pages.cjs');

// Benchmark docs/benchmarks/exaco-com-2026-11-30.md. The live run on 30 November 2026 saved
// "Our Staff | General Manager", "Kim Cook | Meet the Founders" and "About Exaco | As the founder of ..."
// and lost Andrew Cook: a role heading above the first card made every later card read the line above it.
test('exaco.com staff page yields the named managers and founders with their own roles',()=>{
 const people=D.discoverCompanyContacts(fixture.rows,fixture.candidate,[]).map(p=>[p.name,p.title]);
 assert.deepEqual(people,[['Scott Richey','General Manager'],['Kim Cook','Founder'],['Andrew Cook','Founder']]);
});

test('section headings and prose are never saved as people or roles',()=>{
 const names=D.officialCompanyContactInventory(fixture.rows,fixture.candidate).contacts.map(p=>p.name);
 for(const bad of ['Our Staff','About Exaco','Meet the Founders','Jodie Marketing','Common Areas'])assert.ok(!names.includes(bad),bad);
});

test('a page whose roles all stand above the names keeps reading the line above',()=>{
 const markdown='## Leadership\n\nChief Executive Officer\n\n#### Anna Berg\n\nChief Financial Officer\n\n#### Johan Lind\n\nHead of Procurement\n\n#### Eva Holm\n\n## Contact\n';
 const rows=[{url:'https://example-steel.se/team/',markdown,sourceRead:true,title:'Team'}];
 const people=D.officialCompanyContactInventory(rows,{company:'Example Steel',domain:'example-steel.se'}).contacts.map(p=>[p.name,p.title]);
 assert.deepEqual(people,[['Anna Berg','Chief Executive Officer'],['Johan Lind','Chief Financial Officer'],['Eva Holm','Head of Procurement']]);
});

// Apollo Free returns first names with masked surnames. They must join the website's full names, in either order,
// and Apollo's "Past President" must replace the website's "Founder" so the former role is not a current buyer.
test('masked Apollo identities merge with official full names and keep a former role',()=>{
 const candidate={company:'EXACO',domain:'exaco.com',website:'https://exaco.com/'};
 const apollo=D.traceIdentityBuyers({people:[
  {id:'a1',name:'Scott',last_name_obfuscated:'Ri***y',title:'General Manager',organization_name:'Exaco'},
  {id:'a2',name:'Kim',last_name_obfuscated:'Co***k',title:'Past President',organization_name:'Exaco'}]},candidate,{collectAllCompanyContacts:true}).people;
 const site=D.discoverCompanyContacts(fixture.rows,fixture.candidate,[]);
 for(const pool of [D.mergeBuyerPool(site,apollo,{}),D.mergeBuyerPool(apollo,site,{})]){
  assert.deepEqual(pool.map(p=>[p.name,p.title,p.identityStatus]),[['Scott Richey','General Manager','confirmed'],['Kim Cook','Past President','confirmed'],['Andrew Cook','Founder','confirmed']]);
  assert.ok(!pool.some(p=>/\*/.test(p.name)));
 }
 const kim=D.mergeBuyerPool(site,apollo,{}).find(p=>p.name==='Kim Cook');
 assert.equal(D.qualifyBuyer(kim,{buyerRoles:['General Manager']},candidate).eligible,false);
});

test('a masked identity with two possible full names is not merged',()=>{
 const pool=D.mergeBuyerPool([
  {id:'w1',name:'Kim Cook',publicName:'Kim Cook',title:'Founder',organization:'EXACO',identityStatus:'confirmed',publicNameUrl:'https://exaco.com/staff/'},
  {id:'w2',name:'Kim Crook',publicName:'Kim Crook',title:'Buyer',organization:'EXACO',identityStatus:'confirmed',publicNameUrl:'https://exaco.com/staff/'}],
  [{id:'a2',name:'Kim',firstName:'Kim',surnameMask:'c***k',title:'Past President',organization:'Exaco',identityStatus:'pending',identitySource:'apollo'}],{});
 assert.deepEqual(pool.filter(p=>p.identityStatus==='confirmed').map(p=>[p.name,p.title]),[['Kim Cook','Founder'],['Kim Crook','Buyer']]);
});
