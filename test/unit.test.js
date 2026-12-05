import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchesSecret } from '../lib/auth.js';
import { destination, isPublicAddress } from '../lib/http.js';
import { checkMonitor, notify } from '../lib/checker.js';

test('authentication fails closed with missing or blank configuration', () => {
  assert.equal(matchesSecret(undefined, undefined), false);
  assert.equal(matchesSecret(' ', ' '), false);
  assert.equal(matchesSecret('wrong', 'right'), false);
  assert.equal(matchesSecret('right', 'right'), true);
});

test('HTTP target policy admits public destinations and rejects nonpublic addresses', () => {
  for (const address of ['127.0.0.1', '169.254.1.1', '100.64.1.1', '::1', '::ffff:127.0.0.1', 'fd00::1']) {
    assert.equal(isPublicAddress(address), false, address);
  }
  assert.equal(isPublicAddress('93.184.215.2'), true);
  assert.equal(isPublicAddress('2606:4700::1111'), true);
  assert.throws(() => destination('file:///tmp/test'));
  assert.throws(() => destination('https://user:password@example.org'));
});

test('keyword checks require the expected keyword and a healthy HTTP status', async () => {
  const monitor = { type: 'keyword', keyword: 'ready', url: 'https://example.org', timeout_seconds: 5 };
  assert.equal((await checkMonitor(monitor, async () => ({ status: 503, body: 'ready' }))).status, 'down');
  assert.equal((await checkMonitor(monitor, async () => ({ status: 200, body: 'busy' }))).status, 'down');
  assert.equal((await checkMonitor(monitor, async (_, options) => {
    assert.equal(options.timeout, 5000);
    assert.equal(options.readBody, true);
    return { status: 200, body: 'ready' };
  })).status, 'up');
});

test('email failure leaves webhook delivery independent', async t => {
  const previous = process.env.SMTP_HOST;
  process.env.SMTP_HOST = 'smtp.example.test';
  t.after(() => {
    if (previous === undefined) delete process.env.SMTP_HOST;
    else process.env.SMTP_HOST = previous;
  });
  const delivered = [];
  await notify({ id: 'test', notify_email: 'test@example.test', notify_webhook: 'https://example.test' }, 'down', {
    email: async () => { throw new Error('SMTP unavailable'); },
    webhook: async (_, status) => delivered.push(status)
  });
  assert.deepEqual(delivered, ['down']);
});
