const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../app.js'),'utf8'),Engine=require('../market-engine.js');
function extract(name){const m=new RegExp('^(?:async )?function '+name+'\\(','m').exec(source);const rest=source.slice(m.index),next=/\n(?:async )?function \w+\(/.exec(rest);return next?rest.slice(0,next.index):rest;}
function context(store={}){
 const c={window:{LeadIntelServerBridge:{workspace:{id:'w1'}}},localStorage:{getItem:key=>store[key]??null},esc:value=>String(value).replace(/[<>&"]/g,'')};
 vm.createContext(c);for(const name of ['governmentSourceScope','governmentSourcesLine'])vm.runInContext(extract(name),c);return c;
}
test('market research takes the government-source scope from the saved Companies industries, never a guess',()=>{
 const c=context({'leadintel.companyListIndustries.w1':JSON.stringify({industries:['25','41','43','x']})});
 assert.deepEqual(JSON.parse(JSON.stringify(c.governmentSourceScope())),{industries:['25','41','43'],cpv:['45','44'],keyword:'entreprenør'});
 assert.deepEqual(JSON.parse(JSON.stringify(context().governmentSourceScope())),{industries:[],cpv:[],keyword:''});
});
test('the saved government sources show each site with its date, and an unreachable site says so',()=>{
 const saved=Engine.normalizeMarketState({governmentSources:{market:'Denmark',checkedAt:'2026-12-22T20:00:00Z',status:'partial',sources:[
  {id:'statbank',name:'Statistics Denmark (StatBank GF12)',status:'checked',count:812},{id:'cvr',name:'CVR, the Danish business register',status:'no_record',count:0},{id:'ted',name:'TED, EU public procurement notices',status:'unreachable',count:9}]}}).governmentSources;
 const line=context().governmentSourcesLine(saved);
 assert.match(line,/Government sources \(2026-12-22\): Statistics Denmark: 812 · CVR: no record · TED: unreachable/);
 assert.equal(context().governmentSourcesLine(null),'');
 assert.equal(Engine.normalizeMarketState({}).governmentSources,null);
});
