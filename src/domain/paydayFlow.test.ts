import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { decodeBudgetDocument, type BudgetDocument } from './budgetDocument'
import { copyPenceOf, fundedSummary, monthFundedState, nextStepOf, paydayChanges, paySitting, stepGroups } from './paydayFlow'
import { paydayMonth, type PaydayStepLine } from './sectionsModel'
import { restoreStepTick, setStepTick, validTransferTicks } from './transferTicks'
import { itemsIn, setMonth } from '../test/months'

/** The baseline fixture with pay landing in each person's own account (example figures). */
function household(): BudgetDocument {
  const document = decodeBudgetDocument(JSON.parse(readFileSync(resolve(__dirname, '../../docs/fixtures/plan-transfers-baseline.json'), 'utf8')))!
  for (const source of document.budget.incomeSources) { source.baseAmountPence = source.personId === 'ada' ? 420000 : 350000; source.landsInAccountId = source.personId }
  return document
}
const TODAY = '2026-11-30'
const step = (over: Partial<PaydayStepLine>): PaydayStepLine => ({ id: 'x', kind: 'send', from: 'a', to: 'b', amount: 100, ...over })

it('groups a person’s steps by the account the money leaves, sends first, then the accounts they only move within', () => {
  const groups = stepGroups([
    step({ id: '1', from: 'nationwide', to: 'joint' }), step({ id: '2', from: 'nationwide', to: 'monzo-ben' }),
    step({ id: '3', kind: 'move', from: 'monzo-ben', to: 'treats' }), step({ id: '4', from: '', to: 'starling' }), step({ id: '5', kind: 'move', from: 'starling', to: 'spend' }),
  ])
  expect(groups.map(group => [group.accountId, group.source, group.sends, group.moves])).toEqual([['nationwide', 'from', 2, 0], ['monzo-ben', 'in', 0, 1], ['starling', 'to', 1, 1]])
})

it('picks the next open step that isn’t waiting, and copies only the difference of a changed one', () => {
  const steps = [step({ id: '1', ticked: { at: 'x' } }), step({ id: '2', waitingOn: ['other'] }), step({ id: '3', amount: 500, changedFrom: 400, ticked: { at: 'x' } })]
  expect(nextStepOf(steps)?.id).toBe('3')
  expect(copyPenceOf(nextStepOf(steps)!)).toBe(100)
  expect(nextStepOf(steps, '3')).toBeUndefined()
})

it('counts December the same for everyone, and adds a person’s sends against their pay', () => {
  const state = paydayMonth(household(), '2026-12', TODAY)
  expect(state.people.map(row => [row.person, row.steps.length])).toEqual([['ada', 4], ['ben', 3]])
  expect(state.joint.steps).toHaveLength(4)
  const ada = state.people[0]!
  // Ada's £810.74 to Ben less his £516.10 to her: one £294.64 send, explained once.
  expect(ada.steps.filter(row => row.netting)).toEqual([expect.objectContaining({ amount: 29464, netting: { ownPence: 81074, otherPence: 51610, personId: 'ben' } })])
  expect(paySitting(ada, 420000)).toEqual({ sent: 303684, pay: 420000, stays: 116316, from: 'ada' })
  expect(monthFundedState(state)).toBe(false)
})

it('makes the joint moves ready only once both have sent to the joint account, and keeps who ticked them', () => {
  const amounts = new Map([...paydayMonth(household(), '2026-12', TODAY).people.flatMap(row => row.steps), ...paydayMonth(household(), '2026-12', TODAY).joint.steps].map(row => [row.id, row.amount]))
  const tick = (document: BudgetDocument, key: string, by?: string) => setStepTick(document, '2026-12', key, amounts.get(key)!, new Date('2026-11-28T09:41:00Z'), by)
  let document = tick(household(), 'ada:fund:joint', 'ada')
  expect(paydayMonth(document, '2026-12', TODAY).joint.ready).toBe(false)
  document = tick(tick(tick(document, 'ben:fund:joint', 'ben'), 'ada:fund:saving'), 'ben:fund:saving')
  const state = paydayMonth(tick(document, 'household:move:groceries', 'ben'), '2026-12', TODAY)
  expect(state.joint.ready).toBe(true)
  expect(state.joint.steps.find(row => row.id === 'household:move:groceries')?.ticked).toEqual({ by: 'ben', at: '2026-11-28T09:41:00.000Z' })
  // A person's own tick without a `by` is theirs.
  expect(state.people[0]!.steps.find(row => row.id === 'ada:fund:saving')?.ticked?.by).toBe('ada')
})

it('stores, restores and validates who ticked a step', () => {
  const document = setStepTick(household(), '2026-12', 'household:move:bills', 96558, new Date('2026-11-28T09:41:00Z'), 'ada')
  const tick = document.ticks!['2026-12']!['household:move:bills']!
  expect(tick).toEqual({ amountPence: 96558, at: '2026-11-28T09:41:00.000Z', by: 'ada' })
  expect(restoreStepTick(setStepTick(document, '2026-12', 'household:move:bills', null), '2026-12', 'household:move:bills', tick).ticks).toEqual(document.ticks)
  expect(validTransferTicks(document.ticks)).toBe(true)
  expect(validTransferTicks({ '2026-12': { 'ada:fund:joint': { amountPence: 1, at: 'x', by: 3 } } })).toBe(false)
})

it('sums the record from every step, and lists plan changes from the month before', () => {
  const document = household()
  setMonth(document.budget, '2026-12', itemsIn(document.budget, '2026-10').map(item => item.name === 'Groceries' ? { ...item, amountPence: item.amountPence + 3000, entryAmountPence: item.amountPence + 3000 } : item))
  const state = paydayMonth(document, '2026-12', TODAY)
  const changes = paydayChanges(document, state, 'ada')
  expect(changes.plan.items.map(change => change.item.name)).toEqual(['Groceries'])
  // Ada's 4 steps and the 4 joint moves; her send to Monzo Joint and the Groceries move changed.
  expect(changes.of).toBe(8)
  expect(changes.steps.map(row => row.step.id)).toEqual(['ada:fund:joint', 'household:move:groceries'])
  const all = Object.fromEntries([...state.people.flatMap(row => row.steps), ...state.joint.steps].map(row => [row.id, { amountPence: row.amount, at: '2026-11-28T09:41:00.000Z' }]))
  const funded = paydayMonth({ ...document, ticks: { '2026-12': all } }, '2026-12', TODAY)
  expect(monthFundedState(funded)).toBe(true)
  expect(fundedSummary(funded)).toEqual({ count: 11, at: '2026-11-28T09:41:00.000Z', confirmedLater: 0 })
})
