import test from 'node:test';
import assert from 'node:assert/strict';
import '../../customer/discovery-engine.js';
const D=globalThis.LeadIntelDiscovery;
const candidate={company:'EXACO',domain:'exaco.com',market:'United States',buyerDiscovery:{pool:[{organization:'Exaco Trading Co'}]},people:[]};
const michael={id:'m',name:'Michael',firstName:'Michael',title:'Sales Manager',identityStatus:'pending'};
const signalhire={url:'https://www.signalhire.com/profiles/x/1',title:"Gani SK's email & phone number",description:'Michael Cook · Exaco Trading - Eco Friendly Solutions. Regional Sales Manager. Get contacts.'};
const comment={url:'https://www.linkedin.com/posts/ryan',title:"RYAN SULLIVAN's Post",description:'Arcadia GlassHouse has acquired Exaco Trading Co ... Michael Norton 5mo. Report this comment.'};
const review={url:'https://planetgreenhouse.com/x',title:'Best Exaco/Janssens Greenhouses',description:'Michael B. United States. Mostly love it'};

test('surname search uses company name variants, not the web address',()=>{
 assert.deepEqual(D.companyNameVariants(candidate),['EXACO','Exaco Trading']);
 assert.equal(D.probableSurnameQuery(michael,candidate),'"Exaco Trading" "Michael" "Sales Manager"');
});

test('the trading name comes from the company\'s own pages when Apollo knows only the brand (live EXACO run, 2 Dec)',()=>{
 const live={company:'EXACO',domain:'exaco.com',market:'United States',buyerDiscovery:{pool:[{organization:'Exaco'}]},people:[]};
 const pages=[{url:'https://exaco.com/contact-us/',markdown:'### Exaco ®\n#### Exaco Trading ®\n16001 Impact Way'},{url:'https://elsewhere.example/x',markdown:'Exaco Industries'}];
 assert.deepEqual(D.companyNameVariants(live),['EXACO']);
 assert.deepEqual(D.companyNameVariants(live,pages),['EXACO','Exaco Trading']);
 assert.equal(D.probableSurnameQuery(michael,live,pages),'"Exaco Trading" "Michael" "Sales Manager"');
 assert.equal(D.probableBuyerSurname(michael,[signalhire],live,pages).name,'Michael Cook');
});

test('a contact-data listing with the same first name, company and role gives a probable surname',()=>{
 assert.deepEqual(D.probableBuyerSurname(michael,[signalhire,comment,review],candidate),{name:'Michael Cook',sources:['https://www.signalhire.com/profiles/x/1']});
});

test('commenters, reviewers, former staff and disagreeing sources give no surname',()=>{
 assert.equal(D.probableBuyerSurname(michael,[comment,review],candidate),null);
 assert.equal(D.probableBuyerSurname(michael,[{...signalhire,description:'Michael Cook, formerly Sales Manager at Exaco Trading.'}],candidate),null);
 assert.equal(D.probableBuyerSurname(michael,[signalhire,{url:'https://x.example/2',title:'',description:'Michael Stone · Exaco Trading · Sales Manager'}],candidate),null);
 assert.equal(D.probableBuyerSurname({...michael,name:'Michael Cook'},[signalhire],candidate),null,'a full name is left alone');
});
