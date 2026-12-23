import test from 'node:test';
import assert from 'node:assert/strict';
import {routeKind} from '../src/scout-recovery.js';
import {directoryRoutes} from '../src/scout-directory.js';
import {publishedDirectoryLinks} from '../src/website-contact-staff.js';
// The backend readers accept the same staff-page and contact-page words as the customer card reader
// (customer/discovery-engine.js LOCAL_STAFF_PAGE_WORDS). Before 23 Dec 2026 each had its own list.
test('recovery routes: Polish, French, Baltic and Finnish staff and contact pages get a kind',()=>{
  for(const path of ['o-nas/zespol/','notre-equipe/','par-mums/komanda','apie-mus/darbuotojai/','ettevottest/meeskond','yritys/henkilokunta','om-oss/medarbeidere'])assert.equal(routeKind('https://firma.example/'+path),'staff',path);
  for(const path of ['kontaktai/','kontakti','kontaktid/','ota-yhteytta','contactez-nous'])assert.equal(routeKind('https://firma.example/'+path),'contact',path);
  for(const path of ['kontakt/presse/','teamwork/','produkter/staffeli','team/anna-eksempel'])assert.notEqual(routeKind('https://firma.example/'+path),'staff',path);
  assert.equal(routeKind('https://firma.example/kontakt/presse/'),'');
});
test('published directory links: local staff pages are followed, staff before contact',()=>{
  const home={url:'https://firma.example/',markdown:'[Kontaktai](/kontaktai/) [Komanda](/apie-mus/darbuotojai/) [Zespół](/o-nas/zesp%C3%B3%C5%82/) [Produktai](/produktai/)'};
  assert.deepEqual(publishedDirectoryLinks(home,'firma.example'),['https://firma.example/apie-mus/darbuotojai/','https://firma.example/o-nas/zesp%C3%B3%C5%82/','https://firma.example/kontaktai/']);
});
test('Scout directory routes: local staff and contact pages are kept, other pages are not',()=>{
  const page={url:'https://firma.example/',links:['https://firma.example/o-nas/zespol/','https://firma.example/kontaktai/','https://firma.example/yritys/henkilokunta','https://firma.example/produkty/','https://firma.example/teamwork/']};
  const routes=directoryRoutes(page,()=>true);
  for(const path of ['o-nas/zespol/','kontaktai/','yritys/henkilokunta'])assert.ok(routes.includes('https://firma.example/'+path),path+' '+JSON.stringify(routes));
  for(const path of ['produkty/','teamwork/'])assert.ok(!routes.includes('https://firma.example/'+path),path);
});
