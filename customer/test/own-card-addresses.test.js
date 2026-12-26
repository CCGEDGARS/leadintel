const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// 26 Dec 2026, 157 saved Danish company sites: 208 addresses printed on a person's own staff card were not read. The
// layouts below are the ones that lost them on the company's own domain. Names and companies here are invented.
const candidate={company:'Lind & Holm A/S',domain:'lindholm.example',website:'https://lindholm.example/',market:'Denmark',people:[],buyerDiscovery:{}};
const read=markdown=>D.discoverCompanyContacts([{url:'https://lindholm.example/kontakt/',markdown,links:[],sourceRead:true,metadata:{sourceURL:'https://lindholm.example/kontakt/',statusCode:200}}],candidate,[]);
const of=(people,name)=>people.find(person=>person.name===name)||{};
test('an address made of the beginnings of the person\'s names is read from their own card',()=>{
 const people=read('# Kontakt\n\n#### Simon Fogh Riis\nProjektudviklingschef\n[sifo@lindholm.example](mailto:sifo@lindholm.example)\n+45 23 74 33 32\n\n#### Inger Marie Dahl\nØkonomidirektør\n[+45 29 44 29 85](tel:+4529442985)\n[idah@lindholm.example](mailto:idah@lindholm.example)\n\n#### Morten H. Bruun\nMedejer\n[+45 60 15 77 00](tel:+4560157700)\n[mh@lindholm.example](mailto:mh@lindholm.example)\n');
 assert.equal(of(people,'Simon Fogh Riis').publicEmail,'sifo@lindholm.example');
 assert.equal(of(people,'Inger Marie Dahl').publicEmail,'idah@lindholm.example');
 assert.equal(of(people,'Morten H. Bruun').publicEmail,'mh@lindholm.example');
});
test('an address that is not made of the person\'s name stays off the card',()=>{
 const people=read('# Kontakt\n\n#### Tino Skov Holm\nLageransvarlig\n[+45 81 10 05 75](tel:+4581100575)\n[lager@lindholm.example](mailto:lager@lindholm.example)\n\n#### Peter Rosen Vang\nDirektør\n[pr@lindholm.example](mailto:pr@lindholm.example)\n\n#### Emilie Rud Quist\nBygningskonstruktør\n[erj@lindholm.example](mailto:erj@lindholm.example)\n');
 for(const name of ['Tino Skov Holm','Peter Rosen Vang','Emilie Rud Quist'])assert.equal(of(people,name).publicEmail||'','',name);
 assert.equal(D.staffCardNamePrefixes({name:'Nanna Staal'},'nasta'),true);
 for(const local of ['staal','nan','salg','nastx','ansta'])assert.equal(D.staffCardNamePrefixes({name:'Nanna Staal'},local),false,local);
});
test('phone and address written as small headings under a title printed above the name belong to that card',()=>{
 const people=read('# Kontakt\n\nDirektør\n\n#### Per Nørby Mikkelsen\n\n##### [+45 96 86 87 25](tel:+4596868725)\n\n##### [pm@lindholm.example](mailto:pm@lindholm.example)\n\nProduktionschef\n\n#### John K. Nygaard\n\n##### [+45 96 86 87 33](tel:+4596868733)\n\n##### [jn@lindholm.example](mailto:jn@lindholm.example)\n\nBogholder\n\n#### Aase Krogh Lund\n\n##### [+45 96 86 87 23](tel:+4596868723)\n\n##### [akl@lindholm.example](mailto:akl@lindholm.example)\n');
 assert.equal(of(people,'Per Nørby Mikkelsen').title,'Direktør');
 assert.equal(of(people,'Per Nørby Mikkelsen').publicEmail,'pm@lindholm.example');
 assert.match(of(people,'Per Nørby Mikkelsen').publicPhone||'',/96 86 87 25/);
 assert.equal(of(people,'John K. Nygaard').title,'Produktionschef');
 assert.equal(of(people,'John K. Nygaard').publicEmail,'jn@lindholm.example');
 assert.match(of(people,'John K. Nygaard').publicPhone||'',/96 86 87 33/);
});
test('a name that is itself a mail link stays a heading',()=>{
 const text='###### [Sofus Juhl Madsen](mailto:sjm@lindholm.example)\n##### Marked & tilbud\n';
 assert.equal(D.headedContactLines(text),text);
 assert.equal(D.headedContactLines('##### [Mail: dan@lindholm.example](mailto:dan@lindholm.example)\n'),'[Mail: dan@lindholm.example](mailto:dan@lindholm.example)\n');
});
test('the mail link above the next card belongs to the next card, and a shown address wins over a copied target',()=>{
 const people=read('# Kontakt\n\n[](mailto:rene@lindholm.example)\n\nRené Thomas Bjerg\n\nIndehaver\n\n[rene@lindholm.example](mailto:rene@lindholm.example)\n\n[40 27 81 26](tel:+4540278126)\n\n[](mailto:kenni@lindholm.example)\n\nKenni Wigh Thomsen\n\nProjektchef\n\n[kenni@lindholm.example](mailto:kenni@lindholm.example)\n\n[22 52 18 61](tel:+4522521861)\n\n[](mailto:anders@lindholm.example)\n\nAnders Holt Nielsen\n\nProduktionschef\n\n[Mail: anders@lindholm.example](mailto:kenni@lindholm.example)\n\n[61 30 81 26](tel:+4561308126)\n');
 assert.equal(of(people,'René Thomas Bjerg').publicEmail,'rene@lindholm.example');
 assert.equal(of(people,'Kenni Wigh Thomsen').publicEmail,'kenni@lindholm.example');
 assert.equal(of(people,'Anders Holt Nielsen').publicEmail,'anders@lindholm.example');
});
