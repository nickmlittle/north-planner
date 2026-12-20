import console from 'node:console';
import process from 'node:process';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { URL, fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const databaseUrl = 'postgresql://postgres:postgres@127.0.0.1:55432/postgres';
export function validateLocalConnection(value = databaseUrl) {
  let url;
  try { url = new URL(value); } catch { throw new Error('Only the dedicated loopback database is allowed.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !['127.0.0.1', '[::1]'].includes(url.hostname) || url.port !== '55432' || url.pathname !== '/postgres' || url.search || url.hash || url.username !== 'postgres' || url.password !== 'postgres') {
    throw new Error('Only the dedicated loopback database is allowed.');
  }
  return url.href;
}
function run(command, args, capture = false) {
  const result = spawnSync(command, args, { cwd: root, env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR }, encoding: 'utf8', stdio: capture ? 'pipe' : 'inherit' });
  if (result.error || result.status !== 0) throw new Error(`${command.split('/').pop()} failed; install/start the required local tooling.`);
  return result.stdout;
}
export function prepareLocalDatabase(args = process.argv.slice(2), runCommand = run) {
  const index = args.indexOf('--db-url');
  const requested = validateLocalConnection(index < 0 ? databaseUrl : args[index + 1] ?? '');
  if (args.some((arg, i) => !['--db-url', '--allow-local-reset'].includes(arg) && !(index >= 0 && i === index + 1))) throw new Error('Unknown runner argument.');
  const [major, minor, patch] = process.versions.node.split('.').map(Number);
  if (!(major >= 26 || major === 24 && (minor > 15 || minor === 15 && patch >= 0) || major === 22 && (minor > 22 || minor === 22 && patch >= 2))) throw new Error('Use a supported Node runtime from package.json.');
  const config = readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8');
  if (!/^project_id = "north-household-test"$/m.test(config) || !/^port = 55432$/m.test(config)) throw new Error('Expected dedicated north-household-test project configuration.');
  runCommand('docker', ['info'], true);
  const containers = runCommand('docker', ['ps', '-a', '--format', '{{.Names}}\t{{.Label "com.supabase.cli.project"}}'], true);
  const hasOtherProject = containers.split('\n').some(line => {
    const [name, project = ''] = line.split('\t');
    return (name.startsWith('supabase_') || project !== '') && project !== 'north-household-test';
  });
  if (hasOtherProject && !args.includes('--allow-local-reset')) throw new Error('Another local Supabase project exists; review it then pass --allow-local-reset to reset only north-household-test.');
  const cli = fileURLToPath(new URL('../node_modules/.bin/supabase', import.meta.url));
  runCommand(cli, ['start']);
  const status = JSON.parse(runCommand(cli, ['status', '--output', 'json'], true));
  const connection = validateLocalConnection(status.DB_URL ?? '');
  if (new URL(requested).host !== new URL(connection).host) {
    throw new Error('The requested database endpoint does not match the dedicated local stack.');
  }
  runCommand(cli, ['db', 'reset', '--local', '--no-seed']);
  return { connection, cli, status };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const { cli } = prepareLocalDatabase();
    const tests = readdirSync(new URL('../supabase/tests/', import.meta.url)).filter(name => name.endsWith('.test.sql')).sort();
    run(cli, ['test', 'db', ...tests.map(name => `supabase/tests/${name}`)]);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
