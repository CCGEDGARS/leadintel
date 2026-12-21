const {test}=require('node:test');
const assert=require('node:assert/strict');
async function run({locale='nl',title='Ravelin – Productie',text,terms=['produceren','eigen fabriek'],concept='local_fabrication_statement',url='https://ravelin.nl/productie'}){
 const {investigate}=await import('../../scripts/scout-shadow/scout-v011/pilot.mjs');
 return investigate({company:{name:'Ravelin',domain:'ravelin.nl'},locale,fields:[{id:'fabrication',concept,terms}],seedUrls:[url],maxReads:1,maxSearches:0},{read:async()=>({url,title,text}),discover:async()=>[]});
}
test('Dutch first-party factory statement is literal evidence on the official product page',async()=>{
 const text='Wij produceren deze profielen in onze eigen fabriek en plaatsen ze zelf.';
 const result=await run({text});assert.equal(result.fields.fabrication[0]?.quote,text);
});
test('German verb-first fabrication statement is attributed if the official domain exactly matches the company',async()=>{
 const text='Dabei planen, fertigen und montieren wir industrielle Filtersysteme.';
 const result=await run({locale:'de',title:'Filtersysteme für die Industrie',text,terms:['fertigen','Filtersysteme'],url:'https://ravelin.nl/filtersysteme'});
 assert.equal(result.fields.fabrication[0]?.quote,text);
});
test('do not infer fabrication from a testimonial, planned production, external partner, negation, or a differently scoped field',async()=>{
 for(const sample of [
  {text:'### Klantverhaal\nWij produceren deze profielen in onze eigen fabriek.'},
  {text:'Wij produceren deze profielen in onze eigen fabriek via een partner.'},
  {text:'Wij produceren deze profielen niet in onze eigen fabriek.'},
  {text:'Bij Ravelin produceren wij deze profielen niet in onze eigen fabriek.'},
  {text:'Wij gaan deze profielen produceren in onze eigen fabriek.'},
  {text:'Wij produceren deze profielen in onze eigen fabriek.',concept:'exclusive_in_house'},
  {text:'Wij produceren deze profielen in onze eigen fabriek.',url:'https://third-party.nl/ravelin'},
  {text:'„Wij produceren deze profielen in onze eigen fabriek.”'},
  {text:'Wir fertigen Filter nicht. Dabei planen, fertigen und montieren wir industrielle Filtersysteme über Partner.',locale:'de',terms:['fertigen','Filtersysteme']}
 ])assert.deepEqual((await run(sample)).gaps,['fabrication']);
});

test('German preview checks first-person fabrication beyond the original water-system vocabulary',async()=>{
 const {compare}=await import('../../scripts/scout-shadow/app-preview.mjs');
 const scanner=require('../website-scanning.js'),website='https://ravelin-edelstahl.de/';
 const row={name:'Ravelin Edelstahl GmbH',website,identityUrl:website,identityStatus:'verified'};
 const text='Wir bauen Rohrnetze, fertigen Edelstahlbehälter und montieren sie vor Ort.';
 assert.equal((await compare({...row,officialText:text},scanner)).quotes[0],text);
 for(const officialText of ['Wir bauen Rohrnetze und lassen unsere Edelstahlbehälter bei einem Partner fertigen.','Wir fertigen diese Edelstahlbehälter nicht mehr.','### Kundenprojekt\nWir bauen Rohrnetze, fertigen Edelstahlbehälter und montieren sie vor Ort.']){
  assert.deepEqual((await compare({...row,officialText},scanner)).quotes,[]);
 }
});

test('a same-line named buyer at the exact employer does not inherit the published department inbox',async()=>{
 const {runBuyerPass}=await import('../../scripts/scout-shadow/scout-v011/buyer-pass.mjs');
 const company={name:'Ravelin Edelstahl GmbH',domain:'ravelin-edelstahl.de'}, url='https://ravelin-edelstahl.de/kontakt';
 const run=text=>runBuyerPass({company,rolePlan:[{id:'purchasing',terms:['Einkauf']}],pages:[{url,text,sourceRead:true}]});
 const r=run('### Einkauf\nErika Muster, Ravelin Edelstahl GmbH, Leiterin Einkauf\n\n### Einkauf\nE-Mail: einkauf@ravelin-edelstahl.de');
 assert.equal(r.people[0]?.name,'Erika Muster');
 assert.equal(r.people[0].workEmail,null);
 assert.equal(r.sharedRoutes[0]?.type,'shared_business');
 assert.equal(run('Erika Muster, Andere Firma GmbH, Leiterin Einkauf').people.length,0);
 assert.equal(run('Erika Muster, Ravelin Edelstahl GmbH, ehemalige Leiterin Einkauf').people.length,0);
});

test('official German statements can appear on .com and keep original non-ASCII units in source receipts',async()=>{
 const {compare}=await import('../../scripts/scout-shadow/app-preview.mjs');
 const scanner=require('../website-scanning.js');
 for(const tld of ['de','com']){
  const website='https://ravelin-edelstahl.'+tld+'/';
  const text='Wir fertigen Behälter aus Edelstahl mit einem Volumen von 20 m³.';
  const row={name:'Ravelin Edelstahl GmbH',website,identityUrl:website,identityStatus:'verified',officialText:text};
  assert.deepEqual((await compare(row,scanner)).quotes,[text]);
 }
});
