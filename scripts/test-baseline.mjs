import { readFileSync, readdirSync } from 'node:fs';
import { run } from 'node:test';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const suite = process.argv[2];
if (!['customer', 'backend'].includes(suite)) {
  console.error('Usage: node scripts/test-baseline.mjs customer|backend');
  process.exit(2);
}
const baseline = JSON.parse(readFileSync(new URL('../tests/known-test-failures.json', import.meta.url), 'utf8'));
const folder = suite === 'customer' ? 'customer/test' : 'backend/test';
const files = readdirSync(new URL('../' + folder + '/', import.meta.url))
  .filter(name => suite === 'customer' ? name.endsWith('.test.js') : /\.test\.m?js$/.test(name))
  .map(name => fileURLToPath(new URL('../' + folder + '/' + name, import.meta.url)));
if (!files.length) throw new Error('No tests found for ' + suite);
process.chdir(suite === 'backend' ? fileURLToPath(new URL('../backend/', import.meta.url)) : root);
const execArgv = suite === 'backend' ? ['--import', fileURLToPath(new URL('../backend/test/register-wasm-loader.mjs', import.meta.url))] : [];
const concurrency = Number(process.env.LEADINTEL_TEST_CONCURRENCY || 4);
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 16) throw new Error('Test concurrency must be between 1 and 16');
const expected = new Set(baseline[suite]);
const failures = new Map(), passed = new Set();
let totals = null;
const testId = d => (d.file ? relative(root, d.file) : '(unknown file)') + ' :: ' + d.name;
for await (const event of run({files, execArgv, concurrency})) {
  const d = event.data;
  if (event.type === 'test:pass' && !d.skip && !d.todo) passed.add(testId(d));
  if (event.type === 'test:fail' && !d.skip && !d.todo && d.details?.error?.failureType !== 'subtestsFailed') {
    failures.set(testId(d), d.details?.error?.cause?.message || d.details?.error?.message || 'test failed');
  }
  if (event.type === 'test:summary' && !d.file) totals = d.counts;
}
if (!totals || !totals.tests || ((totals.failed || totals.cancelled) && !failures.size)) {
  console.error(suite + ': test results were incomplete; refusing to compare the baseline');
  process.exit(2);
}
const added = [...failures].filter(([id]) => !expected.has(id));
const resolved = [...expected].filter(id => !failures.has(id) && passed.has(id));
console.log(JSON.stringify({suite, totals, newFailures: added, newlyPassing: resolved, knownFailures: failures.size - added.length}, null, 2));
process.exitCode = added.length ? 1 : 0;
