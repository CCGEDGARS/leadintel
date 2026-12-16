import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseComparator, parseCsv, score } from './score-step4-benchmark.mjs';

test('named exclusions are leaks without changing Danish recall or absorbing unrelated names', () => {
  const benchmark = readFileSync(new URL('../docs/benchmarks/ercon-denmark-step4-2026-12-03.md', import.meta.url), 'utf8');
  const kept = parseCsv('Company\nNCC Danmark\nBravida Danmark A/S\nWicotec Kirkebjerg A/S\nKemp & Lauritzen\nDS Stålkonstruktion\nCPH Steel\n');
  const result = score(parseComparator(benchmark), kept);
  assert.equal(result.targetCount, 18);
  assert.equal(result.keptRecall, 1 / 18);
  assert.deepEqual(result.leaks.map(x => x.name).sort(),
    ['Bravida Danmark', 'DS Stålkonstruktion', 'Kemp & Lauritzen', 'Wicotec Kirkebjerg']);
  assert.deepEqual(result.extras.map(x => x.company), ['CPH Steel']);
});
