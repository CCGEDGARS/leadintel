import test from 'node:test';
import assert from 'node:assert/strict';
import {scoutBillingHold,settlePendingReasoning} from '../src/scout-discovery.js';
// Live Denmark Scout list 22 Dec 2026: one review call left pending at a lease end
// stopped the list after 12 checks with "Usage is unconfirmed", although its
// worst-case reservation was already on the $5 ledger.
test('a reasoning call left pending by an ended lease is charged at its reservation, not held',()=>{
 const state={scoutReasoningPending:[48],reasoningSpend:{used:340318,limit:5000000}};
 assert.equal(scoutBillingHold(state),'');
 settlePendingReasoning(state);
 assert.deepEqual(state.scoutReasoningPending,[]);
 assert.equal(state.reasoningSpend.used,340318);
});
test('usage above the reservation still holds the list',()=>{
 assert.equal(scoutBillingHold({scoutReasoningHold:true}),'scout_spend_unknown');
 assert.equal(scoutBillingHold({scoutAudit:{stop:'scout_spend_unknown',receipts:[]}}),'scout_spend_unknown');
});
