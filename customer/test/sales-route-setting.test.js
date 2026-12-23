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

test('Setup shows the choice above the project brief',()=>{
  const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
  const panel=html.indexOf('id="project-brief-panel"'),select=html.indexOf('id="setup-sales-route"',panel),brief=html.indexOf('id="setup-project-brief"',panel);
  assert.ok(panel>0&&select>panel&&brief>select);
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
