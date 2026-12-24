const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../discovery-ui.js'),'utf8');
function part(from,to){const start=source.indexOf(from),end=source.indexOf(to,start);assert.ok(start>=0&&end>start,from);return source.slice(start,end);}
// Live 24 Dec 2026: ranking ~65 companies signed the whole Profile and market section once per company
// (10 ms each, 576 times in one page load), and the page check hashed every company on every redraw.
test('one ranking pass works the strategy out once, and the next pass sees a changed strategy',()=>{
 let strategy='A',signed=0,compared=0;
 const ctx={discovery:{},fingerprint:()=>{signed++;return strategy;},sameStrategyFingerprint:(a,b)=>{compared++;return a===b;},Map};
 vm.createContext(ctx);vm.runInContext(part('let strategyReading=null;','function candidateIsActionable'),ctx);
 const rows=Array.from({length:60},(_,i)=>({strategyFingerprint:i%2?'A':'B'})),pass=()=>ctx.withOneStrategyReading(()=>rows.map(ctx.companyStrategyCurrent));
 assert.deepEqual(pass(),rows.map(row=>row.strategyFingerprint==='A'));assert.equal(signed,1);assert.equal(compared,2);
 strategy='B';assert.deepEqual(pass(),rows.map(row=>row.strategyFingerprint==='B'),'nothing is kept between passes');
 assert.throws(()=>ctx.withOneStrategyReading(()=>{throw Error('x');}));strategy='A';
 assert.equal(ctx.companyStrategyCurrent({strategyFingerprint:'A'}),true,'a failed pass leaves no reading behind');
 ctx.discovery.needsRefresh=true;assert.equal(ctx.companyStrategyCurrent({}),false);
});
test('the page check revision moves with the contents only',()=>{
 const ctx={Map,JSON,Object,Array,Math};vm.createContext(ctx);vm.runInContext(part('const qualityContents=new Map();','function discoveryQualityContext'),ctx);
 const list=[{domain:'a.example',people:[{id:'1',kept:false}]}],read=()=>ctx.discoveryQualityRevision('candidates',list);
 const first=read();assert.equal(read(),first);
 list[0].people[0].kept=true;const second=read();assert.notEqual(second,first,'an edit inside a company counts');
 list[0]={people:list[0].people,domain:'a.example'};assert.equal(read(),second,'reordered keys do not');
 assert.equal(read(),second);list[0].people[0].kept=false;assert.equal(read(),first,'an undone edit is the same contents again');
});
