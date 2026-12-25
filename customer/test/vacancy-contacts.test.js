const test=require('node:test');
const assert=require('node:assert/strict');
require('../discovery-engine.js');
const D=globalThis.LeadIntelDiscovery;

// Sentences follow the job adverts of five Danish firms (24 Dec 2026); every name, number and address is invented.
const candidate={company:'Nordjysk Stål A/S',domain:'nordjyskstaal.example'};
const read=(path,markdown)=>D.vacancyContacts([{url:'https://nordjyskstaal.example'+path,markdown,sourceRead:true}],candidate).map(p=>[p.name,p.title,p.publicPhone,p.companyChannels[0]?.value||'']);

test('the manager named in a company\'s own job advert is read with title, number and address',()=>{
  assert.deepEqual(read('/vi-soeger-toemrere/','Spørgsmål til stillingen kan rettes til Driftschef Morten Holm – telefon 2233 4455 eller via mail til [mh@nordjyskstaal.example](mailto:mh@nordjyskstaal.example)\n\nSend din ansøgning til [hr@nordjyskstaal.example](mailto:hr@nordjyskstaal.example)'),[['Morten Holm','Driftschef','2233 4455','mh@nordjyskstaal.example']]);
  assert.deepEqual(read('/stillingsopslag-montoerer','Send din ansøgning. <br>**Vil du vide mere?:**<br>Kontakt Torben Lund, montagechef<br>Tlf.: 22 33 44 55 eller 22 33 44 66 mellem kl. 07.00 og 16.00'),[['Torben Lund','Montagechef','22 33 44 55','']]);
  assert.deepEqual(read('/karriere/tilbudsleder/','Har du spørgsmål, er du velkommen til at kontakte:\n\n**Anders Emil Dahl**\n\nTeknisk chef, Nordjysk Stål\n\nTelefon: 22334455\n\nE-mail: [ad@nordjyskstaal.example](mailto:ad@nordjyskstaal.example)\n\nSend din ansøgning og dit CV'),[['Anders Emil Dahl','Teknisk chef','22334455','ad@nordjyskstaal.example']]);
  assert.deepEqual(read('/stellenangebote/schweisser/','Fragen beantwortet Ihnen unser Produktionsleiter Jens Krüger unter +49 123 456789. Wir freuen uns auf Ihre Bewerbung.'),[['Jens Krüger','Produktionsleiter','+49 123 456789','']]);
});

test('two managers in one sentence keep their own number, and an address on another domain is not taken',()=>{
  assert.deepEqual(read('/stilling/skaeremand/','Du søger stillingen nedenfor. Har du spørgsmål, kontakt byggeleder Karl Kofoed 22 33 44 55 eller på mail [kk@nordjyskstaal.example](mailto:kk@nordjyskstaal.example) eller projektchef Peter Lund 22 33 44 66 eller på mail [pl@andetfirma.example](mailto:pl@andetfirma.example).'),[['Karl Kofoed','Byggeleder','22 33 44 55','kk@nordjyskstaal.example'],['Peter Lund','Projektchef','22 33 44 66','']]);
});

test('no person without a printed title, a number or address, an advert, or the company\'s own page',()=>{
  const line='Kontakt Driftschef Morten Holm på telefon 22 33 44 55. Send din ansøgning.';
  assert.deepEqual(read('/karriere/smed/','Kontakt Michael Holm på mobil 22 33 44 55. Send din ansøgning.'),[]);
  assert.deepEqual(read('/karriere/smed/','Du får Driftschef Morten Holm som nærmeste leder. Send din ansøgning.'),[]);
  assert.deepEqual(read('/nyheder/ny-hal/',line),[]);
  assert.deepEqual(read('/karriere/smed/','Kontakt Driftschef Morten Holm på telefon 22 33 44 55.'),[]);
  assert.deepEqual(D.vacancyContacts([{url:'https://jobportal.example/job/1',markdown:line,sourceRead:true}],candidate),[]);
  assert.deepEqual(read('/karriere/smed/','Som Projektleder Hos Nordjysk Stål får du ansvar. Ring 22 33 44 55. Send din ansøgning.'),[]);
});

test('the list of jobs is opened before other pages, then the adverts it links, never trainee pages or other sites',()=>{
  const home={url:'https://nordjyskstaal.example/',sourceRead:true,markdown:'[Ledige stillinger](/karriere/ledige-stillinger/) [Karriere](https://nordjyskstaal.example/karriere/) [Praktik](/karriere/praktik/) [Job](https://jobportal.example/job/1) [Om os](/om-os/)'};
  assert.deepEqual(D.vacancyPages([home],candidate),['https://nordjyskstaal.example/karriere/','https://nordjyskstaal.example/karriere/ledige-stillinger/']);
  const list={url:'https://nordjyskstaal.example/karriere/',sourceRead:true,markdown:'[Smed](/karriere/smed/)'};
  assert.deepEqual(D.vacancyPages([home,list],candidate),['https://nordjyskstaal.example/karriere/smed/','https://nordjyskstaal.example/karriere/ledige-stillinger/']);
});

test('a page of jobs that links its own sections with a doubled slash is not opened again',()=>{
  const list={url:'https://nordjyskstaal.example/karriere/',sourceRead:true,markdown:'[Job](https://nordjyskstaal.example/karriere//#ledige) [Til toppen](https://nordjyskstaal.example/karriere/#top) [Karriere](https://nordjyskstaal.example/karriere)'};
  assert.deepEqual(D.vacancyPages([list],candidate),[]);
});
