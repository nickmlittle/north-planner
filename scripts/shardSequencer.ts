import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { BaseSequencer, type TestSpecification } from 'vitest/node'

/**
 * Splits files into `count` shards and returns shard `index` (1-based). Heaviest first, each onto the lightest shard so far,
 * so the shards take about as long as each other. Every file is in exactly one shard, and every runner computes the same split.
 */
export function shardByWeight<T>(files: readonly T[], index: number, count: number, weight: (file: T) => number, name: (file: T) => string): T[] {
  const shards = Array.from({ length: count }, () => ({ load: 0, files: [] as T[] }))
  const heaviestFirst = [...files].sort((a, b) => weight(b) - weight(a) || (name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : 0))
  for (const file of heaviestFirst) {
    const lightest = shards.reduce((best, shard) => shard.load < best.load ? shard : best)
    lightest.load += weight(file)
    lightest.files.push(file)
  }
  return shards[index - 1]?.files ?? []
}

/**
 * A test file's expected run time in ms: as recorded in test-durations.json (scripts/record-test-durations.mjs), or for a
 * file not recorded yet, estimated from its size. A screen test in jsdom takes about 60ms per KB of test code, a plain one about 5.
 */
export function testWeight(path: string, name: string, durations: Record<string, number>): number {
  const recorded = durations[name]
  if (recorded !== undefined) return recorded
  const perKb = readFileSync(path, 'utf8').includes('@vitest-environment jsdom') ? 60 : 5
  return statSync(path).size / 1024 * perKb
}

/** Vitest's own `--shard` splits by file count, which can put the slowest files on one CI runner. This splits by expected time. */
export class BalancedSequencer extends BaseSequencer {
  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!
    const root = this.ctx.config.root
    const recorded = join(root, 'scripts/test-durations.json')
    const durations = existsSync(recorded) ? JSON.parse(readFileSync(recorded, 'utf8')) as Record<string, number> : {}
    const name = (file: TestSpecification) => relative(root, file.moduleId)
    return shardByWeight(files, index, count, file => testWeight(file.moduleId, name(file), durations), name)
  }
}
