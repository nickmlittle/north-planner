import { describe, expect, it } from 'vitest'
import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { shardByWeight, testWeight } from './shardSequencer'

const files = [['a', 74], ['b', 71], ['c', 44], ['d', 39], ['e', 27], ['f', 26], ['g', 16], ['h', 9], ['i', 9], ['j', 6]] as const
const shard = (index: number, count: number) => shardByWeight(files, index, count, file => file[1], file => file[0]).map(file => file[0])

describe('shardByWeight', () => {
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
    const reversed = shardByWeight([...files].reverse(), 2, 3, file => file[1], file => file[0]).map(file => file[0])
    expect(reversed).toEqual(shard(2, 3))
  })
})

describe('testWeight', () => {
  const screenTest = resolve(process.cwd(), 'src/App.test.tsx')
  const plainTest = resolve(process.cwd(), 'scripts/shardSequencer.test.ts')

  it('uses the recorded time when there is one', () => {
    expect(testWeight(screenTest, 'src/App.test.tsx', { 'src/App.test.tsx': 1234 })).toBe(1234)
  })

  it('estimates a file not recorded yet from its size, a jsdom screen test at twelve times a plain one per KB', () => {
    const perByte = (path: string, name: string) => testWeight(path, name, {}) / statSync(path).size
    expect(perByte(plainTest, 'scripts/shardSequencer.test.ts')).toBeGreaterThan(0)
    expect(perByte(screenTest, 'src/App.test.tsx')).toBeCloseTo(12 * perByte(plainTest, 'scripts/shardSequencer.test.ts'))
  })
})
