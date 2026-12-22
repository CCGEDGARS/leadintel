import test from 'node:test';
import assert from 'node:assert/strict';
import {D1Fixture} from './writing-reference-fixture.mjs';
import {messagesHubSummary} from '../src/messages-hub.js';

function fixture() {
  const DB = new D1Fixture();
  DB.raw.exec(`
    CREATE TABLE monitoring_monitors(id TEXT, workspace_id TEXT, archived INTEGER, enabled INTEGER, workflow_json TEXT);
    CREATE TABLE monitoring_findings(id TEXT, workspace_id TEXT, status TEXT);
    CREATE TABLE monitoring_messages(id TEXT, workspace_id TEXT, status TEXT, recipient TEXT, body TEXT);
    CREATE TABLE email_campaigns(id TEXT, workspace_id TEXT);
    CREATE TABLE studio_versions(workspace_id TEXT, id TEXT, revision INTEGER, kind TEXT);
    CREATE TABLE studio_runs(workspace_id TEXT, id TEXT, status TEXT);
    CREATE TABLE conversation_workflows(id TEXT, workspace_id TEXT, active INTEGER, deleted_at TEXT);
    CREATE TABLE conversation_plans(id TEXT, workspace_id TEXT, status TEXT);
    CREATE TABLE gmail_messages(id TEXT, workspace_id TEXT, status TEXT);
    CREATE TABLE gmail_replies(id TEXT, workspace_id TEXT);
  `);
  return DB;
}

test('hub summary counts each kind of outreach for one workspace only', async () => {
  const DB = fixture();
  DB.raw.exec(`
    INSERT INTO monitoring_monitors VALUES('m1','w1',0,1,'{"messageMode":"automatic"}'),('m2','w1',0,0,'{"messageMode":"draft"}'),('m3','w1',1,1,'{"messageMode":"automatic"}'),('mx','w2',0,1,'{"messageMode":"automatic"}');
    INSERT INTO monitoring_findings VALUES('f1','w1','new'),('f2','w1','reviewed'),('fx','w2','new');
    INSERT INTO monitoring_messages VALUES('a','w1','draft','x@y.test','secret body'),('b','w1','sent','x@y.test',''),('c','w1','held','x@y.test','');
    INSERT INTO email_campaigns VALUES('c1','w1'),('cx','w2');
    INSERT INTO studio_versions VALUES('w1','t1',1,'template'),('w1','t1',2,'template'),('w1','s1',1,'campaign');
    INSERT INTO studio_runs VALUES('w1','s1','active');
    INSERT INTO conversation_workflows VALUES('p1','w1',1,NULL),('p2','w1',1,'2026-12-01'),('p3','w1',0,NULL);
    INSERT INTO conversation_plans VALUES('pl1','w1','active'),('pl2','w1','stopped');
    INSERT INTO gmail_messages VALUES('g1','w1','sent'),('g2','w1','sent'),('g3','w1','failed'),('g4','w1','sending');
    INSERT INTO gmail_replies VALUES('r1','w1');
  `);
  const env = {DB, AUTOMATIC_GMAIL_DELIVERY_MODE: 'enabled', OUTBOUND_RECIPIENT_LOCK: 'test_only', OUTBOUND_TEST_RECIPIENTS: 'a@test.example, B@test.example'};
  const s = await messagesHubSummary(env, 'w1');
  assert.deepEqual(s.triggers, {monitors: 2, active: 1, automatic: 1, newFindings: 1, draftsToReview: 2, sent: 1});
  assert.deepEqual(s.campaigns, {buyerCampaigns: 1, studioTemplates: 1, studioCampaigns: 1, running: 1});
  assert.deepEqual(s.followUps, {presets: 1, activePlans: 1, sentEmails: 2, replies: 1});
  assert.deepEqual(s.delivery, {automatic: true, testOnly: true, testRecipients: 2});
  const text = JSON.stringify(s);
  assert.doesNotMatch(text, /x@y\.test|secret body|test\.example/);
});

test('hub summary reports manual-only delivery and survives a missing table', async () => {
  const DB = fixture();
  DB.raw.exec('DROP TABLE studio_runs');
  const s = await messagesHubSummary({DB}, 'w1');
  assert.equal(s.campaigns, null);
  assert.deepEqual(s.triggers, {monitors: 0, active: 0, automatic: 0, newFindings: 0, draftsToReview: 0, sent: 0});
  assert.deepEqual(s.delivery, {automatic: false, testOnly: false, testRecipients: 0});
});
