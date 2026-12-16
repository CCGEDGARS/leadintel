// Offline comparison only. Keep the general scorer and non-Denmark cases independent.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { parseComparator, parseCsv, score } from './score-step4-benchmark.mjs';

const activeFile = new URL('../docs/benchmarks/ercon-denmark-step4-2026-12-03.md', import.meta.url);
const historyFile = new URL('../docs/benchmarks/ercon-denmark-step4-v1.md', import.meta.url);
const historical = parseComparator(readFileSync(historyFile, 'utf8'));

export function compareDenmark(input, activeText = readFileSync(activeFile, 'utf8')) {
  const active = parseComparator(activeText);
  // #1322 retired only KPC and Davidsen Partnere. Compare identities, not just totals.
  const expected = historical.filter(row => row.id !== 7 && row.id !== 8);
  // Named exclusions can grow separately without changing the numbered reference rows.
  const numbered = active.filter(row => !row.exclusion || Number.isInteger(row.id));
  // A formatting change to the prose must not silently disable the audit.
  if (active.filter(row => row.named).length !== 4) {
    throw new Error('Review the four named Denmark exclusions before scoring.');
  }
  const targetIds = historical.filter(row => !row.exclusion).map(row => row.id);
  if (!isDeepStrictEqual(targetIds, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 18, 19, 20]) ||
      !isDeepStrictEqual(historical.filter(row => row.exclusion).map(row => row.id), [16, 21]) ||
      !isDeepStrictEqual(numbered, expected)) {
    throw new Error('Denmark reference lists changed. Review the identities and version the comparison before scoring.');
  }
  const kept = parseCsv(input.toString());
  return {
    exportSha256: createHash('sha256').update(input).digest('hex'),
    active: score(active, kept),
    historicalV1: score(historical, kept),
  };
}

function summary(label, result) {
  const tiers = Object.entries(result.byTier).map(([tier, t]) => tier + ' ' + t.kept + '/' + t.targets);
  return label + ' · ' + result.hits.length + '/' + result.targetCount +
    ' (' + (100 * result.keptRecall).toFixed(2) + '%) · ' + tiers.join(' · ') +
    ' · Exclusions kept ' + result.leaks.length + ' · Unmatched ' + result.extras.length;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const paths = args.filter(arg => arg !== '--json');
  if (paths.length !== 1 || paths[0].startsWith('--')) {
    console.error('Usage: node scripts/score-step4-denmark.mjs <export.csv> [--json]');
    process.exit(2);
  }
  const report = compareDenmark(readFileSync(paths[0]));
  if (args.includes('--json')) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log('Denmark · kept recall · ' + report.active.keptCount + ' exported companies');
    console.log(summary('Active', report.active));
    console.log(summary('Historical v1', report.historicalV1));
    if (report.active.leaks.length) console.log('Active exclusions kept: ' + report.active.leaks.map(x => x.as).join(', '));
    console.log('Export SHA-256', report.exportSha256);
    console.log('Use --json for row details. Review exclusions and unmatched companies manually.');
  }
}
