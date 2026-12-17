const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const engine = require('../delivery-engine.js');

const source = fs.readFileSync(path.join(__dirname, '..', 'delivery-ui.js'), 'utf8')
  .replace(/^import .*$/gm, '').split('\ninitDelivery();')[0];
const key = 'leadintel_customer_v2_delivery';
const company = {id:'c', workspace_id:'w', normalized_domain:'example.test'};
const compact = {selectedDomain:'example.test', selectedPackageKey:'package-1'};
const record = {
  id:'history-1', domain:company.normalized_domain, personId:'person-1',
  recipientEmail:'person@example.test', sentAt:'2026-12-10T09:00:00Z',
  approvedAt:'2026-12-09T08:00:00Z', subject:'Fixture', bodyText:'Test only'
};
const snapshot = {
  workspace_id:'w', company_id:'c', activity_type:'email.sent',
  metadata:{delivery_record:engine.crmRecordSnapshot(record, 'w')}
};

// Run the real UI read, owner checks, merge and save. No network or provider calls.
function fixture(initial, activities = []) {
  const values = new Map([[key, JSON.stringify(initial)]]);
  const writes = [];
  const bridge = {
    session:{authenticated:true, user:{id:'u'}}, workspace:{id:'w'}, ready:true,
    listCrmCompanies:async () => ({ok:true, companies:[company]}),
    getCrmCompany:async () => ({ok:true, company, activities})
  };
  const ctx = vm.createContext({
    localStorage:{
      getItem:k => values.get(k) ?? null,
      setItem(k,v) { writes.push(k); values.set(k,v); }
    },
    document:{getElementById:() => null},
    window:{LeadIntelServerBridge:bridge, addEventListener() {}},
    LeadIntelDelivery:engine, LeadIntelOutreach:globalThis.LeadIntelOutreach
  });
  const api = vm.runInContext(source + `
    renderSync = renderAll = () => {};
    ({refresh:refreshDeliveryHistory, acknowledged:() => deliverySyncAcknowledged,
      error:() => deliverySyncError})
  `, ctx);
  return {...api, bridge, writes, read:() => JSON.parse(values.get(key))};
}

test('late empty CRM history leaves a compact saved selection byte-for-byte unchanged', async () => {
  const f = fixture(compact);
  await f.refresh();
  assert.ok(f.acknowledged(), f.error());
  assert.deepEqual(f.writes, []);
  assert.deepEqual(f.read(), compact);
});

test('new CRM history saves once, keeps pending work and is quiet after reopening', async () => {
  const pendingSync = [{id:'p',workspaceId:'w',userId:'u',domain:compact.selectedDomain,activity:{id:'p'}}];
  const f = fixture({...compact,pendingSync}, [snapshot]);
  await f.refresh();
  assert.ok(f.acknowledged(), f.error());
  assert.deepEqual(f.writes, [key]);
  assert.equal(f.read().opportunities[0].id, record.id);
  assert.deepEqual(f.read().pendingSync, pendingSync);
  assert.equal(f.read().selectedPackageKey, compact.selectedPackageKey);
  const reopened = fixture(f.read(), [snapshot]);
  await reopened.refresh();
  assert.ok(reopened.acknowledged(), reopened.error());
  assert.deepEqual(reopened.writes, []);
});

test('a different workspace cannot populate or rewrite the compact selection', async () => {
  const f = fixture(compact, [{...snapshot,workspace_id:'other'}]);
  await f.refresh();
  assert.ok(f.acknowledged(), f.error());
  assert.deepEqual(f.writes, []);
  assert.deepEqual(f.read(), compact);
});

test('a delayed response after a workspace switch cannot persist the old history', async () => {
  const f = fixture(compact);
  let deliver, started;
  const waiting = new Promise(resolve => { started = resolve; });
  f.bridge.getCrmCompany = () => new Promise(resolve => { deliver = resolve; started(); });
  const read = f.refresh();
  await waiting;
  f.bridge.workspace = {id:'other'};
  deliver({ok:true,company,activities:[snapshot]});
  await read;
  assert.equal(f.acknowledged(), false);
  assert.deepEqual(f.writes, []);
  assert.deepEqual(f.read(), compact);
});

test('reading an existing compact record preserves its local fields and does not rewrite it', async () => {
  const local = {...compact,opportunities:[{...record,localNote:'kept'}]};
  const f = fixture(local, [snapshot]);
  await f.refresh();
  assert.ok(f.acknowledged(), f.error());
  assert.deepEqual(f.writes, []);
  assert.deepEqual(f.read(), local);
});
