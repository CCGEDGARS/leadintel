const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const load = () => import(path.join(root, 'scripts/fingerprint-static-assets.mjs'));

function fixture(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fingerprint-'));
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
  return dir;
}

test('local scripts and stylesheets get a content fingerprint at the end of the query', async () => {
  const { fingerprintHtml } = await load();
  const dir = fixture({ 'a.js': 'one', 'b.css': 'two', 'c.js': 'three' });
  const html = '<link rel="stylesheet" href="b.css"><script src="a.js?v=1&amp;x=2"></script><script defer src="c.js?audit=20261207-v1"></script>';
  const out = fingerprintHtml(html, dir);
  assert.equal(out.count, 3);
  assert.match(out.html, /href="b\.css\?b=[0-9a-f]{12}"/);
  assert.match(out.html, /src="a\.js\?v=1&amp;x=2&b=[0-9a-f]{12}"/);
  // Hand-written release markers stay first; the fingerprint is last.
  assert.match(out.html, /src="c\.js\?audit=20261207-v1&b=[0-9a-f]{12}"/);
});

test('a changed file gets a new URL and an unchanged file keeps its URL', async () => {
  const { fingerprintHtml } = await load();
  const dir = fixture({ 'a.js': 'one', 'b.js': 'same' });
  const html = '<script src="a.js"></script><script src="b.js"></script>';
  const first = fingerprintHtml(html, dir).html;
  fs.writeFileSync(path.join(dir, 'a.js'), 'changed');
  const second = fingerprintHtml(html, dir).html;
  const url = (out, name) => out.match(new RegExp(`src="(${name}[^"]*)"`))[1];
  assert.notEqual(url(first, 'a.js'), url(second, 'a.js'));
  assert.equal(url(first, 'b.js'), url(second, 'b.js'));
});

test('external URLs are left alone and an earlier fingerprint is replaced, not doubled', async () => {
  const { fingerprintHtml } = await load();
  const dir = fixture({ 'a.js': 'one' });
  const html = '<link href="https://fonts.googleapis.com/css2?family=DM+Sans" rel="stylesheet"><script src="//cdn.example/x.js"></script><script src="a.js?b=000000000000"></script>';
  const out = fingerprintHtml(html, dir);
  assert.equal(out.count, 1);
  assert.match(out.html, /href="https:\/\/fonts\.googleapis\.com\/css2\?family=DM\+Sans"/);
  assert.match(out.html, /src="\/\/cdn\.example\/x\.js"/);
  assert.equal((out.html.match(/b=/g) || []).length, 1);
});

test('a page that loads a file missing from the artifact refuses the build', async () => {
  const { fingerprintFile } = await load();
  const dir = fixture({ 'index.html': '<script src="gone.js?v=1"></script>' });
  assert.throws(() => fingerprintFile(path.join(dir, 'index.html')), /not in the artifact: gone\.js/);
});

test('every script and stylesheet the customer page loads exists, so the build can fingerprint all of them', async () => {
  const { fingerprintHtml } = await load();
  const html = fs.readFileSync(path.join(root, 'customer/index.html'), 'utf8');
  const out = fingerprintHtml(html, path.join(root, 'customer'), { hash: () => 'f'.repeat(12) });
  assert.deepEqual(out.missing, []);
  assert.ok(out.count > 50, `expected the customer page's scripts, got ${out.count}`);
});

test('the build fingerprints the customer pages and the host serves fingerprinted URLs as immutable', () => {
  const build = fs.readFileSync(path.join(root, 'scripts/build-vercel-static.sh'), 'utf8');
  assert.match(build, /node scripts\/fingerprint-static-assets\.mjs \.vercel-static\/customer\/index\.html/);
  // Fingerprints must be computed after the release SHA is written into the HTML.
  assert.ok(build.indexOf('fingerprint-static-assets') > build.indexOf('__LEADINTEL_RELEASE_SHA__'));
  // The live Vercel project uses Root Directory=/customer, so customer/vercel.json governs it.
  const vercel = JSON.parse(fs.readFileSync(path.join(root, 'customer/vercel.json'), 'utf8'));
  assert.equal(vercel.headers.length, 1);
  const rule = vercel.headers[0];
  assert.equal(rule.source, '/customer/(.*)\\.(js|css)');
  assert.deepEqual(rule.has, [{ type: 'query', key: 'b' }]);
  assert.deepEqual(rule.headers, [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }]);
  // HTML and unfingerprinted files keep the host's revalidating default.
  assert.ok(!/html/.test(rule.source));
});
