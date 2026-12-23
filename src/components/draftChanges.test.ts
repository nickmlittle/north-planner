import { expect, it } from 'vitest'
import { newBudgetDocument, type BudgetDocument } from '../domain/budgetDocument'
import { emptyCardTracker } from '../domain/cardTracker'
import { draftChanges } from './draftChanges'
import { changed, startingBudget } from './sharedDraft.testkit'
import { editIn, itemsIn, setMonth } from '../test/months'

const lines = (base: BudgetDocument, draft: BudgetDocument) => draftChanges(base, draft)
  .flatMap(section => section.changes.map(row => [section.title, row.kind, row.label, row.detail].filter(Boolean).join(' | ')))

it('says nothing when nothing differs', () => {
  expect(draftChanges(startingBudget(), startingBudget())).toEqual([])
})

it('names a changed amount against the original', () => {
  const draft = changed(document => { editIn(document.budget, '2026-02', items => { items[0]!.entryAmountPence = items[0]!.amountPence = 12550 }) })
  expect(lines(startingBudget(), draft)).toEqual(['Plan · February 2026 | Changed | Rent | Amount £100.00 → £125.50'])
})

it('shows only the months a change reaches, not every item copied into a new month', () => {
  const draft = changed(document => {
    const items = itemsIn(document.budget, '2026-02')
    items[0]!.name = 'Mortgage'
    setMonth(document.budget, '2026-03', items)
  })
  expect(lines(startingBudget(), draft)).toEqual(['Plan · March 2026 | Changed | Mortgage | Name Rent → Mortgage'])
})

it('names a removed item with its amount and where it went', () => {
  const draft = changed(document => { setMonth(document.budget, '2026-02', itemsIn(document.budget, '2026-02').filter((_, index) => index !== 1)) })
  expect(lines(startingBudget(), draft)).toEqual(['Plan · February 2026 | Removed | Power | £50.00 · Bills pot'])
})

it('shows a changed note and a removed allocation on a sorted transaction', () => {
  const base = startingBudget()
  base.card = { ...emptyCardTracker(), transactions: [{
    id: 't1', cardId: 'amex', date: '2026-02-03', description: 'SHOP', merchant: 'SHOP', amountPence: 3000, kind: 'purchase', cardSuffix: '1', statementKey: 'amex:2026-02-24', importedAt: '2026-02-04T00:00:00.000Z',
    sort: { by: 'person', at: '2026-02-04T00:00:00.000Z', lines: [{ amountPence: 2000, destination: { kind: 'pot', potId: 'bills-pot' }, note: 'Bulbs' }, { amountPence: 1000, destination: { kind: 'account', accountId: 'account-1' } }] },
  }] }
  const draft = structuredClone(base)
  draft.card!.transactions[0]!.sort!.lines = [{ amountPence: 3000, destination: { kind: 'pot', potId: 'bills-pot' }, note: 'Lamps' }]
  expect(lines(base, draft)).toEqual(['Spending | Changed | SHOP, 3 Feb 2026 | Sorted £20.00, Bills pot, Note Bulbs; £10.00, Current account → £30.00, Bills pot, Note Lamps'])
})

it('shows a changed, added and removed Payday tick by person and step', () => {
  const base = changed(document => { document.ticks = { '2026-02': { 'alex:fund:account-1': { amountPence: 5000, at: '2026-02-01T00:00:00.000Z' }, 'sam:move:bills-pot': { amountPence: 2500, at: '2026-02-01T00:00:00.000Z' } } } })
  const draft = structuredClone(base)
  draft.ticks = { '2026-02': { 'alex:fund:account-1': { amountPence: 6000, at: '2026-02-02T00:00:00.000Z' }, 'household:move:bills-pot': { amountPence: 100, at: '2026-02-02T00:00:00.000Z' } } }
  expect(lines(base, draft)).toEqual([
    'Payday ticks · February 2026 | Changed | Alex · Current account | £50.00 → £60.00',
    'Payday ticks · February 2026 | Removed | Sam · Bills pot | Ticked at £25.00',
    'Payday ticks · February 2026 | Added | Household · Bills pot | Ticked at £1.00',
  ])
})

it('shows a changed pot check as money and the adult who checked, even when an account shares their ID', () => {
  const base = startingBudget()
  base.household.adults = [{ id: 'alex', name: 'Alex' }]
  base.budget.accounts = [{ id: 'alex', name: 'Current account', ownerPersonIds: ['alex'] }]
  base.card = { ...emptyCardTracker(), pots: { 'bills-pot': { checkedBalance: { pence: 124000, at: '2026-02-01T00:00:00.000Z' } } } }
  const draft = structuredClone(base)
  draft.card!.pots['bills-pot']!.checkedBalance = { pence: 53480, at: '2026-02-02T00:00:00.000Z', by: 'alex' }
  expect(lines(base, draft)).toEqual(['Spending · Pots | Changed | Bills pot | Checked balance £1,240.00 → £534.80, By Alex'])
})

it('still reports areas without their own wording', () => {
  const base = newBudgetDocument()
  const draft = { ...base, bills: { renewals: { rent: '2026-05-01' } } }
  expect(lines(base, draft)).toEqual(['Bills | Added | Renewals | Rent 1 May 2026'])
})

it('names the item a price reminder is for', () => {
  const base = startingBudget(), id = base.budget.items[0]!.id
  const [line] = lines(base, { ...base, priceReminders: { [id]: { cancelBy: { rise: '2027-06', date: '2027-06-13' } } } })
  expect(line).toMatch(/^Price reminders \| Added \| [^|]+ \| Cancel by 13 Jun 2027$/)
  expect(line).not.toContain(id)
})

it('names a pot’s usual cover by the pot, for a pot with tracking and one without', () => {
  const base = startingBudget()
  base.budget.pots.push({ id: 'spare', name: 'Spare', accountId: 'account-1' })
  base.card = { ...emptyCardTracker(), pots: { 'bills-pot': { kind: 'tracked' } } }
  const draft = structuredClone(base)
  draft.card!.pots['bills-pot']!.usualCover = { kind: 'pot', potId: 'spare' }
  draft.card!.pots.spare = { usualCover: { kind: 'account', accountId: 'account-1' } }
  expect(lines(base, draft)).toEqual([
    'Spending · Pots | Changed | Bills pot | Usual cover none → Spare',
    'Spending · Pots | Added | Spare | Usual cover Current account',
  ])
})

it('says what a check’s kept gap is', () => {
  const base = startingBudget()
  base.card = { ...emptyCardTracker(), pots: { 'bills-pot': { kind: 'tracked' } } }
  const draft = structuredClone(base)
  draft.card!.pots['bills-pot']!.checkedBalance = { pence: 5000, at: '2026-02-02T00:00:00.000Z', reason: 'spent-outside', short: { pence: 1200, alreadyOut: { 'item-1:2026-02': 500 } } }
  expect(lines(base, draft)).toEqual(['Spending · Pots | Changed | Bills pot | Checked balance none → £50.00, Reason spent-outside, Less than North had £12.00'])
})
