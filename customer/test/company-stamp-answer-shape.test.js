const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const B=require('../step2-brief-schema.js');
// CI record 23 Dec 2026 21:48 UTC (buyer-start-persistence, after the signature fix): the only drift left between a
// company's stamp and the current strategy was "answers", the same answers stored in the other form. The row then
// lost "Select for Buyers".
const source=fs.readFileSync(path.join(__dirname,'../discovery-ui.js'),'utf8'),at=source.indexOf('function sameStrategyFingerprint'),same=source.slice(at,source.indexOf('\n',at));
const canonicalDomain=value=>String(value||'').replace(/^https?:\/\//,'').replace(/\/$/,'');
const compare=(a,b,withSchema=true)=>vm.runInNewContext(same+';sameStrategyFingerprint('+JSON.stringify(JSON.stringify(a))+','+JSON.stringify(JSON.stringify(b))+')',{canonicalDomain,...(withSchema?{window:{LeadIntelStep2Brief:B}}:{})});
const answers={priority_offers:'industrial automation; custom machinery',ideal_customer:'manufacturers',buyer_roles:'Head of Procurement; Chief Operating Officer',exclusions:'none',buying_triggers:'new factory; capacity expansion',buying_outcomes:'The specific customer problem is not yet sufficiently evidenced.'};
const stamp=extra=>({strategySignature:'20261030-strategy-v1:'+'a'.repeat(64),strategyCurrent:true,qualification:{minimumScore:80},answers,company:'Seller',website:'seller.example',icps:[],signals:[],opps:[],...extra});

test('a stamp taken on the short answer form is current once the answers are stored in the full form',()=>{
  const full=B.migrateState({answers}).answers;
  assert.equal(Object.keys(full).length,12);assert.notDeepEqual(full,answers);
  assert.equal(compare(stamp(),stamp({answers:full})),true);
  assert.equal(compare(stamp({answers:full}),stamp()),true);
  assert.equal(compare(stamp(),stamp({answers:{...full,growth_markets:'Norway'}})),true,'a retired answer id does not count');
  assert.equal(compare(stamp(),stamp({answers:full}),false),true,'also where the Profile schema is not loaded');
});

test('a changed, added or removed answer still makes the stamp stale',()=>{
  assert.equal(compare(stamp(),stamp({answers:{...answers,ideal_customer:'hospitals'}})),false);
  assert.equal(compare(stamp(),stamp({answers:{...answers,value_proposition:'Faster commissioning'}})),false);
  const {buying_outcomes,...fewer}=answers;assert.equal(compare(stamp(),stamp({answers:fewer})),false);
});
