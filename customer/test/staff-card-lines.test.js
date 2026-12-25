const test=require('node:test'),assert=require('node:assert/strict');
require('../discovery-engine.js');
const D=globalThis.LeadIntelDiscovery;

// Read as people in the first hour of saved staff pages, 40 Danish companies, 25 Dec 2026. The names are invented.
test('a line of a site\'s own text, a gravel pit, a campus or a branch is not a person',()=>{
 for(const name of ['Vi Støtter','Vi støtter','We Support','Wir Bauen','Vi bygger','Lundby GRUSGRAV','NOVA Innovation Campus','Hallager Finland','Hallager Danmark','Om Hallager','Pressefotos Alle'])assert.equal(D.hasFullBuyerName(name),false,name);
 for(const name of ['Vi Hallager','Vi Erlandsen','Wera Lund','Weronika Nowak','Hans Campusano','Finn Landgren','Nora Norgaard'])assert.equal(D.hasFullBuyerName(name),true,name);
});
test('a title is shown without the label, dash, address and number of its card',()=>{
 for(const [saved,shown] of [['Position Direktør','Direktør'],['– Indehaver, Direktør','Indehaver, Direktør'],['-Afdelingsleder produktion','Afdelingsleder produktion'],
  ['Salgsdirektør mh@hallager.example+45 11 22 33 44','Salgsdirektør'],['Indkøbschef +45 11 22 33 44','Indkøbschef'],['Position Manager','Manager'],
  ['Afdelingschef – Kalkulation øst','Afdelingschef – Kalkulation øst'],['Fabriksleder - Lundby','Fabriksleder - Lundby'],['CFO','CFO']])assert.equal(D.buyerDisplayTitle(saved),shown,saved);
});
