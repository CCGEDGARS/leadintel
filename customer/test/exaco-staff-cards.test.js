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
  assert.deepEqual(pool.map(p=>[p.name,p.title,p.identityStatus]).sort(),[['Andrew Cook','Founder','confirmed'],['Kim Cook','Past President','confirmed'],['Scott Richey','General Manager','confirmed']]);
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

test('a former directory title survives later merges of the same website card',()=>{
 const candidate={company:'EXACO',domain:'exaco.com',website:'https://exaco.com/'};
 const apollo=D.traceIdentityBuyers({people:[{id:'a2',name:'Kim',last_name_obfuscated:'Co***k',title:'Past President',organization_name:'Exaco'}]},candidate,{collectAllCompanyContacts:true}).people;
 const site=()=>D.discoverCompanyContacts(fixture.rows,fixture.candidate,[]);
 let pool=D.mergeBuyerPool(site(),apollo,{});pool=D.mergeBuyerPool(pool,site(),{});pool=D.mergeBuyerPool(D.mergeBuyerPool([],pool,{}),site(),{});
 assert.equal(pool.find(p=>p.name==='Kim Cook').title,'Past President');
});

// Live run 30 Nov 2026: a product page title on exaco.com became "Graf Rain Barrels · Water Harvesting Products and Accessories".
test('a page-title identity without any job word is not a person',()=>{
 const base={companyContactSource:'public_identity',organization:'EXACO',publicNameUrl:'http://www.exaco.com/rain-barrels-graf.php',identityStatus:'confirmed'};
 const pool=D.mergeBuyerPool([],[{...base,id:'p1',name:'Graf Rain Barrels',publicName:'Graf Rain Barrels',title:'Water Harvesting Products and Accessories'},
  {...base,id:'p2',name:'Jane Holm',publicName:'Jane Holm',title:'Head of Procurement'},
  {...base,id:'p3',name:'Ola Berg',publicName:'Ola Berg',title:'Indkøbschef'}],{});
 assert.deepEqual(pool.map(p=>p.name),['Jane Holm','Ola Berg']);
});

// 24 Dec 2026: Danish, German and other titles written as one word were "no job", so people found on public pages were dropped.
test('a job written as one word counts as a job for a person found on a public page',()=>{
 const base={companyContactSource:'public_identity',organization:'Fjordhal A/S',publicNameUrl:'https://directory.example/person',identityStatus:'confirmed'};
 const titles=['Produktionschef','Produktionsdirektør','Produktionsleder','Driftschef','Værkfører','Fabrikschef','Afdelingschef','Entreprisechef','Produktionsleiter','Betriebsleiter','Strategischer Einkäufer','Fertigungsleiter','Platschef','Innkjøpssjef','Driftssjef','Hankintapäällikkö','Inkoper','Kupiec','Medejer'];
 for(const title of titles)assert.equal(D.mergeBuyerPool([],[{...base,id:'p',name:'Mads Holm',publicName:'Mads Holm',title}],{}).length,1,title);
 // The same list the ranking is checked against, so a new word cannot be known in one place and unknown here.
 const library=JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname,'../../docs/word-library/cases.json'),'utf8')).cases.filter(row=>row.kind==='title'&&row.status==='live'&&/^(?:Procurement|Operations|Project)$/.test(row.expect));
 assert.ok(library.length>5);
 const lost=library.flatMap(row=>row.examples.map(title=>[title,row.readFrom==='directory'?'directory':'public_identity'])).filter(([title,companyContactSource])=>!D.mergeBuyerPool([],[{...base,companyContactSource,id:'p',name:'Mads Holm',publicName:'Mads Holm',title}],{}).length);
 assert.deepEqual(lost,[]);
 for(const title of ['Water Harvesting Products and Accessories','Steel Halls and Roofs','Our projects 2026','Kontakt','YouTube Disclaimer','Shopping'])assert.equal(D.mergeBuyerPool([],[{...base,id:'p',name:'Mads Holm',publicName:'Mads Holm',title}],{}).length,0,title);
});

test('public result excerpts that name the job at the company in a sentence are read',()=>{
 const profile={decisionMakers:'Executive leadership; Procurement Manager; Production Manager',companyDomain:'fjordhal.dk'};
 const read=row=>D.tracePublicBuyers([row],'Fjordhal',profile).people.map(p=>[p.name,p.title]);
 assert.deepEqual(read({url:'https://dk.linkedin.com/in/mads-holm-1',title:'Mads Holm - Fjordhal',description:'Mads Holm. Produktionschef ved Fjordhal ApS. Fjordhal Eksempel College. Aarhus, Danmark.'}),[['Mads Holm','Produktionschef']]);
 assert.deepEqual(read({url:'https://directory.example/mads-holm',title:'Mads Holm Email & Phone Number | Fjordhal A ...',description:'Mads Holm, based in Roskilde, DK, is currently a Produktionschef at Fjordhal A/S. Mads Holm brings experience from previous roles at Gravmand.'}),[['Mads Holm','Produktionschef']]);
 assert.deepEqual(read({url:'https://dk.linkedin.com/in/mads-holm-1',title:'Mads Holm - Fjordhal',description:'Mads Holm. Tidligere produktionschef ved Fjordhal ApS. Aarhus, Danmark.'}),[],'a former job');
 assert.deepEqual(read({url:'https://dk.linkedin.com/in/mads-holm-1',title:'Mads Holm - Andet Firma',description:'Mads Holm. Produktionschef ved Fjordhal Montage ApS. Aarhus, Danmark.'}),[],'another company');
});

test('one plain question names purchasing and production in the local language, and only when nobody there is known',()=>{
 const profile={decisionMakers:'Executive leadership; Procurement Director; Operations Director; Production Manager; Procurement Manager'};
 const query=(market,people=[],own=profile)=>D.missingBuyerQuery({company:'Fjordhal A/S',market,people},own);
 assert.match(query('Denmark'),/^"Fjordhal" .*Indkøbschef.* OR .*Produktionschef/);
 assert.match(query('Germany'),/^"Fjordhal" .*Einkaufsleiter.* OR .*Produktionsleiter/);
 assert.match(query('Denmark',[{title:'Direktør'}]),/Indkøbschef/);
 assert.equal(query('Denmark',[{title:'Produktionschef'}]),'');
 assert.equal(query('Denmark',[],{decisionMakers:'General Counsel; CFO'}),'','a seller who asks for lawyers gets no factory question');
});

// Live run on 35acadc: a LinkedIn search row for "Exaco Sp. z o.o." still entered through the indexed-contacts path.
test('indexed profiles that name the brand with another legal form than the official pages are namesakes',()=>{
 const official={url:'https://exaco.com/contact-us/',sourceRead:true,markdown:'EXACO Trading Co. 16001 Impact Way, Pflugerville'};
 const polish={url:'https://www.linkedin.com/in/andrzej-tabara-7870843',title:'Andrzej Tabara - Chief Operating Officer - EXACO | LinkedIn',description:'**Andrzej Tabara** **Chief Operating Officer & Board Member at Exaco Sp. z o.o.**'};
 const scott={url:'https://www.linkedin.com/in/scott-richey-47766417',title:'Scott Richey - General Manager - EXACO | LinkedIn',description:'General Manager at EXACO. Pflugerville, Texas'};
 const profile={companyDomain:'exaco.com',collectAllCompanyContacts:true,includeIndexedCompanyContacts:true};
 assert.deepEqual(D.tracePublicBuyers([official,polish,scott],'EXACO',profile).people.map(p=>p.name),['Scott Richey']);
 assert.deepEqual(D.tracePublicBuyers([polish,scott],'EXACO',profile).people.map(p=>p.name),['Andrzej Tabara','Scott Richey'],'unchanged without official pages');
 assert.equal(D.mergeBuyerPool([],[{companyContactSource:'public_identity',id:'x',name:'Ann Lee',publicName:'Ann Lee',title:'**Ann Lee** **COO**',organization:'X',publicLinkedinUrl:'https://www.linkedin.com/in/ann-lee-1'}],{}).length,0);
});

// Live run on 35acadc: Scott Richey was held for review because the new owner's team page says
// "General Manager, Exaco" while exaco.com says "General Manager". A trailing employer phrase is not a different role.
test('a title that only appends the target employer is not a dossier role conflict',()=>{
 const C=require('../company-dossier.js');
 const pass=(provider,title,src)=>({provider,webSearch:true,status:'complete',facts:[],channels:[],sources:[src],people:[{name:'Scott Richey',title,status:'current',sourceUrl:src,quote:'Scott Richey '+title,date:''}]});
 const context={company:'EXACO',domain:'exaco.com'};
 assert.equal(C.reconcile([pass('openai','General Manager','https://exaco.com/meet-our-staff/'),pass('perplexity','General Manager, Exaco','https://northparkgroup.com/team/')],context).conflicts.length,0);
 assert.equal(C.reconcile([pass('openai','General Manager','https://exaco.com/meet-our-staff/'),pass('perplexity','General Manager at EXACO Trading Co.','https://northparkgroup.com/team/')],context).conflicts.length,0);
 assert.equal(C.reconcile([pass('openai','General Manager','https://exaco.com/meet-our-staff/'),pass('perplexity','Chief Financial Officer','https://northparkgroup.com/team/')],context).conflicts.length,1);
});

// Live run on 71e47dc: the reused saved dossier still carried the old Scott Richey conflict, so the hold stayed.
test('a saved employer-suffix conflict is obsolete and no longer holds the buyer',()=>{
 const C=require('../company-dossier.js');
 const company={company:'EXACO',domain:'exaco.com'},name='Scott Richey';
 const passes=[['openai','General Manager','https://exaco.com/meet-our-staff/'],['perplexity','General Manager, Exaco','https://northparkgroup.com/team/']].map(([provider,title,sourceUrl])=>{
  const quote=name+' is '+title+' at EXACO.';
  return C.validatePass({provider,webSearch:true,people:[{name,title,status:'current',sourceUrl,quote}]},[{url:sourceUrl,text:quote}],company);
 });
 const dossier=C.reconcile(passes,company);
 dossier.conflicts=[{name,reason:'Different role or employment status in source-backed research',sources:['https://exaco.com/meet-our-staff/','https://northparkgroup.com/team/'],titles:['General Manager','General Manager, Exaco']}];
 const saved=C.safe(JSON.parse(JSON.stringify(dossier)),company.domain);
 assert.equal(C.holdReason({name},saved),'');
 assert.equal(C.resolveBuyerRoleHold({name,title:'General Manager',opportunityScope:{status:'review_required',reason:'Dossier role conflict requires review'}},saved).opportunityScope,null);
});
