import { statSync } from 'node:fs'
import { relative } from 'node:path'
import { BaseSequencer, type TestSpecification } from 'vitest/node'

/**
 * Splits files into `count` shards and returns shard `index` (1-based). Largest first, each onto the lightest shard so far,
 * so the big screen tests land on different shards. Every file is in exactly one shard, and every runner computes the same split.
 */
export function shardBySize<T>(files: readonly T[], index: number, count: number, size: (file: T) => number, name: (file: T) => string): T[] {
  const shards = Array.from({ length: count }, () => ({ load: 0, files: [] as T[] }))
  const largestFirst = [...files].sort((a, b) => size(b) - size(a) || (name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : 0))
  for (const file of largestFirst) {
    const lightest = shards.reduce((best, shard) => shard.load < best.load ? shard : best)
    lightest.load += size(file)
    lightest.files.push(file)
  }
  return shards[index - 1]?.files ?? []
}

/** Vitest's own `--shard` splits by file count, which can put the three slowest files on one CI runner. This splits by file size. */
export class SizeBalancedSequencer extends BaseSequencer {
  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!
    const root = this.ctx.config.root
    return shardBySize(files, index, count, file => statSync(file.moduleId).size, file => relative(root, file.moduleId))
  }
}
