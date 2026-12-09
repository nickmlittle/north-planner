/* global console, URL */
// Writes scripts/test-durations.json: how long each test file takes, from one full local run. The CI shards are balanced
// on it (scripts/shardSequencer.ts). Only the balance depends on it: re-run after adding or reshaping slow test files.
//   node scripts/record-test-durations.mjs
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const report = join(mkdtempSync(join(tmpdir(), 'north-durations-')), 'report.json')
execFileSync('npx', ['vitest', 'run', '--reporter=json', `--outputFile=${report}`], { cwd: root, stdio: 'ignore' })
const { testResults } = JSON.parse(readFileSync(report, 'utf8'))
const durations = Object.fromEntries(testResults
  .map(result => [relative(root, result.name), Math.round(result.endTime - result.startTime)])
  .sort(([a], [b]) => a < b ? -1 : 1))
writeFileSync(join(root, 'scripts/test-durations.json'), `${JSON.stringify(durations, null, 2)}\n`)
console.log(`Recorded ${Object.keys(durations).length} test files.`)
