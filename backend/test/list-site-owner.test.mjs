import test from 'node:test';
import assert from 'node:assert/strict';
import {siteOwner} from '../src/list-site-owner.js';

// Invented firms in the shapes of the sites the German list of 24 Dec 2026 (d64ce5da) refused without a name.
const at=(url,text)=>siteOwner([{url,text}]);
for(const [what,url,text,expected] of [
 ['a registered name whose word is the address','https://www.muestermann.de/','Home\n\nDie Ed. Müstermann AG baut Hallen.',{name:'Ed. Müstermann AG',registered:true}],
 ['the address adds the trade to the name','https://www.koelbel-bau.de/','Willkommen\n© 2026 Kölbel GmbH',{name:'Kölbel GmbH',registered:true}],
 ['a full partnership form','https://www.example-energy.com/','Example Energy GmbH & Co. KG, Musterweg 1',{name:'Example Energy GmbH & Co. KG',registered:true}],
 ['the owner before its daughters','https://www.spalding.example/','SPALDING Wassertechnik GmbH\nSpalding GmbH & Co. KG\nSPALDING Oberflächen GmbH\nSPALDING Wassertechnik GmbH',{name:'Spalding GmbH & Co. KG',registered:true}],
 ['a Danish name','https://nordstaal-montage.dk/','Kontakt\nNordstål Montage A/S\nEksempelvej 4',{name:'Nordstål Montage A/S',registered:true}],
 ['a name without a legal form that spells the address','https://max-bogner.de/','Wir sind Max Bogner. Max Bogner baut.',{name:'Max Bogner',registered:false}],
 ['customers and partners are not the owner','https://portal-example.de/','Unsere Kunden: Muster Stahl GmbH, Beispiel AG',{name:'',registered:false}],
 ['no text','https://muster.de/','',{name:'',registered:false}]
])test('the owner of a website: '+what,()=>assert.deepEqual(at(url,text),expected));
test('pages of two websites have no single owner',()=>assert.deepEqual(siteOwner([{url:'https://muster.de/',text:'Muster GmbH'},{url:'https://beispiel.de/',text:'Beispiel GmbH'}]),{name:'',registered:false}));
