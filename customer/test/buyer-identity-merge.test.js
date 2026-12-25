const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');

// Live, 26 Nov 2026 (a Danish steel company): one CEO was shown seven times. The register ("Administrerende direktør"),
// a LinkedIn headline on dk.linkedin.com ("CEO"), the same profile on www.linkedin.com and the official About page in
// two languages ("CEO") stayed separate: a country host made one profile two identities, the Danish and English
// executive titles were not read as one role, and each further record matched two earlier ones and became another.
// Invented people and company.
const organization='Fjord Staal A/S';
const person=(id,title,extra={})=>({id,name:'Rasmus Dal',publicName:'Rasmus Dal',title,organization,...extra});

test('one LinkedIn profile on a country host and on www is one person',()=>{
 const merged=D.mergeBuyerPool([person('a','CEO',{publicLinkedinUrl:'https://dk.linkedin.com/in/rasmus-dal-1'})],[person('b','CEO',{publicLinkedinUrl:'https://www.linkedin.com/in/Rasmus-Dal-1'})],{});
 assert.equal(merged.length,1,JSON.stringify(merged.map(p=>[p.id,p.publicLinkedinUrl])));
});

test('the register, a profile headline and the official page in two languages make one CEO',()=>{
 const records=[
  person('linkedin-dk','CEO',{publicLinkedinUrl:'https://dk.linkedin.com/in/rasmus-dal-1',companyContactSource:'public_identity'}),
  person('registry-1','Administrerende direktør',{publicLinkedinUrl:'https://www.linkedin.com/in/rasmus-dal-1',companyContactSource:'registry'}),
  person('official-da','CEO',{publicNameUrl:'https://fjord-staal.example/om-os/',companyContactSource:'official_staff'}),
  person('official-da','CEO',{publicNameUrl:'https://fjord-staal.example/om-os/',companyContactSource:'official_staff'}),
  person('registry-1','CEO',{publicNameUrl:'https://fjord-staal.example/en/about-us/',companyContactSource:'official_staff'})
 ];
 const merged=D.mergeBuyerPool([],records,{});
 assert.equal(merged.length,1,JSON.stringify(merged.map(p=>[p.id,p.title])));
});

test('namesakes in two different roles that do not lead the company stay two people',()=>{
 const merged=D.mergeBuyerPool([],[{id:'w',name:'Peter Holm',publicName:'Peter Holm',title:'Lagermedarbejder',organization},{id:'p',name:'Peter Holm',publicName:'Peter Holm',title:'Projektleder',organization}],{});
 assert.equal(merged.length,2);
});

test('two different LinkedIn profiles with one name stay two people',()=>{
 const merged=D.mergeBuyerPool([],[person('x','CEO',{publicLinkedinUrl:'https://www.linkedin.com/in/rasmus-dal-1'}),person('y','CEO',{publicLinkedinUrl:'https://www.linkedin.com/in/rasmus-dal-2'})],{});
 assert.equal(merged.length,2);
});

// Live, 26 Nov 2026 (two control companies): one person printed as "Søren V. Andersen" on the contact page and
// "Søren Vestergaard Andersen" in the register, or "Kasper Nohns" on a profile and "Kasper Vedam Nohns" on the
// contact page, was shown twice. Invented people.
const at=(id,name,title,extra={})=>({id,name,publicName:name,title,organization,...extra});
test('a middle initial or a missing middle name is one person in a compatible role',()=>{
 assert.equal(D.mergeBuyerPool([],[at('a','Bent V. Mørk','Direktør - Salg - Adm'),at('b','Bent Vestergaard Mørk','Direktør')],{}).length,1);
 assert.equal(D.mergeBuyerPool([],[at('c','Ivar Nohn','Technical Manager Electronic',{publicLinkedinUrl:'https://www.linkedin.com/in/ivar-nohn-1'}),at('d','Ivar Vedel Nohn','Technical Manager Steering')],{}).length,1);
 assert.equal(D.mergeBuyerPool([],[at('e','Boerge Mørk','Manager / Owner'),at('f','Børge Vestergaard Mørk','Direktør')],{}).length,1,'a transliterated letter (oe = ø) is the same name');
 // Live order: the register's "Direktør" and a profile's "Owner" merge first, then the contact page's variant arrives.
 assert.equal(D.mergeBuyerPool([],[at('o','Bent Vestergaard Mørk','Direktør'),at('p','Bent Vestergaard Mørk','Owner'),at('q','Bent V. Mørk','Direktør - Salg - Adm')],{}).length,1);
});

// Live, 27 Nov 2026 (a control company): a profile headline matched two earlier records of the same person (one with
// the profile, one without) and, being ambiguous, became a third record instead of joining them.
test('a record that matches several records of one person joins them when no two profiles disagree',()=>{
 const merged=D.mergeBuyerPool([],[
  at('registry-1','Bent Vestergaard Mørk','Direktør',{publicLinkedinUrl:'https://www.linkedin.com/in/bent-mork-1'}),
  at('registry-1','Bent Vestergaard Mørk','Direktør'),
  at('headline-1','Bent Vestergaard Mørk','Owner',{publicLinkedinUrl:'https://dk.linkedin.com/in/bent-mork-1'})
 ],{});
 assert.equal(merged.length,1,JSON.stringify(merged.map(p=>[p.id,p.title,p.publicLinkedinUrl])));
 const apart=D.mergeBuyerPool([],[
  at('x','Bent Vestergaard Mørk','Direktør',{publicLinkedinUrl:'https://www.linkedin.com/in/bent-mork-1'}),
  at('y','Bent Vestergaard Mørk','Direktør',{publicLinkedinUrl:'https://www.linkedin.com/in/bent-mork-2'}),
  at('z','Bent Vestergaard Mørk','Direktør')
 ],{});
 assert.ok(apart.length>=2,'two different profiles are not joined through a record without one');
});

test('name variants in unrelated roles, with another first name or another profile stay apart',()=>{
 assert.equal(D.mergeBuyerPool([],[at('g','Bent Mørk','Lagermedarbejder'),at('h','Bent V. Mørk','Salgschef')],{}).length,2);
 assert.equal(D.mergeBuyerPool([],[at('i','Kim Lund','Warehouse Manager'),at('j','Kim L. Lund','Sales Manager')],{}).length,2);
 assert.equal(D.mergeBuyerPool([],[at('k','Bent Mørk','Direktør'),at('l','Jens Mørk','Direktør')],{}).length,2);
 assert.equal(D.mergeBuyerPool([],[at('m','Bent Mørk','Direktør',{publicLinkedinUrl:'https://www.linkedin.com/in/bent-1'}),at('n','Bent V. Mørk','Direktør',{publicLinkedinUrl:'https://www.linkedin.com/in/bent-2'})],{}).length,2);
});

// Live, 27 Nov 2026: a product heading ("SORTING SYSTEM", role "Partnership") was kept and shown as a person.
test('a product or department heading is not a person name',()=>{
 for(const heading of ['SORTING SYSTEM','Conveyor Solutions','Service Department','Automation Equipment'])assert.equal(D.hasFullBuyerName(heading),false,heading);
 for(const name of ['JENS HANSEN','Bent Vestergaard Mørk','Anna Walsh'])assert.equal(D.hasFullBuyerName(name),true,name);
 assert.equal(D.mergeBuyerPool([],[at('s','SORTING SYSTEM','Partnership'),at('b','Bent Mørk','Direktør')],{}).map(p=>p.name).join(),'Bent Mørk');
});

test('the same name at another company stays another person',()=>{
 const merged=D.mergeBuyerPool([],[person('x','CEO'),{...person('y','CEO'),organization:'Harbour Steel A/S'}],{});
 assert.equal(merged.length,2);
});

// Live, 14 Dec 2026 (CPH Steel, Denmark benchmark rerun): the website staff page listed "Lasse Hovmand"
// (lho@cphsteel.dk, Projektleder) and a LinkedIn profile listed "Lasse Hovmand-Olsen" (same title, no e-mail).
// buyerNameVariant kept them apart because the last surname token differs, so the unmerged LinkedIn copy ate a
// top-10 slot and pushed the real "Jess Andersen" out of the shortlist. A shortened surname that is a leading
// token-subset (prefix) of a double-barrelled one, same first name and employer, is one person. Invented email aside,
// these are the real benchmark records.
const dbl=(id,name,title,extra={})=>({id,name,publicName:name,title,organization:'CPH Steel A/S',...extra});
test('a website short surname and a LinkedIn double-barrelled surname are one person',()=>{
 const merged=D.mergeBuyerPool([],[
  dbl('public-lasse-hovmand','Lasse Hovmand','Projektleder',{publicEmail:'lho@cphsteel.dk',companyContactSource:'official_staff'}),
  dbl('li-lasse-hovmand-olsen','Lasse Hovmand-Olsen','Projektleder',{publicLinkedinUrl:'https://www.linkedin.com/in/lasse-hovmand-olsen-505969215',companyContactSource:'public_identity'})
 ],{});
 assert.equal(merged.length,1,JSON.stringify(merged.map(p=>[p.id,p.name,p.publicEmail,p.publicLinkedinUrl])));
 assert.equal(merged[0].publicEmail,'lho@cphsteel.dk','keeps the website e-mail');
 assert.equal(merged[0].publicLinkedinUrl,'https://www.linkedin.com/in/lasse-hovmand-olsen-505969215','attaches the LinkedIn profile');
});
test('the merge is order-independent',()=>{
 const merged=D.mergeBuyerPool([],[
  dbl('li-lasse-hovmand-olsen','Lasse Hovmand-Olsen','Projektleder',{publicLinkedinUrl:'https://www.linkedin.com/in/lasse-hovmand-olsen-505969215',companyContactSource:'public_identity'}),
  dbl('public-lasse-hovmand','Lasse Hovmand','Projektleder',{publicEmail:'lho@cphsteel.dk',companyContactSource:'official_staff'})
 ],{});
 assert.equal(merged.length,1,JSON.stringify(merged.map(p=>[p.id,p.name])));
});
test('a space-separated double surname is the same prefix case',()=>{
 assert.equal(D.mergeBuyerPool([],[dbl('a','Lasse Hovmand','Projektleder'),dbl('b','Lasse Hovmand Olsen','Projektleder')],{}).length,1);
});
test('a bare tail surname does not merge into a double-barrelled surname',()=>{
 // "Olsen" is not a prefix of "Hovmand-Olsen": a common Danish surname must not swallow a distinct person.
 assert.equal(D.mergeBuyerPool([],[dbl('a','Lasse Olsen','Projektleder'),dbl('b','Lasse Hovmand-Olsen','Projektleder')],{}).length,2);
});
test('a different first name with a prefix surname stays two people',()=>{
 assert.equal(D.mergeBuyerPool([],[dbl('a','Lars Hovmand','Projektleder'),dbl('b','Lasse Hovmand-Olsen','Projektleder')],{}).length,2);
});
test('a prefix surname at another company stays another person',()=>{
 assert.equal(D.mergeBuyerPool([],[dbl('a','Lasse Hovmand','Projektleder'),{...dbl('b','Lasse Hovmand-Olsen','Projektleder'),organization:'Harbour Steel A/S'}],{}).length,2);
});
test('a prefix surname with unrelated, non-leading roles and no shared profile stays two people',()=>{
 assert.equal(D.mergeBuyerPool([],[dbl('a','Lasse Hovmand','Lagermedarbejder'),dbl('b','Lasse Hovmand-Olsen','Montør')],{}).length,2);
});

// Codex P2, 14 Dec 2026: a short "Lasse Hovmand" record is a prefix of BOTH "Lasse Hovmand-Olsen" and
// "Lasse Hovmand-Jensen". If the short name overwrote the fuller one on merge, the second double-barrelled
// surname would then match the short form and collapse two distinct employees into one (and overwrite an e-mail).
// A prefix merge must keep the fuller surname, so the two distinct people stay apart in every order.
const dbl2=(id,name,email)=>({id,name,publicName:name,title:'Projektleder',organization:'CPH Steel A/S',...(email?{publicEmail:email}:{})});
for(const order of [
 ['Lasse Hovmand-Olsen','Lasse Hovmand','Lasse Hovmand-Jensen'],
 ['Lasse Hovmand','Lasse Hovmand-Olsen','Lasse Hovmand-Jensen'],
 ['Lasse Hovmand-Jensen','Lasse Hovmand-Olsen','Lasse Hovmand']
]){
 test('a short prefix name never collapses two distinct double-barrelled people ['+order.join(', ')+']',()=>{
  const merged=D.mergeBuyerPool([],order.map((n,i)=>dbl2('id'+i,n,n.includes('Olsen')?'olsen@cphsteel.dk':n.includes('Jensen')?'jensen@cphsteel.dk':'')),{});
  const emails=merged.map(p=>p.publicEmail).filter(Boolean).sort();
  assert.deepEqual(emails,['jensen@cphsteel.dk','olsen@cphsteel.dk'],'both employees keep their own e-mail: '+JSON.stringify(merged.map(p=>[p.name,p.publicEmail])));
  assert.ok(!merged.some(p=>/olsen/i.test(p.name)&&/jensen/i.test(p.name)),'no record carries both surnames');
 });
}

// Live, 14 Dec 2026 (Nordisk Staal): the CEO read from the Danish and English about pages merged with an
// order-dependent winner. Every Companies/Buyers open merged the copies in a different order, the merged
// identity source flipped between the two URLs, the recomputed qualification basis flipped with it, and the
// workspace saved with no edit on every cycle. The merged identity source must not depend on arrival order.
test('two reads of one person from two language pages merge to the same identity source in either order',()=>{
 const danish=person('web-1','CEO',{publicNameUrl:'https://fjord-staal.example/om-os/',companyContactSource:'official_staff'});
 const english=person('public-en-2','CEO',{publicNameUrl:'https://fjord-staal.example/en/about-us/',companyContactSource:'official_staff'});
 const ab=D.mergeBuyerPool([],[{...danish},{...english}],{});
 const ba=D.mergeBuyerPool([],[{...english},{...danish}],{});
 assert.equal(ab.length,1);assert.equal(ba.length,1);
 assert.equal(ab[0].publicNameUrl,ba[0].publicNameUrl,'the merged identity source flips with arrival order');
 const prevFirst=D.mergeBuyerPool([{...danish,kept:true}],[{...english}],{});
 const prevSecond=D.mergeBuyerPool([{...english,kept:true}],[{...danish}],{});
 assert.equal(prevFirst[0].publicNameUrl,prevSecond[0].publicNameUrl,'a kept pool copy must not flip the winner either');
 assert.equal(prevFirst[0].publicNameUrl,ab[0].publicNameUrl);
});

test('the freshest dated identity evidence wins the merged identity source, with its own date',()=>{
 const stale=person('a','CEO',{publicNameUrl:'https://fjord-staal.example/om-os/',identityEvidenceDate:'2026-11-01T00:00:00.000Z'});
 const fresh=person('b','CEO',{publicNameUrl:'https://fjord-staal.example/en/about-us/',identityEvidenceDate:'2026-12-10T00:00:00.000Z'});
 for(const merged of [D.mergeBuyerPool([],[{...stale},{...fresh}],{}),D.mergeBuyerPool([],[{...fresh},{...stale}],{})]){
  assert.equal(merged.length,1);
  assert.equal(merged[0].publicNameUrl,'https://fjord-staal.example/en/about-us/');
  assert.equal(merged[0].identityEvidenceDate,'2026-12-10T00:00:00.000Z');
 }
});

// CI (step5 Viscaria journey) caught the first tie-break: a plain URL-string tie let a LinkedIn profile
// outrank the official page as the merged identity source, which demoted the buyer out of the priority
// shortlist. An official page beats a social profile host as the identity source, in either order and
// even when the social copy carries a fresher evidence date.
test('the official page beats a social profile host as the merged identity source, in either order',()=>{
 const official=person('a','COO',{publicNameUrl:'https://www.viscaria.example/en/investors/governance/executive-management-team/'});
 const social=person('b','COO',{publicNameUrl:'https://se.linkedin.com/in/charlotte-odenberger-77953760',identityEvidenceDate:'2026-12-10T00:00:00.000Z'});
 for(const merged of [D.mergeBuyerPool([],[{...official},{...social}],{}),D.mergeBuyerPool([],[{...social},{...official}],{})]){
  assert.equal(merged.length,1);
  assert.equal(merged[0].publicNameUrl,'https://www.viscaria.example/en/investors/governance/executive-management-team/');
 }
});

// Live, 24 Dec 2026 (a Danish contractor): the register printed one more given name than the website, so the managing
// director took two of the ten places and the project director was cut. Invented people.
test('the register form with one more middle name is the same managing director',()=>{
 const merged=D.mergeBuyerPool([],[at('site','Bent Vestergaard Mørk','Adm. direktør'),at('register','Bent Vestergaard Juul Mørk','Administrerende direktør')],{});
 assert.deepEqual(merged.map(p=>p.name).length,1);
 assert.equal(D.mergeBuyerPool([],[at('a','Bent V. Mørk','Direktør'),at('b','Bent Juul Vestergaard Mørk','Direktør')],{}).length,1,'an initial stands for a middle name in the longer form');
 assert.equal(D.mergeBuyerPool([],[at('a','Bent Vestergaard Mørk','Direktør'),at('b','Bent Juul Holm Mørk','Direktør')],{}).length,2,'another middle name stays another person');
 assert.equal(D.mergeBuyerPool([],[at('a','Bent Vestergaard Juul Mørk','Salgschef'),at('b','Bent Vestergaard Mørk','Lagermedarbejder')],{}).length,2,'unrelated roles stay apart');
});

test('an invitation heading on an employee page is not a person and leaves a saved list',()=>{
 assert.deepEqual(D.mergeBuyerPool([at('old','Mød Bent','Bent er projektchef og partner i virksomheden.')],[at('b','Bent Mørk','Projektchef')],{}).map(p=>p.name),['Bent Mørk']);
});

// Live, 25 Dec 2026 (a Danish civil contractor): the website printed a middle initial, the register the full middle name
// and LinkedIn the initial without its dot. One director took two of the ten places and was searched for three times.
const named=(id,name,title,extra={})=>({id,name,publicName:name,title,organization,companyContactSource:'official_staff',publicNameUrl:'https://fjord-staal.example/'+id,...extra});
const registered=(id,name)=>named(id,name,'Direktør',{companyContactSource:'registry',publicNameUrl:'https://register.example/1',corporateRoleEvidence:{version:1,sourceKind:'registry',url:'https://register.example/1',company:organization,title:'Direktør',quote:`${organization} · Direktør · ${name}`}});
const names=people=>D.mergeBuyerPool([],people,{}).map(person=>person.publicName).sort();

test('a printed initial, the full middle name and the initial without a dot are one person',()=>{
 const forms=[named('a','Lars K. Holmgaard','Direktør'),registered('b','Lars Kjeldsen Holmgaard'),named('c','Lars K Holmgaard','Direktør')];
 for(const order of [[0,1,2],[2,1,0],[1,0,2],[1,2,0]])assert.equal(names(order.map(at=>forms[at])).length,1,order.join());
 assert.equal(D.mergeBuyerPool(forms.slice(0,2),forms.slice(2),{}).length,1,'also when two forms were saved apart');
});

test('the finance director on the website and in the register is one person with the website’s title, and stays among the buyers',()=>{
 const pool=D.mergeBuyerPool([],[named('a','Lise V. Dal','Økonomidirektør'),registered('b','Lise Vestergaard Dal')],{});
 assert.equal(pool.length,1);assert.equal(pool[0].title,'Økonomidirektør');assert.equal(pool[0].publicName,'Lise V. Dal');
 assert.deepEqual(D.recommendedBuyers(pool,{}).map(person=>person.publicName),['Lise V. Dal']);
 assert.deepEqual(D.recommendedBuyers([named('c','Mette Lund','Økonomidirektør')],{}),[],'without the register the title alone is not company leadership');
});

test('an initial that fits two people, another initial or a missing middle name joins nobody across different jobs',()=>{
 assert.equal(names([named('a','Lars K. Holmgaard','Indkøber'),named('b','Lars Kjeldsen Holmgaard','Projektleder'),named('c','Lars Kragh Holmgaard','Værkfører')]).length,3);
 assert.equal(names([named('a','Lars K. Holmgaard','Indkøber'),named('b','Lars P. Holmgaard','Værkfører')]).length,2);
 assert.equal(names([named('a','Lars Holmgaard','Indkøber'),named('b','Lars Kjeldsen Holmgaard','Værkfører')]).length,2);
 assert.equal(names([named('a','Lars K. Holmgaard','Indkøber'),named('b','Lars Kjeldsen Holmgaard','Værkfører',{organization:'Skovby Tømrer ApS'})]).length,2);
});

test('a senior partner leads the company, a business partner does not',()=>{
 assert.equal(D.recommendedBuyers([named('a','Poul Dal','Senior Partner')],{}).length,1);
 assert.equal(D.recommendedBuyers([named('b','Mette Lund','HR Business Partner')],{}).length,0);
});
