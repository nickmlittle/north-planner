import process from 'node:process';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
test('reject remote database before prerequisites or connections', () => {
  const result = spawnSync(process.execPath, ['scripts/test-household-db.mjs', '--db-url', 'postgresql://postgres:secret@example.com:55432/postgres'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Only the dedicated loopback database/);
  assert.doesNotMatch(result.stderr, /secret/);
});
test('reject an unknown first argument before prerequisites', () => {
  const result = spawnSync(process.execPath, ['scripts/test-household-db.mjs', '--unexpected'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unknown runner argument/);
});
