import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseComparator, parseCsv, score, normName } from '../scripts/score-step4-benchmark.mjs';

const denmark = parseComparator(readFileSync(new URL('../docs/benchmarks/ercon-denmark-step4-2026-12-03.md', import.meta.url), 'utf8'));

// Same header and quoting as company-lists.js csv() (BOM, all cells quoted).
const exportCsv = rows => '﻿' + [['Rank', 'Company', 'Website', 'Company fit score'], ...rows]
  .map(r => r.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\r\n');

test('Denmark comparator: 20 rows (CPH Steel removed), 18 targets, two proposed exclusions', () => {
  assert.equal(denmark.length, 20);
  assert.deepEqual(denmark.filter(e => e.exclusion).map(e => e.id), [16, 21]);
  assert.deepEqual(denmark.find(e => e.id === 3).domains, ['mth.com']);
  assert.deepEqual(denmark.find(e => e.id === 1).domains, [], 'press sources are not company domains');
});

test('names match across legal forms, Danish letters and punctuation', () => {
  assert.equal(normName('Pihl & Søn A/S'), normName('Pihl & Søn'));
  assert.equal(normName('MT Højgaard Danmark'), normName('MT Hojgaard'));
  assert.equal(normName('A. Enggaard A/S'), 'a enggaard');
});

test('scores a run: domain and name matches, exclusion leak, extras kept apart', () => {
  const kept = parseCsv(exportCsv([
    [1, 'MT Højgaard A/S', 'https://mth.dk', 91],          // name match (different TLD)
    [2, 'Vesti Olsen & Hansen ApS', 'https://www.vesti-olsen.dk/', 88], // domain + name
    [3, 'KONCEPTHAL', 'koncepthal.dk', 85],
    [4, 'Rala Steel ApS', 'https://ralasteel.dk', 82],
    [5, 'Vinderup Kleinsmedie', 'https://vinderup-kleinsmedie.dk', 80], // exclusion leak
    [6, 'Some Steel Hall Builder', 'https://example-hal.dk', 78],       // extra
    [7, '=cmd()', 'https://evil.example', 70],                          // formula-like cell
  ]));
  const r = score(denmark, kept);
  assert.equal(r.keptCount, 7);
  assert.equal(r.targetCount, 18);
  assert.deepEqual(r.hits.map(h => h.id).sort((a, b) => a - b), [3, 10, 11, 18]);
  assert.deepEqual(r.leaks.map(l => l.id), [21]);
  assert.equal(r.extras.length, 2);
  assert.equal(r.misses.length, 14);
  assert.deepEqual(r.byTier, { A: { targets: 8, kept: 1 }, B: { targets: 7, kept: 2 }, C: { targets: 3, kept: 1 } });
});

test('one exported row never counts for two comparator entries', () => {
  const kept = parseCsv(exportCsv([[1, 'DS Flexhal', 'https://ds-flexhal.dk', 90]]));
  const r = score(denmark, kept);
  assert.equal(r.hits.length + r.leaks.length, 1);
  assert.equal(r.hits[0].id, 9);
});

test('a parenthesized comparator alias matches an export that uses it (Codex P2, 10 Dec)', () => {
  const r = score(denmark, parseCsv(exportCsv([[1, 'TOTALHAL', '', 84]])));
  assert.deepEqual(r.hits.map(h => h.id), [11]);
  assert.equal(r.extras.length, 0);
});

test('a short normalized fragment never credits a different company (Codex P2, 10 Dec)', () => {
  // "DS Gruppen" normalizes to "ds"; the comparator distinguishes it from DS Flexhal.
  const r = score(denmark, parseCsv(exportCsv([[1, 'DS Gruppen', 'https://ds-gruppen.dk', 83]])));
  assert.equal(r.hits.length, 0);
  assert.deepEqual(r.extras.map(e => e.company), ['DS Gruppen']);
});

test('a CSV without a Company column is refused with a clear message', () => {
  assert.throws(() => parseCsv('"Name","URL"\r\n"x","y"'), /Download CSV/);
});

test('a removed comparator entry (CPH Steel, bankrupt Aug 2026) no longer counts toward recall', () => {
  assert.equal(denmark.some(e => e.id === 17), false);
  const r = score(denmark, parseCsv(exportCsv([[1, 'CPH Steel', 'https://cphsteel.dk', 85]])));
  assert.equal(r.hits.length, 0);
});
