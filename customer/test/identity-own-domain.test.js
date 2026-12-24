const test=require('node:test'),assert=require('node:assert/strict'),M=require('../company-lists.js');
const now=Date.parse('2026-12-23T12:00:00Z');
// Denmark runs 3 to 5 (23 Dec 2026): 23 of 71 refused companies failed identity_not_named. Each answer held a real
// quote from the company's own website that did not repeat the company's name. When the website's own name is the
// company's name, the site is that company's; the quote must still stand on a read page. Every name below is invented.
function workspace(){return {website:'https://seller.example/',targetMarkets:['Denmark'],answers:{priority_offers:'Workforce and steel manufacturing',ideal_customer:'Hall builders',exclusions:''},market:{icps:[{id:'icp-core',type:'core',name:'Core',active:true,description:'Hall builders'}],signals:[],opportunities:[]}};}
const config=()=>M.configuration({profileIds:['icp-core'],profileMode:'any',signalMode:'off',count:10,markets:['Denmark']},M.options(workspace()));
const line='We build steel halls and warehouses as a turnkey contractor from our office in Hobro, Denmark.';
const answer=(company,site,quote=line)=>({company,website:site,identity:{url:site,quote},location:{market:'Denmark',label:'Hobro',url:site,quote:line},commercialFit:{status:'supported',url:site,quote:line,reason:'Builds steel halls.'},profileMatches:[{profileId:'icp-core',url:site,quote:line,strength:85,reason:'A hall builder.'}]});
const page=(site,footer='')=>({url:site,text:'Welcome\n'+line+'\nContact us.\n'+footer,readAt:'2026-12-23T10:00:00Z'});
const verdict=(company,site,pages=[page(site)],quote)=>M.refusedCheck(answer(company,site,quote),config(),pages,now);

test('a real quote on a website named like the company identifies the company',()=>{
 for(const [company,site] of [
  ['Nordeksempel','https://nordeksempel.example/'],
  ['EKS Totalbyg A/S','https://eks-totalbyg.example/'],
  ['De Vries og Eksempel A/S','https://devriesogeksempel.example/'],
  ['Søby Stål ApS','https://soebystaal.example/'],
  ['Søby Stål ApS','https://sobystal.example/'],
 ]){
  assert.equal(verdict(company,site),'',company+' on '+site);
  assert.ok(M.assess(answer(company,site),config(),[page(site)],now),company);
 }
});

test('a website named with the first part of the name counts when a read page prints the whole name',()=>{
 for(const [company,site] of [
  ['Eksgaard Byg / Rønne Entreprenør','https://eksgaardbyg.example/'],
  ['Eksempel Industri Montage (EIM)','https://eim.example/'],
  ['Danekspro Steel Construction A/S','https://danekspro.example/'],
 ]){
  assert.equal(verdict(company,site,[page(site,'© '+company)]),'',company);
  assert.equal(verdict(company,site,[page(site)]),'identity_not_named',company+' when the site never prints the name');
 }
 assert.equal(verdict('Danekspro Ejendomme A/S','https://danekspro.example/',[page('https://danekspro.example/','© Danekspro Steel Construction A/S')]),'identity_not_named','a sister firm the site does not name');
});

test('the quote still has to stand on a read page of that website',()=>{
 const site='https://nordeksempel.example/';
 assert.equal(verdict('Nordeksempel',site,[page(site)],'We are the largest hall builder in the Nordic countries.'),'identity_quote_not_on_page');
 assert.equal(verdict('Nordeksempel',site,[]),'identity_page_not_read');
});

test('another company, a sister firm, or a directory is still refused',()=>{
 for(const [company,site,why] of [
  ['Nordeksemplet A/S','https://nordeksempel.example/','a different company with a similar name'],
  ['Nord A/S','https://nordeksempel.example/','a shorter name'],
  ['EKS Ejendomme A/S','https://eks-totalbyg.example/','a sister firm on the group site'],
  ['Eksempel Holding','https://eksempel-industries.example/','the parent'],
  ['Hobro Halbyg ApS','https://katalog.example/','a directory page'],
  ['Byg og Anlæg Hobro','https://byg.example/','one common word'],
 ])assert.equal(verdict(company,site),'identity_not_named',why);
});

test('a company with two legal forms is named by its name alone',()=>{
 for(const company of ['Mustermann GmbH & Co. KG','Mustermann GmbH & Co. KGaA','Mustermann GmbH','Mustermann GmbH + Co. KG','Mustermann GmbH und Co. KG','Mustermann e.K.','Mustermann OHG','Mustermann UG (haftungsbeschränkt)','Mustermann ApS & Co. K/S','Mustermann A/S','Mustermann ApS','Mustermann K/S','Mustermann AB']){
  const site='https://werk-nord.example/',quote='Mustermann builds steel halls and warehouses as a turnkey contractor.';
  assert.equal(verdict(company,site,[page(site,quote)],quote),'',company);
 }
 const site='https://werk-nord.example/',quote='Mustermann Immobilien rents out halls in Hobro.';
 assert.equal(verdict('Mustermann Stahlbau GmbH & Co. KG',site,[page(site,quote)],quote),'identity_not_named','a sister firm');
 const alone='Mustermann builds steel halls and warehouses as a turnkey contractor.';
 for(const other of ['Mustermann & Co. KG','Mustermann & Co. A/S','Mustermann & Co AB','Mustermann & Co.','Mustermann & Sohn GmbH & Co. KG','Mustermann Stål A/S','Mustermann Bygg AB'])
  assert.equal(verdict(other,site,[page(site,alone)],alone),'identity_not_named',other+' is not Mustermann');
 for(const longer of ['Mustermanns','Mustermannbau'])
  assert.equal(verdict('Mustermann GmbH & Co. KG',site,[page(site,longer+' builds steel halls in Hobro.')],longer+' builds steel halls in Hobro.'),'identity_not_named',longer);
});

test('a website name that carries the legal form is still the company name',()=>{
 assert.equal(verdict('Mustermann GmbH','https://mustermann-gmbh.example/'),'');
 assert.equal(verdict('Mustermann Bau GmbH','https://mustermann-gmbh.example/'),'identity_not_named');
});
