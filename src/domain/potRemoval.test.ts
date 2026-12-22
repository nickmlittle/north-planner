import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { emptyCardTracker } from './cardTracker'
import type { BudgetDestination } from './monthlyBudget'
import { potReferenceTotal, potReferences, removePot } from './potRemoval'
import { itemsIn, savedPlan, setAlways, setMonth } from '../test/months'

const month = '2026-12'
const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })

/** Two pots in the joint account, "extra" referenced by nothing, plus a third pot in another account. */
function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household.adults = [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }]
  document.budget.categories = [{ id: 'fun', name: 'Fun' }]
  document.budget.accounts = [{ id: 'joint', name: 'Joint', ownerPersonIds: ['ada', 'ben'] }, { id: 'ada-current', name: 'Current', ownerPersonIds: ['ada'] }]
  document.budget.pots = [{ id: 'bills', name: 'Bills', accountId: 'joint' }, { id: 'extra', name: 'Extra', accountId: 'joint' }, { id: 'treats', name: 'Treats', accountId: 'ada-current' }]
  setMonth(document.budget, month, [{ id: 'rent', name: 'Rent', categoryId: 'fun', entryAmountPence: 50000, amountPence: 50000, frequency: 'monthly', funding: 'proportional', destination: pot('bills') }])
  document.card = { ...emptyCardTracker(), cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [] }],
    pots: { extra: { kind: 'tracked', pace: 'steady', checkedBalance: { pence: 1000, at: '2026-12-01T09:00:00.000Z' } }, bills: { checkedBalance: { pence: 5000, at: '2026-12-01T09:00:00.000Z' } } } }
  return document
}
const zero = { planItems: 0, sorts: 0, rules: 0, scenarios: 0, ticks: 0, other: 0 }

describe('removing a pot', () => {
  it('deletes an unused pot and leaves every other pot, account and check record alone', () => {
    const before = household()
    const result = removePot(before, 'extra')
    expect(result.removed).toBe(true)
    if (!result.removed) return
    expect(result.document.budget.pots.map(row => row.id)).toEqual(['bills', 'treats'])
    expect(result.document.budget.accounts).toBe(before.budget.accounts)
    expect(savedPlan(result.document.budget)).toStrictEqual(savedPlan(before.budget))
    expect(result.document.card!.pots).toEqual({ bills: before.card!.pots.bills })
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(result.document)))).not.toBeNull()
  })

  it('drops the pot’s month leftovers so the document still loads', () => {
    const document = household()
    document.card!.months['2026-11'] = { leftovers: { extra: 400, bills: 100 } }
    const result = removePot(document, 'extra')
    expect(result.removed && result.document.card!.months['2026-11']!.leftovers).toEqual({ bills: 100 })
    expect(decodeBudgetDocument(JSON.parse(JSON.stringify(result.removed && result.document)))).not.toBeNull()
  })

  it('doesn’t count another pot’s usual cover, and clears that field only', () => {
    const document = household()
    const check = document.card!.pots.bills!.checkedBalance
    document.card!.pots.bills = { checkedBalance: check, usualCover: pot('extra') }
    document.card!.pots.treats = { usualCover: pot('bills') }
    expect(potReferences(document, 'extra')).toEqual(zero)
    const result = removePot(document, 'extra')
    expect(result.removed && result.document.card!.pots).toStrictEqual({ bills: { checkedBalance: check }, treats: { usualCover: pot('bills') } })
  })

  it('refuses a pot a plan item goes to, and counts an item once however many months it has', () => {
    const document = household()
    setMonth(document.budget, '2027-01', [itemsIn(document.budget, month)[0]!])
    setAlways(document.budget, [itemsIn(document.budget, month)[0]!])
    expect(potReferences(document, 'bills')).toEqual({ ...zero, planItems: 1 })
    const result = removePot(document, 'bills')
    expect(result).toEqual({ removed: false, references: { ...zero, planItems: 1 } })
  })

  it('refuses a pot an income surplus lands in', () => {
    const document = household()
    document.budget.incomePolicies = [{ personId: 'ada', base: { mode: 'live-on', liveOnPence: 1000, surplusDestination: pot('extra') }, changes: {} }]
    expect(removePot(document, 'extra')).toMatchObject({ removed: false, references: { planItems: 1 } })
  })

  it('refuses a pot that a card sort or a sort rule points at', () => {
    const document = household()
    document.card!.transactions = [{ id: 't1', cardId: 'amex', date: '2026-12-02', description: 'Shop', merchant: 'Shop', amountPence: 1500, kind: 'purchase', cardSuffix: '1', statementKey: 'amex:2026-12-24', importedAt: 'x',
      sort: { lines: [{ amountPence: 1000, destination: pot('extra') }, { amountPence: 500, destination: pot('extra') }], by: 'person', at: 'x' } }] as never
    document.card!.rules = [{ id: 'r1', contains: 'shop', destination: pot('extra'), createdAt: 'x' }, { id: 'r2', contains: 'cafe', split: [{ destination: pot('extra'), percent: 50 }, { destination: pot('bills'), percent: 50 }], createdAt: 'x' }] as never
    expect(potReferences(document, 'extra')).toEqual({ ...zero, sorts: 1, rules: 2 })
    expect(removePot(document, 'extra').removed).toBe(false)
  })

  it('refuses a pot a saved scenario cuts, funds or aims at', () => {
    const document = household()
    document.scenarios = [
      { id: 's1', name: 'Cut', savedAt: 'x', kind: 'cut', cuts: [{ potId: 'extra', pence: 100 }], months: null, from: '2026-12', into: { potId: 'bills' } },
      { id: 's2', name: 'Fund', savedAt: 'x', kind: 'cut', cuts: [{ potId: 'bills', percent: 10 }], months: 3, from: '2026-12', into: { potId: 'extra' } },
      { id: 's3', name: 'Want', savedAt: 'x', kind: 'want', goal: { amount: 100, potId: 'bills', by: '2027-01', pots: ['extra'] } },
      { id: 's4', name: 'Other', savedAt: 'x', kind: 'cut', cuts: [{ potId: 'bills', percent: 10 }], months: 3, from: '2026-12', into: { newPot: { name: 'N', accountId: 'joint' } } },
    ]
    expect(potReferences(document, 'extra')).toEqual({ ...zero, scenarios: 3 })
    expect(removePot(document, 'extra')).toMatchObject({ removed: false, references: { scenarios: 3 } })
  })

  it('refuses a pot with saved move ticks, cover ticks or settle ticks', () => {
    const document = household()
    document.ticks = { [month]: { 'ada:move:extra': { amountPence: 100, at: 'x' }, 'household:move:extra': { amountPence: 100, at: 'x' }, 'ada:move:bills': { amountPence: 100, at: 'x' }, 'ada:fund:joint': { amountPence: 100, at: 'x' } } }
    expect(potReferences(document, 'extra')).toEqual({ ...zero, ticks: 2 })
    expect(removePot(document, 'extra')).toMatchObject({ removed: false, references: { ticks: 2 } })
    const covered = household()
    covered.card!.months['2026-11'] = { coverTicks: { 'cover:extra': { amountPence: 1, at: 'x' } } }
    expect(potReferences(covered, 'extra').ticks).toBe(1)
  })

  it('refuses a card’s set-aside pot', () => {
    const document = household()
    document.card!.cards[0]!.setAside = { potId: 'extra', fromCloseDate: '2026-11-24' }
    expect(removePot(document, 'extra')).toMatchObject({ removed: false, references: { other: 1 } })
  })

  it('deletes a main-balance pot with nothing on it, clearing the flag so the account has none', () => {
    const document = household()
    document.budget.pots[1] = { ...document.budget.pots[1]!, main: true }
    document.card!.accounts = { joint: { checkedBalance: { pence: 2000, at: '2026-12-01T09:00:00.000Z' } } }
    const result = removePot(document, 'extra')
    expect(result.removed).toBe(true)
    if (!result.removed) return
    expect(result.document.budget.pots.some(row => row.main)).toBe(false)
    expect(result.document.card!.accounts).toBe(document.card!.accounts)
  })

  it('counts an account-level destination as the main pot, and refuses it', () => {
    const document = household()
    document.budget.pots[1] = { ...document.budget.pots[1]!, main: true }
    setMonth(document.budget, month, [...itemsIn(document.budget, month), { ...itemsIn(document.budget, month)[0]!, id: 'spend', destination: { kind: 'account', accountId: 'joint' } }])
    expect(potReferenceTotal(potReferences(document, 'extra'))).toBe(1)
    expect(removePot(document, 'extra').removed).toBe(false)
  })

  it('does nothing for a pot that does not exist', () => {
    expect(removePot(household(), 'nope')).toEqual({ removed: false, references: zero })
  })
})
