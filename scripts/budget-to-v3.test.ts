import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { decodeBudgetDocument } from '../src/domain/budgetDocument'

const convert = (input: string) => spawnSync(process.execPath, ['scripts/budget-to-v3.mjs'], { input, encoding: 'utf8' })
const dated = readFileSync('docs/fixtures/plan-dated-items.json', 'utf8')

it('writes a budget as version 3, which opens as the same budget', () => {
  const { status, stdout, stderr } = convert(dated)
  expect([status, stderr]).toEqual([0, ''])
  const copied = JSON.parse(stdout)
  expect(copied.version).toBe(3)
  expect(Object.keys(copied.budget.snapshots)).toEqual(['2026-10'])
  expect(decodeBudgetDocument(copied)).toEqual(JSON.parse(dated))
})

it('refuses a budget it can’t read without printing any of it', () => {
  for (const input of ['{"version":4,"household":{"name":"Private"}}', 'Private', '']) {
    const { status, stdout, stderr } = convert(input)
    expect([status, stdout]).toEqual([1, ''])
    expect(stderr).toBe('This is not a budget North can read.\n')
  }
})
