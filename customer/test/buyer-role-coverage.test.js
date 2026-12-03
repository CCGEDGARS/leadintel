const test=require('node:test'),assert=require('node:assert/strict'),Discovery=require('../discovery-engine.js');
for(const company of ['LKAB','Independent Factory'])test(`${company}: first search budget covers every planned role before aliases`,()=>{
 const plan=Discovery.buyerResearchPlan({company,domain:'factory.example',market:'Sweden',buyerFit:{purchase:'plant expansion equipment procurement production installation'}},{decisionMakers:'Procurement Director; Plant Manager'});
 const first=plan.queries.slice(0,18);
 for(const role of plan.roles)assert.ok(first.some(query=>Discovery.localBuyerRoleAliases(role,'Sweden').some(alias=>query.includes('"'+alias+'"'))),`missing ${role} in first search budget`);
 assert.ok(first.some(query=>/Inköpschef/.test(query)),'local procurement role must get initial coverage');
 assert.ok(first.some(query=>/Teknisk chef/.test(query)),'local engineering role must get initial coverage');
 assert.equal(new Set(plan.queries).size,plan.queries.length);
});

test('Norway expands buyer roles into Norwegian titles (Ercon focus, 3 Dec 2026)',()=>{
 const at=(role,market)=>Discovery.localBuyerRoleAliases(role,market);
 assert.ok(at('Procurement Manager','Norway').includes('Innkjøpssjef'));
 assert.ok(at('Project Manager','Norway').includes('Prosjektleder'));
 assert.ok(at('Technical Director','Norway').includes('Teknisk sjef'));
 assert.ok(at('Managing Director','Norway').includes('Daglig leder'));
 assert.ok(at('Production Manager','Norge').includes('Produksjonssjef'),'Norwegian market name in Norwegian works too');
 assert.ok(at('Executive leadership','Norway').includes('Daglig leder'));
 // Other markets are unchanged: no Norwegian titles leak into Sweden or Denmark.
 assert.ok(!at('Procurement Manager','Sweden').includes('Innkjøpssjef'));
 assert.ok(at('Procurement Manager','Sweden').includes('Inköpschef'));
 assert.ok(at('Procurement Manager','Denmark').includes('Indkøbschef'));
});

test('a Norwegian buyer search budget covers the local titles',()=>{
 const plan=Discovery.buyerResearchPlan({company:'Norsk Hall AS',domain:'norskhall.no',market:'Norway',buyerFit:{purchase:'steel structures procurement project installation'}},{decisionMakers:'Procurement Manager; Project Manager; Technical Director'});
 const first=plan.queries.slice(0,18);
 assert.ok(first.some(query=>/Innkjøpssjef/.test(query)),'Norwegian procurement title in the first budget');
 assert.ok(first.some(query=>/Prosjektleder/.test(query)),'Norwegian project title in the first budget');
});
