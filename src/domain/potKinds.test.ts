import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { decodeBudgetDocument, newBudgetDocument, type BudgetDocument } from './budgetDocument'
import { potSettings, savePotSettings } from './cardSpending'
import { emptyCardTracker, validCardTracker } from './cardTracker'
import { householdState } from './householdState'
import { defaultPotKind, potGroup, potKind, savePotGroup, savePotKind } from './potKinds'

function household(): BudgetDocument {
  const document = newBudgetDocument()
  document.household = { name: 'Home', adults: [{ id: 'ada', name: 'Ada' }, { id: 'ben', name: 'Ben' }] }
  document.budget.accounts = [
    { id: 'joint', name: 'Joint', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'] },
    { id: 'ada-own', name: 'Ada', provider: 'Starling', ownerPersonIds: ['ada'] },
    { id: 'saver', name: 'Joint Savings', provider: 'Monzo', ownerPersonIds: ['ada', 'ben'], accountTypeId: 'savings-account' },
  ]
  document.budget.pots = [
    { id: 'groceries', name: 'Groceries', accountId: 'joint' }, { id: 'bills', name: 'Bills', accountId: 'joint' },
    { id: 'holidays', name: 'Holidays', accountId: 'joint', kind: 'savings' }, { id: 'emergency', name: 'Emergency', accountId: 'saver' },
    { id: 'spend', name: 'Spending', accountId: 'ada-own' }, { id: 'amex', name: 'Amex pot', accountId: 'joint' },
  ]
  document.card = { ...emptyCardTracker(), cards: [{ id: 'card', name: 'Amex', closeDay: 24, dueDaysAfterClose: 25, payFromAccountId: 'joint', cardholders: [], setAside: { potId: 'amex', fromCloseDate: '2026-11-24' } }], pots: { bills: { carriesOver: true } } }
  return document
}

describe('pot kinds (P2)', () => {
  it('defaults from where the pot is', () => {
    const document = household()
    expect(['groceries', 'bills', 'holidays', 'emergency', 'spend'].map(id => potKind(document, id))).toEqual(['tracked', 'carries-over', 'saving', 'saving', 'funded-only'])
  })
  it('leaves the Amex pot without a kind', () => {
    expect(potKind(household(), 'amex')).toBeUndefined()
  })
  it('keeps a chosen kind over the default: a savings pot kept in a current account, a personal pot to watch', () => {
    let document = household()
    document = savePotKind(document, 'holidays', 'saving')
    document = savePotKind(document, 'spend', 'tracked')
    expect(potKind(document, 'holidays')).toBe('saving')
    expect(potKind(document, 'spend')).toBe('tracked')
    expect(defaultPotKind(document, 'spend')).toBe('funded-only')
  })
  it('sets pace and carries-over to match the kind', () => {
    let document = household()
    document = savePotKind(document, 'spend', 'tracked')
    expect(potSettings(document, 'spend')).toMatchObject({ pace: 'steady', carriesOver: false })
    document = savePotKind(document, 'spend', 'carries-over')
    expect(potSettings(document, 'spend')).toMatchObject({ pace: 'none', carriesOver: true })
    document = savePotKind(document, 'groceries', 'saving')
    expect(potSettings(document, 'groceries')).toMatchObject({ pace: 'none', carriesOver: false })
  })
  it('uses steady pace for a personal spending pot with the legacy pace set to none', () => {
    const document = savePotKind(household(), 'spend', 'funded-only')
    expect(potSettings(document, 'spend').pace).toBe('steady')
  })
  it('moves a chosen kind with the older carries-over setting', () => {
    let document = savePotKind(household(), 'groceries', 'tracked')
    document = savePotSettings(document, 'groceries', { carriesOver: true })
    expect(potKind(document, 'groceries')).toBe('carries-over')
    document = savePotSettings(document, 'groceries', { carriesOver: false })
    expect(potKind(document, 'groceries')).toBe('tracked')
  })
  it('is validated like its neighbours', () => {
    const document = savePotKind(household(), 'spend', 'tracked')
    expect(validCardTracker(document.card, document.budget, new Set(['ada', 'ben']))).toBe(true)
    const bad = { ...document.card!, pots: { spend: { kind: 'monthly' } } }
    expect(validCardTracker(bad, document.budget, new Set(['ada', 'ben']))).toBe(false)
  })
})

describe('pot groups', () => {
  it('groups a one-person pot stored or defaulted as funded-only as Tracked', () => {
    const raw = JSON.parse(readFileSync(new URL('../../docs/fixtures/plan-transfers-baseline.json', import.meta.url), 'utf8'))
    const document = decodeBudgetDocument(raw)!
    expect(potGroup(document, 'ada-spend')).toBe('tracked')
    const saved = savePotKind(document, 'ada-spend', 'funded-only')
    expect(potGroup(saved, 'ada-spend')).toBe('tracked')

    const state = householdState(saved, '2026-11-11', 'both')
    expect(state.pots.find(line => line.potId === 'ada-spend')).toMatchObject({
      kind: 'tracked', answer: { left: 112292 }, weekly: 39300, tone: 'on-track',
    })
    expect(state.spending?.pots.find(line => line.potId === 'ada-spend')).toMatchObject({ figure: { kind: 'left', pence: 112292 }, weeklyPence: 39300 })
    expect(saved.card?.pots['ada-spend']?.kind).toBe('funded-only')
  })

  it('groups carries-over, saving, and tracked-with-no-pace pots as Bills and savings', () => {
    const document = savePotSettings(household(), 'groceries', { pace: 'none' })
    expect(['bills', 'holidays', 'emergency', 'groceries'].map(potId => potGroup(document, potId))).toEqual(Array(4).fill('bills-and-savings'))
    expect(potGroup(document, 'amex')).toBeUndefined()
  })

  it('savePotGroup writes tracked or carries-over and never rewrites other pots', () => {
    const document = savePotKind(savePotSettings(household(), 'spend', { buildUpLimit: 3 }), 'spend', 'funded-only')
    const tracked = savePotGroup(document, 'spend', 'tracked')
    expect(tracked.card?.pots.spend).toEqual({ kind: 'tracked', pace: 'steady', carriesOver: false, buildUpLimit: 3 })
    const bills = savePotGroup(tracked, 'spend', 'bills-and-savings')
    expect(bills.card?.pots.spend).toEqual({ kind: 'carries-over', pace: 'none', carriesOver: true, buildUpLimit: 3 })
    expect(bills.card?.pots.bills).toEqual({ carriesOver: true })
    expect(document.card?.pots.spend).toMatchObject({ kind: 'funded-only' })
  })
})
