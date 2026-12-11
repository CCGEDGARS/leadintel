import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {websiteOfficialStaff,officialStaffRoster,publishedDirectoryLinks} from '../src/website-contact-staff.js';
import {managementShortlist} from '../src/website-management.js';

// Three Danish contractor staff pages from Ercon's Denmark target list, read with
// Firecrawl on 9 Dec 2026 and saved unchanged. Before this fix the shared Step 2 /
// Step 5 staff reader dropped the purchasing manager and estimators, invented
// "Direktion Anders Bech"-style people from department headings, erased every
// published phone, attached 0 of 30 published emails on two of the sites and
// read an empty roster on all three.
const D=globalThis.LeadIntelDiscovery;
const sites={
 vesti:{file:'vesti-olsen.dk-kontakt.md',company:'Vesti Olsen A/S',domain:'vesti-olsen.dk',url:'https://www.vesti-olsen.dk/kontakt/'},
 kajbech:{file:'kajbech.dk-kontakt.md',company:'Kaj Bech A/S',domain:'kajbech.dk',url:'https://kajbech.dk/kontakt/'},
 cph:{file:'cphsteel.dk-kontakt-os.md',company:'CPH Steel A/S',domain:'cphsteel.dk',url:'https://cphsteel.dk/kontakt-os/'}
};
function read(site){
 const markdown=fs.readFileSync(new URL('./fixtures/danish-staff/'+site.file,import.meta.url),'utf8').replace(/^<!--.*-->\n/,'');
 const page={url:site.url,markdown,sourceRead:true,extractedAt:new Date().toISOString(),metadata:{sourceURL:site.url}};
 const input={company:site.company,domain:site.domain};
 const people=D.mergeBuyerPool([],websiteOfficialStaff(page,input),{});
 const candidate={...input,people,buyerDiscovery:{pool:people}};
 const byName=new Map(people.map(p=>[(p.publicName||p.name),p]));
 const contact=name=>D.confirmedBuyerContactData(candidate,byName.get(name));
 const digits=value=>String(value||'').replace(/\D/g,'').replace(/^45(?=\d{8}$)/,'');
 return {page,input,people,byName,contact,digits,
  roster:officialStaffRoster([page],input,[],people),
  shortlist:managementShortlist(people.map(p=>({...p,identityOrigin:'official'})),10).map(p=>p.publicName||p.name)};
}

test('Kaj Bech: the purchasing manager and estimators are read, ranked first, with their published email and phone',()=>{
 const r=read(sites.kajbech);
 assert.ok(r.byName.has('Karsten Vejsgård'),'Indkøbsleder dropped');
 assert.deepEqual(r.shortlist.slice(0,3),['Karsten Vejsgård','Per Lauridsen','Rasmus Svarre Rasmussen']);
 for(const name of ['Anders Bech','Peter Elberg Bech','Niels Kruse'])assert.ok(r.shortlist.includes(name),name);
 assert.equal(r.contact('Karsten Vejsgård').email,'kav@kajbech.dk');
 assert.equal(r.digits(r.contact('Karsten Vejsgård').phone),'23682119');
 assert.equal(r.digits(r.contact('Peter Elberg Bech').phone),'53807015');
 assert.equal(r.people.length,12);
});

test('department headings never become part of a name',()=>{
 for(const site of Object.values(sites)){
  const names=read(site).people.map(p=>p.publicName||p.name);
  assert.deepEqual(names.filter(name=>/^(?:Direktion|Direktionen|Anlæg|Byggeri|Indkøb|Teamet|Forsyning)\s/.test(name)),[],site.domain);
  assert.equal(new Set(names).size,names.length,site.domain+' duplicates');
 }
});

test('Vesti Olsen: linked name cards keep clean titles, every published email and phone',()=>{
 const r=read(sites.vesti);
 assert.deepEqual(r.people.filter(p=>/[\[\]\\]/.test(p.title)).map(p=>p.title),[]);
 assert.equal(r.byName.get('Lars Vesti Olsen').title,'Salgschef · Tilbudsberegner');
 assert.ok(r.byName.has('Jan Knudsen'),'Beregner dropped');
 const expected={'Christian Vesti Olsen':['christian@vesti-olsen.dk','21665767'],'Ronni Desauv Pedersen':['rp@vesti-olsen.dk','23833442'],'Claus Bruun':['clb@vesti-olsen.dk','23418658'],'Thomas Hertz Martinsen':['thm@vesti-olsen.dk','20349532'],'Stine Greve':['sg@vesti-olsen.dk','20253957']};
 for(const [name,[email,phone]] of Object.entries(expected)){
  assert.equal(r.contact(name).email,email,name);
  assert.equal(r.digits(r.contact(name).phone),phone,name);
 }
 for(const name of ['Jan Knudsen','Lars Vesti Olsen','Christian Vesti Olsen','Ronni Desauv Pedersen','Claus Bruun'])assert.ok(r.shortlist.includes(name),name);
 assert.equal(r.roster.length,16);
});

test('CPH Steel: initials addresses behind "Send en mail" links are attached to their own card',()=>{
 const r=read(sites.cph);
 const expected={'Morten Rosenberg':'mr@cphsteel.dk','Jens Buch Mikkelsen':'jbm@cphsteel.dk','Tom Larsen':'tl@cphsteel.dk','Lasse Hovmand':'lho@cphsteel.dk','Phillip Duong':'pd@cphsteel.dk','Simon Esbjerg':'esbjerg@cphsteel.dk'};
 for(const [name,email] of Object.entries(expected))assert.equal(r.contact(name).email,email,name);
 assert.equal(r.shortlist[0],'Tom Larsen');
 assert.equal(r.people.length,14);
 assert.equal(r.roster.length,14);
 assert.ok(!r.roster.some(p=>/Kontaktdata|CPH Steel/.test(p.name+' '+p.title)),'address heading read as a person');
});

// Found live on kajbech.dk, 10 Dec 2026: the homepage links /kontakt/ and nothing that looks
// like a staff page, so the reader never reached the staff cards the site does publish.
test('a homepage that links only its kontakt page still yields a directory candidate, staff links first',()=>{
 const home={url:'https://kajbech.dk/',markdown:'',links:['https://kajbech.dk/ydelser/','https://kajbech.dk/kontakt/','tel:+45 96 10 44 00','https://kajbech.dk/om-kaj-bech/']};
 assert.deepEqual(publishedDirectoryLinks(home,'kajbech.dk'),['https://kajbech.dk/kontakt/']);
 const both={url:'https://firma.example/',markdown:'',links:['https://firma.example/kontakt/','https://firma.example/medarbejdere/']};
 assert.deepEqual(publishedDirectoryLinks(both,'firma.example'),['https://firma.example/medarbejdere/','https://firma.example/kontakt/']);
});

test('a contact page without staff cards gives no roster',()=>{
 const page={url:'https://firma.example/kontakt',sourceRead:true,markdown:'# Kontakt\n\n#### Kontaktdata\n\nFirma A/S\n\nVej 1\n\n[+45 1234 5678](tel:+4512345678)\n\n[info@firma.example](mailto:info@firma.example)'};
 const input={company:'Firma A/S',domain:'firma.example'};
 assert.deepEqual(officialStaffRoster([page],input,[],websiteOfficialStaff(page,input)),[]);
});

// Found live on cphsteel.dk/kontakt-os, 11 Dec 2026: the page also carries a "Medarbejdere" heading, so it counts as a
// staff directory, and the "Kontaktdata" address heading over "CPH Steel A/S" was saved as roster person 15 of 14.
test('a company legal name under a heading never becomes a roster person, even on a staff directory page',()=>{
 const page={url:'https://firma.example/kontakt',sourceRead:true,markdown:'# Kontakt\n\n#### Kontaktdata\n\nFirma A/S\n\nVej 1\n\n## Medarbejdere\n\n### Morten Rosenberg\nDirektør\n[mr@firma.example](mailto:mr@firma.example)\n\n### Tom Larsen\nTilbudsansvarlig\n[tl@firma.example](mailto:tl@firma.example)'};
 const input={company:'Firma A/S',domain:'firma.example'};
 const roster=officialStaffRoster([page],input,[],websiteOfficialStaff(page,input));
 assert.ok(!roster.some(p=>/Kontaktdata|Firma A\/S/.test(p.name+' '+p.title)),'address heading read as a person');
 assert.ok(['Morten Rosenberg','Tom Larsen'].every(name=>roster.some(p=>p.name===name)));
});

// Found live on vesti-olsen.dk, 10 Dec 2026: the homepage's "## VI BYGGER I HELE LANDET" heading and the
// sentence under it ("... har gode kompetencer indenfor erhvervsbyggeri og projektering.") were saved as a
// person in the top 10. A Nordic role word inside a sentence is not a staff role.
test('a homepage heading over a sentence that contains a Nordic role word is not a person',()=>{
 const markdown='# Erhvervsbyggeri\n\n## VI BYGGER I HELE LANDET\n\nVi har mere end 40 års erfaring indenfor erhvervsbyggeri i hoved- og totalentreprise og beskæftiger i dag omkring 20 medarbejdere, som sammen med vores samarbejdspartnere, har gode kompetencer indenfor erhvervsbyggeri og projektering.\n\n[Kontakt os](https://www.vesti-olsen.dk/kontakt/)\n';
 const page={url:'https://www.vesti-olsen.dk/',markdown,sourceRead:true,extractedAt:new Date().toISOString()};
 const input={company:'Vesti Olsen',domain:'vesti-olsen.dk'};
 assert.deepEqual(websiteOfficialStaff(page,input).map(p=>p.name),[]);
 assert.deepEqual(D.officialCompanyContactInventory([page],input).contacts.map(p=>p.name),[]);
});
