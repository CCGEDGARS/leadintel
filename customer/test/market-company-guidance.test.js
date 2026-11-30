const test=require('node:test');
const assert=require('node:assert/strict');
const Market=require('../market-engine.js');
const Conditions=require('../market-conditions-engine.js');
const Companies=require('../discovery-engine.js');
const Report=require('../research-report.js');

const profile={targetMarkets:'United States',priorityOffers:'GlassRoom Classic premium aluminum and glass greenhouses for resale',idealCustomer:'US specialist dealers and distributors of greenhouses'};
function source(domain,text,read=true){
  return {market:'United States',url:'https://'+domain+'/catalogue',title:domain,description:text,text,extractedAt:read?'2026-11-30':''};
}
const useful=source('garden.example','Our United States dealers stock greenhouses and offer replacement glazing.');
const wrong=[
  source('grants.example','EU funding calls for greenhouse projects are open to European applicants.'),
  source('earnings.example','United States growers expanded greenhouse biomass production and reported earnings.'),
  source('jobs.example','United States job seeker login for the Greenhouse recruitment portal.'),
  source('other.example','Our Danish dealers stock greenhouses and replacement glass.'),
  source('snippet.example',useful.text,false)
];
for(const mode of ['quick','deep','intelligence']){
  test(mode+' carries sourced market guidance through report reload into bounded company search',()=>{
    const market={researchMode:mode,researchStatus:'complete',researchResults:[...wrong,useful],signals:[{name:'Expansion',active:true}]};
    const report=JSON.parse(JSON.stringify(Report.snapshot({profile,market})));
    const html=Report.documentHtml(report);
    assert.deepEqual(report.guidance.examples.map(row=>row.url),[useful.url]);
    assert.match(html.split('<h2>Sources</h2>')[0],/Our United States dealers stock greenhouses/);
    assert.doesNotMatch(html.split('<h2>Sources</h2>')[0],/EU funding calls|biomass production|job seeker login/);
    assert.match(html, /grants\.example/);
    const query=Companies.buildDiscoveryQueries(profile,Market.normalizeMarketState(market),3)[0];
    assert.equal(query.guidanceSource,useful.url);
    assert.match(query.query,/greenhouses dealers/i);
    assert.ok(Companies.buildDiscoveryQueries(profile,{...market,researchContextStale:true},3).every(row=>!row.guidanceSource));
    const thin={...market,researchResults:wrong};
    assert.deepEqual(Market.companyResearchBrief(profile,thin).examples,[]);
    const fallback=Companies.buildDiscoveryQueries(profile,thin,1)[0];
    assert.match(fallback.query,/greenhouses.*dealers.*catalogue/i);
    assert.equal(fallback.discoveryRoute,'profile_channel');
    assert.equal(fallback.guidanceSource,undefined);
    const plans=Market.buildResearchPlan(profile,market.signals,{mode,sourceTypes:['company']});
    assert.ok(plans.some(row=>/dealer|retailer/i.test(row.query)));
    assert.ok(plans.every(row=>!row.query.includes('EU Funding')));
  });
}
test('candidate-specific evidence changes the order of the first ten checks',()=>{
  const mixed=Array.from({length:15},(_,i)=>({company:'Business '+String.fromCharCode(65+i),market:'United States',sourceUrl:'https://trade.example/'+i}));
  const sources=mixed.map((company,i)=>({url:company.sourceUrl,title:'Directory',text:company.company+(i<5?' offers software to US dealers. Other Brand stocks greenhouses.':' operates US dealers stocking greenhouses.')}));
  const baselineProfile={...profile,idealCustomer:'US dealers'};
  const examples=Market.companyResearchBrief(baselineProfile,{researchResults:[useful]}).examples;
  assert.equal(examples.length,1);
  const before=Companies.prioritizeCompanyMentions(mixed,sources,baselineProfile,10);
  assert.equal(before.filter(row=>mixed.indexOf(row)>=5).length,5);
  const ranked=Companies.prioritizeCompanyMentions(mixed,sources,baselineProfile,10,examples);
  assert.ok(ranked.every(row=>mixed.indexOf(row)>=5));
});
test('budgeted extraction prioritizes channel evidence before an unrelated high-authority grant',()=>{
  assert.equal(Conditions.selectDiverseEvidence([wrong[0],useful],1,{profile})[0].url,useful.url);
  const result=Conditions.buildAdaptivePlan({profile,market:'United States',mode:'deep',sourceTypes:['company'],results:wrong,remainingQueries:1});
  assert.equal(result.queries.length,1);
  assert.match(result.queries[0].query,/dealer locator/);
});
