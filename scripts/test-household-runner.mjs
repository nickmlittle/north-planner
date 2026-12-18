import process from 'node:process';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { databaseUrl, prepareLocalDatabase } from './test-household-db.mjs';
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

test('reject a requested endpoint that differs from the fixture stack before resetting', () => {
  const commands = [];
  const runCommand = (_command, args) => {
    commands.push(args);
    if (args[0] === 'status') return JSON.stringify({ DB_URL: databaseUrl });
    return '';
  };
  const requested = databaseUrl.replace('127.0.0.1', '[::1]');

  assert.throws(() => prepareLocalDatabase(['--db-url', requested], runCommand), /does not match the dedicated local stack/);
  assert.deepEqual(commands.filter(([command]) => ['status', 'db'].includes(command)), [['status', '--output', 'json']]);
});

test('reset the matching fixture stack and return its reported connection', () => {
  const commands = [];
  const runCommand = (_command, args) => {
    commands.push(args);
    if (args[0] === 'status') return JSON.stringify({ DB_URL: databaseUrl });
    return '';
  };
  const requested = databaseUrl.replace('postgresql:', 'postgres:');

  const { connection } = prepareLocalDatabase(['--db-url', requested], runCommand);

  assert.equal(connection, databaseUrl);
  assert.deepEqual(commands.at(-1), ['db', 'reset', '--local', '--no-seed']);
});
