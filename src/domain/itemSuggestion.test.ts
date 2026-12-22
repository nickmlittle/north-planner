import { describe, expect, it } from 'vitest'
import type { BudgetItem } from './budgetItem'
import { firstPaymentBill, suggestedDraft, suggestItem } from './itemSuggestion'
import { defaultMonthlyBudget, updateBudgetAtMonth } from './monthlyBudget'

const MONTH = '2026-12'
const item = (name: string, potId: string, categoryId: string, extra: Partial<BudgetItem> = {}): BudgetItem => ({ id: name, name, categoryId, entryAmountPence: 1000, amountPence: 1000, frequency: 'monthly', destination: { kind: 'pot', potId }, funding: 'proportional', ...extra })
const debit = (day: number) => ({ bill: { paidBy: 'direct-debit' as const, day } })
const film = item('Film club', 'subs', 'subscriptions', { bill: { paidBy: 'card', cardId: 'amex', day: 14 } })
const others = [
  item('Mortgage', 'bills', 'home', { ...debit(1), funding: 'equal' }), item('Council tax', 'bills', 'home', debit(2)), item('Water', 'bills', 'home', debit(3)),
  item('Broadband', 'bills', 'home', debit(4)), item('Home insurance', 'bills', 'home', debit(5)), item('Groceries', 'food', 'food', { funding: 'equal' }),
]
const plan = (...items: BudgetItem[]) => ({ budget: updateBudgetAtMonth({ ...defaultMonthlyBudget(), accounts: [{ id: 'joint', name: 'Joint', ownerPersonIds: ['ada', 'ben'] }],
  pots: [{ id: 'bills', name: 'Bills', accountId: 'joint' }, { id: 'subs', name: 'Subscriptions', accountId: 'joint' }, { id: 'food', name: 'Groceries', accountId: 'joint' }],
  categories: [{ id: 'home', name: 'Home' }, { id: 'subscriptions', name: 'Subscriptions' }, { id: 'food', name: 'Food' }] }, '2026-10', () => items) })
const full = plan(...others, film)
const like = (name: string, document = full) => { const found = suggestItem(document, MONTH, name); return found && [found.like.name, found.why] }

describe('suggestItem', () => {
  it('finds an item that shares a word of four letters or more', () => {
    expect(like('Film hire')).toEqual(['Film club', 'similar'])
    expect(like('car INSURANCE')).toEqual(['Home insurance', 'similar'])
  })
  it('prefers the item that shares the most words', () => {
    expect(like('Home insurance top-up', plan(item('Travel insurance', 'bills', 'home'), ...others))).toEqual(['Home insurance', 'similar'])
  })
  it('doesn’t count a shorter word, or part of one', () => {
    expect(like('Tax return')).toEqual(['Council tax', 'usual'])
    expect(like('Waterproof coat')).toEqual(['Council tax', 'usual'])
  })
  it.each(['TV', 'Now TV', 'Disney Plus', 'iCloud', 'Spotify'])('reads %s as a subscription', name => {
    expect(like(name)).toEqual(['Film club', 'subscription'])
  })
  it('takes the usual pot for a subscription when there’s nowhere for those', () => {
    expect(like('Now TV', plan(...others))).toEqual(['Council tax', 'usual'])
  })
  it('takes the most typical item in the pot most items go to', () => {
    expect(like('Window cleaner')).toEqual(['Council tax', 'usual'])
    expect(like('')).toEqual(['Council tax', 'usual'])
  })
  it('suggests nothing for an empty plan', () => {
    expect(suggestItem(plan(), MONTH, 'Now TV')).toBeUndefined()
  })
})

describe('suggestedDraft', () => {
  const draft = (source: BudgetItem, date = '2026-12-08') => suggestedDraft({ like: source, why: 'similar' }, 'new', 'Now TV', date)
  it('copies where it goes, its split and how it’s paid, on the first payment’s day', () => {
    expect(draft(film)).toMatchObject({ categoryId: 'subscriptions', destination: { kind: 'pot', potId: 'subs' }, draft: { id: 'new', name: 'Now TV', amount: '', frequency: 'monthly', funding: 'proportional', bill: { on: true, paidBy: 'card', cardId: 'amex', day: '8', month: '12' } } })
  })
  it.each(['29', '30', '31'])('reads the %sth as the last day', day => {
    expect(firstPaymentBill(`2026-12-${day}`)).toEqual({ day: 'last', month: '12' })
  })
  it('makes no bill from an item that isn’t one', () => {
    expect(draft(others.at(-1)!).draft.bill.on).toBe(false)
  })
  it('keeps one person’s, and custom shares', () => {
    expect(draft(item('Gym', 'bills', 'home', { funding: 'single', singleFunderId: 'ben' })).draft).toMatchObject({ funding: 'single', singleFunderId: 'ben' })
    expect(draft(item('Fuel', 'bills', 'home', { funding: 'custom', customShares: { ada: 3, ben: 2 } })).draft).toMatchObject({ funding: 'custom', customShares: { ada: '3', ben: '2' } })
  })
  it('turns fixed amounts into the income ratio', () => {
    expect(draft(item('Rent', 'bills', 'home', { funding: 'fixed', contributions: [{ personId: 'ada', amountPence: 1000 }] })).draft).toMatchObject({ funding: 'proportional', contributions: {} })
  })
})
