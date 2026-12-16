import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseComparator } from '../scripts/score-step4-benchmark.mjs';
import { compareDenmark } from '../scripts/score-step4-denmark.mjs';

const active = readFileSync(new URL('../docs/benchmarks/ercon-denmark-step4-2026-12-03.md', import.meta.url), 'utf8');
const original = readFileSync(new URL('../docs/benchmarks/ercon-denmark-step4-v1.md', import.meta.url), 'utf8');
const csv = 'Company,Website\r\n"Nordstern ApS",nordstern.dk\r\nKPC,\r\nDavidsen Partnere,\r\nDS Stålkonstruktion,ds-staal.dk\r\nCPH Steel,\r\n';

test('historical numbered rows match the pre-#1322 revision b6515e9', () => {
  const rows = original.split(/\r?\n/).filter(line => /^\| \d+ /.test(line));
  const digest = createHash('sha256').update(rows.join('\n') + '\n').digest('hex');
  assert.equal(digest, 'd0568fde29528f9af17ecfe1cfe7923621913652f4928a05db2f61015a98377c');
});

test('same export scores different hits independently without reinstating dissolved companies', () => {
  const { active, historicalV1 } = compareDenmark(csv);
  assert.deepEqual(active.hits.map(h => h.id), [4]);
  assert.deepEqual(historicalV1.hits.map(h => h.id), [4, 7, 8]);
  assert.equal(active.keptRecall, 1 / 16);
  assert.equal(historicalV1.keptRecall, 3 / 18);
  for (const result of [active, historicalV1]) {
    assert.deepEqual(result.leaks.map(h => h.id), [16]);
    assert.ok(result.extras.some(e => e.company === 'CPH Steel'));
  }
  const single = compareDenmark('Company\nNordstern\n');
  assert.equal(single.historicalV1.hits.length, 1);
  assert.equal(single.active.hits.length, 1);
});

test('all 18 historical targets reconcile with the approved 16 and the same two exclusions', () => {
  const all = parseComparator(original);
  const report = compareDenmark('Company\n' + all.map(e => e.name).join('\n'));
  for (const [result, counts] of [[report.active, [6, 7, 3]], [report.historicalV1, [8, 7, 3]]]) {
    assert.equal(result.keptRecall, 1);
    assert.deepEqual(Object.values(result.byTier).map(t => t.kept), counts);
    assert.deepEqual(result.leaks.map(h => h.id), [16, 21]);
  }
  assert.deepEqual(report.active.extras.map(e => e.company), ['KPC', 'Davidsen Partnere']);
});

test('refuse a changed or duplicated target even when totals agree', () => {
  for (const changed of [active.replace('| 2 |', '| 1 |'), active.replace('| Nordstern |', '| Other |')]) {
    assert.throws(() => compareDenmark(csv, changed), /reference/i);
  }
  assert.throws(() => compareDenmark('Rank\n1'), /Company/);
});

test('CLI reports both scores for one unchanged file outside the repository', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'step4-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(join(cwd, 'list.csv'), csv);
  const script = fileURLToPath(new URL('../scripts/score-step4-denmark.mjs', import.meta.url));
  const run = (...args) => execFileSync(process.execPath, [script, 'list.csv', ...args], { cwd, encoding: 'utf8' });
  const result = JSON.parse(run('--json'));
  const text = run();
  assert.match(text, /Active.*1\/16.*Exclusions kept 1 · Unmatched 3/);
  assert.match(text, /Active exclusions kept: DS Stålkonstruktion/);
  assert.match(text, /Historical v1.*3\/18/);
  assert.equal(result.exportSha256, createHash('sha256').update(csv).digest('hex'));
  assert.ok(text.includes(result.exportSha256));
  assert.equal(readFileSync(join(cwd, 'list.csv'), 'utf8'), csv);
});

test('active named exclusions and the original numeric controls stay distinct', () => {
  const input = 'Company\nNCC Danmark\nBravida Danmark A/S\nKemp & Lauritzen\nStark\nBygma\nDS Stålkonstruktion\n';
  const { active, historicalV1 } = compareDenmark(input);
  assert.equal(active.keptRecall, 1 / 16);
  assert.equal(historicalV1.keptRecall, 1 / 18);
  assert.deepEqual(active.leaks.map(x => x.as).sort(), input.trim().split('\n').slice(2).sort());
  assert.deepEqual(active.extras, []);
  assert.deepEqual(historicalV1.leaks.map(x => x.id), [16]);
  assert.equal(historicalV1.extras.length, 4);
});

test('named exclusions allow Danish legal forms but never fragment or foreign matches', () => {
  const extras = ['Stark Industries', 'Bygma Logistics', 'Kemp', 'Bravida Sverige AB', 'Wicotec Kirkebjerg', 'Stark (Tools)'];
  const names = ['STARK Danmark A/S', 'Bygma ApS', 'Kemp og Lauritzen A/S', 'Bravida'];
  const report = compareDenmark('Company\n' + [...extras, ...names].join('\n'));
  assert.deepEqual(report.active.extras.map(x => x.company), extras);
  assert.deepEqual(report.active.leaks.map(x => x.as).sort(), names.sort());
});

test('changing the exclusion format cannot silently turn off the named checks', () => {
  assert.throws(() => compareDenmark(csv, active.replace("builders' merchants", 'merchants')), /named Denmark exclusions/);
  const duplicated = active.replace('Stark, Bygma', 'Stark, STARK Danmark A/S, Bygma');
  assert.equal(compareDenmark('Company\nStark\n', duplicated).active.leaks.length, 1);
});
