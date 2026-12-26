const test=require('node:test'),assert=require('node:assert/strict'),D=require('../discovery-engine.js');
// 26 Dec 2026, 157 saved Danish company sites: 208 addresses printed on a person's own staff card were not read. The
// layouts below are the ones that lost them on the company's own domain. Names, companies and numbers here are invented.
const candidate={company:'Lind & Holm A/S',domain:'lindholm.example',website:'https://lindholm.example/',market:'Denmark',people:[],buyerDiscovery:{}};
const read=markdown=>D.discoverCompanyContacts([{url:'https://lindholm.example/kontakt/',markdown,links:[],sourceRead:true,metadata:{sourceURL:'https://lindholm.example/kontakt/',statusCode:200}}],candidate,[]);
const of=(people,name)=>people.find(person=>person.name===name)||{};
test('an address made of the beginnings of the person\'s names is read from their own card',()=>{
 const people=read('# Kontakt\n\n#### Sigurd Foldager Riis\nProjektudviklingschef\n[sifo@lindholm.example](mailto:sifo@lindholm.example)\n+45 55 55 01 11\n\n#### Ingrid Mette Dahlerup\nØkonomidirektør\n[+45 55 55 01 12](tel:+4555550112)\n[idah@lindholm.example](mailto:idah@lindholm.example)\n\n#### Magnus H. Brask\nMedejer\n[+45 55 55 01 13](tel:+4555550113)\n[mh@lindholm.example](mailto:mh@lindholm.example)\n');
 assert.equal(of(people,'Sigurd Foldager Riis').publicEmail,'sifo@lindholm.example');
 assert.equal(of(people,'Ingrid Mette Dahlerup').publicEmail,'idah@lindholm.example');
 assert.equal(of(people,'Magnus H. Brask').publicEmail,'mh@lindholm.example');
});
test('an address that is not made of the person\'s name stays off the card',()=>{
 const people=read('# Kontakt\n\n#### Tino Skov Holm\nLageransvarlig\n[+45 55 55 01 14](tel:+4555550114)\n[lager@lindholm.example](mailto:lager@lindholm.example)\n\n#### Palle Ravnkilde Vang\nDirektør\n[pr@lindholm.example](mailto:pr@lindholm.example)\n\n#### Estrid Ravn Quist\nBygningskonstruktør\n[erj@lindholm.example](mailto:erj@lindholm.example)\n');
 for(const name of ['Tino Skov Holm','Palle Ravnkilde Vang','Estrid Ravn Quist'])assert.equal(of(people,name).publicEmail||'','',name);
 assert.equal(D.staffCardNamePrefixes({name:'Nanna Staal'},'nasta'),true);
 for(const local of ['staal','nan','salg','nastx','ansta'])assert.equal(D.staffCardNamePrefixes({name:'Nanna Staal'},local),false,local);
});
test('phone and address written as small headings under a title printed above the name belong to that card',()=>{
 const people=read('# Kontakt\n\nDirektør\n\n#### Per Nørby Mikkelsen\n\n##### [+45 55 55 01 25](tel:+4555550125)\n\n##### [pm@lindholm.example](mailto:pm@lindholm.example)\n\nProduktionschef\n\n#### Jeppe K. Nygaard\n\n##### [+45 55 55 01 33](tel:+4555550133)\n\n##### [jn@lindholm.example](mailto:jn@lindholm.example)\n\nBogholder\n\n#### Aase Krogh Lund\n\n##### [+45 55 55 01 23](tel:+4555550123)\n\n##### [akl@lindholm.example](mailto:akl@lindholm.example)\n');
 assert.equal(of(people,'Per Nørby Mikkelsen').title,'Direktør');
 assert.equal(of(people,'Per Nørby Mikkelsen').publicEmail,'pm@lindholm.example');
 assert.match(of(people,'Per Nørby Mikkelsen').publicPhone||'',/55 55 01 25/);
 assert.equal(of(people,'Jeppe K. Nygaard').title,'Produktionschef');
 assert.equal(of(people,'Jeppe K. Nygaard').publicEmail,'jn@lindholm.example');
 assert.match(of(people,'Jeppe K. Nygaard').publicPhone||'',/55 55 01 33/);
});
test('a name that is itself a mail link stays a heading',()=>{
 const text='###### [Sofus Juhl Madsen](mailto:sjm@lindholm.example)\n##### Marked & tilbud\n';
 assert.equal(D.headedContactLines(text),text);
 assert.equal(D.headedContactLines('##### [Mail: dan@lindholm.example](mailto:dan@lindholm.example)\n'),'[Mail: dan@lindholm.example](mailto:dan@lindholm.example)\n');
});
test('the mail link above the next card belongs to the next card, and a shown address wins over a copied target',()=>{
 const people=read('# Kontakt\n\n[](mailto:rune@lindholm.example)\n\nRune Tage Bjerg\n\nIndehaver\n\n[rune@lindholm.example](mailto:rune@lindholm.example)\n\n[55 55 01 41](tel:+4555550141)\n\n[](mailto:keld@lindholm.example)\n\nKeld Wigand Thomsen\n\nProjektchef\n\n[keld@lindholm.example](mailto:keld@lindholm.example)\n\n[55 55 01 42](tel:+4555550142)\n\n[](mailto:anders@lindholm.example)\n\nAnders Holt Nielsen\n\nProduktionschef\n\n[Mail: anders@lindholm.example](mailto:keld@lindholm.example)\n\n[55 55 01 43](tel:+4555550143)\n');
 assert.equal(of(people,'Rune Tage Bjerg').publicEmail,'rune@lindholm.example');
 assert.equal(of(people,'Keld Wigand Thomsen').publicEmail,'keld@lindholm.example');
 assert.equal(of(people,'Anders Holt Nielsen').publicEmail,'anders@lindholm.example');
});
// Review of 26 Dec 2026: an address read from a card must also pass the later proof check, after the person was saved and loaded.
const usable=(people,name)=>{const person=JSON.parse(JSON.stringify(of(people,name)));return {accepted:D.acceptedOfficialBuyerEmail(candidate,person),confirmed:D.confirmedBuyerContactData(candidate,person).email};};
test('an address made of name beginnings is usable after the person was saved and loaded',()=>{
 const people=read('# Kontakt\n\n#### Sigurd Foldager Riis\nProjektudviklingschef\n[sifo@lindholm.example](mailto:sifo@lindholm.example)\n+45 55 55 01 11\n\n#### Ingrid Mette Dahlerup\nØkonomidirektør\n[+45 55 55 01 12](tel:+4555550112)\n[idah@lindholm.example](mailto:idah@lindholm.example)\n');
 assert.deepEqual(usable(people,'Sigurd Foldager Riis'),{accepted:'sifo@lindholm.example',confirmed:'sifo@lindholm.example'});
 assert.deepEqual(usable(people,'Ingrid Mette Dahlerup'),{accepted:'idah@lindholm.example',confirmed:'idah@lindholm.example'});
});
test('a number printed against the address, or the next card\'s leading mail link, does not spoil the proof',()=>{
 const glued=read('## Ledelse\n### Asger Lindholm\nDirektør og ejer\n[55 55 01 21](tel:+4555550121)[al@lindholm.example](mailto:al@lindholm.example)\n### Emil Granhave Lindholm\nMedejer\n[55 55 01 22](tel:+4555550122)[emil@lindholm.example](mailto:emil@lindholm.example)\n### Morten Aldershvile\nProduktionstekniker\n[55 55 01 23](tel:+4555550123)[morten@lindholm.example](mailto:morten@lindholm.example)\n');
 assert.deepEqual(usable(glued,'Emil Granhave Lindholm'),{accepted:'emil@lindholm.example',confirmed:'emil@lindholm.example'});
 assert.deepEqual(usable(glued,'Morten Aldershvile'),{accepted:'morten@lindholm.example',confirmed:'morten@lindholm.example'});
 const leading=read('# Kontakt\n[](mailto:rune@lindholm.example)\nRune Elmekilde\nIndehaver\n[rune@lindholm.example](mailto:rune@lindholm.example)\n[55 55 01 31](tel:+4555550131)\n[](mailto:kenni@lindholm.example)\nKenni Vigsø-Thomsen\nProjektchef\n[kenni@lindholm.example](mailto:kenni@lindholm.example)\n[55 55 01 32](tel:+4555550132)\n[](mailto:jonna@lindholm.example)\nJonna Krarup\nIndkøber\n[jonna@lindholm.example](mailto:jonna@lindholm.example)\n[55 55 01 33](tel:+4555550133)\n');
 for(const [name,email] of [['Rune Elmekilde','rune@lindholm.example'],['Kenni Vigsø-Thomsen','kenni@lindholm.example'],['Jonna Krarup','jonna@lindholm.example']])assert.deepEqual(usable(leading,name),{accepted:email,confirmed:email},name);
});

