import test from 'node:test';
import assert from 'node:assert/strict';
import {governmentSources,tedNotices,cpvDivisions} from '../src/government-sources.js';

const json=(body,status=200)=>({ok:status<400,status,json:async()=>body});
const statbank={dataset:{dimension:{id:['BRANCHEDB0710TIL127','Tid'],size:[1,1],BRANCHEDB0710TIL127:{category:{index:{'251100':0}}},Tid:{category:{index:{'2024':0}}}},size:[1,1],value:[812]}};
const now=Date.parse('2026-12-22T20:00:00Z');
function routes(map){const calls=[];return {calls,fetch:async(url,init={})=>{calls.push({url:String(url),init});for(const [key,answer]of Object.entries(map))if(String(url).includes(key))return typeof answer==='function'?answer(url,init):answer;throw Error('offline');}};}

test('Denmark market research checks StatBank, CVR and TED side by side and dates the answer',async()=>{
 const r=routes({'statbank':json(statbank),'datacvr':json({enhedsliste:[{virksomhedsnavn:'Stål A/S',cvrnummer:'12345678'}],antalResultater:140}),
  'ted.europa.eu':json({totalNoticeCount:37,notices:[{'publication-number':'123456-2026','publication-date':'2026-11-03+01:00','notice-title':{eng:'Steel works'},'buyer-name':{dan:['Vejdirektoratet']}}]})});
 const out=await governmentSources({market:'Denmark',industries:'25',keyword:'stålkonstruktion',cpv:'44,45'},{fetch:r.fetch,now});
 assert.equal(out.status,'complete');assert.equal(out.checkedAt,'2026-12-22T20:00:00.000Z');
 assert.deepEqual(out.sources.map(s=>[s.id,s.status,s.count]),[['statbank','checked',812],['cvr','checked',140],['ted','checked',37]]);
 assert.deepEqual(out.sources[2].examples[0],{id:'123456-2026',date:'2026-11-03',title:'Steel works',buyer:'Vejdirektoratet'});
 const ted=JSON.parse(r.calls.find(c=>c.url.includes('ted')).init.body);
 assert.equal(ted.query,'buyer-country=DNK AND classification-cpv IN (44000000 45000000) AND publication-date>=20251222');
});

test('an unreachable site is shown as unreachable, never as zero, and the others still answer',async()=>{
 const r=routes({'statbank':json(statbank),'datacvr':json({},503),'ted.europa.eu':json({message:'bad query'},400)});
 const out=await governmentSources({market:'Denmark',industries:'25',keyword:'stål',cpv:'45'},{fetch:r.fetch,now});
 assert.equal(out.status,'partial');
 assert.deepEqual(out.sources.map(s=>s.status),['checked','unreachable','unreachable']);
 for(const s of out.sources.slice(1))assert.equal(s.count,undefined,'No invented figure');
});

test('an empty answer is no_record, and an unexpected TED shape is unreachable',async()=>{
 assert.equal((await tedNotices({cpv:'45',now},{fetch:async()=>json({totalNoticeCount:0,notices:[]})})).status,'no_record');
 assert.equal((await tedNotices({cpv:'45',now},{fetch:async()=>json({total:5})})).status,'unreachable');
 assert.equal((await tedNotices({cpv:'',now},{fetch:async()=>{throw Error('must not call');}})).status,'not_run');
});

test('a slow site cannot hold market research past its own deadline',{timeout:15000},async()=>{
 const hang=()=>new Promise(()=>{});
 // AbortSignal.timeout does not keep the process alive on its own; hold the loop open for the deadline.
 const keep=setTimeout(()=>{},10000),started=Date.now();
 const out=await tedNotices({cpv:'45',now},{fetch:hang});clearTimeout(keep);
 assert.equal(out.status,'unreachable');assert.ok(Date.now()-started<9500);
});

test('other markets are unsupported and CPV input is bounded',async()=>{
 assert.equal((await governmentSources({market:'Germany'},{fetch:async()=>{throw Error('no');}})).status,'unsupported');
 assert.deepEqual(cpvDivisions('45, 44,x,00,451'),['44','45']);
});
