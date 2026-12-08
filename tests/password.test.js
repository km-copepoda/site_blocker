import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPasswordRecord, verifyPassword } from '../src/lib/password.js';

test('正しいパスワードだけを受け入れ、平文を保存しない', async () => {
  const record = await createPasswordRecord('correct-horse');
  assert.equal(await verifyPassword('correct-horse', record), true);
  assert.equal(await verifyPassword('wrong-horse', record), false);
  assert.equal(JSON.stringify(record).includes('correct-horse'), false);
});

test('同じパスワードでも記録は毎回変わる', async () => {
  const first = await createPasswordRecord('same-password');
  const second = await createPasswordRecord('same-password');
  assert.notEqual(first.hash, second.hash);
});
