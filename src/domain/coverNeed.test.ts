import { describe, expect, it } from 'vitest'
import type { BudgetDocument } from './budgetDocument'
import { newBudgetDocument } from './budgetDocument'
import type { BudgetItem } from './budgetItem'
import { coverNeed } from './coverNeed'
import { updateBudgetAtMonth } from './monthlyBudget'
import { monthPaydayPlans } from './monthStages'
import { paydaySteps, setStepTick } from './transferTicks'

const TODAY = '2026-12-08'
const row = (name: string, pence: number, extra: Partial<BudgetItem> = {}): BudgetItem => ({ id: name, name, categoryId: 'c', entryAmountPence: pence, amountPence: pence, frequency: 'monthly', destination: { kind: 'pot', potId: 'subs' }, funding: 'equal', ...extra })
const tv = row('Now TV', 799)
type Setup = { holds?: number | null; checked?: string; payday?: number | null; funded?: boolean }

/** Film club is all the pot is for. Both are paid on the same day of the month before; December's moves are all ticked. */
function household({ holds = 500, checked = '2026-12-02T09:00:00.000Z', payday = 24, funded = true }: Setup = {}): BudgetDocument {
  let document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget = { ...document.budget, categories: [{ id: 'c', name: 'Subscriptions' }],
    accounts: [{ id: 'ada-own', name: 'Ada', provider: 'Starling', ownerPersonIds: ['ada'] }, { id: 'ben-own', name: 'Ben', provider: 'Nationwide', ownerPersonIds: ['ben'] }, { id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] }],
    pots: [{ id: 'subs', name: 'Subscriptions', accountId: 'joint' }],
    incomeSources: ['ada', 'ben'].map(person => ({ id: `pay-${person}`, personId: person, name: 'Salary', type: 'employment' as const, baseAmountPence: 200000, changes: {}, landsInAccountId: `${person}-own`, ...payday === null ? {} : { payday: { day: payday, ifNotWorkingDay: 'previous' as const } } })) }
  document.budget = updateBudgetAtMonth(document.budget, '2026-10', () => [row('Film club', 299)])
  document.card = { cards: [], transactions: [], rules: [], statements: {}, months: {}, imports: [], pots: { subs: { kind: 'carries-over', ...holds === null ? {} : { checkedBalance: { pence: holds, at: checked } } } } }
  if (funded) for (const month of ['2026-11', '2026-12']) for (const step of paydaySteps(monthPaydayPlans(document, month).plans)) document = setStepTick(document, month, step.key, step.amountPence, new Date('2026-11-24T09:00:00.000Z'))
  return document
}
const need = (before: BudgetDocument, item = tv, first = TODAY, today = TODAY) => coverNeed(before, { ...before, budget: updateBudgetAtMonth(before.budget, first.slice(0, 7), items => [...items, item]) }, item, first, today)

describe('coverNeed', () => {
  it('asks for what the pot is short by', () => {
    expect(need(household())).toEqual({ potId: 'subs', pence: 299, known: true })
  })
  it('asks for no more than the payment when the pot was already short', () => {
    expect(need(household({ holds: -3000 }))).toEqual({ potId: 'subs', pence: 799, known: true })
  })
  it('asks nothing when the pot has just enough', () => {
    expect(need(household({ holds: 799 }))).toBeNull()
  })
  it('offers the whole payment when the balance isn’t known', () => {
    expect(need(household({ holds: null }))).toEqual({ potId: 'subs', pence: 799, known: false })
  })
  it('needs a yearly item’s full price', () => {
    expect(need(household({ holds: 0 }), row('Now TV', 799, { frequency: 'annually', entryAmountPence: 9588 }))).toMatchObject({ pence: 9588 })
  })
  it('asks nothing for a first payment in a later month', () => {
    expect(need(household(), tv, '2027-01-08')).toBeNull()
  })
  it('asks nothing for an item that goes to an account', () => {
    expect(need(household(), { ...tv, destination: { kind: 'account', accountId: 'joint' } })).toBeNull()
  })
  it('asks nothing for a payment from before the pot was last checked, and asks on the day itself', () => {
    expect(need(household({ checked: '2026-12-05T09:00:00.000Z' }), tv, '2026-12-04')).toBeNull()
    expect(need(household({ checked: '2026-12-05T09:00:00.000Z' }), tv, '2026-12-05')).toMatchObject({ pence: 299 })
  })
  it('leaves it to Payday for the 14 days after this month’s pay lands', () => {
    // December's pay lands on Monday 30 November, so its moves are live until 13 December.
    const late = household({ payday: 30, checked: '2026-12-01T09:00:00.000Z' })
    expect(need(late, tv, '2026-12-13', '2026-12-13')).toBeNull()
    expect(need(late, tv, '2026-12-14', '2026-12-14')).toMatchObject({ pence: 299 })
  })
  it('asks when nobody’s pay has a date, so Payday never says the month is behind', () => {
    expect(need(household({ payday: null }))).toMatchObject({ pence: 299 })
  })
})
