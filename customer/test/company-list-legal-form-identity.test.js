const test=require('node:test'),assert=require('node:assert/strict'),M=require('../company-lists.js');
const now=Date.parse('2026-12-01T12:00:00Z');
// Read on 1 Dec 2026: in 19 company lists of one workspace the evidence check refused 385 answers the model had given in
// full; one of the largest steel fabricators of the market was found by the search and refused 23 times. Its page names
// it "… A/S" in the title and writes "… is a Danish heavy steel manufacturing company based in …" in the text. An answer
// that takes the company's name from the title and the identity quote from that sentence was refused, because the quote
// does not hold the legal form. On the company's own domain a line that names the company without its legal form
// identifies it. Every name below is invented.
function workspace(){return {website:'https://seller.example/',targetMarkets:['Denmark'],answers:{priority_offers:'Workforce and steel manufacturing',ideal_customer:'Steel manufacturing companies',exclusions:'Food and Pharma industries'},market:{icps:[{id:'icp-core',type:'core',name:'Core',active:true,description:'Steel manufacturing companies'}],signals:[],opportunities:[]}};}
const config=()=>M.configuration({profileIds:['icp-core'],profileMode:'any',signalMode:'off',count:10,markets:['Denmark']},M.options(workspace()));
const url='https://eksempel-industries.example/',sentence='Eksempel Industries is a Danish heavy steel manufacturing company based in Hobro, Denmark.';
const page={url,text:'Eksempel Industries A/S | Heavy Steel Fabrication\n'+sentence+'\nWe produce complex steel structures.\nVaerksvej 5\nDK-9500 Hobro',readAt:'2026-12-01T10:00:00Z'};
const answer=(company,change={})=>({company,website:url,identity:{url,quote:sentence},location:{market:'Denmark',label:'Hobro',url,quote:sentence},commercialFit:{status:'supported',url,quote:sentence,reason:'Heavy steel fabrication at its own works.'},profileMatches:[{profileId:'icp-core',url,quote:sentence,strength:85,reason:'A steel manufacturing company.'}],...change});

test('a company named with its legal form is identified by a line of its own page that names it without the form',()=>{
 assert.ok(M.assess(answer('Eksempel Industries'),config(),[page],now),'the name as the sentence writes it');
 for(const form of ['A/S','ApS','AS','AB','Oy','GmbH','Ltd','Ltd.','Limited','B.V.','SIA'])assert.ok(M.assess(answer('Eksempel Industries '+form),config(),[page],now),form);
 assert.equal(M.assess(answer('Eksempel Industries A/S'),config(),[page],now).company,'Eksempel Industries A/S','the company keeps the name the answer gave it');
});

test('the quote must still hold the whole name, and only the legal form may be missing',()=>{
 assert.equal(M.assess(answer('Andet Firma A/S'),config(),[page],now),null,'another company');
 assert.equal(M.assess(answer('Eksempel Industries Holding A/S'),config(),[page],now),null,'a longer name');
 assert.equal(M.assess(answer('Eksempel A/S'),config(),[{...page,text:page.text.replaceAll('Eksempel Industries','Eksempelindustrier')}],now),null,'the name only as part of a word');
 assert.equal(M.assess(answer('A/S'),config(),[page],now),null,'a legal form is no name');
 // 23 Dec 2026: on a website named like the company (eksempel-industries for "Eksempel Industries A/S") a real line
 // of the site identifies it without repeating the name; see identity-own-domain.test.js. Another company does not pass.
 assert.ok(M.assess(answer('Eksempel Industries A/S',{identity:{url,quote:'We produce complex steel structures.'}}),config(),[page],now),'a real line on the website named like the company');
 assert.equal(M.assess(answer('Andet Firma A/S',{identity:{url,quote:'We produce complex steel structures.'}}),config(),[page],now),null,'a line that does not name the company');
});

test('on another site the quote still has to name the company as the answer names it',()=>{
 const listing={url:'https://katalog.example/staal',text:'Steel companies in Jutland.\nEksempel Industries has its works in Hobro, Denmark.',readAt:'2026-12-01T10:00:00Z'};
 const elsewhere={location:{market:'Denmark',label:'Hobro',url:listing.url,quote:'Eksempel Industries has its works in Hobro, Denmark.'}};
 assert.equal(M.assess(answer('Eksempel Industries A/S',elsewhere),config(),[page,listing],now),null);
 assert.ok(M.assess(answer('Eksempel Industries',elsewhere),config(),[page,listing],now));
});
