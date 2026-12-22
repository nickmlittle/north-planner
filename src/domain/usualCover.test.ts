import { describe, expect, it } from 'vitest'
import { newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { emptyCardTracker } from './cardTracker'
import type { BudgetDestination } from './monthlyBudget'
import { checkPotBalance } from './potBalances'
import { savePotGroup } from './potKinds'
import { coveredBy, saveUsualCover, usualCover } from './usualCover'

const pot = (potId: string): BudgetDestination => ({ kind: 'pot', potId })
const account = (accountId: string): BudgetDestination => ({ kind: 'account', accountId })

/** Ada and Ben's joint account with a main pot, a savings account without one, and the Amex set-aside pot. */
function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household.adults = [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }]
  document.budget.accounts = [{ id: 'joint', name: 'Joint', ownerPersonIds: ['ada', 'ben'] }, { id: 'savings', name: 'Savings', ownerPersonIds: ['ada'] }]
  document.budget.pots = [
    { id: 'main', name: 'Main', accountId: 'joint', main: true }, { id: 'subs', name: 'Subscriptions', accountId: 'joint' },
    { id: 'fun', name: 'Fun', accountId: 'joint' }, { id: 'amex-pot', name: 'Amex', accountId: 'joint' },
  ]
  document.card = { ...emptyCardTracker(), cards: [{ id: 'amex', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [], setAside: { potId: 'amex-pot', fromCloseDate: '2026-02-28' } }] }
  return document
}

/** The household with whatever is given stored as this pot's usual cover, unchecked. */
function stored(potId: string, cover: unknown): BudgetDocument {
  const document = household()
  document.card!.pots[potId] = { usualCover: cover as BudgetDestination }
  return document
}

describe('usualCover', () => {
  it('returns the saved pot or account', () => {
    expect(usualCover(stored('subs', pot('fun')), 'subs')).toEqual(pot('fun'))
    expect(usualCover(stored('subs', account('savings')), 'subs')).toEqual(account('savings'))
  })

  it('reads an account with a main pot as that pot', () => {
    expect(usualCover(stored('subs', account('joint')), 'subs')).toEqual(pot('main'))
  })

  it.each([
    ['nothing saved', 'subs', undefined],
    ['a removed pot', 'subs', pot('gone')],
    ['a removed account', 'subs', account('gone')],
    ['the pot itself', 'subs', pot('subs')],
    ['the pot itself through its account’s main pot', 'main', account('joint')],
    ['the card’s set-aside pot', 'subs', pot('amex-pot')],
    ['text', 'subs', 'x'],
    ['null', 'subs', null],
    ['a pot with no ID', 'subs', { kind: 'pot' }],
  ])('has none for %s', (_, potId, cover) => {
    expect(usualCover(stored(potId, cover), potId)).toBeUndefined()
  })

  it('has none with no card tracker', () => {
    const document = household()
    delete document.card
    expect(usualCover(document, 'subs')).toBeUndefined()
  })
})

describe('saveUsualCover', () => {
  it('keeps the pot’s kind and check, and removes the key when cleared', () => {
    const document = household()
    const tracking = { kind: 'saving' as const, checkedBalance: { pence: 500, at: '2026-12-01T09:00:00.000Z' } }
    document.card!.pots = { subs: tracking }
    const saved = saveUsualCover(document, 'subs', pot('fun'))
    expect(saved.card!.pots.subs).toEqual({ ...tracking, usualCover: pot('fun') })
    expect(document.card!.pots.subs).toEqual(tracking)
    expect(saveUsualCover(saved, 'subs', undefined).card!.pots.subs).toStrictEqual(tracking)
  })

  it('works with no card tracker yet', () => {
    const document = household()
    delete document.card
    expect(saveUsualCover(document, 'subs', pot('fun')).card).toEqual({ ...emptyCardTracker(), pots: { subs: { usualCover: pot('fun') } } })
  })

  it('leaves the document as it was when there is nothing to remove', () => {
    const untracked = household()
    delete untracked.card
    expect(saveUsualCover(untracked, 'subs', undefined)).toBe(untracked)
    const kept = household()
    kept.card!.pots = { subs: { kind: 'saving' } }
    expect(saveUsualCover(kept, 'subs', undefined)).toBe(kept)
  })

  it('survives a change of group and a balance check', () => {
    const saved = saveUsualCover(household(), 'subs', pot('fun'))
    expect(savePotGroup(saved, 'subs', 'bills-and-savings').card!.pots.subs!.usualCover).toEqual(pot('fun'))
    expect(checkPotBalance(saved, 'subs', 100, new Date('2026-12-02T09:00:00Z')).card!.pots.subs!.usualCover).toEqual(pot('fun'))
  })
})

describe('coveredBy', () => {
  it('lists the pots whose stored cover names the pot, in budget order', () => {
    const document = household()
    document.card!.pots = { fun: { usualCover: pot('main') }, subs: { usualCover: pot('main') }, gone: { usualCover: pot('main') }, 'amex-pot': { usualCover: null as never } }
    expect(coveredBy(document, 'main')).toEqual(['subs', 'fun'])
    expect(coveredBy(document, 'fun')).toEqual([])
  })

  it('leaves out an account cover, which outlives the account’s main pot, and the pot itself', () => {
    const document = household()
    document.card!.pots = { subs: { usualCover: account('joint') }, main: { usualCover: pot('main') } }
    expect(coveredBy(document, 'main')).toEqual([])
  })
})
