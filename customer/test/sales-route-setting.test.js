const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const M=require('../market-engine.js'),I=require('../strategy-integrity.js');
// Owner request 23 Dec 2026: a producer entering an export market looks for business partners. Until now partner
// research was switched on only by English channel words in the profile text, which a profile written in another
// language never contains and which the user could neither see nor change.
const factory={idealCustomer:'Steel fabricators with their own workshop',campaignRequirements:''};
const channel={idealCustomer:'Garden furniture dealers and distributors'};

test('the user\'s choice decides whether partner research runs',()=>{
  assert.equal(M.channelProject({...factory,salesRoute:'partners'}),true);
  assert.equal(M.channelProject({...factory,salesRoute:'both'}),true);
  assert.equal(M.channelProject({...channel,salesRoute:'direct'}),false);
});

test('with no choice made the profile text is read exactly as before',()=>{
  assert.equal(M.channelProject(factory),false);
  assert.equal(M.channelProject(channel),true);
  assert.equal(M.channelProject({idealCustomer:'Ražotāji, kas meklē izplatītājus'}),false);
});

test('only known routes and partner kinds are kept',()=>{
  assert.deepEqual(M.salesRouteSetting({}),{});
  assert.deepEqual(M.salesRouteSetting({salesRoute:'everyone',partnerKinds:['dealer']}),{});
  assert.deepEqual(M.salesRouteSetting({salesRoute:'partners',partnerKinds:['dealer','dealer','franchise','agent']}),{salesRoute:'partners',partnerKinds:['dealer','agent']});
  assert.deepEqual(M.salesRouteSetting({salesRoute:'direct',partnerKinds:['dealer']}),{salesRoute:'direct'});
  assert.deepEqual(Object.keys(M.PARTNER_KINDS),['distributor','wholesaler','dealer','retail','agent','private_label','installer','specifier']);
});

test('the choice survives a reload and reaches the working profile',()=>{
  const saved=M.normalizeMarketState({salesRoute:'both',partnerKinds:['distributor','agent']});
  assert.equal(saved.salesRoute,'both');assert.deepEqual(saved.partnerKinds,['distributor','agent']);
  assert.equal('salesRoute' in M.normalizeMarketState({}),false);
  const profile=M.effectiveTargetingProfile({idealCustomer:'Factories'},saved);
  assert.equal(profile.salesRoute,'both');assert.deepEqual(profile.partnerKinds,['distributor','agent']);
  assert.equal('salesRoute' in M.effectiveTargetingProfile({idealCustomer:'Factories'},{}),false);
});

test('a project without the choice keeps its research signature; making the choice asks for a new review',()=>{
  const state=()=>({website:'https://seller.example',targetMarkets:['Denmark'],answers:{},profile:{companyName:'Seller',priorityOffers:'Steel structures',idealCustomer:'Fabricators',decisionMakers:'Production Manager',targetMarkets:'Denmark'},market:{icps:[],signals:[]}});
  const plain=I.signature(state());
  const untouched=state();untouched.market.partnerKinds=['dealer'];
  assert.equal(I.signature(untouched),plain,'partner kinds without a route change nothing');
  const chosen=state();chosen.market.salesRoute='partners';chosen.market.partnerKinds=['dealer','agent'];
  assert.notEqual(I.signature(chosen),plain);
  const reordered=state();reordered.market.salesRoute='partners';reordered.market.partnerKinds=['agent','dealer'];
  assert.equal(I.signature(reordered),I.signature(chosen));
});

// Owner decision 23 Dec 2026 18:15 UTC: tailored settings sit inside the 12 Profile questions, not as extra boxes in
// Setup. Seller type belongs to question 1, who to reach to question 2, pages to watch to question 6.
const card=(html,id)=>{const at=html.indexOf('data-question="'+id+'"'),start=html.lastIndexOf('<article class="question-card',at),end=html.indexOf('</article>',at);return html.slice(start,end);};
test('who to reach is chosen inside Profile question 2, not in Setup',()=>{
  const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
  const setup=html.slice(html.indexOf('id="step-1"'),html.indexOf('id="step-2"'));
  for(const id of ['setup-sales-route','setup-partner-kinds','sales-route-status','sales-route-suggestion','setup-seller-type','setup-signal-kind'])assert.ok(!setup.includes('id="'+id+'"'),id+' left Setup');
  for(const id of ['setup-sales-route','setup-partner-kinds','sales-route-status','sales-route-suggestion'])assert.ok(card(html,'ideal_customer').includes('id="'+id+'"'),id);
  assert.equal((html.match(/data-question="/g)||[]).length,12,'still twelve questions');
  for(const value of ['""','"direct"','"partners"','"both"'])assert.ok(html.includes('<option value='+value),value);
  assert.match(app,/\$\("setup-sales-route"\)\?\.addEventListener\("change"/);
  assert.match(app,/\.\.\.LeadIntelMarket\.salesRouteSetting\(state\.market\)/);
});

test('the partner kinds stay hidden until partners are chosen',()=>{
  // Live on 23 Dec 2026: "Which partners?" showed under Automatic, because the box's own display:grid rule
  // was stronger than the page's hidden rule. The box now carries its own hidden rule.
  const css=fs.readFileSync(path.join(__dirname,'../styles.css'),'utf8'),html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
  assert.match(html,/<fieldset id="setup-partner-kinds" class="partner-kinds" hidden>/);
  assert.ok(css.includes('.partner-kinds[hidden]{display:none}'));
});

// Owner rule 23 Dec 2026: any setup tailored to a kind of customer starts in the first step. The seller type
// lives inside Profile question 1; it proposes a route in question 2 and changes nothing until the user accepts it.
test('only known seller types are kept, and none is the default',()=>{
  assert.deepEqual(M.sellerTypeSetting({}),{});
  assert.deepEqual(M.sellerTypeSetting({sellerType:'bank'}),{});
  assert.deepEqual(M.sellerTypeSetting({sellerType:'service'}),{sellerType:'service'});
  assert.deepEqual(Object.keys(M.SELLER_TYPES),['producer','service','project']);
  assert.equal(M.normalizeMarketState({}).sellerType,undefined);
  assert.equal(M.normalizeMarketState({sellerType:'producer'}).sellerType,'producer');
});

test('a seller type proposes a route but never sets one',()=>{
  assert.equal(M.salesRouteSuggestion({}),null);
  assert.deepEqual(M.salesRouteSuggestion({sellerType:'producer'}).partnerKinds,['distributor','wholesaler']);
  assert.equal(M.salesRouteSuggestion({sellerType:'producer'}).salesRoute,'both');
  assert.equal(M.salesRouteSuggestion({sellerType:'service'}).salesRoute,'direct');
  assert.equal(M.salesRouteSuggestion({sellerType:'project'}).salesRoute,'direct');
  assert.equal(M.salesRouteSuggestion({sellerType:'producer',salesRoute:'direct'}),null,'the user\'s own choice ends the proposal');
  const saved=M.normalizeMarketState({sellerType:'producer'});
  assert.equal(saved.salesRoute,undefined);assert.equal(saved.partnerKinds,undefined);
  assert.equal(M.channelProject({...factory,sellerType:'producer'}),false,'partner research stays off until the route is chosen');
});

test('the seller type alone does not change the research signature',()=>{
  const base={website:'https://seller.example',profile:{companyName:'Seller'},market:M.normalizeMarketState({})};
  const typed={...base,market:M.normalizeMarketState({sellerType:'producer'})};
  assert.equal(I.signature(typed),I.signature(base));
});

test('the seller type sits inside Profile question 1 and the proposal starts hidden',()=>{
  const css=fs.readFileSync(path.join(__dirname,'../styles.css'),'utf8'),html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
  assert.ok(card(html,'priority_offers').includes('id="setup-seller-type"'));
  assert.match(html,/<p id="sales-route-suggestion" class="sales-route-suggestion" hidden>/);
  assert.ok(css.includes('.sales-route-suggestion[hidden]{display:none}'));
});
