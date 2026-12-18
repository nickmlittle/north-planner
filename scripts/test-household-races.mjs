import console from 'node:console';
import process from 'node:process';
import pg from 'pg';
import { prepareLocalDatabase } from './test-household-db.mjs';
// Task 4 adds concurrent membership assertions. Fail explicitly until then.
try {
  const { connection } = prepareLocalDatabase();
  const client = new pg.Client({ connectionString: connection });
  await client.connect();
  try { await client.query('select 1'); } finally { await client.end(); }
  throw new Error('Race test bootstrap only: membership race assertions are not implemented yet.');
} catch (error) { console.error(error.message); process.exitCode = 1; }
