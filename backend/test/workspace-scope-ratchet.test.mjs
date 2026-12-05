import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';

// Security review, 5 Dec 2026: the full scan of SQL against workspace-scoped
// tables found no cross-tenant hole — every unscoped statement is a reviewed
// safe idiom (claim-then-id lease runners, server-generated ids, signed
// webhooks). This ratchet keeps that verdict true: a NEW unscoped statement
// fails here until it is reviewed and the allowlist is updated deliberately.
test('no new unscoped SQL statements on tenant tables',()=>{
 const out=execFileSync(process.execPath,[new URL('../../scripts/scan-workspace-scope.mjs',import.meta.url).pathname],{encoding:'utf8'});
 assert.match(out,/No new unscoped statements/);
});
