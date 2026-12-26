import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const fixture = new URL('../docs/benchmarks/denmark-offers-synthetic.json', import.meta.url);
const script = new URL('../scripts/score-step4-denmark-offers.mjs', import.meta.url);
const read = () => JSON.parse(readFileSync(fixture, 'utf8'));
const csv = (...rows) => '\uFEFF"Rank","Company","Website","Company fit score"\r\n' +
  rows.map(([name, site], i) => [i+1, '"'+name+'"', '"'+site+'"', 80].join(',')).join('\r\n');
const empty = csv();
const workforce = csv(['Fjordfixture, Drift','https://www.crew.example/team'],
  ['Fjordfixture Drift','crew.example'], ['Oakfixture Tømrer','timber.example'],
  ['Oakfixture Tømrer Erhverv','hybrid.example'], ['Outside','extra.example']);
const steel = csv(['Rivetfixture Haller','packages.example'], ['Beamfixture Montage','both.example'],
  ['Oakfixture Tømrer Erhverv','hybrid.example'], ['Arcfixture Værksted','overflow.example']);

test('same market, independent offers, unique hits, leaked carpenter and unjudged extras', async () => {
  const {scoreOffers} = await import(script);
  const {workforceRental:w, steelManufacturing:s} = scoreOffers(read(), workforce, steel);
  assert.deepEqual(w.hits.map(x=>x.id), [1]);
  assert.deepEqual(w.leaks.map(x=>x.id), [4]);
  assert.deepEqual(w.misses.map(x=>x.id), [3,7]);
  assert.equal(w.duplicates.length, 1);
  assert.equal(w.outside.length, 1);
  assert.equal(w.pending[0].id, 5);
  assert.equal(w.pending[0].kept, true);
  assert.equal(w.keptRecall, 1/3);
  assert.equal(w.judgedPrecision, 1/2);
  assert.equal(w.judgedShare, 2/4);
  assert.deepEqual(s.hits.map(x=>x.id), [2,3,5]);
  assert.equal(s.pending[0].id, 7);
  assert.equal(s.keptRecall, 1);
  assert.equal(s.judgedPrecision, 1);
  assert.equal(s.judgedShare, 3/4);
  assert.equal(s.leaks.length, 0);
});

test('blank labels stay pending even when an exported company scored 80', async () => {
  const {scoreOffers} = await import(script);
  const data = read();
  for (const row of data.companies) row.workforceRental = row.steelManufacturing = null;
  const w = scoreOffers(data, workforce, empty).workforceRental;
  assert.equal(w.pending.length, 7);
  assert.equal(w.keptRecall, null);
  assert.equal(w.judgedPrecision, null);
  assert.equal(w.judgedShare, 0);
  assert.deepEqual([w.hits,w.leaks,w.misses],[[],[],[]]);
  const s = scoreOffers(read(),empty,empty).steelManufacturing;
  assert.equal(s.keptRecall, 0);
  assert.equal(s.judgedPrecision, null);
  assert.equal(s.judgedShare, null);
});

test('a similar name, a subdomain or an unrelated URL cannot earn a match', async () => {
  const {scoreOffers} = await import(script);
  const data = read(), kept = csv(...['', 'portal.example/crew.example','branch.crew.example',
    'https://crew.example@foreign.example','https://crew.example.invalid'].map(site=>['Fjordfixture Drift',site]));
  const w = scoreOffers(data, kept, empty).workforceRental;
  assert.equal(w.hits.length, 0);
  assert.equal(w.outside.length, 2);
  assert.equal(w.invalid.length, 2);
  assert.equal(w.leaks[0].id, 6);
});

test('quoted export fields preserve row boundaries and only valid sites count', async () => {
  const {scoreOffers} = await import(script);
  const csvText = [
    '"Company","Website","Reason, evidence"',
    '"Fjordfixture ""Drift""","WWW.CREW.EXAMPLE.","First line',
    'Second line, same row"',
    '"Arcfixture","bad..example",""',
    '"Oakfixture","https://timber.example",'
  ].join('\r\n');
  const w = scoreOffers(read(), csvText, empty).workforceRental;
  assert.equal(w.exportedRows, 3);
  assert.equal(w.invalid.length, 1);
  assert.equal(w.outside.length, 0);
  assert.deepEqual(w.hits.map(x=>x.id), [1]);
  assert.deepEqual(w.leaks.map(x=>x.id), [4]);
});

test('malformed benchmarks and exports fail closed', async () => {
  const {scoreOffers} = await import(script);
  for (const patch of [{id:2},{website:'www.packages.example'},{website:''},{workforceRental:'maybe'},
    {steelManufacturing:false},{workforceRental:undefined},{company:''}]) {
    const data=read();
    Object.assign(data.companies[0],patch);
    assert.throws(()=>scoreOffers(data,empty,empty),/benchmark/i);
  }
  for(const bad of ['','Company\nArcfixture','Company,Website\n"broken,crew.example','Company,Website,Website\nA,B,C',
    'Company,Website\nShort', 'Company,Website\nLong,crew.example,extra'])
    assert.throws(()=>scoreOffers(read(),bad,empty),/export|CSV/i);
});

test('CLI reports the exact inputs, offers, and stable site list without editing files', async t => {
  const dir=mkdtempSync(join(tmpdir(),'dk-benchmark-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const args=[fileURLToPath(script),fileURLToPath(fixture)];
  const run=(...paths)=>execFileSync(process.execPath,[...args,...paths],{encoding:'utf8'});
  const w=join(dir,'workforce.csv'), s=join(dir,'steel.csv');
  writeFileSync(w,workforce); writeFileSync(s,steel);
  const result=JSON.parse(run(w,s,'--json'));
  assert.equal(result.workforceRental.keptRecall,1/3);
  assert.equal(result.steelManufacturing.keptRecall,1);
  assert.match(result.benchmarkSha256,/^[a-f0-9]{64}$/);
  assert.notEqual(result.workforceRental.exportSha256,result.steelManufacturing.exportSha256);
  assert.deepEqual(JSON.parse(run('--sites')).onlySites,read().companies.map(c=>c.website));
  assert.match(run(w,s),/Workforce rental[\s\S]*Steel manufacturing/);
  assert.equal(readFileSync(w,'utf8'),workforce);
});

test('one combined export matches aliases for both offers and --sites stays main-only', t => {
  const dir = mkdtempSync(join(tmpdir(), 'dk-alias-'));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const data = read();
  data.companies[0].aliases = ['alt.example', 'crew-other.example'];
  data.companies[4].aliases = ['hybrid-other.example'];
  const labels = join(dir, 'labels.json'), list = join(dir, 'combined.csv');
  writeFileSync(labels, JSON.stringify(data));
  writeFileSync(list, csv(['Fjordfixture Drift', 'https://www.CREW-other.example/jobs'],
    ['Oakfixture Tømrer Erhverv', 'hybrid-other.example']));
  const run = (...args) => JSON.parse(execFileSync(process.execPath, [fileURLToPath(script), labels, ...args]));
  const {workforceRental:w, steelManufacturing:s} = run(list, list, '--json');
  assert.deepEqual(w.hits.map(x=>x.id), [1]);
  assert.equal(w.pending.find(x=>x.id===5).kept, true);
  assert.deepEqual(s.leaks.map(x=>x.id), [1]);
  assert.deepEqual(s.hits.map(x=>x.id), [5]);
  assert.deepEqual(run('--sites').onlySites, data.companies.map(c=>c.website));
});

test('main and alias count once in either order, including the judged share', async () => {
  const {scoreOffers} = await import(script);
  const data = read();
  data.companies[0].aliases = ['alt.example'];
  for (const pair of [['crew.example','alt.example'], ['alt.example','crew.example']]) {
    const list = csv(...pair.map(site=>['Fjordfixture Drift',site]));
    const {workforceRental:w, steelManufacturing:s} = scoreOffers(data, list, list);
    assert.deepEqual(w.hits.map(x=>x.id), [1]);
    assert.deepEqual(s.leaks.map(x=>x.id), [1]);
    assert.equal(w.confirmedYes, 3);
    assert.equal(w.uniqueSites, 1);
    assert.equal(w.judgedShare, 1);
    assert.equal(w.outside.length, 0);
    assert.equal(w.duplicates[0].website, pair[1]);
  }
});

test('aliases cannot overlap other aliases or primary sites in either order', async () => {
  const {scoreOffers} = await import(script);
  for (const [first, second] of [
    [['alt.example'], ['https://www.ALT.example/path']],
    [['packages.example'], []], [[], ['crew.example']],
    [['alt.example', 'www.alt.example'], []], [[''], []], [null, []], ['alt.example', []]
  ]) {
    const data = read();
    data.companies[0].aliases = first;
    data.companies[1].aliases = second;
    assert.throws(()=>scoreOffers(data, empty, empty), /alias|benchmark/i);
  }
});
