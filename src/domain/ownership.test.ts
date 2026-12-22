import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument } from './budgetDocument'
import type { HouseholdTask, Owner, TaskKind } from './householdState'
import { resolveBudget, type BudgetDestination } from './monthlyBudget'
import { accountSide, potSide, taskSide } from './ownership'
import { editEveryMonth } from '../test/months'

/** Ada and Ben's baseline, with an account that has no owner. */
const seed = () => {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(process.cwd(), 'docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  document.budget.accounts.push({ id: 'loose', name: 'Loose account', ownerPersonIds: [] })
  return document
}
const task = (kind: TaskKind, owner: Owner = { kind: 'either' }, target: HouseholdTask['target'] = { view: 'plan' }): HouseholdTask =>
  ({ key: kind, kind, owner, title: kind, meta: '', action: 'Open', next: '', target })

describe('accountSide', () => {
  it('gives one owner their account, and everything else to the household', () => {
    const document = seed()
    expect(accountSide(document, 'joint')).toBe('household')
    expect(accountSide(document, 'ada')).toBe('ada')
    expect(accountSide(document, 'ben')).toBe('ben')
    expect(accountSide(document, 'loose')).toBe('household')
    expect(accountSide(document, 'nowhere')).toBe('household')
    expect(accountSide(document, undefined)).toBe('household')
  })

  it('treats an owner who is not an adult as no owner', () => {
    const document = seed()
    document.budget.accounts.push({ id: 'gone', name: 'Old account', ownerPersonIds: ['cy'] })
    expect(accountSide(document, 'gone')).toBe('household')
  })
})

it('puts a pot on its account’s side', () => {
  const document = seed()
  expect(potSide(document, 'groceries')).toBe('household')
  expect(potSide(document, 'ada-spend')).toBe('ada')
  expect(potSide(document, 'nowhere')).toBe('household')
})

describe('taskSide', () => {
  it.each(['card-loop', 'upload', 'refunds', 'pay-bill', 'amex-gap'] as const)('gives %s to whoever pays the card', kind => {
    const document = seed()
    expect(taskSide(document, task(kind), 'ada')).toBe('household')
    document.card!.cards[0]!.payFromAccountId = 'ada'
    expect(taskSide(document, task(kind), 'ada')).toBe('ada')
    expect(taskSide(document, task(kind), 'both')).toBe('ada')
    expect(taskSide(document, task(kind), 'ben')).toBe('household')
  })

  it.each(['questions', 'send', 'check-pots'] as const)('gives %s asked of you to you, and the other person’s to the household', kind => {
    const document = seed()
    const asked = task(kind, { kind: 'person', personId: 'ada' })
    expect(taskSide(document, asked, 'ada')).toBe('ada')
    expect(taskSide(document, asked, 'both')).toBe('ada')
    expect(taskSide(document, asked, 'ben')).toBe('household')
  })

  it('puts a renewal or a price rise on the side of the account its bill is paid from', () => {
    const document = seed()
    const item = resolveBudget(document.budget, '2026-11').items.find(row => row.bill)!
    const renewal = task('renewal', { kind: 'either' }, { view: 'renewal', itemId: item.id, date: '2026-11-20' })
    const goesTo = (destination: BudgetDestination) => editEveryMonth(document.budget, items => items.map(row => row.id === item.id ? { ...row, destination } : row))
    goesTo({ kind: 'pot', potId: 'ada-spend' })
    expect(taskSide(document, renewal, 'ada')).toBe('ada')
    expect(taskSide(document, renewal, 'ben')).toBe('household')
    const rise = task('price-rise', { kind: 'either' }, { view: 'price-rise', itemId: item.id, rise: '2026-11' })
    expect(taskSide(document, rise, 'ada')).toBe('ada')
    goesTo({ kind: 'account', accountId: 'ben' })
    expect(taskSide(document, renewal, 'ben')).toBe('ben')
    expect(taskSide(document, rise, 'ben')).toBe('ben')
  })

  it.each(['make-fit', 'set-pay-dates', 'review-accounts', 'discuss', 'joint-moves'] as const)('gives %s to the household', kind => {
    expect(taskSide(seed(), task(kind), 'ada')).toBe('household')
  })
})
