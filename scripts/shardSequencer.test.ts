import { describe, expect, it } from 'vitest'
import { shardBySize } from './shardSequencer'

const files = [['a', 74], ['b', 71], ['c', 44], ['d', 39], ['e', 27], ['f', 26], ['g', 16], ['h', 9], ['i', 9], ['j', 6]] as const
const shard = (index: number, count: number) => shardBySize(files, index, count, file => file[1], file => file[0]).map(file => file[0])

describe('shardBySize', () => {
  it('puts every file in exactly one shard', () => {
    for (const count of [1, 2, 3, 4, 5]) {
      const all = Array.from({ length: count }, (_, i) => shard(i + 1, count)).flat()
      expect(all.sort()).toEqual(files.map(file => file[0]).sort())
    }
  })

  it('keeps the largest files apart and the shards close in size', () => {
    const shards = [1, 2, 3].map(i => shard(i, 3))
    expect(shards.map(names => names[0])).toEqual(['a', 'b', 'c'])
    const loads = shards.map(names => names.reduce((sum, name) => sum + files.find(file => file[0] === name)![1], 0))
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(16)
  })

  it('splits the same way whatever order the files come in', () => {
    const reversed = shardBySize([...files].reverse(), 2, 3, file => file[1], file => file[0]).map(file => file[0])
    expect(reversed).toEqual(shard(2, 3))
  })
})
