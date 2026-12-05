import assert from 'node:assert/strict';
import { test } from 'node:test';

const { TEST_APP, TEST_TARGET, TEST_MAIL, ADMIN_PASSWORD, CRON_SECRET } = process.env;
const admin = { 'x-admin-token': ADMIN_PASSWORD };
const scheduler = { Authorization: `Bearer ${CRON_SECRET}` };

async function call(path, { headers, method, body } = {}) {
  const response = await fetch(TEST_APP + path, {
    method,
    headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  });
  const type = response.headers.get('content-type');
  return { status: response.status, body: type?.includes('json') ? await response.json() : await response.text() };
}

async function ready() {
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      if ((await call('/api/stats')).status === 200) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  assert.fail('Application did not become ready');
}

test('isolated HTTP check, outage, recovery, notifications and status page', { timeout: 90000 }, async () => {
  await ready();
  assert.match((await call('/')).body, /UptimeWatch/);
  assert.match((await call('/status.html')).body, /UptimeWatch/);
  assert.equal((await call('/api/monitors', { headers: { 'x-admin-token': 'incorrect' } })).status, 401);
  assert.equal((await call('/api/cron/run-checks')).status, 401);
  assert.equal((await call('/api/cron/run-checks', { headers: scheduler })).status, 200);

  const statsBefore = (await call('/api/stats')).body.total;
  const create = body => call('/api/monitors', { method: 'POST', headers: admin, body });
  const privateMonitor = await create({ name: 'Private fixture', url: TEST_TARGET + '/redirect' });
  assert.equal(privateMonitor.status, 201);
  assert.equal(privateMonitor.body.monitor.status, 'up');
  const privatePath = '/api/monitors?id=' + privateMonitor.body.monitor.id;
  assert.equal((await call(privatePath)).status, 404);

  const slow = await create({ name: 'Slow keyword', url: TEST_TARGET + '/slow', type: 'keyword', keyword: 'ready', timeout_seconds: 1 });
  assert.equal(slow.status, 201);
  assert.equal(slow.body.monitor.status, 'down');
  const slowDetails = await call('/api/monitors?id=' + slow.body.monitor.id, { headers: admin });
  assert.equal(slowDetails.body.checks[0].error, 'Zaman aşımı');

  const created = await create({
    name: 'Public fixture', url: TEST_TARGET + '/health', is_public: true,
    interval_minutes: 30, timeout_seconds: 2,
    notify_email: 'alerts@example.test', notify_webhook: TEST_TARGET + '/webhook'
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.monitor.status, 'up');
  const path = '/api/monitors?id=' + created.body.monitor.id;
  const check = () => call(path + '&action=check', { method: 'PATCH', headers: admin });

  assert.equal((await call('/api/cron/run-checks', { headers: scheduler })).body.checked, 0);
  let detail = (await call(path)).body;
  for (const field of ['url', 'notify_email', 'notify_webhook', 'keyword']) assert.ok(!(field in detail.monitor));
  assert.equal((await call('/api/stats')).body.total, statsBefore + 1);

  await fetch(TEST_TARGET + '/state/down');
  assert.equal((await check()).body.result.status, 'down');
  assert.equal((await check()).body.result.status, 'down');
  detail = (await call(path)).body;
  assert.equal(detail.incidents.length, 1);
  assert.equal(detail.incidents[0].is_resolved, false);
  assert.ok(!('error' in detail.checks[0]));
  assert.equal((await call('/api/stats')).body.all_operational, false);

  await fetch(TEST_TARGET + '/state/up');
  assert.equal((await check()).body.result.status, 'up');
  detail = (await call(path)).body;
  assert.equal(detail.incidents[0].is_resolved, true);
  assert.ok(detail.incidents[0].resolved_at);
  assert.equal((await call('/api/stats')).body.all_operational, true);

  const webhooks = await fetch(TEST_TARGET + '/notifications').then(response => response.json());
  assert.deepEqual(webhooks.map(message => message.status), ['down', 'up']);
  const mail = await fetch(TEST_MAIL + '/api/v1/messages').then(response => response.json());
  assert.equal(mail.total, 2);
});
