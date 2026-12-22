const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../app.js'),'utf8'),Engine=require('../market-engine.js'),Report=require('../research-report.js');
function extract(name){const m=new RegExp('^(?:async )?function '+name+'\\(','m').exec(source);const rest=source.slice(m.index),next=/\n(?:async )?function \w+\(/.exec(rest);return next?rest.slice(0,next.index):rest;}
const targeting={website:'https://seller.example/',offers:'Workforce rental'};
function context({store={},current=targeting,fetch}={}){
 const c={state:{},window:{LeadIntelServerBridge:{session:{authenticated:true},workspace:{id:'w1'}},LeadIntelCompanyLists:{options:()=>({profile:current})},fetch},LEADINTEL_API:'https://api.example',
  LeadIntelMarket:Engine,localStorage:{getItem:key=>store[key]??null},esc:value=>String(value).replace(/[<>&"]/g,''),URLSearchParams,AbortSignal};
 vm.createContext(c);for(const name of ['governmentSourceScope','governmentSourcesRequest','governmentSourcesLine'])vm.runInContext(extract(name),c);return c;
}
const stored=(industries,target=targeting)=>({'leadintel.companyListIndustries.w1':JSON.stringify({context:JSON.stringify({targeting:target,markets:'Denmark'}),industries})});
const plain=value=>JSON.parse(JSON.stringify(value));

test('the government-source scope comes from the Companies industries chosen for the current targeting only',()=>{
 assert.deepEqual(plain(context({store:stored(['25','41','43','x'])}).governmentSourceScope()),{industries:['25','41','43'],cpv:['45','44'],keyword:'entreprenør'});
 // Targeting changed since the industries were chosen: unknown scope, never the old construction codes.
 assert.deepEqual(plain(context({store:stored(['41'],{website:'https://seller.example/',offers:'Software'})}).governmentSourceScope()),{industries:[],cpv:[],keyword:''});
 assert.deepEqual(plain(context().governmentSourceScope()),{industries:[],cpv:[],keyword:''});
});

test('every research market is checked and keeps its own dated answer',async()=>{
 const asked=[];
 const fetch=async url=>{const market=new URL(url).searchParams.get('market');asked.push(market);
  return {ok:true,json:async()=>({governmentSources:market==='Denmark'?{market:'Denmark',checkedAt:'2026-12-22T20:00:00Z',status:'complete',sources:[{id:'ted',name:'TED',status:'checked',count:3}]}:{status:'unsupported',market,checkedAt:'2026-12-22T20:00:00Z',sources:[]}})};};
 const c=context({store:stored(['41']),fetch});
 const answers=plain(await c.governmentSourcesRequest({targetMarkets:'Sweden;Denmark',researchMarkets:['Sweden','Denmark']}));
 assert.deepEqual(asked.sort(),['Denmark','Sweden']);
 const saved=Engine.normalizeMarketState({governmentSources:answers}).governmentSources;
 assert.deepEqual(saved.map(row=>[row.market,row.status]),[['Sweden','unsupported'],['Denmark','complete']]);
 assert.match(c.governmentSourcesLine(saved),/Sweden: no government sources connected yet; Denmark \(2026-12-22\): TED: 3/);
});

test('an unreachable site is labelled, and the saved report keeps the dated checks',()=>{
 const market=Engine.normalizeMarketState({governmentSources:{market:'Denmark',checkedAt:'2026-12-22T20:00:00Z',status:'partial',sources:[
  {id:'statbank',name:'Statistics Denmark (StatBank GF12)',status:'checked',count:812},{id:'cvr',name:'CVR, the Danish business register',status:'no_record',count:0},{id:'ted',name:'TED, EU public procurement notices',status:'unreachable',count:9}]}});
 assert.equal(market.governmentSources[0].sources[2].count,undefined,'No figure for an unreachable site');
 assert.match(context().governmentSourcesLine(market.governmentSources),/Denmark \(2026-12-22\): Statistics Denmark: 812 · CVR: no record · TED: unreachable/);
 const report=Report.snapshot({market,profile:{companyName:'Seller'}});
 assert.equal(report.governmentSources[0].checkedAt,'2026-12-22T20:00:00Z');
 assert.match(Report.body(report),/Government sources[\s\S]*Denmark · checked 2026-12-22[\s\S]*Unreachable/);
 assert.equal(Engine.normalizeMarketState({}).governmentSources,null);
});
